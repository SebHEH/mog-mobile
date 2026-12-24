'use strict';
// GATE: HQ's LTOs page (HQ audit 2026-12-24, P1 18; schema v47).
//
// The whole HQ page, as in tests/hq_setup.test.js, against
// tests/fake_supabase.js. What each action does to an LTO's items is
// tests/lto.test.js's; this one presses what a person presses:
//   - list:     the search (an LTO's name, an item's), Archive and Bring back;
//   - edit:     nothing saved before the step that says what changes per store;
//     then one save: name, pack, notes, vendors, a new item, one taken out;
//     par, area and place as they were; each store's own Undo;
//   - own:      what a store changed itself stays, and the step says so; a
//     vendor a store hasn't got; one whose name is only close; a renamed item;
//   - unsaved:  one question on every way out, and Save shows the step first;
//   - two:      someone else saved, or ended it, or an answer is lost: what was
//     typed stays, nothing goes twice, nothing older goes over something newer;
//   - more:     the side it went to; the other side and the test stores behind
//     their buttons, nothing ticked by itself; no archived store;
//   - standard: per library, by name, what is added and what is there already;
//   - v46:      a database without schema v47: neither Edit nor Archive.
//
// Run from the repo root:   node tests/hq_ltos.test.js
const { world, signIn, open, gate, clone } = require('./hq_setup.test.js');

const LTF = 'template/hq/ltos.js', CEF = 'template/editor/catalogEdit.js';
const ID = 'lto_test0001chefspho', NAME = 'Chef’s Fall Pho';
const ITEMS = [{ name: 'Pho broth', pack: 'QT', vendor: 'Sysco', backups: ['B&T'], notes: 'Hot' }, { name: 'Thai basil', pack: 'EA', vendor: 'Sysco', backups: [], notes: '' }];
const lto = sb => sb.hqState().ltos.get(ID);
const at = (sb, slug, name) => sb.stores.get(slug).tables.items.find(i => i.name === name);
const editor = (sb, slug) => sb.handle('mog_editor_login', { p_slug: slug, p_pin: '4321' }).data.token;

// The LTO sent through the page to Rosslyn BOH and FOH; at BOH both items are set up.
async function sent(src) {
  const sb = world(), t = sb.stores.get('rprfo').tables;
  t.areas.push({ name: 'Bar', ord: 10 });
  const o = await open(src, sb), S = o.T.S;
  S.concept.rollout = 'roll-play'; S.pick.rollout = { rpr: true, rprfo: true }; S.rows = clone(ITEMS); S.ltoId = ID;
  o.window.document.getElementById('ro-label').value = NAME;
  S.map = { 'rprfo|b&t': '__new__' };
  await o.press('data-nav', 'rollout');
  // B&T isn't at Rosslyn FOH: the send adds it. Taken off again below, so the store hasn't got it.
  await o.press('id', 'ro-save');
  if (!lto(sb) || S.view !== 'ltos') throw new Error('not sent: ' + JSON.stringify(o.sent).slice(0, 300) + o.text('ro-status'));
  for (const [n, par] of [['Pho broth', 4], ['Thai basil', 2]]) {
    const it = at(sb, 'rpr', n); it.par = par;
    sb.stores.get('rpr').tables.pickRows.push({ vendor: 'Sysco', id: it.id, area: 'Walk-in', shelfOrder: 90 + par, seq: 90 + par });
  }
  sb.stores.get('rpr').tables.pickRows.push({ vendor: 'B&T', id: at(sb, 'rpr', 'Pho broth').id, area: 'Walk-in', shelfOrder: 90, seq: 99 });
  o.sent.length = 0;
  await o.T.load();
  return { sb, o };
}
async function editing(src) { const x = await sent(src); await x.o.press('data-lto-edit'); return x; }
const box = (o, i, k, v) => { const t = o.html('lt-detail').match(new RegExp('<input data-erow="' + i + '" data-k="' + k + '"[^>]*>'))[0]; o.on.input({ target: { id: '', value: v, hasAttribute: a => t.indexOf(' ' + a) >= 0, getAttribute: a => (a === 'data-erow' ? String(i) : a === 'data-k' ? k : null) } }); };
const main = (o, i, v) => o.set('data-emain', String(i), v);
const next = o => o.press('id', 'lt-enext');
const detail = o => o.text('lt-detail');
const save = async (sb, change) => {   // someone else's edit, from another computer
  const l = lto(sb), items = clone(l.items);
  const name = change(items) || l.name;
  const r = sb.handle('mog_hq_apply', { p_token: signIn(sb), p_changes: [], p_links: [], p_libraries: [], p_lto: { action: 'edit', id: ID, version: l.version, name, items, stores: [] } });
  if (!r.ok) throw new Error('someone else: ' + JSON.stringify(r));
};
const end = sb => {
  const r = sb.handle('mog_hq_apply', { p_token: signIn(sb), p_changes: [], p_links: [], p_libraries: [], p_lto: { action: 'end', id: ID, version: lto(sb).version } });
  if (!r.ok) throw new Error('end: ' + JSON.stringify(r));
};

const sorted = l => JSON.stringify(l.map(x => JSON.stringify(x)).sort());
const diff = (a, b) => Object.keys(a).filter(k => sorted(a[k]) !== sorted(b[k])).map(k => ' ' + k + ': ' + JSON.stringify(a[k].filter(x => !b[k].some(y => JSON.stringify(y) === JSON.stringify(x)))) + ' became ' + JSON.stringify(b[k].filter(x => !a[k].some(y => JSON.stringify(y) === JSON.stringify(x))))).join();

