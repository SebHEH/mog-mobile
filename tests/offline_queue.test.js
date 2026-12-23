'use strict';
// GATE: the offline save queue (audit 2026-12-02, items #45 and #46). The
// app's own code (enqueueSave_, the drain, saveBehindQueue_,
// flushDirtyToServer, retryRefusedSaves_, dropRefusedItems_, refreshBanner_),
// sliced from template/index.html and run against a fake server that applies
// saves in the order they ARRIVE, with a slow first call, an outage and the
// server's own refusals. Checks:
//   - #45: a count typed while an older queued count is still on its way
//     lands after it (the server keeps the newer one); counts merged into an
//     entry while it's being sent go again; a live save waits behind another
//     vendor's queued save; with no signal it's "saved offline";
//   - #46: an entry the server refuses for its content is set aside (the
//     ones behind it still go, one notice, the strip names it, no more
//     "Syncing" for it), tried again at the next app start or reconnect;
//     any other failure (an expired session, no signal) stops and keeps the
//     entry in order; a direct save that went through drops a refused
//     entry's older values for the same items;
//   - a count that went through is in the phone's copy of the list too, which
//     the count screen opens from (2026-12-23: it opened on the old number, and
//     a tap on + saved from that).
// Each has a planted-defect control.
//
// Run bare: node tests/offline_queue.test.js. A passing run ends with "offline_queue: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const T = 'template/index.html';
const SRC = file => F.source(null, file);
const CYCLE = '2026-12-02';
const QKEY = 'mog_abc123_save_queue';

function store() {
  const m = new Map();
  return {
    m,
    get length() { return m.size; },
    key: i => Array.from(m.keys())[i] === undefined ? null : Array.from(m.keys())[i],
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); }
  };
}

// The fake server: values per vendor and item, written in arrival order.
// latency(n) is the n-th call's delay in ms; down throws a network error;
// refuse(vendor) answers that vendor with the server's own refusal; fail
// answers every save with another error.
function server() {
  const s = { values: {}, arrivals: [], calls: 0, down: false, refuse: () => false, fail: null, latency: () => 1 };
  s.save = (vendor, items) => {
    const n = ++s.calls;
    return new Promise((resolve, reject) => setTimeout(() => {
      if (s.down) { reject(new TypeError('Failed to fetch')); return; }
      if (s.fail) { reject(new Error(s.fail)); return; }
      if (s.refuse(vendor)) { reject(new Error('Vendor is required.')); return; }
      for (const it of items) {
        (s.values[vendor] || (s.values[vendor] = {}))[it.id] = it.onHand;
        s.arrivals.push(vendor + ':' + it.id + '=' + it.onHand);
      }
      resolve({ saved: items.length, vendor, late: false });
    }, s.latency(n)));
  };
  return s;
}

