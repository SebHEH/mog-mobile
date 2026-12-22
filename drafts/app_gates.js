'use strict';
// Puts the proposed fixes and gate edits into the scratch copy fix/ (never the repo).
const fs = require('fs'), path = require('path');
const { plant } = require('./rig.js');
const FX = require('./fixes.js');
const ROOT = path.join(__dirname, 'fix');
const edit = (file, pairs) => { const p = path.join(ROOT, file); let t = fs.readFileSync(p, 'utf8'); for (const [a, b] of pairs) t = plant(t, a, b); fs.writeFileSync(p, t); };

const byFile = {};
for (const id of ['#118', '#120', '#121', '#122', '#123']) for (const [f, a, b] of FX[id]) (byFile[f] = byFile[f] || []).push([a, b]);
for (const f of Object.keys(byFile)) edit(f, byFile[f]);
edit('template/sw.js', [["const CACHE_VERSION = 'v94';", "const CACHE_VERSION = 'v95';"]]);
edit('sw.js', [["const CACHE_VERSION = 'v14';", "const CACHE_VERSION = 'v15';"]]);

// ---- tests/audit_low_app.test.js: #51 reworded, #118, #121, #122 ----
edit('tests/audit_low_app.test.js', [
  // #122
  ["async function swCase(sw, resp, cached) {\n  const puts = [];", "async function swCase(sw, resp, cached, fns) {\n  const puts = [], asked = [];"],
  ["    fetch: async () => resp,\n    Response: function (body, init)", "    fetch: async a => { asked.push(a); return resp; },\n    Response: function (body, init)"],
  ["  vm.runInContext(slices(sw, ['handleNavigation_', 'handleCdnAsset_']), ctx);\n  return { ctx, puts };\n}",
   "  vm.runInContext(slices(sw, fns || ['handleNavigation_', 'handleCdnAsset_']), ctx);\n  return { ctx, puts, asked };\n}\n\n" +
   "// ---- #121 ---- the whole worker, activated over these caches; the names it deleted\n" +
   "async function activateCase(sw, names) {\n  const on = {}, gone = [];\n  const ctx = {\n    console, URL, setTimeout, Response: function () {},\n" +
   "    self: { registration: { scope: 'https://x/rprfo/' }, addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {},\n" +
   "            clients: { claim: async () => {}, matchAll: async () => [] } },\n" +
   "    caches: { keys: async () => names, delete: async k => { gone.push(k); return true; }, open: async () => ({ match: async () => ({}), put: async () => {} }) }\n  };\n" +
   "  vm.createContext(ctx);\n  vm.runInContext(sw, ctx);\n  let done;\n  on.activate({ waitUntil: p => { done = p; } });\n  await done;\n  return gone;\n}"],
  ["    const css = answer(0, 'opaque');\n    r = await swCase(sw, css, null);\n    out = await r.ctx.handleCdnAsset_({ url: 'https://cdn.jsdelivr.net/x.css' });\n" +
   "    if (out !== css || !r.puts.some(p => p[0] === 'runtime')) bad('#51 the icon CSS\\'s opaque answer is cached', r.puts);\n  } catch (e) { bad('#51 threw: ' + e.message); }",
   "  } catch (e) { bad('#51 threw: ' + e.message); }\n\n" +
   "  // #51, #122: the store worker's icon files, and the hub's\n  try {\n    const req = { url: 'https://cdn.jsdelivr.net/x.css' };\n" +
   "    for (const [who, code, fn] of [['store', sw, 'handleCdnAsset_'], ['hub', src[HUBSW], 'cacheFirst_']]) {\n" +
   "      const ask = async resp => { const r = await swCase(code, resp, null, [fn]); return { r, out: await r.ctx[fn](req, 'runtime') }; };\n" +
   "      const css = answer(200, 'cors');\n      let g = await ask(css);\n" +
   "      if (g.out !== css || !g.r.puts.some(p => p[0] === 'runtime' && p[1] === req)) bad('#51 ' + who + ': the icon CSS is cached', g.r.puts);\n" +
   "      if (g.r.asked[0] !== req.url) bad('#122 ' + who + ': the icon CSS is asked for by address (CORS), so its status can be read');\n" +
   "      for (const no of [answer(503, 'cors'), answer(0, 'opaque')]) {\n        g = await ask(no);\n" +
   "        if (g.out !== no || g.r.puts.length) bad('#122 ' + who + ': a failed or unreadable icon file is not kept', g.r.puts);\n      }\n    }\n" +
   "  } catch (e) { bad('#122 threw: ' + e.message); }\n\n" +
   "  // #121\n  try {\n    const gone = await activateCase(sw, ['mog-hub-v14', 'mog-hub-runtime-v14', 'mog-shell-v1', 'mog-runtime-v1', 'mog-migrations', 'other-app']);\n" +
   "    if (gone.join() !== 'mog-shell-v1,mog-runtime-v1') bad('#121 a store update drops the stores\\' old caches and leaves the hub\\'s', gone);\n" +
   "  } catch (e) { bad('#121 threw: ' + e.message); }"],
  ["const SW = 'template/sw.js';\n", "const SW = 'template/sw.js';\nconst HUBSW = 'sw.js';\n"],
  ["    const plain = { [T]: SRC(T), [SW]: SRC(SW),", "    const plain = { [T]: SRC(T), [SW]: SRC(SW), [HUBSW]: SRC(HUBSW),"],
  ["  { name: '#51 the opaque CSS is not cached', file: SW, find: \"if (resp && (resp.ok || resp.type === 'opaque')) {\", replace: 'if (resp && resp.ok) {' },\n",
   "  { name: '#51 the icon CSS is not cached', file: SW, find: '      cache.put(req, resp.clone()).catch(() => {});\\n', replace: '' },\n" +
   "  { name: '#122 the icon CSS asked for as the page did', file: SW, find: '    const resp = await fetch(req.url);', replace: '    const resp = await fetch(req);' },\n" +
   "  { name: '#122 a failed icon file is kept', file: SW, find: '    if (resp && resp.ok) {', replace: '    if (resp) {' },\n" +
   "  { name: '#122 the hub keeps a failed icon file', file: HUBSW, find: '        if (resp && resp.ok) {', replace: \"        if (resp && (resp.ok || resp.type === 'opaque')) {\" },\n" +
   "  { name: '#121 a store update drops the hub\\'s caches', file: SW, find: \" && k.indexOf('mog-hub-') !== 0\", replace: '' },\n"],
  // #118
  ["function signOutCase(template) {", "function signOutCase(template, sibling) {"],
  ["    localStorage: store({ mog_name_rprfo: 'Ana', mog_name_rpr: 'Bo' }),", "    localStorage: store({ mog_name_rprfo: 'Ana', mog_name_rpr: 'Bo', mog_name_tnyt: 'Cy' }),"],
  ["    direct: { mode: 'direct', token: 't' },\n    directInvalidate_() {}, setDashboardFetchedAt_() {}, stopCutoffTick_() {}, resetManage_() {},\n    clearAllOfflineState_() {}",
   "    direct: { mode: 'direct', token: 't', sibling: sibling || null },\n    directInvalidate_() {}, setDashboardFetchedAt_() {}, stopCutoffTick_() {}, resetManage_() {},\n    clearAllOfflineState_() {}"],
  ["slices(template, ['storeSlug_', 'liveNameKey_', 'signOut']), ctx);", "slices(template, ['storeSlug_', 'liveNameKey_', 'siblingSide_', 'signOut']), ctx);"],
  ["    if (pinCase(template, 'rprfo') !== '1234')",
   "    const both = signOutCase(template, { slug: 'rpr', side: 'BOH', vendorsToday: 1 }).localStorage;\n" +
   "    if (both.getItem('mog_name_rprfo') !== null || both.getItem('mog_name_rpr') !== null) bad('#118 Sign out forgets the name at the location\\'s other side too');\n" +
   "    if (both.getItem('mog_name_tnyt') !== 'Cy') bad('#118 another location\\'s name stays');\n    if (pinCase(template, 'rprfo') !== '1234')"],
  ["find: \"    try { localStorage.removeItem(liveNameKey_()); } catch (e) { /* non-fatal */ }\\n\", replace: '' },\n",
   "find: '      localStorage.removeItem(liveNameKey_());\\n      const sib', replace: '      const sib' },\n" +
   "  { name: '#118 Sign out keeps the other side\\'s name', file: T, find: \"      if (sib) localStorage.removeItem('mog_name_' + sib.slug);\\n\", replace: '' },\n"],
  ["//   - #51: the worker caches the icon CSS's opaque answer, and serves the\n", "//   - #51: the worker caches the icon CSS, and serves the\n"],
  ["//   - #56: the store page and the hub name a favicon that exists.\n",
   "//   - #56: the store page and the hub name a favicon that exists;\n//   - audit 2026-12-22, #118: Sign out forgets the name at the other side too;\n" +
   "//     #121: a store update leaves the hub's caches; #122: neither worker keeps\n//     a failed icon file.\n"]
]);

