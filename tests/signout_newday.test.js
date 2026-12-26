'use strict';
// GATE: what Sign out keeps and drops, and Today taking a new day (audit
// 2026-12-02, items #43, #47 and #44; app v0.38.0). The app's own code
// (clearAllOfflineState_, onSignOutClick_, signOut,
// maybeBackgroundRefreshDashboard_), sliced from template/index.html and run
// with stubs and an in-memory localStorage / sessionStorage. Checks:
//   - #43: Sign out keeps this store's save queue (counts saved offline and
//     not sent yet), and drops every other cache of this store; another
//     store's keys are untouched;
//   - #43: with counts waiting, Sign out asks first, and Cancel signs
//     nothing out; with none waiting it doesn't ask;
//   - #47: Sign out drops the manager PIN, manager mode and the Manage
//     session token (and its language); #120: Exit manager does as well;
//   - #44: a background refresh that brings a new day loads Today with it
//     (and drops the vendors' cached items) instead of keeping yesterday's
//     list; the same day still repaints as before;
//   - #168: on a computer Today stays beside an open list, whose edits drop
//     the cached list: the next refresh loads it. On a phone nothing does.
// Each has a planted-defect control.
//
// Run bare: node tests/signout_newday.test.js. A passing run ends with "signout_newday: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const T = 'template/index.html';
const SRC = file => F.source(null, file);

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

function app(template, answer) {
  const calls = { pin: 0, api: 0, confirm: [], loadToday: [], rendered: [] };
  const ctx = {
    console, calls,
    window: { MOG_STORE: { ns: 'abc123' } },
    localStorage: store(), sessionStorage: store(),
    state: { pin: '1234', location: 'Test', locAbbr: 'T', isManagerMode: true, currentTab: 'today', lang: 'en',
             cache: { dashboard: null, vendorItems: { Sysco: { items: [] } }, historyDates: null, historyVendors: {},
                      invoices: null, recap: null, recipients: null },
             recipients: null, recipientsDirty: false, recipientsAddOpen: false, _bgRefreshInFlight: false,
             lastLiveSig: '', lastContactsSig: '' },
    direct: { mode: 'direct', token: 'tok' },
    t: k => k,
    showConfirm: async o => { calls.confirm.push(o); return ctx.confirmAnswer; },
    confirmAnswer: true,
    directInvalidate_() {}, setDashboardFetchedAt_() {}, stopCutoffTick_() {}, resetManage_() {},
    showPinScreen() { calls.pin++; },
    api: async () => { calls.api++; return answer; },
    uiIsInteractive_: () => false, userScrolledAway_: () => false,
    dashboardsDiffer_: () => true, liveSignature_: () => '', contactsSignature_: () => '',
    writeOfflineCache_() {}, getReviewedSet: () => ({}), reviewedKey: d => 'r_' + d,
    todayOnScreen_: () => ctx.state.currentView !== 'count' || !!ctx.desk, todayScroller_: () => ctx.scroller || null,
    directSignedIn_: () => ctx.direct.mode === 'direct',
    renderToday(d) { calls.rendered.push(d); if (ctx.scroller) ctx.scroller.scrollTop = 0; },   // drawn anew, it starts at the top
    loadToday: async d => { calls.loadToday.push(d); }
  };
  vm.createContext(ctx);
  // OFFLINE_SLOTS sits inside the page's wrapper, so sliceConst can't reach it.
  const slots = /\n {2}const OFFLINE_SLOTS = \{[\s\S]*?\n {2}\};/.exec(template);
  if (!slots) throw new Error('OFFLINE_SLOTS not found');
  vm.runInContext(slots[0] + '\n' +
    slices(template, ['storeNs_', 'nsKey_', 'siblingSide_', 'otherQueueKey_', 'readSaveQueue_', 'clearAllOfflineState_', 'onSignOutClick_', 'signOut', 'exitManagerMode',
                      'maybeBackgroundRefreshDashboard_', 'repaintToday_']), ctx);
  return ctx;
}

function seed(ctx) {
  const L = ctx.localStorage, S = ctx.sessionStorage;
  L.setItem('mog_abc123_save_queue', JSON.stringify([{ vendor: 'Sysco', cycleDate: '2026-12-02', items: [{ id: 'A', onHand: 7 }] }]));
  L.setItem('mog_abc123_cache_dashboard', '{}');
  L.setItem('mog_abc123_cache_vendor_Sysco', '{}');
  L.setItem('mog_other9_save_queue', '[1]');
  L.setItem('mog_edit_token', 'editor-token');
  L.setItem('mog_edit_lang', 'es');
  L.setItem('mog_pin', '1234');
  S.setItem('mog_pin_session', 'x');
  S.setItem('mog_master_pin', '9999');
  S.setItem('mog_master_active', '1');
}

