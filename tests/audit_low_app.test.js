'use strict';
// GATE: the store app's LOW audit items (audit 2026-12-02, #50 to #56; app
// v0.41.0, store cache v87, hub cache v12). The app's and the store worker's
// own code, sliced from template/index.html and template/sw.js and run with
// stubs. Checks:
//   - #50: an EN / ES switch from Settings leaves no Manage page loaded in the
//     old language (it reloads when opened again); one on screen reloads now;
//   - #51: the worker caches the icon CSS, and serves the
//     cached app over a 404 or 500 (GitHub Pages mid-deploy), not over a 200;
//   - #52: a snapshot read that was out while this phone saved a count keeps
//     the saved count, not the older one the read brought back;
//   - #54: Sign out forgets the "Who's counting?" name; a PIN kept in the tab
//     by another store is never tried here (one kept by an older app, with no
//     store, still is);
//   - #55: the screen-reader labels follow the language;
//   - #56: the store page and the hub name a favicon that exists;
//   - audit 2026-12-22, #118: Sign out forgets the name at the other side too;
//     #119: a typed count over 100000 leaves the last number; #121: a store
//     update leaves the hub's caches, #131: and the other stores' pages; #122:
//     neither worker keeps a failed icon file; #132: Manage's PIN card sends
//     one PIN for Enter pressed twice, and its button works when it's back;
//   - #73: an unsaved edit in the open Manage page, or recipients not saved:
//     the browser asks before a reload, the worker hears "busy", and the
//     update pill asks before it reloads;
//   - #137: on a browser's first visit the worker finishes activating and
//     reloads nothing (the reload it asked for waited for it to finish), and a
//     page left open since then still takes the next version.
//   - #138: a PIN changed in HQ while a Manage page is open: after the new PIN
//     its unsaved edits are still there, a page with none loads fresh, and an
//     app update doesn't reload the PIN screen over them; the page's own PIN
//     card leaves them there too;
//   - #141: Manage's PIN card says why it's up when there was no answer, in
//     the language its EN / ES switch is on, and Editor Home uses no CSS token
//     nobody sets;
//   - #145: a store opened for the first time on a device that knows the hub
//     has no update to offer, and none reloads a sign-in from Store Reports;
//   - #159: the item sheet shows the pars of now, not the count row's, and its
//     three buttons send the ones it showed; refused, or its answer lost, it
//     reads them again;
//   - #165: refused because a new day began, the list is the new day's before
//     the next try can start; so is one the look, a pull or a save read again,
//     but not one whose rows wait for a cursor in a box; one opened while Today
//     is still on yesterday has its items' day, and never a copy kept from the
//     day before; that news doesn't cover an error still on screen;
//   - #159: a read that left before a save's answer doesn't replace it;
//   - the app's page declares no function twice: the later one wins, in silence.
// Each has a planted-defect control.
//
// Run bare: node tests/audit_low_app.test.js. A passing run ends with "audit_low_app: ALL PASS".

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const T = 'template/index.html';
const SW = 'template/sw.js';
const HUBSW = 'sw.js';
const ES = 'apps-script/EditorShell.html';
const EH = 'apps-script/EditorHome.html';
const SRC = file => F.source(null, file);

function store(init) {
  const m = new Map(Object.entries(init || {}));
  return {
    m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); }
  };
}

// ---- #50 ----
function langCase(template, view) {
  const calls = { left: 0, opened: [], rendered: [] };
  const ctx = {
    state: { lang: 'en', currentView: view, managePage: 'items', cache: { dashboard: null } },
    setLang(l) { ctx.state.lang = l; },
    renderToday() {}, rerenderHistory_() {},
    renderSettings() { calls.rendered.push('settings'); }, renderCount() {}, renderReview() {},
    leaveManage_(go) { calls.left++; go(); },
    openManage_(p) { calls.opened.push(p); ctx.state.managePage = p; }
  };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['changeLang_']), ctx);
  ctx.changeLang_();
  return { ctx, calls };
}

// ---- #51 ----
async function swCase(sw, resp, cached, fns) {
  const puts = [], asked = [];
  const shell = { match: async k => (k === './index.html' ? cached : null), put: async (k, v) => { puts.push(['shell', k, v]); } };
  const runtime = { match: async () => null, put: async (k, v) => { puts.push(['runtime', k, v]); } };
  const ctx = {
    SHELL_CACHE: 'shell', RUNTIME_CACHE: 'runtime', console,
    caches: { open: async n => (n === 'shell' ? shell : runtime) },
    fetch: async a => { asked.push(a); return resp; },
    Response: function (body, init) { this.body = body; this.status = (init || {}).status; }
  };
  vm.createContext(ctx);
  vm.runInContext(slices(sw, fns || ['handleNavigation_', 'handleCdnAsset_']), ctx);
  return { ctx, puts, asked };
}

// ---- #121, #131 ---- rprfo's whole worker, activated over these caches and open pages; what the caches hold after
async function activateCase(sw, start, pages) {
  const on = {}, m = new Map(Object.entries(start).map(([k, v]) => [k, new Set(v)]));
  const abs = u => new URL(u, 'https://x/rprfo/').href;
  const open = async k => {
    if (!m.has(k)) m.set(k, new Set());
    const c = m.get(k);
    return { match: async u => (c.has(abs(u)) ? {} : undefined), put: async u => { c.add(abs(u)); }, keys: async () => [...c], delete: async u => c.delete(abs(u)) };
  };
  const ctx = {
    console, URL, setTimeout: f => setImmediate(f), Response: function () {},
    self: { registration: { scope: 'https://x/rprfo/' }, addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {},
            clients: { claim: async () => {}, matchAll: async () => pages || [] } },
    caches: { keys: async () => [...m.keys()], delete: async k => m.delete(k), open }
  };
  vm.createContext(ctx);
  vm.runInContext(sw, ctx);
  let done;
  on.activate({ waitUntil: p => { done = p; } });
  await done;
  m.delete('mog-migrations');
  return Object.fromEntries([...m].map(([k, v]) => [k, [...v]]));
}

// ---- #137 ---- a first visit: the page's reload waits for the worker to finish activating. Did it finish, and the reloads it asked for
async function firstVisitCase(sw) {
  let reloads = 0, finished = false;
  activateCase(sw, {}, [{ url: 'https://x/rprfo/', postMessage() {}, navigate() { reloads++; return new Promise(() => {}); } }]).then(() => { finished = true; });
  for (let i = 0; i < 50; i++) await new Promise(r => setImmediate(r));
  return [finished, reloads].join();
}
// The updates a page has heard of after its worker changed once, then twice.
function changesCase(template, controller) {
  const on = {}, ctx = { URL, location: { href: 'https://x/rprfo/?a=1#items' }, appUpdateReady: false, heard: 0, showAppUpdatePill_() { ctx.heard++; }, document: { getElementById: () => null },
    navigator: { serviceWorker: { controller, addEventListener: (t, f) => { on[t] = f; } } } };
  vm.createContext(ctx);
  vm.runInContext((/let hadController = .*;/.exec(template) || [''])[0] + '\n' + slices(template, ['wireAppUpdateWatch_']) + '\nwireAppUpdateWatch_();', ctx);
  on.controllerchange();
  const once = ctx.heard;
  on.controllerchange();
  return [once, ctx.heard].join();
}

