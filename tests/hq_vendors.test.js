'use strict';
// GATE: HQ's Vendors page, and what HQ does when a store renames a vendor (HQ
// audit 2026-12-24, P1 6 and 7; schema v47).
//
// The whole HQ page, as in tests/hq_setup.test.js, against
// tests/fake_supabase.js: the scenarios press what a person presses and read
// what the page shows, sends and what the libraries, the LTO, the stores and
// the remembered names then hold:
//   - list:    a concept's names with their items per side, LTOs and stores;
//     the stores' own names apart; the search; test stores left out;
//   - panel:   its items per library, its LTOs, what each store calls it, and
//     "Use that name in the library too", which only opens Rename;
//   - rename:  a name in the list is refused; the step names what changes; a
//     store is renamed only with its tick, in its own Changes, with its Undo;
//   - merge, remove: no item with a vendor twice; refused while it's a main one;
//   - unsaved: one question on every way out, and Save shows the step first;
//   - two:     someone else saved, or an answer is lost: what was typed stays,
//     nothing is sent twice, nothing older is saved over something newer;
//   - store:   a store's own rename (Manage) is remembered, and dropped again;
//   - theirs:  someone else took the name away: never "saved already", and a
//     store that was ticked and isn't renamed is named;
//   - nav:     Libraries still opens an item after a visit here;
//   - v46:     a database without schema v47: the list, and no way to change it.
//
// Run from the repo root:   node tests/hq_vendors.test.js
const { world, withLto, signIn, open, gate, clone } = require('./hq_setup.test.js');

