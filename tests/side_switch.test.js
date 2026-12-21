'use strict';
// GATE: one guide per location, BOH | FOH inside it (schema v41; app
// v0.44.0; Sebastian 2026-12-21, mockup option A). Checks:
//   - the server (fake_supabase.js, mirroring schema_v41.sql; the SQL itself
//     is pinned in Postgres by supabase/tests/smoke_v41.sql): Rosslyn BOH and
//     FOH are each other's other side; either side's PIN signs in at both
//     and the answer names the other side with its vendors today; a store
//     with no other side gets no "sibling" and refuses another store's PIN;
//     Manage's sign-in takes the other side's PIN too
//   - the app (template/index.html, sliced): directLogin_ keeps the answer's
//     sibling and a Store Reports sign-in drops it; the switch shows this
//     side pressed with its count and the other side as a button to its
//     page, BOH on the left; no switch without a sibling (or a bad slug);
//     a PIN kept at the other side is tried here, one kept at any other
//     store is not; the switch opens the other side on the same Manage page,
//     Order history or Settings, never with anything else in the address
// (The hub's side of it is gate hub_side.) Each has a planted-defect control.
//
// Run bare: node tests/side_switch.test.js. A passing run ends with "side_switch: ALL PASS".

const vm = require('vm');
const fs = require('fs');
const path = require('path');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const REPO = F.REPO;
const FAKE_SRC = fs.readFileSync(path.join(REPO, 'tests/fake_supabase.js'), 'utf8');
const NOW = Date.parse('2026-12-24T15:00:00Z');

function loadFake(src) {
  const m = { exports: {} };
  const req = p => require(p.indexOf('./') === 0 ? path.join(__dirname, p) : p);
  new Function('require', 'module', 'exports', '__dirname', src)(req, m, m.exports, __dirname);
  return m.exports;
}

// Rosslyn BOH and FOH (Thursday: BOH orders from 2 of its 3 vendors, FOH from
// 1 of 2) and Lei'd Poke Tysons FOH, alone at its place.
function world(Fk) {
  const sb = new Fk.FakeSupabase(NOW);
  const thu = [0, 0, 0, 1, 0, 0, 0], never = [0, 0, 0, 0, 0, 0, 0];
  for (const [slug, loc, concept, pin, side, vendors] of [
    ['rpr', 'Roll Play Rosslyn BOH', 'roll-play', '1111', 'BOH', [['Webstaurant', thu], ['Baldor', thu], ['Sysco', never]]],
    ['rprfo', 'Roll Play Rosslyn FOH', 'roll-play', '2222', 'FOH', [['Webstaurant', thu], ['Transfer', never]]],
    ['leidtysonsf', 'Lei\'d Poke Tysons FOH', 'leid', '3333', 'FOH', [['Elpis', thu]]]]) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    Object.assign(s, { profile: { timeZone: 'America/New_York', location: loc, abbr: slug.toUpperCase(), concept }, side,
      phoneDirect: true, editorDirect: true, closeDirect: true, pins: { pin, master: '9999' },
      tables: { vendors: vendors.map(([name, mults]) => ({ name, mults, cutoff: null })), areas: [], items: [], pickRows: [] },
      recipients: [],
      state: { cycleDate: '2026-12-24', dayOfWeek: 'Thu', emergencyOverride: false, vendorPicks: {}, todaysLog: [] } });
    sb.editorPublish(s);
  }
  return sb;
}

