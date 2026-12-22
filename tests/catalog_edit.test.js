'use strict';
// GATE: the editor's port to Supabase (docs/MOG_OneApp_Spec.md Phases 2 and 4).
// template/editor/catalogEdit.js runs the Sheet editor's server calls over the
// Supabase catalog tables: Manage Items (Items.gs), Manage Vendors
// (Vendors.gs), Storage Areas and Shelf to Sheet (PickPath.gs). This drives it
// side by side with that REAL code on the fake Sheet, from the same
// randomized store:
//   - the tables start as Sync.gs buildCatalogTables_ makes them from that
//     Sheet, and both sides build the same phone catalog (D22's builder)
//   - every step is a random add / edit / promote / assign / delete of an
//     item, a vendor added, imported from a file, updated or removed, the
//     storage areas saved (deletes, renames and swaps, adds, moves) or a
//     vendor's list reordered (valid and not: unknown vendors and items,
//     blank and repeated names, bad pars and cutoffs, unknown areas), or one
//     of the reads. Both sides must give the same answer or
//     the same error, and afterwards the same phone catalog (the pick rows'
//     stored item name aside: the tables look it up, D19) and the same
//     Manage Items screen data
//   - every write undoes exactly (inverseOps), and the same change applied
//     twice is refused as a CONFLICT instead of applying again
//   - removing a vendor is compared with the Sheet's removal plus D23's
//     differences (its pick rows go, it leaves every item's vendors, and the
//     items it supplied stay active with no primary vendor)
//   - an item's new storage area is compared with the Sheet's move run again
//     for each backup's row elsewhere: it moves on every list it's on
//     (AREA_ALL_LISTS, 2026-11-04)
//   - an item's card and its lists stay in step (LISTS_IN_STEP, 2026-12-22): a
//     backup taken off a vendor's list loses that vendor on its card, and an
//     item's first area, or a deleted one, is followed on all its lists
// Planted-defect controls in catalogEdit.js must each be caught.
//
// Run bare: node tests/catalog_edit.test.js [stores]   (default 100)
// A passing run ends with "catalog_edit: ALL PASS".

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const F = require('./fake_apps_script.js');
const { makeStore, mulberry32 } = require('./mog_fixture.js');
const { catalogFromTables } = require('./fake_supabase.js');

const STORES = Number(process.argv[2]) || 100;
const STEPS = 40;
const DIR = path.join(F.REPO, 'apps-script');
const GS = fs.readdirSync(DIR).filter(f => f.endsWith('.gs')).sort();
const CE_FILE = 'template/editor/catalogEdit.js';
const SRC = file => F.source(null, file);
const AREAS = [['Walk-in', 10], ['Dry Storage', 20], ['Freezer', 30], ['Entrance Shelf', 40]];
const clone = x => JSON.parse(JSON.stringify(x));

const SHEET = new vm.Script(GS.map(f => SRC('apps-script/' + f)).join('\n'), { filename: 'all-gs.js' });
const NEW_EXECUTION = new vm.Script('_SB_CONFIG_ = null; _SB_SNAPSHOT_ = null; _SHEET_CACHE_.clear();');

function loadCatalogEdit(text) {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(text, ctx, { filename: CE_FILE });
  return ctx.CatalogEdit;
}

function setCell(rows, r, c, v) {
  while (rows.length < r) rows.push([]);
  (rows[r - 1] = rows[r - 1] || [])[c - 1] = v;
}