// ---- tests/signout_newday.test.js: #120 ----
edit('tests/signout_newday.test.js', [
  ["'onSignOutClick_', 'signOut',\n", "'onSignOutClick_', 'signOut', 'exitManagerMode',\n"],
  ["  // Cancel: nothing signed out.\n",
   "  // #120: Exit manager drops the manager PIN and the Manage session too, and\n  // keeps the unsent counts.\n" +
   "  ctx = app(template, null);\n  seed(ctx);\n  ctx.window.location = { href: '' };\n  ctx.exitManagerMode();\n" +
   "  if (ctx.localStorage.getItem('mog_edit_token') || ctx.localStorage.getItem('mog_edit_lang')) bad('Exit manager kept the Manage session (#120)');\n" +
   "  if (ctx.sessionStorage.getItem('mog_master_pin') || ctx.window.location.href !== '../?force_picker=1' || !ctx.localStorage.getItem('mog_abc123_save_queue'))\n" +
   "    bad('Exit manager kept the manager PIN, did not go to the store list, or dropped the unsent counts');\n\n  // Cancel: nothing signed out.\n"],
  ["    find: \"    localStorage.removeItem('mog_edit_token');\",\n    replace: '' },\n",
   "    find: \"    state.isManagerMode = false;\\n    localStorage.removeItem('mog_edit_token');\",\n    replace: '    state.isManagerMode = false;' },\n" +
   "  { name: 'Exit manager keeps the Manage session',\n    find: \"      localStorage.removeItem('mog_hub_last_slug');\\n      localStorage.removeItem('mog_edit_token');\\n\",\n" +
   "    replace: \"      localStorage.removeItem('mog_hub_last_slug');\\n\" },\n"],
  ["//     session token (and its language);\n", "//     session token (and its language); #120: Exit manager does as well;\n"]
]);