function el() { return { textContent: '', cls: new Set(), classList: null }; }
function app(template, srv) {
  const elements = { 'offline-banner': el(), 'offline-banner-text-en': el(), 'offline-banner-text-es': el() };
  for (const k of Object.keys(elements)) {
    const e = elements[k];
    e.classList = { add: (...c) => c.forEach(x => e.cls.add(x)), remove: (...c) => c.forEach(x => e.cls.delete(x)),
                    toggle: (c, on) => (on ? e.cls.add(c) : e.cls.delete(c)), contains: c => e.cls.has(c) };
  }
  const toasts = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {} }, setTimeout, Promise, JSON, Date, Object, Math, String,
    toasts, srv, elements,
    window: { MOG_STORE: { ns: 'abc123' } },
    document: { getElementById: id => elements[id] || null },
    localStorage: store(),
    state: { lang: 'en', countContext: null, cache: { dashboard: null, vendorItems: {}, recap: null } },
    direct: { mode: 'direct', snap: { state: { cycleDate: CYCLE } } },
    offlineState: false,
    t: k => k,
    showToast: (msg, kind) => toasts.push({ msg, kind }),
    api: async (action, payload) => {
      if (action !== 'saveOnHand') throw new Error('unexpected call ' + action);
      return srv.save(payload.vendor, payload.items);
    },
    setDashboardFetchedAt_() {}, saveDraft() {}, clearDraft() {}, getReviewedSet: () => ({}), setReviewed() {},
    writeOfflineCache_() {}, cacheTargetPars() {},
    kept: {}, readVendorOfflineCache_: v => (ctx.kept[v] ? JSON.parse(ctx.kept[v]) : null), writeVendorOfflineCache_: (v, d) => { ctx.kept[v] = JSON.stringify(d); },
    fetchVendorItems_: async () => ({ items: [] }),
    pulseSaved_() {}   // the saved-count flash (gate ui_pass)
  };
  vm.createContext(ctx);
  const grab = (re, what) => { const m = re.exec(template); if (!m) throw new Error(what + ' not found'); return m[0]; };
  const code = [
    grab(/\n {2}const OFFLINE_SLOTS = \{[\s\S]*?\n {2}\};/, 'OFFLINE_SLOTS'),
    grab(/\n {4}msg: \{[\s\S]*?\n {4}\}\n/, 'T.msg').replace(/^\n {4}msg: /, 'var T = { msg: ').replace(/\n$/, ' };'),
    'let drainPromise_ = null;',
    slices(template, ['storeNs_', 'nsKey_', 'isNetworkError_', 'directCycleDate_', 'readSaveQueue_', 'writeSaveQueue_',
                      'refreshBanner_', 'enqueueSave_', 'pendingSaves_', 'isSaveRefusal_', 'retryRefusedSaves_', 'dropRefusedItems_',
                      'drainSaveQueue_', 'drainSaveQueueRun_', 'saveBehindQueue_', 'clearSentDirty_', 'flushDirtyToServer'])
  ].join('\n');
  vm.runInContext(code, ctx);
  return ctx;
}
const queueOf = ctx => JSON.parse(ctx.localStorage.getItem(QKEY) || '[]');
const count = (vendor, dirty) => ({ vendor, dirty: Object.assign({}, dirty), items: Object.keys(dirty).map(id => ({ id, onHand: null })), dateStr: CYCLE });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function problems(template) {
  const out = [];
  const bad = s => { if (out.length < 8) out.push(s); };
  let ctx, srv;
  const fresh = () => { srv = server(); ctx = app(template, srv); };
  try { fresh(); } catch (e) { return ['the code did not load: ' + e.message]; }

  // ---- #45: a newer count typed while the older queued one is on its way ----
  fresh();
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }]);
  srv.latency = n => (n === 1 ? 80 : 5);            // the queued send is slow, a direct one would be quick
  const drain = ctx.drainSaveQueue_();
  await wait(10);
  ctx.state.countContext = count('Sysco', { A: 6 });
  const r1 = await ctx.flushDirtyToServer({ quiet: true });
  await drain;
  if (!r1.ok) bad('the live save during a drain failed: ' + String(r1.error));
  if ((srv.values.Sysco || {}).A !== 6) bad('an older queued count landed after the newer one: the server kept ' + (srv.values.Sysco || {}).A + ' (#45), arrivals ' + srv.arrivals.join(' '));
  if (queueOf(ctx).length) bad('the queue was not emptied after the drain and the live save: ' + JSON.stringify(queueOf(ctx)));

  // Counts merged into an entry while it's being sent go again.
  fresh();
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }, { id: 'B', onHand: 1 }]);
  srv.latency = n => (n === 1 ? 40 : 5);
  const d2 = ctx.drainSaveQueue_();
  await wait(10);
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 7 }]);
  await d2;
  if ((srv.values.Sysco || {}).A !== 7 || (srv.values.Sysco || {}).B !== 1 || queueOf(ctx).length) bad('counts merged into an entry on its way were dropped: server ' + JSON.stringify(srv.values.Sysco) + ', queue ' + queueOf(ctx).length);

  // A live save waits behind another vendor's queued save; it went through, so no "saved offline".
  fresh();
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  ctx.state.countContext = count('Sysco', { A: 3 });
  const r3 = await ctx.flushDirtyToServer({});
  if (!r3.ok || srv.arrivals.join(' ') !== 'Baldor:X=2 Sysco:A=3') bad('a live save did not wait behind the queued one: ' + srv.arrivals.join(' '));
  if (ctx.toasts.some(x => x.msg === 'savedOffline')) bad('a save that went through said "saved offline"');

  // No signal: still queued, "saved offline".
  fresh();
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  srv.down = true;
  ctx.state.countContext = count('Sysco', { A: 4 });
  const r4 = await ctx.flushDirtyToServer({});
  const q4 = queueOf(ctx);
  if (!r4.ok || q4.length !== 2 || !ctx.toasts.some(x => x.msg === 'savedOffline')) bad('no signal behind the queue: ok ' + r4.ok + ', queue ' + q4.length + ', toasts ' + ctx.toasts.map(x => x.msg).join('|'));
  srv.down = false;
  await ctx.drainSaveQueue_();
  if (srv.arrivals.join(' ') !== 'Baldor:X=2 Sysco:A=4') bad('after the signal came back the queue was not sent in order: ' + srv.arrivals.join(' '));

  // ---- #46: a refused entry is set aside; the rest still go ----
  fresh();
  srv.refuse = v => v === 'Sysco';
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }]);
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  const res = await ctx.drainSaveQueue_();
  const q = queueOf(ctx);
  if ((srv.values.Baldor || {}).X !== 2) bad('a refused entry blocked the one behind it (#46)');
  if (q.length !== 1 || !q[0].failed || q[0].vendor !== 'Sysco') bad('the refused entry was not kept aside: ' + JSON.stringify(q));
  if (!ctx.toasts.some(x => x.msg.indexOf('syncRefused') === 0 && x.msg.indexOf('Sysco') > 0)) bad('no notice naming the refused list');
  if (res.stopped) bad('a refusal stopped the drain: ' + res.stopped);
  const banner = ctx.elements['offline-banner'];
  if (!banner.cls.has('show') || ctx.elements['offline-banner-text-en'].textContent.indexOf('refused') < 0 || ctx.elements['offline-banner-text-en'].textContent.indexOf('Sysco') < 0) bad('the strip does not name the refused list: "' + ctx.elements['offline-banner-text-en'].textContent + '"');
  const callsBefore = srv.calls, toastsBefore = ctx.toasts.length;
  await ctx.drainSaveQueue_();
  if (srv.calls !== callsBefore || ctx.toasts.length !== toastsBefore) bad('a refused entry is sent again and toasts "Syncing" on every drain');
  if (ctx.pendingSaves_().length) bad('a refused entry still counts as pending');
  // Tried again at the next app start / reconnect.
  srv.refuse = () => false;
  ctx.retryRefusedSaves_();
  await ctx.drainSaveQueue_();
  if ((srv.values.Sysco || {}).A !== 5 || queueOf(ctx).length) bad('a refused entry was not tried again after retryRefusedSaves_');

  // Another failure (an expired session) stops and keeps the order; nothing is set aside.
  fresh();
  srv.fail = 'SESSION_EXPIRED';
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }]);
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  const r5 = await ctx.drainSaveQueue_();
  const q5 = queueOf(ctx);
  if (r5.stopped !== 'error' || q5.length !== 2 || q5.some(e => e.failed) || srv.calls !== 1) bad('an expired session was treated as a refusal or skipped ahead: ' + JSON.stringify({ stopped: r5.stopped, q: q5.map(e => e.vendor + (e.failed ? '!' : '')), calls: srv.calls }));
  srv.fail = null;
  srv.down = true;
  const r6 = await ctx.drainSaveQueue_();
  if (r6.stopped !== 'network' || queueOf(ctx).some(e => e.failed)) bad('no signal was treated as a refusal');

  // A direct save that went through drops a refused entry's older values for the same items.
  fresh();
  srv.refuse = v => v === 'Sysco';
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }, { id: 'B', onHand: 3 }]);
  await ctx.drainSaveQueue_();
  srv.refuse = () => false;
  ctx.state.countContext = count('Sysco', { A: 8 });
  const r7 = await ctx.flushDirtyToServer({ quiet: true });
  ctx.retryRefusedSaves_();
  await ctx.drainSaveQueue_();
  if (!r7.ok || (srv.values.Sysco || {}).A !== 8 || (srv.values.Sysco || {}).B !== 3) bad('a refused entry sent its older value over a newer direct save: ' + JSON.stringify(srv.values.Sysco));

  // ---- The phone's own copy of the list takes a count that went through ----
  fresh();
  ctx.writeVendorOfflineCache_('Sysco', { items: [{ id: 'A', onHand: 12 }, { id: 'B', onHand: 2 }] });
  ctx.state.countContext = count('Sysco', { A: 30 });
  await ctx.flushDirtyToServer({ quiet: true });
  const kept = ctx.readVendorOfflineCache_('Sysco').items.map(i => i.id + '=' + i.onHand).join(' ');
  if (kept !== 'A=30 B=2') bad('the phone\'s copy of the list kept the old count after a save: ' + kept);
  return out;
}