function serverProblems(fakeSrc) {
  const out = [];
  const bad = s => { if (out.length < 8) out.push('server: ' + s); };
  const sb = world(loadFake(fakeSrc));
  const login = (slug, pin) => sb.handle('mog_login', { p_slug: slug, p_pin: pin });
  let r = login('rprfo', '1111');
  if (!r.ok || r.data.authType !== 'store') bad('the BOH PIN does not sign in at FOH: ' + JSON.stringify(r).slice(0, 120));
  else if (JSON.stringify(r.data.sibling) !== JSON.stringify({ slug: 'rpr', side: 'BOH', vendorsToday: 2 })) bad('FOH\'s answer names ' + JSON.stringify(r.data.sibling) + ', not BOH with 2 vendors today');
  r = login('rpr', '2222');
  if (!r.ok || JSON.stringify(r.data.sibling) !== JSON.stringify({ slug: 'rprfo', side: 'FOH', vendorsToday: 1 })) bad('the FOH PIN at BOH: ' + JSON.stringify(r).slice(0, 160));
  r = login('leidtysonsf', '3333');
  if (!r.ok || 'sibling' in r.data) bad('a store with no other side: ' + JSON.stringify(r).slice(0, 120));
  r = login('leidtysonsf', '2222');
  if (r.ok || r.error !== 'Invalid PIN') bad('a store with no other side takes another store\'s PIN: ' + JSON.stringify(r).slice(0, 120));
  r = sb.handle('mog_editor_login', { p_slug: 'rpr', p_pin: '2222' });
  if (!r.ok) bad('Manage does not take the FOH PIN at BOH: ' + JSON.stringify(r).slice(0, 120));
  return out;
}

// The app's pieces, with the browser's storage and the server as plain stubs.
function app(template, slug, sibling, stored) {
  const ss = new Map(Object.entries(stored || {}));
  const ctx = {
    String, Object, JSON, encodeURIComponent, RegExp,
    window: { MOG_SUPABASE: { slug } },
    sessionStorage: { getItem: k => (ss.has(k) ? ss.get(k) : null), setItem: (k, v) => ss.set(k, String(v)), removeItem: k => ss.delete(k) },
    state: { lang: 'en' },
    t: k => ({ sideVendorsToday: '{n} vendors today', sideVendorToday: '1 vendor today', sideLabel: 'Side' }[k] || k),
    escapeHtml: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    envelopeError_: b => new Error(b.error),
    adoptSnapshot_: () => {},
    direct: { sibling: sibling, sr: false }
  };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['storeSlug_', 'pinSessionHere_', 'siblingSide_', 'sideSwitchHtml_', 'directLogin_', 'directSrLogin_']), ctx);
  return ctx;
}

