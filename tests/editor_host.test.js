'use strict';
// GATE: the editor's static host (template/editor/host.js), which lets the
// unchanged ManageItems.html run on Supabase. host.js + catalogEdit.js run in
// a fake browser against a fake Supabase whose editor calls mirror
// supabase/schema_v6.sql and v8, written apart from catalogEdit.js
// (fake_supabase.js; the SQL itself is pinned by supabase/tests/smoke_v6.sql
// and smoke_v8.sql):
//   - sign-in: the PIN gate's editorAuth / editorPing, a store whose editor is
//     still in the Sheet, a token from ANOTHER store refused (every store's
//     editor shares one site's storage)
//   - tool calls through webedit_call: reads answer from the tables, writes
//     reach Supabase with who made them, and the next read shows them
//   - another editor changing the same row: the save reloads and still lands,
//     keeping the other editor's change
//   - many random saves: the editor's own copy of the tables always equals
//     Supabase's, and the phones' catalog follows; Undo through Supabase
//   - Import from MarginEdge: one bulk save (a new vendor, items with no par
//     and no storage area) lands in Supabase, logged, the copy in step
//   - Manage Vendors, Storage Areas (a swap, a deleted area's name reused) and
//     Shelf to Sheet through the fake's link rules (a vendor's items let go
//     before it goes, a renamed area carries its rows), each undone and redone
//   - the other pages: Editor Home sends ?page= on to the page's file, its Health
//     Check tile opens the Overview (2026-11-11), and tools not in the app
//     show as coming soon (Storage areas and Shelf to Sheet read their data
//     themselves since then: tests/manage_pages.test.js)
//   - count lists and cards stay in step (2026-12-22): a save that fails while
//     it's worked out again, a replay that would change another item's card, a
//     deleted area with an item kept elsewhere, and a phone's one-day add
//     applied for good, which changes that item alone
//   - a session that ran out in the app is renewed under an Undo, an Apply and
//     a Dismiss too, with no PIN card (audit #68); a save whose answer was lost,
//     sent again, lands once (#69); a server's or a browser's own words reach
//     the console, never the person (#70)
//   - a session the app can't renew (its PIN screen is up, or no connection): a
//     tool call fails in words, with the edit still there to save, and a page's
//     first check says why its PIN card is up, in both languages; one the app
//     holds that's over too is renewed as well, never this page's PIN card;
//     signed in again over unsaved edits, the tables they were made on stay
//     (audit #138, #141); an Apply or a Dismiss that fails is titled for
//     itself, not Undo (#141)
//   - an editor link hands on its filter and nothing else, to the page or to
//     the app: an old link's session token (?t=) stops there (audit #72)
//   - Needs review on a page opened a while ago: it asks about the par of now,
//     and a note someone closed meanwhile changes nothing (audit #158); an item
//     that can't go on a list says why, and its note stays (#164); "Imported",
//     however it's closed, loads the page again (#163). In EditorShell.html's own
//     message box
// Planted-defect controls in host.js (and catalogEdit.js's save order) must
// each be caught.
//
// Run bare: node tests/editor_host.test.js   A pass ends "editor_host: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { FakeSupabase, checkCatalogTables } = require('./fake_supabase.js');
const { mulberry32 } = require('./mog_fixture.js');
const { slices, sliceConst } = require('./slice_js.js');

const SRC = file => F.source(null, file);
const CE_FILE = 'template/editor/catalogEdit.js';
const HOST_FILE = 'template/editor/host.js';
const SHELL_FILE = 'apps-script/EditorShell.html';
const SB_URL = 'https://fake.supabase.co';
const clone = x => JSON.parse(JSON.stringify(x));

function baseTables() {
  return {
    vendors: [{ name: 'Amazon', mults: [1, 0, 0, 0, 0, 0, 0], cutoff: null },
              { name: 'Chef Center', mults: [1, 1, 1, 1, 1, 1, 0], cutoff: '10:00' },
              { name: 'Sysco', mults: [1, 0, 1, 0, 1, 0, 0], cutoff: null }],
    areas: [{ name: 'Walk-in', ord: 10 }, { name: 'Dry Storage', ord: 20 }, { name: 'Freezer', ord: 30 }],
    items: [
      { id: 'ITEM-0001', name: 'Lime', primaryVendor: 'Sysco', pack: 'CS', par: 3, active: true, useMult: true, notes: '', sku: '', category: '', eligible: ['Sysco', 'Chef Center'], seq: 2 },
      { id: 'ITEM-0002', name: 'Tape', primaryVendor: 'Amazon', pack: 'EA', par: 1, active: true, useMult: false, notes: 'Keep dry', sku: '', category: '', eligible: ['Amazon'], seq: 3 },
      { id: 'ITEM-0003', name: 'Tofu', primaryVendor: 'Chef Center', pack: 'CS', par: 2, active: true, useMult: true, notes: '', sku: '', category: '', eligible: ['Chef Center'], seq: 4 },
      { id: 'ITEM-0004', name: 'Nori', primaryVendor: 'Sysco', pack: 'BAG', par: 0.5, active: false, useMult: true, notes: '', sku: '', category: '', eligible: ['Sysco'], seq: 5 },
      { id: 'ITEM-0005', name: 'Rice', primaryVendor: null, pack: 'BAG', par: 4, active: true, useMult: true, notes: '', sku: '', category: '', eligible: [], seq: 6 }
    ],
    pickRows: [
      { vendor: 'Sysco', id: 'ITEM-0001', area: 'Walk-in', shelfOrder: 10, seq: 2 },
      { vendor: 'Chef Center', id: 'ITEM-0001', area: 'Walk-in', shelfOrder: 20, seq: 3 },
      { vendor: 'Amazon', id: 'ITEM-0002', area: 'Dry Storage', shelfOrder: 10, seq: 4 },
      { vendor: 'Chef Center', id: 'ITEM-0003', area: 'Freezer', shelfOrder: 10, seq: 5 }
    ]
  };
}

function makeServer() {
  const sb = new FakeSupabase(Date.UTC(2026, 9, 18, 15));
  for (const [slug, direct] of [['zzedit', true], ['zzother', true], ['zzsheet', false]]) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    s.pins = { pin: '4321' };
    s.editorDirect = direct;
    s.profile = { timeZone: 'America/New_York', location: 'Test ' + slug, abbr: slug.toUpperCase(), concept: 'roll-play' };
    s.tables = checkCatalogTables(baseTables());
    s.version = 1;
    s.catalog = null;
  }
  return sb;
}

// A browser tab with the editor page's two scripts loaded, for one store.
function makeTab(sb, slug, srcOf, opts) {
  const store = new Map((opts && opts.storage) || []);
  const ctx = {
    console: { log() {}, info() {}, warn() {}, error() {} },   // host.js logs the raw text of what it puts in words (audit #70)
    setTimeout, clearTimeout, AbortController, URLSearchParams,
    fetch: sb.fetchFn(), alert() {},
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    location: { search: (opts && opts.search) || '', hash: '', href: '', reload() {}, replace(u) { ctx.__replaced = u; } },
    document: { body: null, head: null, getElementById: () => null, querySelectorAll: () => [], documentElement: { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } } }
  };
  ctx.window = ctx;
  if (opts && opts.top) ctx.parent = ctx;   // a page in its own tab, not in the app's frame
  ctx.MOG_SUPABASE = { url: SB_URL, key: 'pub', slug };
  if (opts && opts.page) ctx.MOG_EDITOR_PAGE = opts.page;
  if (opts && opts.globals) Object.assign(ctx, opts.globals);   // what the page itself declares
  vm.createContext(ctx);
  vm.runInContext(srcOf('apps-script/OrderMath.gs'), ctx, { filename: 'orderMath.js' });   // as build.py serves it
  vm.runInContext(srcOf(CE_FILE), ctx, { filename: CE_FILE });
  vm.runInContext(srcOf(HOST_FILE), ctx, { filename: HOST_FILE });
  const run = (name, ...args) => new Promise((resolve, reject) =>
    ctx.google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[name](...args));
  const tool = async (token, fn, ...args) => (await run('webedit_call', token, fn, args, { envelope: 1 })).result;
  return { ctx, store, run, tool, H: () => ctx.__MOG_EDITOR_HOST__.state };
}