// ---- #159, #165 ---- the item sheet over a count row that still says par 1: what it shows,
// what a button sends, and, refused, what is said and which day the list is on
async function sheetCase(code, cat, today, button, refusal) {
  const els = {}, sent = [], said = [];
  let reads = 0, now = '2026-12-24', busy = false, expired = 0;
  const ctx = {
    state: { cache: {}, countContext: { vendor: 'Sysco', dateStr: '2026-12-24', dirty: {}, items: [{ id: 'A', name: 'Lime', pack: 'CS', par: 1 }] } },
    direct: { editorDirect: true, catalog: { items: { A: { par: cat } } }, snap: { state: { cycleDate: '2026-12-24', todayEdits: { pars: today === null ? {} : { A: today } } } } },
    $: id => els[id] || null, closeQeSheet_() {}, showConfirm: async () => true, t: k => k, escapeHtml: s => String(s), fmtQty_: v => String(Number(v)),
    openQeSheet_(html) { for (const m of html.matchAll(/<\w+[^>]* id="([^"]+)"[^>]*?(?: value="([^"]*)")?>/g)) els[m[1]] = { value: m[2], addEventListener: (e, f) => { els[m[1]].tap = f; } }; ctx.html = html; },
    api: async (action, payload) => {
      sent.push([action, payload]);
      if (refusal === 'its read is the new day\'s') { now = '2026-12-25'; throw new Error('STALE_CYCLE'); }
      if (refusal !== 'none') throw new Error(refusal);
      now = '2026-12-25';
      return { itemsPayload: { items: [] } };
    },
    directExpire_() { expired++; }, directSnapshot_: async () => { reads++; }, directCycleDate_: () => now,
    liveRefreshCount_: async () => { now = '2026-12-25'; said.push(busy ? 'refreshed' : 'refreshed with the buttons free'); },
    setDashboardFetchedAt_() {}, loadDraft: () => ({}), cacheTargetPars() {}, renderCount() {},
    showBusy() { busy = true; }, hideBusy() { busy = false; }, isNetworkError_: e => e.message === 'no answer', showToast: m => { said.push(m); }
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  ctx.openItemSheet_('A');
  const shows = els['qe-par'].value + ' | ' + /<p class="name-help">(.*?)<\/p>/.exec(ctx.html)[1];
  els['qe-par'].value = '2';
  if (els[button]) await els[button].tap();
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  const p = (sent[0] || [])[1] || {};
  return { shows, sent: [(sent[0] || [])[0], p.kind, p.par, p.parBefore, p.todayBefore, p.cycleDate].map(String).join(), said: said.join(), reads, expired, busy, day: ctx.state.countContext.dateStr };
}
// A list left open over midnight, read again by the 10-second look or a pull: its day, the count
// it shows (3 yesterday, none yet on the new day) and what is said. "first": it never loaded.
async function newDayCase(code, how, par, typing, error) {
  const said = [], none = () => {}, box = { tagName: 'INPUT' }, first = how === 'first';
  const ctx = {
    state: { lang: 'en', currentView: 'count', countContext: Object.assign({ vendor: 'Sysco', dirty: {}, items: [] },
      first ? {} : { dateStr: '2026-12-24', emergencyOverride: false, overrideMult: 0, items: [{ id: 'A', onHand: 3, par: 4, targetPar: 4 }] }) },
    navigator: {}, document: { activeElement: typing ? box : null }, $: () => ({ contains: e => e === box }),
    t: k => (k === 'newDay' ? 'a new day has started' : k), fetchVendorItems_: async () => { await new Promise(r => setImmediate(r)); return { items: [{ id: 'A', onHand: null, par: par, targetPar: par }] }; }, directCycleDate_: () => '2026-12-25',
    loadDraft: () => ({}), cacheTargetPars: none, renderCount: none, paintItem_: none, paintProgress_: none, renderLiveBanner_: none,
    listSplit_: () => ({ shown: [], elsewhere: [], backups: [] }), drawnItemIds_: () => '', elseSig_: none, bkSig_: none, showToast: Object.assign(m => { said.push(m); }, { errorUntil_: error ? Infinity : 0 })
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  await (how === 'pull' ? ctx.revalidateOrderItems_('Sysco', 'count') : ctx.liveRefreshCount_());
  const c = ctx.state.countContext;
  return [c.dateStr, c.items[0].onHand, said.join()].map(String).join(' | ');
}
// The day a list opens on: from the read its items came with, or Today's, or this phone's clock.
async function listDayCase(code, snapDay, todayDay) {
  const none = () => {}, ctx = {
    console, state: { cache: { vendorItems: {}, dashboard: todayDay ? { date: todayDay } : null } }, $: none, liveVendor_: none, showView: none, liveBeat_: none, setCountBreadcrumb_: none,
    readVendorOfflineCache_: none, renderSkeleton_: none, fetchVendorItems_: async () => ({ items: [] }), directCycleDate_: () => snapDay, todayStr_: () => 'the phone\'s clock',
    loadDraft: () => ({}), cacheTargetPars: none, renderCount: none, renderError: none
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  await ctx.openCount('Sysco');
  return ctx.state.countContext.dateStr;
}
// The message at the bottom: news after an error, after a plain message, and once the error is gone.
function toastCase(template) {
  let now = 1000;
  const el = { classList: { add() {}, remove() {} } }, shown = [];
  const ctx = { state: { lang: 'es' }, $: () => el, requestAnimationFrame() {}, setTimeout() {}, clearTimeout() {}, Date: { now: () => now } };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['showToast', 'sayUpdated_']), ctx);
  const news = () => { ctx.sayUpdated_(['x', 'y']); shown.push(el.textContent); };
  ctx.showToast('late', 'error', 9000); now += 8900; news(); now += 101; news();
  ctx.showToast('late', 'error', 9000); ctx.showToast('synced', 'success'); news();
  return shown.join(' | ');
}
// The lists kept for a quick open, over a new day: in memory (made again from the read that brought
// the day) and on the phone, where Today can still be on yesterday.
function keptCase(template) {
  const kept = store(), made = [], read = day => ctx.adoptSnapshot_({ catalogVersion: 'c1', state: { cycleDate: day } });
  const ctx = {
    console, localStorage: kept, nsKey_: k => k, OFFLINE_SLOTS: { VENDOR: 'v_' }, todayStr_: () => 'the phone\'s clock', direct: null,
    state: { cache: { vendorItems: { Sysco: 'before the first read' }, dashboard: { date: 'mon' } } }, liveName_: () => '', setLiveName_() {}, liveNameKey_: () => 'n', pendingSaves_: () => [],
    prefetchTodaysVendors_() { made.push(ctx.direct.snap.state.cycleDate + (Date.now() - ctx.direct.snapAt < 3000 ? '' : ', by another read')); ctx.state.cache.vendorItems.Sysco = 'made'; }
  };
  vm.createContext(ctx);
  vm.runInContext(/\n {2}const direct = \{[\s\S]*?\n {2}\};/.exec(template)[0].replace('const direct', 'direct') + '\n' +
    slices(template, ['adoptSnapshot_', 'directCycleDate_', 'readVendorOfflineCache_', 'writeVendorOfflineCache_', 'isFreshVendor_', 'readOfflineCache_', 'writeOfflineCache_']), ctx);
  Object.assign(ctx.direct, { catalogVersion: 'c1', catalog: {}, mode: 'direct' });
  const has = () => String(ctx.state.cache.vendorItems.Sysco) + '/' + String(ctx.readVendorOfflineCache_('Sysco')), out = [];
  read('mon'); out.push(has());
  ctx.state.cache.vendorItems.Sysco = 'mon'; ctx.writeVendorOfflineCache_('Sysco', 'mon'); read('mon'); out.push(has());
  read('tue'); out.push(has());                                                   // Today still says mon
  ctx.writeVendorOfflineCache_('Sysco', 'tue'); out.push(has());
  return out.join(' ') + ' ' + made.join();
}

// ---- #119 ---- what the box shows and what was kept after typing raw over a saved 5
function typeCase(template, raw, was) {
  const kept = [];
  const ctx = { state: { countContext: { items: [{ id: 'A', onHand: was }] } }, updateItem: (id, v) => { kept.push(v); } };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['onCountInputChange']), ctx);
  const input = { value: raw, closest: () => ({ getAttribute: () => 'A' }) };
  ctx.onCountInputChange(input);
  return JSON.stringify([input.value, kept]);
}