async function appProblems(template) {
  const out = [];
  const bad = s => { if (out.length < 8) out.push('app: ' + s); };

  // directLogin_ keeps the answer's sibling; a Store Reports sign-in drops it.
  let c = app(template, 'rpr', null, {});
  c.state.pin = '1111';
  c.directFetch_ = async () => ({ ok: true, data: { token: 't', sibling: { slug: 'rprfo', side: 'FOH', vendorsToday: 5 } } });
  await c.directLogin_();
  if (!c.direct.sibling || c.direct.sibling.slug !== 'rprfo') bad('directLogin_ did not keep the answer\'s sibling');
  c.directFetch_ = async () => ({ ok: true, data: { token: 't2' } });
  await c.directSrLogin_('a'.repeat(64));
  if (c.direct.sibling !== null) bad('a Store Reports sign-in kept a sibling: ' + JSON.stringify(c.direct.sibling));

  // The switch at BOH: BOH pressed with 8, FOH a button to rprfo with 5, BOH first.
  c = app(template, 'rpr', { slug: 'rprfo', side: 'FOH', vendorsToday: 5 }, {});
  let h = c.sideSwitchHtml_(8, 'view-side-switch');
  const iB = h.indexOf('>BOH<'), iF = h.indexOf('>FOH<');
  if (!(iB > 0 && iF > iB)) bad('at BOH, BOH is not on the left: ' + h);
  if (!/class="on" aria-pressed="true"><span class="ss-side">BOH<\/span><span class="ss-sub">8 vendors today<\/span>/.test(h)) bad('at BOH, BOH is not the pressed side with 8 vendors today: ' + h);
  if (!/aria-pressed="false" data-side-go="rprfo"><span class="ss-side">FOH<\/span><span class="ss-sub">5 vendors today<\/span>/.test(h)) bad('at BOH, FOH is not a button to rprfo with 5 vendors today: ' + h);
  if (h.indexOf('side-switch view-side-switch') < 0) bad('the class for Today is missing: ' + h);
  // At FOH: BOH still on the left, now the button; 1 vendor reads singular.
  c = app(template, 'rprfo', { slug: 'rpr', side: 'BOH', vendorsToday: 1 }, {});
  h = c.sideSwitchHtml_(0, '');
  if (!(h.indexOf('data-side-go="rpr"><span class="ss-side">BOH<') > 0 && h.indexOf('>BOH<') < h.indexOf('>FOH<'))) bad('at FOH, BOH is not a button on the left: ' + h);
  if (h.indexOf('1 vendor today') < 0 || h.indexOf('0 vendors today') < 0) bad('at FOH, the counts read wrong: ' + h);
  // No switch without a sibling, or with a slug that isn't a store's.
  if (app(template, 'leidtysonsf', null, {}).sideSwitchHtml_(3, '') !== '') bad('a switch with no sibling');
  if (app(template, 'rpr', { slug: '../x', side: 'FOH', vendorsToday: 1 }, {}).sideSwitchHtml_(3, '') !== '') bad('a switch to a slug that is not a store\'s');

  // The kept PIN: this store's, its other side's, and nobody else's.
  const kept = (here, slug, sib) => app(template, here, null, Object.assign({ mog_pin_session: '1111', mog_pin_session_slug: slug },
    sib == null ? {} : { mog_pin_session_sib: sib })).pinSessionHere_();
  if (kept('rpr', 'rpr', 'rprfo') !== '1111') bad('the PIN kept at this store is not tried');
  if (kept('rprfo', 'rpr', 'rprfo') !== '1111') bad('the PIN kept at the other side is not tried here');
  if (kept('tnyt', 'rpr', 'rprfo') !== '') bad('a PIN kept at another store is tried (audit #54)');
  if (kept('tnyt', 'rpr', '') !== '') bad('an empty other side lets any store try the PIN');

  // The switch opens the other side on the same Manage page, Order history or
  // Settings; anything else in the address stays behind. The name and the
  // side used last go along.
  const go = hash => {
    const ls = new Map([['mog_name_rpr', 'Ana']]);
    const ctx = {
      String, encodeURIComponent,
      window: { MOG_SUPABASE: { slug: 'rpr' }, location: { hash, href: '' } },
      document: { querySelectorAll: () => [] },   // the pill's slide (gate ui_pass)
      localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) },
      state: { currentView: 'manage', isManagerMode: false },
      direct: { sibling: { slug: 'rprfo', side: 'FOH', vendorsToday: 5 } },
      leaveManage_: proceed => proceed(),
      leaveAppScreen_: async () => true
    };
    vm.createContext(ctx);
    // MANAGE_PAGES_ sits inside the app's script, not at its top level: read its object as written.
    const pages = /const MANAGE_PAGES_ = (\{[^}]*\});/.exec(template);
    if (!pages) throw new Error('MANAGE_PAGES_ not found in the template');
    vm.runInContext(slices(template, ['storeSlug_', 'liveNameKey_', 'liveName_', 'siblingSide_', 'goSide_', 'managePageFor_']) +
                    '\nvar MANAGE_PAGES_ = ' + pages[1] + ';', ctx);
    ctx.goSide_('rprfo');
    return new Promise(r => setImmediate(() => r({ href: ctx.window.location.href, ls })));
  };
  let g = await go('#items');
  if (g.href !== '../rprfo/#items') bad('from Items, the switch opens ' + g.href + ', not ../rprfo/#items');
  if (g.ls.get('mog_name_rprfo') !== 'Ana' || g.ls.get('mog_last_side') !== 'FOH' || g.ls.get('mog_hub_last_slug') !== 'rprfo')
    bad('the name or the side used last did not go along: ' + JSON.stringify(Array.from(g.ls)));
  if ((g = await go('#history')).href !== '../rprfo/#history') bad('from Order history, the switch opens ' + g.href);
  if ((g = await go('#healthcheck')).href !== '../rprfo/#overview') bad('the old Health check address opens ' + g.href);
  if ((g = await go('#sr=' + 'a'.repeat(64))).href !== '../rprfo/') bad('a Store Reports code went along: ' + g.href);
  if ((g = await go('')).href !== '../rprfo/') bad('from Today, the switch opens ' + g.href);
  return out;
}