// EditorShell.html's own message box in a tab, on just enough of a page: what it
// says, its buttons, and each way out of it.
function messageBox(t, srcOf) {
  const els = {};
  const el = () => {
    const open = new Set(), e = { on: {}, kids: [], classList: { add: c => open.add(c), remove: c => open.delete(c), contains: c => open.has(c) },
      addEventListener: (k, f) => { e.on[k] = f; }, appendChild: k => { e.kids.push(k); if (k.id) els[k.id] = k; },
      set innerHTML(h) { e.kids = []; for (const m of h.matchAll(/ id="([^"]+)"/g)) els[m[1]] = el(); } };
    return e;
  };
  Object.assign(t.ctx.document, { getElementById: id => els[id] || null, createElement: el, body: el() });
  const shell = srcOf(SHELL_FILE).replace(/^[\s\S]*?<script>|<\/script>[\s\S]*$/g, '');
  vm.runInContext("function mgeGetLang_() { return 'en'; }\n" + sliceConst(shell, 'MGE_DLG_LABELS') + '\n' + sliceConst(shell, 'MGE_DLG_ONCLOSE') + '\n' +
    slices(shell, ['mgeEl_', 'mgeDlgPick_', 'mgeDialogEnsure_', 'mgeDlgClose_', 'mgeDlgAddBtn_', 'mgeGuard3_', 'mgeConfirm_']), t.ctx);
  const up = () => !!els['mge-dlg-overlay'] && els['mge-dlg-overlay'].classList.contains('open');
  return {
    says: () => (up() ? els['mge-dlg-title'].textContent + ': ' + els['mge-dlg-msg'].textContent + ' [' + els['mge-dlg-btns'].kids.map(b => b.textContent).join('/') + ']' : ''),
    press: label => els['mge-dlg-btns'].kids.find(b => b.textContent === label).onclick(),
    beside: () => els['mge-dlg-overlay'].on.click({ target: els['mge-dlg-overlay'] })
  };
}

// What both sides hold, in one shape (Supabase's own ordering).
const norm = t => JSON.stringify(clone(t), (k, v) => (v === undefined ? null : v));
function sameTables(sbTables, hostTables) {
  const sort = t => {
    const c = clone(t);
    c.vendors.sort((a, b) => a.name.localeCompare(b.name));
    c.areas.sort((a, b) => (a.ord - b.ord) || (a.name < b.name ? -1 : 1));
    c.items.sort((a, b) => (a.seq - b.seq) || (a.id < b.id ? -1 : 1));
    c.pickRows.sort((a, b) => (a.seq - b.seq) || (a.vendor < b.vendor ? -1 : a.vendor > b.vendor ? 1 : 0) || (a.id < b.id ? -1 : 1));
    return norm(c);
  };
  return sort(checkCatalogTables(sbTables)) === sort(checkCatalogTables(hostTables));
}

async function runSuite(srcOf) {
  const failures = [];
  const stats = { writes: 0, logged: 0, conflicts: 0, undos: 0, reviews: 0, tools: 0, pages: 0 };
  const fail = (scenario, what) => failures.push('[' + scenario + '] ' + what);
  const sb = makeServer();
  const s = sb.stores.get('zzedit');

  // ---- Sign-in ----
  const tab = makeTab(sb, 'zzedit', srcOf, { storage: [['mog_name_zzedit', 'Maria']] });
  let r = await tab.run('editorAuth', '0000');
  if (r.ok) fail('sign-in', 'a wrong PIN signed in');
  r = await tab.run('editorAuth', '4321');
  if (!r.ok || !r.token) fail('sign-in', 'the right PIN did not sign in: ' + JSON.stringify(r));
  const token = r.token;
  if (!(await tab.run('editorPing', token)).ok) fail('sign-in', 'its own token does not ping');
  if ((await tab.run('editorPing', 'bogus')).ok) fail('sign-in', 'a bogus token pinged');

  const sheetTab = makeTab(sb, 'zzsheet', srcOf);
  if ((await sheetTab.run('editorAuth', '4321')).ok) fail('sign-in', 'a store whose editor is in the Sheet signed in');

  // A token from another store: the server would serve THAT store, so the page must refuse it.
  const other = makeTab(sb, 'zzother', srcOf);
  const otherTok = (await other.run('editorAuth', '4321')).token;
  const tab2 = makeTab(sb, 'zzedit', srcOf);
  if ((await tab2.run('editorPing', otherTok)).ok) fail('stores', 'zzedit\'s editor accepted zzother\'s token');
  let leaked = null;
  try { leaked = await tab2.tool(otherTok, 'getManageItemsBootstrap'); } catch (e) { leaked = null; }
  if (leaked) fail('stores', 'zzedit\'s editor served data under zzother\'s token');

  // ---- Reads and a write ----
  const boot = await tab.tool(token, 'getManageItemsBootstrap');
  if (!boot || boot.items.length !== 5 || boot.areas.length !== 3) fail('tools', 'bootstrap: ' + JSON.stringify(boot).slice(0, 120));
  const before = s.version;
  const res = await tab.tool(token, 'commitUpsertItem', { mode: 'edit', lookup: 'ITEM-0001', name: 'Lime', vendor: 'Sysco', pack: 'CS', par: 5,
    active: 'true', useMult: 'true', eligibleVendors: ['Sysco', 'Chef Center'], areaName: '' });
  if (!res || !res.ok || res.id !== 'ITEM-0001') fail('tools', 'edit answer: ' + JSON.stringify(res));
  if (s.tables.items.find(i => i.id === 'ITEM-0001').par !== 5) fail('tools', 'the edit did not reach Supabase');
  const entry = (s.changeLog || []).slice(-1)[0];
  if (!entry || entry.by !== 'Maria' || !/^Edited "Lime": par 3 → 5/.test(entry.label)) fail('tools', 'change log: ' + JSON.stringify(entry));
  if (!(s.version > before) || s.catalog.items['ITEM-0001'].par !== 5) fail('tools', 'the phones\' catalog was not rebuilt');
  const after = await tab.tool(token, 'getManageItemsBootstrap');
  if (after.items.find(i => i.id === 'ITEM-0001').par !== 5) fail('tools', 'the next read still shows the old par');
  let refused = '';
  try { await tab.tool('bogus', 'getManageItemsBootstrap'); } catch (e) { refused = e.message; }
  if (refused !== 'SESSION_EXPIRED') fail('tools', 'a bad token answered: ' + refused);
  refused = '';
  try { await tab.tool(token, 'commitSelectiveReset', {}); } catch (e) { refused = e.message; }
  if (!/not allowed/.test(refused)) fail('tools', 'an unlisted call answered: ' + refused);

  // ---- Another editor changed the same row ----
  const other2 = makeTab(sb, 'zzedit', srcOf, { storage: [['mog_name_zzedit', 'Luis']] });
  const tok2 = (await other2.run('editorAuth', '4321')).token;
  await other2.tool(tok2, 'commitUpsertItem', { mode: 'edit', lookup: 'ITEM-0003', name: 'Tofu', vendor: 'Chef Center', pack: 'CS', par: 2,
    active: 'true', useMult: 'true', notes: 'Firm only', areaName: '' });
  let conflictOk = null;
  try {
    conflictOk = await tab.tool(token, 'commitUpsertItem', { mode: 'edit', lookup: 'ITEM-0003', name: 'Tofu', vendor: 'Chef Center', pack: 'CS', par: 6,
      active: 'true', useMult: 'true', areaName: '' });
  } catch (e) { fail('conflict', 'the save failed: ' + e.message); }
  const tofu = s.tables.items.find(i => i.id === 'ITEM-0003');
  if (conflictOk && (tofu.par !== 6 || tofu.notes !== 'Firm only')) fail('conflict', 'after the retry: ' + JSON.stringify(tofu));
  else if (conflictOk) stats.conflicts++;
  if (!sameTables(s.tables, tab.H().tables)) fail('conflict', 'the editor\'s copy differs from Supabase after the retry');

  // ---- #66: the retry keeps what the other editor changed ----
  // The pages send whole rows (Items) or whole lists (Storage areas).
  const pagePayload = (it, over) => Object.assign({ mode: 'edit', lookup: it.id, name: it.name, vendor: it.primaryVendor, pack: it.pack,
    par: it.par, useMult: it.useMult, active: it.active, eligibleVendors: it.eligible, areaName: '' }, over);
  const signedTab = async () => { const t = makeTab(sb, 'zzedit', srcOf); return { t, tok: (await t.run('editorAuth', '4321')).token }; };
  try {
    // A: they changed the par, this page renames: both land.
    const a = await signedTab(), b = await signedTab();
    const t0 = clone(s.tables.items.find(i => i.id === 'ITEM-0003'));
    await a.t.tool(a.tok, 'commitUpsertItem', pagePayload(t0, { par: 9 }));
    let err = '';
    try { await b.t.tool(b.tok, 'commitUpsertItem', pagePayload(t0, { name: 'Tofu Firm' })); } catch (e) { err = e.message; }
    const t1 = s.tables.items.find(i => i.id === 'ITEM-0003');
    if (err) fail('merge', 'a rename after their par change failed: ' + err);
    else if (t1.name !== 'Tofu Firm' || t1.par !== 9) fail('merge', 'after the retry: ' + JSON.stringify(t1));
    const label = ((s.changeLog || [])[(s.changeLog || []).length - 1] || {}).label || '';
    if (/par/.test(label) || !/Tofu Firm/.test(label)) fail('merge', 'the log says: ' + label);
    if (!sameTables(s.tables, b.t.H().tables)) fail('merge', 'the editor\'s copy differs from Supabase after the merge');
    // B: both changed the par: nothing sent, and the same draft again still isn't.
    const c = await signedTab(), d = await signedTab();
    const t2 = clone(s.tables.items.find(i => i.id === 'ITEM-0003'));
    await c.t.tool(c.tok, 'commitUpsertItem', pagePayload(t2, { par: 11 }));
    const logged2 = (s.changeLog || []).length;
    for (let k = 1; k <= 2; k++) {
      err = '';
      try { await d.t.tool(d.tok, 'commitUpsertItem', pagePayload(t2, { par: 5 })); } catch (e) { err = e.message; }
      if (!/Someone else changed this/.test(err)) fail('merge', 'both changed the par, try ' + k + ': ' + (err || 'saved'));
    }
    if (s.tables.items.find(i => i.id === 'ITEM-0003').par !== 11 || (s.changeLog || []).length !== logged2) fail('merge', 'the other editor\'s par was overwritten');
    // C: they added an area (and reordered); this page's older list would delete it.
    const e = await signedTab(), f = await signedTab();
    const names = s.tables.areas.slice().sort((x, y) => x.ord - y.ord).map(x => x.name);
    await e.t.tool(e.tok, 'commitStorageAreasDraft', [{ name: 'Bar', origName: null }].concat(names.map(n => ({ name: n, origName: n }))));
    err = '';
    try { await f.t.tool(f.tok, 'commitStorageAreasDraft', names.slice().reverse().map(n => ({ name: n, origName: n }))); } catch (x) { err = x.message; }
    if (!/Someone else changed this/.test(err)) fail('merge', 'an older area list after their add: ' + (err || 'saved'));
    if (!s.tables.areas.some(x => x.name === 'Bar')) fail('merge', 'the area the other editor added was deleted');
    // D: a rename keys its rows by the new name (#157). They set the vendor's days
    // and cutoff, this page renames it with a contact: all of it lands.
    const g = await signedTab(), h = await signedTab();
    const v0 = clone(s.tables.vendors[0]), vendor = over => Object.assign({ mode: 'edit', name: v0.name, mults: v0.mults, cutoff: v0.cutoff || '',
      meName: v0.meName || '', contact: v0.contact || {} }, over);
    await g.t.tool(g.tok, 'commitSaveVendor', vendor({ mults: [2, 0, 2, 0, 3, 0, 0], cutoff: '08:15' }));
    await h.t.tool(h.tok, 'commitSaveVendor', vendor({ newName: 'Renamed Foods', contact: { phone: '555-0100' } }));
    const v1 = s.tables.vendors.find(v => v.name === 'Renamed Foods') || {};
    if (v1.cutoff !== '08:15' || (v1.mults || []).join('') !== '2020300' || (v1.contact || {}).phone !== '555-0100') fail('merge', 'a vendor renamed over their days and cutoff: ' + JSON.stringify(v1));
    // E: they changed the areas' order, this page renames one and moves it: refused.
    const m = await signedTab(), n = await signedTab();
    const list = s.tables.areas.slice().sort((x, y) => x.ord - y.ord).map(x => ({ name: x.name, origName: x.name }));
    await m.t.tool(m.tok, 'commitStorageAreasDraft', list.slice().reverse());
    const order = () => s.tables.areas.slice().sort((x, y) => x.ord - y.ord).map(x => x.name + ' ' + x.ord).join();
    const theirs = order();
    err = '';
    try { await n.t.tool(n.tok, 'commitStorageAreasDraft', list.slice(1).concat([{ name: 'Renamed area', origName: list[0].name }])); } catch (x) { err = x.message; }
    if (!/Someone else changed this/.test(err) || order() !== theirs) fail('merge', 'an area renamed and moved over their order: ' + (err || 'saved') + ', ' + order());
    // F: they renamed an area in letter case only, this page moves the areas: theirs stays.
    const p = await signedTab(), q = await signedTab();
    const now = s.tables.areas.slice().sort((x, y) => x.ord - y.ord).map(x => ({ name: x.name, origName: x.name })), up = now[0].name.toUpperCase();
    await p.t.tool(p.tok, 'commitStorageAreasDraft', [{ name: up, origName: now[0].name }].concat(now.slice(1)));
    err = '';
    try { await q.t.tool(q.tok, 'commitStorageAreasDraft', now.slice().reverse()); } catch (x) { err = x.message; }
    if (!/Someone else changed this/.test(err) || !s.tables.areas.some(x => x.name === up)) fail('merge', 'an area they renamed in letter case only: ' + (err || 'saved') + ', ' + order());
    await p.t.tool(p.tok, 'commitStorageAreasDraft', [{ name: now[0].name, origName: up }].concat(now.slice(1)));
    // G: both set the same pack (theirs may be this page's own first try, its answer lost), this page a par too: it lands.
    const u = await signedTab(), w = await signedTab(), t5 = clone(s.tables.items.find(i => i.id === 'ITEM-0003'));
    await u.t.tool(u.tok, 'commitUpsertItem', pagePayload(t5, { pack: 'TUB' }));
    err = '';
    try { await w.t.tool(w.tok, 'commitUpsertItem', pagePayload(t5, { pack: 'TUB', par: 21 })); } catch (x) { err = x.message; }
    const t6 = s.tables.items.find(i => i.id === 'ITEM-0003');
    if (err || t6.pack !== 'TUB' || t6.par !== 21) fail('merge', 'the same pack from both, with a par: ' + (err || JSON.stringify(t6)));
  } catch (e) { fail('merge', 'threw: ' + (e.stack || e)); }

  // ---- #105: the same when the page's session ran out before the save ----
  // Inside the app the session renews by itself, which loads fresh tables; the
  // save must still meet what someone else changed since the page was drawn.
  try {
    const framedTab = async () => {
      const shell = { lang: () => 'en', open() {}, token: async () => sb.handle('mog_editor_login', { p_slug: 'zzedit', p_pin: '4321' }).data.token };
      const t = makeTab(sb, 'zzedit', srcOf, { search: '?embed=1', globals: { parent: { MOG_SHELL: shell } } });
      return { t, tok: (await t.run('editorAuth', '4321')).token };
    };
    const expire = tok => {
      let n = 0;
      for (const holder of [sb, s]) for (const k of Object.keys(holder)) if (holder[k] instanceof Map && holder[k].delete(tok)) n++;
      if (!n) fail('expired', 'the gate could not end the session');
    };
    const a = await framedTab(), b = await signedTab();
    const t0 = clone(s.tables.items.find(i => i.id === 'ITEM-0003'));
    await b.t.tool(b.tok, 'commitUpsertItem', pagePayload(t0, { par: 13 }));
    expire(a.tok);
    await a.t.tool(a.tok, 'commitUpsertItem', pagePayload(t0, { name: 'Tofu Extra Firm' }));
    const t1 = s.tables.items.find(i => i.id === 'ITEM-0003');
    if (t1.name !== 'Tofu Extra Firm' || t1.par !== 13) fail('expired', 'a rename after their par change: ' + JSON.stringify(t1));
    // An older area list: the area they added stays.
    const c = await framedTab(), d = await signedTab();
    const names = s.tables.areas.slice().sort((x, y) => x.ord - y.ord).map(x => x.name);
    await d.t.tool(d.tok, 'commitStorageAreasDraft', names.map(n => ({ name: n, origName: n })).concat([{ name: 'Patio', origName: null }]));
    expire(c.tok);
    try { await c.t.tool(c.tok, 'commitStorageAreasDraft', names.slice().reverse().map(n => ({ name: n, origName: n }))); } catch (x) { /* refused is fine too */ }
    if (!s.tables.areas.some(x => x.name === 'Patio')) fail('expired', 'the area the other editor added was deleted');
    // They change it again between this page's reload and its second try: the
    // same draft saved once more still can't put their par back.
    const e = await signedTab(), f = await signedTab();
    const t2 = clone(s.tables.items.find(i => i.id === 'ITEM-0003'));
    await f.t.tool(f.tok, 'commitUpsertItem', pagePayload(t2, { par: 15 }));
    const fetch0 = e.t.ctx.fetch;
    let gets = 0;
    e.t.ctx.fetch = async (u, o) => {
      const r = await fetch0(u, o);
      if (/mog_editor_get$/.test(u) && ++gets === 1) await f.t.tool(f.tok, 'commitUpsertItem', pagePayload(t2, { par: 15, pack: 'BOX' }));
      return r;
    };
    let err = '';
    try { await e.t.tool(e.tok, 'commitUpsertItem', pagePayload(t2, { name: 'Tofu' })); } catch (x) { err = x.message; }
    if (!/Someone else changed this/.test(err)) fail('expired', 'a second conflict: ' + (err || 'saved'));
    try { await e.t.tool(e.tok, 'commitUpsertItem', pagePayload(t2, { name: 'Tofu' })); } catch (x) { /* refused is fine too */ }
    const t3 = s.tables.items.find(i => i.id === 'ITEM-0003');
    if (t3.par !== 15 || t3.pack !== 'BOX') fail('expired', 'the draft saved again after a second conflict: ' + JSON.stringify(t3));
    // Undo, Apply and Dismiss after the session ran out: done, with no PIN card
    // (audit #68). An Undo and an Apply still refuse what someone changed since.
    const own = makeServer(), st = own.stores.get('zzedit');
    const said = [];
    let cards = 0;
    const page = async () => {
      const shell = { lang: () => 'en', open() {}, token: async () => own.handle('mog_editor_login', { p_slug: 'zzedit', p_pin: '4321' }).data.token };
      const t = makeTab(own, 'zzedit', srcOf, { search: '?embed=1', globals: { parent: { MOG_SHELL: shell },
        mgeReshowGate_: () => { cards++; }, mgeConfirm_: o => { said.push(o.title.en + '/' + o.title.es + ': ' + o.msg.en); if (o.onConfirm) o.onConfirm(); } } });
      await t.run('editorAuth', '4321');
      return { t, host: t.ctx.__MOG_EDITOR_HOST__ };
    };
    const settle = () => new Promise(r => setTimeout(r, 20));
    const par = () => st.tables.items.find(i => i.id === 'ITEM-0002').par;
    const setPar = async p => { const x = await page(); await x.t.tool(x.t.H().token, 'commitUpsertItem', pagePayload(clone(st.tables.items.find(i => i.id === 'ITEM-0002')), { par: p })); };
    const flag = (qid, to) => ({ qid, at: 'fake', cycle: '2026-10-18', by: 'Maria', active: true, review: 'open', kind: 'par_today', vendor: 'Amazon', id: 'ITEM-0002', parBefore: 1, parAfter: to });
    await setPar(7);
    let u = await page();
    st.sessions.clear();
    u.host.overview.undo(u.t.H().changes[0].id); await settle();
    if (par() !== 1 || cards) fail('expired', 'Undo after the session ran out: par ' + par() + ', ' + cards + ' PIN cards');
    st.quickEdits = [flag(921, 4), flag(922, 6)];
    u = await page();
    st.sessions.clear();
    await u.host.doReview(u.t.H().reviews.find(r => r.id === 921), 'applied');
    st.sessions.clear();
    await u.host.doReview(u.t.H().reviews.find(r => r.id === 922), 'dismissed');
    if (par() !== 4 || st.quickEdits.map(q => q.review).join() !== 'applied,dismissed' || cards) fail('expired', 'Apply and Dismiss after the session ran out: par ' + par() + ', ' + st.quickEdits.map(q => q.review).join() + ', ' + cards + ' PIN cards');
    st.quickEdits = [flag(923, 6)];
    u = await page();
    await setPar(9);
    st.sessions.clear(); said.length = 0;
    await u.host.doReview(u.t.H().reviews[0], 'applied');
    if (par() !== 9 || !/Apply\/Aplicar: .*changed just now/.test(said.join())) fail('expired', 'Apply over their change: par ' + par() + ', said ' + said.join());
    own.down = true; said.length = 0;
    await u.host.doReview(u.t.H().reviews[0], 'dismissed');
    own.down = false;
    if (!/^Dismiss\/Descartar: The server did not answer/.test(said.join())) fail('expired', 'a Dismiss with no connection said ' + said.join());
    st.sessions.clear(); said.length = 0;
    u.host.overview.undo(u.t.H().changes[0].id); await settle();
    if (par() !== 9 || !/Undo\/Deshacer: .*has changed since/.test(said.join())) fail('expired', 'Undo over their change: par ' + par() + ', said ' + said.join());
  } catch (e) { fail('expired', 'threw: ' + (e.stack || e)); }

  // ---- A session the app can't renew: its PIN screen is up, or there's no
  // connection (audit #138, #141) ----
  try {
    const signIn = (own, opts) => { const t = makeTab(own, 'zzedit', srcOf, opts); return t.run('editorAuth', '4321').then(a => ({ t, tok: a.token })); };
    const says = async p => { try { await p; return 'done'; } catch (e) { return e.message; } };
    const tape = tb => clone(tb.items.find(i => i.id === 'ITEM-0002'));
    for (const es of [false, true]) {
      const own = makeServer(), st = own.stores.get('zzedit');
      let renews = false;
      const shell = { lang: () => (es ? 'es' : 'en'), open() {}, token: async () => (renews ? own.handle('mog_editor_login', { p_slug: 'zzedit', p_pin: '4321' }).data.token : null) };
      const inApp = { search: '?embed=1', globals: { parent: { MOG_SHELL: shell } } };
      const a = await signIn(own, inApp), b = await signIn(own);
      const edit = pagePayload(tape(st.tables), { name: 'Wide tape' });
      await b.t.tool(b.tok, 'commitUpsertItem', pagePayload(tape(st.tables), { par: 7 }));   // theirs, meanwhile
      st.sessions.clear();
      const first = await says(a.t.tool(a.tok, 'commitUpsertItem', edit));
      if (first !== (es ? 'No se pudo completar: la sesión terminó. Inténtalo de nuevo.' : 'That didn’t go through: the session ended. Try again.')) fail('kept', (es ? 'es' : 'en') + ' a save the app has no session for says: ' + first);
      const late = await says(makeTab(own, 'zzedit', srcOf, inApp).run('editorPing', 'ran-out'));
      if (late !== (es ? 'No se pudo renovar la sesión. Revisa la conexión e inténtalo de nuevo.' : 'The session couldn’t be renewed. Check the connection and try again.')) fail('kept', (es ? 'es' : 'en') + ' a page opened then says: ' + late);
      renews = true;   // the new PIN is in
      const again = await says(a.t.tool(a.tok, 'commitUpsertItem', edit)), now = tape(st.tables);
      if (again !== 'done' || now.name !== 'Wide tape' || now.par !== 7) fail('kept', 'the same edit saved after the new PIN: ' + again + ', ' + JSON.stringify(now));
    }
    // The session the app holds is over too (it renewed by itself, and that one
    // ended as well): it signs in once more and the save lands. When it can't,
    // or no session is ever good, the same words: this page's PIN card in the
    // app would hide "Save your changes?" when the person leaves.
    for (const how of ['renewed', 'new PIN', 'never']) {
      const own = makeServer(), st = own.stores.get('zzedit');
      const login = () => own.handle('mog_editor_login', { p_slug: 'zzedit', p_pin: '4321' }).data.token;
      let held = login(), asks = 0;
      const shell = { lang: () => 'en', open() {}, token: async failed => {   // as MOG_SHELL.token
        if (++asks > 5) return null;
        if (held !== failed) return held;
        held = how === 'new PIN' ? null : login();
        if (how === 'never') st.sessions.clear();
        return held;
      } };
      const a = await signIn(own, { search: '?embed=1', globals: { parent: { MOG_SHELL: shell } } });
      st.sessions.clear();
      const got = await says(a.t.tool(a.tok, 'commitUpsertItem', pagePayload(tape(st.tables), { par: 8 })));
      const want = how === 'renewed' ? 'done, 8' : 'That didn’t go through: the session ended. Try again., 1';
      if (got + ', ' + tape(st.tables).par !== want || asks !== 2) fail('kept', 'the app\'s session over too (' + how + '): ' + got + ', par ' + tape(st.tables).par + ', ' + asks + ' asks');
    }
    // What the PIN card can show has both languages: its EN / ES switch can change after.
    {
      const own = makeServer(), noApp = { search: '?embed=1', globals: { parent: { MOG_SHELL: { lang: () => 'en', open() {}, token: async () => null } } } };
      const both = async p => { try { await p; return 'done'; } catch (e) { return e.en + ' / ' + e.es; } };
      const got = [await both(makeTab(own, 'zzedit', srcOf, noApp).run('editorPing', 'ran-out'))];
      own.httpFor.mog_editor_login = 500;
      got.push(await both(makeTab(own, 'zzedit', srcOf).run('editorAuth', '4321')));
      own.down = true;
      got.push(await both(makeTab(own, 'zzedit', srcOf).run('editorAuth', '4321')));
      const want = ['The session couldn’t be renewed. Check the connection and try again. / No se pudo renovar la sesión. Revisa la conexión e inténtalo de nuevo.',
        'The server had a problem (HTTP 500). Try again in a minute. / El servidor tuvo un problema (HTTP 500). Inténtalo de nuevo en un minuto.',
        'The server did not answer. Check the connection and try again. / El servidor no respondió. Revisa la conexión e inténtalo de nuevo.'];
      got.forEach((g, i) => { if (g !== want[i]) fail('kept', 'the PIN card gets: ' + g); });
    }
    // By itself, the page asks for the PIN: over an unsaved edit the tables it
    // was made on stay, so their change isn't put back; with none, fresh ones.
    for (const unsaved of [true, false]) {
      const own = makeServer(), st = own.stores.get('zzedit');
      const a = await signIn(own), b = await signIn(own);
      const edit = pagePayload(tape(st.tables), { name: 'Wide tape' });
      await b.t.tool(b.tok, 'commitUpsertItem', pagePayload(tape(st.tables), { par: 7 }));
      st.sessions.clear();
      a.t.ctx.MGE_LEAVE_GUARD = unsaved ? () => {} : null;
      const tok = (await a.t.run('editorAuth', '4321')).token, held = tape(a.t.H().tables).par;
      if (held !== (unsaved ? 1 : 7)) fail('kept', 'signed in again ' + (unsaved ? 'over' : 'with no') + ' unsaved edits, the page holds par ' + held);
      if (unsaved) await a.t.tool(tok, 'commitUpsertItem', edit);
      if (unsaved && (tape(st.tables).name !== 'Wide tape' || tape(st.tables).par !== 7)) fail('kept', 'saved after the page\'s own PIN card: ' + JSON.stringify(tape(st.tables)));
    }
  } catch (e) { fail('kept', 'threw: ' + (e.stack || e)); }

  // ---- A save that landed, its answer lost, sent again (audit #69) ----
  try {
    const lost = async (fn, args, again, between) => {
      const own = makeServer(), st = own.stores.get('zzedit');
      const t = makeTab(own, 'zzedit', srcOf), tok = (await t.run('editorAuth', '4321')).token, real = t.ctx.fetch;
      let n = 0;
      t.ctx.fetch = async (u, o) => { const r = await real(u, o); if (/apply$/.test(u) && ++n === 1) throw new TypeError('Failed to fetch'); return r; };
      const go = async a => { try { await t.tool(tok, fn, ...a); return 'saved'; } catch (e) { return e.message; } };
      const one = await go(args);
      if (between) await between(own);
      const two = await go(again || args);
      return { one, two, st, t, log: (st.changeLog || []).length };
    };
    const mint = { mode: 'add', name: 'Mint', vendor: 'Sysco', pack: 'CS', par: 3, active: true, useMult: true, eligibleVendors: [], areaName: 'Walk-in' };
    const areas = ['Walk-in', 'Dry Storage', 'Freezer'].map(n => ({ name: n, origName: n }));
    for (const [what, fn, args] of [['an added item', 'commitUpsertItem', [mint]],
      ['an added vendor', 'commitSaveVendor', [{ mode: 'add', name: 'Costco', mults: [1, 0, 0, 0, 0, 0, 0], cutoff: '', meName: '', contact: {} }]],
      ['a renamed vendor', 'commitSaveVendor', [{ mode: 'edit', name: 'Amazon', newName: 'Amazon Business', mults: [1, 0, 0, 0, 0, 0, 0], cutoff: '', meName: '', contact: {} }]],
      ['an added area', 'commitStorageAreasDraft', [[{ name: 'Bar', origName: null }].concat(areas)]],
      ['a deleted item', 'commitDeleteItem', ['ITEM-0003']],
      ['an import', 'commitImportItems', [{ newVendors: ['Costco'], items: [{ name: 'Mint', primaryVendor: 'Costco', eligible: [], sku: '', category: '' }] }]]]) {
      const r = await lost(fn, args);
      if (!/did not answer/.test(r.one) || r.two !== 'saved' || r.log !== 1) fail('lost', what + ': "' + r.one + '", then "' + r.two + '", ' + r.log + ' changes logged');
      if (!sameTables(r.st.tables, r.t.H().tables)) fail('lost', what + ': the editor\'s copy differs from Supabase');
    }
    // The draft corrected before the second click: not a second Mint.
    let r = await lost('commitUpsertItem', [mint], [Object.assign({}, mint, { par: 4 })]);
    if (r.st.tables.items.filter(i => i.name === 'Mint').length !== 1 || !/Someone else changed this/.test(r.two)) fail('lost', 'an add corrected and sent again: ' + r.two + ', ' + r.st.tables.items.filter(i => i.name === 'Mint').length + ' Mints');
    // Another item instead: both are there.
    r = await lost('commitUpsertItem', [mint], [Object.assign({}, mint, { name: 'Basil' })]);
    if (r.two !== 'saved' || r.st.tables.items.filter(i => i.name === 'Mint' || i.name === 'Basil').length !== 2) fail('lost', 'another item after a lost answer: ' + r.two);
    // Someone puts Rice in the new area before it's saved again: Rice stays there.
    r = await lost('commitStorageAreasDraft', [[{ name: 'Bar', origName: null }].concat(areas)], null, async own => {
      const t = makeTab(own, 'zzedit', srcOf), tok = (await t.run('editorAuth', '4321')).token;
      await t.tool(tok, 'commitUpsertItem', { mode: 'edit', lookup: 'ITEM-0005', name: 'Rice', vendor: 'Sysco', pack: 'BAG', par: 4, active: true, useMult: true, eligibleVendors: [], areaName: 'Bar' });
    });
    if (r.two !== 'saved' || !r.st.tables.pickRows.some(p => p.id === 'ITEM-0005' && p.area === 'Bar')) fail('lost', 'Rice left the new area: ' + r.two);
  } catch (e) { fail('lost', 'threw: ' + (e.stack || e)); }

  // ---- What went wrong, in the person's language (audit #70) ----
  try {
    for (const es of [false, true]) {
      const own = makeServer(), raw = [], said = [];
      const t = makeTab(own, 'zzedit', srcOf, { storage: [['mog_edit_lang', es ? 'es' : 'en']], globals: { mgeConfirm_: o => { said.push(es ? o.msg.es : o.msg.en); if (o.onConfirm) o.onConfirm(); }, console: Object.assign({}, console, { error: (...a) => raw.push(a.map(x => (x && x.message) || String(x)).join(' ')) }) } });
      const tok = (await t.run('editorAuth', '4321')).token;
      const says = async (fn, ...a) => { raw.length = 0; try { await t.tool(tok, fn, ...a); return 'saved'; } catch (e) { return e.message; } };
      const check = (what, got, want, logged) => {
        if (got !== want) fail('words', (es ? 'es ' : 'en ') + what + ' says: ' + got);
        if (!logged.test(raw.join())) fail('words', (es ? 'es ' : 'en ') + what + ': the console has ' + raw.join());
      };
      const edit = { mode: 'edit', lookup: 'ITEM-0002', name: 'Tape', vendor: 'Amazon', pack: 'EA', par: 200000, active: true, useMult: false, eligibleVendors: ['Amazon'], areaName: '' };
      const handle = own.handle.bind(own);
      own.handle = (fn, b) => (/editor_(apply|undo)$/.test(fn) ? { ok: false, error: 'REJECTED: new row for relation "items" violates check constraint' } : handle(fn, b));
      const refused = es ? 'No se pudo completar. Revisa lo que escribiste, o recarga la página e inténtalo de nuevo.' : 'That didn’t go through. Check what you typed, or reload the page and try again.';
      check('a refused save', await says('commitUpsertItem', edit), refused, /violates check constraint/);
      // A vendor gone since the page was opened: named on a save, and why an Undo can't go.
      own.handle = handle;
      await t.tool(tok, 'commitUpsertItem', Object.assign({}, edit, { par: 3 }));
      own.handle = (fn, b) => (/editor_(apply|undo)$/.test(fn) ? { ok: false, error: 'REJECTED: Vendor "Amazon" is not listed' } : handle(fn, b));
      check('a vendor gone since', await says('commitUpsertItem', edit),
            es ? 'El proveedor "Amazon" ya no está en esta tienda. Elige otro, o recarga la página.' : 'The vendor "Amazon" isn’t at this store any more. Choose another one, or reload the page.', /is not listed/);
      raw.length = said.length = 0;
      t.ctx.__MOG_EDITOR_HOST__.overview.undo(t.H().changes[0].id); await new Promise(r => setTimeout(r, 20));
      check('an Undo that needs it', said.pop(),
            es ? 'Todavía no se puede deshacer: un proveedor o un área que necesita se quitó o cambió de nombre después. Deshaz ese cambio primero.'
               : 'This can’t be undone yet: a vendor or storage area it needs was removed or renamed after it. Undo that change first.', /is not listed/);
      own.handle = handle;
      own.httpFor.mog_editor_apply = 503;
      check('HTTP 503', await says('commitUpsertItem', Object.assign({}, edit, { par: 2 })),
            es ? 'El servidor tuvo un problema (HTTP 503). Inténtalo de nuevo en un minuto.' : 'The server had a problem (HTTP 503). Try again in a minute.', /PGRST202/);
      delete own.httpFor.mog_editor_apply;
      own.down = true;
      check('no connection', await says('commitUpsertItem', Object.assign({}, edit, { par: 2 })),
            es ? 'El servidor no respondió. Revisa la conexión e inténtalo de nuevo.' : 'The server did not answer. Check the connection and try again.', /Failed to fetch/);
    }
  } catch (e) { fail('words', 'threw: ' + (e.stack || e)); }

  // ---- Count lists and cards stay in step (2026-12-22) ----
  try {
    // A store of its own: Sysco's list has Lime and Rice (its own) and Tape (a
    // backup), Chef Center's has Lime (a backup, in another area) and Tofu.
    const shop = async () => {
      const own = makeServer(), st = own.stores.get('zzedit'), tb = baseTables();
      tb.items[1].eligible = ['Amazon', 'Sysco'];
      Object.assign(tb.items[4], { primaryVendor: 'Sysco', eligible: ['Sysco'] });
      tb.pickRows[1].area = 'Freezer';
      tb.pickRows.push({ vendor: 'Sysco', id: 'ITEM-0002', area: 'Dry Storage', shelfOrder: 10, seq: 6 },
                       { vendor: 'Sysco', id: 'ITEM-0005', area: 'Walk-in', shelfOrder: 20, seq: 7 });
      st.tables = checkCatalogTables(tb);
      const open = async () => { const t = makeTab(own, 'zzedit', srcOf); return { t, tok: (await t.run('editorAuth', '4321')).token }; };
      return { own, st, a: await open(), b: await open(),
               card: id => st.tables.items.find(i => i.id === id).eligible.join(),
               lists: id => st.tables.pickRows.filter(r => r.id === id).map(r => r.vendor + '@' + r.area).sort().join() };
    };
    const saveAs = async (who, fn, ...args) => { try { await who.t.tool(who.tok, fn, ...args); return ''; } catch (e) { return e.message; } };

    // They delete Tofu and put Tape on Chef Center's list; this page's save of
    // that list fails on Tofu. Saved again without it, the old draft must not
    // take Chef Center off Tape.
    let x = await shop();
    await x.b.t.tool(x.b.tok, 'commitDeleteItem', 'ITEM-0003');
    await x.b.t.tool(x.b.tok, 'commitSetItemsVendor', ['ITEM-0002'], 'Chef Center', true);
    const lime = { id: 'ITEM-0001', area: 'Freezer' };
    const first = await saveAs(x.a, 'commitReorderPickPath', 'Chef Center', [lime, { id: 'ITEM-0003', area: 'Freezer' }]);
    if (!/Someone else changed this/.test(first)) fail('lists', 'the save on a deleted item answered ' + (first || 'saved'));
    const second = await saveAs(x.a, 'commitReorderPickPath', 'Chef Center', [lime]);
    if (!/Someone else changed this/.test(second)) fail('lists', 'the draft saved again after a failed save answered ' + (second || 'saved'));
    if (x.card('ITEM-0002') !== 'Amazon,Sysco,Chef Center' || !/Chef Center@/.test(x.lists('ITEM-0002'))) fail('lists', 'Tape lost Chef Center: ' + x.card('ITEM-0002') + ' ' + x.lists('ITEM-0002'));

    // Only Rice stays on Sysco's list: Lime's card keeps Sysco (its main
    // vendor), Tape's loses it. Meanwhile Lime's main vendor becomes Chef
    // Center, and Tape's pack changes: worked out again, the save would take
    // Sysco off Lime too, which nobody asked for.
    x = await shop();
    await x.b.t.tool(x.b.tok, 'commitSwitchActiveVendor', 'ITEM-0001', 'Chef Center');
    await x.b.t.tool(x.b.tok, 'commitUpsertItem', { mode: 'edit', lookup: 'ITEM-0002', name: 'Tape', vendor: 'Amazon', pack: 'BOX', par: 1,
      active: 'true', useMult: 'false', eligibleVendors: ['Amazon', 'Sysco'], areaName: '' });
    const replay = await saveAs(x.a, 'commitReorderPickPath', 'Sysco', [{ id: 'ITEM-0005', area: 'Walk-in' }]);
    if (!/Someone else changed this/.test(replay) || x.card('ITEM-0001') !== 'Sysco,Chef Center') fail('lists', 'a replay took a vendor off another card: ' + (replay || 'saved') + ', Lime ' + x.card('ITEM-0001'));

    // The Freezer goes: Lime, still in the Walk-in on Sysco's list, moves there
    // on Chef Center's too. Undo puts it back in the Freezer.
    x = await shop();
    const was = x.lists('ITEM-0001');
    const gone = await saveAs(x.a, 'commitStorageAreasDraft', [{ name: 'Walk-in', origName: 'Walk-in' }, { name: 'Dry Storage', origName: 'Dry Storage' }]);
    if (gone || x.lists('ITEM-0001') !== 'Chef Center@Walk-in,Sysco@Walk-in') fail('lists', 'after the Freezer was deleted: ' + (gone || 'saved') + ' ' + x.lists('ITEM-0001'));
    const back = x.own.handle('mog_editor_undo', { p_token: x.a.tok, p_change_id: (x.st.changeLog || []).slice(-1)[0].id, p_by: 'x' });
    if (!back.ok || x.lists('ITEM-0001') !== was) fail('lists', 'Undo of the area delete: ' + JSON.stringify(back) + ' ' + x.lists('ITEM-0001'));

    // A phone's one-day add applied for good: Nori, on Sysco's card with no
    // storage area yet, keeps Sysco.
    x = await shop();
    Object.assign(x.st.tables.items[3], { active: true, primaryVendor: 'Amazon', eligible: ['Amazon', 'Sysco'] });
    x.st.quickEdits = [{ qid: 911, at: 'fake', cycle: '2026-10-18', by: 'Luis', active: true, review: 'open', kind: 'add_today', vendor: 'Sysco', id: 'ITEM-0003', parBefore: null, parAfter: null }];
    await x.a.t.run('editorPing', x.a.tok);
    await x.a.t.ctx.__MOG_EDITOR_HOST__.doReview(x.a.t.H().reviews[0], 'applied');
    if (!/Sysco@/.test(x.lists('ITEM-0003'))) fail('lists', 'Apply did not put Tofu on Sysco\'s list: ' + x.lists('ITEM-0003'));
    if (x.card('ITEM-0004') !== 'Amazon,Sysco') fail('lists', 'Apply took Sysco off Nori\'s card: ' + x.card('ITEM-0004'));
  } catch (e) { fail('lists', 'threw: ' + (e.stack || e)); }

  // ---- Needs review: phones' one-day edits, applied or dismissed (schema v7) ----
  s.quickEdits = [
    { qid: 901, at: 'fake', cycle: '2026-10-18', by: 'Maria', active: true, review: 'open', kind: 'par_today', vendor: 'Amazon', id: 'ITEM-0002', parBefore: 1, parAfter: 4 },
    { qid: 902, at: 'fake', cycle: '2026-10-18', by: 'Luis', active: true, review: 'open', kind: 'add_today', vendor: 'Sysco', id: 'ITEM-0003', parBefore: null, parAfter: null },
    { qid: 903, at: 'fake', cycle: '2026-10-18', by: 'Maria', active: true, review: 'open', kind: 'par_today', vendor: 'Sysco', id: 'ITEM-0001', parBefore: 5, parAfter: 8 }
  ];
  const rtab = makeTab(sb, 'zzedit', srcOf);
  const rtok = (await rtab.run('editorAuth', '4321')).token;
  const host = rtab.ctx.__MOG_EDITOR_HOST__;
  if (rtab.H().reviews.length !== 3) fail('review', 'reviews listed: ' + JSON.stringify(rtab.H().reviews));
  const logged = (s.changeLog || []).length;
  await host.doReview(rtab.H().reviews.find(r => r.id === 901), 'applied');
  if (s.tables.items.find(i => i.id === 'ITEM-0002').par !== 4) fail('review', 'apply did not set the par');
  if (s.quickEdits[0].review !== 'applied') fail('review', 'the applied par still waits for review');
  if (!((s.changeLog || []).length === logged + 1 && /^Applied a phone change: par of "Tape" 1 → 4/.test(s.changeLog[s.changeLog.length - 1].label))) {
    fail('review', 'apply was not logged: ' + JSON.stringify((s.changeLog || []).slice(-1)));
  }
  await rtab.run('editorPing', rtok);   // what the reload after Apply does
  await host.doReview(rtab.H().reviews.find(r => r.id === 902), 'applied');
  const tofuRow = s.tables.pickRows.find(p => p.vendor === 'Sysco' && p.id === 'ITEM-0003');
  if (!tofuRow || tofuRow.area !== 'Freezer') fail('review', 'apply did not put Tofu on the Sysco list in its area: ' + JSON.stringify(tofuRow));
  if (s.tables.items.find(i => i.id === 'ITEM-0003').eligible.indexOf('Sysco') < 0) fail('review', 'Sysco is not an eligible vendor of Tofu');
  await rtab.run('editorPing', rtok);
  const before3 = s.tables.items.find(i => i.id === 'ITEM-0001').par;
  await host.doReview(rtab.H().reviews.find(r => r.id === 903), 'dismissed');
  if (s.quickEdits[2].review !== 'dismissed' || s.tables.items.find(i => i.id === 'ITEM-0001').par !== before3) fail('review', 'dismiss changed the catalog or kept the flag');
  if (rtab.H().reviews.length !== 0) fail('review', 'the panel still lists ' + rtab.H().reviews.length);
  stats.reviews = s.quickEdits.filter(e => e.review !== 'open').length;
  await tab.run('editorPing', token);   // the main tab picks up the applied changes

  // ---- The same on a page opened a while ago (audit #158), a note that can't be
  // applied (#164), and the ways out of "Imported" (#163) ----
  try {
    const own = makeServer(), st = own.stores.get('zzedit');
    const item = id => st.tables.items.find(i => i.id === id);
    const note = more => { st.quickEdits = [Object.assign({ qid: 931, at: 'fake', cycle: '2026-10-18', by: 'Maria', active: false, review: 'open', kind: 'par_today', vendor: 'Amazon', id: 'ITEM-0002', parBefore: 1, parAfter: 3 }, more)]; };
    let reloads = 0;
    const page = async () => {
      const t = makeTab(own, 'zzedit', srcOf);
      t.ctx.location.reload = () => { reloads++; if (t.ctx.MGE_LEAVE_GUARD) fail('notes', 'the page loads again under its own guard, so the browser asks about leaving'); };
      await t.run('editorAuth', '4321');
      return Object.assign({ t, host: t.ctx.__MOG_EDITOR_HOST__ }, messageBox(t, srcOf));
    };
    const settle = () => new Promise(r => setTimeout(r, 20));
    const apply = async p => { p.host.overview.review(931, 'applied'); const asked = p.says(); p.press('Apply'); await settle(); return asked; };

    // The par is 8 for good since that day: it asks about the 8 it writes over.
    for (const [before, was] of [[1, 'the par was 1 that day'], [null, 'it had no par that day']]) {
      item('ITEM-0002').par = 8; note({ parBefore: before });
      const asked = await apply(await page());
      if (asked.indexOf('"Tape" 8 → 3 (' + was + ') [Cancel/Apply]') < 0 || item('ITEM-0002').par !== 3) fail('notes', 'Apply over a newer par asked ' + asked + ', saved ' + item('ITEM-0002').par);
    }
    // Closed meanwhile, on another page or by the phone: nothing changes, it says so,
    // and the page loads again (the phone's next one may be waiting).
    for (const more of [{ review: 'dismissed' }, { review: 'reverted' }, { review: 'applied', kind: 'add_today', vendor: 'Sysco', id: 'ITEM-0003' }]) {
      item('ITEM-0002').par = 1; note(Object.assign({}, more, { review: 'open' }));
      const p = await page(), was = JSON.stringify(st.tables);
      st.quickEdits[0].review = more.review;
      await apply(p);
      if (JSON.stringify(st.tables) !== was) fail('notes', 'Apply on a note ' + more.review + ' meanwhile changed the catalog');
      const said = p.says();
      reloads = 0; p.beside();
      if (!/^Apply: This one is no longer waiting for review.* \[OK\]$/.test(said) || reloads !== 1) fail('notes', more.review + ' meanwhile: says ' + said + ', then ' + reloads + ' loads');
    }
    // The page says par 3 and so does the note, but it's 8 by now: nothing is saved,
    // and the note isn't closed without a word.
    item('ITEM-0002').par = 3; note({});
    const old = await page();
    item('ITEM-0002').par = 8;
    await apply(old);
    if (!/changed just now/.test(old.says()) || item('ITEM-0002').par !== 8 || st.quickEdits[0].review !== 'open') fail('notes', 'a par changed since the page opened: says ' + (old.says() || 'nothing') + ', par ' + item('ITEM-0002').par + ', the note ' + st.quickEdits[0].review);
    // Saved, its answer lost: pressed again, there's nothing left to save, and the note closes.
    item('ITEM-0002').par = 1; note({});
    const lost = await page();
    item('ITEM-0002').par = 3;
    await apply(lost);
    if (lost.says() || item('ITEM-0002').par !== 3 || st.quickEdits[0].review !== 'applied') fail('notes', 'Apply again after its answer was lost: says ' + (lost.says() || 'nothing') + ', the note ' + st.quickEdits[0].review);
    // On the list when the page opened, taken off it since: it goes back on.
    note({ kind: 'add_today', vendor: 'Sysco', id: 'ITEM-0001', parBefore: null, parAfter: null });
    const had = await page(), rows = () => st.tables.pickRows.filter(r => r.vendor === 'Sysco' && r.id === 'ITEM-0001').length;
    const were = rows();
    st.tables.pickRows = st.tables.pickRows.filter(r => !(r.vendor === 'Sysco' && r.id === 'ITEM-0001'));
    await apply(had);
    if (were !== 1 || rows() !== 1 || st.quickEdits[0].review !== 'applied') fail('notes', 'taken off the list since: ' + were + ' then ' + rows() + ' on it, the note ' + st.quickEdits[0].review);
    // One at a time: the reload after the first would cut off the second.
    item('ITEM-0002').par = 1; note({});
    st.quickEdits.push(Object.assign({}, st.quickEdits[0], { qid: 932, parAfter: 6 }));
    const two = await page();
    two.host.overview.review(931, 'applied'); two.press('Apply');
    const dim = two.t.ctx.document.documentElement.attrs['aria-busy'] === 'true' && /\[aria-busy="true"\] \[data-apply\]/.test(srcOf(SHELL_FILE));
    two.host.overview.review(932, 'applied'); two.host.overview.review(932, 'dismissed');
    await settle();
    const asked2 = two.says();
    if (!dim || asked2 || item('ITEM-0002').par !== 3 || st.quickEdits.map(q => q.review).join() !== 'applied,open') fail('notes', 'a second one pressed while the first is out: buttons ' + (dim ? 'off' : 'on') + ', asked ' + (asked2 || 'nothing') + ', notes ' + st.quickEdits.map(q => q.review).join());
    // One dismissed, then the next: its buttons are on again.
    item('ITEM-0002').par = 1; note({});
    st.quickEdits.push(Object.assign({}, st.quickEdits[0], { qid: 932, parAfter: 6 }));
    const pair = await page();
    pair.host.overview.review(931, 'dismissed'); await settle();
    pair.host.overview.review(932, 'applied');
    if (!/1 → 6/.test(pair.says())) fail('notes', 'Apply on the next one after a Dismiss: asked ' + (pair.says() || 'nothing'));
    // A link pressed before it's saved waits for it, then goes: nothing is dropped.
    item('ITEM-0002').par = 1; note({});
    const away = await page(); let went = null;
    reloads = 0; away.host.overview.review(931, 'applied'); away.press('Apply');
    (away.t.ctx.MGE_LEAVE_GUARD || (go => go()))(() => { went = item('ITEM-0002').par; });
    const early = went;
    await settle();
    if (early !== null || went !== 3 || reloads || away.t.ctx.MGE_LEAVE_GUARD) fail('notes', 'a link pressed while an Apply is out: left with par ' + (early || went) + ', ' + reloads + ' loads' + (away.t.ctx.MGE_LEAVE_GUARD ? ', the guard still on' : ''));
    // Its vendor got a new name since the page opened: it goes on that vendor's list.
    note({ kind: 'add_today', vendor: 'Sysco', id: 'ITEM-0003', parBefore: null, parAfter: null });
    const named = await page(), all = JSON.stringify(st.tables);
    st.tables = JSON.parse(all.replace(/"Sysco"/g, '"Sysco DC"')); st.quickEdits[0].vendor = 'Sysco DC';
    await apply(named);
    if (named.says() || !st.tables.pickRows.some(r => r.vendor === 'Sysco DC' && r.id === 'ITEM-0003') || st.quickEdits[0].review !== 'applied') fail('notes', 'its vendor renamed since: says ' + (named.says() || 'nothing') + ', the note ' + st.quickEdits[0].review);
    st.tables = JSON.parse(all);
    // Dismissed after someone made it permanent: it says so.
    note({});
    const late = await page(); st.quickEdits[0].review = 'applied';
    late.host.overview.review(931, 'dismissed'); await settle();
    const told = late.says(); reloads = 0; late.press('OK');
    if (!/^Dismiss: This one is no longer waiting for review.* \[OK\]$/.test(told) || reloads !== 1) fail('notes', 'Dismiss on one applied meanwhile: says ' + (told || 'nothing') + ', then ' + reloads + ' loads');
    // It can't go on that list: the reason, and the note still there to apply later.
    for (const [more, why] of [[{ id: 'ITEM-0004' }, /"Nori" is inactive/], [{ id: 'ITEM-0005' }, /"Rice" has no storage area/],
                               [{ id: 'ITEM-0099' }, /no longer exists\. Press Dismiss/], [{ vendor: 'Costco' }, /The vendor "Costco" isn.t at this store any more\. Press Dismiss/]]) {
      note(Object.assign({ kind: 'add_today', vendor: 'Amazon', id: 'ITEM-0003', parBefore: null, parAfter: null }, more));
      const p = await page(), was = JSON.stringify(st.tables);
      await apply(p);
      if (!why.test(p.says()) || st.quickEdits[0].review !== 'open' || p.t.H().reviews.length !== 1 || JSON.stringify(st.tables) !== was) {
        fail('notes', 'an add that can\'t be applied: says ' + (p.says() || 'nothing') + ', the note ' + st.quickEdits[0].review);
      }
      p.press('OK'); p.host.overview.review(931, 'dismissed'); await settle();
      if (st.quickEdits[0].review !== 'dismissed') fail('notes', 'Dismiss after that did nothing');
    }
    // "Imported": one button, and a click beside it loads the page again too. Another message's doesn't.
    note({});
    const p = await page();
    p.t.ctx.MeImport = { open: o => o.done({ itemsAdded: 1, vendorsAdded: [], skipped: [] }) };
    for (const out of [() => p.press('OK'), p.beside]) {
      reloads = 0;
      p.host.overview.importItems();
      const said = p.says();
      out();
      if (!/^Imported: Imported 1 item\..* \[OK\]$/.test(said) || reloads !== 1 || p.says()) fail('notes', 'after an import: said ' + said + ', ' + reloads + ' loads, then ' + (p.says() || 'closed'));
    }
    p.host.overview.review(931, 'applied'); p.beside();
    if (reloads !== 1) fail('notes', 'the question after it loaded the page too');
  } catch (e) { fail('notes', 'threw: ' + (e.stack || e)); }

  // ---- Import from MarginEdge: one bulk save, through the same path ----
  const beforeImport = (s.changeLog || []).length;
  let imp = null;
  try {
    imp = await tab.tool(token, 'commitImportItems', { newVendors: ['Elpis Wholesale'], items: [
      { name: 'Cup 16oz', primaryVendor: 'Elpis Wholesale', eligible: ['Sysco'], sku: 'C16', category: 'Paper and Packaging' },
      { name: 'lime', primaryVendor: 'Sysco', eligible: [], sku: '', category: 'Produce' }] });
  } catch (e) { fail('import', 'the save failed: ' + e.message); }
  const cup = s.tables.items.find(i => i.name === 'Cup 16oz');
  const elpis = s.tables.vendors.find(v => v.name === 'Elpis Wholesale');
  if (!imp || imp.itemsAdded !== 1 || imp.skipped.length !== 1) fail('import', 'answer: ' + JSON.stringify(imp));
  if (!cup || cup.par !== null || cup.pack !== '' || cup.sku !== 'C16' || JSON.stringify(cup.eligible) !== '["Elpis Wholesale","Sysco"]' ||
      s.tables.pickRows.some(p => p.id === cup.id)) fail('import', 'the item in Supabase: ' + JSON.stringify(cup));
  if (!elpis || JSON.stringify(elpis.mults) !== '[0,0,0,0,0,0,0]') fail('import', 'the vendor in Supabase: ' + JSON.stringify(elpis));
  if (!((s.changeLog || []).length === beforeImport + 1 &&
        s.changeLog[s.changeLog.length - 1].label === 'Imported 1 item from MarginEdge and added 1 vendor (Elpis Wholesale)')) {
    fail('import', 'not logged: ' + JSON.stringify((s.changeLog || []).slice(-1)));
  }
  if (!sameTables(s.tables, tab.H().tables)) fail('import', 'the editor\'s copy differs from Supabase after the import');
  if (JSON.stringify(s.catalog) !== JSON.stringify(require('./fake_supabase.js').catalogFromTables(s))) fail('import', 'the phones\' catalog is behind');

  // ---- Phase 4 tools through Supabase: Manage Vendors, Storage Areas, Shelf
  // to Sheet. Each save lands in the right order for the database's links (a
  // vendor's items let go before it goes, an area's rows before it does, a
  // renamed area carries its rows), then undoes and redoes through Supabase.
  // Item and pick-row order is compared by rank (an undone insert leaves a
  // gap in seq), vendors and areas in Supabase's own order.
  const ranked = t => {
    const c = checkCatalogTables(clone(t));
    c.vendors.sort((a, b) => a.name.localeCompare(b.name));
    c.areas.sort((a, b) => (a.ord - b.ord) || (a.name < b.name ? -1 : 1));
    c.items.sort((a, b) => a.seq - b.seq).forEach((it, i) => { it.seq = i + 1; });
    c.pickRows.sort((a, b) => a.seq - b.seq).forEach((r, i) => { r.seq = i + 1; });
    return c;
  };
  const toolSteps = [
    ['commitAddVendor', 'Costco', [1, 0, 0, 1, 0, 0, 0], '9:30 am'],
    ['commitUpdateVendorMultsAndCutoff', 'Costco', [0, 1, 0, 1, 0, 1, 0], '2:15 PM'],
    ['commitStorageAreasDraft', [{ name: 'Freezer', origName: 'Walk-in' }, { name: 'Walk-in', origName: 'Freezer' },
                                 { name: 'Dry Storage', origName: 'Dry Storage' }, { name: 'Back Room', origName: null }]],
    ['commitStorageAreasDraft', [{ name: 'Dry Storage', origName: 'Back Room' }, { name: 'Freezer', origName: 'Freezer' },
                                 { name: 'Walk-in', origName: 'Walk-in' }]],
    ['commitReorderPickPath', 'Sysco', null],
    ['commitSetItemsVendor', null, 'Sysco', true],
    ['commitSetItemsArea', null, 'Dry Storage'],
    ['commitSetItemsActive', null, false],
    ['commitRemoveVendor', 'Chef Center']
  ];
  for (const [fn, ...args] of toolSteps) {
    if (fn === 'commitReorderPickPath') {
      const data = await tab.tool(token, 'getPickPathForSidebar', 'Sysco');
      const rows = [];
      for (const g of data.groups.slice().reverse()) for (const it of g.items.slice().reverse()) rows.push({ id: it.id, name: it.name, area: g.area });
      for (const it of data.unassigned) rows.push({ id: it.id, name: it.name, area: data.groups[0].area });
      args[1] = rows;
    }
    // The Items page's bulk bar: a few active items with a vendor.
    if (fn === 'commitSetItemsArea' || fn === 'commitSetItemsActive' || fn === 'commitSetItemsVendor') {
      args[0] = tab.H().tables.items.filter(it => it.active && it.primaryVendor && it.primaryVendor !== 'Sysco')
        .slice(0, fn === 'commitSetItemsActive' ? 3 : 4).map(it => it.id);
    }
    const before = clone(s.tables);
    const logged = (s.changeLog || []).length;
    try { await tab.tool(token, fn, ...args); } catch (e) { fail('tools', fn + ' failed: ' + e.message); continue; }
    if ((s.changeLog || []).length !== logged + 1) { fail('tools', fn + ' was not saved'); continue; }
    if (!sameTables(s.tables, tab.H().tables)) { fail('tools', fn + ': the editor\'s copy differs from Supabase'); continue; }
    if (JSON.stringify(s.catalog) !== JSON.stringify(require('./fake_supabase.js').catalogFromTables(s))) fail('tools', fn + ': the phones\' catalog is behind');
    const after = clone(s.tables);
    const change = s.changeLog[s.changeLog.length - 1];
    const u = sb.handle('mog_editor_undo', { p_token: token, p_change_id: change.id, p_by: 'Maria' });
    if (!u.ok) { fail('tools', fn + ': undo refused ' + JSON.stringify(u)); continue; }
    if (norm(ranked(s.tables)) !== norm(ranked(before))) fail('tools', fn + ': undo does not give back the catalog before (' + F.deepDiff(JSON.parse(norm(ranked(s.tables))), JSON.parse(norm(ranked(before)))) + ')');
    const redo = sb.handle('mog_editor_undo', { p_token: token, p_change_id: u.data.changeId, p_by: 'Maria' });
    if (!redo.ok || norm(ranked(s.tables)) !== norm(ranked(after))) fail('tools', fn + ': undoing the undo does not give the change back');
    await tab.run('editorPing', token);   // what the page's reload after an undo does
    stats.tools++;
  }
  const areasNow = s.tables.areas.map(a => a.name).sort().join(',');
  if (areasNow !== 'Dry Storage,Freezer,Walk-in') fail('tools', 'areas after the saves: ' + areasNow);
  if (s.tables.vendors.some(v => v.name === 'Chef Center') || s.tables.items.some(i => i.primaryVendor === 'Chef Center' || i.eligible.indexOf('Chef Center') >= 0)) {
    fail('tools', 'Chef Center is still on items after its removal');
  }

  // ---- Random saves: the copy never drifts from Supabase ----
  const rnd = mulberry32(4242);
  const pick = list => list[Math.floor(rnd() * list.length)];
  for (let i = 0; i < 120; i++) {
    const t = tab.H().tables;
    const item = pick(t.items);
    const vendors = t.vendors.map(v => v.name);
    const k = rnd();
    let call;
    if (k < 0.3) call = ['commitUpsertItem', { mode: 'edit', lookup: item.id, name: item.name, vendor: item.primaryVendor || pick(vendors), pack: item.pack,
      par: pick([1, 2, 3, 0.5, 6]), active: rnd() < 0.85 ? 'true' : 'false', useMult: 'true',
      eligibleVendors: vendors.filter(() => rnd() < 0.5), areaName: rnd() < 0.5 ? pick(t.areas).name : '' }];
    else if (k < 0.45) call = ['commitUpsertItem', { mode: 'add', name: 'New ' + i, vendor: pick(vendors), pack: 'EA', par: 1, active: 'true', useMult: 'true',
      eligibleVendors: [], areaName: rnd() < 0.7 ? pick(t.areas).name : '' }];
    else if (k < 0.6) call = ['commitSwitchActiveVendor', item.id, pick(item.eligible.length ? item.eligible : vendors)];
    else if (k < 0.75) call = ['commitSetVendorItems', pick(vendors), t.items.filter(() => rnd() < 0.3).map(x => x.id)];
    else if (k < 0.85 && t.items.length > 3) call = ['commitDeleteItem', item.id];
    else if (k < 0.88) call = ['commitUpdateVendorMultsAndCutoff', pick(vendors), [1, 0, 1, 0, 1, 0, 0].map(() => pick([0, 1, 2])), pick(['', '10:00'])];
    else if (k < 0.91 && t.areas.length > 1) call = ['commitStorageAreasDraft', t.areas.slice().reverse().map(a => ({ name: rnd() < 0.3 ? a.name + ' ' + i : a.name, origName: a.name }))];
    else call = ['getItemForEdit', item.id];
    try { await tab.tool(token, ...call); } catch (e) { /* the same refusals as Items.gs; catalog_edit checks those */ }
    stats.writes++;
    if (!sameTables(s.tables, tab.H().tables)) { fail('random', 'step ' + i + ' ' + call[0] + ': the editor\'s copy differs from Supabase'); break; }
    if (JSON.stringify(s.catalog) !== JSON.stringify(require('./fake_supabase.js').catalogFromTables(s))) { fail('random', 'the phones\' catalog is behind'); break; }
  }

  stats.logged = (s.changeLog || []).length;

  // ---- Undo through Supabase ----
  const last = s.changeLog[s.changeLog.length - 1];
  const tablesBefore = clone(s.tables);
  const u = sb.handle('mog_editor_undo', { p_token: token, p_change_id: last.id, p_by: 'Maria' });
  if (!u.ok) fail('undo', 'refused: ' + JSON.stringify(u));
  else {
    stats.undos++;
    const redo = sb.handle('mog_editor_undo', { p_token: token, p_change_id: u.data.changeId, p_by: 'Maria' });
    if (!redo.ok || !sameTables(s.tables, tablesBefore)) fail('undo', 'undoing the undo does not give the change back');
  }

  // ---- The other pages: Editor Home sending ?page= on, and tools not in the
  // app shown as coming soon ----
  {
    const t = s.tables;
    // Storage areas and Shelf to Sheet (the app's own pages since
    // 2026-11-11) read their data through webedit_call.
    const atab = makeTab(sb, 'zzedit', srcOf, { page: 'areas' });
    const atoken = (await atab.run('editorAuth', '4321')).token;
    const areas = await atab.tool(atoken, 'getAreasPage');
    if (JSON.stringify(areas.map(a => a.name)) !== JSON.stringify(t.areas.slice().sort((a, b) => a.ord - b.ord).map(a => a.name))) {
      fail('pages', 'Storage areas read ' + JSON.stringify(areas));
    }
    const shelf = await atab.tool(atoken, 'getShelfPage', 'Sysco');
    if (!shelf || !shelf.path || shelf.path.vendor !== 'Sysco' || shelf.vendors.length !== t.vendors.length) {
      fail('pages', 'Shelf to Sheet read ' + JSON.stringify(shelf).slice(0, 120));
    }
    const sections = [{ cards: [{ page: 'items', live: true }, { page: 'pickpath', live: true }, { page: 'history', live: true },
                                { page: 'healthcheck', live: true, en: 'Store Health Check' }, { page: 'nosuchtool', live: true }] }];
    const htab = makeTab(sb, 'zzedit', srcOf, { page: 'home', globals: { HOME_SECTIONS: sections } });
    await htab.run('editorAuth', '4321');
    if (JSON.stringify(sections[0].cards.map(c => c.live)) !== '[true,true,true,true,false]') fail('pages', 'Editor Home tiles: ' + JSON.stringify(sections[0].cards));
    if (sections[0].cards[3].page !== 'overview' || sections[0].cards[3].en !== 'Overview') fail('pages', 'the Health Check tile opens ' + sections[0].cards[3].page);
    const jump = makeTab(sb, 'zzedit', srcOf, { page: 'home', search: '?page=items&area=__none&t=abc' });
    if (jump.ctx.__replaced !== 'items.html?area=__none') fail('pages', '?page=items went to ' + jump.ctx.__replaced);
    const hist = makeTab(sb, 'zzedit', srcOf, { page: 'home', search: '?page=history' });
    if (hist.ctx.__replaced !== 'history.html') fail('pages', '?page=history went to ' + hist.ctx.__replaced);
    const stay = makeTab(sb, 'zzedit', srcOf, { page: 'home', search: '?page=nosuchtool' });
    if (stay.ctx.__replaced) fail('pages', 'a page not in the app left Editor Home for ' + stay.ctx.__replaced);
    stats.pages = 1;
  }

  // ---- Inside the app (docs/MOG_OneApp_Spec.md U2): its session and language, never a PIN ----
  {
    const asked = [];
    const shell = { token: async failed => { asked.push(failed); return token; }, lang: () => 'es', open: page => { shell.opened = page; } };
    const emb = makeTab(sb, 'zzedit', srcOf, { search: '?embed=1', globals: { parent: { MOG_SHELL: shell } } });
    if (emb.ctx.MOG_EMBED !== true) fail('embed', 'the page did not see the app');
    if (emb.store.get('mog_edit_lang') !== 'es') fail('embed', 'the page did not open in the app\'s language');
    // The session the page was handed ran out: the app renews it.
    if (!(await emb.run('editorPing', 'ran-out').catch(() => ({}))).ok) fail('embed', 'a run-out session was not renewed through the app');
    if (asked[0] !== 'ran-out' || emb.H().token !== token) fail('embed', 'renewed with ' + JSON.stringify(asked) + ', holding ' + emb.H().token);
    // The page still sends the session it was handed; the renewed one is used, with no second check.
    try { await emb.tool('ran-out', 'getManageItemsBootstrap'); } catch (e) { fail('embed', 'a call with the page\'s first session failed: ' + e.message); }
    if (asked.length !== 1) fail('embed', 'a call with the page\'s first session went back to the app (' + asked.length + ' asks)');
    // It runs out mid-page: the call is answered with the app's fresh session.
    emb.H().token = 'ran-out-later';
    let report = null;
    try { report = await emb.tool('ran-out-later', 'getStoreHealthReport'); } catch (e) { fail('embed', 'a call after the session ran out failed: ' + e.message); }
    if (report && !Array.isArray(report.checks)) fail('embed', 'the retried call answered ' + JSON.stringify(report).slice(0, 80));
    if (emb.H().token !== token) fail('embed', 'the page kept the run-out session');
    // "← Editor home" goes to the app's Manage home, beside the sidebar.
    emb.ctx.MOG_EMBED_OPEN('overview');
    if (shell.opened !== 'overview') fail('embed', '"Editor home" went to ' + shell.opened);
    // Not in the app: a page signs in itself, and asks nobody.
    const plain = makeTab(sb, 'zzedit', srcOf, { search: '?embed=1', top: true });
    if (plain.ctx.MOG_EMBED !== false || (await plain.run('editorPing', 'ran-out')).ok) fail('embed', 'a page in its own tab acted as if inside the app');
    // Opened by itself on a computer: the app opens it, at #<page>.
    const desk = { matchMedia: () => ({ matches: true }) };
    const alone = makeTab(sb, 'zzedit', srcOf, { page: 'vendors', top: true, globals: desk });
    if (alone.ctx.__replaced !== '../#vendors') fail('embed', 'Manage Vendors opened by itself went to ' + alone.ctx.__replaced);
    const aloneHome = makeTab(sb, 'zzedit', srcOf, { page: 'home', search: '?page=items&view=setup&t=abc', top: true, globals: desk });
    if (aloneHome.ctx.__replaced !== '../#items?view=setup') fail('embed', 'Editor Home ?page=items by itself went to ' + aloneHome.ctx.__replaced);
    const phone = makeTab(sb, 'zzedit', srcOf, { page: 'vendors', top: true, globals: { matchMedia: () => ({ matches: false }) } });
    if (phone.ctx.__replaced) fail('embed', 'a page on a phone left for ' + phone.ctx.__replaced);
    stats.embed = 1;
  }

  return { failures, stats };
}

const CONTROLS = [
  { name: 'a token from another store is accepted', scenario: 'stores',
    find: '    if (!data || !data.store || data.store.slug !== cfg.slug) return false;', replace: '    if (!data) return false;' },
  { name: 'a save someone else beat to the row is not retried', scenario: 'conflict',
    find: "      if (r.error === 'CONFLICT' && pass === 0) { held = H.tables; await refresh(); continue; }", replace: '' },
  { name: 'the retry puts back the other editor\'s change (#66)', scenario: 'merge', file: CE_FILE,
    find: '      for (const f of theirs) after[f] = clone(now[f]);\n', replace: '' },
  { name: 'a field both changed is sent anyway (#66)', scenario: 'merge', file: CE_FILE,
    find: '      if (mineHere.some(f => theirs.indexOf(f) >= 0 && v(f, op.after[f]) !== v(f, now[f]))) return null;\n', replace: '' },
  { name: 'the same value from both is refused', scenario: 'merge', file: CE_FILE,
    find: ' && v(f, op.after[f]) !== v(f, now[f])', replace: '' },
  { name: 'their rename in letter case only is put back', scenario: 'merge', file: CE_FILE,
    find: '    if (JSON.stringify(renames) !== JSON.stringify((first || []).filter(op => op.rename))) return null;\n', replace: '' },
  { name: 'a row the other editor added is deleted (#66)', scenario: 'merge', file: CE_FILE,
    find: '      if (!was || !now) return null;                     // a row they added or removed\n', replace: '' },
  { name: 'a renamed row passes for a new one, over the other editor\'s change (#157)', scenario: 'merge', file: CE_FILE,
    find: '    for (const t of [oldT, freshT]) for (const r of renames) (r.rename === \'vendors\' ? renameVendor : renameArea)(t, r.from, r.to);\n', replace: '' },
  { name: 'the same draft saved again overwrites theirs (#66)', scenario: 'merge',
    find: '      H.tables = drawn.tables; H.version = drawn.version;\n', replace: '' },
  { name: 'a renewed session loads fresh tables under the page\'s draft (#105)', scenario: 'expired',
    find: '    H.token = fresh;\n    return rpc(', replace: '    H.token = fresh;\n    await refresh();\n    return rpc(' },
  { name: 'a session that ran out is not renewed under an Undo or an Apply (#68)', scenario: 'expired',
    find: '    const fresh = asks ? await SHELL.token(params.p_token) : null;', replace: '    const fresh = null;' },
  { name: 'a session the app can\'t renew puts the page\'s own PIN card up (#138)', scenario: 'kept',
    find: "    if (!fresh) throw new Error(tr('That didn", replace: "    if (!fresh) return r;\n    if (!fresh) throw new Error(tr('That didn" },
  { name: 'the app\'s own session over too: the page\'s PIN card, over the app\'s question (#138)', scenario: 'kept',
    find: '    return rpc(fn, Object.assign({}, params, { p_token: fresh }), asks - 1);', replace: '    return post(fn, Object.assign({}, params, { p_token: fresh }));' },
  { name: 'a server that takes no session is asked for ever (#138)', scenario: 'kept',
    find: 'p_token: fresh }), asks - 1);', replace: 'p_token: fresh }), asks);' },
  { name: 'the PIN card gets its reason in one language (#141)', scenario: 'kept',
    find: 'Object.assign(new Error(tr(en, es)), { en: en, es: es });', replace: 'new Error(tr(en, es));' },
  { name: 'signed in again, fresh tables go under unsaved edits (#138)', scenario: 'kept',
    find: 'Object.assign(H, drawn, { token: r.data.token });', replace: 'Object.assign(H, { token: r.data.token });' },
  { name: 'signed in again with nothing unsaved, the page keeps old tables (#138)', scenario: 'kept',
    find: "typeof window.MGE_LEAVE_GUARD === 'function' ? { tables", replace: 'H.tables ? { tables' },
  { name: 'a page opened with no session to be had doesn\'t say why (#141)', scenario: 'kept',
    find: "        if (!fresh) throw worded('The session", replace: "        if (false) throw worded('The session" },
  { name: 'an Apply or a Dismiss that fails is titled Undo (#141)', scenario: 'expired',
    find: 'say(e.message, e.message, title, next);', replace: 'say(e.message, e.message);' },
  { name: 'a save whose answer was lost is sent as a new one (#69)', scenario: 'lost',
    find: '      if (pass === 1 && landed(first.ops)) return first.result;\n', replace: '' },
  { name: 'an add corrected after a lost answer lands twice (#69)', scenario: 'lost', file: CE_FILE,
    find: "if (!was && !now && op.t === 'items' && ", replace: "if (false && op.t === 'items' && " },
  { name: 'the server\'s own words reach the person (#70)', scenario: 'words',
    find: '      throw refused(r);\n    }\n  }\n', replace: '      throw new Error(r.error);\n    }\n  }\n' },
  { name: 'a vendor gone since isn\'t named (#70)', scenario: 'words',
    find: '    if (gone) return new Error(', replace: '    if (false) return new Error(' },
  { name: 'an Undo that can\'t go says to check what was typed (#70)', scenario: 'words',
    find: '    refused(r);   // the server\'s own words, to the console\n', replace: '    { const e = refused(r); say(e.message, e.message); return; }\n' },
  { name: 'the browser\'s own words reach the person (#70)', scenario: 'words',
    find: "if (!e || (e.name !== 'AbortError' && e.name !== 'TypeError')) throw e;", replace: "if (!e || e.name !== 'AbortError') throw e;" },
  { name: 'a draft saved again after a second conflict overwrites theirs (#105)', scenario: 'expired',
    find: '      H.tables = drawn.tables; H.version = drawn.version;\n', replace: '' },
  { name: 'a draft saved again after a failed save takes a vendor off someone else\'s item', scenario: 'lists',
    find: '      H.tables = drawn.tables; H.version = drawn.version;\n', replace: '' },
  { name: 'a replay changes a card this save never touched', scenario: 'lists', file: CE_FILE,
    find: '      if (left.some(f => mineHere.indexOf(f) < 0)) return null;       // the fresh tables made this save do something new\n', replace: '' },
  { name: 'a row that moves out of a deleted area is sent as a change', scenario: 'lists', file: CE_FILE,
    find: "        if (old && t === 'pickRows' && goneAreas.has(old.area)) { dels.push({ t: t, key: k, before: old, after: null }); old = null; }\n", replace: '' },
  { name: 'Apply takes the vendor off items with no storage area', scenario: 'lists',
    find: 'out.ops.filter(op => (op.after || op.before).id === r.itemId)', replace: 'out.ops' },
  { name: 'a saved change is not kept in the editor\'s copy', scenario: 'tools',
    find: '        H.tables = CE.applyOps(H.tables, out.ops);', replace: '' },
  { name: 'saves do not say who made them', scenario: 'tools',
    find: "      const r = await rpc('mog_editor_apply', { p_token: H.token, p_label: out.label, p_by: by, p_ops: out.ops });",
    replace: "      const r = await rpc('mog_editor_apply', { p_token: H.token, p_label: out.label, p_by: null, p_ops: out.ops });" },
  { name: 'Apply clears the flag but changes nothing', scenario: 'review',
    find: '        if (plan.ops.length) {', replace: '        if (false) {' },
  { name: 'Apply adds the item to the list but not where it is stored', scenario: 'review',
    find: "    const out = CE.call(T, 'commitSetVendorItems', [r.vendor, onList.concat([r.itemId])]);",
    replace: "    const out = CE.call(T, 'commitSetVendorItems', [r.vendor, onList]);" },
  { name: 'Apply asks about the par of that day', scenario: 'notes',
    find: 'now = num(parShown(r))', replace: 'now = num(r.parBefore)' },
  { name: 'a par changed since the page opened: its note goes, nothing saved', scenario: 'notes',
    find: '      if (num(row.par) !== num(parShown(r))) throw changedNow();', replace: '      if (num(parShown(r)) === num(r.parAfter)) return { ops: [], label: \'\' };' },
  { name: 'an Apply whose answer was lost can\'t be pressed again', scenario: 'notes',
    find: '      if (JSON.stringify(row.par) === JSON.stringify(r.parAfter)) return', replace: '      if (false) return' },
  { name: 'taken off the list since the page opened: its note goes, nothing saved', scenario: 'notes',
    find: 'const onList = T.pickRows', replace: 'const onList = H.tables.pickRows' },
  { name: 'a second Apply goes out behind the first', scenario: 'notes',
    find: '    if (!r || reviewOut) return;', replace: '    if (!r) return;' },
  { name: 'nothing shows that an Apply is out', scenario: 'notes',
    find: "document.documentElement.setAttribute('aria-busy', String(on));", replace: '' },
  { name: 'the buttons look on while an Apply is out', scenario: 'notes', file: SHELL_FILE,
    find: '[aria-busy="true"] [data-apply], ', replace: '' },
  { name: 'a link pressed while an Apply is out drops it', scenario: 'notes',
    find: "        if (typeof window.MGE_LEAVE_GUARD !== 'function') window.MGE_LEAVE_GUARD = hold;\n", replace: '' },
  { name: 'the browser asks about leaving after every Apply', scenario: 'notes',
    find: '      if (window.MGE_LEAVE_GUARD === hold) window.MGE_LEAVE_GUARD = null;\n', replace: '' },
  { name: 'a vendor renamed since the page opened passes for one the store dropped', scenario: 'notes',
    find: 'const plan = reviewOps(note, now.data.tables);', replace: 'const plan = reviewOps(r, now.data.tables);' },
  { name: 'Dismiss after someone applied it says nothing', scenario: 'notes',
    find: "      if (!m.ok && status === 'dismissed') { gone(); return; }\n", replace: '' },
  { name: 'a refused Apply leaves the buttons off', scenario: 'notes',
    find: '      reviewBusy(false);\n      if (e.message', replace: '      if (e.message' },
  { name: 'a Dismiss that went through leaves the buttons off', scenario: 'notes',
    find: '    reviewBusy(false);\n    H.reviews = ', replace: '    H.reviews = ' },
  { name: 'a note that\'s gone: the page keeps its old list', scenario: 'notes',
    find: 'en un teléfono.\', title, leave);', replace: 'en un teléfono.\', title);' },
  { name: 'Apply on a note closed meanwhile still saves', scenario: 'notes',
    find: '.find(x => x.id === r.id);   // its vendor may have a new name', replace: '.find(x => x.id === r.id) || r;' },
  { name: 'an item that can\'t go on a list: its note goes without a word', scenario: 'notes',
    find: "    if (!ops.some(op => op.t === 'pickRows')) {", replace: '    if (false) {' },
  { name: '"Imported" left by a click beside it keeps the old page', scenario: 'notes',
    find: 'onClose: reload', replace: 'onConfirm: reload' },
  { name: 'the message box forgets what closing it does', scenario: 'notes', file: SHELL_FILE,
    find: '    if (MGE_DLG_ONCLOSE) MGE_DLG_ONCLOSE();\n', replace: '' },
  { name: 'closing a later message loads the page again', scenario: 'notes', file: SHELL_FILE,
    find: 'MGE_DLG_ONCLOSE = opts.onClose || null;', replace: 'if (opts.onClose) MGE_DLG_ONCLOSE = opts.onClose;' },
  { name: 'an old link\'s token goes on to the page', scenario: 'pages',
    find: '      const rest = linkQuery(params);', replace: "      params.delete('page');\n      const rest = params.toString();" },
  { name: 'a vendor goes before its items let go of it', scenario: 'tools', file: CE_FILE,
    find: '.concat(renames, early, puts, late);', replace: '.concat(renames, early, late, puts);' },
  { name: 'Editor Home\'s Health Check tile goes nowhere', scenario: 'pages',
    find: "          if (c.page === 'healthcheck') Object.assign(c, { page: 'overview', en: 'Overview', es: 'Resumen' });", replace: '' },
  { name: 'Editor Home offers tools not in the app', scenario: 'pages',
    find: '          if (!PAGES[c.page]) c.live = false;', replace: '' },
  { name: 'a renamed area is sent as a delete and an add', scenario: 'tools', file: CE_FILE,
    find: "    for (const r of renames) (r.rename === 'vendors' ? renameVendor : renameArea)(b, r.from, r.to);", replace: '' },
  { name: 'a page inside the app asks for the PIN when its session runs out', scenario: 'embed',
    find: '        const fresh = await SHELL.token(String(token || \'\'));', replace: '        const fresh = null;' },
  { name: 'a call inside the app keeps the run-out session', scenario: 'embed',
    find: '      if (SHELL && H.token) token = H.token;   // the session the app renewed, not the page\'s first one', replace: '' },
  { name: 'an editor page opened by itself on a computer stays put', scenario: 'embed',
    find: "    location.replace('../#' + ROUTE + (filter ? '?' + filter : ''));", replace: '' },
  { name: 'a page opened by itself loses its filter', scenario: 'embed',
    find: "    location.replace('../#' + ROUTE + (filter ? '?' + filter : ''));", replace: "    location.replace('../#' + ROUTE);" }
];

(async () => {
  let failed = 0;
  const live = await runSuite(SRC);
  const st = live.stats;
  console.log(`editor_host: ${st.tools} tool saves undone and redone, ${st.writes} random calls, ${st.logged} saves logged, ${st.conflicts} conflict retried, ${st.undos} undone, ${st.reviews} reviews closed`);
  if (live.failures.length) {
    failed++;
    console.log(`FAIL  ${live.failures.length} problem(s):`);
    for (const f of live.failures.slice(0, 10)) console.log('      ' + f);
  } else if (!st.conflicts || !st.undos || st.logged < 40 || st.reviews !== 3 || st.tools !== 9 || !st.pages || !st.embed) {
    failed++;
    console.log('FAIL  a case was never exercised');
  } else {
    console.log('PASS  the static host signs in, answers, saves, retries and stays equal to Supabase');
  }
  for (const c of CONTROLS) {
    let r;
    try {
      const target = c.file || HOST_FILE;
      const planted = F.plant(SRC(target), c.find, c.replace);
      r = await runSuite(file => (file === target ? planted : SRC(file)));
    } catch (e) { failed++; console.log(`FAIL  control "${c.name}" crashed: ${e.message}`); continue; }
    const hits = r.failures.filter(f => f.indexOf('[' + c.scenario + ']') === 0).length;
    if (hits) console.log(`PASS  control "${c.name}" bites (${hits} in "${c.scenario}")`);
    else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite "${c.scenario}" (${r.failures.length} other: ${r.failures[0] || '-'})`); }
  }
  console.log(failed ? `editor_host: ${failed} FAILED` : 'editor_host: ALL PASS');
  process.exit(failed ? 1 : 0);
})();