// ---- #132, #138, #141 ---- Manage's own PIN card (EditorShell.html): the PINs sent, what it says
// (in English / in Spanish: the card's language switch shows one of the two)
function pinCard(shell) {
  const els = {}, sent = [];
  const el = id => els[id] || (els[id] = { id, value: '', innerHTML: '', disabled: false, hidden: true, focus() {},
    removeAttribute() {}, setAttribute() {}, classList: { toggle() {}, remove() {} } });
  const run = { withSuccessHandler(f) { run.ok = f; return run; }, withFailureHandler(f) { run.fail = f; return run; }, editorAuth(pin) { sent.push(pin); }, editorPing() {} };
  const ctx = { window: {}, document: { documentElement: { classList: { remove() {} } } }, google: { script: { run } }, MOG_TOKEN: null,
    mgeEl_: el, mgeGetLang_: () => 'en', mgeStoreToken_() {}, mgeRunCb_() {},
    mgeApplyConcept_() {}, mgeApplyLang_() {}, mgeIsPhone_: () => false, mgeStoredToken_: () => 'old', mgeClearToken_() {} };
  vm.createContext(ctx);
  vm.runInContext(slices(shell, ['mgeEsc_', 'mgeShow_', 'mgeHide_', 'mgeErr_', 'mgeSubmit_', 'mgeOnAuth_', 'mgeOnAuthFail_', 'mgeStartGate_', 'mgeTryToken_', 'mgeReshowGate_', 'mgeSetLeaveGuard_']), ctx);
  const enter = pin => { el('mge-pin').value = pin; el('mge-pin').onkeydown({ keyCode: 13 }); };
  const says = () => ['en', 'es'].map(l => (new RegExp('<span class="mge-' + l + '">(.*?)</span>').exec(el('mge-err').innerHTML) || [])[1]).filter(Boolean).join(' / ');
  return { ctx, el, sent, run, enter, says };
}

// ---- #73 ---- what the worker hears, then a tap on the update pill: before and after the page's own question
async function guardCase(template, unsaved, recipients) {
  const on = {}, calls = { reloads: 0, asked: 0 };
  const ctx = {
    state: { currentView: recipients ? 'recipients' : 'manage', recipientsDirty: !!recipients }, hadController: true,
    $: () => ({ contentWindow: { MGE_LEAVE_GUARD: unsaved ? go => { calls.go = go; } : null } }),
    document: { getElementById: () => ({ classList: { contains: () => true }, addEventListener: (t, f) => { on.tap = f; } }) },
    navigator: { serviceWorker: { addEventListener: (t, f) => { on[t] = f; } } }, location: { reload() { calls.reloads++; } },
    countsAreDirty_: () => false, showConfirm: async () => { calls.asked++; return false; }, t: k => k
  };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['leaveManage_', 'manageGuard_', 'leaveAppScreen_', 'wireSwBusyProtocol_', 'wireAppUpdateWatch_']) +
    '\nwireSwBusyProtocol_(); wireAppUpdateWatch_();', ctx);
  const tick = () => new Promise(r => setImmediate(r));
  let busy = null;
  on.message({ data: { type: 'mog-busy-check' }, ports: [{ postMessage: m => { busy = m.busy; } }] });
  on.tap(); await tick();
  const before = calls.reloads;
  if (calls.go) { calls.go(); await tick(); }
  return [busy, before, calls.reloads, calls.asked].join();
}
// ---- #138 ---- a PIN changed in HQ while a Manage page is open, found by the
// page's own call (asked) or by the app's read: how often the page loads again
// once the new PIN is in, and whether an app update may reload before that.
async function newPinCase(template, unsaved, asked) {
  let loads = 0;
  const load = () => { loads++; };
  const frame = { src: 'https://x/rprfo/editor/items.html?embed=1', getAttribute: () => 'editor/items.html?embed=1', setAttribute: load,
    contentWindow: { MGE_LEAVE_GUARD: unsaved ? () => {} : null, location: { replace: load } } };
  const ctx = {
    console, URLSearchParams, localStorage: store(), setTimeout() {}, history: { replaceState() {} },
    window: { location: { hash: '#items', pathname: '/rprfo/', search: '' } },
    document: { documentElement: { classList: { add() {}, remove() {} } }, querySelectorAll: () => [] },
    $: id => (id === 'manage-frame' ? frame : { style: {} }),
    state: { currentView: 'manage', managePage: 'items', lang: 'en' }, direct: { token: 'old' },
    directLogin_: async () => { throw new Error('Invalid PIN'); }, directSignedIn_: () => false,
    updateRail_() {}, stopCutoffTick_() {}, markManage_() {}, openNamePickerIfNeeded_() {}, editorAvailable_: () => true,
    switchTab: async tab => { ctx.state.currentView = tab; }, showView: view => { ctx.state.currentView = view; }
  };
  vm.createContext(ctx);
  vm.runInContext(/const MANAGE_PAGES_ = \{[^}]*\};/.exec(template)[0] + /\n {2}window\.MOG_SHELL = \{[\s\S]*?\n {2}\};/.exec(template)[0] + '\n' +
    slices(template, ['showMainApp', 'countsAreDirty_', 'managePageFor_', 'manageQuery_', 'manageGuard_', 'leaveAppScreen_', 'openManage_', 'safeToAutoReload_']), ctx);
  if (asked) await ctx.window.MOG_SHELL.token('old');
  const mayReload = ctx.safeToAutoReload_();
  await ctx.showMainApp();
  return [loads, ctx.state.currentView, mayReload].join();
}
// Today tapped over recipients not saved: it asks, and a yes drops them for
// good, so the browser doesn't ask about them later on.
async function tabCase(template, yes) {
  const went = [];
  const ctx = { isSwitchingTab: false, state: { currentView: 'recipients', recipientsDirty: true, countContext: null },
    countsAreDirty_: () => false, showConfirm: async () => yes, t: k => k, switchTab: tab => { went.push(tab); } };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['requestSwitchTab', 'leaveAppScreen_']), ctx);
  await ctx.requestSwitchTab('today');
  return [went.join(), ctx.state.recipientsDirty].join();
}
// The browser's own question: does this file's beforeunload ask?
function unloadCase(html, unsaved) {
  const line = /window\.addEventListener\('beforeunload', .*\);/.exec(html);
  let ask = null, asked = false;
  vm.runInNewContext(line ? line[0] : '', { MGE_LEAVE_GUARD: unsaved ? () => {} : null, state: { recipientsDirty: unsaved }, window: { addEventListener: (t, f) => { ask = f; } } });
  if (ask) ask({ preventDefault() { asked = true; } });
  return asked;
}
const answer = (status, type) => ({ ok: status >= 200 && status < 300 && type !== 'opaque', status, type, clone() { return this; } });

// ---- #52 ----
async function snapCase(template) {
  let release;
  const ctx = {
    console, window: {}, localStorage: store(),
    direct: null, state: { cache: {} }, prefetchTodaysVendors_() {},
    DIRECT_REUSE_MS: 5000,
    liveDeviceId_: () => 'd', liveName_: () => '', liveVendor_: () => '',
    setLiveName_() {}, liveNameKey_: () => 'n', pendingSaves_: () => [],
    liveCall_: () => new Promise(r => { release = r; })
  };
  vm.createContext(ctx);
  const dir = /\n {2}const direct = \{[\s\S]*?\n {2}\};/.exec(template);
  if (!dir) throw new Error('const direct not found');
  vm.runInContext(dir[0].replace('const direct', 'direct') + '\n' +
    slices(template, ['adoptSnapshot_', 'directSnapshot_', 'applySavedCounts_', 'savedLately_', 'savedSince_']), ctx);
  const d = ctx.direct;
  d.catalogVersion = 'c1'; d.catalog = { v: 1 };
  const counts = [{ vendor: 'Sysco', id: 'A', onHand: 5 }, { vendor: 'Sysco', id: 'B', onHand: 2 }];
  d.snap = { catalogVersion: 'c1', catalog: d.catalog, state: { cycleDate: '2026-12-02' }, counts: JSON.parse(JSON.stringify(counts)) };
  // The 10-second read starts, then this phone saves A = 6 while it's out.
  const read = ctx.directSnapshot_();
  ctx.applySavedCounts_('2026-12-02', [{ vendor: 'Sysco', id: 'A', onHand: 6 }]);
  ctx.savedLately_('2026-12-02', [{ vendor: 'Sysco', id: 'A', onHand: 6 }]);
  // ...and the read's answer, from before the save, comes back with A = 5.
  release({ catalogVersion: 'c1', state: { cycleDate: '2026-12-02' }, counts: JSON.parse(JSON.stringify(counts)) });
  await read;
  const a = d.snap.counts.find(c => c.id === 'A');
  const b = d.snap.counts.find(c => c.id === 'B');
  // A read that starts after the save takes the server's answer as it is.
  d.snapAt = 0;   // the next tick's directExpire_
  const read2 = ctx.directSnapshot_();
  release({ catalogVersion: 'c1', state: { cycleDate: '2026-12-02' }, counts: [{ vendor: 'Sysco', id: 'A', onHand: 9 }] });
  await read2;
  const after = (d.snap.counts.find(c => c.id === 'A') || {}).onHand;
  // A read is out; the answer of a par set for today comes, then a count is saved, then the read's.
  d.snapAt = 0;
  const read3 = ctx.directSnapshot_();
  ctx.adoptSnapshot_({ catalogVersion: 'c1', state: { cycleDate: '2026-12-02', par: 3 }, counts: [{ vendor: 'Sysco', id: 'A', onHand: 9 }] });
  ctx.applySavedCounts_('2026-12-02', [{ vendor: 'Sysco', id: 'A', onHand: 7 }]);
  ctx.savedLately_('2026-12-02', [{ vendor: 'Sysco', id: 'A', onHand: 7 }]);
  release({ catalogVersion: 'c1', state: { cycleDate: '2026-12-02', par: 1 }, counts: [{ vendor: 'Sysco', id: 'A', onHand: 9 }] });
  const got = await read3, late = [d.snap.state.par, got.state.par, d.snap.counts[0].onHand].join();
  return { a: a && a.onHand, b: b && b.onHand, after, late, kept: d.saves.length };
}

