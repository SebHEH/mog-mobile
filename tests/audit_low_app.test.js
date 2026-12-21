'use strict';
// GATE: the store app's LOW audit items (audit 2026-12-02, #50 to #56; app
// v0.41.0, store cache v87, hub cache v12). The app's and the store worker's
// own code, sliced from template/index.html and template/sw.js and run with
// stubs. Checks:
//   - #50: an EN / ES switch from Settings leaves no Manage page loaded in the
//     old language (it reloads when opened again); one on screen reloads now;
//   - #51: the worker caches the icon CSS's opaque answer, and serves the
//     cached app over a 404 or 500 (GitHub Pages mid-deploy), not over a 200;
//   - #52: a snapshot read that was out while this phone saved a count keeps
//     the saved count, not the older one the read brought back;
//   - #54: Sign out forgets the "Who's counting?" name; a PIN kept in the tab
//     by another store is never tried here (one kept by an older app, with no
//     store, still is);
//   - #55: the screen-reader labels follow the language;
//   - #56: the store page and the hub name a favicon that exists.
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
async function swCase(sw, resp, cached) {
  const puts = [];
  const shell = { match: async k => (k === './index.html' ? cached : null), put: async (k, v) => { puts.push(['shell', k, v]); } };
  const runtime = { match: async () => null, put: async (k, v) => { puts.push(['runtime', k, v]); } };
  const ctx = {
    SHELL_CACHE: 'shell', RUNTIME_CACHE: 'runtime', console,
    caches: { open: async n => (n === 'shell' ? shell : runtime) },
    fetch: async () => resp,
    Response: function (body, init) { this.body = body; this.status = (init || {}).status; }
  };
  vm.createContext(ctx);
  vm.runInContext(slices(sw, ['handleNavigation_', 'handleCdnAsset_']), ctx);
  return { ctx, puts };
}
const answer = (status, type) => ({ ok: status >= 200 && status < 300 && type !== 'opaque', status, type, clone() { return this; } });

// ---- #52 ----
async function snapCase(template) {
  let release;
  const ctx = {
    console, window: {}, localStorage: store(),
    direct: null,
    DIRECT_REUSE_MS: 5000,
    liveDeviceId_: () => 'd', liveName_: () => '', liveVendor_: () => '',
    setLiveName_() {}, liveNameKey_: () => 'n',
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
  return { a: a && a.onHand, b: b && b.onHand, after: (d.snap.counts.find(c => c.id === 'A') || {}).onHand, kept: d.saves.length };
}

// ---- #54 ----
function signOutCase(template) {
  const ctx = {
    console,
    window: { MOG_SUPABASE: { slug: 'rprfo' }, MOG_STORE: { ns: 'abc' } },
    localStorage: store({ mog_name_rprfo: 'Ana', mog_name_rpr: 'Bo' }),
    sessionStorage: store({ mog_pin_session: '1234', mog_pin_session_slug: 'rprfo' }),
    state: { cache: {}, isManagerMode: false },
    direct: { mode: 'direct', token: 't' },
    directInvalidate_() {}, setDashboardFetchedAt_() {}, stopCutoffTick_() {}, resetManage_() {},
    clearAllOfflineState_() {}, showPinScreen() {}
  };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['storeSlug_', 'liveNameKey_', 'signOut']), ctx);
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
    const css = answer(0, 'opaque');
    r = await swCase(sw, css, null);
    out = await r.ctx.handleCdnAsset_({ url: 'https://cdn.jsdelivr.net/x.css' });
    if (out !== css || !r.puts.some(p => p[0] === 'runtime')) bad('#51 the icon CSS\'s opaque answer is cached', r.puts);
  } catch (e) { bad('#51 threw: ' + e.message); }
  if (/isAppsScriptApi_/.test(sw)) bad('#55 the worker\'s dead Apps Script check is gone');

  // #52
  try {
    const r = await snapCase(template);
    if (r.a !== 6) bad('#52 a read that was out during a save keeps the saved count', r.a);
    if (r.b !== 2) bad('#52 the other counts are the read\'s', r.b);
    if (r.after !== 9) bad('#52 a read that starts after the save takes the server\'s answer', r.after);
  } catch (e) { bad('#52 threw: ' + e.message); }
  if (!/applySavedCounts_\(cycle, save\.rows\); savedLately_\(cycle, save\.rows\);/.test(template)) bad('#52 a save that went through is kept (savedLately_)');

  // #54
  try {
    const so = signOutCase(template);
    if (so.localStorage.getItem('mog_name_rprfo') !== null) bad('#54 Sign out forgets this store\'s name');
    if (so.localStorage.getItem('mog_name_rpr') !== 'Bo') bad('#54 another store\'s name stays');
    if (so.sessionStorage.getItem('mog_pin_session') !== null || so.sessionStorage.getItem('mog_pin_session_slug') !== null) bad('#54 Sign out drops the kept PIN and whose it is');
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
  { name: '#51 the opaque CSS is not cached', file: SW, find: "if (resp && (resp.ok || resp.type === 'opaque')) {", replace: 'if (resp && resp.ok) {' },
  { name: '#52 the read drops the saves made while it was out', file: T, find: 'const snap = adoptSnapshot_(data); savedSince_(seq); return snap;', replace: 'const snap = adoptSnapshot_(data); return snap;' },
  { name: '#52 the saves aren\'t numbered', file: T, find: '    direct.saveSeq++;\n', replace: '' },
  { name: '#54 Sign out keeps the name', file: T, find: "    try { localStorage.removeItem(liveNameKey_()); } catch (e) { /* non-fatal */ }\n", replace: '' },
  { name: '#54 another store\'s PIN is tried', file: T, find: "return (!slug || slug === storeSlug_() || (!!sib && sib === storeSlug_())) ? pin : '';", replace: 'return pin;' },
  { name: '#55 the labels stay English', file: T, find: "el.setAttribute('aria-label', el.getAttribute(lang === 'es' ? 'data-aria-es' : 'data-aria-en'));", replace: "el.setAttribute('aria-label', el.getAttribute('data-aria-en'));" },
  { name: '#56 no favicon', file: T, find: '  <link rel="icon" type="image/png" href="../icons/heh-192.png">\n', replace: '' }
];

(async () => {
  try {
    const plain = { [T]: SRC(T), [SW]: SRC(SW), 'index.html': SRC('index.html'),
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
