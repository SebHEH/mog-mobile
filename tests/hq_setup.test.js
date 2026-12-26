'use strict';
// GATE: HQ's setup of stores from a library, the Libraries bar with ticked
// items, and an LTO's Roll back (HQ audit 2026-12-24, P0 1 to 5).
//
// The whole HQ page (template/hq/index.html, with the real catalogEdit.js and
// ltos.js) runs under Node on a small stand-in for the browser's page, signed
// in, against tests/fake_supabase.js. The scenarios press what a person
// presses and read what the page shows, sends and what the store then holds:
//   - offered:  new stores listed and ticked, filled ones behind a tick, test
//     stores behind another, the other side never; nothing hidden is saved;
//   - copy:     a new store has to say where it copies from; areas, places and
//     days come from there, pars only when ticked, and one Undo takes it all;
//   - guess:    a day never comes from a vendor whose name is only close; a
//     guessed name, a next vendor, multipliers set by hand: in the last step;
//   - older:    a library item renamed since: the store's item under the old name is
//     that item, keeps its name, isn't added again and gains vendors;
//   - asleep:   items the store made inactive, by name, back only with the tick; a
//     pack or main vendor that differs is listed, never changed; long lists fold;
//   - twins:    an active item under the older name goes before an inactive one under
//     the new name; one that came with a finished LTO is named as that;
//   - look:     deleted items, a transfer vendor that is the store itself, an
//     item with no vendor left, a vendor with no day: by name, before the save;
//   - save:     a double press sends once; a refusal shows the plan again; the
//     old plan is never sent; the page says Saving until HQ has read again; a database without v45 still works;
//   - bar:      the setup and the removal at opposite ends, the same words;
//   - rollback: away from End this LTO, only with the LTO's name typed.
//
// A passing run ends with "hq_setup: ALL PASS". world() is also what the
// browser check of this page runs on.

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { FakeSupabase } = require('./fake_supabase.js');

const PAGE = 'template/hq/index.html', CEF = 'template/editor/catalogEdit.js', LTF = 'template/hq/ltos.js', VNF = 'template/hq/vendors.js';
const PASS = 'correct horse battery';
const clone = x => JSON.parse(JSON.stringify(x));
const NONE = [0, 0, 0, 0, 0, 0, 0];
const day = (...on) => NONE.map((x, i) => (on.indexOf(i) >= 0 ? 7 : 0));

const LIB = [
  { name: 'Lime', pack: 'CS', vendor: 'Sysco', backups: ['B&T'], notes: '' },
  { name: 'Salt', pack: 'CS', vendor: 'B&T', backups: [], notes: '' },
  { name: 'Mint', pack: 'EA', vendor: 'Sysco', backups: [], notes: '' },
  { name: 'Rice', pack: '50 LB', vendor: 'Sysco', backups: [], notes: '' },
  { name: 'Yuzu', pack: 'EA', vendor: 'Sysco', backups: [], notes: '' },
  { name: 'Dough', pack: 'BAG', vendor: 'Transfer (Rosslyn)', backups: ['Sysco'], notes: '' },
  { name: 'House sauce', pack: 'QT', vendor: 'Transfer (Rosslyn)', backups: [], notes: '' },
  { name: 'Zest', pack: 'EA', vendor: 'Zed Farms', backups: [], notes: '' }
];
const item = (n, name, v, eligible, par, pack) => ({ id: 'ITEM-000' + n, name, primaryVendor: v, pack: pack || 'CS', par, active: true, useMult: true,
  notes: '', sku: '', category: '', eligible, seq: n });
const at = (vendor, n, area, shelfOrder, seq) => ({ vendor, id: 'ITEM-000' + n, area, shelfOrder, seq });
// Rosslyn BOH: Mint before Lime on Sysco's list, and Rice in another pack.
const ROSSLYN = () => ({
  vendors: [{ name: 'Sysco', mults: day(0, 3), cutoff: null }, { name: 'B&T', mults: day(2), cutoff: null }],
  areas: [{ name: 'Walk-in', ord: 10 }, { name: 'Dry Storage', ord: 20 }, { name: 'Freezer', ord: 30 }],
  items: [item(1, 'Lime', 'Sysco', ['Sysco', 'B&T'], 3), item(2, 'Salt', 'B&T', ['B&T'], 2), item(3, 'Mint', 'Sysco', ['Sysco'], 6, 'EA'),
          item(4, 'Rice', 'Sysco', ['Sysco'], 9, '25 LB'), item(5, 'Yuzu', 'Sysco', ['Sysco'], null, 'EA')],
  pickRows: [at('Sysco', 3, 'Walk-in', 10, 1), at('Sysco', 1, 'Walk-in', 20, 2), at('B&T', 1, 'Walk-in', 10, 3), at('B&T', 2, 'Dry Storage', 10, 4),
             at('Sysco', 4, 'Dry Storage', 10, 5), at('Sysco', 5, 'Freezer', 10, 6)]
});
const EMPTY = () => ({ vendors: [], areas: [], items: [], pickRows: [] });

function world() {
  const sb = new FakeSupabase(Date.UTC(2026, 11, 24, 15));
  sb.hqState().users.set('Ana', { pass: PASS, invite: null, inviteExpires: 0, fail: 0, lockedUntil: 0, roles: ['hq'] });
  const foh = () => Object.assign(EMPTY(), { vendors: [{ name: 'Sysco Foods', mults: day(1), cutoff: null }] });
  for (const [slug, location, side, isTest, tables] of [
    ['rpnew', 'Roll Play Fairfax BOH', 'BOH', false, EMPTY()], ['rpnewf', 'Roll Play Fairfax FOH', 'FOH', false, foh()],
    ['rpr', 'Roll Play Rosslyn BOH', 'BOH', false, ROSSLYN()], ['rprfo', 'Roll Play Rosslyn FOH', 'FOH', false, foh()],
    ['rptest', 'Roll Play Rosslyn BOH (TEST)', 'BOH', true, ROSSLYN()]]) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    Object.assign(s, { profile: { timeZone: 'America/New_York', location, abbr: slug.toUpperCase(), concept: 'roll-play' }, side, isTest,
      phoneDirect: true, editorDirect: true, closeDirect: true, version: 1, pins: { pin: '4321', master: '9999' }, recipients: [], tables });
  }
  // Fairfax FOH calls Sysco "Sysco Foods", and HQ remembers it.
  sb.hqState().links.push({ slug: 'rpnewf', hqName: 'Sysco', vendor: 'Sysco Foods' });
  // Rosslyn BOH deletes Yuzu, as its own Manage page does.
  const r = sb.stores.get('rpr'), CE = loadCE(F.source(null, CEF)), del = CE.call(r.tables, 'commitDeleteItem', ['ITEM-0005']);
  sb.handle('mog_editor_apply', { p_token: editor(sb, 'rpr'), p_label: del.label, p_by: 'KM', p_ops: del.ops });
  if (r.tables.items.length !== 4) throw new Error('world: Yuzu is still there');
  sb.hqState().libraries.set('roll-play|BOH', { concept: 'roll-play', side: 'BOH', version: 3, items: clone(LIB), updatedAt: new Date(sb.nowMs).toISOString(), updatedBy: 'HQ · Ana' });
  return sb;
}
// Rosslyn BOH with a vendor whose name is only close to the library's, and multipliers set by hand.
function world2() {
  const sb = world(), v = sb.stores.get('rpr').tables.vendors;
  v.push({ name: 'Zed Farm Supply', mults: day(4), cutoff: null });
  v.find(x => x.name === 'B&T').mults = [1.5, 0, 0, 2.5, 0, 0, 0];
  return sb;
}
// An LTO running at Rosslyn BOH, sent as HQ sends one.
function withLto(sb) {
  const CE = loadCE(F.source(null, CEF)), items = [{ name: 'Pho broth', pack: 'QT', vendor: 'Sysco', backups: [], notes: '' }];
  const out = CE.call(sb.stores.get('rpr').tables, 'commitHqRollout', [{ label: LTO_NAME, vendors: [], items, lto: 'lto_test0001chefspho' }]);
  const r = sb.handle('mog_hq_apply', { p_token: signIn(sb), p_changes: [{ slug: 'rpr', label: out.label, ops: out.ops }], p_links: [], p_libraries: null,
    p_lto: { action: 'send', id: 'lto_test0001chefspho', concept: 'roll-play', name: LTO_NAME, items, stores: [{ slug: 'rpr', vendorsAdded: [], backupsAdded: [] }] } });
  if (!r.ok) throw new Error('withLto: ' + JSON.stringify(r));
  return sb;
}
const LTO_NAME = 'Chef’s Fall Pho';
const editor = (sb, slug) => sb.handle('mog_editor_login', { p_slug: slug, p_pin: '4321' }).data.token;
const signIn = sb => sb.handle('mog_hq_login', { p_name: 'Ana', p_passphrase: PASS }).data.token;
function loadCE(text) { const ctx = { window: {}, module: undefined }; vm.createContext(ctx); vm.runInContext(text, ctx, { filename: CEF }); return ctx.window.CatalogEdit || ctx.CatalogEdit; }