// ---- #54 ----
function signOutCase(template, sibling) {
  const ctx = {
    console,
    window: { MOG_SUPABASE: { slug: 'rprfo' }, MOG_STORE: { ns: 'abc' } },
    localStorage: store({ mog_name_rprfo: 'Ana', mog_name_rpr: 'Bo', mog_name_tnyt: 'Cy' }),
    sessionStorage: store({ mog_pin_session: '1234', mog_pin_session_slug: 'rprfo' }),
    state: { cache: {}, isManagerMode: false },
    direct: { mode: 'direct', token: 't', sibling: sibling || null },
    directInvalidate_() {}, setDashboardFetchedAt_() {}, stopCutoffTick_() {}, resetManage_() {},
    clearAllOfflineState_() {}, showPinScreen() {}
  };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['storeSlug_', 'liveNameKey_', 'siblingSide_', 'signOut']), ctx);
  try { ctx.signOut(); } catch (e) { /* the rest of signOut's stubs */ }
  return ctx;
}
function pinCase(template, slugKept) {
  const s = { mog_pin_session: '1234' };
  if (slugKept !== undefined) s.mog_pin_session_slug = slugKept;
  const ctx = { window: { MOG_SUPABASE: { slug: 'rprfo' } }, sessionStorage: store(s) };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['storeSlug_', 'pinSessionHere_']), ctx);
  return ctx.pinSessionHere_();
}

// ---- #55 ----
function labelCase(template) {
  const els = [
    { a: { 'data-aria-en': 'Back', 'data-aria-es': 'Atrás', 'aria-label': 'Back' } },
    { a: { 'data-title-en': 'Manage', 'data-title-es': 'Administrar', title: 'Manage' } }
  ];
  for (const e of els) { e.getAttribute = k => (k in e.a ? e.a[k] : null); e.setAttribute = (k, v) => { e.a[k] = v; }; }
  const app = { classList: { toggle() {} } };
  const ctx = {
    state: {}, localStorage: store(),
    document: {
      getElementById: () => app,
      querySelectorAll: sel => els.filter(e => (sel === '[data-aria-en]' ? 'data-aria-en' in e.a : 'data-title-en' in e.a))
    }
  };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['setLang']), ctx);
  ctx.setLang('es');
  const es = [els[0].a['aria-label'], els[1].a.title];
  ctx.setLang('en');
  return { es, en: [els[0].a['aria-label'], els[1].a.title] };
}

