'use strict';
// GATE: finishing Manage (2026-11-11; mockup "Manage Items and Vendors
// redesign", boards 7-10). Storage areas and Shelf to Sheet are app-only
// pages (template/editor/Areas.html, ShelfToSheet.html) that save with the
// same catalogEdit.js calls as before (commitStorageAreasDraft,
// commitReorderPickPath, still gated against PickPath.gs in catalog_edit),
// and the Health check is part of the Overview: each warning its own row.
// Checks:
//   - areas: getAreasPage counts each area's active items, its vendors'
//     lists, and the items with no other area (what a delete strands)
//   - shelf: getShelfPage is pickPathForSidebar with packs and LTO names,
//     plus every vendor A to Z with its list size and its items not on it
//   - report: getStoreHealthReport's rows carry count, names, copies,
//     minutes and cycleDate for the Overview's own words
//   - rows: healthRows keeps only the checks that aren't OK, store checks
//     first (close, PIN), each with its link or fix; the setup card
//     takes vendors' days, items' areas and pars; the OK store checks
//     come back for the line under the rows
//   - drafts: the two pages' draft rules (sliced from the pages, as they
//     ship): what each Save sends, a deleted or new area, a name already
//     taken, a move up, down, across areas and off the list; each draft
//     saved through catalogEdit.js reads back as drawn
//   - wiring: build.py publishes the two pages from template/editor/ and no
//     Health check page; no store folder still has one; the app has no
//     Health check entry, sends #healthcheck to the Overview and passes a
//     link's filter (only its own keys) to the page; host.js does the same;
//     Items opens on a link's filter; the Overview uses healthRows
//   - kept: signed in again on their own PIN card, the two pages keep unsaved
//     edits with Save drawn on, and load fresh with none; a half-typed rename
//     counts as unsaved; Escape over the import sheet leaves the item under it
//     open, and the sheet unsaved (audit #138)
//   - open: the open item or vendor follows a fresh list, unless something is
//     typed in it; a bulk change asks about the open item's typing first, and
//     goes to what was ticked when it was pressed; while a save is out the panel
//     is locked and another item waits for the answer; a delete that failed
//     stays open, saying so (audit #144, #154 to #156)
// Each has a planted-defect control.
//
// Run bare: node tests/manage_pages.test.js
// A passing run ends with "manage_pages: ALL PASS".

const vm = require('vm');
const fs = require('fs');
const path = require('path');
const F = require('./fake_apps_script.js');
const { slices, sliceConst } = require('./slice_js.js');

const SRC = file => F.source(null, file);
const ROOT = path.join(__dirname, '..');
const CE_FILE = 'template/editor/catalogEdit.js';
const AREAS = 'template/editor/Areas.html';
const SHELF = 'template/editor/ShelfToSheet.html';
const OVERVIEW = 'template/editor/Overview.html';
const ITEMS = 'template/editor/Items.html';
const VENDORS = 'template/editor/Vendors.html';
const HOST = 'template/editor/host.js';
const APP = 'template/index.html';
const BUILD = 'build.py';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = x => JSON.parse(JSON.stringify(x));

function tables() {
  const it = (id, name, vendor, pack, extra) => Object.assign({ id: id, name: name, primaryVendor: vendor, pack: pack, par: 1, active: true, useMult: true,
    notes: '', sku: '', category: '', eligible: vendor ? [vendor] : [], seq: Number(id.slice(-2)) }, extra || {});
  return {
    vendors: [{ name: 'Sysco', mults: [1, 0, 0, 0, 0, 0, 0], cutoff: null },
              { name: 'Amazon', mults: [1, 0, 0, 0, 0, 0, 0], cutoff: null },
              { name: 'Organic Butcher', mults: [0, 1, 0, 0, 0, 0, 0], cutoff: '10:00' }],
    areas: [{ name: 'Walk-in', ord: 10 }, { name: 'Dry Storage', ord: 20 }, { name: 'Freezer', ord: 30 }, { name: 'Expo', ord: 40 }],
    items: [
      it('ITEM-0001', 'Lime', 'Sysco', 'CS', { eligible: ['Sysco', 'Amazon'] }),
      it('ITEM-0002', 'Tape', 'Amazon', 'EA'),
      it('ITEM-0003', 'Brisket', 'Organic Butcher', 'CASE (65LBs)'),
      it('ITEM-0004', 'Oxtail', 'Organic Butcher', 'LBs'),
      it('ITEM-0005', 'Chicken breast', 'Organic Butcher', 'CASE (40 LBs)', { lto: 'LTO-1', par: null }),
      it('ITEM-0006', 'Nori', 'Sysco', 'BAG', { active: false }),
      it('ITEM-0007', 'Ice', 'Sysco', 'BAG')
    ],
    pickRows: [
      { vendor: 'Sysco', id: 'ITEM-0001', area: 'Walk-in', shelfOrder: 10, seq: 1 },
      { vendor: 'Amazon', id: 'ITEM-0001', area: 'Dry Storage', shelfOrder: 10, seq: 2 },
      { vendor: 'Amazon', id: 'ITEM-0002', area: 'Dry Storage', shelfOrder: 20, seq: 3 },
      { vendor: 'Organic Butcher', id: 'ITEM-0003', area: 'Walk-in', shelfOrder: 20, seq: 4 },
      { vendor: 'Organic Butcher', id: 'ITEM-0004', area: 'Walk-in', shelfOrder: 10, seq: 5 },
      { vendor: 'Sysco', id: 'ITEM-0006', area: 'Freezer', shelfOrder: 10, seq: 6 },
      { vendor: 'Sysco', id: 'ITEM-0007', area: 'Freezer', shelfOrder: 20, seq: 7 }
    ],
    ltos: [{ id: 'LTO-1', name: 'Fall Chicken Pho', sentAt: '2026-11-02T17:41:00Z', status: 'running' }]
  };
}

function loadCE(text) {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(text, ctx, { filename: CE_FILE });
  return ctx.CatalogEdit;
}
// Functions sliced out of a page, run in their own context with T().
function pageFns(text, names, extra) {
  const ctx = { console, URLSearchParams };
  vm.createContext(ctx);
  vm.runInContext('function T(en, es) { return en; }\n' + (extra || '') + '\n' + slices(text, names), ctx);
  return ctx;
}

