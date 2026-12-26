'use strict';
// GATE: step 5, the phone's direct mode (template/index.html, the DIRECT
// CLIENT block plus api()). Every count-path answer the phone builds from a
// Supabase snapshot must equal what /exec gives for the same store (DbApi.gs),
// which supabase_step4 already proves equals the Sheet. So phone == /exec ==
// Sheet, for every action, before and after every write.
//
// Each randomized store is built twice from the same spec, both moved to their
// own fake Supabase: P (the phone talks to it directly) and R (the reference,
// reached only through its Apps Script /exec, the oracle). The phone code is
// the real template code (api, the save queue, the DIRECT CLIENT block) plus
// OrderMath.gs, run in its own context. Since app v0.35.0 (Sheet retirement
// step 5) the phone never calls /exec; also checked:
//   - sign-in on a store Supabase doesn't know answers "Unknown store", and
//     with Supabase down it's offline after three tries, never /exec; a wrong
//     PIN locks out after five; the master PIN signs in as manager
//   - history on a store whose editor hasn't moved is refused by Supabase,
//     and the phone never closes a cycle (commitReset is unknown)
//   - a queued save drains into its own cycle after the close
//   - the save queue draining before sign-in sends no PIN (an empty one would
//     count against every phone's lockout), keeps its entries, and drains
//     once signed in
//   - an expired session signs in again; USE_EXEC mid-session is an error
//   - the template carries each build placeholder exactly once
// Each has a planted-defect control.
//
// Run bare: node tests/pwa_direct.test.js [stores]   (default 60)
// A passing run ends with "pwa_direct: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');
const { makeStore } = require('./mog_fixture.js');
const { FakeSupabase, fakeScriptApp, fakeContentService, compileStep4, checkCatalogTables, catalogFromTables } = require('./fake_supabase.js');

const STORES = Number(process.argv[2]) || 60;
const SRC = file => F.source(null, file);
const PIN = '1111';
const MASTER = '9999';
const SLUG = 'zztest';
const SB_URL = 'https://fake.supabase.co';
const NL = SRC('template/index.html').includes('\r\n') ? '\r\n' : '\n';

const NEW_EXECUTION = new vm.Script(
  '_SB_CONFIG_ = null; _SB_SNAPSHOT_ = null; MOG_MUTATED_ = false; MOG_SKIP_CATALOG_QUEUE_ = false; _SHEET_CACHE_.clear();');

// ---- The Apps Script side of a store --------------------------------------
function makeSide(spec, script, sb, opts) {
  const props = Object.assign({}, spec.scriptProps, { MOG_API_PIN: PIN, MOG_API_MASTER_PIN: MASTER });
  if (opts.connected) Object.assign(props, { MOG_SUPABASE_SLUG: SLUG, MOG_SUPABASE_SYNC_KEY: opts.key });
  const side = F.makeContext(Object.assign({}, spec, { scriptProps: props }), {
    UrlFetchApp: sb.urlFetchApp(),
    ScriptApp: fakeScriptApp(),
    ContentService: fakeContentService,
    readRecipients_: () => [{ name: 'GM', email: 'gm@example.com', active: true }],
    sendRecapEmail_: () => {},
    requireEditorToken_: () => true
  }, { advancingClock: true });
  script.runInContext(side.ctx);
  side.exec = fn => { NEW_EXECUTION.runInContext(side.ctx); return fn(side.ctx); };
  side.raw = (body) => side.exec(c => c.doPost({ postData: { contents: body } }).getContent());
  side.post = (action, payload, pin) => JSON.parse(side.raw(JSON.stringify({ pin: pin || PIN, action, payload: payload || {} })));
  if (opts.connected && opts.switched) {
    side.exec(c => { c.pushPinsNow_(); c.pushCatalogNow_(); c.setDbStateFromSheet_(); c.importSheetCountsToDb_(); });
    side.scriptProps.set('MOG_BACKEND', 'supabase');
  }
  return side;
}

// ---- The phone ------------------------------------------------------------
const PRELUDE = [
  'var API_TIMEOUT_MS = 30000; var offlineState = false; var drainPromise_ = null;',
  "var OFFLINE_SLOTS = { QUEUE: 'save_queue' }; function nsKey_(s) { return 'mog_t_' + s; }",
  'function setOffline_() { offlineState = true; } function setOnline_() { offlineState = false; }',
  'function refreshBanner_() {} function showToast() {} function t(k) { return k; } function setDashboardFetchedAt_() {} function todayStr_() { return ""; }'
].join('\n');
const PHONE_FNS = ['api', 'isNetworkError_', 'readSaveQueue_', 'writeSaveQueue_', 'queueDay_', 'enqueueSave_',
  'drainSaveQueue_', 'drainSaveQueueRun_', 'pendingSaves_', 'isSaveRefusal_'];
// api()'s retry backoff (700 ms, then 1400 ms) runs at once here; every other
// timer (the fetch abort among them) keeps its delay.
const fastBackoff = (fn, ms) => setTimeout(fn, (ms === 700 || ms === 1400) ? 0 : ms);

function phoneScript(srcOf) {
  const html = srcOf('template/index.html');
  const a = html.indexOf('// >>> DIRECT CLIENT');
  const b = html.indexOf('// <<< DIRECT CLIENT');
  if (a < 0 || b < a) throw new Error('DIRECT CLIENT markers missing from template/index.html');
  return new vm.Script(srcOf('apps-script/OrderMath.gs') + '\n' + PRELUDE + '\n' + html.slice(a, b) + '\n' +
                       slices(html, PHONE_FNS) + '\n', { filename: 'phone-under-test.js' });
}

function makePhone(script, sb, execSide, pin) {
  const calls = { sb: [], exec: [] };
  const sbFetch = sb.fetchFn();
  const store = new Map();
  const ctx = {
    // A phone with no PIN yet: its drain's "stopped" warning is the expected outcome.
    console: pin === '' ? Object.assign(Object.create(console), { warn() {} }) : console,
    AbortController, setTimeout: fastBackoff, clearTimeout,
    window: { MOG_SUPABASE: { url: SB_URL, key: 'pub', slug: SLUG } },
    state: { pin: pin === undefined ? PIN : pin, cache: {} }, prefetchTodaysVendors_() {},
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    fetch: (url, opts) => {
      if (url.indexOf(SB_URL) === 0) { calls.sb.push(url.split('/rpc/')[1]); return sbFetch(url, opts); }
      calls.exec.push(JSON.parse(opts.body).action);
      return new Promise(resolve => {
        const out = execSide.raw(opts.body);
        resolve({ ok: true, status: 200, text: () => Promise.resolve(out) });
      });
    }
  };
  vm.createContext(ctx);
  script.runInContext(ctx);
  const run = code => vm.runInContext(code, ctx);
  return {
    ctx, calls, run,
    answer: async (action, payload) => {
      try { return { ok: true, data: await run('api')(action, payload) }; }
      catch (e) { return { ok: false, error: e.message, lockout: !!e.lockout }; }
    },
    forceFresh: () => run('direct.snapAt = 0'),
    mode: () => run('direct.mode'),
    offline: () => run('offlineState')
  };
}