// ---- The page on a stand-in for the browser's ----
const un = s => String(s).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function parse(tag) {
  const attrs = {};
  for (const m of tag.replace(/^<\w+/, '').matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[m[1]] = m[2] === undefined ? '' : un(m[2]);
  const el = { id: attrs.id || '', value: attrs.value || '', checked: 'checked' in attrs, disabled: 'disabled' in attrs, textContent: '', className: '', focus() {}, click() {}, scrollIntoView() {}, close() { el.open = false; }, showModal() { el.open = true; },
    getAttribute: k => (k in attrs ? attrs[k] : null), hasAttribute: k => k in attrs, setAttribute(k, v) { attrs[k] = v; } };
  el.closest = () => el;
  return el;
}
async function open(src, sb, opts) {
  opts = opts || {};
  const html = src[PAGE], hosts = {}, on = {}, sent = [], o = { sent, sb, on, lose: false, down: false, asks: [] };
  const cut = html.lastIndexOf('<script>'), body = html.slice(0, cut), script = html.slice(cut + 8, html.lastIndexOf('</script>'));
  // The rows of a list, as renderLibTicks looks for them: Libraries' have a tick box, Vendors' don't.
  const rowsOf = (sel, html) => (sel !== '.lwrap' ? [] : html.split('<div class="lwrap"').slice(1).map(row => {
    const box = row.match(/<input[^>]*\sdata-libtick="[^>]*>/), el = box && parse(box[0]);
    return { classList: { toggle() {} }, querySelector: () => el };
  }));
  // An element with an id, in the page or in what the page wrote into one.
  const host = tag => {
    const el = parse(tag);
    let inner = '', kids = [];
    Object.defineProperty(el, 'innerHTML', { get: () => inner, set: v => { inner = String(v); kids.forEach(k => { if (hosts[k]) hosts[k].innerHTML = ''; delete hosts[k]; }); kids = add(inner); } });
    el.hidden = el.hasAttribute('hidden'); el.classList = { toggle() {}, add() {}, remove() {} }; el.style = {};
    el.querySelectorAll = sel => rowsOf(sel, inner);
    return el;
  };
  const add = text => Array.from(text.matchAll(/<\w+[^>]*\sid="([\w-]+)"[^>]*>/g)).map(m => { hosts[m[1]] = host(m[0]); return m[1]; });
  add(body);
  // The setup's and the library's own boxes first: every view stays in the page.
  const order = () => Object.keys(hosts).sort((a, b) => /^(su|lib|vn)-/.test(b) - /^(su|lib|vn)-/.test(a)).map(k => hosts[k]);
  const findTag = re => { for (const text of order().map(h => h.innerHTML).concat(body)) for (const m of text.matchAll(/<(?:button|input|select)\b[^>]*>/g)) if (re.test(m[0])) return hosts[parse(m[0]).id] || parse(m[0]); return null; };
  const byId = id => hosts[id] || null;
  const store = new Map([['mog_hq_token', signIn(sb)], ['mog_hq_roles', '["hq"]']]);
  const storage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const none = { getItem: () => null, setItem() {}, removeItem() {} };
  const concepts = { 'roll-play': 'Roll Play', teasnyou: 'Teas\'n You' };
  const ctx = { console, setTimeout, clearTimeout, AbortController, TextDecoder, location: { reload() { o.reloaded = true; } }, sessionStorage: storage, localStorage: none, scrollTo() {},
    confirm: text => { o.asks.push(text); return true; }, Blob: class { constructor(parts) { o.file = parts.join(''); } }, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    document: { getElementById: byId, querySelectorAll: sel => [].concat(...Object.values(hosts).map(h => rowsOf(sel, h.innerHTML))), querySelector: s => (o.asked = findTag(new RegExp('\\s' + s.slice(1, -1)))), addEventListener: (k, f) => { on[k] = f; }, body: { appendChild() {} },
      createElement: () => ({ click() { o.download = this.download; }, remove() {} }) },
    fetch: async (url, q) => {
      const fn = url.split('/rpc/')[1], p = JSON.parse(q.body);
      if (fn === 'mog_hq_apply') { sent.push(p); await new Promise(r => setImmediate(r)); }
      if (o.down) throw new Error('Failed to fetch');
      if (fn === 'mog_hq_data') await o.hold;
      if (opts.v45 && fn === 'mog_hq_library_log') return { status: 404, text: async () => '{}' };
      const r = sb.handle(fn, p);
      if ((opts.v44 || opts.v45 || opts.v46) && fn === 'mog_hq_data') delete r.data.schema;
      if (opts.v44 && fn === 'mog_hq_data') for (const s of r.data.stores) delete s.dropped;
      if ((opts.v44 || opts.v45) && fn === 'mog_hq_data') for (const l of r.data.libraries) for (const it of l.items) { delete it.id; delete it.was; }
      if (o.lose && fn === 'mog_hq_apply') { o.lose = false; o.down = true; throw new Error('Failed to fetch'); }
      return { status: 200, text: async () => JSON.stringify(r) };
    } };
  ctx.window = ctx;
  vm.createContext(ctx);
  ctx.MOG_HQ = { url: 'https://fake.test', key: 'k', concepts };
  vm.runInContext(src[CEF], ctx, { filename: CEF });
  vm.runInContext(src[LTF], ctx, { filename: LTF });
  vm.runInContext(src[VNF], ctx, { filename: VNF });
  vm.runInContext(F.plant(script, '    resume();\n  })();', '    window.T = { S, renderAll, rolloutPlan, vendorRowsHtml, storeBy, load, signedIn };\n    resume();\n  })();'), ctx, { filename: PAGE });
  o.idle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)); };
  await o.idle();
  o.T = ctx.T;
  o.html = id => hosts[id].innerHTML;
  o.text = id => un((hosts[id].innerHTML || hosts[id].textContent || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  const find = (attr, value) => findTag(value === undefined ? new RegExp('\\s' + attr + '[\\s=>]') : new RegExp('\\s' + attr + '="' + String(value).replace(/&/g, '&amp;').replace(/[|()\\.]/g, '\\$&') + '"'));
  o.find = find;
  // A press: a real one can't reach a button that isn't there, or is off.
  o.click = (attr, value) => { const t = hosts[value] && attr === 'id' ? hosts[value] : find(attr, value); if (!t) throw new Error('nothing to press: ' + attr + '=' + value); return on.click({ target: t }); };
  o.type = (attr, value, to) => { const t = find(attr, value); if (!t) throw new Error('nowhere to type: ' + attr + '=' + value); t.value = to; on.input({ target: t }); };
  o.window = ctx; o.dialog = () => (hosts.ask.open ? hosts['ask-what'].textContent : '');
  o.set = (attr, value, to) => {
    const t = find(attr, value);
    if (!t) throw new Error('nothing to set: ' + attr + '=' + value);
    if (typeof to === 'boolean') t.checked = to; else t.value = to;
    return on.change({ target: t });
  };
  o.tiles = () => Array.from(o.html('su-stores').matchAll(/<button[^>]*data-tile="(\w+)"[^>]*aria-pressed="(\w+)"/g)).map(m => m[1] + (m[2] === 'true' ? '+' : '')).join(' ');
  // Not only the handler: one that asks first waits for its answer.
  o.press = async (...a) => { await Promise.race([o.click(...a), o.idle()]); await o.idle(); };
  ctx.T.S.view = 'libraries'; ctx.T.S.lib = 'roll-play|BOH';
  ctx.T.renderAll();
  return o;
}
async function openSetup(src, sb, opts) {
  const o = await open(src, sb, opts);
  await o.press('id', 'lib-setup-btn');
  return o;
}
const looks = o => (o.html('su-preview').match(/<div class="warnbox">[\s\S]*?<\/ul>/g) || []).map(x => un(x.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ')).join(' || ');
const lists = tb => tb.vendors.map(v => v.name + ': ' + tb.pickRows.filter(r => r.vendor === v.name).sort((a, b) => a.seq - b.seq)
  .map(r => r.area + '/' + tb.items.find(i => i.id === r.id).name).join(', ')).join(' | ');

const SCENARIOS = {
  async offered(src, bad) {
    const o = await openSetup(src, world());
    if (o.tiles() !== 'rpnew+') bad('at first: only the new store, ticked', o.tiles());
    if (o.text('su-stores').indexOf("The 2 FOH stores aren't listed: this is the BOH library.") < 0) bad('the other side\'s line', o.text('su-stores'));
    if (!/Also update stores that already have items \(1\)/.test(o.text('su-stores')) || !/Show test stores \(1\)/.test(o.text('su-stores'))) bad('the two ticks', o.text('su-stores'));
    o.set('id', 'su-have', true);
    if (o.tiles() !== 'rpnew+ rpr') bad('stores with items: listed, not ticked', o.tiles());
    await o.press('data-tile', 'rpr');
    if (o.tiles() !== 'rpnew+ rpr+') bad('a store with items can be ticked', o.tiles());
    o.set('id', 'su-have', false);
    if (o.T.S.setupPlan.map(p => p.st.slug).join() !== 'rpnew') bad('a store no longer listed is still in the save', o.T.S.setupPlan.map(p => p.st.slug).join());
    o.set('id', 'su-have', true);
    if (o.tiles() !== 'rpnew+ rpr') bad('listed again: not ticked by itself', o.tiles());
    o.set('id', 'su-test', true);
    if (o.tiles() !== 'rpnew+ rpr rptest') bad('test stores: listed, not ticked', o.tiles());
    o.T.S.pick.setup.rprfo = true;   // as a page left open would
    o.set('id', 'su-test', false);
    if (o.T.S.setupPlan.some(p => p.st.slug === 'rprfo')) bad('a store of the other side got into the save');
    const forced = o.T.rolloutPlan(clone(LIB), 'x', [o.T.storeBy('rprfo')], '', o.T.S.su);
    if (forced[0].out || !/Not a Roll Play BOH store/.test(forced[0].error || '')) bad('the plan itself takes a store of the other side', forced[0].error);
    // The new store is filled meanwhile, in the same browser session.
    o.sb.stores.get('rpnew').tables = ROSSLYN();
    o.T.S.data = o.sb.handle('mog_hq_data', { p_token: o.T.S.token }).data;
    o.set('id', 'su-have', true);
    if (o.tiles() !== 'rpnew rpr') bad('a store filled meanwhile keeps its tick', o.tiles());
  },
  async copy(src, bad) {
    const sb = world(), o = await openSetup(src, sb), before = clone(sb.stores.get('rpnew').tables);
    if (!o.find('id', 'su-next').disabled || !/Say in step 2 what Fairfax BOH copies/.test(o.text('su-bar'))) bad('"Copy from" can be left unanswered', o.text('su-bar'));
    if (/value="(rptest|rprfo|rpnew)"/.test(o.html('su-copy-in'))) bad('a test store, the other side or the store itself offered to copy from');
    o.set('data-sufrom', 'rpnew', 'rpr');
    if (!o.find('data-sucopy', 'rpnew|places').checked || !o.find('data-sucopy', 'rpnew|days').checked || o.find('data-sucopy', 'rpnew|pars').checked) bad('areas and days ticked, pars not');
    if (!/Pars\. These are Rosslyn BOH's own numbers/.test(o.text('su-copy-in'))) bad('pars don\'t say whose they are', o.text('su-copy-in'));
    const v = o.text('su-vendors');
    if (!/Same days as Fairfax FOH/.test(v) || !/Same days as Rosslyn BOH/.test(v)) bad('a new vendor\'s days: the other side\'s, then the copied store\'s', v);
    await o.press('id', 'su-next');
    const L = looks(o);
    if (!/No delivery day: Transfer \(Rosslyn\), Zed Farms/.test(L) || !/stays off Today until someone sets its days/.test(L)) bad('vendors with no day aren\'t named', L);
    const T = o.text('su-preview');
    if (!/delivery days from Fairfax FOH: Sysco \(Wed\)\./.test(T) || !/delivery days from Rosslyn BOH: B&T \(Thu\)\./.test(T)) bad('the last step doesn\'t say whose days they are', T);
    if (!/The new items: Lime, Salt, Mint, Rice, Yuzu, Dough, House sauce, Zest\./.test(T) || !/The new storage areas: Walk-in, Dry Storage, Freezer\./.test(T)) bad('new items and areas are only counted', T);
    if (!/No place at Rosslyn BOH, so they wait in Needs setup: Yuzu, Dough, House sauce, Zest/.test(L)) bad('items with no place aren\'t named', L);
    if (!o.find('id', 'su-save').disabled) bad('the save works before the tick');
    o.set('id', 'su-seen', true);
    if (o.find('id', 'su-save').disabled) bad('the save doesn\'t work after the tick');
    const shown = clone(o.T.S.setupPlan[0].out.ops);
    await o.press('id', 'su-save');
    if (!o.sent[0] || JSON.stringify(o.sent[0].p_changes[0].ops) !== JSON.stringify(shown)) bad('what was sent isn\'t what was shown');
    const s = sb.stores.get('rpnew'), t = s.tables, days = n => t.vendors.find(x => x.name === n).mults.map(m => (m > 0 ? 1 : 0)).join('');
    if (t.areas.map(a => a.name).join() !== 'Walk-in,Dry Storage,Freezer') bad('areas', JSON.stringify(t.areas));
    if (lists(t).split(' | ').slice(0, 2).join(' | ') !== 'Sysco: Walk-in/Mint, Walk-in/Lime, Dry Storage/Rice | B&T: Walk-in/Lime, Dry Storage/Salt') bad('the count lists aren\'t in the copied store\'s order', lists(t));
    if (days('Sysco') !== '0100000' || days('B&T') !== '0010000' || days('Zed Farms') !== '0000000') bad('days', JSON.stringify(t.vendors));
    if (t.items.some(i => i.par !== null)) bad('a par nobody asked for', JSON.stringify(t.items.filter(i => i.par !== null)));
    sb.handle('mog_editor_undo', { p_token: editor(sb, 'rpnew'), p_change_id: s.changeLog[0].id, p_by: 'GM' });
    if (JSON.stringify(s.tables) !== JSON.stringify(before) || s.changeLog.length !== 2) bad('one Undo doesn\'t empty the store again', JSON.stringify(s.tables).slice(0, 200));
  },
  async pars(src, bad) {
    const sb = world(); sb.stores.get('rpr').tables.vendors.forEach(v => { v.cutoff = '15:00'; });
    const o = await openSetup(src, sb);
    o.set('data-sufrom', 'rpnew', 'rpr'); o.set('data-sucopy', 'rpnew|pars', true); o.set('data-sucopy', 'rpnew|days', false);
    await o.press('data-suday', 'rpnew|zed farms');   // Monday, at this store only
    await o.press('id', 'su-next');
    const L = looks(o);
    if (!/Pars copied from Rosslyn BOH: 3 items get Rosslyn BOH's own numbers/.test(L) || !/Par left empty, Rosslyn BOH has another pack or lists it twice: Rice/.test(L)) bad('pars: whose, and which stay empty', L);
    if (!/No par at Rosslyn BOH to copy, so 4 items without one until the store sets it: Yuzu, Dough, House sauce, Zest/.test(L)) bad('items left without a par aren\'t named', L);
    if (!/delivery days set here: Zed Farms \(Mon\)/.test(o.text('su-preview'))) bad('a day set by hand isn\'t said to be', o.text('su-preview'));
    if (!/No delivery day: B&T, Transfer \(Rosslyn\)/.test(L) || /Zed Farms/.test(L.split('No place')[0])) bad('days: a day set by hand, or days not copied, isn\'t in the last step', L);
    o.set('id', 'su-seen', true);
    await o.press('id', 'su-save');
    const t = sb.stores.get('rpnew').tables;
    if (t.items.map(i => i.name + '=' + i.par).join() !== 'Lime=3,Salt=2,Mint=6,Rice=null,Yuzu=null,Dough=null,House sauce=null,Zest=null') bad('pars', t.items.map(i => i.name + '=' + i.par).join());
    if (t.vendors.find(v => v.name === 'Zed Farms').mults.join('') !== '0000007') bad('the day set by hand', JSON.stringify(t.vendors));
    if (t.vendors.some(v => v.cutoff)) bad('days not ticked, and a cutoff came', JSON.stringify(t.vendors));
  },
  async nothing(src, bad) {
    const sb = world(); sb.stores.get('rpnewf').tables.vendors[0].cutoff = '11:30';
    const o = await openSetup(src, sb);
    o.set('data-sufrom', 'rpnew', 'none');
    if (/Same days as Rosslyn/.test(o.text('su-vendors'))) bad('"Nothing" still copies days');
    if (!/Nothing, except the days this store's other side has, with their cutoffs/.test(o.text('su-copy-in'))) bad('"Nothing" doesn\'t say the other side\'s days still come', o.text('su-copy-in'));
    await o.press('id', 'su-next'); o.set('id', 'su-seen', true); await o.press('id', 'su-save');
    const t = sb.stores.get('rpnew').tables;
    if (t.vendors.map(v => v.name + ' ' + (v.cutoff || 'none')).join() !== 'Sysco 11:30,B&T none,Transfer (Rosslyn) none,Zed Farms none') bad('the other side\'s cutoff doesn\'t come with its days, or one is made up', JSON.stringify(t.vendors));
    if (t.items.length !== 8 || t.areas.length || t.pickRows.length) bad('"Nothing" copied something', JSON.stringify([t.items.length, t.areas, t.pickRows]));
  },
  async guess(src, bad) {
    const sb = world(), r = sb.stores.get('rpr').tables, zero = v => v.mults.every(m => !m);
    r.vendors.push({ name: 'Transfer', mults: day(2), cutoff: '09:00' }, { name: 'Zed Farm Supply', mults: day(4), cutoff: '10:00' });
    Object.assign(r.vendors.find(v => v.name === 'B&T'), { mults: [1.5, 0, 0, 2.5, 0, 0, 0], cutoff: '15:00' });
    // Zest twice there, and one of the two under a vendor that is only a guess for Zed Farms.
    r.items.push(item(6, 'Zest', 'Zed Farm Supply', ['Zed Farm Supply'], 5, 'EA'), item(7, 'Zest', 'B&T', ['B&T'], 9, 'EA'));
    r.pickRows.push(at('Zed Farm Supply', 6, 'Freezer', 10, 20));
    const o = await openSetup(src, sb);
    o.set('data-sufrom', 'rpnew', 'rpr'); o.set('data-sucopy', 'rpnew|pars', true);
    if (!/Rosslyn BOH's “Transfer” \(Thu\) only has a close name: not copied/.test(o.text('su-vendors'))) bad('step 3 doesn\'t name the vendor with a close name', o.text('su-vendors'));
    if (!/Delivers Tuesday and Friday\. Order cutoff 15:00, as at Rosslyn BOH\. Same days as Rosslyn BOH/.test(o.text('su-vendors'))) bad('step 3 doesn\'t show the cutoff that comes', o.text('su-vendors'));
    await o.press('id', 'su-next');
    let L = looks(o);
    if (!/No delivery day: Transfer \(Rosslyn\) \(Rosslyn BOH's “Transfer” \(Thu\) only has a close name: not copied\), Zed Farms/.test(L)) bad('a day from a guessed vendor isn\'t left empty, by name', L);
    if (!/A guess by name, check it: the count order for Zed Farms comes from “Zed Farm Supply” at Rosslyn BOH/.test(L)) bad('places read from a guessed vendor aren\'t named', L);
    if (!/copied as they are: B&T \(Rosslyn BOH: ordered Mon ×1\.5, Thu ×2\.5\)/.test(L)) bad('multipliers set by hand aren\'t named', L);
    if (!/Order cutoffs, copied along with the days: B&T \(15:00 at Rosslyn BOH\)\. The store can change it on its Vendors page\./.test(o.text('su-preview')) || /cutoff/i.test(L)) bad('the last step doesn\'t say which cutoffs come', o.text('su-preview'));
    if (!/lists it twice: Rice, Zest/.test(L)) bad('a par picked by a guessed vendor', L);
    o.set('id', 'su-seen', true); await o.press('id', 'su-save');
    const t = sb.stores.get('rpnew').tables, v = n => t.vendors.find(x => x.name === n);
    if (!zero(v('Transfer (Rosslyn)')) || !zero(v('Zed Farms'))) bad('a day taken from another vendor', JSON.stringify(t.vendors));
    if (v('B&T').mults.join() !== '1.5,0,0,2.5,0,0,0') bad('multipliers set by hand', JSON.stringify(v('B&T')));
    if (v('B&T').cutoff !== '15:00' || t.vendors.some(x => x.cutoff && x.name !== 'B&T')) bad('the cutoff doesn\'t come with the days, or comes from another vendor', JSON.stringify(t.vendors));
    // A day changed by hand: the usual multipliers for those days, and the cutoff stays, named as such.
    const late = world2(); late.stores.get('rpr').tables.vendors.find(x => x.name === 'B&T').cutoff = '15:00';
    const p = await openSetup(src, late);
    p.set('data-sufrom', 'rpnew', 'rpr'); await p.press('data-suday', 'rpnew|b&t');
    if (p.T.S.setupPlan[0].look.days.find(x => x.name === 'B&T').hand || !p.T.S.setupPlan[0].out.ops.some(x => x.t === 'vendors' && x.after.name === 'B&T' && x.after.mults.every(m => m === Math.round(m)))) bad('days changed by hand keep the copied multipliers');
    if (!p.T.S.setupPlan[0].out.ops.some(x => x.t === 'vendors' && x.after.name === 'B&T' && x.after.cutoff === '15:00') || !/Order cutoff 15:00, as at Rosslyn BOH/.test(p.text('su-vendors'))) bad('days changed by hand drop the cutoff, or nobody says it stays', p.text('su-vendors'));
    await p.press('id', 'su-next');
    if (!/Order cutoff copied, though the days were set here: B&T \(15:00 at Rosslyn BOH\)/.test(looks(p)) || /copied along with the days/.test(p.text('su-preview'))) bad('the last step doesn\'t say the cutoff came though the days were set here', p.text('su-preview'));
    // Its only day taken off: no cutoff without a day.
    const bare = world(); Object.assign(bare.stores.get('rpr').tables.vendors.find(x => x.name === 'B&T'), { mults: day(6), cutoff: '15:00' });
    const n = await openSetup(src, bare), came = () => n.T.S.setupPlan[0].out.ops.find(x => x.t === 'vendors' && x.after.name === 'B&T').after.cutoff || '';
    n.set('data-sufrom', 'rpnew', 'rpr');
    const before = came(); await n.press('data-suday', 'rpnew|b&t'); await n.press('id', 'su-next');
    if (before !== '15:00' || came() || /cutoff 15:00|15:00 at/i.test(n.text('su-vendors') + n.text('su-preview')) || !/No delivery day: B&T/.test(looks(n))) bad('a vendor with no day left still gets a cutoff', before + ' > ' + came() + ' ' + n.text('su-preview'));
    // A store that has items: the name it's guessed to have, and a next vendor.
    const q = await openSetup(src, world2());
    await q.press('data-tile', 'rpnew'); q.set('id', 'su-have', true); await q.press('data-tile', 'rpr'); await q.press('id', 'su-next');
    L = looks(q);
    if (!/A guess by name, check it: Zed Farms is “Zed Farm Supply” here/.test(L)) bad('a guessed vendor isn\'t in the last step', L);
    if (!/Main vendor left out here, so ordered from another one: Dough \(Sysco\)/.test(L)) bad('an item that takes its next vendor isn\'t named', L);
    if (!/The new items: Dough, Zest\./.test(q.text('su-preview'))) bad('what a store with items gets isn\'t shown by name', q.text('su-preview'));
    // The store itself, under a name HQ remembers.
    const w = world(); w.hqState().links.push({ slug: 'rpr', hqName: 'Transfer (Rosslyn)', vendor: 'Transfer (Rosslyn)' });
    w.stores.get('rpr').tables.vendors.push({ name: 'Transfer (Rosslyn)', mults: day(), cutoff: null });
    const z = await openSetup(src, w);
    z.set('id', 'su-have', true); await z.press('data-tile', 'rpr'); z.set('data-sufrom', 'rpnew', 'none'); await z.press('id', 'su-next');
    if (!/used as a vendor here because HQ remembers that name: Transfer \(Rosslyn\)/.test(looks(z)) || /you chose to use it/.test(looks(z))) bad('a remembered name is called the person\'s choice', looks(z));
  },
  async look(src, bad) {
    const sb = world(), was = clone(sb.stores.get('rpr').tables), o = await openSetup(src, sb);
    await o.press('data-tile', 'rpnew');
    o.set('id', 'su-have', true); await o.press('data-tile', 'rpr');
    if (o.html('su-copy-in')) bad('a store with items is asked what to copy');
    if (!/Left out: it's this store itself/.test(o.text('su-vendors'))) bad('Rosslyn\'s own transfer isn\'t left out by default', o.text('su-vendors'));
    await o.press('id', 'su-next');
    if (!/Add back the 1 item this store deleted\. Left out now: Yuzu\./.test(o.text('su-preview'))) bad('the deleted item isn\'t named', o.text('su-preview'));
    let L = looks(o);
    if (!/Left out, it's this store itself: Transfer \(Rosslyn\)/.test(L) || !/Not added, no vendor left for it here: House sauce/.test(L)) bad('the store itself, and the item it leaves with no vendor', L);
    o.set('id', 'su-seen', true);
    o.set('data-suback', 'rpr', true);
    if (o.find('id', 'su-seen').checked || !o.find('id', 'su-save').disabled) bad('the tick stays on over another plan');
    if (!/Deleted here before, and added back: Yuzu/.test(looks(o))) bad('an item added back isn\'t named', looks(o));
    o.set('data-suback', 'rpr', false);
    o.set('id', 'su-seen', true);
    await o.press('id', 'su-save');
    const t = sb.stores.get('rpr').tables, dough = t.items.find(i => i.name === 'Dough');
    if (t.items.map(i => i.name).join() !== 'Lime,Salt,Mint,Rice,Dough,Zest') bad('what Rosslyn got', t.items.map(i => i.name).join());
    if (!dough || dough.primaryVendor !== 'Sysco' || dough.eligible.join() !== 'Sysco') bad('an item whose main vendor is left out takes its next one', JSON.stringify(dough));
    if (t.vendors.some(v => /^Transfer/.test(v.name)) || (o.sent[0].p_links || []).some(l => /^Transfer/.test(l.hqName))) bad('the store itself was added or remembered as a vendor');
    if (JSON.stringify(t.items.slice(0, 4)) !== JSON.stringify(was.items) || JSON.stringify(t.pickRows) !== JSON.stringify(was.pickRows) || JSON.stringify(t.areas) !== JSON.stringify(was.areas)) bad('an item it had was changed');
    // Chosen otherwise, and "Don't add it here" for any vendor.
    const p = await openSetup(src, world());
    p.set('data-sufrom', 'rpnew', 'none');
    p.set('data-map', 'rpnew|zed farms', '__leave__');
    await p.press('id', 'su-next');
    if (!/no vendor left for it here: Zest/.test(looks(p)) || p.T.S.setupPlan[0].out.ops.some(x => /Zed/.test(JSON.stringify(x)))) bad('"Don\'t add it here" still adds the vendor', looks(p));
  },
  async save(src, bad) {
    const ready = async (sb, opts) => { const o = await openSetup(src, sb, opts); o.set('data-sufrom', 'rpnew', 'rpr'); await o.press('id', 'su-next'); o.set('id', 'su-seen', true); return o; };
    let sb = world(), o = await ready(sb);
    o.click('id', 'su-save'); o.click('id', 'su-save');
    await o.idle();
    if (o.sent.length !== 1) bad('a double press sent ' + o.sent.length + ' saves');
    if (JSON.stringify(o.sent[0].p_library) !== '{"concept":"roll-play","side":"BOH","version":3}') bad('the library it was made from isn\'t sent', JSON.stringify(o.sent[0].p_library));
    if (!/Saved at 1 store/.test(o.text('su-status')) || o.tiles() !== '') bad('after the save', o.text('su-status') + ' · ' + o.tiles());
    // Until HQ has read the stores again, the page says Saving and nothing moves.
    sb = world(); o = await ready(sb);
    let release; const locked = (id, when) => { o.T.renderAll(); if (!/ Saving… /.test(o.text('su-bar')) || !o.find('id', id).disabled) bad('Back or Check works ' + when, o.text('su-bar')); };
    o.hold = new Promise(r => { release = r; });
    o.click('id', 'su-save');
    if (!o.find('id', 'su-back').disabled) bad('Back isn\'t locked at the press');
    locked('su-back', 'while the save is out');
    await o.idle();
    o.set('data-sufrom', 'rpnew', 'none');
    locked('su-next', 'while HQ reads the stores again');
    release(); await o.idle();
    if (!/Saved at 1 store/.test(o.text('su-status')) || o.T.S.setupSaving) bad('after the read', o.text('su-status'));
    // Someone saves the library meanwhile.
    sb = world(); o = await ready(sb);
    const lib = sb.hqState().libraries.get('roll-play|BOH');
    Object.assign(lib, { version: 4, items: lib.items.slice(0, 2), updatedBy: 'HQ · Dan' });
    await o.press('id', 'su-save');
    if (sb.stores.get('rpnew').tables.items.length) bad('an older library was set up');
    if (!/library changed since HQ loaded it \(version 4 now, saved by HQ · Dan\)\. Nothing was saved anywhere/.test(o.text('su-status'))) bad('what a moved library says', o.text('su-status'));
    if (o.T.S.setupPlan[0].out.result.itemsAdded.length !== 2 || !/Adds 2 vendors, 2 items/.test(o.text('su-preview'))) bad('the plan isn\'t worked out again', o.text('su-preview'));
    await o.press('id', 'su-save');
    if (sb.stores.get('rpnew').tables.items.length !== 2) bad('the new plan can\'t be saved');
    // The new store changed meanwhile: CONFLICT, then the tick is asked again.
    sb = world(); o = await ready(sb);
    sb.stores.get('rpnew').tables.vendors.push({ name: 'Sysco', mults: day(5), cutoff: null });
    await o.press('id', 'su-save');
    if (!/^Something changed since HQ loaded it/.test(o.text('su-status')) || !o.find('id', 'su-save').disabled) bad('after a CONFLICT the save doesn\'t ask for the look again', o.text('su-status'));
    // No answer, and HQ can't be read: the old plan can't go again.
    sb = world(); o = await ready(sb);
    o.lose = true;
    await o.press('id', 'su-save');
    if (!/may have saved/.test(o.text('su-status'))) bad('a lost answer', o.text('su-status'));
    o.down = false;
    if (o.find('id', 'su-back').disabled) bad('Back stays locked after a lost answer');
    if (o.find('id', 'su-seen')) o.set('id', 'su-seen', true);
    if (o.find('id', 'su-save')) await o.press('id', 'su-save');
    if (o.sent.length !== 1) bad('a plan from before a lost answer was sent again');
    // A database before v45: no list of deleted items, and no library sent.
    sb = world(); o = await ready(sb, { v44: true });
    await o.press('id', 'su-save');
    if (!o.sent.length || 'p_library' in o.sent[0] || sb.stores.get('rpnew').tables.items.length !== 8) bad('on a database without v45 the setup doesn\'t work', o.text('su-status'));
  },
  async bar(src, bad) {
    const o = await open(src, world());
    const tick = i => o.set('data-libtick', i, true);
    const keys = o.sb.hqState().libraries.get('roll-play|BOH').items.map(it => it.id);
    tick(keys[0]); tick(keys[1]);
    const h = o.html('lib-bulk'), t = o.text('lib-bulk');
    if (!/Set up stores from these 2 items/.test(t) || !/Remove 2 from the library/.test(t)) bad('the bar\'s words', t);
    if (!(h.indexOf('id="lib-send-ticked"') < h.indexOf('2 items ticked') && h.indexOf('2 items ticked') < h.indexOf('id="lib-rm-ticked"')) || !/^[^]*?<\/div><\/div><\/div><button type="button" class="btn danger-line" $/.test(h.split('id="lib-rm-ticked"')[0])) bad('the two buttons are side by side');
    if (!/class="btn danger-line" id="lib-rm-ticked"/.test(h)) bad('Remove doesn\'t look like a danger');
    await o.press('id', 'lib-send-ticked');
    if (o.text('su-h') !== 'Set up stores from these 2 items of the Roll Play BOH library' || !/› Set up stores$/.test(o.text('su-crumb'))) bad('the page\'s words', o.text('su-h') + ' · ' + o.text('su-crumb'));
    if (o.tiles() !== 'rpnew+' || o.T.S.setupPlan[0].error === undefined) bad('ticked items open the same setup', o.tiles());
  },
  async older(src, bad) {
    const sb = world(), rpr = sb.stores.get('rpr'), L = sb.hqState().libraries.get('roll-play|BOH').items;
    // Renamed in the library: Mint, Lime (twice) and Yuzu, which Rosslyn deleted under its old name.
    Object.assign(L[2], { name: 'Mint leaves', was: ['Mint'], backups: ['B&T'] });
    Object.assign(L[0], { name: 'Limes 200 ct', was: ['Key lime', 'Lime'] });
    Object.assign(L[4], { name: 'Yuzu fresh', was: ['Yuzu'] });
    const o = await openSetup(src, sb);
    // Fairfax copies the place Rosslyn keeps Mint in, under the new name.
    o.set('data-sufrom', 'rpnew', 'rpr'); o.set('data-sucopy', 'rpnew|pars', true);
    await o.press('id', 'su-next');
    const copied = o.T.S.setupPlan[0].out.result.copied;
    if (copied.placed !== 4 || copied.unplaced.indexOf('Mint leaves') >= 0) bad('a new store loses the place and par of an item with an older name', JSON.stringify(copied));
    await o.press('id', 'su-back'); await o.press('data-tile', 'rpnew');
    o.set('id', 'su-have', true); await o.press('data-tile', 'rpr'); await o.press('id', 'su-next');
    const T = o.text('su-preview');
    if (!/Here under an older name: Lime \(now Limes 200 ct\), Mint \(now Mint leaves\)\./.test(T)) bad('not said', T);
    if (/new items:[^.]*(Mint|Lime|Yuzu)/.test(T) || !/Items it has that gain a vendor: Mint \(B&T\)\./.test(T)) bad('added again, or it gains no vendor', T);
    if (!/Left out now: Yuzu fresh\./.test(T)) bad('deleted under its older name, and back', T);
    o.set('id', 'su-seen', true); await o.press('id', 'su-save');
    const names = rpr.tables.items.map(i => i.name).join(), mint = rpr.tables.items.find(i => i.name === 'Mint');
    if (names !== 'Lime,Salt,Mint,Rice,Dough,Zest' || !mint || mint.eligible.join() !== 'Sysco,B&T' || mint.par !== 6) bad('the store after it', names + JSON.stringify(mint));
    o.T.S.view = 'libraries'; o.T.renderAll();
    if (!/Rosslyn BOH/.test(o.text('lib-panel')) || /Not at Rosslyn BOH/.test(o.text('lib-panel'))) bad('the library says it isn\'t there', o.text('lib-panel'));
  },
  async asleep(src, bad) {
    const sb = world(), rpr = sb.stores.get('rpr'), CE = loadCE(F.source(null, CEF)), off = CE.call(rpr.tables, 'commitSetItemsActive', [['ITEM-0001', 'ITEM-0004'], false]);
    sb.handle('mog_editor_apply', { p_token: editor(sb, 'rpr'), p_label: off.label, p_by: 'KM', p_ops: off.ops });
    rpr.tables.items[1].primaryVendor = 'Sysco'; rpr.tables.items[1].eligible = ['Sysco', 'B&T'];
    const lib = sb.hqState().libraries.get('roll-play|BOH').items;
    for (let n = 1; n <= 15; n++) lib.push({ name: 'Extra ' + n, pack: '', vendor: 'Sysco', backups: [], notes: '' });
    const o = await openSetup(src, sb), before = clone(rpr.tables.items);
    await o.press('data-tile', 'rpnew'); o.set('id', 'su-have', true); await o.press('data-tile', 'rpr'); await o.press('id', 'su-next');
    let T = o.text('su-preview');
    if (!/Make these 2 items active again\. Inactive at this store: Lime, Rice\./.test(T) || o.find('data-suwake', 'rpr').checked || /Skipped/.test(T)) bad('inactive items: by name, with a tick that is off', T);
    if (!/Different here, left as they are: 2 Salt : main vendor Sysco here, B&T in the library Rice : pack 25 LB here, 50 LB in the library/.test(T)) bad('what differs', T);
    if (!/<details class="more"><summary>Show all 17<\/summary>/.test(o.html('su-preview'))) bad('a long list doesn\'t fold', T);
    if (!/Items only a store has aren't touched\. HQ remembers which vendor is which at each store \(Vendor names\)\./.test(T)) bad('what is left alone, and what is remembered', T);
    if (o.T.S.setupPlan[0].out.ops.some(x => x.t === 'items' && x.before)) bad('not ticked, and an item of the store changes');
    o.set('data-suwake', 'rpr', true);
    if (!o.find('data-suwake', 'rpr').checked || !/Make these 2 items active again/.test(o.text('su-preview'))) bad('the tick doesn\'t hold');
    o.set('id', 'su-seen', true); await o.press('id', 'su-save');
    const now = rpr.tables.items, same = (a, b) => JSON.stringify(Object.assign({}, a, { active: 0 })) === JSON.stringify(Object.assign({}, b, { active: 0 }));
    if (!now.slice(0, 4).every((x, i) => x.active && same(x, before[i]))) bad('more than active changed, or they aren\'t active', JSON.stringify(now.slice(0, 4)));
    const said = sb.handle('mog_hq_data', { p_token: o.T.S.token }).data.recent[0].label;
    if (!/made 2 items active again \(Lime, Rice\)/.test(said)) bad('the store\'s change log doesn\'t name them', said);
  },
  async twins(src, bad) {
    const sb = withLto(world()), t = sb.stores.get('rpr').tables, L = sb.hqState().libraries.get('roll-play|BOH').items, mint = t.items.find(i => i.name === 'Mint');
    Object.assign(L[2], { name: 'Mint leaves', was: ['Mint'] });
    t.items.push(Object.assign(clone(mint), { id: 'ITEM-0009', name: 'Mint leaves', active: false, seq: 9, pack: 'OLD' }));
    // An LTO that ended, and its item is in the library too.
    t.items.find(i => i.name === 'Pho broth').active = false; sb.hqState().ltos.get('lto_test0001chefspho').status = 'ended';
    L.push({ name: 'Pho broth', pack: 'QT', vendor: 'Sysco', backups: [], notes: '' });
    const o = await openSetup(src, sb);
    await o.press('data-tile', 'rpnew'); o.set('id', 'su-have', true); await o.press('data-tile', 'rpr'); await o.press('id', 'su-next');
    const T = o.text('su-preview');
    if (!/Here under an older name: Mint \(now Mint leaves\)\./.test(T) || /pack OLD here/.test(T)) bad('the inactive one is taken for the item', T);
    if (!/Make this 1 item active again\. Inactive at this store: Pho broth \(came with an LTO\)\./.test(T)) bad('an LTO\'s item isn\'t named as one', T);
    o.set('data-suwake', 'rpr', true);
    if (!/Pho broth \(came with an LTO\)/.test(o.text('su-preview'))) bad('ticked, and it isn\'t named as one any more', o.text('su-preview'));
    o.set('id', 'su-seen', true); await o.press('id', 'su-save');
    const now = sb.stores.get('rpr').tables.items;
    if (now.filter(i => i.active && /mint/i.test(i.name)).map(i => i.name).join() !== 'Mint') bad('the same product active twice', JSON.stringify(now.map(i => [i.name, i.active])));
    if (!now.find(i => i.name === 'Pho broth').active) bad('the tick makes nothing active');
    o.T.S.view = 'ltos'; o.T.renderAll(); await o.press('data-lto-filter', 'finished'); await o.press('data-lto-sel', 'lto_test0001chefspho');
    if (!/Active again Made active again since the end: at the store, or by a setup in HQ\./.test(o.text('lt-detail'))) bad('the LTO page says the store undid the end', o.text('lt-detail'));
  },
  async rollback(src, bad) {
    const sb = withLto(world()), o = await open(src, sb), has = () => sb.stores.get('rpr').tables.items.some(i => i.name === 'Pho broth');
    o.T.S.view = 'ltos'; o.T.renderAll();
    await o.press('data-lto-sel', 'lto_test0001chefspho');
    let h = o.html('lt-detail');
    const end = h.indexOf('data-lto-act="end"'), zone = h.indexOf('class="danger-zone"'), back = h.indexOf('data-lto-act="rollback"');
    if (end < 0 || zone < end || back < zone || h.slice(end, zone).indexOf('</div>') < 0) bad('Roll back isn\'t in its own area, after the rest');
    await o.press('data-lto-act', 'end');
    if (/data-lto-typed/.test(o.html('lt-detail'))) bad('End this LTO asks for the name too');
    await o.press('data-lto-act', 'rollback');
    h = o.html('lt-detail');
    if (!/Type <b>Chef’s Fall Pho<\/b> to confirm/.test(h) || !o.find('data-lto-go').disabled) bad('Roll back works before the name is typed');
    const type = v => { const t = o.find('data-lto-typed'); t.value = v; o.on.input({ target: t }); return o.asked; };
    if (!type('Chef').disabled) bad('half the name is enough');
    const go = o.find('data-lto-go'); go.disabled = false;   // a button pressed past its own state
    await o.on.click({ target: go }); await o.idle();
    if (o.sent.length || !has()) bad('it rolled back without the name');
    if (type(' chef\'s  fall pho ').disabled) bad('the name in other capitals, or with a straight apostrophe, isn\'t taken');
    await o.on.click({ target: o.asked }); await o.idle();
    if (o.sent.length !== 1 || o.sent[0].p_lto.action !== 'rollback' || has()) bad('with the name typed it doesn\'t roll back', JSON.stringify(o.sent[0]));
    if (sb.handle('mog_hq_data', { p_token: o.T.S.token }).data.stores.find(s => s.slug === 'rpr').dropped.map(x => x.name).join() !== 'Yuzu') bad('what HQ rolled back counts as deleted by the store');
  },
  // New LTO, Add a vendor and Send to more stores share the vendor rows.
  async shared(src, bad) {
    const o = await openSetup(src, world());
    o.set('data-sufrom', 'rpnew', 'rpr'); o.set('data-map', 'rpnew|sysco', '__leave__');
    const st = o.T.storeBy('rpnew'), items = clone(LIB), rows = o.T.vendorRowsHtml(items, [st]);
    if (/__leave__|data-suday/.test(rows)) bad('a setup\'s choices show in New LTO');
    if (!/data-newday="sysco"/.test(rows) || !/Same days as Fairfax FOH/.test(rows)) bad('New LTO lost its delivery days');
    const p = o.T.rolloutPlan(items, 'x', [st, o.T.storeBy('rprfo')], '');
    if (p.some(x => x.error) || p[0].out.result.itemsAdded.length !== 8 || p[0].out.result.copied) bad('New LTO\'s plan isn\'t what it was', JSON.stringify(p.map(x => x.error)));
  }
};

const CONTROLS = [
  { name: 'filled stores ticked by themselves', on: 'offered', find: "!!S.pick.setup[s.slug] : name === 'fresh'; }", replace: "!!S.pick.setup[s.slug] : true; }" },
  { name: 'a hidden store stays in the save', on: 'offered', find: "      S.pick.setup = pick;\n", replace: "      Object.assign(pick, Object.assign(S.pick.setup, pick)); su.group = Object.assign({}, was, su.group);\n" },
  { name: 'the plan takes the other side', on: 'offered', find: "if (su && libKey(st.concept, st.side) !== su.key)", replace: "if (false)" },
  { name: 'a model preselected', on: 'copy', find: "return modelsFor(st).find(o => o.slug === su.from[st.slug]);", replace: "return modelsFor(st).find(o => o.slug === su.from[st.slug]) || modelsFor(st)[0];" },
  { name: 'pars ticked by themselves', on: 'copy', find: "days: true, pars: false }", replace: "days: true, pars: true }" },
  { name: 'days not copied', on: 'copy', find: "(from && copyOf(su, st).days && daysAt(from, v, sure))", replace: "null" },
  { name: 'days with no day unnamed', on: 'copy', find: "if (dayless.length)", replace: "if (false)" },
  { name: 'the save without the look', on: 'copy', find: "(!su.looks || su.seen === su.sig)", replace: "true" },
  { name: 'a par across another pack', on: 'pars', file: CEF, find: "if (!m || low(m.pack) !== low(it.pack))", replace: "if (!m)" },
  { name: 'a day from a guess', on: 'guess', find: "return at(true) || {", replace: "return at(false) || {" },
  { name: 'a par by a guess', on: 'guess', file: CEF, find: "all.find(x => sure && ", replace: "all.find(x => " },
  { name: 'the usual multipliers over those set by hand', on: 'guess', find: "mults: d.mults || usual", replace: "mults: usual" },
  { name: 'the cutoff not copied', on: 'guess', find: "cutoff: d.cutoff || ''", replace: "cutoff: ''" },
  { name: 'a day changed by hand drops the cutoff', on: 'guess', find: "return { days: set, cutoff: got.cutoff, cutAt: got.cutAt };", replace: "return { days: set };" },
  { name: 'the copied cutoffs unsaid', on: 'guess', find: "if (cut.length) says", replace: "if (false) says" },
  { name: 'a cutoff on days set here unsaid', on: 'guess', find: "if (cutHand.length) looks", replace: "if (false) looks" },
  { name: 'or called copied along with the days', on: 'guess', find: "k.days.filter(x => x.cutoff && x.from)", replace: "k.days.filter(x => x.cutoff)" },
  { name: 'a cutoff with no day left', on: 'guess', find: "(set.some(Boolean) && at(true)) || {}", replace: "at(true) || {}" },
  { name: 'a guessed vendor unnamed', on: 'guess', find: "if (c.how === 'close') guess", replace: "if (false) guess" },
  { name: 'the next vendor unnamed', on: 'guess', find: "if (k.next.length)", replace: "if (false)" },
  { name: 'items without a par unnamed', on: 'pars', find: "copied.pars && copied.noPar.length", replace: "false" },
  { name: 'Back while the save is out', on: 'save', find: "(saving ? ' disabled' : '') + '>Back", replace: "'>Back" },
  { name: 'Check while HQ reads again', on: 'save', find: "!stale && !saving, 'su-status'", replace: "!stale, 'su-status'" },
  { name: 'places in the library\'s order', on: 'copy', file: CEF, find: "for (const r of model.pickRows || []) {", replace: "for (const r of (model.pickRows || []).slice().reverse()) {" },
  { name: '"Nothing" not taken as an answer', on: 'nothing', find: "su.from[st.slug] === 'none') return null", replace: "false) return null" },
  { name: 'deleted items come back', on: 'look', find: "const gone = new Set((st.dropped || [])", replace: "const gone = new Set(([])" },
  { name: 'a store its own vendor', on: 'look', find: "if (su && isItself(st, hqName))", replace: "if (false)" },
  { name: 'the tick over another plan', on: 'look', find: "su.seen === su.sig ? ' checked'", replace: "su.seen ? ' checked'" },
  { name: 'a left-out vendor added anyway', on: 'look', find: "          if (c.value === LEAVE) continue;\n", replace: "" },
  { name: 'the library not sent', on: 'save', find: "if (library && S.data.stores.some(s => s.dropped))", replace: "if (false)" },
  { name: 'the library sent to an older database', on: 'save', find: "if (library && S.data.stores.some(s => s.dropped))", replace: "if (library)" },
  { name: 'the old plan sent again', on: 'save', find: "const ok = !stale && ", replace: "const ok = " },
  { name: 'Remove beside the setup', on: 'bar', find: "id=\"lib-untick\">Clear</button></div>", replace: "id=\"lib-untick\">Clear</button> <button type=\"button\" class=\"btn\" id=\"lib-rm-ticked\">x</button></div>" },
  { name: 'Roll back beside End this LTO', on: 'rollback', file: LTF, find: "data-lto-act=\"end\">End this LTO</button></div>'", replace: "data-lto-act=\"end\">End this LTO</button><button type=\"button\" class=\"btn\" data-lto-act=\"rollback\">Roll back</button></div>'" },
  { name: 'Roll back with half the name', on: 'rollback', file: LTF, find: "return !!same(rec.name) && same(L.typed) === same(rec.name);", replace: "return !!same(rec.name) && same(rec.name).indexOf(same(L.typed)) === 0;" },
  { name: 'only the button asks for the name', on: 'rollback', file: LTF, find: "      if (L.confirm === 'rollback' && !typedOk(rec)) return;\n", replace: "" },
  { name: 'an older name is another item', on: 'older', file: CEF, find: "[name.toLowerCase()].concat(was)", replace: "[name.toLowerCase()]" },
  { name: 'an inactive one under the new name first', on: 'twins', file: CEF, find: "here.find(it => it.active === true) || here[0]", replace: "here[0]" },
  { name: 'the page takes the inactive one', on: 'twins', find: "return all.find(x => x.active === true) || all[0] || null;", replace: "return all[0] || null;" },
  { name: 'an LTO\'s item made active unnamed', on: 'twins', find: "' (came with an LTO)' : ''", replace: "'' : ''" },
  { name: 'the LTO page blames the store', on: 'twins', file: LTF, find: "Made active again since the end: at the store, or by a setup in HQ.", replace: "The store undid the end in its own Changes." },
  { name: 'an older name\'s place isn\'t copied', on: 'older', file: CEF, find: "same.length ? same : named(older.get(low(it.name)) || [])", replace: "same" },
  { name: 'an older name isn\'t said', on: 'older', find: "if (r.older.length)", replace: "if (false)" },
  { name: 'deleted under an older name comes back', on: 'older', find: "[it.name].concat(it.was || []).some(n => gone.has(lc(n)))", replace: "gone.has(lc(it.name))" },
  { name: 'the library looks for the new name only', on: 'older', find: "[it.name].concat((it.was || []).slice().reverse())", replace: "[it.name]" },
  { name: 'made active without the tick', on: 'asleep', find: "wake: !!su && !!su.wake[st.slug]", replace: "wake: !!su" },
  { name: 'made active and not in the log', on: 'asleep', file: CEF, find: "if (result.awake.length) parts", replace: "if (false) parts" },
  { name: 'what differs isn\'t said', on: 'asleep', find: "if (have && su) differ", replace: "if (false) differ" },
  { name: 'long lists don\'t fold', on: 'asleep', find: "const LONG = 12;", replace: "const LONG = 1200;" },
  { name: 'New LTO gets the setup\'s choice', on: 'shared', find: "(su ? '<option value=\"' + LEAVE", replace: "(true ? '<option value=\"' + LEAVE" }
];

async function run(src, scenarios, only) {
  const out = [];
  for (const [name, f] of Object.entries(scenarios)) {
    if (only && only !== name) continue;
    try { await f(src, (what, detail) => out.push(name + ': ' + what + (detail ? ' :: ' + String(detail).slice(0, 700) : ''))); }
    catch (e) { out.push(name + ': threw ' + e.stack.split('\n').slice(0, 3).join(' ')); }
  }
  return out;
}

async function gate(gateName, scenarios, controls, passed) {
  const src = {};
  // LF, as CI's Linux runner has them.
  for (const f of [PAGE, CEF, LTF, VNF]) src[f] = F.source(null, f).replace(/\r\n/g, '\n');
  const wrong = await run(src, scenarios);
  if (wrong.length) { wrong.forEach(w => console.log('FAIL  ' + w)); console.log(gateName + ': FAILED'); process.exit(1); }
  console.log('PASS  ' + passed);
  let missed = 0;
  for (const c of controls) {
    const f = c.file || PAGE, hit = await run(Object.assign({}, src, { [f]: F.plant(src[f], c.find, c.replace) }), scenarios, c.on);
    if (!hit.length) { missed++; console.log('MISSED  ' + c.name); }
  }
  if (missed) { console.log(gateName + ': FAILED'); process.exit(1); }
  console.log('PASS  all ' + controls.length + ' planted defects caught');
  console.log(gateName + ': ALL PASS');
}
if (require.main === module) gate('hq_setup', SCENARIOS, CONTROLS, 'which stores are offered; what a new store copies, with one Undo; names that are only close; what needs a look; items under an older name, inactive or different; the save; the bar; New LTO as before');
module.exports = { world, withLto, signIn, open, gate, clone };