function problems(srcOf) {
  const out = [];
  const fail = (sc, what) => out.push('[' + sc + ']: ' + what);
  const CE = loadCE(srcOf(CE_FILE));
  const read = (t, fn, ...args) => CE.call(t, fn, args).result;

  // ---- areas ----
  {
    const page = read(tables(), 'getAreasPage');
    const want = [{ name: 'Walk-in', order: 10, items: 3, vendors: 2, onlyHere: 2 },     // Lime also in Dry Storage
                  { name: 'Dry Storage', order: 20, items: 2, vendors: 1, onlyHere: 1 },
                  { name: 'Freezer', order: 30, items: 1, vendors: 1, onlyHere: 1 },       // Nori is inactive
                  { name: 'Expo', order: 40, items: 0, vendors: 0, onlyHere: 0 }];
    if (!same(page, want)) fail('areas', 'getAreasPage ' + JSON.stringify(page));
  }

  // ---- shelf ----
  {
    const t = tables();
    const page = read(t, 'getShelfPage', 'organic butcher');
    if (page.vendors.map(v => v.name).join() !== 'Amazon,Organic Butcher,Sysco') fail('shelf', 'vendors not A to Z: ' + page.vendors.map(v => v.name).join());
    for (const v of page.vendors) {
      const p = read(t, 'getPickPathForSidebar', v.name);
      const on = p.groups.reduce((n, g) => n + g.items.length, 0);
      if (v.onList !== on || v.notYet !== p.unassigned.length) fail('shelf', v.name + ' counts ' + JSON.stringify(v) + ', the list has ' + on + ' and ' + p.unassigned.length + ' not yet');
    }
    const p = read(t, 'getPickPathForSidebar', 'Organic Butcher');
    if (!page.path || page.path.vendor !== 'Organic Butcher') fail('shelf', 'path for ' + JSON.stringify(page.path && page.path.vendor));
    else {
      const strip = g => ({ area: g.area, areaOrder: g.areaOrder, items: g.items.map(x => ({ id: x.id, name: x.name })) });
      if (!same(page.path.groups.map(strip), p.groups)) fail('shelf', 'groups differ from pickPathForSidebar');
      if (!same(page.path.unassigned.map(x => ({ id: x.id, name: x.name })), p.unassigned)) fail('shelf', 'not yet differs from pickPathForSidebar');
      const walk = page.path.groups.find(g => g.area === 'Walk-in');
      if (!walk || walk.items.map(x => x.name + '/' + x.pack).join() !== 'Oxtail/LBs,Brisket/CASE (65LBs)') fail('shelf', 'Walk-in ' + JSON.stringify(walk));
      const chicken = page.path.unassigned[0] || {};
      if (chicken.name !== 'Chicken breast' || chicken.pack !== 'CASE (40 LBs)' || chicken.lto !== 'Fall Chicken Pho') fail('shelf', 'not yet ' + JSON.stringify(page.path.unassigned));
    }
    if (read(t, 'getShelfPage', '').path !== null) fail('shelf', 'no vendor asked for still read a list');
    let threw = false;
    try { read(t, 'getShelfPage', 'Nobody'); } catch (e) { threw = true; }
    if (!threw) fail('shelf', 'a vendor that isn\'t listed was read');
  }

  // ---- report ----
  const GOOD = { phoneDirect: true, localNow: '2026-11-11 09:24', cycleDate: '2026-11-11', lockedForMs: 0 };
  const report = (t, st) => read(t, 'getStoreHealthReport', st || GOOD, 'Rosslyn BOH');
  const row = (rep, id) => rep.checks.find(c => c.id === id) || {};
  {
    const t = tables();
    t.vendors[2].mults = [0, 0, 0, 0, 0, 0, 0];
    t.items.push({ id: 'ITEM-0008', name: 'LIME', primaryVendor: null, pack: 'CS', par: 2, active: true, useMult: true, notes: '', sku: '', category: '', eligible: [], seq: 8 });
    const rep = report(t, Object.assign({}, GOOD, { lockedForMs: 150000 }));
    const got = id => { const r = row(rep, id); return { count: r.count, names: r.names }; };
    if (!same(got('vendors_days'), { count: 1, names: ['Organic Butcher'] })) fail('report', 'vendors_days ' + JSON.stringify(got('vendors_days')));
    if (!same(got('items_area'), { count: 2, names: ['LIME', 'Chicken breast'] })) fail('report', 'items_area ' + JSON.stringify(got('items_area')));
    if (!same(got('items_par'), { count: 1, names: ['Chicken breast'] })) fail('report', 'items_par ' + JSON.stringify(got('items_par')));
    if (!same(got('items_primary'), { count: 1, names: ['LIME'] })) fail('report', 'items_primary ' + JSON.stringify(got('items_primary')));
    if (!same(got('backups_placed'), { count: 0, names: [] })) fail('report', 'backups_placed ' + JSON.stringify(got('backups_placed')));
    const names = row(rep, 'item_names');
    if (names.count !== 1 || !same(names.names, ['Lime']) || !same(names.copies, [2])) fail('report', 'item_names ' + JSON.stringify(names));
    if (row(rep, 'lockout').minutes !== 3) fail('report', 'lockout minutes ' + row(rep, 'lockout').minutes);
    if (row(rep, 'nightly').cycleDate !== '2026-11-11') fail('report', 'nightly cycleDate ' + row(rep, 'nightly').cycleDate);
    const t2 = tables(); t2.items[1].eligible = ['Amazon', 'Sysco'];
    if (!same(row(report(t2), 'backups_placed').names, ['Tape (Sysco)'])) fail('report', 'backups names ' + JSON.stringify(row(report(t2), 'backups_placed').names));
  }

  // ---- rows ----
  {
    const t = tables();
    t.vendors[2].mults = [0, 0, 0, 0, 0, 0, 0];
    t.vendors[0].mults = [0, 0, 0, 0, 0, 0, 0];
    t.items.push({ id: 'ITEM-0008', name: 'LIME', primaryVendor: null, pack: 'CS', par: 2, active: true, useMult: true, notes: '', sku: '', category: '', eligible: [], seq: 8 });
    t.items[1].eligible = ['Amazon', 'Sysco'];
    const st = Object.assign({}, GOOD, { lockedForMs: 60000, cycleDate: '2026-11-10', localNow: '2026-11-11 09:24' });
    const rep = report(t, st);
    const all = CE.healthRows(rep, false);
    const ids = all.rows.map(r => r.id).join();
    if (ids !== 'nightly,lockout,vendors_days,items_area,items_par,items_primary,backups_placed,item_names') fail('rows', 'rows ' + ids);
    if (all.storeOk.length) fail('rows', 'storeOk with every store check failing: ' + all.storeOk.join());
    const by = id => all.rows.find(r => r.id === id) || {};
    if (by('nightly').tone !== 'bad' || by('lockout').tone !== 'warn') fail('rows', 'tones ' + by('nightly').tone + '/' + by('lockout').tone);
    if (by('lockout').fix !== 'clear_lockout' || by('backups_placed').fix !== 'place_backups' || by('items_area').fix) fail('rows', 'fixes');
    if (!same(by('vendors_days').link, { page: 'vendors' })) fail('rows', 'two vendors link ' + JSON.stringify(by('vendors_days').link));
    if (!same(by('items_area').link, { page: 'items', area: '__none' })) fail('rows', 'items_area link ' + JSON.stringify(by('items_area').link));
    if (!same(by('items_par').link, { page: 'items', view: 'setup' }) || !same(by('items_primary').link, { page: 'items', view: 'setup' })) fail('rows', 'setup links');
    if (!same(by('item_names').link, { page: 'items', q: 'Lime' })) fail('rows', 'item_names link ' + JSON.stringify(by('item_names').link));
    if (by('backups_placed').link || by('lockout').link) fail('rows', 'a fix row also links');
    if (by('lockout').minutes !== 1 || by('nightly').cycleDate !== '2026-11-10' || by('item_names').copies[0] !== 2) fail('rows', 'the words\' numbers');
    if (by('items_area').count !== 2 || by('items_area').kind !== 'catalog' || by('lockout').kind !== 'store') fail('rows', 'count or kind');
    const setup = CE.healthRows(rep, true).rows.map(r => r.id).join();
    if (setup !== 'nightly,lockout,items_primary,backups_placed,item_names') fail('rows', 'with the setup card: ' + setup);
    const one = tables(); one.vendors[2].mults = [0, 0, 0, 0, 0, 0, 0];
    const single = CE.healthRows(report(one), false);
    if (!same(single.rows.map(r => r.id), ['vendors_days', 'items_area', 'items_par'])) fail('rows', 'a store with three gaps: ' + single.rows.map(r => r.id).join());
    if (!same((single.rows[0] || {}).link, { page: 'vendors', open: 'Organic Butcher' })) fail('rows', 'one vendor link ' + JSON.stringify((single.rows[0] || {}).link));
    if (single.storeOk.join() !== 'nightly,lockout') fail('rows', 'storeOk ' + single.storeOk.join());
    const healthy = tables(); healthy.items[4].par = 2;
    healthy.pickRows.push({ vendor: 'Organic Butcher', id: 'ITEM-0005', area: 'Walk-in', shelfOrder: 30, seq: 9 });
    const quiet = CE.healthRows(report(healthy), false);
    if (quiet.rows.length) fail('rows', 'a healthy store has rows ' + quiet.rows.map(r => r.id).join());
  }

  // ---- drafts: Storage areas ----
  {
    const A = pageFns(srcOf(AREAS), ['arKept', 'arSnapshot', 'arPayload', 'arNameProblem', 'arSummary', 'arMove']);
    const loaded = read(tables(), 'getAreasPage').map(a => ({ name: a.name, origName: a.name, items: a.items, vendors: a.vendors, onlyHere: a.onlyHere, deleted: false }));
    const rows = clone(loaded);
    rows[1].name = 'Dry storage shelf';                       // renamed
    rows[3].deleted = true;                                    // Expo deleted
    rows.push({ name: 'Ice machine', origName: null, items: 0, vendors: 0, onlyHere: 0, deleted: false });
    if (!A.arMove(rows, 2, -1)) fail('drafts', 'Freezer did not move up');
    if (A.arMove(rows, 0, -1)) fail('drafts', 'the first area moved up');
    const payload = A.arPayload(rows);
    const want = [{ name: 'Walk-in', origName: 'Walk-in' }, { name: 'Freezer', origName: 'Freezer' },
                  { name: 'Dry storage shelf', origName: 'Dry Storage' }, { name: 'Ice machine', origName: null }];
    if (!same(payload, want)) fail('drafts', 'areas payload ' + JSON.stringify(payload));
    const sum = A.arSummary(rows, loaded);
    if (!same(sum, { renamed: 1, added: 1, deleted: 1, reordered: true })) fail('drafts', 'areas summary ' + JSON.stringify(sum));
    if (!same(A.arSummary(clone(loaded), loaded), { renamed: 0, added: 0, deleted: 0, reordered: false })) fail('drafts', 'an untouched draft has changes');
    if (!A.arNameProblem(rows, 'walk-in', -1)) fail('drafts', 'a name already taken (another case) was allowed');
    if (A.arNameProblem(rows, 'Expo', -1)) fail('drafts', 'a deleted area\'s name was refused');
    if (A.arNameProblem(rows, 'Walk-in', 0)) fail('drafts', 'an area\'s own name was refused');
    if (!A.arNameProblem(rows, '   ', -1)) fail('drafts', 'a blank name was allowed');
    const moved = clone(rows); moved.splice(2, 0, { name: 'X', origName: 'X', deleted: true });
    A.arMove(moved, 1, 1);
    if (moved.map(r => r.name).join() !== 'Walk-in,Dry storage shelf,X,Freezer,Expo,Ice machine') fail('drafts', 'down past a deleted area: ' + moved.map(r => r.name).join());
    // Saved through catalogEdit.js, it reads back as drawn.
    try {
      const saved = CE.applyOps(tables(), CE.call(tables(), 'commitStorageAreasDraft', [payload]).ops);
      const back = read(saved, 'getAreasPage').map(a => a.name + ':' + a.items).join();
      if (back !== 'Walk-in:3,Freezer:1,Dry storage shelf:2,Ice machine:0') fail('drafts', 'areas after the save ' + back);
    } catch (e) { fail('drafts', 'the areas draft was refused: ' + e.message); }
  }

  // ---- drafts: Shelf to Sheet ----
  {
    const S = pageFns(srcOf(SHELF), ['shDraft', 'shList', 'shMove', 'shPayload', 'shPlaces', 'shSnapshot', 'shMoved']);
    const t = tables();
    const path = read(t, 'getShelfPage', 'Organic Butcher').path;
    const D = S.shDraft(path);
    if (D.groups.map(g => g.area).join() !== 'Walk-in,Dry Storage,Freezer,Expo') fail('drafts', 'shelf areas out of order: ' + D.groups.map(g => g.area).join());
    const base = S.shSnapshot(D);
    const names = () => D.groups.map(g => g.area + '=' + g.items.map(x => x.name).join('+')).join(' ') + ' off=' + D.notYet.map(x => x.name).join('+');
    if (S.shMove(D, { g: 0, i: 0 }, { g: 0, i: 1 })) fail('drafts', 'a move to its own place changed the list');
    if (!S.shMove(D, { g: 0, i: 0 }, { g: 0, i: 2 })) fail('drafts', 'down one did nothing');                 // Oxtail below Brisket
    if (names() !== 'Walk-in=Brisket+Oxtail Dry Storage= Freezer= Expo= off=Chicken breast') fail('drafts', 'after down: ' + names());
    S.shMove(D, { g: -1, i: 0 }, { g: 0, i: 0 });                                                          // the chicken dragged to the top
    S.shMove(D, { g: 0, i: 2 }, { g: 2, i: null });                                                        // Oxtail to the freezer
    if (names() !== 'Walk-in=Chicken breast+Brisket Dry Storage= Freezer=Oxtail Expo= off=') fail('drafts', 'after across: ' + names());
    if (S.shMoved(D, base) !== 2) fail('drafts', 'moved count ' + S.shMoved(D, base));     // Brisket is back where it was
    const payload = S.shPayload(D);
    if (payload.map(x => x.name + '@' + x.area).join() !== 'Chicken breast@Walk-in,Brisket@Walk-in,Oxtail@Freezer') fail('drafts', 'shelf payload ' + JSON.stringify(payload));
    const saved = CE.applyOps(t, CE.call(t, 'commitReorderPickPath', ['Organic Butcher', payload]).ops);
    const again = S.shDraft(read(saved, 'getShelfPage', 'Organic Butcher').path);
    if (S.shSnapshot(again) !== S.shSnapshot(D)) fail('drafts', 'the saved list reads back differently');
    // Down one in a longer area; an area used before an empty one comes in the store's order.
    const three = { notYet: [], groups: [{ area: 'A', items: [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }, { id: 'c', name: 'c' }] }] };
    S.shMove(three, { g: 0, i: 0 }, { g: 0, i: 2 });
    if (three.groups[0].items.map(x => x.id).join() !== 'b,a,c') fail('drafts', 'down one in three: ' + three.groups[0].items.map(x => x.id).join());
    S.shMove(three, { g: 0, i: 2 }, { g: 0, i: 0 });
    if (three.groups[0].items.map(x => x.id).join() !== 'c,b,a') fail('drafts', 'to the top: ' + three.groups[0].items.map(x => x.id).join());
    const amazon = S.shDraft(read(t, 'getShelfPage', 'Amazon').path);
    if (amazon.groups.map(g => g.area).join() !== 'Walk-in,Dry Storage,Freezer,Expo') fail('drafts', 'Amazon\'s areas out of order: ' + amazon.groups.map(g => g.area).join());
    S.shMove(again, { g: 0, i: 1 }, { g: -1, i: null });                                                  // Brisket off the list
    const off = CE.applyOps(saved, CE.call(saved, 'commitReorderPickPath', ['Organic Butcher', S.shPayload(again)]).ops);
    const back = read(off, 'getShelfPage', 'Organic Butcher').path;
    if (back.unassigned.map(x => x.name).join() !== 'Brisket') fail('drafts', 'an item taken off is not back in not yet: ' + JSON.stringify(back.unassigned));
    const cardOf = (tt, name) => tt.items.find(x => x.name === name).eligible.join();
    if (cardOf(off, 'Brisket') !== 'Organic Butcher') fail('drafts', 'off its main vendor\'s list, Brisket\'s card reads ' + cardOf(off, 'Brisket'));
    // Rosslyn FOH, 2026-12-16: a backup taken off the list came back with the
    // item's next edit. It loses the vendor on its card too, in one change.
    const am = S.shDraft(read(t, 'getShelfPage', 'Amazon').path);
    const dry = am.groups.findIndex(g => g.area === 'Dry Storage');
    S.shMove(am, { g: dry, i: 0 }, { g: -1, i: null });                                                    // Lime (Sysco's, Amazon a backup)
    const note = pageFns(srcOf(SHELF), ['offNote'], "var S = { vendor: 'Amazon' };").offNote;
    if (note(am.notYet[0]) !== 'Saving takes Amazon off this item. Pick an area to keep it.' || note(am.groups[dry].items[0])) {
      fail('drafts', 'before Save the page says "' + note(am.notYet[0]) + '" of Lime, "' + note(am.groups[dry].items[0]) + '" of Tape');
    }
    const save = CE.call(t, 'commitReorderPickPath', ['Amazon', S.shPayload(am)]);
    const lists = tt => tt.pickRows.filter(r => r.id === 'ITEM-0001').map(r => r.vendor).join();
    const without = CE.applyOps(t, save.ops);
    if (lists(without) !== 'Sysco' || cardOf(without, 'Lime') !== 'Sysco') fail('drafts', 'a backup off the list: lists ' + lists(without) + ', card ' + cardOf(without, 'Lime'));
    if (!same(save.result.backupOff, ['Lime']) || save.label !== 'Saved the Amazon list (1 item); took Amazon off Lime') fail('drafts', 'the save says ' + JSON.stringify(save.result) + ' ' + save.label);
    const lime = read(without, 'getItemForEdit', 'ITEM-0001');
    const edited = CE.applyOps(without, CE.call(without, 'commitUpsertItem', [Object.assign({ mode: 'edit', lookup: 'ITEM-0001' }, lime, { pack: 'Case' })]).ops);
    if (lists(edited) !== 'Sysco') fail('drafts', 'the next edit put it back on ' + lists(edited));
    const undone = CE.applyOps(without, CE.inverseOps(save.ops));
    if (lists(undone) !== lists(t) || cardOf(undone, 'Lime') !== 'Sysco,Amazon') fail('drafts', 'one Undo gives back lists ' + lists(undone) + ', card ' + cardOf(undone, 'Lime'));
  }

  // ---- kept (#138) ----
  for (const [file, fn] of [[AREAS, 'startAreas_'], [SHELF, 'startShelf_']]) {
    const start = guard => {
      const c = pageFns(srcOf(file), [fn], "var S = { busy: true, vendor: 'Sysco' }, BASE_URL = '', did = [], MGE_LEAVE_GUARD = " + guard + ";\n" +
        'var document = { documentElement: { classList: { add: function () {} } } };\n' +
        'function mgeMountWebChrome_() {} function setBreadcrumb_() {} function wire() {} function renderNote() {}\n' +
        "function renderBar() { did.push('Save ' + (S.busy ? 'off' : 'on')); }\n" +
        "function load_() { did.push('load'); return new Promise(function () {}); } var reload = load_, call = load_;");
      c[fn]();
      return vm.runInContext('did.join()', c);
    };
    if (start('function () {}') !== 'Save on') fail('kept', file + ' signed in again over unsaved edits: ' + start('function () {}'));
    if (start('null') !== 'load') fail('kept', file + ' signed in again with nothing unsaved: ' + start('null'));
  }
  {
    const c = pageFns(srcOf(AREAS), ['wire'], 'var marked = 0, on = {};\nfunction markDirty() { marked++; } function renderBar() {}\n' +
      'var document = { getElementById: function (id) { return { addEventListener: function (t, f) { on[id + " " + t] = f; } }; } };');
    c.wire();
    vm.runInContext("on['ar-list input']({ target: { id: 'ar-rename-input' } });", c);
    if (vm.runInContext('marked', c) !== 1) fail('kept', AREAS + ': a half-typed rename is not unsaved');
  }
  for (const sheet of [false, true]) {
    const keys = /document\.addEventListener\('keydown', function \(e\) \{[\s\S]*?\n {6}\}\);/.exec(srcOf(ITEMS))[0];
    let closed = 0;
    vm.runInNewContext(keys, { S: { panel: {} }, closePanel: () => { closed++; },
      document: { querySelector: s => (sheet && s.indexOf('#mei-ov') >= 0 ? {} : null), addEventListener: (t, f) => f({ key: 'Escape' }) } });
    if (closed !== (sheet ? 0 : 1)) fail('kept', ITEMS + ': Escape ' + (sheet ? 'over the import sheet closes the item under it' : 'no longer closes the open item'));
  }

  // ---- open (#144, #154 to #156) ----
  // The page's own functions. A call answers when the check says so, at once.
  const openPage = (file, fns, stubs) => {
    const c = pageFns(srcOf(file), fns, 'var did = [], sent, asked, el = { "pn-save": {}, "pn-body": {}, "pn-cancel": {} };\n' +
      'var document = { getElementById: function (id) { return el[id] || null; } };\n' +
      'function later() { var fs = [], out = null, end = function (ok, v) { out = { ok: ok, v: v }; fs.splice(0).forEach(function (go) { go(); }); }, p = {\n' +
      '  then: function (f, g) { var n = later(), go = function () { var h = out.ok ? f : g; if (!h) return n[out.ok ? "answer" : "fail"](out.v);\n' +
      '    var r = h(out.v); if (r && r.then) r.then(n.answer, n.fail); else n.answer(r); }; if (out) go(); else fs.push(go); return n; },\n' +
      '  answer: function (v) { end(true, v); }, fail: function (v) { end(false, v); } }; return p; }\n' +
      'function call(fn) { did.push(fn); return sent = later(); } function errText(e) { return e; }\n' +
      'function toast(t) { did.push("toast " + t); } function setStatus(t) { did.push("says " + t); }\n' +
      'function mgeGuard3_(o) { did.push("ask"); asked = o; } function mgeConfirm_(o) { asked = o; } function mgeSetLeaveGuard_() {}\n' +
      'function renderPanel() {} function renderPanelKeep() {} function renderTable() {}\n' + stubs);
    return code => vm.runInContext(code, c);
  };
  try {
    const row = (id, name, par) => "{ id: '" + id + "', name: '" + name + "', pack: 'CS', par: " + par + ", vendor: 'Sysco', eligibleVendors: ['Sysco'] }";
    const list = par => '[' + row('A', 'Lime', par) + ', ' + row('B', 'Tape', 4) + ']';
    const page = () => {
      const I = openPage(ITEMS, ['lc', 'byId', 'selectedIds', 'setCatalog', 'afterBulk', 'backupsOf', 'draftFrom', 'markDirty', 'setBusy', 'guard', 'openItem', 'save', 'del'],
        "var S = { items: [], selected: { B: true }, panel: null, busy: false, dirty: false }, bar;\n" +
        'function computeBadges() {} function refreshMissing() {} function markAdjusted() {} function renderBulk() { bar = S.busy; }\n' +
        'function reload() { setCatalog(' + list(9) + '); var p = later(); p.answer(); return p; }');
      I('setCatalog(' + list(2) + "); openItem('A')");
      return I;
    };
    const bulk = "afterBulk(function (ids) { return call('bulk ' + ids); }, function () { return ''; })";
    let I = page();
    I('setCatalog(' + list(7) + ')');
    if (I('S.draft.par + JSON.stringify(S.draft)') !== '7' + I('S.base')) fail('open', 'the open item under a fresh list: ' + I('S.base'));
    I("S.draft.pack = 'BOX'; markDirty(); setCatalog(" + list(8) + ')');
    if (I('S.draft.pack') !== 'BOX') fail('open', 'a fresh list went over what was typed');
    I(bulk);
    if (I('did.join()') !== 'ask') fail('open', 'a bulk change over unsaved typing: ' + I('did.join()'));
    else {
      I('asked.onDiscard()');
      if (I('did.join() + S.draft.pack') !== 'ask,bulk BCS') fail('open', 'Don\'t save, then the bulk change: ' + I('did.join() + S.draft.pack'));
    }
    I = page();
    I(bulk + "; openItem('B')");
    if (I('S.panel.id') !== 'A') fail('open', 'another item opened while a save was out');
    if (!I("el['pn-body'].inert")) fail('open', 'Items: the fields stay open while a save is out');
    I('sent.answer({})');
    if (I('S.panel.id + S.draft.name') !== 'BTape') fail('open', 'the item clicked during a save: ' + I('S.panel.id + S.draft.name'));
    if (I("el['pn-body'].inert")) fail('open', 'Items: the fields stay locked after a save');
    // Ticked when it was pressed, not when the open item's save ends; a tick made meanwhile stays.
    I = page();
    I("S.draft.pack = 'BOX'; markDirty(); " + bulk + '; asked.onSave()');
    const held = I("[S.busy, bar, el['pn-body'].inert, el['pn-cancel'].disabled].join()");
    if (held !== 'true,true,true,true') fail('open', 'Items while a save is out (busy, bulk bar, fields, Cancel): ' + held);
    I("S.selected = { A: true }; sent.answer({ id: 'A', areaError: 'gone' })");
    if (!/toast Saved Lime\. The storage area/.test(I('did.join("|")'))) fail('open', 'the area that did not save is told in the panel only: ' + I('did.join("|")'));
    I('sent.answer({})');
    if (I('did.indexOf("bulk B") < 0 || Object.keys(S.selected).join() !== "A"')) fail('open', 'a bulk change after the save: ' + I('did.join("|") + " ticked " + Object.keys(S.selected)'));
    // A save or a delete that failed: open again, and the delete says so on its own item.
    I = page();
    I("S.draft.pack = 'BOX'; markDirty(); save(); sent.fail('down')");
    if (I("[S.busy, bar, el['pn-body'].inert, el['pn-cancel'].disabled].join()") !== 'false,false,false,false') fail('open', 'Items stays locked after a save that failed');
    I = page();
    I("del(); asked.onConfirm(); openItem('B'); sent.fail('down')");
    if (I('S.panel.id + did[did.length - 1]') !== 'Asays down') fail('open', 'a delete that failed, another item clicked: ' + I('S.panel.id + did.join("|")'));

    const again = pageFns(srcOf(ITEMS), ['startItems_'], "var S = { loaded: true }, BASE_URL = '', did = [];\n" +
      'var document = { documentElement: { classList: { add: function () {} } } };\nfunction mgeMountWebChrome_() {} function setBreadcrumb_() {}\n' +
      "function reload() { did.push('list'); } function call(fn) { did.push(fn); return { then: function () {} }; }");
    vm.runInContext('startItems_.wired = true; startItems_()', again);
    if (vm.runInContext('did.join()', again) !== 'list,getManageItemsBootstrap') fail('open', 'Items signed in again: ' + vm.runInContext('did.join()', again));

    const vend = cutoff => "[{ name: 'Sysco', mults: [1], cutoffTime: '" + cutoff + "' }, { name: 'Amazon', mults: [1] }]";
    const V = openPage(VENDORS, ['byName', 'draftFrom', 'markDirty', 'guard', 'setDraft', 'openVendor', 'reload', 'removeVendor'],
      'var S = { vendors: ' + vend('09:00') + ', busy: false, dirty: false }, CONTACT = [];\n' +
      'function daysFromMults() {} function byHand() {} function renderAlert() {}');
    V("openVendor('Sysco'); reload(); sent.answer(" + vend('10:00') + ')');
    if (V('S.draft.cutoff + S.dirty') !== '10:00false') fail('open', 'the open vendor under a fresh list: ' + V('S.draft.cutoff'));
    V("S.draft.meName = 'Sysco DC'; markDirty(); reload(); sent.answer(" + vend('11:00') + ')');
    if (V('S.draft.meName') !== 'Sysco DC') fail('open', 'a fresh list went over what was typed in a vendor');
    V('guard(function () {}); asked.onDiscard()');
    if (V('S.draft.meName') !== '') fail('open', 'Don\'t save left the typing in the vendor');
    V("setDraft(draftFrom(byName('Sysco'))); S.busy = true; S.saving = later(); markDirty(); openVendor('Amazon')");
    if (V('S.panel.name') !== 'Sysco') fail('open', 'another vendor opened while a save was out');
    if (!V("el['pn-body'].inert")) fail('open', 'Vendors: the fields stay open while a save is out');
    V('S.busy = false; S.saving.answer()');
    if (V('S.panel.name') !== 'Amazon') fail('open', 'the vendor clicked during a save did not open');
    V("removeVendor(); asked.onConfirm(); openVendor('Sysco')");
    if (!V("el['pn-cancel'].disabled")) fail('open', 'Vendors: Cancel works while a save is out');
    V("sent.fail('down')");
    if (V('S.panel.name + did[did.length - 1]') !== 'Amazonsays down') fail('open', 'a removal that failed, another vendor clicked: ' + V('S.panel.name + did.join("|")'));

    // What waits needs the answer: every save says which one is out.
    for (const file of [ITEMS, VENDORS]) {
      const n = re => (srcOf(file).match(re) || []).length;
      if (n(/S\.busy = true;|setBusy\(true\)/g) !== n(/S\.saving = \w/g)) fail('open', file + ': a save doesn\'t set S.saving');
    }
  } catch (e) { fail('open', 'threw: ' + (e.stack || e)); }

  // ---- wiring ----
  {
    const build = srcOf(BUILD);
    if (!/'areas\.html':\s*\('editor:Areas',/.test(build)) fail('wiring', 'build.py does not publish areas.html from template/editor/Areas.html');
    if (!/'pickpath\.html':\s*\('editor:ShelfToSheet',/.test(build)) fail('wiring', 'build.py does not publish pickpath.html from ShelfToSheet.html');
    if (/'healthcheck\.html'\s*:/.test(build)) fail('wiring', 'build.py still publishes a Health check page');
    let stores = [];
    try { stores = JSON.parse(fs.readFileSync(path.join(ROOT, 'stores.json'), 'utf8')); } catch (e) { fail('wiring', 'stores.json: ' + e.message); }
    // Each published store agrees with itself: a page with no Health check
    // entry publishes no Health check page (build.py never deletes one), and
    // one still on the old build (a canary's fan-out pending) keeps its page.
    for (const s of stores) {
      const page = path.join(ROOT, s.slug, 'index.html');
      if (!fs.existsSync(page)) continue;
      const linked = /data-manage="healthcheck"/.test(fs.readFileSync(page, 'utf8'));
      const published = fs.existsSync(path.join(ROOT, s.slug, 'editor', 'healthcheck.html'));
      if (!linked && published) fail('wiring', s.slug + ' still publishes a Health check page nothing links');
      if (linked && !published) fail('wiring', s.slug + '\'s sidebar links a Health check page it no longer has');
    }

    const app = srcOf(APP);
    if (/data-manage="healthcheck"/.test(app)) fail('wiring', 'the app\'s sidebar still has the Health check');
    const mpText = /const MANAGE_PAGES_ = (\{[^}]*\});/.exec(app);
    const pages = pageFns(app, ['managePageFor_', 'manageQuery_'], 'var MANAGE_PAGES_ = ' + (mpText ? mpText[1] : '{}') + ';');
    const mp = vm.runInContext('MANAGE_PAGES_', pages);
    if (mp.healthcheck || Object.keys(mp).join() !== 'overview,items,vendors,areas,pickpath,history,changes') fail('wiring', 'Manage pages ' + Object.keys(mp).join());
    if (pages.managePageFor_('healthcheck') !== 'overview' || pages.managePageFor_('items') !== 'items') fail('wiring', '#healthcheck does not open the Overview');
    if (pages.manageQuery_('area=__none&t=abc&embed=0&q=Lime') !== '&area=__none&q=Lime') fail('wiring', 'the app passed on ' + pages.manageQuery_('area=__none&t=abc&embed=0&q=Lime'));
    if (pages.manageQuery_('') !== '' || pages.manageQuery_(null) !== '') fail('wiring', 'no filter still added a query');
    if (!/openManage_\(page, query\)/.test(app) || !/const src = 'editor\/' \+ MANAGE_PAGES_\[page\] \+ '\?embed=1' \+ extra;/.test(app)) fail('wiring', 'the app does not pass the filter to the frame');

    if ((app.match(/openManage_\(want, link\[1\]\)/g) || []).length !== 2) fail('wiring', 'an address\'s filter (#items?area=__none) does not reach the page');

    const host = srcOf(HOST);
    if (/healthcheck: 'healthcheck\.html'/.test(host)) fail('wiring', 'host.js still has the Health check page');
    const lp = /const LINK_PARAMS = (\[[^\]]*\]);/.exec(host);
    if (!lp) fail('wiring', 'host.js has no LINK_PARAMS');
    else {
      const h = pageFns(host, ['linkQuery'], 'var LINK_PARAMS = ' + lp[1] + ';');
      const q = h.linkQuery(new URLSearchParams('page=items&view=setup&t=abc&vendor=Sysco'));
      if (q !== 'view=setup&vendor=Sysco') fail('wiring', 'host.js passed on ' + q);
    }
    if (!/SHELL\.open\(want === 'editor' \? 'overview' : want, linkQuery\(params\)\)/.test(host)) fail('wiring', 'host.js does not send a link\'s filter to the app');

    const items = srcOf(ITEMS);
    const I = pageFns(items, ['filterFromLink'], sliceConst(items, 'VIEWS') + "\nvar S = { view: 'active', area: '', q: '' };");
    I.filterFromLink('?view=setup&area=__none&q=Lime');
    if (vm.runInContext('S.view + "|" + S.area + "|" + S.q', I) !== 'setup|__none|Lime') fail('wiring', 'Items opened on ' + vm.runInContext('JSON.stringify(S)', I));
    I.filterFromLink('?view=nonsense');
    if (vm.runInContext('S.view', I) !== 'setup') fail('wiring', 'Items took a view it doesn\'t have');
    if (!/filterFromLink\(location\.search\)/.test(items)) fail('wiring', 'Items never reads the link');

    // Opened again from its own question, a page starts from its whole address
    // (#142); and Save works after the PIN card stopped a save (#139).
    if (!/frame\.contentWindow\.location\.replace\(frame\.src\);/.test(app)) fail('wiring', 'a Manage page opened again starts from /editor/');
    for (const [file, fn] of [[ITEMS, 'startItems_'], [VENDORS, 'startVendors_'], [AREAS, 'startAreas_'], [SHELF, 'startShelf_']]) {
      if (slices(srcOf(file), [fn]).indexOf('S.busy = false;') < 0) fail('wiring', file + ': Save stays off after the PIN card');
      if (file === VENDORS && slices(srcOf(file), [fn]).indexOf('if (S.panel) renderPanelKeep();') < 0) fail('wiring', file + ': the open vendor\'s Save stays drawn off after the PIN card');
      if (file === VENDORS && !/#vd-panel \{ position: fixed; inset: 0; align-self: stretch;/.test(srcOf(file))) fail('wiring', file + ': Save below a narrow window');
    }

    const ov = srcOf(OVERVIEW);
    if (/ovPage\('healthcheck'\)/.test(ov)) fail('wiring', 'the Overview still links the Health check page');
    if (!/CatalogEdit\.healthRows\(OV\.health, setupShowing\)/.test(ov)) fail('wiring', 'the Overview does not build its rows with healthRows');
    for (const [file, call] of [[AREAS, "call('commitStorageAreasDraft', payload)"], [AREAS, "call('getAreasPage')"],
                                [SHELF, "call('commitReorderPickPath', vendor, payload)"], [SHELF, "call('getShelfPage', name)"]]) {
      if (srcOf(file).indexOf(call) < 0) fail('wiring', file + ' does not ' + call);
    }
  }
  return out;
}