// ---------------------------------------------------------------------------
async function runSuite(srcOf, stores) {
  srcOf = srcOf || SRC;
  const server = compileStep4(srcOf);
  const phoneCode = phoneScript(srcOf);
  const failures = [];
  const stats = { stores: 0, compared: 0, writes: 0, staleDrains: 0, noClose: 0, noPin: 0, quickEdits: 0 };
  const fail = (seed, scenario, what) => failures.push('seed ' + seed + ' [' + scenario + ']: ' + what);
  const clean = r => ({ ok: r.ok, data: r.ok ? r.data : undefined, error: r.ok ? undefined : r.error });

  for (let seed = 1; seed <= stores; seed++) {
    const spec = makeStore(seed, { realistic: true });
    stats.stores++;
    const sbP = new FakeSupabase(spec.now), sbR = new FakeSupabase(spec.now);
    const keyP = sbP.provision(SLUG), keyR = sbR.provision(SLUG);
    const sideP = makeSide(spec, server, sbP, { connected: true, switched: true, key: keyP });
    const sideR = makeSide(spec, server, sbR, { connected: true, switched: true, key: keyR });
    sbP.stores.get(SLUG).phoneDirect = true;
    const phone = makePhone(phoneCode, sbP, sideP);
    const vendors = spec.vendors.filter(v => sideR.exec(c => c.getVendorList_compute_()).includes(v));

    const same = (scenario, label, a, b) => {
      stats.compared++;
      const d = F.deepDiff(clean(a), clean(b));
      if (d) fail(seed, scenario, label + ': ' + d);
    };
    const reads = async (scenario, tag) => {
      for (const fresh of [false, true]) {
        const t2 = tag + (fresh ? ' (fresh)' : '');
        const q = async (action, payload) => { if (fresh) phone.forceFresh(); return phone.answer(action, payload); };
        same(scenario, t2 + ' getResetStatus', await q('getResetStatus'), sideR.post('getResetStatus'));
        same(scenario, t2 + ' getDashboard', await q('getDashboard'), sideR.post('getDashboard'));
        const names = vendors.concat(vendors.length ? [vendors[0].toLowerCase(), ' ' + vendors[0] + ' '] : [], ['No Such Vendor', '']);
        for (const v of names) same(scenario, t2 + ' getVendorItems(' + v + ')', await q('getVendorItems', { vendor: v }), sideR.post('getVendorItems', { vendor: v }));
        same(scenario, t2 + ' getVendorItemsBulk', await q('getVendorItemsBulk', { vendors: vendors.concat(['Nope']) }),
                                                   sideR.post('getVendorItemsBulk', { vendors: vendors.concat(['Nope']) }));
        same(scenario, t2 + ' getRecapData', await q('getRecapData'), sideR.post('getRecapData'));
        if (vendors.length) same(scenario, t2 + ' getRecapData(one)', await q('getRecapData', { vendors: [vendors[0]] }),
                                                                      sideR.post('getRecapData', { vendors: [vendors[0]] }));
      }
    };

    try {
      // Sign-in: one Supabase call, no /exec.
      same('sign-in', 'ping', await phone.answer('ping'), sideR.post('ping'));
      if (phone.mode() !== 'direct') fail(seed, 'sign-in', 'not in direct mode: ' + phone.mode());
      if (phone.calls.sb.join() !== 'mog_login' || phone.calls.exec.length) {
        fail(seed, 'sign-in', 'calls: sb=' + phone.calls.sb.join() + ' exec=' + phone.calls.exec.join());
      }
      await reads('reads', 'start');

      // Writes, each followed by the reads.
      const step = async (label, action, payload) => {
        stats.writes++;
        same('writes', label, await phone.answer(action, payload), sideR.post(action, payload));
        await reads('writes', 'after ' + label);
      };
      await step('override on', 'setEmergencyOverride', { on: true });
      if (vendors.length) {
        await step('day pick', 'setVendorOverride', { vendor: vendors[0], mult: 3 });
        await step('day pick, lower case', 'setVendorOverride', { vendor: vendors[0].toLowerCase(), mult: 2 });
        same('writes', 'bad day pick', await phone.answer('setVendorOverride', { vendor: vendors[0], mult: 9 }),
                                       sideR.post('setVendorOverride', { vendor: vendors[0], mult: 9 }));
        const items = (sideR.post('getVendorItems', { vendor: vendors[0] }).data || { items: [] }).items;
        const ids = items.map(it => it.id);
        const save = ids.slice(0, 5).map((id, i) => ({ id, onHand: [2, 0.5, '', 'abc', '7'][i] }))
          .concat(ids.length ? [{ id: ids[0], onHand: 4.2 }, { id: '', onHand: 1 }] : []);
        await step('count save', 'saveOnHand', { vendor: vendors[0], items: save });
        same('writes', 'save, no vendor', await phone.answer('saveOnHand', { vendor: '', items: save }),
                                          sideR.post('saveOnHand', { vendor: '', items: save }));

        // Quick edits (schema v7), made on the phone. /exec has none of its
        // own, so the same edits are copied to its Supabase: every answer,
        // there and on the phone, must then agree with the edits in.
        const sP = sbP.stores.get(SLUG);
        const qeStep = async (label, payload, wantOk) => {
          stats.writes++;
          const r = await phone.answer('quickEdit', payload);
          if (!!r.ok !== wantOk) { fail(seed, 'quick edits', label + ': ' + JSON.stringify(r).slice(0, 160)); return; }
          sbR.stores.get(SLUG).quickEdits = JSON.parse(JSON.stringify(sP.quickEdits || []));
          if (r.ok) {
            stats.quickEdits++;
            same('quick edits', label + ' answer', { ok: true, data: r.data.itemsPayload }, sideR.post('getVendorItems', { vendor: payload.vendor }));
            if (r.data.cycleDate !== sP.state.cycleDate) fail(seed, 'quick edits', label + ': answered for cycle ' + r.data.cycleDate);
          }
          await reads('quick edits', 'after ' + label);
        };
        const catItems = Object.keys(sP.catalog.items || {});
        const other = catItems.find(id => sP.catalog.items[id].active === true && sP.catalog.items[id].name && !ids.includes(id));
        if (ids.length) await qeStep('par today', { kind: 'par_today', vendor: vendors[0], id: ids[0], par: 7.5 }, true);
        if (other) await qeStep('add today', { kind: 'add_today', vendor: vendors[0], id: other }, true);
        if (other) await qeStep('add today twice', { kind: 'add_today', vendor: vendors[0], id: other }, false);
        await qeStep('unknown item', { kind: 'par_today', vendor: vendors[0], id: 'ITEM-NOPE', par: 1 }, false);
        if (ids.length) await qeStep('a negative par', { kind: 'par_today', vendor: vendors[0], id: ids[0], par: -2 }, false);
        if (ids.length) await qeStep('par back to normal', { kind: 'par_today_clear', vendor: vendors[0], id: ids[0] }, true);
        if (other) await qeStep('take the add back', { kind: 'add_today_remove', vendor: vendors[0], id: other }, true);
        const sp = await phone.answer('setPar', { vendor: vendors[0], id: ids[0] || 'x', parBefore: 1, par: 2 });
        if (sp.ok || sp.error !== 'EDITOR_NOT_DIRECT') fail(seed, 'quick edits', 'from now on, Sheet catalog: ' + JSON.stringify(sp).slice(0, 120));
      }
      await step('override off', 'setEmergencyOverride', { on: false });
      const dbOf = sb => { const s = sb.stores.get(SLUG); return JSON.stringify({ state: s.state, counts: Array.from(s.counts.entries()).map(([c, m]) => [c, Array.from(m.values())]) }); };
      if (dbOf(sbP) !== dbOf(sbR)) fail(seed, 'writes', 'Supabase P and R differ after the same writes');
      if (phone.calls.exec.length) fail(seed, 'writes', 'the count path called /exec: ' + phone.calls.exec.join());

      // History on a store whose editor is still in the Sheet: Supabase
      // refuses it, and the phone doesn't go to /exec for it (app v0.35.0).
      const hist = { dateFrom: '2000-01-01', dateTo: '2100-01-01' };
      const h = await phone.answer('getHistoryDates', hist);
      if (h.ok || h.error !== 'EDITOR_NOT_DIRECT' || phone.calls.exec.length) {
        fail(seed, 'history', JSON.stringify(h).slice(0, 120) + ' exec=' + phone.calls.exec.join());
      }

      // The phone never closes a cycle: commitReset is no action of its own.
      const before = JSON.stringify(sbP.stores.get(SLUG).state);
      const cr = await phone.answer('commitReset');
      if (cr.ok || cr.error !== 'Unknown action: commitReset' || JSON.stringify(sbP.stores.get(SLUG).state) !== before || phone.calls.exec.length) {
        fail(seed, 'no close', JSON.stringify(cr).slice(0, 120) + ' exec=' + phone.calls.exec.join());
      } else stats.noClose++;

      // A save queued in direct mode (offline), the nightly close moves the
      // cycle on, then the queue drains: the count lands in its own day.
      const items0 = vendors.length ? ((sideR.post('getVendorItems', { vendor: vendors[0] }).data || { items: [] }).items) : [];
      if (items0.length) {
        const y = sbP.stores.get(SLUG).state.cycleDate;
        phone.run('enqueueSave_')(vendors[0], [{ id: items0[0].id, onHand: 77 }]);
        const entry = JSON.parse(phone.run('localStorage').getItem('mog_t_save_queue') || '[]')[0];
        if (!entry || entry.cycleDate !== y) fail(seed, 'stale drain', 'queued without its cycle: ' + JSON.stringify(entry));
        const z = new Date(Date.parse(y + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
        const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(z + 'T00:00:00Z').getUTCDay()];
        for (const [sb, key] of [[sbP, keyP], [sbR, keyR]]) {
          sb.handle('mog_sync_close_cycle', { p_slug: SLUG, p_key: key, p_closing: y, p_new_cycle: z, p_new_dow: dow, p_rows: [], p_todays_log: [] });
        }
        phone.forceFresh();   // the drain comes hours later, so the phone's snapshot is old by then
        await phone.run('drainSaveQueue_')();
        if (JSON.parse(phone.run('localStorage').getItem('mog_t_save_queue') || '[]').length) fail(seed, 'stale drain', 'queue not drained');
        const s = sbP.stores.get(SLUG);
        const has77 = c => Array.from((s.counts.get(c) || new Map()).values()).some(x => x.onHand === 77);
        if (has77(z) || !has77(y)) fail(seed, 'stale drain', 'queued count landed in ' + (has77(z) ? 'the new cycle' : 'neither cycle'));
        stats.staleDrains++;
        phone.forceFresh();
        same('stale drain', 'getDashboard on the new cycle', await phone.answer('getDashboard'), sideR.post('getDashboard'));
        if (vendors.length) same('stale drain', 'getVendorItems on the new cycle', await phone.answer('getVendorItems', { vendor: vendors[0] }), sideR.post('getVendorItems', { vendor: vendors[0] }));
      }

      // An expired session signs in again.
      sbP.stores.get(SLUG).sessions.clear();
      phone.calls.sb.length = 0;
      phone.forceFresh();
      same('session', 'getDashboard after expiry', await phone.answer('getDashboard'), sideR.post('getDashboard'));
      if (phone.calls.sb.filter(f => f === 'mog_login').length !== 1) fail(seed, 'session', 'did not sign in again: ' + phone.calls.sb.join());

      // Phones turned off mid-session (USE_EXEC): the next read is that error,
      // not the held snapshot and not /exec.
      sbP.stores.get(SLUG).phoneDirect = false;
      phone.forceFresh();
      const off = await phone.answer('getDashboard');
      if (off.ok || off.error !== 'USE_EXEC' || phone.calls.exec.length) {
        fail(seed, 'phones off', JSON.stringify(off).slice(0, 120) + ' exec=' + phone.calls.exec.join());
      }
    } catch (e) {
      fail(seed, 'crash', (e.stack || String(e)).split('\n').slice(0, 3).join(' | '));
    }

    if (seed > 12) continue;
    // ---- Sign-in edge cases ----------------------------------------------
    try {
      // Supabase doesn't know the store: "Unknown store", one try, no /exec.
      const sbU = new FakeSupabase(spec.now);
      const sideU = makeSide(spec, server, sbU, { connected: false });
      const u = makePhone(phoneCode, sbU, sideU);
      const up = await u.answer('ping');
      if (up.ok || up.error !== 'Unknown store' || u.calls.sb.join() !== 'mog_login' || u.calls.exec.length || u.mode() !== null) {
        fail(seed, 'not moved', JSON.stringify(up).slice(0, 100) + ' sb=' + u.calls.sb.join() + ' exec=' + u.calls.exec.join());
      }

      // Supabase down at sign-in: three tries, then offline; never /exec.
      const sbD = new FakeSupabase(spec.now);
      const sideD = makeSide(spec, server, sbD, { connected: true, switched: true, key: sbD.provision(SLUG) });
      sbD.stores.get(SLUG).phoneDirect = true;
      sbD.down = true;
      const d = makePhone(phoneCode, sbD, sideD);
      const dp = await d.answer('ping');
      sbD.down = false;
      if (dp.ok || !d.offline() || d.calls.sb.filter(f => f === 'mog_login').length !== 3 || d.calls.exec.length || d.mode() !== null) {
        fail(seed, 'supabase down', JSON.stringify(dp).slice(0, 100) + ' offline=' + d.offline() + ' sb=' + d.calls.sb.join() + ' exec=' + d.calls.exec.join());
      }

      // The save queue drains at start, before the PIN is typed: no PIN is
      // sent (an empty one counts against the store's lockout), the entry is
      // kept, and it drains once signed in.
      const items1 = vendors.length ? ((sideR.post('getVendorItems', { vendor: vendors[0] }).data || { items: [] }).items) : [];
      if (items1.length) {
        const n = makePhone(phoneCode, sbD, sideD, '');
        n.run('enqueueSave_')(vendors[0], [{ id: items1[0].id, onHand: 55 }]);
        const fails0 = sbD.stores.get(SLUG).failCount || 0;
        await n.run('drainSaveQueue_')();
        const q = () => JSON.parse(n.run('localStorage').getItem('mog_t_save_queue') || '[]');
        if (n.calls.sb.length || (sbD.stores.get(SLUG).failCount || 0) !== fails0 || q().length !== 1) {
          fail(seed, 'no PIN', 'before sign-in: sb=' + n.calls.sb.join() + ' failCount ' + sbD.stores.get(SLUG).failCount + ' queue ' + q().length);
        }
        n.run("state.pin = '" + PIN + "'");
        await n.answer('ping');
        await n.run('drainPromise_');
        if (q().length || n.calls.exec.length) fail(seed, 'no PIN', 'after sign-in the queue is ' + q().length + ' long');
        else stats.noPin++;
      }

      // A wrong PIN on a direct store: refused by Supabase, never tried on
      // /exec; the fifth locks the store out.
      const w = makePhone(phoneCode, sbD, sideD, '0000');
      let last;
      for (let i = 0; i < 5; i++) { w.run("state.pin = '0000'"); last = await w.answer('ping'); }   // typed each time, as tryPin does: a refused PIN isn't held
      const first = sbD.stores.get(SLUG).failCount;
      if (last.ok || !last.lockout || w.calls.exec.length || first < 5) {
        fail(seed, 'wrong PIN', JSON.stringify(last) + ' exec=' + w.calls.exec.join());
      }
      sbD.stores.get(SLUG).failCount = 0; sbD.stores.get(SLUG).lockedUntil = 0;

      // The master PIN signs in as manager.
      const m = makePhone(phoneCode, sbD, sideD, MASTER);
      same('master PIN', 'ping', await m.answer('ping'), sideD.post('ping', {}, MASTER));
      if (m.mode() !== 'direct') fail(seed, 'master PIN', 'mode ' + m.mode());
    } catch (e) {
      fail(seed, 'crash', (e.stack || String(e)).split('\n').slice(0, 3).join(' | '));
    }
  }
  return { failures, stats };
}

// ---- "From now on" (schema v7) ---------------------------------------------
// A store whose catalog Supabase owns: the phone changes an item's par for
// good (mog_set_par), which ends a today par for it, and a stale or bad par
// is refused. Real code: the DIRECT CLIENT block plus OrderMath.gs.
async function forGoodSuite(srcOf) {
  srcOf = srcOf || SRC;
  const phoneCode = phoneScript(srcOf);
  const failures = [];
  const fail = what => failures.push('[for good] ' + what);
  const sb = new FakeSupabase(Date.UTC(2026, 9, 18, 15));
  sb.provision(SLUG);
  const s = sb.stores.get(SLUG);
  Object.assign(s, { pins: { pin: PIN }, phoneDirect: true, editorDirect: true, version: 1,
    profile: { timeZone: 'America/New_York', location: 'For good', abbr: 'FG', concept: 'roll-play' },
    state: { cycleDate: '2026-10-18', dayOfWeek: 'Sun', emergencyOverride: false, vendorPicks: {}, todaysLog: [] } });
  s.tables = checkCatalogTables({
    vendors: [{ name: 'Sysco', mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }],
    areas: [{ name: 'Walk-in', ord: 10 }],
    items: [{ id: 'ITEM-0001', name: 'Lime', primaryVendor: 'Sysco', pack: 'CS', par: 3, active: true, useMult: true, eligible: ['Sysco'], seq: 2 }],
    pickRows: [{ vendor: 'Sysco', id: 'ITEM-0001', area: 'Walk-in', shelfOrder: 10, seq: 2 }] });
  s.catalog = catalogFromTables(s);
  const noExec = { raw: () => { throw new Error('this test never uses /exec'); } };
  const phone = makePhone(phoneCode, sb, noExec);
  try {
    if (!(await phone.answer('ping')).ok) { fail('sign-in failed'); return { failures }; }
    const lime = r => r.ok && r.data.itemsPayload.items.find(i => i.id === 'ITEM-0001');
    let r = await phone.answer('quickEdit', { kind: 'par_today', vendor: 'Sysco', id: 'ITEM-0001', par: 9 });
    if (!lime(r) || lime(r).par !== 9 || lime(r).normalPar !== 3) fail('today par: ' + JSON.stringify(lime(r)));
    r = await phone.answer('setPar', { vendor: 'Sysco', id: 'ITEM-0001', parBefore: 3, par: 4 });
    if (!lime(r) || lime(r).par !== 4 || 'normalPar' in lime(r)) fail('for good: ' + JSON.stringify(r).slice(0, 160));
    if (s.tables.items[0].par !== 4 || s.catalog.items['ITEM-0001'].par !== 4) fail('the catalog par did not change');
    if (!(s.changeLog || []).some(l => l.label === 'Changed the par of "Lime" on a phone: 3 → 4')) fail('not logged: ' + JSON.stringify(s.changeLog));
    r = await phone.answer('setPar', { vendor: 'Sysco', id: 'ITEM-0001', parBefore: 3, par: 5 });
    if (r.ok || r.error !== 'CONFLICT' || s.tables.items[0].par !== 4) fail('a stale par was not refused: ' + JSON.stringify(r).slice(0, 120));
    r = await phone.answer('setPar', { vendor: 'Sysco', id: 'ITEM-0001', parBefore: 4, par: -1 });
    if (r.ok) fail('a negative par was taken');

    // The item sheet sends today's par as it showed it (audit #159). Ana sets one
    // while it's open: each of its three buttons is refused, then goes through
    // once the sheet has shown hers.
    const ana = makePhone(phoneCode, sb, noExec);
    await ana.answer('ping');
    const edit = more => Object.assign({ vendor: 'Sysco', id: 'ITEM-0001', parBefore: s.tables.items[0].par }, more);
    const inForce = () => s.tables.items[0].par + ' normal, ' + (s.quickEdits.filter(q => q.active).map(q => q.parAfter).join() || 'none') + ' today';
    let normal = 4;
    for (const [label, action, more, after] of [
      ['just today', 'quickEdit', { kind: 'par_today', par: 2 }, () => normal + ' normal, 2 today'],
      ['from now on', 'setPar', { par: 6 }, () => '6 normal, none today'],
      ['back to normal', 'quickEdit', { kind: 'par_today_clear', par: null }, () => normal + ' normal, none today']]) {
      for (const shown of [null, 9]) {
        await ana.answer('quickEdit', edit({ kind: 'par_today_clear' }));
        if (shown !== null) await ana.answer('quickEdit', edit({ kind: 'par_today', par: shown }));
        await phone.answer('getVendorItems', { vendor: 'Sysco' });
        await ana.answer('quickEdit', edit({ kind: 'par_today', par: 5 }));
        const send = todayBefore => phone.answer(action, edit(Object.assign({ todayBefore }, more, action === 'setPar' ? { parBefore: normal } : {})));
        r = await send(shown);
        if (r.ok || r.error !== 'CONFLICT' || inForce() !== normal + ' normal, 5 today') fail(label + ' over a par for today the sheet never showed: ' + (r.ok ? 'saved' : r.error) + ', ' + inForce());
        r = await send(5);
        if (!r.ok || inForce() !== after()) fail(label + ' once it was shown: ' + (r.ok ? 'saved' : r.error) + ', ' + inForce());
        normal = s.tables.items[0].par;
      }
    }
    // Ana changes the normal par while it's open: refused too, then the same.
    for (const [label, more, after] of [['just today', { kind: 'par_today', par: 2 }, '2 today'], ['back to normal', { kind: 'par_today_clear', par: null }, 'none today']]) {
      await ana.answer('quickEdit', edit({ kind: 'par_today', par: 5 }));
      const shown = s.tables.items[0].par, send = parBefore => phone.answer('quickEdit', edit(Object.assign({ todayBefore: 5, parBefore }, more)));
      await phone.answer('getVendorItems', { vendor: 'Sysco' });
      r = await ana.answer('setPar', { vendor: 'Sysco', id: 'ITEM-0001', parBefore: shown, par: shown + 1 });
      if (!r.ok) fail('Ana\'s new normal par: ' + r.error);
      await ana.answer('quickEdit', edit({ kind: 'par_today', par: 5 }));
      r = await send(shown);
      if (r.ok || r.error !== 'CONFLICT' || inForce() !== (shown + 1) + ' normal, 5 today') fail(label + ' over a normal par the sheet never showed: ' + (r.ok ? 'saved' : r.error) + ', ' + inForce());
      r = await send(shown + 1);
      if (!r.ok || inForce() !== (shown + 1) + ' normal, ' + after) fail(label + ' once it was shown: ' + (r.ok ? 'saved' : r.error) + ', ' + inForce());
    }
    // Hers lands while this phone's own read is still on its way, with an answer
    // from before: the press waits for that one, then reads again.
    await ana.answer('quickEdit', edit({ kind: 'par_today_clear' }));
    const net = phone.ctx.fetch;
    let land;
    phone.ctx.fetch = (url, opts) => { const out = net(url, opts); return new Promise(go => { land = () => go(out); }); };
    phone.forceFresh();
    const look = phone.answer('getVendorItems', { vendor: 'Sysco' });
    phone.ctx.fetch = net;
    await ana.answer('quickEdit', edit({ kind: 'par_today', par: 7 }));
    setTimeout(land, 5);
    r = await phone.answer('quickEdit', edit({ kind: 'par_today', par: 2, todayBefore: null }));
    await look;
    if (r.ok || r.error !== 'CONFLICT' || !/ 7 today$/.test(inForce())) fail('over hers, saved while a read was out: ' + (r.ok ? 'saved' : r.error) + ', ' + inForce());
    // A read out that runs into its 15 seconds ends the press: no second wait.
    let hang;
    phone.ctx.fetch = () => new Promise((go, no) => { hang = no; });
    phone.run('directExpire_(); directSnapshot_().catch(function () {}); 0');
    let asked = 0;
    phone.ctx.fetch = (url, opts) => { asked++; return net(url, opts); };
    const press = phone.answer('quickEdit', edit({ kind: 'par_today', par: 2, todayBefore: 7 }));
    setTimeout(() => hang(Object.assign(new Error('aborted'), { name: 'AbortError' })), 5);
    r = await press;
    phone.ctx.fetch = net;
    if (r.ok || r.error !== 'aborted' || asked) fail('a press into a read that hung: ' + (r.ok ? 'saved' : r.error) + ', ' + asked + ' more call(s)');
    // 0 for today ("don't order it") is a par too, not "none".
    await ana.answer('quickEdit', edit({ kind: 'par_today', par: 0 }));
    for (const [todayBefore, ok] of [[null, false], [0, true]]) {
      r = await phone.answer('quickEdit', edit({ kind: 'par_today', par: 2, todayBefore }));
      if (r.ok !== ok) fail('over a 0 for today, the sheet had shown ' + todayBefore + ': ' + (r.ok ? 'saved' : r.error) + ', ' + inForce());
    }
    // The same number set by both, or both back to normal: nothing to refuse.
    await ana.answer('quickEdit', edit({ kind: 'par_today', par: 5 }));
    r = await phone.answer('quickEdit', edit({ kind: 'par_today', par: 5, todayBefore: null }));
    if (!r.ok) fail('the same par for today, set by two: ' + r.error);
    await ana.answer('quickEdit', edit({ kind: 'par_today_clear' }));
    r = await phone.answer('quickEdit', edit({ kind: 'par_today_clear', par: null, todayBefore: 5 }));
    if (!r.ok) fail('back to normal, pressed by two: ' + r.error);

    // A list left open over midnight (audit #165): its edits carry its day, and
    // are refused whether this phone has read the new day yet or not.
    s.state.cycleDate = '2026-10-19'; s.state.dayOfWeek = 'Mon'; s.quickEdits = [];
    for (const read of [false, true]) {
      if (read) { phone.forceFresh(); await phone.answer('getVendorItems', { vendor: 'Sysco' }); }
      for (const more of [{ kind: 'par_today', par: 2, todayBefore: null }, { kind: 'add_today' }]) {
        r = await phone.answer('quickEdit', edit(Object.assign({ cycleDate: '2026-10-18' }, more)));
        if (r.ok || r.error !== 'STALE_CYCLE' || s.quickEdits.length) fail('yesterday\'s list, ' + more.kind + (read ? ', the new day read' : '') + ': ' + (r.ok ? 'saved' : r.error));
      }
    }
    r = await phone.answer('quickEdit', edit({ kind: 'par_today', par: 2, todayBefore: null, cycleDate: '2026-10-19' }));
    if (!r.ok) fail('the new day\'s list: ' + r.error);
  } catch (e) { fail('crashed: ' + e.stack); }
  return { failures };
}

// ---- Live counting (schema v5) ---------------------------------------------
// Two phones on one store, through the real DIRECT CLIENT code: the refresh
// tells Supabase who this device is and which vendor it has open, the other
// phone sees it (and the store's names), a save records who made it, a
// skipped name saves as nobody, and a Supabase without the v5 calls falls back
// to the v1 calls once and for the rest of the session.
async function liveSuite(srcOf, stores) {
  srcOf = srcOf || SRC;
  const server = compileStep4(srcOf);
  const phoneCode = phoneScript(srcOf);
  const failures = [];
  const stats = { stores: 0, presenceSeen: 0, savedBy: 0, fallbacks: 0 };
  const fail = (seed, scenario, what) => failures.push('seed ' + seed + ' [' + scenario + ']: ' + what);

  for (let seed = 1; seed <= stores; seed++) {
    const spec = makeStore(seed, { realistic: true });
    const sb = new FakeSupabase(spec.now);
    const key = sb.provision(SLUG);
    const side = makeSide(spec, server, sb, { connected: true, switched: true, key });
    const st = sb.stores.get(SLUG);
    st.phoneDirect = true;
    let vendor = null, item = null;
    try {
      const a = makePhone(phoneCode, sb, side), b = makePhone(phoneCode, sb, side);
      a.run("setLiveName_('Maria')");
      b.run("setLiveName_('Luis')");
      if (!(await a.answer('ping')).ok || !(await b.answer('ping')).ok) { fail(seed, 'live', 'sign-in failed'); continue; }
      for (const v of spec.vendors) {
        const r = await a.answer('getVendorItems', { vendor: v });
        if (r.ok && r.data.items && r.data.items.length) { vendor = v; item = r.data.items[0]; break; }
      }
      if (!vendor) continue;
      stats.stores++;

      // A opens the vendor; its next refresh says so, and B sees it.
      a.run("state.currentView = 'count'; state.countContext = { vendor: " + JSON.stringify(vendor) + ' };');
      a.forceFresh();
      await a.answer('getDashboard');
      if (a.calls.sb.indexOf('mog_snapshot2') < 0) fail(seed, 'live', 'phone A never sent mog_snapshot2');
      b.forceFresh();
      await b.answer('getDashboard');
      const live = JSON.parse(b.run('JSON.stringify(direct.live)'));
      if (!(live.presence || []).some(p => p.name === 'Maria' && p.vendor === vendor)) {
        fail(seed, 'live', 'B does not see Maria on ' + vendor + ': ' + JSON.stringify(live.presence));
      } else stats.presenceSeen++;
      if (JSON.stringify(live.people) !== '["Luis","Maria"]') fail(seed, 'live', 'names: ' + JSON.stringify(live.people));

      // A saves; B sees the count and who saved it.
      const saved = await a.answer('saveOnHand', { vendor, items: [{ id: item.id, onHand: 3 }] });
      if (!saved.ok) fail(seed, 'live', 'save failed: ' + saved.error);
      if (a.calls.sb.indexOf('mog_save_counts2') < 0) fail(seed, 'live', 'the save did not use mog_save_counts2');
      b.forceFresh();
      const bv = await b.answer('getVendorItems', { vendor });
      const bi = bv.ok && bv.data.items.find(i => i.id === item.id);
      if (!bi || bi.onHand !== 3) fail(seed, 'live', 'B does not see the count: ' + JSON.stringify(bi));
      const act = JSON.parse(b.run('JSON.stringify(direct.live.activity)'));
      if (!act.some(x => x.vendor === vendor && x.by === 'Maria')) fail(seed, 'live', 'activity: ' + JSON.stringify(act));
      else stats.savedBy++;

      // A leaves the vendor: the beat says so at once, with no tick needed.
      a.run("state.currentView = 'today'; liveBeat_();");
      await a.run('direct.snapFlight');
      b.forceFresh();
      await b.answer('getDashboard');
      if (JSON.parse(b.run('JSON.stringify(direct.live.presence)')).some(p => p.name === 'Maria' && p.vendor === vendor)) {
        fail(seed, 'live', 'B still sees Maria on ' + vendor + ' after she left it');
      }
      // A opens it again while a read is in flight: that read carries no
      // vendor, so the beat waits for it and then sends its own.
      a.forceFresh();
      const inFlight = a.answer('getDashboard');
      a.run("state.currentView = 'count'; liveBeat_();");
      await inFlight;
      await new Promise(r => setTimeout(r, 0));
      await a.run('direct.snapFlight');
      b.forceFresh();
      await b.answer('getDashboard');
      if (!JSON.parse(b.run('JSON.stringify(direct.live.presence)')).some(p => p.name === 'Maria' && p.vendor === vendor)) {
        fail(seed, 'live', 'a beat sent during a read in flight was lost: B does not see Maria back on ' + vendor);
      }

      // A device that skipped its name saves as nobody.
      const c = makePhone(phoneCode, sb, side);
      c.run("setLiveName_('')");
      await c.answer('ping');
      await c.answer('saveOnHand', { vendor, items: [{ id: item.id, onHand: 4 }] });
      const row = Array.from(sb.countsIn(st, st.state.cycleDate).values()).find(r => r.id === item.id && r.vendor === vendor);
      if (!row || row.countedBy !== null) fail(seed, 'live', 'a skipped name saved as ' + JSON.stringify(row && row.countedBy));
    } catch (e) { fail(seed, 'live', 'crashed: ' + e.stack); }

    // Supabase without schema v5: the v1 calls, found out once.
    if (!vendor) continue;
    try {
      sb.httpFor.mog_snapshot2 = 404;
      sb.httpFor.mog_save_counts2 = 404;
      const d = makePhone(phoneCode, sb, side);
      d.run("setLiveName_('Ana')");
      const answers = [await d.answer('ping')];
      d.forceFresh(); answers.push(await d.answer('getDashboard'));
      answers.push(await d.answer('saveOnHand', { vendor, items: [{ id: item.id, onHand: 2 }] }));
      d.forceFresh(); answers.push(await d.answer('getDashboard'));
      const bad = answers.find(r => !r.ok);
      if (bad) fail(seed, 'v4 only', 'an answer failed: ' + bad.error);
      if (d.run('direct.live.v5')) fail(seed, 'v4 only', 'still on the v5 calls');
      if (d.calls.sb.filter(f => f === 'mog_snapshot2').length !== 1) fail(seed, 'v4 only', 'mog_snapshot2 asked ' + d.calls.sb.filter(f => f === 'mog_snapshot2').length + ' times');
      if (d.calls.sb.indexOf('mog_save_counts2') >= 0) fail(seed, 'v4 only', 'tried mog_save_counts2 after finding out');
      if (d.calls.sb.indexOf('mog_snapshot') < 0 || d.calls.sb.indexOf('mog_save_counts') < 0) fail(seed, 'v4 only', 'v1 calls missing: ' + d.calls.sb.join(','));
      stats.fallbacks++;
    } catch (e) { fail(seed, 'v4 only', 'crashed: ' + e.stack); }
    finally { delete sb.httpFor.mog_snapshot2; delete sb.httpFor.mog_save_counts2; }
  }
  return { failures, stats };
}

// ---- The build placeholders -------------------------------------------------
function placeholderProblems(html) {
  const want = ['__MOG_THEME__', '__MOG_APPLE_TOUCH_ICON__',
                '/*__MOG_SUPABASE__*/null', '/* __MOG_ORDER_MATH__ build-injected */', '/*__MOG_STORE__*/null'];
  const out = want.map(p => [p, html.split(p).length - 1]).filter(([, n]) => n !== 1).map(([p, n]) => p + ' x' + n);
  // Retired with the store /exec deployments (Sheet retirement step 5).
  if (html.indexOf('__MOG_API_URL__') >= 0 || html.indexOf('MOG_API_URL') >= 0) out.push('__MOG_API_URL__ is back');
  return out;
}

// ---------------------------------------------------------------------------
(async function main() {
  let failed = 0;
  const res = await runSuite(null, STORES);
  const s = res.stats;
  console.log(`pwa_direct: ${s.stores} stores, ${s.compared} answers compared, ${s.writes} writes, ` +
    `${s.noClose} closes refused, ${s.staleDrains} stale drains, ${s.noPin} drains held until sign-in, ${s.quickEdits} quick edits`);
  if (res.failures.length) {
    failed++;
    console.log(`FAIL  ${res.failures.length} problem(s):`);
    for (const f of res.failures.slice(0, 15)) console.log('      ' + f);
  } else {
    console.log('PASS  phone answers == /exec answers (fresh and reused snapshots), before and after every write; never /exec itself');
  }
  if (!s.staleDrains || !s.writes || !s.quickEdits || !s.noClose || !s.noPin) {
    failed++; console.log('FAIL  fixtures never moved a cycle, wrote, made a quick edit, refused a close or held a drain');
  }

  const ph = placeholderProblems(SRC('template/index.html'));
  if (ph.length) { failed++; console.log('FAIL  template placeholders: ' + ph.join(', ')); }
  else console.log('PASS  template/index.html carries each of the five build placeholders exactly once, and no /exec address');

  const T = 'template/index.html';
  const CONTROLS = [
    { name: 'a quick edit sent without its cycle', scenario: 'quick edits',
      find: '          p_cycle_date: held.state.cycleDate, p_kind: payload.kind,', replace: '          p_cycle_date: null, p_kind: payload.kind,' },
    { name: 'a quick edit answers the list from before it', scenario: 'quick edits',
      find: "        data = { itemsPayload: vendorItemsFromSnapshot_(inputs, vendorNameFromInputs_(inputs, payload.vendor)), cycleDate: snap.state.cycleDate };" + NL + "        break;" + NL + "      }" + NL + "      case 'setPar': {",
      replace: "        data = { itemsPayload: vendorItemsFromSnapshot_(orderInputsFromSnapshot_(held), vendorNameFromInputs_(inputs, payload.vendor)), cycleDate: snap.state.cycleDate };" + NL + "        break;" + NL + "      }" + NL + "      case 'setPar': {" },
    { name: 'a queued save sent to the current cycle', scenario: 'stale drain',
      find: 'const cycle = payload.cycleDate && payload.cycleDate <= directCycleDate_() ? payload.cycleDate' + NL + '          : sendDay_(payload.cycleDate, ',
      replace: 'const cycle = sendDay_(null, ' },
    { name: 'saves not applied to the held snapshot', scenario: 'writes',
      find: '    const snap = direct.snap;' + NL + '    if (!snap || snap.state.cycleDate !== cycle) return;',
      replace: '    return;' },
    { name: 'Supabase down at sign-in never shows offline', scenario: 'supabase down',
      find: '        if (isNetworkError_(err)) setOffline_();', replace: '' },
    { name: 'an unknown store signs in anyway', scenario: 'not moved',
      find: '    if (!body.ok) throw envelopeError_(body);' + NL + "    direct.mode = 'direct';",
      replace: "    if (!body.ok && body.error !== 'Unknown store') throw envelopeError_(body);" + NL + "    direct.mode = 'direct';" },
    { name: 'USE_EXEC mid-session answered from the held snapshot', scenario: 'phones off',
      find: '      if (body.ok) return body.data;', replace: "      if (body.ok || body.error === 'USE_EXEC') return body.ok ? body.data : { catalogVersion: direct.catalogVersion, state: direct.snap.state, counts: direct.snap.counts };" },
    { name: 'history answered without Supabase', scenario: 'history',
      find: '        const h = await directHistory_(payload.dateFrom, payload.dateTo);', replace: '        const h = { rows: [] };' },
    { name: 'the phone takes commitReset', scenario: 'no close',
      find: "        throw new Error('Unknown action: ' + action);", replace: '        data = { logged: false };' + NL + '        break;' },
    { name: 'an empty PIN sent before sign-in', scenario: 'no PIN',
      find: "    if (!state.pin) throw new Error('NOT_SIGNED_IN');", replace: '' },
    { name: 'no sign-in again after the session expires', scenario: 'session',
      find: "if (body.error === 'SESSION_EXPIRED' && pass === 0) { direct.token = null; continue; }", replace: '' },
    { name: 'a snapshot without the catalog wipes the catalog', scenario: 'reads',
      find: '    if (data.catalog) {' + NL + '      direct.catalog = data.catalog;',
      replace: '    if (true) {' + NL + '      direct.catalog = data.catalog;' },
    { name: 'a lockout loses its flag', scenario: 'wrong PIN',
      find: '      e.lockout = true;', replace: '      e.lockout = false;' }
  ];
  for (const c of CONTROLS) {
    let r;
    try {
      const planted = F.plant(SRC(T), c.find, c.replace);
      r = await runSuite(file => (file === T ? planted : SRC(file)), Math.min(STORES, 14));
    } catch (e) {
      failed++;
      console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`);
      continue;
    }
    const hits = r.failures.filter(f => f.includes('[' + c.scenario + ']')).length;
    if (hits) console.log(`PASS  control "${c.name}" bites (${hits} in "${c.scenario}")`);
    else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite "${c.scenario}" (${r.failures.length} other: ${r.failures[0] || '-'})`); }
  }
  const fg = await forGoodSuite(null);
  if (fg.failures.length) {
    failed++;
    console.log(`FAIL  ${fg.failures.length} "from now on" problem(s):`);
    for (const f of fg.failures.slice(0, 10)) console.log('      ' + f);
  } else {
    console.log('PASS  "from now on": the catalog par changes and the today par ends; a stale or bad par, a par for today the sheet never showed and yesterday\'s list are refused');
  }
  for (const c of [{ name: 'from now on sends no par to check against', scenario: 'for good',
                     find: 'p_par_before: (payload.parBefore === undefined ? null : payload.parBefore),', replace: 'p_par_before: null,' },
                   { name: 'someone else\'s par for today goes without a word',
                     find: "payload.todayBefore)) throw new Error('CONFLICT');", replace: 'payload.todayBefore)) { /* saved over */ }' },
                   { name: 'a par of 0 for today reads as none',
                     find: 'changed(p == null ? null : Number(p), payload.todayBefore)', replace: 'changed(!p ? null : Number(p), payload.todayBefore)' },
                   { name: 'nor does a new normal par',
                     find: "payload.parBefore)) throw new Error('CONFLICT');", replace: 'payload.parBefore)) { /* saved over */ }' },
                   { name: 'the check looks at a read up to 3 seconds old',
                     find: '      directExpire_();' + NL + '    }' + NL + '    const held', replace: '    }' + NL + '    const held' },
                   { name: 'the check looks at a read that left before her save',
                     find: "      if (direct.snapFlight) await direct.snapFlight.catch(function (e) { if (e && e.name === 'AbortError') throw e; });" + NL, replace: '' },
                   { name: 'a read that hung is waited for twice',
                     find: "if (e && e.name === 'AbortError') throw e;", replace: '' },
                   { name: '"From now on" ends it without a word',
                     find: '        await quickEditBase_(payload);   // it ends a par for today too' + NL, replace: '' },
                   { name: 'two people setting the same par are refused',
                     find: ' && now !== payload.par; };', replace: '; };' },
                   { name: 'yesterday\'s list files on the new day',
                     find: "    if (payload.cycleDate && payload.cycleDate !== held.state.cycleDate) throw new Error('STALE_CYCLE');" + NL, replace: '' }]) {
    const r = await forGoodSuite(file => (file === T ? F.plant(SRC(T), c.find, c.replace) : SRC(file)));
    if (r.failures.length) console.log(`PASS  control "${c.name}" bites (${r.failures.length})`);
    else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite`); }
  }

  const live = await liveSuite(null, Math.min(STORES, 30));
  const ls = live.stats;
  console.log(`pwa_direct live: ${ls.stores} stores, presence seen ${ls.presenceSeen}, saved-by ${ls.savedBy}, v4 fallbacks ${ls.fallbacks}`);
  if (live.failures.length) {
    failed++;
    console.log(`FAIL  ${live.failures.length} live-counting problem(s):`);
    for (const f of live.failures.slice(0, 10)) console.log('      ' + f);
  } else if (!ls.presenceSeen || !ls.savedBy || !ls.fallbacks) {
    failed++;
    console.log('FAIL  live counting never exercised (no vendor with items?)');
  } else {
    console.log('PASS  live counting: presence and names reach the other phone, saves record who, v1 fallback once');
  }
  const LIVE_CONTROLS = [
    { name: 'the refresh does not say which vendor is open', scenario: 'live',
      find: 'p_vendor: open }', replace: 'p_vendor: null }' },
    { name: 'saves do not say who', scenario: 'live',
      find: "Object.assign({ p_by: liveName_() || null }, saveParams)", replace: "Object.assign({ p_by: null }, saveParams)" },
    { name: 'presence from the snapshot dropped', scenario: 'live',
      find: '      direct.live.presence = data.presence;', replace: '      direct.live.presence = [];' },
    { name: 'opening or leaving a vendor sends no beat', scenario: 'live',
      find: '    if (direct.snapFlight) direct.snapFlight.then(send, send); else send();', replace: '    return;' },
    { name: 'a beat during a read in flight is lost', scenario: 'live',
      find: '    if (direct.snapFlight) direct.snapFlight.then(send, send); else send();', replace: '    send();' },
    { name: 'a 404 asks for the v5 call again every time', scenario: 'v4 only',
      find: '        direct.live.v5 = false;' + NL, replace: '' }
  ];
  for (const c of LIVE_CONTROLS) {
    let r;
    try {
      const planted = F.plant(SRC(T), c.find, c.replace);
      r = await liveSuite(file => (file === T ? planted : SRC(file)), Math.min(STORES, 10));
    } catch (e) {
      failed++;
      console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`);
      continue;
    }
    const hits = r.failures.filter(f => f.includes('[' + c.scenario + ']')).length;
    if (hits) console.log(`PASS  control "${c.name}" bites (${hits} in "${c.scenario}")`);
    else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite "${c.scenario}" (${r.failures.length} other: ${r.failures[0] || '-'})`); }
  }

  const phPlanted = placeholderProblems(F.plant(SRC(T), '/* __MOG_ORDER_MATH__ build-injected */', ''));
  if (phPlanted.length) console.log('PASS  control "the order-math marker removed" bites');
  else { failed++; console.log('FAIL  control "the order-math marker removed" did NOT bite'); }

  console.log(failed ? `pwa_direct: ${failed} FAILED` : 'pwa_direct: ALL PASS');
  process.exit(failed ? 1 : 0);
})();