async function problems(template) {
  const out = [];
  const bad = s => { if (out.length < 6) out.push(s); };
  let ctx;
  try { ctx = app(template, null); } catch (e) { return ['the code did not load: ' + e.message]; }

  // #43 / #47: Sign out with a count waiting, confirmed.
  seed(ctx);
  await ctx.onSignOutClick_();
  const L = ctx.localStorage, S = ctx.sessionStorage;
  if (ctx.calls.confirm.length !== 1) bad('Sign out with a count waiting did not ask first');
  if (ctx.calls.pin !== 1) bad('a confirmed Sign out did not sign out');
  if (!L.getItem('mog_abc123_save_queue')) bad('Sign out deleted the unsent counts (#43)');
  if (L.getItem('mog_abc123_cache_dashboard') || L.getItem('mog_abc123_cache_vendor_Sysco')) bad("Sign out kept this store's caches");
  if (!L.getItem('mog_other9_save_queue')) bad("Sign out touched another store's keys");
  if (S.getItem('mog_master_pin') || S.getItem('mog_master_active') || ctx.state.isManagerMode) bad('Sign out kept the manager PIN or manager mode (#47)');
  if (L.getItem('mog_edit_token') || L.getItem('mog_edit_lang')) bad('Sign out kept the Manage session (#47)');
  if (S.getItem('mog_pin_session') || L.getItem('mog_pin')) bad('Sign out kept the store PIN');

  // #120: Exit manager drops the manager PIN and the Manage session too, and
  // keeps the unsent counts.
  ctx = app(template, null);
  seed(ctx);
  ctx.window.location = { href: 'https://x.test/mog-mobile/rpr/' }; ctx.URL = URL;
  ctx.exitManagerMode();
  if (ctx.localStorage.getItem('mog_edit_token') || ctx.localStorage.getItem('mog_edit_lang')) bad('Exit manager kept the Manage session (#120)');
  if (ctx.sessionStorage.getItem('mog_master_pin') || ctx.window.location.href !== 'https://x.test/mog-mobile/?force_picker=1' || !ctx.localStorage.getItem('mog_abc123_save_queue'))
    bad('Exit manager kept the manager PIN, did not go to the store list, or dropped the unsent counts');

  // Cancel: nothing signed out.
  ctx = app(template, null);
  seed(ctx);
  ctx.confirmAnswer = false;
  await ctx.onSignOutClick_();
  if (ctx.calls.pin !== 0 || !ctx.localStorage.getItem('mog_edit_token')) bad('Cancel on the Sign out question still signed out');

  // Nothing waiting: no question.
  ctx = app(template, null);
  seed(ctx);
  ctx.localStorage.removeItem('mog_abc123_save_queue');
  await ctx.onSignOutClick_();
  if (ctx.calls.confirm.length !== 0 || ctx.calls.pin !== 1) bad('Sign out with nothing waiting asked a question or did not sign out');

  // The other side's counts are waiting (audit #111): asked too, and kept.
  ctx = app(template, null);
  seed(ctx);
  ctx.localStorage.removeItem('mog_abc123_save_queue');
  ctx.localStorage.setItem('mog_ns_rpr', 'other9');
  ctx.direct.sibling = { slug: 'rpr', side: 'BOH', vendorsToday: 1 };
  await ctx.onSignOutClick_();
  if (ctx.calls.confirm.length !== 1 || !ctx.localStorage.getItem('mog_other9_save_queue')) bad("Sign out with the other side's counts waiting did not ask, or deleted them (#111)");

  // #44: a refresh bringing a new day.
  const next = { date: '2026-12-03', vendors: [{ name: 'Baldor', status: 'not_started' }] };
  ctx = app(template, next);
  ctx.state.cache.dashboard = { date: '2026-12-02', vendors: [{ name: 'Sysco', status: 'not_started' }] };
  for (const reason of ['tick', 'visibility', 'stale-cache']) {
    ctx.calls.loadToday.length = 0;
    ctx.state.cache.vendorItems = { Sysco: { items: [] } };
    await ctx.maybeBackgroundRefreshDashboard_(reason);
    if (ctx.calls.loadToday.length !== 1 || ctx.calls.loadToday[0] !== next) bad('a new day on a ' + reason + ' refresh did not load Today with it (#44)');
    if (Object.keys(ctx.state.cache.vendorItems).length) bad("a new day kept yesterday's vendor items (" + reason + ')');
  }
  // The same day: repainted as before, no reload.
  const same = { date: '2026-12-02', vendors: [{ name: 'Sysco', status: 'counting' }] };
  ctx = app(template, same);
  ctx.state.cache.dashboard = { date: '2026-12-02', vendors: [{ name: 'Sysco', status: 'not_started' }] };
  ctx.scroller = { scrollTop: 240 };
  await ctx.maybeBackgroundRefreshDashboard_('tick');
  if (ctx.calls.loadToday.length !== 0 || ctx.calls.rendered[0] !== same || ctx.scroller.scrollTop !== 240) bad('the same day no longer repaints in place');
  // #168: an edit dropped the cards. Today on screen loads them again by itself; under a phone's
  // open list, or behind the PIN screen, nothing is even asked for.
  for (const [what, view, desk, signedIn, loads] of [['a computer: Today beside an open list', 'count', true, true, 1], ['Today itself', 'today', false, true, 1],
                                                     ['a phone: Today under an open list', 'count', false, true, 0], ['the PIN screen', 'today', false, false, 0]]) {
    ctx = app(template, same);
    ctx.desk = desk; ctx.state.currentView = view;
    if (!signedIn) ctx.direct.mode = null;
    await ctx.maybeBackgroundRefreshDashboard_('tick');
    if (ctx.calls.loadToday.length !== loads || ctx.calls.api !== loads) bad(what + ' (#168): loaded ' + ctx.calls.loadToday.length + ' times, asked ' + ctx.calls.api + ', not ' + loads);
  }
  return out;
}