// ---- tests/ui_pass.test.js: #123 ----
edit('tests/ui_pass.test.js', [
  ["  // Signed in, then out: the sign-in left the button off.\n",
   "  // Enter again while the first try is out (audit #123): one PIN sent, and the\n  // next try goes out as always.\n" +
   "  const refuse = [];\n  const c3 = Object.assign(base(template, 'en'), { $: id => ids[id] || null, isNetworkError_: () => false,\n" +
   "    tryPin: () => new Promise((yes, no) => refuse.push(no)) });\n  run(template, c3, ['handlePinSubmit']);\n" +
   "  const enter = () => { i.value = '1234'; return c3.handlePinSubmit(); };\n  let tries = [enter(), enter()];\n" +
   "  if (refuse.length !== 1) bad('PIN: Enter twice sent the PIN ' + refuse.length + ' times');\n" +
   "  refuse.splice(0).forEach(no => no(new Error('Invalid PIN')));\n  await Promise.all(tries);\n  tries = [enter()];\n" +
   "  if (refuse.length !== 1) bad('PIN: no second try after a wrong PIN');\n  refuse.forEach(no => no(new Error('Invalid PIN')));\n  await Promise.all(tries);\n\n" +
   "  // Signed in, then out: the sign-in left the button off.\n"],
  ["  { name: 'no label on the PIN field',", "  { name: 'Enter twice sends the PIN twice', find: '    if (!pin || btn.disabled) return;', replace: '    if (!pin) return;' },\n  { name: 'no label on the PIN field',"]
]);
console.log('applied');