let failed = 0;
const main = problems(SRC);
if (main.length) {
  failed++;
  console.log(`FAIL  ${main.length} problem(s):`);
  for (const p of main.slice(0, 20)) console.log('      ' + p);
} else {
  console.log('PASS  areas, shelf, the report\'s numbers, the Overview\'s rows, both drafts saved and read back, the wiring');
}

const CONTROLS = [
  { name: 'an area counts inactive items', scenario: 'areas', file: CE_FILE,
    find: "    const active = new Set(t.items.filter(it => it.active === true && s_(it.id)).map(it => s_(it.id)));",
    replace: "    const active = new Set(t.items.filter(it => s_(it.id)).map(it => s_(it.id)));" },
  { name: 'an item with another area counted as stranded', scenario: 'areas', file: CE_FILE,
    find: '               onlyHere: ids.filter(id => areasOf.get(id).size === 1).length };',
    replace: '               onlyHere: ids.length };' },
  { name: 'the vendor column counts the wrong list', scenario: 'shelf', file: CE_FILE,
    find: '      return { name: name, onList: p.groups.reduce((n, g) => n + g.items.length, 0), notYet: p.unassigned.length };',
    replace: '      return { name: name, onList: p.groups.length, notYet: p.unassigned.length };' },
  { name: 'a row loses its pack', scenario: 'shelf', file: CE_FILE,
    find: "      return { id: x.id, name: x.name, pack: s_(it.pack), lto: (it.lto && ltoName.get(s_(it.lto))) || '' };",
    replace: "      return { id: x.id, name: x.name, pack: '', lto: (it.lto && ltoName.get(s_(it.lto))) || '' };" },
  { name: 'the report\'s names left out', scenario: 'report', file: CE_FILE,
    find: '    const listed = names => ({ count: names.length, names: names });', replace: '    const listed = names => ({ count: names.length, names: [] });' },
  { name: 'the lockout\'s minutes left out', scenario: 'report', file: CE_FILE,
    find: "{ minutes: Math.max(mins, 0) });", replace: "{ minutes: 0 });" },
  { name: 'a passing check becomes a row', scenario: 'rows', file: CE_FILE,
    find: "      if (c.status === 'pass') { if (store) storeOk.push(c.id); continue; }", replace: "      if (c.status === 'pass') { if (store) storeOk.push(c.id); }" },
  { name: 'the setup card does not take its rows', scenario: 'rows', file: CE_FILE,
    find: '      if (setupOpen && SETUP_COVERS.indexOf(c.id) >= 0) continue;', replace: '' },
  { name: 'no area opens the whole Items list', scenario: 'rows', file: CE_FILE,
    find: "      else if (c.id === 'items_area') link = { page: 'items', area: '__none' };", replace: "      else if (c.id === 'items_area') link = { page: 'items' };" },
  { name: 'a deleted area is still sent', scenario: 'drafts', file: AREAS,
    find: '    function arKept(rows) { return rows.filter(function (r) { return !r.deleted; }); }',
    replace: '    function arKept(rows) { return rows.slice(); }' },
  { name: 'a new area sent as a rename', scenario: 'drafts', file: AREAS,
    find: '      return arKept(rows).map(function (r) { return { name: r.name.trim(), origName: r.origName || null }; });',
    replace: '      return arKept(rows).map(function (r) { return { name: r.name.trim(), origName: r.origName || r.name }; });' },
  { name: 'a name taken in another case allowed', scenario: 'drafts', file: AREAS,
    find: "        if (rows[i].name.trim().toLowerCase() === n.toLowerCase()) return", replace: "        if (rows[i].name.trim() === n) return" },
  { name: 'a move down in the same area lands one too far', scenario: 'drafts', file: SHELF,
    find: '        if (at > from.i) at--;', replace: '' },
  { name: 'Shelf to Sheet sends areas out of order', scenario: 'drafts', file: SHELF,
    find: '      var groups = (path.groups || []).slice().sort(function (a, b) { return a.areaOrder - b.areaOrder; });',
    replace: '      var groups = (path.groups || []).slice();' },
  { name: 'an item off its main vendor\'s list loses that vendor', scenario: 'drafts', file: CE_FILE,
    find: '    return main !== low && eligible.some(', replace: '    return eligible.some(' },
  { name: 'the page doesn\'t say Save takes the vendor off a backup', scenario: 'drafts', file: CE_FILE,
    find: 'offListDropsVendor(byId.get(x.id) || {}, v) ? { offDrops: true } : {}', replace: '{}' },
  { name: 'a backup off the list stays on the card', scenario: 'drafts', file: CE_FILE,
    find: '    for (const it of backupOff) it.eligible = it.eligible.filter(', replace: '    for (const it of []) it.eligible = it.eligible.filter(' },
  { name: 'build.py still publishes the old Storage Areas page', scenario: 'wiring', file: BUILD,
    find: "                 'areas.html':    ('editor:Areas', 'Storage areas', 'areas'),",
    replace: "                 'areas.html':    ('StorageAreas', 'Storage Areas', 'areas')," },
  { name: '#healthcheck opens nothing', scenario: 'wiring', file: APP,
    find: "  function managePageFor_(page) { return page === 'healthcheck' ? 'overview' : page; }",
    replace: '  function managePageFor_(page) { return page; }' },
  { name: 'the app passes any query to the page', scenario: 'wiring', file: APP,
    find: "    for (const k of ['view', 'area', 'q', 'open', 'vendor']) { const v = params.get(k); if (v) out.set(k, v); }",
    replace: '    params.forEach(function (v, k) { if (v) out.set(k, v); });' },
  { name: 'the app drops an address\'s filter', scenario: 'wiring', file: APP,
    find: '      if (MANAGE_PAGES_[want]) return openManage_(want, link[1]);', replace: '      if (MANAGE_PAGES_[want]) return openManage_(want);' },
  { name: 'host.js drops the link\'s filter', scenario: 'wiring', file: HOST,
    find: "      SHELL.open(want === 'editor' ? 'overview' : want, linkQuery(params));", replace: "      SHELL.open(want === 'editor' ? 'overview' : want);" },
  { name: 'a Manage page opened again starts from /editor/ (#142)', scenario: 'wiring', file: APP,
    find: 'frame.contentWindow.location.replace(frame.src);', replace: 'frame.contentWindow.location.replace(src);' },
  { name: 'Save stays off after the PIN card (#139)', scenario: 'wiring', file: VENDORS,
    find: '      S.busy = false;   // a save the PIN card stopped never answers\n', replace: '' },
  { name: 'the open vendor is not redrawn after the PIN card (#139)', scenario: 'wiring', file: VENDORS,
    find: '      if (S.panel) renderPanelKeep();   // its Save was drawn off\n', replace: '' },
  { name: 'Storage areas loads over what was typed, after its PIN card (#138)', scenario: 'kept', file: AREAS,
    find: '      if (MGE_LEAVE_GUARD) { renderBar(); return; }', replace: '' },
  { name: 'Shelf to Sheet loads over what was moved, after its PIN card (#138)', scenario: 'kept', file: SHELF,
    find: '      if (MGE_LEAVE_GUARD) { renderBar(); return; }', replace: '' },
  { name: 'Save stays drawn off over what was kept (#138)', scenario: 'kept', file: AREAS,
    find: '      if (MGE_LEAVE_GUARD) { renderBar(); return; }', replace: '      if (MGE_LEAVE_GUARD) return;' },
  { name: 'a page with nothing unsaved is not loaded fresh (#138)', scenario: 'kept', file: SHELF,
    find: '      if (MGE_LEAVE_GUARD) { renderBar(); return; }', replace: '      renderBar(); return;' },
  { name: 'a half-typed rename doesn\'t count as unsaved (#138)', scenario: 'kept', file: AREAS,
    find: "if (e.target.id === 'ar-rename-input') markDirty();", replace: "if (e.target.id === 'ar-rename-input') renderBar();" },
  { name: 'Escape over the import sheet closes the item under it (#138)', scenario: 'kept', file: ITEMS,
    find: ', #mei-ov', replace: '' },
  { name: 'the open item keeps its old values under a fresh list (#144, #154)', scenario: 'open', file: ITEMS,
    find: '      if (it) { S.draft = draftFrom(it); S.base = JSON.stringify(S.draft); }\n', replace: '' },
  { name: 'a fresh list goes over what was typed in the item', scenario: 'open', file: ITEMS,
    find: "S.panel.mode === 'edit' && !S.dirty ? byId", replace: "S.panel.mode === 'edit' ? byId" },
  { name: 'a bulk change doesn\'t ask about the open item (#154)', scenario: 'open', file: ITEMS,
    find: "if (S.panel && S.panel.mode === 'edit') guard(go); else go();", replace: 'go();' },
  { name: 'Don\'t save leaves the typing in the item (#154)', scenario: 'open', file: ITEMS,
    find: 'onDiscard: function () { S.draft = JSON.parse(S.base); ', replace: 'onDiscard: function () { ' },
  { name: 'another item opens while a save is out (#155)', scenario: 'open', file: ITEMS,
    find: '      if (S.busy) { S.saving.then(function (ok) { if (ok !== false || S.dirty) guard(proceed); }); return; }\n', replace: '' },
  { name: 'another vendor opens while a save is out (#155)', scenario: 'open', file: VENDORS,
    find: '      if (S.busy) { S.saving.then(function (ok) { if (ok !== false || S.dirty) guard(proceed); }); return; }\n', replace: '' },
  { name: 'a delete doesn\'t say it is out (#155)', scenario: 'open', file: ITEMS,
    find: "S.saving = call('commitDeleteItem'", replace: "call('commitDeleteItem'" },
  { name: 'a delete that failed is not told over the next item', scenario: 'open', file: ITEMS,
    find: 'if (ok !== false || S.dirty) guard(proceed);', replace: 'guard(proceed);' },
  { name: 'a removal that failed is not told over the next vendor', scenario: 'open', file: VENDORS,
    find: 'if (ok !== false || S.dirty) guard(proceed);', replace: 'guard(proceed);' },
  { name: 'a bulk change goes to what is ticked when a save ends', scenario: 'open', file: ITEMS,
    find: 'start(ids.filter(byId))', replace: 'start(selectedIds())' },
  { name: 'a tick made while a bulk change is out is cleared', scenario: 'open', file: ITEMS,
    find: 'ids.forEach(function (id) { delete S.selected[id]; });', replace: 'S.selected = {};' },
  { name: 'the bulk bar is not redrawn for a save', scenario: 'open', file: ITEMS,
    find: 'S.busy = on; renderBulk();', replace: 'S.busy = on;' },
  { name: 'Cancel works while an item\'s save is out', scenario: 'open', file: ITEMS,
    find: 'if (b) b.disabled = S.busy;', replace: '' },
  { name: 'Cancel works while a vendor\'s save is out', scenario: 'open', file: VENDORS,
    find: 'if (b) b.disabled = S.busy;', replace: '' },
  { name: 'the area that did not save is told only in a panel that\'s gone', scenario: 'open', file: ITEMS,
    find: "            if (warn) toast(T('Saved '", replace: "            if (false) toast(T('Saved '" },
  { name: 'Don\'t save leaves the typing in the vendor', scenario: 'open', file: VENDORS,
    find: 'setDraft(JSON.parse(S.base)); renderPanel(); proceed();', replace: 'S.dirty = false; proceed();' },
  { name: 'an item is typed in while its save is out (#156)', scenario: 'open', file: ITEMS,
    find: 'if (body) body.inert = S.busy;', replace: '' },
  { name: 'a vendor is typed in while its save is out (#156)', scenario: 'open', file: VENDORS,
    find: 'if (body) body.inert = S.busy;', replace: '' },
  { name: 'signed in again, the list waits for the par flags (#144)', scenario: 'open', file: ITEMS,
    find: '      if (S.loaded) reload();', replace: '' },
  { name: 'the open vendor keeps its old values under a fresh list (#144)', scenario: 'open', file: VENDORS,
    find: '          if (v) setDraft(draftFrom(v));\n          renderPanelKeep();', replace: '          renderPanelKeep();' },
  { name: 'a fresh list goes over what was typed in the vendor', scenario: 'open', file: VENDORS,
    find: "S.panel.mode === 'edit' && !S.dirty) {", replace: "S.panel.mode === 'edit') {" },
  { name: 'the vendor panel outgrows a narrow window (#143)', scenario: 'wiring', file: VENDORS,
    find: 'inset: 0; align-self: stretch; z-index: 40;', replace: 'inset: 0; z-index: 40;' },
  { name: 'Items takes any view', scenario: 'wiring', file: ITEMS,
    find: '      if (view && VIEWS.indexOf(view) >= 0) S.view = view;', replace: '      if (view) S.view = view;' }
];
for (const c of CONTROLS) {
  let res;
  try { res = problems(f => (f === c.file ? F.plant(SRC(f), c.find, c.replace) : SRC(f))); } catch (e) {
    failed++; console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`); continue;
  }
  const hits = res.filter(p => p.startsWith('[' + c.scenario + ']')).length;
  if (hits) console.log(`PASS  control "${c.name}" bites (${hits} in "${c.scenario}")`);
  else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite "${c.scenario}"`); }
}
console.log(failed ? 'manage_pages: ' + failed + ' FAILED' : 'manage_pages: ALL PASS');
process.exit(failed ? 1 : 0);