async function suite(src) {
  const fails = [];
  const bad = (what, got) => fails.push(what + (got === undefined ? '' : ' :: ' + JSON.stringify(got)));
  const template = src[T], sw = src[SW];

  // #50
  try {
    const off = langCase(template, 'settings');
    if (off.ctx.state.lang !== 'es') bad('#50 the language changes', off.ctx.state.lang);
    if (off.ctx.state.managePage !== null) bad('#50 a Manage page left behind Settings is dropped, so it reloads in the new language', off.ctx.state.managePage);
    if (off.calls.opened.length) bad('#50 nothing opens from Settings', off.calls.opened);
    if (off.calls.rendered.indexOf('settings') < 0) bad('#50 Settings redraws');
    const on = langCase(template, 'manage');
    if (on.calls.left !== 1 || on.calls.opened.join() !== 'items') bad('#50 a Manage page on screen reloads (asking first)', on.calls);
  } catch (e) { bad('#50 threw: ' + e.message); }
  for (const id of ['settings-lang', 'lang-btn']) {
    if (template.indexOf("$('" + id + "').addEventListener('click', changeLang_)") < 0) bad('#50 ' + id + ' uses changeLang_');
  }

  // #51
  try {
    const cachedShell = { cached: true };
    let r = await swCase(sw, answer(404, 'basic'), cachedShell);
    let out = await r.ctx.handleNavigation_({});
    if (out !== cachedShell) bad('#51 a 404 serves the cached app', out);
    r = await swCase(sw, answer(500, 'basic'), cachedShell);
    out = await r.ctx.handleNavigation_({});
    if (out !== cachedShell) bad('#51 a 500 serves the cached app', out);
    r = await swCase(sw, answer(404, 'basic'), null);
    out = await r.ctx.handleNavigation_({});
    if (!out || out.status !== 404) bad('#51 a 404 with nothing cached is shown as it is', out);
    const fresh = answer(200, 'basic');
    r = await swCase(sw, fresh, cachedShell);
    out = await r.ctx.handleNavigation_({});
    if (out !== fresh || !r.puts.some(p => p[0] === 'shell')) bad('#51 a 200 is served and cached', r.puts);
  } catch (e) { bad('#51 threw: ' + e.message); }

  // #51, #122: the store worker's icon files, and the hub's
  try {
    const req = { url: 'https://cdn.jsdelivr.net/x.css' };
    for (const [who, code, fn] of [['store', sw, 'handleCdnAsset_'], ['hub', src[HUBSW], 'cacheFirst_']]) {
      const ask = async resp => { const r = await swCase(code, resp, null, [fn]); return { r, out: await r.ctx[fn](req, 'runtime') }; };
      const css = answer(200, 'cors');
      let g = await ask(css);
      if (g.out !== css || !g.r.puts.some(p => p[0] === 'runtime' && p[1] === req)) bad('#51 ' + who + ': the icon CSS is cached', g.r.puts);
      if (g.r.asked[0] !== req.url) bad('#122 ' + who + ': the icon CSS is asked for by address (CORS), so its status can be read');
      for (const no of [answer(503, 'cors'), answer(0, 'opaque')]) {
        g = await ask(no);
        if (g.out !== no || g.r.puts.length) bad('#122 ' + who + ': a failed or unreadable icon file is not kept', g.r.puts);
      }
    }
  } catch (e) { bad('#122 threw: ' + e.message); }

  // #149: Back on the PIN screen opens the hub as ?force_picker=1
  try {
    const kept = new Map([['https://x/', 'the hub']]), key = k => (typeof k === 'string' ? k : k.url);
    const cache = { match: async k => kept.get(key(k)), put: async (k, v) => { kept.set(key(k), v); } };
    const hub = fetch => {
      const ctx = { caches: { open: async () => cache }, fetch };
      vm.createContext(ctx);
      vm.runInContext(slices(src[HUBSW], ['staleWhileRevalidate_']), ctx);
      return ctx.staleWhileRevalidate_({ url: 'https://x/?force_picker=1' }, 'hub');
    };
    if (await hub(async () => { throw new Error('offline'); }) !== 'the hub') bad('#149 with no connection it opens the hub the phone holds');
    const fresh = answer(200, 'basic');
    await hub(async () => fresh); await new Promise(setImmediate);
    if (kept.size !== 1 || kept.get('https://x/') !== fresh) bad('#149 what came down replaces it, under one name', Array.from(kept.keys()));
  } catch (e) { bad('#149 threw: ' + e.message); }

  // #121, #131
  try {
    const page = s => ['https://x/' + s + '/', 'https://x/' + s + '/index.html'];
    const left = await activateCase(sw, { 'mog-hub-v14': ['https://x/'], 'mog-hub-runtime-v14': ['https://cdn/x.css'], 'mog-shell-v1': [...page('rprfo'), ...page('rpr')],
      'mog-shell-v0': page('rprfo'), 'mog-runtime-v1': ['https://cdn/x.css'], 'other-app': ['https://x/y'] });
    if (!left['mog-hub-v14'] || !left['mog-hub-runtime-v14'] || !left['other-app']) bad('#121 a store update leaves the hub\'s caches, and another app\'s', Object.keys(left));
    if (left['mog-shell-v0'] || left['mog-runtime-v1']) bad('#121 a store update drops the stores\' old caches', Object.keys(left));
    const now = 'mog-shell-' + /CACHE_VERSION = '(v\d+)'/.exec(sw)[1];
    if (String(left[now]) !== 'https://x/rprfo/index.html') bad('a store update whose own page didn\'t come down keeps the old one', left[now]);
    if (String((await activateCase(sw, { [now]: page('rprfo'), 'mog-shell-v1': page('rprfo') }))[now]) !== String(page('rprfo'))) bad('a store update that has its page leaves it as it came');
    if (String(left['mog-shell-v1']) !== String(page('rpr'))) bad('#131 a store update drops its own old page only, and the other side\'s stays for no signal', left['mog-shell-v1']);
  } catch (e) { bad('#121 threw: ' + e.message); }

  // #137
  try {
    const first = await firstVisitCase(sw), open = changesCase(template, null), later = changesCase(template, { scriptURL: 'https://x/rprfo/sw.js' });
    const hub = changesCase(template, { scriptURL: 'https://x/sw.js' });
    if (first !== 'true,0') bad('#137 a first visit: the worker finishes activating and reloads nothing', first);
    if (open !== '0,1') bad('#137 a page open since its first visit: its install is no update, the next version is', open);
    if (later !== '1,2') bad('#137 a page that loaded with a worker hears of every update', later);
    if (hub !== '0,1') bad('#145 a store new to a device that knows the hub: its install is no update, the next version is', hub);
  } catch (e) { bad('#137 threw: ' + e.message); }

  // #145: no update reloads the page while Store Reports' code is being traded
  try {
    const code = slices(template, ['safeToAutoReload_']);
    const may = busy => { const ctx = { state: { srSigningIn: busy, currentView: 'today' }, countsAreDirty_: () => false, manageGuard_: () => null, $: () => null };
      vm.createContext(ctx); vm.runInContext(code, ctx); return ctx.safeToAutoReload_(); };
    if (may(true) !== false || may(false) !== true) bad('#145 an update reloads the page during a sign-in from Store Reports', [may(true), may(false)]);
  } catch (e) { bad('#145 threw: ' + e.message); }

  // #159, #165
  try {
    const sheet = slices(template, ['openItemSheet_', 'catalogPar_', 'runQuickEdit_', 'takeDay_']), list = slices(template, ['openCount']);
    for (const [cat, today, shows] of [[8, null, '8 | CS · qePar 8'], [8, 5, '5 | CS · qePar 5 qeToday · qeNormally 8'], [null, null, '0 | CS · qePar 0'], [8, 0, '0 | CS · qePar 0 qeToday · qeNormally 8'], [null, 5, '5 | CS · qePar 5 qeToday · qeNormally —']]) {
      const got = (await sheetCase(sheet, cat, today, '', '')).shows;
      if (got !== shows) bad('#159 par ' + cat + ' now, ' + today + ' for today, over a row that says 1: shows ' + shows, got);
    }
    for (const [today, button, want] of [[null, 'qe-today', 'quickEdit,par_today,2,8,null,2026-12-24'], [5, 'qe-today', 'quickEdit,par_today,2,8,5,2026-12-24'],
                                         [null, 'qe-good', 'setPar,undefined,2,8,null,2026-12-24'], [5, 'qe-good', 'setPar,undefined,2,8,5,2026-12-24'], [5, 'qe-normal', 'quickEdit,par_today_clear,null,8,5,2026-12-24']]) {
      const r = await sheetCase(sheet, 8, today, button, 'CONFLICT');
      if (r.sent !== want) bad('#159 ' + button + ' with ' + today + ' for today sends what the sheet showed: ' + want, r.sent);
      if (r.said !== 'qeChanged' || r.reads !== 1 || r.day !== '2026-12-24') bad('#159 ' + button + ' refused: says so, reads the pars again', r);
    }
    const lost = await sheetCase(sheet, 8, null, 'qe-today', 'no answer');
    if (lost.said !== 'qeNeedsOnline' || lost.reads !== 1) bad('#159 the answer lost: says so, reads the pars again (it can have been saved)', lost);
    for (const [refusal, expired] of [['STALE_CYCLE', 1], ['its read is the new day\'s', 0]]) {
      const day = await sheetCase(sheet, 8, null, 'qe-today', refusal);
      if (day.said !== 'refreshed,qeNewDay' || day.day !== '2026-12-25' || day.busy || day.expired !== expired) bad('#165 refused, a new day began (' + refusal + '): the list is the new day\'s before the next try can start, from a read that has it, and why it was refused is the last thing said, once', day);
    }
    const gone = await sheetCase(sheet, 8, null, 'qe-today', 'Unknown item'), pin = await sheetCase(sheet, 8, null, 'qe-today', 'NOT_SIGNED_IN');
    if (gone.said !== 'qeGone') bad('#165 an item deleted meanwhile is said in the page\'s language', gone);
    if (pin.said || pin.busy) bad('#159 the PIN was changed: the PIN screen says so, nothing else does', pin);
    const saved = await sheetCase(sheet, 8, null, 'qe-good', 'none');
    if (saved.said !== 'qeSaved' || saved.day !== '2026-12-25') bad('#165 "From now on" after midnight brings the new day\'s list', saved);
    const again = slices(template, ['liveRefreshCount_', 'revalidateOrderItems_', 'liveMergeCounts_', 'sameNum_', 'takeDay_', 'sayUpdated_']);
    for (const [how, par, typing, want, error] of [['look', 4, false, '2026-12-25 | null | Updated — a new day has started'], ['look', 6, false, '2026-12-25 | null | Updated — a new day has started, pars updated'],
                                            ['pull', 4, false, '2026-12-25 | null | Updated — a new day has started'], ['pull', 6, true, '2026-12-24 | 3 | '],
                                            ['look', 4, false, '2026-12-25 | null | ', true], ['pull', 6, false, '2026-12-25 | null | ', true], ['first', 4, false, '2026-12-25 | null | Updated — 1 new item']]) {
      const got = await newDayCase(again, how, par, typing, error);
      if (got !== want) bad('#165 a list left open over midnight, then the ' + how + ', par ' + par + (typing ? ', the cursor in a box' : '') + (error ? ', an error on screen' : '') + ': ' + want, got);
    }
    const never = {}; vm.runInNewContext(slices(template, ['takeDay_']), Object.assign(never, { directCycleDate_: () => 'new' }));
    if (never.takeDay_({}) !== false) bad('#165 a list that never loaded has no day to move from');
    const toasts = toastCase(template), keeps = keptCase(template);
    if (toasts !== 'late | Actualizado — x, y | Actualizado — x, y') bad('#165 news doesn\'t cover an error still on screen, and comes again after it', toasts);
    if (keeps !== 'undefined/null mon/mon made/null made/tue tue') bad('#165 the lists kept on the phone are the last read\'s day\'s, and made again on a new one', keeps);
    const days = [await listDayCase(list, 'new', 'old'), await listDayCase(list, null, 'old'), await listDayCase(list, null, null)].join();
    if (days !== 'new,old,the phone\'s clock') bad('#165 a list has the day its items were read on', days);
  } catch (e) { bad('#159 threw: ' + e.stack); }

  // No function twice
  const names = (template.match(/^ {2}(?:async )?function \w+/gm) || []).map(x => x.split(' ').pop());
  const twice = names.filter((n, i) => names.indexOf(n) !== i);
  if (names.length < 250 || twice.length) bad('the app\'s page declares a function twice, or this no longer finds them', [names.length].concat(twice));

  // #119
  try {
    for (const [raw, was, want] of [['200000', 5, '[5,[]]'], ['200000', null, '["",[]]'], ['100000', 5, '["100000",[100000]]'], ['', 5, '["",[null]]'], ['-2', 5, '["0",[0]]']]) {
      const got = typeCase(template, raw, was);
      if (got !== want) bad('#119 ' + raw + ' typed over ' + was + ' is not ' + want, got);
    }
  } catch (e) { bad('#119 threw: ' + e.message); }

  // #132
  try {
    const c = pinCard(src[ES]);
    c.ctx.mgeShow_('pin');
    c.enter('0000'); c.enter('0000');
    if (c.sent.length !== 1) bad('#132 Enter twice on Manage\'s PIN card sends one PIN', c.sent);
    c.run.ok({ ok: false });
    c.enter('1111');
    if (c.sent.length !== 2) bad('#132 the next try goes out', c.sent);
    c.run.ok({ ok: true, token: 't' });
    c.ctx.mgeShow_('pin');
    if (c.el('mge-btn').disabled) bad('#132 Unlock works when the card comes back for an ended session');
  } catch (e) { bad('#132 threw: ' + e.message); }

  // #138
  try {
    for (const asked of [true, false]) {
      const kept = await newPinCase(template, true, asked), clean = await newPinCase(template, false, asked);
      if (kept !== '0,manage,false') bad('#138 after a new PIN, unsaved Manage edits are still there, and no app update reloaded over them', [asked, kept]);
      if (clean !== '1,manage,true') bad('#138 after a new PIN, a Manage page with nothing unsaved loads fresh', [asked, clean]);
    }
    for (const inApp of [true, false]) {
      const c = pinCard(src[ES]), guard = () => {};
      c.ctx.window.MOG_EMBED = inApp;
      c.ctx.mgeSetLeaveGuard_(guard);
      c.ctx.mgeReshowGate_();
      if (c.el('mge-pin-card').hidden || c.ctx.MGE_LEAVE_GUARD !== guard) bad('#138 the page\'s own PIN card, over unsaved edits, leaves them there', [inApp, typeof c.ctx.MGE_LEAVE_GUARD]);
    }
  } catch (e) { bad('#138 threw: ' + e.message); }

  // #141
  try {
    const words = { en: 'The server did not answer. Check the connection and try again.', es: 'El servidor no respondió. Revisa la conexión e inténtalo de nuevo.' };
    const none = Object.assign(new Error(words.en), words), why = words.en + ' / ' + words.es;   // as host.js makes it
    const c = pinCard(src[ES]);
    c.ctx.mgeStartGate_(null);
    c.run.fail(none);
    if (c.el('mge-pin-card').hidden || c.says() !== why) bad('#141 a Manage page opened with no connection says so on its PIN card, in both languages', c.says());
    c.enter('1234');
    if (c.says()) bad('#141 the next PIN clears it', c.says());
    c.run.fail(none);
    if (c.says() !== why || c.el('mge-btn').disabled) bad('#141 a PIN typed with no connection: the card says so, and Unlock works', c.says());
    c.run.fail(new TypeError('Cannot read properties of undefined'));
    if (c.says() !== 'Something went wrong. Try again. / Algo salió mal. Inténtalo de nuevo.') bad('#141 a failure nobody worded: the card\'s own words', c.says());
    c.run.ok({ ok: false });
    if (c.says() !== 'Incorrect PIN. / PIN incorrecto.') bad('#141 a wrong PIN, in both languages', c.says());
    const over = pinCard(src[ES]);
    over.ctx.mgeStartGate_(null);
    over.run.ok({ ok: false });
    if (over.el('mge-pin-card').hidden || over.says()) bad('#141 a session that is simply over: the PIN card, with no reason', over.says());
    const home = src[EH] + src[ES], unset = src[EH].match(/var\(--[\w-]+\)/g).filter(v => home.indexOf(v.slice(4, -1) + ':') < 0);
    if (unset.length) bad('#141 Editor Home uses a CSS token nobody sets', unset);
  } catch (e) { bad('#141 threw: ' + e.message); }

  // #73
  try {
    const open = await guardCase(template, true), clean = await guardCase(template, false), rec = await guardCase(template, false, true);
    if (open !== 'true,0,1,0') bad('#73 an unsaved Manage edit: busy, and the pill reloads only after the page\'s question', open);
    if (clean !== 'false,1,1,0') bad('#73 nothing unsaved: not busy, and the pill reloads', clean);
    if (rec !== 'true,0,0,1') bad('#73 recipients not saved: the pill asks', rec);
    const drop = await tabCase(template, true), stay = await tabCase(template, false);
    if (drop !== 'today,false' || stay !== ',true') bad('#73 Today over recipients not saved: it asks, and a yes drops them', [drop, stay]);
    if (!unloadCase(src[ES], true) || unloadCase(src[ES], false)) bad('#73 the browser asks while a Manage edit is unsaved, and only then');
    if (!unloadCase(template, true) || unloadCase(template, false)) bad('#73 the browser asks while recipients are not saved, and only then');
  } catch (e) { bad('#73 threw: ' + e.message); }
  if (/isAppsScriptApi_/.test(sw)) bad('#55 the worker\'s dead Apps Script check is gone');

  // #52
  try {
    const r = await snapCase(template);
    if (r.a !== 6) bad('#52 a read that was out during a save keeps the saved count', r.a);
    if (r.b !== 2) bad('#52 the other counts are the read\'s', r.b);
    if (r.after !== 9) bad('#52 a read that starts after the save takes the server\'s answer', r.after);
    if (r.late !== '3,3,7') bad('#159 a read that left before a save\'s answer doesn\'t replace it', r.late);
  } catch (e) { bad('#52 threw: ' + e.message); }
  if (!/applySavedCounts_\(cycle, save\.rows\); savedLately_\(cycle, save\.rows\);/.test(template)) bad('#52 a save that went through is kept (savedLately_)');

  // #54
  try {
    const so = signOutCase(template);
    if (so.localStorage.getItem('mog_name_rprfo') !== null) bad('#54 Sign out forgets this store\'s name');
    if (so.localStorage.getItem('mog_name_rpr') !== 'Bo') bad('#54 another store\'s name stays');
    if (so.sessionStorage.getItem('mog_pin_session') !== null || so.sessionStorage.getItem('mog_pin_session_slug') !== null) bad('#54 Sign out drops the kept PIN and whose it is');
    const both = signOutCase(template, { slug: 'rpr', side: 'BOH', vendorsToday: 1 }).localStorage;
    if (both.getItem('mog_name_rprfo') !== null || both.getItem('mog_name_rpr') !== null) bad('#118 Sign out forgets the name at the location\'s other side too');
    if (both.getItem('mog_name_tnyt') !== 'Cy') bad('#118 another location\'s name stays');
    if (pinCase(template, 'rprfo') !== '1234') bad('#54 this store\'s kept PIN signs back in');
    if (pinCase(template, 'rpr') !== '') bad('#54 another store\'s kept PIN is never tried here');
    if (pinCase(template, undefined) !== '1234') bad('#54 a PIN kept by an older app (no store) is tried as before');
  } catch (e) { bad('#54 threw: ' + e.message); }
  if (!/sessionStorage\.setItem\('mog_pin_session_slug', storeSlug_\(\)\)/.test(template)) bad('#54 a sign-in keeps whose PIN it is');
  if (!/const sessionPin = pinSessionHere_\(\);/.test(template)) bad('#54 the reload sign-in reads pinSessionHere_');

  // #55
  try {
    const l = labelCase(template);
    if (l.es.join() !== 'Atrás,Administrar') bad('#55 Spanish labels', l.es);
    if (l.en.join() !== 'Back,Manage') bad('#55 English labels', l.en);
  } catch (e) { bad('#55 threw: ' + e.message); }
  for (const k of ['hsShippedFrom', 'hsHeldFrom', "'recipientsGmLock'"]) if (template.indexOf(k) >= 0) bad('#55 dead text gone: ' + k);

  // #56
  // The store page, the hub, HQ (published at hq/) and the Manage pages
  // (build.py writes their head; published at <slug>/editor/).
  for (const [file, href, base] of [[T, '../icons/heh-192.png', 'template'], ['index.html', 'icons/heh-192.png', '.'],
                                    ['template/hq/index.html', '../icons/heh-192.png', 'hq'], ['build.py', '../../icons/heh-192.png', 'rprfo/editor']]) {
    const html = file === T ? template : src[file];
    if (html.indexOf('<link rel="icon" type="image/png" href="' + href + '">') < 0) bad('#56 ' + file + ' names its favicon');
    if (!fs.existsSync(path.join(F.REPO, base, href))) bad('#56 the favicon exists: ' + href);
  }
  return fails;
}