const CONTROLS = [
  { name: "Sign out ignores the other side's counts",
    find: ' + (otherKey ? readSaveQueue_(otherKey).length : 0);',
    replace: ';' },
  { name: 'Sign out deletes the save queue again',
    find: "      if (k && k.indexOf(prefix) === 0 && k !== queue) localStorage.removeItem(k);",
    replace: "      if (k && k.indexOf(prefix) === 0) localStorage.removeItem(k);" },
  { name: 'Sign out no longer asks with counts waiting',
    find: '    if (waiting && !(await showConfirm(',
    replace: '    if (false && !(await showConfirm(' },
  { name: 'Sign out keeps the manager PIN',
    find: "(audit #47).\n    try {\n      sessionStorage.removeItem('mog_master_pin');\n      sessionStorage.removeItem('mog_master_active');",
    replace: '(audit #47).\n    try {' },
  { name: 'Sign out keeps the Manage session',
    find: "    state.isManagerMode = false;\n    localStorage.removeItem('mog_edit_token');",
    replace: '    state.isManagerMode = false;' },
  { name: 'Exit manager keeps the Manage session',
    find: "      localStorage.removeItem('mog_hub_last_slug');\n      localStorage.removeItem('mog_edit_token');\n",
    replace: "      localStorage.removeItem('mog_hub_last_slug');\n" },
  { name: 'a new day is dropped again',
    find: '        state.cache.vendorItems = {};\n        await loadToday(data);\n        return;',
    replace: '        return;' },
  { name: 'Today jumps to the top when it is drawn again', find: '    if (scroller) scroller.scrollTop = top;', replace: '    ' },
  { name: 'Today beside an open list never loads again (#168)', find: '    if (noCards() || state.currentTab', replace: '    if (!state.cache.dashboard || state.currentTab' },
  { name: 'nor when its answer is there (#168)', find: 'if (noCards()) return; // got', replace: 'if (!state.cache.dashboard) return; // got' },
  { name: 'a phone loads Today under its open list (#168)', find: '(directSignedIn_() && todayOnScreen_());', replace: 'directSignedIn_();' },
  { name: 'the PIN screen asks for Today (#168)', find: '(directSignedIn_() && todayOnScreen_());', replace: 'todayOnScreen_();' },
  { name: "a new day keeps yesterday's vendor items",
    find: '        state.cache.vendorItems = {};\n        await loadToday(data);',
    replace: '        await loadToday(data);' }
];

(async () => {
  let failed = 0;
  const html = SRC(T);
  const main = await problems(html);
  if (main.length) { failed++; console.log('FAIL  ' + main.join('\n      ')); }
  else console.log('PASS  Sign out keeps unsent counts (asking first), drops this store\'s caches, the manager PIN and the Manage session; ' +
                   'a refresh bringing a new day loads Today with it');
  for (const c of CONTROLS) {
    let res;
    try { res = await problems(F.plant(html, c.find, c.replace)); }
    catch (e) { failed++; console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`); continue; }
    if (res.length) console.log(`PASS  control "${c.name}" bites (${res[0].slice(0, 110)})`);
    else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite`); }
  }
  console.log(failed ? `signout_newday: ${failed} FAILED` : 'signout_newday: ALL PASS');
  process.exit(failed ? 1 : 0);
})();