const VNF = 'template/hq/vendors.js';
const LTO = 'lto_test0001chefspho';
const libOf = (sb, side) => sb.hqState().libraries.get('roll-play|' + (side || 'BOH'));
// "Lime=Sysco/B&T" per item that has the vendor.
const held = (items, v) => items.filter(i => [i.vendor].concat(i.backups).indexOf(v) >= 0).map(i => i.name + '=' + i.vendor + (i.backups.length ? '/' + i.backups.join('/') : '')).join(' ');
const links = sb => sb.hqLinks().map(l => l.slug + ':' + l.hqName + '>' + l.vendor).sort().join(' ');
const vendorsAt = (sb, slug) => sb.stores.get(slug).tables.vendors.map(v => v.name).join();
const editor = (sb, slug) => sb.handle('mog_editor_login', { p_slug: slug, p_pin: '4321' }).data.token;
const manageRename = (sb, slug, from, to) => {
  const r = sb.handle('mog_editor_apply', { p_token: editor(sb, slug), p_label: 'Renamed vendor "' + from + '" to "' + to + '"', p_by: 'GM', p_ops: [{ rename: 'vendors', from, to }] });
  if (!r.ok) throw new Error('manageRename: ' + JSON.stringify(r));
  return r.data.changeId;
};
// Someone else saves the BOH library from another computer.
function other(sb, change) {
  const token = signIn(sb), l = libOf(sb), items = clone(l.items);
  const r = sb.handle('mog_hq_apply', { p_token: token, p_changes: [], p_links: [], p_libraries: [{ concept: 'roll-play', side: 'BOH', version: l.version, label: 'Elsewhere', items: change(items) || items }] });
  if (!r.ok) throw new Error('other: ' + JSON.stringify(r));
}
// Both libraries, a running LTO with Sysco, and the Vendors page open.
function full() {
  const sb = withLto(world());
  sb.hqState().libraries.set('roll-play|FOH', { concept: 'roll-play', side: 'FOH', version: 1, updatedAt: new Date(sb.nowMs).toISOString(), updatedBy: 'HQ · Ana',
    items: [{ name: 'Cups', pack: 'CS', vendor: 'Sysco', backups: [], notes: '' }] });
  return sb;
}
async function page(src, sb, opts) { const o = await open(src, sb, opts); await o.press('data-nav', 'vendors'); return o; }
const title = o => ((o.html('vn-panel').match(/<h2>(.*?)<\/h2>/) || [])[1] || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'");
const panel = o => o.text('vn-panel');
const pick = (o, name) => o.press('data-vnsel', name.toLowerCase());
async function toStep(o, from, to) { await pick(o, from); await o.press('id', 'vn-rename'); o.type('id', 'vn-to', to); await o.press('id', 'vn-next'); }

const SCENARIOS = {
  async list(src, bad) {
    const sb = full();
    sb.stores.get('rpr').tables.vendors.push({ name: 'Corner shop', mults: [0, 0, 0, 0, 0, 0, 0], cutoff: null });
    sb.stores.get('rptest').tables.vendors.push({ name: 'Test only', mults: [0, 0, 0, 0, 0, 0, 0], cutoff: null });
    sb.hqState().links.push({ slug: 'rprfo', hqName: 'Remembered Co', vendor: 'Sysco Foods' });
    const o = await page(src, sb), L = o.text('vn-list');
    if (!/^B&T Main vendor of 1 item \(BOH\) · backup of 1 item \(BOH\) 1 of 4 stores/.test(L)) bad('a name\'s row: main vendor and backup of how many, at how many stores', L.slice(0, 120));
    if (!/Sysco Main vendor of 5 items \(BOH 4, FOH 1\) · backup of 1 item \(BOH\) · 1 running LTO 2 of 4 stores/.test(L)) bad('both sides and the LTO', L);
    if (!/Remembered Co On no item, only remembered 1 of 4 stores/.test(L)) bad('a name HQ only remembers', L);
    if (!/Only at stores · 1 .*Corner shop Rosslyn BOH/.test(L) || /Test only/.test(L)) bad('the stores\' own names, without the test store', L);
    if (!/Showing 5 of 5 vendor names/.test(L)) bad('the foot', L);
    o.type('id', 'vn-q', 'sys');
    if (!/Showing 1 of 5/.test(o.text('vn-list')) || /Corner/.test(o.text('vn-list'))) bad('the search', o.text('vn-list'));
    o.type('id', 'vn-q', 'corner');
    if (!/No vendor name matches.*Corner shop/.test(o.text('vn-list'))) bad('the search finds a store\'s own', o.text('vn-list'));
    await o.press('data-nav', 'vendor');
    if (o.T.S.view !== 'vendor' || !o.find('id', 'v-name')) bad('"Add a vendor" is a press away', o.T.S.view);
    // An ended LTO's vendor isn't one of HQ's any more.
    sb.hqState().ltos.get(LTO).items[0].vendor = 'Broth Co';
    await o.T.load(); await o.press('data-nav', 'vendors'); o.type('id', 'vn-q', '');
    if (!/Broth Co/.test(o.text('vn-list'))) bad('a name only an LTO has', o.text('vn-list'));
    sb.hqState().ltos.get(LTO).status = 'ended';
    await o.T.load();
    if (/Broth Co/.test(o.text('vn-list'))) bad('an ended LTO\'s name', o.text('vn-list'));
  },

  async panel(src, bad) {
    const sb = full();
    for (let i = 0; i < 20; i++) libOf(sb).items.push({ name: 'Extra ' + i, pack: '', vendor: 'Sysco', backups: [], notes: '' });
    const o = await page(src, sb);
    await pick(o, 'Sysco');
    const h = panel(o);
    if (title(o) !== 'Sysco' || !/Roll Play BOH library Main vendor of 24 items: Lime, Mint, Rice, Yuzu, .*Show all 24/.test(h) || !/Backup of 1 item: Dough\./.test(h) || !/Roll Play FOH library Main vendor of 1 item: Cups/.test(h)) bad('its items per library, folded when long', h);
    if (!/LTO “Chef’s Fall Pho” Main vendor of 1 item: Pho broth/.test(h)) bad('its LTOs', h);
    if (!/Fairfax BOH Not there/.test(h) || !/Fairfax FOH Calls it “Sysco Foods” Use that name in the library too/.test(h) || !/Rosslyn BOH Has it/.test(h) || !/Rosslyn FOH Not there/.test(h) || /TEST/.test(h)) bad('what each store calls it', h);
    await o.press('data-vnuse', 'Sysco Foods');
    if (o.find('id', 'vn-to').value !== 'Sysco Foods' || o.find('id', 'vn-next').disabled || o.sent.length) bad('"Use that name" opens Rename with it, and saves nothing', o.html('vn-panel'));
    await o.press('id', 'vn-next'); await o.press('id', 'vn-save');
    if (held(libOf(sb, 'FOH').items, 'Sysco Foods') !== 'Cups=Sysco Foods' || links(sb).indexOf('rpnewf') >= 0 || !/rpr:Sysco Foods>Sysco/.test(links(sb))) bad('saved: that store says what HQ says now', links(sb));
  },

  async rename(src, bad) {
    const sb = full(), o = await page(src, sb);
    await pick(o, 'Sysco'); await o.press('id', 'vn-rename');
    if (!o.find('id', 'vn-next').disabled) bad('Next works with no name');
    o.type('id', 'vn-to', ' b&t ');
    if (!o.find('id', 'vn-next').disabled || !/“B&T” is in the list already: merge them instead/.test(o.text('vn-why'))) bad('a name in the list', o.text('vn-why'));
    await o.press('id', 'vn-instead');
    if (!/Merge “Sysco”/.test(title(o)) || o.find('id', 'vn-next').disabled) bad('"merge them instead" opens the merge', title(o));
    await o.press('id', 'vn-cancel');
    sb.stores.get('rprfo').tables.vendors.push({ name: 'Sysco', mults: [0, 0, 0, 0, 0, 0, 0], cutoff: null }, { name: 'Sysco Inc', mults: [0, 0, 0, 0, 0, 0, 0], cutoff: null });
    await o.T.load();
    await toStep(o, 'Sysco', 'Sysco Inc');
    let h = panel(o);
    if (!/Rename “Sysco” to “Sysco Inc”/.test(h) || !/Roll Play BOH library : 5 items/.test(h) || !/Roll Play FOH library : 1 item/.test(h) || !/LTO “Chef’s Fall Pho” : 1 item/.test(h)) bad('the step names the libraries and the LTO', h);
    if (!/Rename it at Rosslyn BOH too Calls it “Sysco” now/.test(h) || !/Rename it at Fairfax FOH too Calls it “Sysco Foods” now/.test(h) || /Fairfax BOH/.test(h)) bad('a tick for each store that has it', h);
    if (/data-vntick="\w+" checked/.test(o.html('vn-panel'))) bad('a store is ticked by itself');
    if (!/Rosslyn FOH Has another vendor called “Sysco Inc”, so its “Sysco” keeps its name/.test(h) || o.find('data-vntick', 'rprfo')) bad('a store that has the new name for another vendor', h);
    if (o.sent.length) bad('saved before the step was seen');
    await o.set('data-vntick', 'rpr', true);
    if (!/Rename it, at 1 store too$/.test(panel(o))) bad('the button says so', panel(o).slice(-60));
    const before = clone(sb.stores.get('rpr').tables);
    await o.press('id', 'vn-save');
    if (o.sent.length !== 1 || o.sent[0].p_libraries.length !== 2 || o.sent[0].p_changes.length !== 1) bad('one save with everything', JSON.stringify(o.sent).slice(0, 300));
    if (held(libOf(sb).items, 'Sysco Inc') !== 'Lime=Sysco Inc/B&T Mint=Sysco Inc Rice=Sysco Inc Yuzu=Sysco Inc Dough=Transfer (Rosslyn)/Sysco Inc' || held(libOf(sb).items, 'Sysco')) bad('the library', held(libOf(sb).items, 'Sysco Inc'));
    if (sb.hqState().ltos.get(LTO).items[0].vendor !== 'Sysco Inc' || sb.hqState().ltos.get(LTO).status !== 'running') bad('the LTO', JSON.stringify(sb.hqState().ltos.get(LTO)));
    if (vendorsAt(sb, 'rpr') !== 'Sysco Inc,B&T' || vendorsAt(sb, 'rpnewf') !== 'Sysco Foods') bad('only the ticked store is renamed', vendorsAt(sb, 'rpr') + ' ' + vendorsAt(sb, 'rpnewf'));
    if (links(sb) !== 'rpnewf:Sysco Inc>Sysco Foods rprfo:Sysco Inc>Sysco rptest:Sysco Inc>Sysco') bad('what the others call it', links(sb));
    const s = sb.stores.get('rpr'), log = s.changeLog[s.changeLog.length - 1];
    if (log.label !== 'Renamed vendor "Sysco" to "Sysco Inc"' || JSON.stringify(log.ops) !== '[{"rename":"vendors","from":"Sysco","to":"Sysco Inc"}]' || !/^HQ · Ana/.test(log.by)) bad('the store\'s own entry, as Manage makes it', JSON.stringify(log));
    if (sb.hqState().libraryLog.slice(-1)[0].label !== 'Renamed vendor "Sysco" to "Sysco Inc" (6 items)') bad('History\'s label', sb.hqState().libraryLog.slice(-1)[0].label);
    if (title(o) !== 'Sysco Inc' || !/Saved at 1 store/.test(o.text('vn-status'))) bad('the vendor stays open under its new name', title(o) + ' ' + o.text('vn-status'));
    if (!/Changed in LTO “Chef’s Fall Pho” too\. HQ remembers what Fairfax FOH and Rosslyn FOH call it\.$/.test(o.text('vn-status'))) bad('what was saved leaves the LTO and the stores out', o.text('vn-status'));
    const un = sb.handle('mog_editor_undo', { p_token: editor(sb, 'rpr'), p_change_id: log.id, p_by: 'GM' });
    if (!un.ok || JSON.stringify(s.tables) !== JSON.stringify(before) || !/rpr:Sysco Inc>Sysco/.test(links(sb))) bad('the store\'s Undo: its name is back, and HQ knows it', links(sb));
    // Other capitals alone are a rename too.
    await o.T.load(); await toStep(o, 'Sysco Inc', 'SYSCO INC'); await o.press('id', 'vn-save');
    if (!held(libOf(sb).items, 'SYSCO INC') || title(o) !== 'SYSCO INC') bad('other capitals', title(o));
  },

  async draft(src, bad) {
    const sb = full(), o = await open(src, sb);
    o.T.S.rows = [{ name: 'New thing', pack: '', vendor: 'Sysco', backups: ['B&T'], notes: '' }];
    await o.press('data-nav', 'vendors'); await toStep(o, 'Sysco', 'Sysco Inc'); await o.press('id', 'vn-save');
    if (o.T.S.rows[0].vendor !== 'Sysco Inc' || o.T.S.rows[0].backups.join() !== 'B&T') bad('an LTO being written keeps the old name', JSON.stringify(o.T.S.rows));
    // What was picked by hand at a store, there and in a setup, goes along; at a ticked store the new name.
    const S = o.T.S, pick2 = { 'rpr|sysco inc': 'B&T', 'rpnewf|sysco inc': 'Sysco Foods', 'rpnewf|b&t': '__new__' };
    S.map = clone(pick2); S.newDays = { 'sysco inc': [1, 0, 0, 0, 0, 0, 0] }; S.daysFrom = { 'sysco inc': 'X' };
    S.su = Object.assign({}, S.su, { key: 'roll-play|FOH', map: clone(pick2), days: { 'rprfo|sysco inc': [0, 1, 0, 0, 0, 0, 0] } });
    await toStep(o, 'Sysco Inc', 'Sysco Two'); await o.set('data-vntick', 'rpnewf', true); await o.press('id', 'vn-save');
    const want = '{"rpnewf|b&t":"__new__","rpnewf|sysco two":"Sysco Two","rpr|sysco two":"B&T"}', got = m => JSON.stringify(Object.fromEntries(Object.entries(m).sort()));
    if (got(S.map) !== want || got(S.su.map) !== want || !S.su.days['rprfo|sysco two'] || !S.newDays['sysco two'] || S.daysFrom['sysco two'] !== 'X') bad('the choices made by hand are lost', got(S.map) + got(S.su.map) + JSON.stringify(S.su.days));
  },

  async merge(src, bad) {
    const sb = full(), o = await page(src, sb);
    sb.hqState().links.push({ slug: 'rpnewf', hqName: 'Zed Farms', vendor: 'Sysco Foods' });
    await o.T.load(); await pick(o, 'Sysco'); await o.press('id', 'vn-merge');
    if (/<option value="Sysco"/.test(o.html('vn-panel'))) bad('it can be merged into itself');
    await o.set('id', 'vn-into', 'B&T'); await o.press('id', 'vn-next');
    const h = panel(o);
    if (!/Merge “Sysco” into “B&T”/.test(h) || !/1 item had both: “B&T” is there once/.test(h) || !/The stores keep their own vendors/.test(h)) bad('the step', h);
    if (!/Rosslyn BOH : HQ uses its “B&T”. Its “Sysco” stays there, only at the store/.test(h) || !/Fairfax FOH : HQ remembers its “Sysco Foods” as “B&T”/.test(h) || o.find('data-vntick')) bad('what it means at each store', h);
    const at = vendorsAt(sb, 'rpr') + vendorsAt(sb, 'rpnewf');
    await o.press('id', 'vn-save');
    if (held(libOf(sb).items, 'B&T') !== 'Lime=B&T Salt=B&T Mint=B&T Rice=B&T Yuzu=B&T Dough=Transfer (Rosslyn)/B&T' || held(libOf(sb).items, 'Sysco')) bad('no item has it twice', held(libOf(sb).items, 'B&T'));
    if (sb.hqState().ltos.get(LTO).items[0].vendor !== 'B&T') bad('the LTO');
    if (links(sb) !== 'rpnewf:B&T>Sysco Foods rpnewf:Zed Farms>Sysco Foods') bad('remembered only where the store has no B&T', links(sb));
    if (vendorsAt(sb, 'rpr') + vendorsAt(sb, 'rpnewf') !== at || o.sent[0].p_changes.length) bad('a store changed');
    if (!/^Merged vendor "Sysco" into "B&T"/.test(sb.hqState().libraryLog.slice(-1)[0].label) || title(o) !== 'B&T') bad('History\'s label, and B&T is open', title(o));
  },

  async remove(src, bad) {
    const sb = full(), o = await page(src, sb);
    libOf(sb).items[1].backups = ['Old Co', 'Sysco']; sb.hqState().ltos.get(LTO).items[0].backups = ['Old Co'];
    sb.hqState().links.push({ slug: 'rprfo', hqName: 'Old Co', vendor: 'Sysco Foods' });
    await o.T.load();
    await pick(o, 'Sysco'); await o.press('id', 'vn-remove');
    if (!/can't be removed yet/.test(title(o)) || !/Roll Play BOH library Lime, Mint, Rice, Yuzu\./.test(panel(o)) || !/LTO “Chef’s Fall Pho” Pho broth/.test(panel(o)) || o.find('id', 'vn-save')) bad('refused while it is a main vendor, with the items by name', panel(o));
    await o.press('id', 'vn-cancel');
    await pick(o, 'Old Co'); await o.press('id', 'vn-remove');
    if (!/Roll Play BOH library : off the backups of Salt\./.test(panel(o)) || !/Nothing changes at a store: Rosslyn FOH keeps the vendor and its items/.test(panel(o))) bad('the step', panel(o));
    await o.press('id', 'vn-save');
    if (libOf(sb).items[1].backups.join() !== 'Sysco' || sb.hqState().ltos.get(LTO).items[0].backups.length || /Old Co/.test(links(sb)) || vendorsAt(sb, 'rprfo') !== 'Sysco Foods') bad('off the backups, forgotten, the store untouched', links(sb));
    if (/Old Co/.test(o.text('vn-list')) || !title(o)) bad('it is off the list, and another one is open', title(o));
  },

  async unsaved(src, bad) {
    const sb = full(), o = await page(src, sb), typedNow = () => (o.find('id', 'vn-to') || {}).value;
    await pick(o, 'Sysco'); await o.press('id', 'vn-rename');
    if (o.window.onbeforeunload({ preventDefault() {} }) === '') bad('asked with nothing typed');
    o.type('id', 'vn-to', 'Sysco Inc');
    if (o.window.onbeforeunload({ preventDefault() {} }) !== '') bad('the browser isn\'t asked to keep the page');
    for (const [name, leave] of [['another vendor', () => pick(o, 'B&T')], ['another page', () => o.press('data-nav', 'libraries')], ['Add a vendor', () => o.press('data-nav', 'vendor')],
      ['another concept', () => o.set('id', 'vn-concept', 'teasnyou')]]) {
      await leave(); await o.idle();
      if (!/The new name for “Sysco” isn't saved/.test(o.dialog())) bad(name + ': not asked', o.dialog());
      await o.press('data-ask', 'keep');
      if (typedNow() !== 'Sysco Inc' || o.T.S.view !== 'vendors') bad(name + ': Keep editing loses it', typedNow());
    }
    await pick(o, 'B&T'); await o.press('data-ask', 'save');
    if (o.sent.length || !/Rename “Sysco” to “Sysco Inc”/.test(title(o)) || !/Not saved yet: this is what changes/.test(o.text('vn-status'))) bad('Save shows what changes first, and stays', title(o) + ' ' + o.text('vn-status'));
    await pick(o, 'B&T'); await o.press('data-ask', 'save');
    if (o.sent.length !== 1 || title(o) !== 'B&T') bad('Save from the step saves, then goes on', title(o));
    await pick(o, 'B&T'); await o.press('id', 'vn-rename'); o.type('id', 'vn-to', 'X'); await o.press('data-nav', 'libraries'); await o.press('data-ask', 'discard'); await o.press('data-nav', 'vendors');
    if (o.find('id', 'vn-to')) bad('Discard, and back: the name is still there');
    await o.press('id', 'vn-rename'); o.type('id', 'vn-to', 'X'); o.set('id', 'vn-concept', 'teasnyou'); await o.idle(); await o.press('data-ask', 'discard'); await o.idle();
    if (!/Nothing to show yet/.test(panel(o)) || !/No vendor names yet/.test(o.text('vn-list')) || o.window.onbeforeunload({ preventDefault() {} }) === '') bad('Discard, then the other concept', o.text('vn-list'));
  },

  async two(src, bad) {
    let sb = full(), o = await page(src, sb);
    // The library was saved elsewhere: CONFLICT, and everything typed is still there over the new list.
    await toStep(o, 'Sysco', 'Sysco Inc'); await o.set('data-vntick', 'rpr', true);
    other(sb, l => { l[0].pack = 'THEIRS'; l.push({ name: 'Basil', pack: '', vendor: 'Sysco', backups: [], notes: '' }); });
    await o.press('id', 'vn-save');
    if (!/Something changed since HQ loaded it/.test(o.text('vn-status')) || !/Rename “Sysco” to “Sysco Inc”.*BOH library : 6 items/.test(panel(o)) || !/data-vntick="rpr" checked/.test(o.html('vn-panel'))) bad('after a CONFLICT the step is there, over what is there now', o.text('vn-status') + panel(o));
    if (vendorsAt(sb, 'rpr') !== 'Sysco,B&T' || held(libOf(sb).items, 'Sysco Inc')) bad('a CONFLICT wrote something');
    await o.press('id', 'vn-save');
    if (!/Basil=Sysco Inc/.test(held(libOf(sb).items, 'Sysco Inc')) || libOf(sb).items[0].pack !== 'THEIRS' || vendorsAt(sb, 'rpr') !== 'Sysco Inc,B&T') bad('saved again: their change stays', JSON.stringify(libOf(sb).items[0]));
    // The LTO changed elsewhere.
    await toStep(o, 'Sysco Inc', 'Sysco Two'); sb.hqState().ltos.get(LTO).version++; await o.press('id', 'vn-save');
    if (!/CONFLICT|Something changed/.test(o.text('vn-status')) || held(libOf(sb).items, 'Sysco Two')) bad('an LTO changed elsewhere', o.text('vn-status'));
    // That name was taken meanwhile.
    other(sb, l => { l.find(i => i.name === 'Zest').vendor = 'Sysco Two'; }); await o.press('id', 'vn-save');
    if (o.find('id', 'vn-save') || !/“Sysco Two” is in the list already/.test(panel(o)) || o.find('id', 'vn-to').value !== 'Sysco Two') bad('a name taken meanwhile: back to the name, with why', panel(o));

    // The answer is lost, the save was taken: not sent again.
    sb = full(); o = await page(src, sb);
    await toStep(o, 'Sysco', 'Sysco Inc'); o.lose = true; await o.press('id', 'vn-save');
    if (!/It may have saved: reload the page/.test(o.text('vn-status')) || !o.find('id', 'vn-save').disabled) bad('lost, and HQ can\'t be read: the same save can be sent again', o.text('vn-status'));
    await o.press('id', 'vn-back'); await o.press('id', 'vn-next');
    if (!o.find('id', 'vn-save').disabled) bad('Back and Next make it possible again');
    o.down = false; await o.T.load();
    if (title(o) !== 'Sysco Inc' || !/“Sysco” is “Sysco Inc” now: saved already/.test(panel(o)) || o.find('id', 'vn-save')) bad('read again: it was saved, and says so', panel(o));
    if (o.sent.length !== 1 || libOf(sb).version !== 4) bad('sent twice', o.sent.length);
    // Lost, and it wasn't taken: typed is still there.
    await toStep(o, 'Sysco Inc', 'Sysco Two'); o.down = true; await o.press('id', 'vn-save'); o.down = false; await o.T.load();
    if (!/Rename “Sysco Inc” to “Sysco Two”/.test(title(o)) || o.find('id', 'vn-save').disabled) bad('lost before the server had it', title(o));
    // Someone else renamed the vendor to something else.
    other(sb, l => { for (const i of l) { if (i.vendor === 'Sysco Inc') i.vendor = 'Other'; i.backups = i.backups.filter(b => b !== 'Sysco Inc'); } });
    libOf(sb, 'FOH').items = []; sb.hqState().ltos.get(LTO).items[0].vendor = 'Other'; sb.hqState().links = [];
    await o.press('id', 'vn-save');
    if (!/“Sysco Inc” isn't one of HQ's vendor names any more\. The name you had for it was “Sysco Two”/.test(panel(o))) bad('its vendor is gone: said, with what was typed', panel(o));
    // Another vendor can't be saved either until HQ is read, and the step says why.
    sb = full(); o = await page(src, sb); await toStep(o, 'Sysco', 'Sysco Inc'); o.lose = true; await o.press('id', 'vn-save');
    await o.press('id', 'vn-back'); await o.press('id', 'vn-cancel'); await toStep(o, 'B&T', 'BT Fish');
    if (!o.find('id', 'vn-save').disabled || !/reload the page first/.test(panel(o))) bad('off for another vendor too, without a word on why', panel(o).slice(-200));
    // A capitals-only rename whose answer was lost.
    sb = full(); o = await page(src, sb); await toStep(o, 'Sysco', 'SYSCO'); o.lose = true; await o.press('id', 'vn-save'); o.down = false; await o.T.load();
    if (o.find('id', 'vn-save') || title(o) !== 'SYSCO') bad('other capitals, saved already', title(o));
  },

  async out(src, bad) {
    const sb = full(), o = await page(src, sb);
    await toStep(o, 'Sysco', 'Sysco Inc');
    o.click('id', 'vn-save'); o.click('id', 'vn-save');
    if (!o.window.document.getElementById('vn-body').inert) bad('it can be typed over while the save is out');
    const gone = o.press('data-nav', 'libraries'); await gone; await o.idle();
    if (o.sent.length !== 1) bad('two presses, two saves', o.sent.length);
    if (o.T.S.view !== 'libraries' || o.dialog()) bad('leaving while the save is out goes on once it was taken', o.T.S.view + o.dialog());
    if (o.window.document.getElementById('vn-body').inert) bad('it stays off after the save');
    // A Remove too: refused, it's told here, not on a page nobody looks at.
    await o.press('data-nav', 'vendors'); other(sb, l => { l[1].backups = ['Old Co']; }); await o.T.load();
    await pick(o, 'Old Co'); await o.press('id', 'vn-remove'); other(sb, l => { l[0].pack = 'THEIRS'; });
    o.click('id', 'vn-save');
    if (o.window.onbeforeunload({ preventDefault() {} }) !== '') bad('a Remove is out: the browser isn\'t asked to keep the page');
    await o.press('data-nav', 'stores'); await o.idle();
    if (o.T.S.view !== 'vendors' || o.dialog() || !/Nothing was saved anywhere/.test(o.text('vn-status'))) bad('a Remove that was refused, and the page left', o.T.S.view + ' ' + o.text('vn-status'));
  },

  async theirs(src, bad) {
    // The name merged away was renamed by someone else: refused, and nothing of mine is saved.
    const zed = to => l => { l.find(i => i.name === 'Zest').vendor = to; };
    let sb = full(), o = await page(src, sb);
    await pick(o, 'Zed Farms'); await o.press('id', 'vn-merge'); await o.set('id', 'vn-into', 'B&T'); await o.press('id', 'vn-next');
    other(sb, zed('Zed Foods')); await o.press('id', 'vn-save');
    if (/saved already/.test(panel(o)) || !/“Zed Farms” isn't one of HQ's vendor names any more\. The name you had for it was “B&T”, which is in the list now\. Nothing of yours was saved\./.test(panel(o))) bad('a merge refused reads as saved', panel(o));
    // The same rename by someone else, without my ticked store.
    await toStep(o, 'Sysco', 'Sysco Metro'); await o.set('data-vntick', 'rpr', true);
    const H = sb.hqState(), put = side => ({ concept: 'roll-play', side, version: libOf(sb, side).version, label: 'x', items: JSON.parse(JSON.stringify(libOf(sb, side).items).replace(/"Sysco"/g, '"Sysco Metro"')) });
    const r = sb.handle('mog_hq_apply', { p_token: signIn(sb), p_changes: [], p_links: [], p_libraries: [put('BOH'), put('FOH')],
      p_lto: { action: 'vendor', how: 'rename', concept: 'roll-play', from: 'Sysco', to: 'Sysco Metro', ltos: [{ id: LTO, version: H.ltos.get(LTO).version }] } });
    if (!r.ok) throw new Error('theirs: ' + JSON.stringify(r));
    await o.press('id', 'vn-save');
    if (/saved already/.test(panel(o)) || !/Nothing of yours was saved\. Not renamed at Rosslyn BOH\./.test(panel(o)) || vendorsAt(sb, 'rpr') !== 'Sysco,B&T') bad('their rename reads as mine, my ticked store left out', panel(o));
    // Lost on the way there, and the name is gone for another reason: not saved.
    sb = full(); o = await page(src, sb);
    await pick(o, 'Zed Farms'); await o.press('id', 'vn-merge'); await o.set('id', 'vn-into', 'B&T'); await o.press('id', 'vn-next');
    o.down = true; await o.press('id', 'vn-save'); other(sb, zed('Zed Foods')); o.down = false; await o.T.load();
    if (/saved already/.test(panel(o)) || !/isn't one of HQ's vendor names any more/.test(panel(o))) bad('lost, and the name gone for another reason: reads as saved', panel(o));
  },

  async nav(src, bad) {
    const o = await page(src, full());
    await o.press('data-nav', 'libraries'); await o.press('data-libsel', o.html('lib-list').match(/data-libsel="([^"]*)"/)[1]);
    if (!/data-pk="name"/.test(o.html('lib-panel'))) bad('no item opens in Libraries after a visit to Vendors', o.html('lib-panel').slice(0, 100));
  },

  async store(src, bad) {
    const sb = full(), o = await page(src, sb), before = JSON.stringify(libOf(sb).items);
    const id = manageRename(sb, 'rpr', 'Sysco', 'Sysco DC');
    if (!/rpr:Sysco>Sysco DC/.test(links(sb)) || JSON.stringify(libOf(sb).items) !== before) bad('a store\'s rename is remembered, and changes no library', links(sb));
    await o.T.load(); await pick(o, 'Sysco');
    if (!/Rosslyn BOH Calls it “Sysco DC” Use that name in the library too/.test(panel(o))) bad('the page shows it', panel(o));
    manageRename(sb, 'rpnewf', 'Sysco Foods', 'Sysco');
    if (/rpnewf/.test(links(sb))) bad('called what HQ calls it: nothing to remember', links(sb));
    sb.handle('mog_editor_undo', { p_token: editor(sb, 'rpr'), p_change_id: id, p_by: 'GM' });
    if (links(sb)) bad('its Undo', links(sb));
    manageRename(sb, 'rprfo', 'Sysco Foods', 'Mine');
    if (links(sb)) bad('a vendor HQ has no name for is remembered', links(sb));
  },

  async v46(src, bad) {
    const o = await page(src, full(), { v46: true });
    await pick(o, 'Sysco');
    if (o.find('id', 'vn-rename') || o.find('id', 'vn-merge') || o.find('id', 'vn-remove') || o.find('data-vnuse')) bad('a change is offered on a database that can\'t take it');
    if (!/Calls it “Sysco Foods”/.test(panel(o)) || !/Showing 4 of 4/.test(o.text('vn-list'))) bad('the list and the panel still work', panel(o));
  }
};

const V = (name, on, find, replace) => ({ name, on, file: VNF, find, replace });
const CONTROLS = [
  V('test stores counted', 'list', "hq.storesOf(V.concept).filter(st => !st.isTest)", "hq.storesOf(V.concept)"),
  V('an ended LTO counts', 'list', "l.concept === V.concept && l.status === 'running'", "l.concept === V.concept"),
  V('remembered names left out', 'list', "      for (const l of S.data.links) if (stores().some(st => st.slug === l.slug)) at(l.hqName);\n", ""),
  V('a known name among the stores\' own', 'list', "          if (known.has(v.name)) continue;\n", ""),
  V('the search is only for HQ\'s names', 'list', "own = onlyAtStores(all).filter(hit)", "own = []"),
  V('a guess is what a store calls it', 'panel', "hq.vendorAt(st, name, true)", "hq.vendorAt(st, name)"),
  V('that name isn\'t filled in', 'panel', "{ start('rename', use); return true; }", "{ start('rename'); return true; }"),
  V('a name in the list is taken', 'rename', "return o || null; };", "return null; };"),
  V('every store ticked', 'rename', "tick: can && !!V.ticks[x.st.slug]", "tick: can"),
  V('a store with both names can be ticked', 'rename', "x.calls !== to && !other;", "x.calls !== to;"),
  V('the old name stays on the backups', 'rename', "backups: (it.backups || []).map(put).filter(v => v !== null)", "backups: it.backups"),
  V('the LTOs aren\'t sent', 'rename', "ltos: r.ltos.map(x => ({ id: x.src.id, version: x.src.version }))", "ltos: []"),
  V('it closes after the save', 'rename', "open(to && lc(to));", "open(null);"),
  V('the draft keeps the old name', 'draft', "S.rows = swapped(S.rows, r, to);", ""),
  V('items with both not said', 'merge', "V.mode === 'merge' ? used.reduce", "false ? used.reduce"),
  V('a main vendor can go', 'remove', "V.check = !mains(rowOf(V.sel)).length;", "V.check = true;"),
  V('what is typed is lost', 'unsaved', "      const r = V.mode && V.mode !== 'remove' && rowOf(V.sel);\n", "      const r = null;\n"),
  V('another concept doesn\'t ask', 'unsaved', "Promise.resolve(hq.letGo()).then", "Promise.resolve(true).then"),
  V('Save without the step', 'unsaved', "        if (V.check) return saveIt();\n        next();", "        V.check = true; return saveIt();\n        next();"),
  { name: 'another vendor doesn\'t ask', on: 'unsaved', find: "'data-libsel', 'data-vnsel', 'data-lto-sel']", replace: "'data-libsel']" },
  { name: 'Discard keeps it', on: 'unsaved', find: "for (const p of [VN, LT, ST])", replace: "for (const p of [LT, ST])" },
  V('a CONFLICT unticks the stores', 'two', "      settle();\n      $('vn-bar')", "      settle(); V.ticks = {};\n      $('vn-bar')"),
  V('a taken name keeps the step', 'two', "      if (V.check && !(V.mode === 'remove' ? !mains(rowOf(V.sel)).length : ready(rowOf(V.sel)))) V.check = false;\n", ""),
  V('the same save again, unread', 'two', "if (S.data === had) V.stale = had;", ""),
  V('saved already, asked again', 'two', "(V.mode === 'rename' && V.check && r.name === to)", "false"),
  V('what was typed isn\'t named', 'two', "(to ? ' The name you had for it was '", "(false ? ' The name you had for it was '"),
  { name: 'typed over a save that\'s out', on: 'out', find: "      for (const id of parts) $(id).inert = true;\n", replace: "" },
  { name: 'the press is lost while the save is out', on: 'out', find: "if (libOut) return libOut;", replace: "if (libOut) return false;" },
  { name: 'a Remove that is out lets the page go', on: 'out', find: "      if (libOut) return { what: 'A save is still out.', save: () => libOut };\n", replace: "" },
  { name: 'Libraries looks at every list on the page', on: 'nav', find: "$('lib-list').querySelectorAll('.lwrap')", replace: "document.querySelectorAll('.lwrap')" },
  V('any name gone reads as saved', 'theirs', "const took = now && S.lost && V.sent && !not.length && isStored(V.sent);", "const took = now;"),
  V('a lost answer reads as saved', 'theirs', "&& isStored(V.sent);", ";"),
  V('a store left out isn\'t named', 'theirs', "(not.length ? ' Not renamed at '", "(false ? ' Not renamed at '"),
  V('the line that says it\'s saved leaves the LTO out', 'rename', "if (ok && also && !V.note)", "if (false)"),
  V('choices made by hand are lost', 'draft', "if (how === 'rename') carry(", "if (false) carry("),
  V('a ticked store keeps its old name in them', 'draft', "&& m[k] === x.calls) m[k] = to;", "&& false) m[k] = to;"),
  V('no word on why it can\'t be saved', 'two', "(V.stale === S.data ? hq.STALE : '')", "''"),
  V('changes on an older database', 'v46', "S.data.schema >= 47", "true")
];

if (require.main === module) gate('hq_vendors', SCENARIOS, CONTROLS, 'the names, their items, LTOs and stores; rename, merge and remove in one save; what isn\'t saved; two people and lost answers; a store\'s own rename; an older database');