const CONTROLS = [
  { name: '#50 Settings keeps the old page', file: T, find: '    else state.managePage = null;\n  }', replace: '  }' },
  { name: '#51 a 404 is shown over the cached app', file: SW, find: '    if (resp && !resp.ok) {', replace: '    if (false) {' },
  { name: '#51 the icon CSS is not cached', file: SW, find: '      cache.put(req, resp.clone()).catch(() => {});\n', replace: '' },
  { name: '#122 the icon CSS asked for as the page did', file: SW, find: '    const resp = await fetch(req.url);', replace: '    const resp = await fetch(req);' },
  { name: '#122 a failed icon file is kept', file: SW, find: '    if (resp && resp.ok) {', replace: '    if (resp) {' },
  { name: '#122 the hub keeps a failed icon file', file: HUBSW, find: '        if (resp && resp.ok) {', replace: "        if (resp && (resp.ok || resp.type === 'opaque')) {" },
  { name: '#149 the hub looks ?force_picker=1 up as a page of its own', file: HUBSW, find: "const page = req.url.split('?')[0];", replace: 'const page = req.url;' },
  { name: '#121 a store update drops the hub\'s caches', file: SW, find: " && k.indexOf('mog-hub-') !== 0", replace: '' },
  { name: '#131 a store update drops the other side\'s page', file: SW, find: "if (k.indexOf('mog-shell-') !== 0 || !(await c.keys()).length) await", replace: 'await' },
  { name: '#131 its own old page stays', file: SW, find: '          await Promise.all(PRECACHE_URLS.map(u => c.delete(u)));\n', replace: '' },
  { name: 'an update with no page leaves none', file: SW, find: "if (old && !(await shell.match('./index.html')))", replace: 'if (false)' },
  { name: '#137 a first visit waits for its own reload', file: SW, find: 'const FORCE_CLIENT_RELOAD = false;', replace: 'const FORCE_CLIENT_RELOAD = true;' },
  { name: '#137 a page open since its first visit never hears of an update', file: T, find: 'if (!hadController) { hadController = true; return; }', replace: 'if (!hadController) return;' },
  { name: '#137 the first install is taken for an update', file: T, find: 'if (!hadController) { hadController = true; return; }', replace: '' },
  { name: '#145 the hub\'s worker is taken for this store\'s', file: T, find: " && navigator.serviceWorker.controller.scriptURL === new URL('sw.js', location.href).href;", replace: ';' },
  { name: '#145 an update reloads a sign-in from Store Reports', file: T, find: '    if (state.srSigningIn) return false;', replace: '    ' },
  { name: '#159 the sheet shows the count row\'s par', file: T, find: '    const cur = today ? todayPar : was;', replace: '    const cur = it.par;' },
  { name: '#159 a par of 0 for today reads as none', file: T, find: 'const todayPar = pars ? (pars[it.id] == null ? null', replace: 'const todayPar = pars ? (!pars[it.id] ? null' },
  { name: '#159 "From now on" doesn\'t send today\'s par', file: T, find: "runQuickEdit_('setPar', { vendor: ctx.vendor, id: it.id, parBefore: was, par: par, todayBefore: todayPar });", replace: "runQuickEdit_('setPar', { vendor: ctx.vendor, id: it.id, parBefore: was, par: par });" },
  { name: '#159 "From now on" sends the par of now as the one it showed', file: T, find: "runQuickEdit_('setPar', { vendor: ctx.vendor, id: it.id, parBefore: was,", replace: "runQuickEdit_('setPar', { vendor: ctx.vendor, id: it.id, parBefore: 1," },
  { name: '#159 "Just today" doesn\'t send the normal par', file: T, find: "{ kind: 'par_today', vendor: ctx.vendor, id: it.id, parBefore: was,", replace: "{ kind: 'par_today', vendor: ctx.vendor, id: it.id," },
  { name: '#159 "Back to normal" doesn\'t send the normal par', file: T, find: "{ kind: 'par_today_clear', vendor: ctx.vendor, id: it.id, parBefore: was,", replace: "{ kind: 'par_today_clear', vendor: ctx.vendor, id: it.id," },
  { name: '#159 a late read replaces a save\'s answer', file: T, find: 'direct.snap && direct.taken !== taken ? direct.snap : adoptSnapshot_(data);', replace: 'adoptSnapshot_(data);' },
  { name: '#159 NOT_SIGNED_IN over the PIN screen', file: T, find: "      else if (m !== 'NOT_SIGNED_IN') showToast(", replace: '      else showToast(' },
  { name: '#159 "Back to normal" doesn\'t send today\'s par', file: T, find: 'par: null, todayBefore: todayPar }', replace: 'par: null }' },
  { name: '#159 refused or not answered, and the next try opens on the old par', file: T, find: '      directSnapshot_().catch(function () { /* offline: the next look reads it */ });\n', replace: '' },
  { name: '#165 a quick edit doesn\'t say which day its list is', file: T, find: 'api(action, Object.assign({ cycleDate: ctx.dateStr }, payload));', replace: 'api(action, payload);' },
  { name: '#165 every try after a new day began is refused', file: T, find: '        await liveRefreshCount_();\n        takeDay_(ctx);\n', replace: '        await liveRefreshCount_();\n' },
  { name: '#165 the next try can start before the list is the new day\'s', file: T, find: '        await liveRefreshCount_();\n        takeDay_(ctx);\n        hideBusy();\n', replace: '        hideBusy();\n        await liveRefreshCount_();\n        takeDay_(ctx);\n' },
  { name: '#165 refused by the server, and the list is made from the read before it', file: T, find: " || directCycleDate_() === ctx.dateStr) directExpire_();", replace: ') directExpire_();' },
  { name: '#165 refused by this phone\'s own read, and one more is waited for', file: T, find: "      if (m !== 'STALE_CYCLE' || directCycleDate_() === ctx.dateStr) directExpire_();", replace: '      directExpire_();' },
  { name: '#165 the look is done before its list is read again, so "Updated" comes over the refusal', file: T, find: "    if (structural) return revalidateOrderItems_(ctx.vendor, 'count');", replace: "    if (structural) { revalidateOrderItems_(ctx.vendor, 'count'); return; }" },
  { name: '#165 refused, and only "Updated" is left on screen', file: T, find: "        showToast(t('qeNewDay'), 'error');\n", replace: '' },
  { name: '#165 the news covers an error still on screen', file: T, find: '    if (Date.now() < showToast.errorUntil_) return;\n', replace: '' },
  { name: '#165 no news after an error is gone', file: T, find: "kind === 'error' ? Date.now() + (ms || 2400) : 0;", replace: "kind === 'error' ? Infinity : 0;" },
  { name: '#165 a list that never loaded says a new day has started', file: T, find: 'const newDay = !!ctx.dateStr && (', replace: 'const newDay = (' },
  { name: '#165 so does an empty one', file: T, find: '    return !!was && ctx.dateStr', replace: '    return ctx.dateStr' },
  { name: '#165 yesterday\'s lists stay in memory', file: T, find: "      state.cache.vendorItems = {};\n      if (direct.day)", replace: '      if (direct.day)' },
  { name: '#165 dropped, and not made again: no list opens with no signal', file: T, find: '      if (direct.day) prefetchTodaysVendors_();\n', replace: '' },
  { name: '#165 dropped with every read', file: T, find: '    if (direct.day !== data.state.cycleDate) {', replace: '    if (true) {' },
  { name: '#165 yesterday\'s list kept on the phone opens while Today is on it', file: T, find: 'const day = directCycleDate_() || (state.cache.dashboard && state.cache.dashboard.date);', replace: 'const day = state.cache.dashboard && state.cache.dashboard.date;' },
  { name: '#165 the new day\'s list is kept as yesterday\'s', file: T, find: 'const day = directCycleDate_() || (state.cache.dashboard && state.cache.dashboard.date) || todayStr_();', replace: 'const day = (state.cache.dashboard && state.cache.dashboard.date) || todayStr_();' },
  { name: '#165 "Unknown item" in English', file: T, find: "      else if (m === 'Unknown item') showToast(t('qeGone'), 'error');\n", replace: '' },
  { name: '#165 the look draws the new day and the list stays on the old one, or nobody says so', file: T, find: '    if (takeDay_(ctx)) sayUpdated_(', replace: '    if (false) sayUpdated_(' },
  { name: '#165 so does a pull', file: T, find: '        takeDay_(ctx);\n        const draft', replace: '        const draft' },
  { name: '#165 a pull leaves yesterday\'s counts when no par changed', file: T, find: ' && !ovrChanged && !newDay) return;', replace: ' && !ovrChanged) return;' },
  { name: '#165 so does "From now on"', file: T, find: 'fresh;\n      ctx.items = fresh.items;\n      takeDay_(ctx);', replace: 'fresh;\n      ctx.items = fresh.items;' },
  { name: 'a function declared twice', file: T, find: '  function takeDay_(ctx) {', replace: '  function listDay_(ctx) {' },
  { name: '#165 a list opened before Today has the new day', file: T, find: 'const dateStr = directCycleDate_() || ', replace: 'const dateStr = ' },
  { name: '#119 a count over 100000 is kept', file: T, find: '    if (val > 100000) {', replace: '    if (false) {' },
  { name: '#132 Enter twice sends the PIN twice', file: ES, find: '    if (btn && btn.disabled) return;', replace: '    ' },
  { name: '#132 Unlock stays off when the card is back', file: ES, find: '      if (b) b.disabled = false;', replace: '      ' },
  { name: '#138 the page a PIN screen covered loads again over unsaved edits', file: T, find: '    if (!manageGuard_()) state.managePage = null;\n', replace: '    state.managePage = null;\n' },
  { name: '#138 the app forgets the open page when its PIN is refused', file: T, find: '      catch (e) { return null; }\n    },\n    lang:', replace: '      catch (e) { if (!directSignedIn_()) state.managePage = null; return null; }\n    },\n    lang:' },
  { name: '#138 a page with nothing unsaved stays as it was', file: T, find: '    if (!manageGuard_()) state.managePage = null;\n', replace: '' },
  { name: '#138 an app update reloads over unsaved edits', file: T, find: 'if (state.recipientsDirty || manageGuard_()) return false;', replace: 'if (state.recipientsDirty) return false;' },
  { name: '#138 the page\'s own PIN card drops the unsaved edits', file: ES, find: '  function mgeReshowGate_() {\n    mgeClearToken_(); MOG_TOKEN = null;\n', replace: '  function mgeReshowGate_() {\n    mgeClearToken_(); MOG_TOKEN = null;\n    if (window.MOG_EMBED) mgeSetLeaveGuard_(null);\n' },
  { name: '#141 a page opened with no connection: a bare PIN card', file: ES, find: '      .withFailureHandler(onFail)\n', replace: '      .withFailureHandler(function () { onFail(); })\n' },
  { name: '#141 a PIN typed with no connection: "Something went wrong"', file: ES, find: 'if (!e || !e.en) e = {', replace: 'e = {' },
  { name: '#141 a failure nobody worded: an empty reason', file: ES, find: 'if (!e || !e.en) e = {', replace: 'if (!e) e = {' },
  { name: '#141 the reason stays in the language it came in', file: ES, find: "if (e) e.innerHTML = '<span class=\"mge-en\">' + mgeEsc_(en) + '</span><span class=\"mge-es\">' + mgeEsc_(es) + '</span>';", replace: "if (e) e.innerHTML = '<span class=\"mge-en\">' + mgeEsc_(mgeGetLang_() === 'es' ? es : en) + '</span>';" },
  { name: '#141 Editor Home\'s Help banner loses its margin', file: EH, find: 'margin-bottom: var(--sp-5); font-family', replace: 'margin-bottom: var(--sp-4); font-family' },
  { name: '#73 the worker isn\'t told of an unsaved Manage edit', file: T, find: ' || !!manageGuard_();', replace: ';' },
  { name: '#73 the update pill reloads over it', file: T, find: 'leaveManage_(async function () { if (await leaveAppScreen_()) location.reload(); });', replace: 'location.reload();' },
  { name: '#73 the pill reloads over recipients not saved', file: T, find: 'if (await leaveAppScreen_()) location.reload();', replace: 'location.reload();' },
  { name: '#73 Today drops recipients not saved without a word', file: T, find: '      if (await leaveAppScreen_()) switchTab(tab);', replace: '      switchTab(tab);' },
  { name: '#73 F5 drops an unsaved Manage edit', file: ES, find: 'if (MGE_LEAVE_GUARD) e.preventDefault();', replace: '' },
  { name: '#73 F5 drops recipients not saved', file: T, find: 'if (state.recipientsDirty) e.preventDefault();', replace: '' },
  { name: '#73 the browser asks with nothing unsaved', file: ES, find: 'if (MGE_LEAVE_GUARD) e.preventDefault();', replace: 'e.preventDefault();' },
  { name: '#52 the read drops the saves made while it was out', file: T, find: '          savedSince_(seq); return snap;', replace: '          return snap;' },
  { name: '#52 the saves aren\'t numbered', file: T, find: '    direct.saveSeq++;\n', replace: '' },
  { name: '#54 Sign out keeps the name', file: T, find: '      localStorage.removeItem(liveNameKey_());\n      const sib', replace: '      const sib' },
  { name: '#118 Sign out keeps the other side\'s name', file: T, find: "      if (sib) localStorage.removeItem('mog_name_' + sib.slug);\n", replace: '' },
  { name: '#54 another store\'s PIN is tried', file: T, find: "return (!slug || slug === storeSlug_() || (!!sib && sib === storeSlug_())) ? pin : '';", replace: 'return pin;' },
  { name: '#55 the labels stay English', file: T, find: "el.setAttribute('aria-label', el.getAttribute(lang === 'es' ? 'data-aria-es' : 'data-aria-en'));", replace: "el.setAttribute('aria-label', el.getAttribute('data-aria-en'));" },
  { name: '#56 no favicon', file: T, find: '  <link rel="icon" type="image/png" href="../icons/heh-192.png">\n', replace: '' }
];