const SCENARIOS = {
  async list(src, bad) {
    const { sb, o } = await sent(src), H = sb.hqState();
    H.ltos.set('lto_two00000', Object.assign(clone(lto(sb)), { id: 'lto_two00000', name: 'Summer rolls', status: 'ended', statusAt: '2026-12-01T12:00:00Z', statusBy: 'HQ · Ana', items: [{ name: 'Rice paper', pack: '', vendor: 'Sysco', backups: [], notes: '' }] }));
    await o.T.load();
    if (o.find('data-lto-put')) bad('Archive on a running LTO');
    if (o.find('data-lto-archived')) bad('"Show archived" with none');
    await o.press('data-lto-filter', 'all');
    o.type('id', 'lt-q', 'basil');
    if (!/Fall Pho/.test(o.text('lt-list')) || /Summer/.test(o.text('lt-list')) || !/All · 1/.test(o.text('lt-filters'))) bad('the search by an item', o.text('lt-list'));
    o.type('id', 'lt-q', 'SUMMER');
    if (/Fall Pho/.test(o.text('lt-list')) || !/Summer rolls/.test(o.text('lt-list')) || !/^Summer rolls/.test(detail(o))) bad('the search by a name, and what is open follows', detail(o).slice(0, 80));
    o.type('id', 'lt-q', 'nothing');
    if (!/No LTO or item matches/.test(o.text('lt-list'))) bad('nothing found', o.text('lt-list'));
    o.type('id', 'lt-q', '');
    await o.press('data-lto-sel', 'lto_two00000'); await o.press('data-lto-put', 'archive');
    const l = H.ltos.get('lto_two00000');
    if (!l.archivedAt || o.sent.length !== 1 || o.sent[0].p_changes.length || o.sent[0].p_lto.version !== 1) bad('Archive: one save, nothing at a store', JSON.stringify(o.sent));
    if (/Summer/.test(o.text('lt-list')) || !/Show archived \(1\)/.test(o.text('lt-archived')) || !/Archived\./.test(o.text('lt-status'))) bad('out of the list, behind its button', o.text('lt-status'));
    await o.press('data-lto-archived'); await o.press('data-lto-sel', 'lto_two00000');
    if (!/Archived .* by Ana/.test(detail(o))) bad('who archived it', detail(o));
    await o.press('data-lto-put', 'unarchive');
    if (H.ltos.get('lto_two00000').archivedAt || o.find('data-lto-archived') || !/Summer/.test(o.text('lt-list'))) bad('Bring back', o.text('lt-list'));
  },

  async edit(src, bad) {
    const { sb, o } = await editing(src), before = clone(sb.stores.get('rpr').tables), row = clone(before.pickRows);
    if (o.find('data-lto-act', 'end') || !o.find('id', 'lt-enext').disabled || !/Nothing is changed yet\./.test(detail(o))) bad('the form alone, with nothing to save yet', detail(o));
    box(o, 1, 'name', 'PHO BROTH');
    if (o.text('lt-ewhy') !== '"PHO BROTH" is listed twice.' || !o.find('id', 'lt-enext').disabled) bad('a name twice', o.text('lt-ewhy'));
    box(o, 1, 'name', 'Thai basil'); box(o, 0, 'name', 'Pho stock'); box(o, 0, 'pack', 'GAL'); box(o, 0, 'notes', 'Keep hot');
    o.type('id', 'lt-ename', 'Winter Pho');
    await main(o, 0, 'B&T');
    await o.press('data-edrop', '1');
    await o.press('data-lto-eadd'); box(o, 1, 'name', 'Star anise'); await main(o, 1, 'Sysco');
    await next(o);
    const h = detail(o);
    if (o.sent.length) bad('saved before the step');
    if (!/The LTO is called Winter Pho/.test(h)) bad('its name', h);
    if (!/Rosslyn BOH Pho broth is called "Pho stock"; pack "QT" becomes "GAL"; note "Hot" becomes "Keep hot"; main vendor Sysco becomes B&T; no longer from Sysco Thai basil becomes inactive: off the count list, par kept, storage area gone Star anise is added, with no par and no storage area/.test(h)) bad('what changes at a store', h);
    if (!/Rosslyn FOH /.test(h) || !/Save it, at 2 stores/.test(h)) bad('every store it is at', h);
    await o.press('id', 'lt-eback');
    if (!/Item name/.test(detail(o)) || !/value="Pho stock"/.test(o.html('lt-detail'))) bad('Back keeps what is typed');
    await next(o); await o.press('id', 'lt-esave');
    const p = o.sent[0], l = lto(sb), it = at(sb, 'rpr', 'Pho stock');
    if (o.sent.length !== 1 || p.p_changes.length !== 2 || p.p_lto.action !== 'edit' || p.p_lto.version !== 1) bad('one save', JSON.stringify(p).slice(0, 300));
    if (l.name !== 'Winter Pho' || l.version !== 2 || l.items.map(x => x.name).join() !== 'Pho stock,Star anise' || (l.items[0].was || []).join() !== 'Pho broth' || !/HQ · Ana/.test(l.editedBy)) bad('the LTO', JSON.stringify(l));
    if (!it || it.pack !== 'GAL' || it.notes !== 'Keep hot' || it.primaryVendor !== 'B&T' || it.eligible.join() !== 'B&T' || it.par !== 4 || it.lto !== ID) bad('the item at the store', JSON.stringify(it));
    if (JSON.stringify(sb.stores.get('rpr').tables.pickRows.filter(r => r.id === it.id)) !== JSON.stringify(row.filter(r => r.id === it.id && r.vendor === 'B&T'))) bad('its place on the list', JSON.stringify(sb.stores.get('rpr').tables.pickRows.filter(r => r.id === it.id)));
    if (at(sb, 'rpr', 'Thai basil').active || at(sb, 'rpr', 'Thai basil').par !== 2 || at(sb, 'rpr', 'Star anise').par !== null || at(sb, 'rpr', 'Star anise').lto !== ID) bad('one taken out, one new', '');
    if (at(sb, 'rprfo', 'Star anise').primaryVendor !== 'Sysco Foods') bad('a store\'s own name for the vendor', JSON.stringify(at(sb, 'rprfo', 'Star anise')));
    if (!/Edited .* by Ana/.test(detail(o)) || !/^Winter Pho/.test(detail(o)) || o.T.S.busy) bad('the LTO stays open', detail(o).slice(0, 200));
    const s = sb.stores.get('rpr'), log = s.changeLog[s.changeLog.length - 1];
    if (!/^HQ edited LTO "Winter Pho": Pho broth is called/.test(log.label)) bad('the store\'s Changes', log.label);
    const un = sb.handle('mog_editor_undo', { p_token: editor(sb, 'rpr'), p_change_id: log.id, p_by: 'GM' });
    if (!un.ok || diff(before, s.tables)) bad('the store\'s Undo', JSON.stringify(un).slice(0, 100) + diff(before, s.tables));
    // Undone there, then edited again: found by its older name, and only what is as sent moves.
    await o.T.load(); await o.press('data-lto-edit'); box(o, 0, 'name', 'Pho base'); await next(o);
    if (!/Rosslyn BOH Pho broth is called "Pho base"/.test(detail(o))) bad('a store that undid the first edit', detail(o));
    await o.press('id', 'lt-esave');
    if (!at(sb, 'rpr', 'Pho base') || !at(sb, 'rprfo', 'Pho base') || at(sb, 'rpr', 'Pho base').pack !== 'QT') bad('found by its older name', '');
  },

  // Back in what was taken out: its own item there, active again with its par.
  async again(src, bad) {
    const { sb, o } = await editing(src);
    await o.press('data-edrop', '1'); await next(o); await o.press('id', 'lt-esave');
    if (at(sb, 'rpr', 'Thai basil').active) bad('taken out');
    await o.press('data-lto-edit'); await o.press('data-lto-eadd'); box(o, 1, 'name', 'thai Basil'); box(o, 1, 'pack', 'BUNCH'); await main(o, 1, 'Sysco'); await next(o);
    if (!/Thai basil is active again, with its par, 2, and no storage area/.test(detail(o)) || !/Stays as the store has it: Thai basil keeps the store's own pack, "EA"/.test(detail(o))) bad('said', detail(o));
    await o.press('id', 'lt-esave');
    if (!at(sb, 'rpr', 'Thai basil').active || at(sb, 'rpr', 'Thai basil').par !== 2 || sb.stores.get('rpr').tables.items.filter(i => /basil/i.test(i.name)).length !== 1) bad('one item, its par kept', '');
    if (at(sb, 'rpr', 'Thai basil').pack !== 'EA' || sb.stores.get('rpr').tables.pickRows.some(r => r.id === at(sb, 'rpr', 'Thai basil').id && r.area)) bad('its own pack, and no area: as the step said', JSON.stringify(at(sb, 'rpr', 'Thai basil')));
    // Taken off the form and typed again: the same item.
    await o.press('data-lto-edit'); await o.press('data-edrop', '1'); await o.press('data-lto-eadd'); box(o, 1, 'name', 'Thai basil'); box(o, 1, 'pack', 'BAG'); await main(o, 1, 'Sysco'); await next(o);
    if (/inactive/.test(detail(o)) || !/typed again|keeps the store's own pack, "EA"/i.test(detail(o))) bad('typed again', detail(o));
  },

  async own(src, bad) {
    const { sb, o } = await sent(src), r = sb.stores.get('rpr').tables, f = sb.stores.get('rprfo').tables;
    r.vendors.push({ name: 'Local Farm', mults: [0, 0, 0, 0, 0, 0, 0], cutoff: null });
    Object.assign(at(sb, 'rpr', 'Pho broth'), { pack: '2 QT', primaryVendor: 'Local Farm', eligible: ['Local Farm', 'Sysco', 'B&T'] });   // the store's own pack and main vendor
    at(sb, 'rpr', 'Thai basil').name = 'Basil, Thai';
    for (const i of f.items) { i.eligible = ['Sysco Foods']; }
    f.vendors = f.vendors.filter(v => v.name === 'Sysco Foods').concat({ name: 'Blue Ribbon Meat Co', mults: [0, 0, 0, 0, 0, 0, 0], cutoff: null });
    f.pickRows = f.pickRows.filter(x => x.vendor === 'Sysco Foods');
    sb.hqState().links = sb.hqState().links.filter(l => l.vendor !== 'B&T' || l.slug !== 'rprfo');
    sb.hqState().libraries.get('roll-play|BOH').items.push({ name: 'Ribs', pack: '', vendor: 'Blue Ribbon Meat', backups: [], notes: '' });
    await o.T.load(); await o.press('data-lto-edit');
    box(o, 0, 'pack', 'GAL'); box(o, 0, 'notes', 'Cold'); await main(o, 0, 'B&T'); box(o, 1, 'pack', 'BAG'); await main(o, 1, 'Blue Ribbon Meat');
    const was = clone(r.items);
    await next(o);
    const h = detail(o);
    if (!/Rosslyn BOH Pho broth note "Hot" becomes "Cold"/.test(h) || !/Stays as the store has it: Pho broth keeps the store's own pack, "2 QT"/.test(h)) bad('the store\'s own pack stays, and it says so', h);
    if (!/Basil, Thai pack "EA" becomes "BAG"/.test(h) || !/Rosslyn BOH has no Blue Ribbon Meat: add it on the Vendors page first/.test(h)) bad('an item the store renamed; a vendor it hasn\'t got', h);
    if (!/“Basil, Thai” is taken for Thai basil there: it's the only item of this LTO left over, so check it\./.test(h)) bad('a guess, without a word', h);
    if (!/a later edit here won't move it: only the store's Manage will/.test(h)) bad('what a missing vendor means later', h);
    if (!/Rosslyn FOH has no B&T: add it on the Vendors page first/.test(h) || !/“Blue Ribbon Meat Co” is taken for Blue Ribbon Meat there: only the name is close, so check it/.test(h)) bad('a vendor another store hasn\'t got; a close name', h);
    await o.press('id', 'lt-esave');
    const it = at(sb, 'rpr', 'Pho broth'), basil = at(sb, 'rpr', 'Basil, Thai');
    if (it.pack !== '2 QT' || it.primaryVendor !== 'Local Farm' || it.notes !== 'Cold' || basil.pack !== 'BAG' || basil.primaryVendor !== 'Sysco') bad('only what is as sent moves', JSON.stringify([it, basil]));
    if (at(sb, 'rprfo', 'Pho broth').primaryVendor !== 'Sysco Foods' || at(sb, 'rprfo', 'Thai basil').primaryVendor !== 'Blue Ribbon Meat Co' || f.vendors.length !== 2) bad('no vendor is added by an edit', JSON.stringify(f.vendors));
    const others = x => JSON.stringify(x.filter(i => !i.lto));
    if (others(r.items) !== others(was)) bad('an item without the LTO\'s id is touched');
    // The store's own item with the LTO's name: not the LTO's.
    delete at(sb, 'rpr', 'Pho broth').lto;
    await o.T.load(); await o.press('data-lto-edit'); await o.press('data-edrop', '0'); await next(o);
    if (!/Pho broth: the store's own item, not the LTO's, so it stays as it is/.test(detail(o))) bad('an item that lost its link', detail(o));
    await o.press('id', 'lt-esave');
    if (!at(sb, 'rpr', 'Pho broth').active) bad('the store\'s own item went inactive');
  },

  // What an edit took out still carries the LTO's id at the stores.
  async gone(src, bad) {
    const { sb, o } = await editing(src);
    await o.press('data-edrop', '1'); await next(o); await o.press('id', 'lt-esave');
    if ((lto(sb).takenOut || []).join() !== 'Thai basil') bad('what was taken out isn\'t kept', JSON.stringify(lto(sb)));
    const basil = at(sb, 'rpr', 'Thai basil'); basil.active = true;   // the store wants it
    at(sb, 'rprfo', 'Pho broth').name = 'Broth';
    await o.T.load(); await o.press('data-lto-act', 'end');
    if (!/they stay: Thai basil at Rosslyn BOH\./.test(detail(o)) || !/isn't in the list above: Broth at Rosslyn FOH\./.test(detail(o))) bad('End: what stays, and what goes under another name', detail(o));
    await o.press('data-lto-act', 'rollback');
    if (!/Deleted too, with their pars, .*: Thai basil at Rosslyn BOH; Broth and Thai basil at Rosslyn FOH\./.test(detail(o)) && !/Deleted too, with their pars, .*: Thai basil at Rosslyn BOH; Thai basil and Broth at Rosslyn FOH\./.test(detail(o))) bad('Roll back: what is deleted that the list doesn\'t name', detail(o));
    await o.press('data-lto-act', 'standard');
    if (!/The same goes for Thai basil at Rosslyn BOH/.test(detail(o))) bad('Make it standard', detail(o));
    // Pho broth is gone at Rosslyn BOH: what is left over there is no Pho broth.
    const t = sb.stores.get('rpr').tables, broth = at(sb, 'rpr', 'Pho broth'), own = clone(t.items), rows = clone(t.pickRows);
    t.items = t.items.filter(i => i !== broth); t.pickRows = t.pickRows.filter(r => r.id !== broth.id);
    await o.T.load(); await o.press('data-lto-edit'); await main(o, 0, 'B&T'); await next(o);
    if (/“Thai basil” is taken for/.test(detail(o))) bad('an item taken out is taken for another one', detail(o));
    await o.press('id', 'lt-esave');
    if (at(sb, 'rpr', 'Thai basil').primaryVendor !== 'Sysco') bad('another item\'s vendor at the store', JSON.stringify(at(sb, 'rpr', 'Thai basil')));
    t.items = own; t.pickRows = rows;
    await o.T.load(); await o.press('data-lto-act', 'end'); await o.press('data-lto-go');
    if (lto(sb).status !== 'ended' || !at(sb, 'rpr', 'Thai basil').active || at(sb, 'rpr', 'Pho broth').active) bad('ended: the store\'s own choice stays', o.text('lt-status'));
  },

  // One item gets the name another one had.
  async names(src, bad) {
    const { sb, o } = await editing(src), id = n => at(sb, 'rpr', n).id, broth = id('Pho broth'), basil = id('Thai basil');
    const named = i => sb.stores.get('rpr').tables.items.find(x => x.id === i);
    box(o, 0, 'name', 'Thai basil'); box(o, 1, 'name', 'Lime leaf'); await next(o);
    if (/keeps its name/.test(detail(o))) bad('a name that comes free in the same save', detail(o));
    await o.press('id', 'lt-esave');
    if (named(broth).name !== 'Thai basil' || named(basil).name !== 'Lime leaf') bad('A takes B\'s name, B another', named(broth).name + '/' + named(basil).name);
    await o.press('data-lto-edit'); box(o, 1, 'pack', 'LEAF'); await next(o); await o.press('id', 'lt-esave');
    if (named(basil).pack !== 'LEAF' || named(broth).pack !== 'QT') bad('the next edit goes to the item that had the name before', named(basil).pack + '/' + named(broth).pack);
    // A store that gets it now, with a Thai basil of its own.
    const n = sb.stores.get('rpnew').tables; n.vendors.push({ name: 'Sysco', mults: [0, 0, 0, 0, 0, 0, 0], cutoff: null });
    n.items.push(Object.assign(clone(named(broth)), { id: 'ITEM-0077', name: 'Thai basil', lto: undefined, eligible: ['Sysco'], primaryVendor: 'Sysco' }));
    await o.T.load(); await o.press('data-lto-act', 'more'); await o.press('data-lto-more', 'rpnew'); await o.press('data-lto-go');
    if (!at(sb, 'rpnew', 'Lime leaf') || sb.stores.get('rpnew').tables.items.length !== 2) bad('sent to a store that has the old name for the other item', JSON.stringify(sb.stores.get('rpnew').tables.items.map(x => x.name)));
    // Two that change names with each other.
    await o.press('data-lto-edit'); box(o, 0, 'name', 'Lime leaf'); box(o, 1, 'name', 'Thai basil'); await next(o); await o.press('id', 'lt-esave');
    if (named(broth).name !== 'Lime leaf' || named(basil).name !== 'Thai basil' || named(basil).pack !== 'LEAF') bad('a swap', named(broth).name + '/' + named(basil).name + '/' + named(basil).pack);
  },

  async unsaved(src, bad) {
    const { sb, o } = await editing(src);
    sb.hqState().ltos.set('lto_two00000', Object.assign(clone(lto(sb)), { id: 'lto_two00000', name: 'Other' }));
    await o.T.load();
    await o.press('data-nav', 'stores');
    if (o.dialog() || o.T.S.view !== 'stores') bad('asked with nothing typed', o.dialog());
    await o.press('data-nav', 'ltos'); await o.press('data-lto-sel', ID); await o.press('data-lto-edit'); box(o, 0, 'pack', 'GAL');
    for (const [k, v] of [['data-nav', 'libraries'], ['data-lto-sel', 'lto_two00000'], ['id', 'signout']]) {
      if (v === 'signout') { o.window.document.getElementById(v).onclick(); await o.idle(); } else await o.press(k, v);
      if (!/What you changed in “Chef’s Fall Pho” isn't saved/.test(o.dialog())) bad('no question on ' + (k === 'id' ? v : k), o.dialog());
      await o.press('data-ask', 'keep');
      o.T.renderAll();
      if (!/value="GAL"/.test(o.html('lt-detail'))) bad('Keep editing after ' + k, detail(o));
    }
    await o.set('data-lto-concept', undefined, 'teasnyou');
    if (!o.dialog()) bad('no question on another concept'); else await o.press('data-ask', 'keep');
    o.type('id', 'lt-q', 'zzz'); await o.press('data-lto-filter', 'finished');
    if (!/value="GAL"/.test(o.html('lt-detail'))) bad('the search and the filters keep it open');
    await o.press('data-nav', 'libraries'); await o.press('data-ask', 'save');
    if (o.sent.length || !/What changes/.test(detail(o)) || !/Not saved yet: this is what changes/.test(o.text('lt-status'))) bad('Save shows the step first', o.text('lt-status'));
    await o.press('data-nav', 'libraries'); await o.press('data-ask', 'save');
    if (o.sent.length !== 1 || lto(sb).items[0].pack !== 'GAL' || o.T.S.view !== 'libraries') bad('then Save saves, and goes on', o.T.S.view);
    await o.press('data-nav', 'ltos'); o.type('id', 'lt-q', ''); await o.press('data-lto-filter', 'running'); await o.press('data-lto-sel', ID); await o.press('data-lto-edit'); box(o, 0, 'pack', 'X'); await o.press('data-nav', 'libraries'); await o.press('data-ask', 'discard'); await o.press('data-nav', 'ltos');
    if (/data-erow/.test(o.html('lt-detail')) || o.sent.length !== 1) bad('Discard');
  },

  async two(src, bad) {
    let { sb, o } = await editing(src);
    box(o, 0, 'pack', 'GAL'); await o.press('data-lto-eadd'); box(o, 2, 'name', 'Anise'); await main(o, 2, 'Sysco'); await next(o);
    await save(sb, items => { items[0].notes = 'Theirs'; items[1].name = 'Basil'; items[1].was = ['Thai basil']; items.push({ name: 'Lime leaf', pack: '', vendor: 'Sysco', backups: [], notes: '' }); return 'Their name'; });
    await o.press('id', 'lt-esave');
    if (lto(sb).version !== 2 || !/Nothing was saved anywhere/.test(o.text('lt-status'))) bad('an older LTO over a newer one', o.text('lt-status'));
    let h = o.html('lt-detail');
    if (!/saved meanwhile, by Ana\. What you typed is still here, over what it is now/.test(detail(o)) || !/value="GAL"/.test(h) || !/value="Theirs"/.test(h) || !/value="Basil"/.test(h) || !/value="Lime leaf"/.test(h) || !/value="Anise"/.test(h) || !/value="Their name"/.test(h)) bad('what was typed, over what is there now', detail(o));
    await next(o); await o.press('id', 'lt-esave');
    if (lto(sb).name !== 'Their name' || lto(sb).items.map(i => i.name + '/' + i.pack + '/' + i.notes).join() !== 'Pho broth/GAL/Theirs,Basil/EA/,Anise//,Lime leaf//') bad('both changes', JSON.stringify(lto(sb).items));

    // They renamed the item I changed, and gave its old name to a new one.
    ({ sb, o } = await editing(src));
    box(o, 1, 'pack', 'MINE'); await next(o);
    await save(sb, items => { items[1].name = 'Basil'; items[1].was = ['Thai basil']; items.push({ name: 'Thai basil', pack: 'NEW', vendor: 'Sysco', backups: [], notes: '' }); });
    await o.press('id', 'lt-esave'); await next(o); await o.press('id', 'lt-esave');
    if (lto(sb).items.map(i => i.name + '/' + i.pack).join() !== 'Pho broth/QT,Basil/MINE,Thai basil/NEW') bad('mine went to the item with the old name', JSON.stringify(lto(sb).items));

    // An answer that is lost, the save taken: not offered again.
    ({ sb, o } = await editing(src));
    box(o, 0, 'name', 'Pho stock'); await o.press('data-lto-eadd'); box(o, 2, 'name', 'Anise'); await main(o, 2, 'Sysco'); await next(o);
    o.lose = true; await o.press('id', 'lt-esave');
    if (!/It may have saved/.test(o.text('lt-status')) || (o.find('id', 'lt-esave') && !o.find('id', 'lt-esave').disabled)) bad('sent again before HQ read it', o.text('lt-status'));
    if (!/reload the page first/.test(detail(o))) bad('no word on why it can\'t be saved', detail(o).slice(-200));
    o.down = false; await o.T.load();
    if (o.find('data-erow') || o.sent.length !== 1 || lto(sb).items.length !== 3) bad('saved already: nothing left to save', detail(o));
    // Lost before the server had it: typed is still there.
    await o.press('data-lto-edit'); box(o, 0, 'pack', 'GAL'); await next(o); o.down = true; await o.press('id', 'lt-esave'); o.down = false; await o.T.load();
    if (o.find('id', 'lt-eback')) await o.press('id', 'lt-eback');
    if (!/value="GAL"/.test(o.html('lt-detail'))) bad('lost on the way there', detail(o));

    // Someone ended it: said, with what was typed.
    end(sb); await o.T.load();
    if (o.find('data-erow') || !/was ended by Ana meanwhile, so your edit wasn't saved\. It had: Chef’s Fall Pho; Pho stock, GAL, Sysco, Hot\./.test(detail(o))) bad('ended meanwhile', detail(o));

    // One they took out: what I changed in it stays as a new one, the rest goes.
    ({ sb, o } = await editing(src));
    box(o, 1, 'pack', 'BUNCH'); await save(sb, items => { items.splice(1, 1); }); await o.T.load();
    if (!/value="BUNCH"/.test(o.html('lt-detail'))) bad('taken out there, changed here', detail(o));
    ({ sb, o } = await editing(src));
    box(o, 0, 'pack', 'GAL'); await save(sb, items => { items.splice(1, 1); }); await o.T.load();
    if (/Thai basil/.test(o.html('lt-detail'))) bad('taken out there comes back', detail(o));
  },

  async out(src, bad) {
    const { o } = await editing(src);
    box(o, 0, 'pack', 'GAL'); await next(o);
    o.click('id', 'lt-esave'); o.click('id', 'lt-esave');
    if (!o.window.document.getElementById('lt-cols').inert) bad('it can be typed over while the save is out');
    await o.press('data-nav', 'libraries');
    if (o.sent.length !== 1 || o.T.S.view !== 'libraries' || o.dialog()) bad('leaving while the save is out goes on once it was taken', o.sent.length + o.T.S.view + o.dialog());
  },

  async more(src, bad) {
    const { sb, o } = await sent(src);
    lto(sb); sb.hqState().ltoStores.splice(sb.hqState().ltoStores.findIndex(x => x.slug === 'rprfo'), 1);
    sb.provision('rpold'); Object.assign(sb.stores.get('rpold'), clone(Object.assign({}, sb.stores.get('rpnew'), { sessions: undefined, counts: undefined })), { sessions: new Map(), counts: new Map(), archivedAt: '2026-12-20T12:00:00Z', archivedBy: 'Ana' });
    sb.stores.get('rpold').profile.location = 'Roll Play Old BOH';
    await o.T.load(); await o.press('data-lto-act', 'more');
    const tiles = () => Array.from(o.html('lt-detail').matchAll(/data-lto-more="(\w+)" aria-pressed="(\w+)"/g)).map(m => m[1] + (m[2] === 'true' ? '+' : '')).join(' ');
    if (tiles() !== 'rpnew' || !/Show the FOH stores too \(2\) Show test stores \(1\)/.test(detail(o))) bad('its own side first, nothing ticked', tiles() + ' ' + detail(o));
    await o.press('data-lto-list', 'otherSide');
    if (tiles() !== 'rpnew rpnewf rprfo' || o.find('data-lto-list', 'otherSide')) bad('the other side behind its button', tiles());
    await o.press('data-lto-list', 'tests');
    if (tiles() !== 'rpnew rpnewf rprfo rptest') bad('the test stores behind theirs', tiles());
    await o.press('data-lto-more', 'rpnewf'); await o.press('data-lto-go');
    if (!sb.hqState().ltoStores.some(x => x.ltoId === ID && x.slug === 'rpnewf')) bad('sent', o.text('lt-status'));
    // An archived store is in no count, and its row says so.
    sb.hqState().ltoStores.push({ ltoId: ID, slug: 'rpold', sentAt: '2026-12-19T12:00:00Z', sentBy: 'HQ · Ana', changeId: null, vendorsAdded: [], backupsAdded: [] });
    await o.T.load();
    if (!/1 of 2 stores set up/.test(o.text('lt-list')) || !/Old BOH Archived On the Stores page/.test(detail(o))) bad('an archived store it is at', o.text('lt-list') + ' ' + detail(o));
    await o.press('data-nav', 'rollout');
    if (/Old BOH/.test(o.text('ro-stores')) || !/of 5 picked/.test(o.text('ro-stores'))) bad('an archived store in New LTO', o.text('ro-stores'));
  },

  async standard(src, bad) {
    const { sb, o } = await sent(src), H = sb.hqState();
    H.libraries.get('roll-play|BOH').items.push({ name: 'Pho broth', pack: 'GAL', vendor: 'B&T', backups: [], notes: 'Ours' });
    await o.T.load(); await o.press('data-lto-act', 'standard');
    const h = detail(o);
    if (!/Added to the Roll Play BOH library: Thai basil\. With the pack, vendors and notes of this LTO\./.test(h) || !/In the Roll Play BOH library already: Pho broth\. The library keeps its own pack, vendors and notes for it; nothing from the LTO is copied\./.test(h)
        || !/Added to the Roll Play FOH library: Pho broth, Thai basil\./.test(h)) bad('per library, by name', h);
    if (o.sent.length) bad('saved before it was read');
    await o.press('data-lto-go');
    const boh = H.libraries.get('roll-play|BOH').items;
    if (boh.filter(i => i.name === 'Pho broth').map(i => i.pack + i.vendor + i.notes).join() !== 'GALB&TOurs' || !boh.some(i => i.name === 'Thai basil') || H.libraries.get('roll-play|FOH').items.length !== 2 || lto(sb).status !== 'standard') bad('what it said is what happens', JSON.stringify(boh.slice(-2)));
  },

  async v46(src, bad) {
    const { sb } = await sent(src), o = await open(src, sb, { v46: true });
    await o.press('data-nav', 'ltos');
    if (o.find('data-lto-edit') || !o.find('data-lto-act', 'end')) bad('Edit offered on a database that can\'t take it');
    end(sb); await o.T.load(); await o.press('data-lto-filter', 'all');
    if (o.find('data-lto-put') || !/Ended/.test(detail(o))) bad('Archive offered on a database that can\'t take it');
  }
};

const L = (name, on, find, replace) => ({ name, on, file: LTF, find, replace });
const C = (name, on, find, replace) => ({ name, on, file: CEF, find, replace });
const CONTROLS = [
  L('the search leaves the items out', 'list', "[l.name].concat(itemNames(l))", "[l.name]"),
  L('an archived LTO stays in the list', 'list', "(L.archived || !l.archivedAt) && hit(l)", "hit(l)"),
  L('Archive on a running one', 'list', "(canChange() ? '<button type=\"button\" class=\"btn\" data-lto-edit>Edit</button>' : '') +", "'<button type=\"button\" class=\"btn\" data-lto-edit data-lto-put>Edit</button>' +"),
  L('a name twice is taken', 'edit', "try { items = CE.cleanLibrary(rows.map(r => Object.assign({}, r, { was: null }))); }", "try { items = rows.map(r => ({ name: tidy(r.name), pack: tidy(r.pack), notes: tidy(r.notes), vendor: r.vendor, backups: r.backups })); }"),
  L('older names are forgotten', 'edit', "return { of, item: was.length ? Object.assign(it, { was }) : it };", "return { of, item: it };"),
  L('the vendor by HQ\'s name', 'own', "vendors[lc(v)] = hq.vendorAt(st, v);", "vendors[lc(v)] = v;"),
  L('typed again is another item', 'again', "rows[i].of || free.find(x => lc(x.name) === lc(it.name)) || null", "rows[i].of || null"),
  C('what was taken out stays inactive', 'again', "if (!it || w.items.indexOf(it) < 0) continue;", "continue;"),
  C('a pack that isn\'t used, without a word', 'again', "if (own.length) out.kept.push(", "if (false) out.kept.push("),
  C('a guess isn\'t told', 'own', "if (did.length && e === guess) out.guessed.push", "if (false) out.guessed.push"),
  L('a guess isn\'t said', 'own', "r.guessed.map(g =>", "[].map(g =>"),
  L('what an edit took out is forgotten', 'gone', "name: tidy(e.name), items, takenOut,", "name: tidy(e.name), items,"),
  C('End takes what the store made active again', 'gone', "active.filter(it => !out.has(s_(it.name).toLowerCase()))", "active"),
  C('what was taken out is taken for another item', 'gone', "x.active === true && !taken.has(low(x.name))", "x.active === true"),
  L('End doesn\'t say what stays', 'gone', "if (left) lines.push(", "if (false) lines.push("),
  L('a name that isn\'t in the list isn\'t said', 'gone', "const unlisted = (rec, plan) => ", "const unlisted = (rec, plan) => '' && "),
  C('a name in use stops the rename, though it comes free', 'names', "x !== it && after(x) === after(it)", "x !== it && low(x.name) === after(it)"),
  C('sent on, an older name takes another item', 'names', ".filter(v => !current.has(v)).reverse()", ".reverse()"),
  L('theirs is found by its name alone', 'two', "trail(it).every((n, i) => trail(x)[i] === n)", "false"),
  L('no word on why it can\'t be saved', 'two', "(stale ? hq.STALE : '')", "''"),
  C('the store\'s own pack is written over', 'own', "if (s_(it[k]) !== s_(was[k])) {", "if (false) {"),
  C('the store\'s own main vendor is written over', 'own', "if (low(it.primaryVendor) !== low(here(was.vendor))) kept.push", "if (false) kept.push"),
  C('an item the store renamed is lost', 'own', "if (guess) at.set(guess, rest[0]);", ""),
  C('the store\'s own item is the LTO\'s', 'own', "if (p.action === 'edit') return hqLtoEdit(w, p, mine);", "if (p.action === 'edit') return hqLtoEdit(w, p, w.items);"),
  C('the old main vendor stays a backup', 'edit', "if (all(now).indexOf(low(was.vendor)) < 0) drop.push(old);", ""),
  L('a missing vendor isn\'t said', 'own', "(r.missing.length ? ", "(false ? "),
  L('a close name isn\'t said', 'own', "&& !hq.vendorAt(p.st, v, true)", "&& false"),
  L('what stays isn\'t said', 'own', "(r.kept.length ? ", "(false ? "),
  L('what is typed is lost', 'unsaved', "if (!e || !differs(e)) return null;", "return null;"),
  L('Save without the step', 'unsaved', "        if (e.check) return saveEdit();\n", "        e.check = true; L.plan = editPlan(byId(e.base.id), e, editedItems(e)); return saveEdit();\n"),
  L('another concept doesn\'t ask', 'unsaved', "Promise.resolve(hq.letGo()).then", "Promise.resolve(true).then"),
  L('the filters close it', 'unsaved', "if (!L.edit && !shown.some", "if (!shown.some"),
  { name: 'another LTO doesn\'t ask', on: 'unsaved', find: "'data-vnsel', 'data-lto-sel']", replace: "'data-vnsel']" },
  L('an older edit under the newer version', 'two', "version: e.base.version", "version: 2"),
  L('their changes are lost', 'two', "if (tidy(r[f]) === tidy(was[f])) r[f] = tidy(x[f]);", ""),
  L('their new item is lost', 'two', ".concat(rec.items.filter(x => !used.has(x)).map(rowOf))", ""),
  L('my new item twice after a lost answer', 'two', "rec.items.find(y => !used.has(y) && lc(y.name) === lc(tidy(r.name)))", "null"),
  L('the same save again, unread', 'two', "if (hq.S.data === had) L.stale = had;", ""),
  L('ended meanwhile, without a word', 'two', "if (differs(e)) L.note =", "if (false) L.note ="),
  L('what they took out comes back', 'two', "return was && asText(r) === asText(was) ? null :", "return false ? null :"),
  { name: 'typed over a save that\'s out', on: 'out', find: "saveHeld(['lt-concept', 'lt-cols'], plan", replace: "saveHeld([], plan" },
  L('every store at once', 'more', "(L.otherSide && m.other.length ? tiles(m.other) : '')", "tiles(m.other)"),
  L('the test stores among them', 'more', "same: real.filter(st => sides", "same: can.filter(st => sides"),
  { name: 'an archived store can be picked', on: 'more', find: "S.data.stores = S.data.stores.filter(s => !s.archivedAt);", replace: "" },
  L('an archived store counts', 'more', ".filter(r => r.tag !== 'Archived')", ""),
  L('what is in the library already isn\'t said', 'standard', "if (x.r.kept.length) lines.push", "if (false) lines.push"),
  L('offered on an older database', 'v46', "hq.S.data.schema >= 47", "true")
];

if (require.main === module) gate('hq_ltos', SCENARIOS, CONTROLS, 'the search, Archive and Bring back; an edit, what a store keeps, its Undo; what isn\'t saved; two people and lost answers; Send to more stores; Make it standard; an older database');