async function problems(template, fakeSrc) {
  let out = [];
  try { out = out.concat(serverProblems(fakeSrc)); } catch (e) { out.push('server: did not run: ' + e.message); }
  try { out = out.concat(await appProblems(template)); } catch (e) { out.push('app: did not run: ' + e.message); }
  return out;
}

const CONTROLS = [
  { name: 'the fake ignores the other side\'s PIN', where: 'fake',
    find: "                 : this.siblingPinOk(slug, pin) ? 'store' : null;\n      if (!type) {\n        s.failCount++;\n        if (s.failCount >= 5) { s.lockedUntil = this.nowMs + 300000; return { ok: false,",
    replace: "                 : null;\n      if (!type) {\n        s.failCount++;\n        if (s.failCount >= 5) { s.lockedUntil = this.nowMs + 300000; return { ok: false," },
  { name: 'the fake pairs stores at different places', where: 'fake',
    find: '      if (concept(o) === concept(s) && !!o.isTest === !!s.isTest && place(o) === place(s)) out.push(sl);',
    replace: '      if (!!o.isTest === !!s.isTest) out.push(sl);' },
  { name: 'directLogin_ drops the sibling', where: 'app',
    find: '    direct.sibling = body.data.sibling || null;\n', replace: '' },
  { name: 'a Store Reports sign-in keeps the last sibling', where: 'app',
    find: '    direct.sibling = null;   // no PIN to carry to the other side\n', replace: '' },
  { name: 'the switch keeps the pressed side first, FOH left at FOH', where: 'app',
    find: '    if (mine === \'FOH\') parts.reverse();\n', replace: '' },
  { name: 'the switch takes any slug', where: 'app',
    find: "    return (s && /^[a-z0-9]{2,20}$/.test(String(s.slug || '')) && (s.side === 'BOH' || s.side === 'FOH')) ? s : null;",
    replace: "    return (s && (s.side === 'BOH' || s.side === 'FOH')) ? s : null;" },
  { name: 'a PIN kept at any store is tried', where: 'app',
    find: "      return (!slug || slug === storeSlug_() || (!!sib && sib === storeSlug_())) ? pin : '';",
    replace: "      return pin;" },
  { name: 'the switch always opens Today', where: 'app',
    find: "      window.location.href = '../' + encodeURIComponent(slug) + '/' + keep;",
    replace: "      window.location.href = '../' + encodeURIComponent(slug) + '/';" },
  { name: 'the switch carries anything in the address', where: 'app',
    find: "      const keep = (MANAGE_PAGES_[page] || page === 'history' || page === 'settings') ? '#' + page : '';",
    replace: "      const keep = window.location.hash || '';" }
];

(async () => {
  try {
    const template = F.source(null, 'template/index.html');
    const fails = await problems(template, FAKE_SRC);
    if (fails.length) {
      console.log('FAIL  ' + fails.length + ' problem(s):');
      for (const f of fails) console.log('  ' + f);
      process.exitCode = 1;
      return;
    }
    console.log('PASS  either side\'s PIN signs in at both; the answer names the other side; the switch and the kept PIN');
    let missed = 0;
    for (const c of CONTROLS) {
      const t = c.where === 'app' ? F.plant(template, c.find, c.replace) : template;
      const k = c.where === 'fake' ? F.plant(FAKE_SRC, c.find, c.replace) : FAKE_SRC;
      if (!(await problems(t, k)).length) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) process.exitCode = 1;
    else {
      console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
      console.log('side_switch: ALL PASS');
    }
  } catch (e) {
    console.log('FAIL  ' + (e.stack || e));
    process.exitCode = 1;
  }
})();