(async () => {
  try {
    const plain = { [T]: SRC(T), [SW]: SRC(SW), [HUBSW]: SRC(HUBSW), [ES]: SRC(ES), [EH]: SRC(EH), 'index.html': SRC('index.html'),
                    'template/hq/index.html': SRC('template/hq/index.html'), 'build.py': SRC('build.py') };
    const fails = await suite(plain);
    if (fails.length) {
      console.log('FAIL  ' + fails.length + ' problem(s):');
      for (const f of fails) console.log('  ' + f);
      process.exitCode = 1;
      return;
    }
    console.log('PASS  #50 one language switch; #51 the worker over a 404 and the icon CSS; #52 a read keeps the counts saved while it was out');
    console.log('PASS  #54 Sign out forgets the name, a PIN kept by another store is never tried; #55 labels follow the language; #56 the favicon');
    console.log('PASS  #73 an unsaved Manage edit asks before a reload; #118 the other side\'s name; #119 a count over 100000; #121, #131 what a store update clears; #122 a failed icon file; #132 Manage\'s PIN card');
    console.log('PASS  #137 a first visit\'s worker finishes and reloads nothing, and the page left open takes the next version');
    console.log('PASS  #138 unsaved Manage edits are still there after a new PIN; #141 the PIN card says why, Editor Home\'s CSS tokens');
    console.log('PASS  #149 Back on the PIN screen opens the hub with no connection');
    console.log('PASS  #145 the hub\'s worker isn\'t this store\'s, a Store Reports sign-in isn\'t reloaded; #159 the item sheet shows the pars it writes over; #165 a list left open over midnight; no function declared twice');
    let missed = 0;
    for (const c of CONTROLS) {
      const planted = Object.assign({}, plain, { [c.file]: F.plant(plain[c.file], c.find, c.replace) });
      let caught;
      try { caught = (await suite(planted)).length > 0; } catch (e) { caught = true; }
      if (!caught) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) { process.exitCode = 1; return; }
    console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
    console.log('audit_low_app: ALL PASS');
  } catch (e) {
    console.log('FAIL  threw: ' + (e.stack || e));
    process.exitCode = 1;
  }
})();