// A realistic store the way a well-kept Sheet looks (catalog_parity's heal,
// plus clean cells: Active and Use Multiplier are checkboxes, par a number,
// and some items already have a backup vendor).
function heal(spec, rnd) {
  const vendors = spec.vendors;
  const areas = AREAS.slice(0, 2 + Math.floor(rnd() * 3));
  spec.sheets.VENDOR_TEMPLATE = [['', 'VENDOR TEMPLATE']];   // Add Vendor clones it
  areas.forEach(([n, o], i) => { setCell(spec.sheets.SETUP, i + 2, 8, n); setCell(spec.sheets.SETUP, i + 2, 9, o); });
  const master = spec.sheets.MASTER_ITEMS;
  const seen = new Set();
  const rows = [master[0]];
  const PARS = [1, 2, 3, 0.33, 1.1, 2.2, 4.2, 0.5, 0, 1.75, 10];
  for (const r of master.slice(1)) {
    const id = String(r[0] || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const p = String(r[2] || '').trim().toLowerCase();
    const canon = vendors.find(v => v.toLowerCase() === p) || '';
    r[2] = canon;
    r[6] = PARS[Math.floor(rnd() * PARS.length)];
    r[11] = rnd() < 0.85;
    r[12] = rnd() < 0.8;
    const backup = vendors.length > 1 && rnd() < 0.3 ? vendors.find(v => v !== canon) : '';
    r[14] = [canon, backup].filter(Boolean).join('|');
    rows.push(r);
  }
  spec.sheets.MASTER_ITEMS = rows;

  const setup = spec.sheets.SETUP;
  for (let r = 2; r <= setup.length; r++) for (let c = 11; c <= 16; c++) if (setup[r - 1]) setup[r - 1][c - 1] = '';
  const items = rows.slice(1).map(r => ({ id: r[0], name: String(r[1] || '').trim() }));
  const pick = [];
  const used = new Set();
  const n = items.length && vendors.length ? 1 + Math.floor(rnd() * 35) : 0;
  for (let i = 0; i < n; i++) {
    const v = vendors[Math.floor(rnd() * vendors.length)];
    const it = items[Math.floor(rnd() * items.length)];
    if (used.has(v + '|' + it.id)) continue;
    used.add(v + '|' + it.id);
    const [area, ord] = areas[Math.floor(rnd() * areas.length)];
    pick.push([v, it.id, it.name, area, ord, [10, 20, 30, 15, 40, 25][Math.floor(rnd() * 6)]]);
  }
  pick.forEach((row, i) => row.forEach((val, j) => setCell(setup, i + 2, 11 + j, val)));
  return areas.map(a => a[0]);
}

function makeSide(spec) {
  const side = F.makeContext(spec, {
    console: { log() {}, info() {}, warn() {}, error() {} },   // Items.gs logs every refused area
    LockService: { getDocumentLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {}, hasLock() { return true; } }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'owner@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) }
  }, { advancingClock: true });
  const rule = { requireCheckbox() { return rule; }, setAllowInvalid() { return rule; }, build() { return {}; } };
  side.ctx.SpreadsheetApp.newDataValidation = () => rule;
  SHEET.runInContext(side.ctx);
  vm.runInContext(D23_REMOVE, side.ctx);
  vm.runInContext(AREA_ALL_LISTS, side.ctx);
  vm.runInContext(LISTS_IN_STEP, side.ctx);
  return side;
}
const run = (side, fn) => { NEW_EXECUTION.runInContext(side.ctx); return fn(side.ctx); };

// JSON with every object's keys sorted: a map's key order means nothing to
// a phone (the Sheet lists vendors in SETUP Z order, the tables A to Z).
// Arrays keep their order, which does matter.
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
// The phone catalog, with each pick row's stored item name dropped: the
// Sheet keeps the name the row was written with, the tables look it up. A
// blank par (an imported item's) is 0 to the Sheet's readers and null in the
// tables; phones order nothing either way, and Manage Items' data, compared
// strictly below, shows both blank.
function phoneCatalog(c) {
  const x = clone(c);
  x.pickRows = x.pickRows.map(r => [r[0], r[1], r[3], r[4], r[5]]);
  for (const id of Object.keys(x.items)) if (x.items[id].par === null) x.items[id].par = 0;
  return canon(x);
}
const tablesCatalog = (tables, profile) => catalogFromTables({ tables, profile });

// The Sheet's answer without the Sheet's row numbers.
function plain(v) {
  if (!v || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  const o = clone(v);
  delete o.row; delete o.sheetRow;
  return JSON.stringify(o);
}
// Manage Items' screen data, items in the Sheet's row order (the page sorts
// them, and ties keep this order).
function screen(b) {
  return JSON.stringify({
    items: b.items,
    areas: b.areas,
    vendorTable: b.vendorTable.map(v => [v.name, v.mults]).sort(),
    minOrders: b.minOrders
  });
}

function pickOne(rnd, list) { return list[Math.floor(rnd() * list.length)]; }

// A random server call, as the page would send it (and some it wouldn't).
function randomCall(rnd, tables, areaNames) {
  const vendors = tables.vendors.map(v => v.name);
  const items = tables.items;
  const someVendor = () => {
    const x = rnd();
    if (x < 0.75 && vendors.length) return pickOne(rnd, vendors);
    if (x < 0.85 && vendors.length) return pickOne(rnd, vendors).toLowerCase();
    if (x < 0.93) return 'No Such Vendor';
    return '';
  };
  const someItem = () => (items.length && rnd() < 0.9 ? pickOne(rnd, items).id : 'ITEM-9999');
  const someArea = () => {
    const x = rnd();
    if (x < 0.45) return '';
    if (x < 0.85) return pickOne(rnd, areaNames);
    if (x < 0.92) return 'Nowhere';
    return '  ';
  };
  const eligible = () => vendors.filter(() => rnd() < 0.35).concat(rnd() < 0.1 ? ['Ghost Vendor'] : []);
  const par = () => pickOne(rnd, [1, 2, 0.5, 3.25, 0, 6, 1.5, 'x', NaN]);
  const flag = () => pickOne(rnd, [true, false, 'true', 'false']);
  const k = rnd();
  if (k < 0.22) {
    return ['commitUpsertItem', [{ mode: 'add', name: rnd() < 0.08 ? '' : pickOne(rnd, ['Nori Sheets', 'Lime', '  Tofu  ', 'Item ITEM-003']),
      vendor: someVendor(), eligibleVendors: eligible(), pack: pickOne(rnd, ['CS', 'EA', '']), par: par(),
      useMult: flag(), active: rnd() < 0.85 ? 'true' : 'false', areaName: someArea() }]];
  }
  if (k < 0.5) {
    const it = items.length ? pickOne(rnd, items) : null;
    const p = { mode: 'edit', lookup: rnd() < 0.93 ? someItem() : 'Nobody', name: rnd() < 0.3 ? 'Renamed ' + Math.floor(rnd() * 9) : (it ? it.name : 'X'),
      vendor: rnd() < 0.6 && it && it.primaryVendor ? it.primaryVendor : someVendor(), pack: pickOne(rnd, ['CS', 'EA', 'BAG']), par: par(),
      active: flag(), useMult: flag(), areaName: someArea() };
    if (rnd() < 0.7) p.eligibleVendors = eligible();
    if (rnd() < 0.2) p.notes = 'note ' + Math.floor(rnd() * 9);
    return ['commitUpsertItem', [p]];
  }
  if (k < 0.62) {
    const it = items.length ? pickOne(rnd, items) : null;
    const v = it && it.eligible.length && rnd() < 0.6 ? pickOne(rnd, it.eligible) : someVendor();
    return ['commitSwitchActiveVendor', [someItem(), v]];
  }
  if (k < 0.72) return ['commitSetVendorItems', [someVendor(), items.filter(() => rnd() < 0.3).map(i => i.id).concat(rnd() < 0.1 ? ['ITEM-9999'] : [])]];
  if (k < 0.8) return ['commitDeleteItem', [rnd() < 0.9 ? someItem() : '']];
  if (k < 0.88) return ['getItemForEdit', [someItem()]];
  if (k < 0.94) return ['getUnassignedActiveItems', []];
  return ['getManageItemsBootstrap', []];
}

// ---- Manage Vendors, Storage Areas, Shelf to Sheet (Phase 4) ----

const q = s => '"' + String(s).replace(/"/g, '""') + '"';
function shuffle(rnd, list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const someMults = rnd => (rnd() < 0.08 ? [1, 0, 1] : Array.from({ length: 7 }, () => pickOne(rnd, [0, 1, 2, 3, 0.5, '2', ''])));
const someCutoff = rnd => pickOne(rnd, ['', null, '10:00', '9:30 am', '2:15 PM', '12:00 am', '7:05', 'soon', '25:00']);
// The Storage Areas page's save: every area as { name, origName }, after
// random deletes, renames (swaps too), adds and moves, and now and then a list
// the server refuses.
function someDraft(rnd, tables) {
  let list = tables.areas.slice().sort((a, b) => a.ord - b.ord).map(a => ({ name: a.name, origName: a.name }));
  if (rnd() < 0.04) return [[{ name: '  ', origName: null }]];
  list = list.filter(() => rnd() < 0.85);
  for (const e of list) if (rnd() < 0.2) e.name = pickOne(rnd, ['Back Room', 'Cooler', 'Dry Shelf', 'Prep', 'Walk-in', 'Freezer']);
  if (list.length >= 2 && rnd() < 0.2) { const a = list[0].name; list[0].name = list[1].name; list[1].name = a; }
  if (rnd() < 0.4) list.push({ name: pickOne(rnd, ['Front Counter', 'Back Room', 'Basement', 'Walk-in', 'Dry Storage']), origName: null });
  if (rnd() < 0.5) list = shuffle(rnd, list);
  if (rnd() < 0.04 && list.length) list.push(clone(list[0]));
  if (rnd() < 0.04) list.push({ name: 'Ghost', origName: 'Nowhere' });
  return [list];
}
// Shelf to Sheet's save: the vendor's list as the page builds it from what it
// read (groups in order, each { id, name, area }), after moves between areas,
// reorders and items sent back to Unassigned or brought in from it.
function someReorder(rnd, CE, tables) {
  const vendors = tables.vendors.map(v => v.name);
  if (!vendors.length) return ['commitReorderPickPath', ['', []]];
  const vendor = pickOne(rnd, vendors);
  const data = CE.call(tables, 'getPickPathForSidebar', [vendor]).result;
  const areas = data.groups.map(g => g.area);
  const groups = data.groups.map(g => ({ area: g.area, items: g.items.filter(() => rnd() < 0.9) }));
  if (areas.length) {
    for (const it of data.unassigned) if (rnd() < 0.4) pickOne(rnd, groups).items.push(it);
    for (const g of groups) if (g.items.length > 1 && rnd() < 0.5) g.items = shuffle(rnd, g.items);
    if (groups.length > 1 && rnd() < 0.4) { const from = pickOne(rnd, groups); if (from.items.length) pickOne(rnd, groups).items.push(from.items.pop()); }
  }
  const payload = [];
  for (const g of groups) for (const it of g.items) payload.push({ id: it.id, name: it.name, area: g.area });
  return ['commitReorderPickPath', [rnd() < 0.05 ? '' : vendor, payload]];
}
function randomToolCall(rnd, CE, tables) {
  const vendors = tables.vendors.map(v => v.name);
  const someVendor = () => (vendors.length && rnd() < 0.8 ? (rnd() < 0.85 ? pickOne(rnd, vendors) : pickOne(rnd, vendors).toLowerCase())
                                                           : pickOne(rnd, ['No Such Vendor', '']));
  const k = rnd();
  if (k < 0.16) {
    const name = rnd() < 0.15 && vendors.length ? pickOne(rnd, vendors).toUpperCase() : pickOne(rnd, ['Restaurant Depot', 'Costco', '  Jetro  ', 'H Mart', '']);
    return ['commitAddVendor', [name, someMults(rnd), someCutoff(rnd)]];
  }
  if (k < 0.42) return ['commitUpdateVendorMultsAndCutoff', [someVendor(), someMults(rnd), someCutoff(rnd)]];
  if (k < 0.5) return ['commitRemoveVendor', [someVendor()]];
  if (k < 0.7) return ['commitStorageAreasDraft', someDraft(rnd, tables)];
  if (k < 0.88) return someReorder(rnd, CE, tables);
  if (k < 0.92) return ['getVendorTableData', []];
  if (k < 0.95) return ['getStorageAreaList', []];
  return ['getPickPathForSidebar', [someVendor()]];
}

// An item's new storage area moves it on every list it's on (2026-11-04,
// catalogEdit.js moveItemToArea): the Sheet moves only the main vendor's
// row, so its own commitPickPathAreaAssignment_ runs again for each backup
// whose row is elsewhere. commitUpsertItem_ calls it by name, so it picks
// this up.
const AREA_ALL_LISTS = `
var __assignAreaOneList = commitPickPathAreaAssignment_;
commitPickPathAreaAssignment_ = function (itemId, vendor, areaName, opts) {
  var out = __assignAreaOneList(itemId, vendor, areaName, opts);
  var id = String(itemId || '').trim(), vLow = String(vendor).trim().toLowerCase();
  var others = readPickDb_(getSheet_(SHEET_SETUP)).filter(function (r) {
    return String(r[1] || '').trim() === id && String(r[0] || '').trim().toLowerCase() !== vLow && String(r[3] || '').trim() !== areaName;
  }).map(function (r) { return String(r[0] || '').trim(); });
  for (var i = 0; i < others.length; i++) __assignAreaOneList(id, others[i], areaName, opts);
  return out;
};`;

// The two saves that change lists without the item panel, with what the owner
// added on 2026-12-22 (the Sheet left the card as it was, and the item's next
// save rebuilt its lists from it). Shelf to Sheet: a backup taken off the list
// loses that vendor on its card, unless it's the only one; an item getting its
// first area goes on its other vendors' lists too, by the Sheet's own
// syncItemEligiblePickRows_. Storage areas: an item that loses a row with a
// deleted area is synced the same way.
const LISTS_IN_STEP = `
function __itemsForStep() {
  var m = getSheet_(SHEET_MASTER), n = m.getLastRow() - 1, t = function (x) { return String(x || '').trim(); };
  return (n > 0 ? m.getRange(2, 1, n, COL.ELIGIBLE_VENDORS).getValues() : []).map(function (r) {
    return { id: t(r[COL.ID - 1]), name: t(r[COL.NAME - 1]), main: t(r[COL.VENDOR - 1]).toLowerCase(), active: r[COL.ACTIVE - 1] === true,
             eligible: t(r[COL.ELIGIBLE_VENDORS - 1]).split('|').map(t).filter(Boolean) };
  });
}
function __pickRowsNow() {
  return readPickDb_(getSheet_(SHEET_SETUP)).map(function (r) {
    return { vendor: String(r[0] || '').trim().toLowerCase(), id: String(r[1] || '').trim(), area: String(r[3] || '').trim() };
  });
}
function __syncActive(items, ids) {
  items.forEach(function (it) { if (it.active && ids[it.id]) syncItemEligiblePickRows_(it.id); });
}
function __reorderInStep(vendor, payload) {
  var low = String(vendor || '').toLowerCase(), items = __itemsForStep(), before = __pickRowsNow();
  var out = commitReorderPickPath_(vendor, payload);
  var on = {}, first = {}, was = {}, off = [];
  payload.forEach(function (x) { if (x.id && x.area) { on[x.id] = 1; first[x.id] = 1; } });
  before.forEach(function (r) { if (r.area) { delete first[r.id]; if (r.vendor === low) was[r.id] = 1; } });
  items.forEach(function (it, i) {
    var left = it.eligible.filter(function (v) { return v.toLowerCase() !== low; });
    if (!was[it.id] || on[it.id] || it.main === low || left.length === it.eligible.length || (!it.main && !left.length)) return;
    getSheet_(SHEET_MASTER).getRange(i + 2, COL.ELIGIBLE_VENDORS, 1, 1).setValues([[left.join('|')]]);
    off.push(it.name);
  });
  if (off.length) out.backupOff = off;
  __syncActive(items, first);
  return out;
}
function __areasInStep(finalList) {
  var before = __pickRowsNow();
  var out = commitStorageAreasDraft_(finalList);
  var still = {}, lost = {};
  __pickRowsNow().forEach(function (r) { still[r.vendor + '|' + r.id] = 1; });
  before.forEach(function (r) { if (!still[r.vendor + '|' + r.id]) lost[r.id] = 1; });
  __syncActive(__itemsForStep(), lost);
  return out;
}`;

// The Sheet's vendor removal with D23's differences applied: the vendor's pick
// rows go, it leaves every item's vendors, and items it supplied keep their
// active flag with no primary vendor (the Sheet deactivates them).
const D23_REMOVE = `
function __removeVendorD23(vendorName) {
  var m = getSheet_(SHEET_MASTER), n = m.getLastRow() - 1;
  var actives = n > 0 ? m.getRange(2, COL.ACTIVE, n, 1).getValues() : [];
  var out = commitRemoveVendor_(vendorName);
  var low = String(vendorName || '').trim().toLowerCase();
  var setup = getSheet_(SHEET_SETUP);
  writePickDb_(setup, readPickDb_(setup).filter(function (r) { return String(r[0] || '').trim().toLowerCase() !== low; }));
  if (n > 0) {
    m.getRange(2, COL.ACTIVE, n, 1).setValues(actives);
    m.getRange(2, COL.VENDOR, n, 1).setValues(m.getRange(2, COL.VENDOR, n, 1).getValues().map(function (r) {
      return [String(r[0] || '').trim().toLowerCase() === low ? '' : r[0]];
    }));
    m.getRange(2, COL.ELIGIBLE_VENDORS, n, 1).setValues(m.getRange(2, COL.ELIGIBLE_VENDORS, n, 1).getValues().map(function (r) {
      return [String(r[0] || '').split('|').filter(function (x) { return x.trim() && x.trim().toLowerCase() !== low; }).join('|')];
    }));
  }
  return out;
}`;

// Answers compared without what is meant to differ: the vendor table in A-Z
// order (the Sheet lists SETUP Z order), and a pick list's item names (the
// Sheet shows the name its row was written with, the tables the item's own).
function answer(fn, v) {
  if (fn === 'getVendorTableData' && Array.isArray(v)) return plain(v.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)));
  if (fn === 'getPickPathForSidebar' && v && v.groups) {
    const x = clone(v);
    x.groups.forEach(g => { g.items = g.items.map(it => it.id); });
    return plain(x);
  }
  return plain(v);
}

const SHEET_FN = { commitUpsertItem: 'commitUpsertItem_', commitSwitchActiveVendor: 'commitSwitchActiveVendor_',
  commitSetVendorItems: 'commitSetVendorItems_', commitDeleteItem: 'commitDeleteItem_', getItemForEdit: 'getItemForEdit_',
  getUnassignedActiveItems: 'getUnassignedActiveItems_', getManageItemsBootstrap: 'getManageItemsBootstrap_',
  commitAddVendor: 'commitAddVendor_',
  commitUpdateVendorMultsAndCutoff: 'commitUpdateVendorMultsAndCutoff_', commitRemoveVendor: '__removeVendorD23',
  commitStorageAreasDraft: '__areasInStep', commitReorderPickPath: '__reorderInStep',
  getVendorTableData: 'getVendorTableData_compute_', getStorageAreaList: 'getStorageAreaList_compute_',
  getPickPathForSidebar: 'getPickPathForSidebar_compute_' };

function runSuite(ceText, stores) {
  const CE = loadCatalogEdit(ceText);
  const failures = [];
  const stats = { stores: 0, steps: 0, writes: 0, errors: 0, undos: 0, conflicts: 0, adds: 0, shifts: 0, renames: 0, offCard: 0, tools: {} };
  const fail = (seed, what) => failures.push('seed ' + seed + ': ' + what);

  for (let seed = 1; seed <= stores && failures.length < 20; seed++) {
    const rnd = mulberry32(seed * 6151);
    let side, tables, profile;
    try {
      const spec = makeStore(seed, { realistic: true });
      const areaNames = heal(spec, rnd);
      side = makeSide(spec);
      const built = run(side, c => c.buildCatalogTables_());
      if (built.notes.length) { fail(seed, 'the healed Sheet needed cleanup: ' + built.notes[0].detail); continue; }
      ({ profile } = built.tables);
      tables = { vendors: built.tables.vendors, areas: built.tables.areas, items: built.tables.items, pickRows: built.tables.pickRows };
      tables = JSON.parse(JSON.stringify(tables, (k, v) => (k === 'seq' ? Number(v) : v)));
      if (phoneCatalog(run(side, c => c.buildCatalogPayload_())) !== phoneCatalog(tablesCatalog(tables, profile))) {
        fail(seed, 'the tables and the Sheet start out different'); continue;
      }
      stats.stores++;

      for (let step = 0; step < STEPS; step++) {
        const [fn, args] = rnd() < 0.45 ? randomToolCall(rnd, CE, tables) : randomCall(rnd, tables, areaNames);
        const tag = 'step ' + step + ' ' + fn + ' ' + JSON.stringify(args).slice(0, 140);
        stats.steps++;
        let want, wantErr = null, got, gotErr = null, out = null;
        try { want = run(side, c => c[SHEET_FN[fn]].apply(null, clone(args))); } catch (e) { wantErr = e.message; }
        try { out = CE.call(tables, fn, clone(args)); got = out.result; } catch (e) { gotErr = e.message; }
        if (wantErr !== gotErr) { fail(seed, tag + ': error ' + JSON.stringify(gotErr) + ', the Sheet ' + JSON.stringify(wantErr)); break; }
        if (wantErr) { stats.errors++; continue; }
        if (fn === 'getManageItemsBootstrap') {
          if (screen(got) !== screen(want)) { fail(seed, tag + ': Manage Items data differs'); break; }
          continue;
        }
        if (answer(fn, got) !== answer(fn, want)) { fail(seed, tag + ': answer ' + answer(fn, got) + ', the Sheet ' + answer(fn, want)); break; }
        if (!out.ops) continue;

        // A write: apply it, then compare what phones and Manage Items see.
        stats.writes++;
        if (out.ops.some(op => op.shift)) stats.shifts++;
        if (out.ops.some(op => op.rename)) stats.renames++;
        if (out.ops.length) stats.tools[fn] = (stats.tools[fn] || 0) + 1;
        if (fn === 'commitUpsertItem' && args[0].mode === 'add') stats.adds++;
        if (got.backupOff) stats.offCard++;
        const before = tables;
        tables = CE.applyOps(tables, out.ops);
        const sheetCat = phoneCatalog(run(side, c => c.buildCatalogPayload_()));
        const tablesCat = phoneCatalog(tablesCatalog(tables, profile));
        if (sheetCat !== tablesCat) {
          fail(seed, tag + ': phones would see a different catalog (' + F.deepDiff(JSON.parse(tablesCat), JSON.parse(sheetCat)) + ', tables vs Sheet)');
          break;
        }
        const sheetScreen = screen(run(side, c => c.getManageItemsBootstrap_()));
        if (sheetScreen !== screen(CE.call(tables, 'getManageItemsBootstrap', []).result)) { fail(seed, tag + ': Manage Items data differs after the write'); break; }
        if (out.ops.length && !out.label) fail(seed, tag + ': a change with no description');

        // Undo gives back exactly what was there.
        if (out.ops.length) {
          const undone = CE.applyOps(tables, CE.inverseOps(out.ops));
          if (phoneCatalog(tablesCatalog(undone, profile)) !== phoneCatalog(tablesCatalog(before, profile)) ||
              screen(CE.call(undone, 'getManageItemsBootstrap', []).result) !== screen(CE.call(before, 'getManageItemsBootstrap', []).result)) {
            fail(seed, tag + ': undo does not give back the catalog before');
            break;
          }
          stats.undos++;
        }
        // The same change twice: refused, not applied again.
        if (out.ops.some(op => !op.shift && (op.before === null || op.after === null))) {
          let refused = false;
          try { CE.applyOps(tables, out.ops); } catch (e) { refused = /^CONFLICT/.test(e.message); }
          if (!refused) { fail(seed, tag + ': the same change applied twice'); break; }
          stats.conflicts++;
        }
      }
    } catch (e) { fail(seed, 'crashed: ' + e.stack); }
  }
  return { failures, stats };
}

const CONTROLS = [
  { name: 'a new area moves only the main vendor\'s row',
    find: '    for (const v of others) assignArea(w, id, v, areaName, opts);\n', replace: '' },
  { name: 'a promoted item drops its old primary',
    find: '      eligibleList.push(oldPrimary);', replace: '' },
  { name: 'a new item goes at the end instead of after its vendor',
    find: '    return after + 1;\n', replace: '    return w.items.reduce((m, it) => Math.max(m, it.seq), 0) + 1;\n' },
  { name: 'an inactive item stays on its vendors\' lists',
    find: '    if (!active) w.pickRows = w.pickRows.filter(r => s_(r.id) !== existing.id);', replace: '' },
  { name: 'a new pick row lands at the top of its area',
    find: "    w.pickRows.push({ vendor: String(vendor).trim(), id: id, area: areaName, shelfOrder: maxShelf + 10, seq: nextPickSeq(w) });",
    replace: "    w.pickRows.push({ vendor: String(vendor).trim(), id: id, area: areaName, shelfOrder: 0, seq: nextPickSeq(w) });" },
  { name: 'promoting to a vendor that is not eligible',
    find: "    if (eligible.map(v => v.toLowerCase()).indexOf(newVendor.toLowerCase()) === -1) {",
    replace: "    if (false) {" },
  { name: 'the assign tab leaves the eligible list as it was',
    find: '      if (want && !hasElig) {', replace: '      if (false) {' },
  { name: 'undo leaves the deleted rows deleted',
    find: '    return ops.filter(op => !op.shift).slice().reverse()',
    replace: '    return ops.filter(op => !op.shift && op.after !== null).slice().reverse()' },
  { name: 'a removed vendor stays on its items',
    find: '      if (eligible.length !== (it.eligible || []).length) it.eligible = eligible;', replace: '' },
  { name: 'a renamed area leaves its pick rows behind',
    find: '    for (const r of t.pickRows) if (r.area === from) r.area = to;', replace: '' },
  { name: 'a deleted area keeps its pick rows',
    find: '    w.pickRows = w.pickRows.filter(r => !doomed.has(s_(r.area).toLowerCase()));', replace: '' },
  { name: 'the areas keep their old order',
    find: '      if (a) a.ord = (i + 1) * 10;', replace: '      if (a) a.ord = a.ord;' },
  { name: 'shelf numbers run on across areas',
    find: '      const count = (counters.get(x.area) || 0) + 1;', replace: '      const count = payload.indexOf(x) + 1;' },
  { name: 'a backup taken off a list keeps the vendor on its card',
    find: '    for (const it of backupOff) it.eligible = it.eligible.filter(v => s_(v).toLowerCase() !== canon.toLowerCase());\n', replace: '' },
  { name: 'an item loses its only vendor off that vendor\'s list',
    find: '=== low) && (!!main || eligible.length > 1);', replace: '=== low);' },
  { name: 'an item\'s first area stays on one list',
    find: '    syncRowsOf(w, placed);\n', replace: '' },
  { name: 'a deleted area takes the item off that vendor\'s list for good',
    find: '    syncRowsOf(w, lost);\n', replace: '' },
  { name: 'an updated cutoff is stored as typed',
    find: '    v.cutoff = cutoffNorm;', replace: '    v.cutoff = cutoffTime || null;' },
  { name: 'a swap renames without a temporary name',
    find: '    const viaTemp = pairs.filter(p => p.from.toLowerCase() !== p.to.toLowerCase() && taken.has(p.to.toLowerCase()));',
    replace: '    const viaTemp = [];' },
  { name: 'a change applied twice is not refused',
    find: "        if (i >= 0) throw new Error('CONFLICT: ' + op.t + ' ' + op.key + ' already exists');", replace: '' }
];

const NL = SRC(CE_FILE).indexOf('\r\n') >= 0 ? '\r\n' : '\n';
const live = runSuite(SRC(CE_FILE), STORES);
const s = live.stats;
console.log(`catalog_edit: ${s.stores} stores, ${s.steps} steps, ${s.writes} writes (${s.adds} adds, ${s.shifts} with rows moved down, ` +
            `${s.renames} with areas renamed), ${s.errors} refused alike, ${s.undos} undone, ${s.conflicts} repeats refused`);
console.log('              writes by call: ' + Object.keys(s.tools).sort().map(k => k + ' ' + s.tools[k]).join(', '));
const WRITE_CALLS = ['commitUpsertItem', 'commitSwitchActiveVendor', 'commitSetVendorItems', 'commitDeleteItem', 'commitAddVendor',
  'commitUpdateVendorMultsAndCutoff', 'commitRemoveVendor', 'commitStorageAreasDraft', 'commitReorderPickPath'];
let failed = 0;
if (live.failures.length) {
  failed++;
  console.log(`FAIL  ${live.failures.length} difference(s) from the Sheet:`);
  for (const f of live.failures.slice(0, 10)) console.log('      ' + f);
} else if (!s.adds || !s.shifts || !s.undos || !s.conflicts || !s.errors || !s.renames || !s.offCard || WRITE_CALLS.some(k => !s.tools[k])) {
  failed++;
  console.log('FAIL  a case was never exercised');
} else {
  console.log('PASS  catalogEdit.js answers, refuses and changes the catalog exactly as the Sheet does (D23 aside), and every change undoes');
}
for (const c of CONTROLS) {
  let r;
  try {
    r = runSuite(F.plant(SRC(CE_FILE), c.find.replace(/\n/g, NL), c.replace.replace(/\n/g, NL)), Math.min(STORES, 40));
  } catch (e) { failed++; console.log(`FAIL  control "${c.name}" crashed: ${e.message}`); continue; }
  if (r.failures.length) console.log(`PASS  control "${c.name}" bites (${r.failures.length})`);
  else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite`); }
}
console.log(failed ? `catalog_edit: ${failed} FAILED` : 'catalog_edit: ALL PASS');
process.exit(failed ? 1 : 0);