const CONTROLS = [
  { name: 'a live save skips the queue (#45)', find: '        if (pendingSaves_().length || drainPromise_) {', replace: '        if (false) {' },
  { name: 'a merge does not mark the entry changed (#45)', find: '      queue[existingIdx].rev = (queue[existingIdx].rev || 0) + 1;\n', replace: '' },
  { name: 'the drain drops an entry merged while on its way (#45)',
    find: 'const after = readSaveQueue_(key).filter(e => !(e.id === entry.id && (e.rev || 0) === (entry.rev || 0)));',
    replace: 'const after = readSaveQueue_(key).filter(e => e.id !== entry.id);' },
  { name: 'no signal behind the queue is reported as sent (#45)', find: "      if (res.stopped === 'network') return true;", replace: "      if (res.stopped === 'network') return false;" },
  { name: 'a refusal blocks the queue (#46)', find: '          if (!isNetworkError_(err) && isSaveRefusal_(msg)) {', replace: '          if (false) {' },
  { name: 'any failure is taken as a refusal (#46)', find: '          if (!isNetworkError_(err) && isSaveRefusal_(msg)) {', replace: '          if (!isNetworkError_(err)) {' },
  { name: 'a refused entry is never tried again (#46)', find: '    queue.forEach(e => { delete e.failed; });\n', replace: '' },
  { name: 'a refused entry keeps values older than a direct save (#46)', find: '            dropRefusedItems_(ctx.vendor, directCycleDate_(), items);\n', replace: '' },
  { name: 'only a count saved offline reaches the phone\'s copy of the list', find: '        if (vCacheData && vCacheData.items) {', replace: '        if (queuedOffline && vCacheData && vCacheData.items) {' },
  { name: 'the strip hides a refusal (#46)', find: '    } else if (refused.length) {', replace: '    } else if (false) {' }
];

(async () => {
  try {
    // LF, as CI's Linux checkout has it: grab()'s patterns end on '\n', which a
    // Windows checkout (core.autocrlf) writes as '\r\n'.
    const template = SRC(T).replace(/\r\n/g, '\n');
    const fails = await problems(template);
    if (fails.length) {
      console.log('FAIL  ' + fails.length + ' problem(s):');
      for (const f of fails) console.log('  ' + f);
      process.exitCode = 1;
      return;
    }
    console.log('PASS  #45: a newer count lands after an older queued one; merged counts go again; a live save waits behind the queue; no signal is "saved offline"');
    console.log('PASS  #46: a refused list is set aside and named, the rest still go, retried at the next start; other failures stop in order');
    console.log('PASS  a count that went through is in the phone\'s copy of the list, which the count screen opens from');
    let missed = 0;
    for (const c of CONTROLS) {
      const planted = F.plant(template, c.find, c.replace);
      const caught = (await problems(planted)).length > 0;
      if (!caught) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) { process.exitCode = 1; return; }
    console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
    console.log('offline_queue: ALL PASS');
  } catch (e) {
    console.log('FAIL  ' + (e.stack || e));
    process.exitCode = 1;
  }
})();
