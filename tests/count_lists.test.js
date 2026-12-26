'use strict';
// GATE: the phone's count lists (template/index.html listSplit_, 2026-11-03,
// 2026-11-10). Each item is listed on one vendor only, so counting every
// vendor counts it once: on its main vendor's list, or (no main vendor, or a
// main vendor whose list doesn't have it) on the first of its lists in the
// store's vendor order. When that list isn't ordered today, every list of it
// that is ordered today shows it, and whichever counts it keeps it: an item
// counted on another list ordered today (this phone's unsaved counts too)
// moves to the bottom of this one, read-only, under "Counted on X's list
// today" (X the first such list in vendor order), its main vendor's list
// included. A backup row still shows when it was added to that list for
// today, has a count there today, or is kept on this phone for the day
// (bkKept_). On random stores with real stores' drift (rows on a dropped
// vendor, a main vendor's row missing, no main vendor, inactive items still
// listed, vendors not ordered today), with the real OrderMath.gs building
// each vendor's items:
//   - every vendor ordered today: with no counts or adds, every item is on
//     exactly one list (none on two, none lost)
//   - some vendors not ordered today: an item whose list isn't ordered today
//     shows on every list of it that is; none is lost
//   - with counts, drafts and adds: each list's rows and its bottom section
//     are exactly the rule's, a counted row always shows, nothing is in both
//   - a kept row shows that day only, unless it's counted on another list
//   - the line under a row names the item's other lists, and its main vendor
//     when that isn't this list
//   - without this phone's copy of the day (Apps Script): the main vendor's
//     list only, or every list for an item with none; no bottom section
//   - the Today card's number (shownCountFor_) is the count screen's
//   - the bottom section: one header per list, the count shown, no count box
//   - Emergency Override: every vendor is ordered today
//   - the backup section (2026-12-02): every row a list neither counts nor
//     shows at the bottom is in it, under its main vendor, with Order here,
//     or with the count it has on another list today instead; Order here
//     keeps it on the list with a "Backup today" badge; a backup counted or
//     kept here while its main vendor is ordered too has that badge, and no
//     other row does (a main vendor's day off is unchanged); "Add an item"
//     no longer offers this vendor's backups
// The backup section and the badge came with app v0.37.0.
// Each has a planted-defect control.
//
// Run bare: node tests/count_lists.test.js
// A passing run ends with "count_lists: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const TEMPLATE = 'template/index.html';
const ORDER_MATH = 'apps-script/OrderMath.gs';
const SRC = file => F.source(null, file);
const STORES = 300;
const VENDORS = ['Sysco', 'B&T', 'Amazon', 'Chef Center', "Murray's Chicken", 'Elpis', 'TNY Warehouse'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CYCLE = '2026-11-03';
const TODAY = 'Tue';

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// The real list code, lifted out with slices(), next to the real OrderMath.gs.
// The page's module-level lets and its Map are plain globals here; this
// phone's unsaved counts (loadDraft) come from ctx.drafts.
const STRINGS = {
  elseCounted: "Counted on {v}'s list today",
  bkSecTitle: 'Usually from {v} · {n}',
  bkSecHelp: "{v} is ordered today too. Tap Order here only for what {v} can't send: the item moves up into this list and is ordered from {here}.",
  bkOnList: "on {v}'s list",
  bkOrderHere: 'Order here'
};
function load(html) {
  const ctx = {
    direct: { catalog: null },
    itemListsCat_: null, itemListsMap_: null, bkKeptByList_: new Map(),
    drafts: new Map(),
    cycle: CYCLE,
    t: k => (Object.prototype.hasOwnProperty.call(STRINGS, k) ? STRINGS[k] : k),
    escapeHtml: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  };
  ctx.directCycleDate_ = () => ctx.cycle;
  ctx.loadDraft = (dateStr, vendor) => ctx.drafts.get(dateStr + '|' + vendor) || {};
  vm.createContext(ctx);
  vm.runInContext(SRC(ORDER_MATH), ctx, { filename: 'orderMath.js' });
  vm.runInContext(slices(html, ['shownItems_', 'listSplit_', 'listDay_', 'elsewhereHtml_', 'elseSig_', 'fmtQty_',
                                'itemLists_', 'mainVendor_', 'homeList_', 'bkKept_', 'backupLineFor_', 'shownCountFor_',
                                'backupSectionHtml_', 'bkSig_']), ctx);
  return ctx;
}

// A random store as the phone's catalog has it. bare: no counts, no drafts,
// no adds. offRate: the chance each vendor isn't ordered today (one always is).
function makeStore(seed, bare, offRate) {
  const rnd = mulberry32(seed * 7919 + 1);
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = a => a[Math.floor(rnd() * a.length)];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const vendorList = shuffle(VENDORS.slice()).slice(0, int(2, VENDORS.length));
  const items = {}, rows = [];
  const n = int(1, 24);
  for (let i = 0; i < n; i++) {
    const id = 'ITEM-' + String(i + 1).padStart(3, '0');
    const r = rnd();
    let main = r < 0.12 ? null : (r < 0.18 ? 'Dropped Vendor' : pick(vendorList));
    if (main && main !== 'Dropped Vendor' && rnd() < 0.05) main = main.toLowerCase();
    items[id] = { name: 'Item ' + (i + 1), pack: 'EA', par: int(0, 8), useMult: rnd() < 0.8, primaryVendor: main, active: rnd() < 0.9 };
    const on = new Set();
    if (main && rnd() < 0.85) on.add(main === 'Dropped Vendor' ? main : vendorList.find(v => v.toLowerCase() === main.toLowerCase()));
    for (const v of vendorList) if (rnd() < 0.3) on.add(v);
    if (rnd() < 0.08) on.add('Dropped Vendor');
    for (const v of on) rows.push([v, id, items[id].name, 'Area ' + int(1, 3), int(1, 3), int(1, 40)]);
  }
  shuffle(rows);   // pick-row order is never the vendor order
  const mults = {};
  const keepOn = pick(vendorList);
  for (const v of vendorList) {
    mults[v] = Object.fromEntries(DAYS.map(d => [d, 1]));
    if (v !== keepOn && rnd() < (offRate || 0)) mults[v][TODAY] = 0;
  }
  const counts = [], adds = [], drafts = {};
  if (!bare) {
    for (const r of rows) if (vendorList.includes(r[0]) && rnd() < 0.15) counts.push({ vendor: r[0], id: r[1], onHand: int(0, 9) });
    // A count left on a list that no longer has the item (moved off it today).
    for (const id of Object.keys(items)) {
      const v = pick(vendorList);
      if (rnd() < 0.15 && !rows.some(r => r[0] === v && r[1] === id)) counts.push({ vendor: v, id, onHand: int(0, 9) });
    }
    for (const id of Object.keys(items)) {
      if (!items[id].active || rnd() >= 0.08) continue;
      const v = pick(vendorList);
      if (!rows.some(r => r[0] === v && r[1] === id)) adds.push([v, id]);
    }
    for (const v of vendorList) {
      if (rnd() >= 0.2) continue;
      const d = {};
      for (const r of rows) if (r[0] === v && rnd() < 0.3) d[r[1]] = rnd() < 0.25 ? null : int(0, 9);
      drafts[v] = d;
    }
  }
  return {
    catalog: { location: 'Test', vendorList, vendorMults: mults, cutoffs: {}, items, pickRows: rows, itemCounts: {}, backupCounts: {} },
    state: { cycleDate: CYCLE, dayOfWeek: TODAY, emergencyOverride: false, vendorPicks: {}, todaysLog: [], todayEdits: { pars: {}, adds } },
    counts,
    drafts
  };
}

// The rule, written out plainly: an item's lists are the store's vendors whose
// list has it, in vendor order; its home is its main vendor's when that list
// has it, else the first of its lists.
function listsOf(snap, id) {
  const has = new Set(snap.catalog.pickRows.filter(r => String(r[1]) === id).map(r => String(r[0]).toLowerCase()));
  return snap.catalog.vendorList.filter(v => has.has(v.toLowerCase()));
}
function homeOf(snap, id) {
  const lists = listsOf(snap, id);
  const main = snap.catalog.items[id].primaryVendor;
  return (main && lists.find(v => v.toLowerCase() === main.toLowerCase())) || lists[0] || main || null;
}
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const blank = v => v === null || v === undefined || v === '';
const counted = it => !blank(it.onHand);
const idsOf = list => list.map(i => i.id).join(',');
function orderedToday(snap, v) {
  if (snap.state.emergencyOverride) return snap.catalog.vendorList.some(x => same(x, v));
  const name = snap.catalog.vendorList.find(x => same(x, v));
  return !!name && Number(snap.catalog.vendorMults[name][TODAY]) > 0;
}
// The first list other than v, ordered today, that has the item (today's
// adds included) and has it counted: this phone's draft for that list over
// the saved count.
function hasItem(snap, u, id) {
  return snap.catalog.pickRows.some(r => same(r[0], u) && String(r[1]) === id) ||
    snap.state.todayEdits.adds.some(a => same(a[0], u) && a[1] === id && snap.catalog.items[id] && snap.catalog.items[id].active === true);
}
function countedOnOf(snap, id, v) {
  for (const u of snap.catalog.vendorList) {
    if (same(u, v) || !orderedToday(snap, u) || !hasItem(snap, u, id)) continue;
    const d = (snap.drafts || {})[u] || {};
    let val;
    if (Object.prototype.hasOwnProperty.call(d, id)) val = d[id];
    else { const c = snap.counts.find(x => same(x.vendor, u) && x.id === id); val = c ? c.onHand : null; }
    if (!blank(val)) return { vendor: u, onHand: val };
  }
  return null;
}
function expectSplit(snap, v, items, kept) {
  const shown = [], elsewhere = [];
  for (const it of items) {
    if (counted(it)) { shown.push(it); continue; }
    const home = homeOf(snap, it.id);
    const belongs = it.todayOnly || (kept && kept.has(it.id)) || home === null || same(home, v) || !orderedToday(snap, home);
    if (!belongs) continue;
    const other = countedOnOf(snap, it.id, v);
    if (other) elsewhere.push({ id: it.id, vendor: other.vendor, onHand: other.onHand });
    else shown.push(it);
  }
  return { shown, elsewhere };
}
const elseOf = list => list.map(e => (e.id || e.item.id) + '@' + e.vendor + '=' + e.onHand).join(',');

function problems(html) {
  const out = [];
  const bad = (what, detail) => { if (out.length < 6) out.push(what + (detail ? ' (' + detail + ')' : '')); };
  let ctx;
  try { ctx = load(html); } catch (e) { return ['the list code did not load: ' + e.message]; }
  // "Add an item" is for items this vendor doesn't carry: its backups are on
  // the count screen (backupSectionHtml_), never in the sheet (2026-12-02).
  if (/showBackupHere_|data-backup|backups/.test(slices(html, ['openAddItemSheet_']))) bad('"Add an item" offers this vendor\'s backups again');
  // This phone holds the day (Supabase), or doesn't (Apps Script: no catalog).
  const use = (snap, withDay) => {
    ctx.direct = withDay ? { mode: 'direct', snap: snap, catalog: snap.catalog } : { mode: 'exec', catalog: null };
    ctx.drafts = new Map(Object.keys((withDay && snap.drafts) || {}).map(v => [CYCLE + '|' + v, snap.drafts[v]]));
  };
  const listFor = (snap, v) => {
    const items = ctx.vendorItemsFromSnapshot_(ctx.orderInputsFromSnapshot_(snap), v).items;
    const split = ctx.listSplit_({ vendor: v, items });
    return { items, shown: split.shown, elsewhere: split.elsewhere, backups: split.backups, away: split.away };
  };

  for (let seed = 1; seed <= STORES; seed++) {
    // Every vendor ordered today, no counts, no adds: every item on exactly
    // one list, and the line under each row.
    const bare = makeStore(seed, true, 0);
    use(bare, true);
    ctx.bkKeptByList_.clear();
    const seen = new Map();
    for (const v of bare.catalog.vendorList) {
      const { items, shown, elsewhere, backups } = listFor(bare, v);
      for (const it of shown) seen.set(it.id, (seen.get(it.id) || []).concat(v));
      const want = idsOf(items.filter(it => same(homeOf(bare, it.id), v)));
      if (idsOf(shown) !== want) bad('a list shows the wrong items', 'seed ' + seed + ', ' + v + ': ' + idsOf(shown) + ' vs ' + want);
      const wantBk = idsOf(items.filter(it => !same(homeOf(bare, it.id), v)));
      if (idsOf(backups.map(b => b.item)) !== wantBk) bad('the backup section is not the rows the list hides', 'seed ' + seed + ', ' + v + ': ' + idsOf(backups.map(b => b.item)) + ' vs ' + wantBk);
      if (elsewhere.length) bad('a bottom section with nothing counted', 'seed ' + seed + ', ' + v);
      for (const it of items) {
        const main = bare.catalog.items[it.id].primaryVendor || '';
        const others = listsOf(bare, it.id).filter(x => !same(x, v) && !same(x, main));
        const parts = [];
        if (main && !same(main, v)) parts.push('bkMain ' + ctx.escapeHtml(main));
        if (others.length) parts.push('bkBackups ' + others.map(ctx.escapeHtml).join(', '));
        const got = ctx.backupLineFor_(it, v), want2 = parts.join(' &middot; ');
        if (got !== want2) bad('the line under a row is wrong', 'seed ' + seed + ', ' + it.id + ' on ' + v + ': "' + got + '" vs "' + want2 + '"');
      }
    }
    for (const id of Object.keys(bare.catalog.items)) {
      const on = seen.get(id) || [];
      const should = listsOf(bare, id).length ? 1 : 0;
      if (on.length !== should) bad(on.length > should ? 'an item on two lists' : 'an item on no list', 'seed ' + seed + ', ' + id + ': ' + (on.join(' + ') || 'none'));
    }

    // Some vendors not ordered today: an item whose list isn't ordered today
    // is on every list of it that is.
    const off = makeStore(seed, true, 0.4);
    use(off, true);
    const seenOff = new Map();
    for (const v of off.catalog.vendorList) {
      const { items, shown } = listFor(off, v);
      if (!orderedToday(off, v) && items.length) bad('a list not ordered today has rows', 'seed ' + seed + ', ' + v);
      for (const it of shown) seenOff.set(it.id, (seenOff.get(it.id) || []).concat(v));
      const want = idsOf(items.filter(it => { const h = homeOf(off, it.id); return same(h, v) || !orderedToday(off, h); }));
      if (idsOf(shown) !== want) bad("a list ignores which vendors are ordered today", 'seed ' + seed + ', ' + v + ': ' + idsOf(shown) + ' vs ' + want);
    }
    for (const id of Object.keys(off.catalog.items)) {
      const today = listsOf(off, id).filter(v => orderedToday(off, v));
      if (!today.length) continue;
      const on = seenOff.get(id) || [];
      const home = homeOf(off, id);
      const should = orderedToday(off, home) ? 1 : today.length;
      if (on.length !== should) bad(on.length < should ? 'an item lost when its main vendor is off today' : 'an item on two lists',
        'seed ' + seed + ', ' + id + ' (home ' + home + '): ' + (on.join(' + ') || 'none') + ', expected ' + should);
    }

    // A day with counts, drafts and adds, some vendors off: each list's rows
    // and its bottom section; kept rows; the Today card.
    const day = makeStore(seed, false, 0.4);
    for (const v of day.catalog.vendorList) {
      use(day, true);
      const { items, shown, elsewhere, backups, away } = listFor(day, v);
      const ids = new Set(shown.map(i => i.id));
      for (const c of day.counts) if (same(c.vendor, v) && !ids.has(c.id) && items.some(i => i.id === c.id)) bad('a counted row is hidden', 'seed ' + seed + ', ' + c.id + ' on ' + v);
      for (const e of elsewhere) if (ids.has(e.item.id)) bad('a row both on the list and at the bottom', 'seed ' + seed + ', ' + e.item.id + ' on ' + v);
      const want = expectSplit(day, v, items, null);
      if (idsOf(shown) !== idsOf(want.shown)) bad('a list with counts shows the wrong items', 'seed ' + seed + ', ' + v + ': ' + idsOf(shown) + ' vs ' + idsOf(want.shown));
      if (elseOf(elsewhere) !== elseOf(want.elsewhere)) bad('the bottom section is wrong', 'seed ' + seed + ', ' + v + ': ' + elseOf(elsewhere) + ' vs ' + elseOf(want.elsewhere));

      // The backup section: every other row, under its main vendor (another
      // list, ordered today), with the count it has on another list today.
      const elseIds = new Set(elsewhere.map(e => e.item.id));
      const wantBk = items.filter(it => !ids.has(it.id) && !elseIds.has(it.id));
      if (idsOf(backups.map(b => b.item)) !== idsOf(wantBk)) bad('the backup section is not every row the list hides', 'seed ' + seed + ', ' + v + ': ' + idsOf(backups.map(b => b.item)) + ' vs ' + idsOf(wantBk));
      for (const b of backups) {
        if (!same(b.home, homeOf(day, b.item.id)) || same(b.home, v) || !orderedToday(day, b.home))
          bad('a backup in the section under the wrong main vendor', 'seed ' + seed + ', ' + b.item.id + ' on ' + v + ' under ' + b.home);
        const o = countedOnOf(day, b.item.id, v);
        const got = b.other ? b.other.vendor + '=' + b.other.onHand : '', wantO = o ? o.vendor + '=' + o.onHand : '';
        if (!same(got, wantO)) bad('a backup in the section shows the wrong count from another list', 'seed ' + seed + ', ' + b.item.id + ' on ' + v + ': "' + got + '" vs "' + wantO + '"');
      }
      for (const it of shown) {
        const home = it.todayOnly ? null : homeOf(day, it.id);
        const should = home !== null && !same(home, v) && orderedToday(day, home);
        if (away.has(it.id) !== should) bad(should ? 'a backup counted here has no Backup today badge' : 'a Backup today badge on a row that is not one', 'seed ' + seed + ', ' + it.id + ' on ' + v);
      }
      for (const id of away) if (!ids.has(id)) bad('a Backup today badge on a row the list does not count', 'seed ' + seed + ', ' + id + ' on ' + v);
      // As drawn: one box per main vendor (any spelling), every row in one, a
      // row counted on another list without Order here.
      const sec = ctx.backupSectionHtml_(backups, v);
      const homes = new Set(backups.map(b => String(b.home).toLowerCase()));
      if ((sec.match(/class="bk-sec"/g) || []).length !== homes.size) bad('the backup section has the wrong number of boxes', 'seed ' + seed + ', ' + v + ': ' + (sec.match(/class="bk-sec"/g) || []).length + ' vs ' + homes.size);
      if ((sec.match(/data-bk="/g) || []).length !== backups.length) bad('the backup section draws the wrong rows', 'seed ' + seed + ', ' + v);
      if ((sec.match(/data-bk-here="/g) || []).length !== backups.filter(b => !b.other).length) bad('Order here on the wrong rows', 'seed ' + seed + ', ' + v);

      const onScreen = new Set([...ids, ...elsewhere.map(e => e.item.id)]);
      const hiddenFree = items.find(it => !onScreen.has(it.id) && !countedOnOf(day, it.id, v));
      if (hiddenFree) {
        ctx.bkKept_(v).add(hiddenFree.id);
        if (!ctx.shownItems_({ vendor: v, items }).some(i => i.id === hiddenFree.id)) bad('a kept row is hidden', 'seed ' + seed + ', ' + hiddenFree.id + ' on ' + v);
        const sk = ctx.listSplit_({ vendor: v, items });
        if (sk.backups.some(b => b.item.id === hiddenFree.id)) bad('a row brought up with Order here is still in the backup section', 'seed ' + seed + ', ' + hiddenFree.id + ' on ' + v);
        if (!sk.away.has(hiddenFree.id)) bad('a row brought up with Order here has no Backup today badge', 'seed ' + seed + ', ' + hiddenFree.id + ' on ' + v);
        ctx.cycle = '2026-11-04';
        if (ctx.shownItems_({ vendor: v, items }).some(i => i.id === hiddenFree.id)) bad('a kept row carried to the next day', 'seed ' + seed + ', ' + hiddenFree.id + ' on ' + v);
        ctx.cycle = CYCLE;
        ctx.bkKeptByList_.clear();
      }
      const hiddenElse = items.find(it => !onScreen.has(it.id) && countedOnOf(day, it.id, v));
      if (hiddenElse) {
        ctx.bkKept_(v).add(hiddenElse.id);
        const s = ctx.listSplit_({ vendor: v, items });
        if (s.shown.some(i => i.id === hiddenElse.id) || !s.elsewhere.some(e => e.item.id === hiddenElse.id))
          bad('a kept row counted on another list is countable here', 'seed ' + seed + ', ' + hiddenElse.id + ' on ' + v);
        ctx.bkKeptByList_.clear();
      }

      const n = ctx.shownCountFor_(v);
      if (orderedToday(day, v) && n !== shown.length) bad("the Today card's number isn't the count screen's", 'seed ' + seed + ', ' + v + ': ' + n + ' vs ' + shown.length);
    }

    // A vendor renamed while its list, or another, is open (audit #166): the rows, still
    // with the old name in them, stay where a fresh read would put them.
    const from = day.catalog.vendorList[seed % day.catalog.vendorList.length], to = from + ' Foods';
    const now = JSON.parse(JSON.stringify(day)), named = v => (same(v, from) ? to : v);
    now.catalog.vendorList = now.catalog.vendorList.map(named);
    now.catalog.vendorMults[to] = now.catalog.vendorMults[from];
    for (const it of Object.values(now.catalog.items)) it.primaryVendor = it.primaryVendor && named(it.primaryVendor);
    now.catalog.pickRows.forEach(r => { r[0] = named(r[0]); });
    now.state.todayEdits.adds.forEach(a => { a[0] = named(a[0]); });
    now.counts.forEach(c => { c.vendor = named(c.vendor); });
    now.drafts = Object.fromEntries(Object.entries(now.drafts).map(([v, d]) => [named(v), d]));
    for (const v of day.catalog.vendorList) {
      use(day, true);
      const old = listFor(day, v);
      use(now, true);
      const open = ctx.listSplit_({ vendor: named(v), items: old.items }), fresh = listFor(now, named(v)), at = 'seed ' + seed + ', ' + v + ', ' + from + ' renamed';
      const sig = s => idsOf(s.shown) + ' / ' + elseOf(s.elsewhere) + ' / ' + s.backups.map(b => b.item.id + '<' + b.home).join(',');
      if (sig(open) !== sig(fresh)) bad('an open list changes when a vendor is renamed (#166)', at + ': ' + sig(open) + ' vs ' + sig(fresh));
      if (old.items.some((it, i) => ctx.backupLineFor_(it, named(v)) !== ctx.backupLineFor_(fresh.items[i], named(v)))) bad('a row of an open list names the old vendor (#166)', at);
      if (old.backups.some(b => same(b.home, from)) && ctx.bkSig_(old.backups) === ctx.bkSig_(open.backups)) bad('the backup section keeps the old name: no live redraw (#166)', at);
    }

    // Without this phone's copy of the day (Apps Script): the main vendor's
    // list, or every list for an item with none; nothing at the bottom.
    use(day, false);
    for (const v of day.catalog.vendorList) {
      const { items, shown, elsewhere } = listFor(day, v);
      const want = idsOf(items.filter(it => {
        const main = day.catalog.items[it.id].primaryVendor;
        return !main || same(main, v) || it.todayOnly || counted(it);
      }));
      if (idsOf(shown) !== want) bad('without the catalog, a list shows the wrong items', 'seed ' + seed + ', ' + v + ': ' + idsOf(shown) + ' vs ' + want);
      if (elsewhere.length) bad('without the catalog, a bottom section', 'seed ' + seed + ', ' + v);
      if (items.some(it => ctx.backupLineFor_(it, v) !== '')) bad('without the catalog, a row names other vendors', 'seed ' + seed);
    }
    if (ctx.shownCountFor_(day.catalog.vendorList[0]) !== null) bad('the Today card counted without a copy of the day', 'seed ' + seed);
  }

  for (const p of scenario(ctx, use, listFor)) bad(p);
  return out;
}

// Sebastian's case, by hand (2026-11-10): Baby bok choy's main vendor, Chef
// Center, isn't ordered on Tuesdays; B&T, Capital and Sysco list it and are.
function scenario(ctx, use, listFor) {
  const out = [];
  const mults = on => Object.fromEntries(DAYS.map(d => [d, on || d !== TODAY ? 1 : 0]));
  const snap = {
    catalog: {
      location: 'Test', vendorList: ['Chef Center', 'B&T', 'Capital', 'Sysco'], cutoffs: {}, itemCounts: {}, backupCounts: {},
      vendorMults: { 'Chef Center': mults(false), 'B&T': mults(true), Capital: mults(true), Sysco: mults(true) },
      items: {
        BOK: { name: 'Baby bok choy', pack: 'CS', par: 2, useMult: true, primaryVendor: 'Chef Center', active: true },
        SPR: { name: 'Bean sprout', pack: 'CS', par: 1, useMult: true, primaryVendor: 'Chef Center', active: true },
        RICE: { name: 'Rice', pack: 'BAG', par: 3, useMult: true, primaryVendor: 'Sysco', active: true }
      },
      pickRows: [
        ['Chef Center', 'BOK', 'Baby bok choy', 'Walk-in', 1, 1], ['B&T', 'BOK', 'Baby bok choy', 'Walk-in', 1, 1],
        ['Capital', 'BOK', 'Baby bok choy', 'Walk-in', 1, 1], ['Sysco', 'BOK', 'Baby bok choy', 'Walk-in', 1, 1],
        ['Chef Center', 'SPR', 'Bean sprout', 'Walk-in', 1, 2], ['B&T', 'SPR', 'Bean sprout', 'Walk-in', 1, 2],
        ['Sysco', 'RICE', 'Rice', 'Dry', 2, 1], ['Capital', 'RICE', 'Rice', 'Dry', 2, 1]
      ]
    },
    state: { cycleDate: CYCLE, dayOfWeek: TODAY, emergencyOverride: false, vendorPicks: {}, todaysLog: [], todayEdits: { pars: {}, adds: [] } },
    counts: [],
    drafts: {}
  };
  const view = v => { use(snap, true); return listFor(snap, v); };
  const has = (l, id) => l.shown.some(i => i.id === id);
  const at = (l, id) => l.elsewhere.find(e => e.item.id === id);

  let l = view('B&T');
  if (!has(l, 'BOK') || !has(l, 'SPR')) out.push("scenario: Chef Center's items missing on B&T when Chef Center isn't ordered today");
  // A main vendor's day off is unchanged (Sebastian, 2026-12-02): no section, no badge.
  if (l.backups.length || l.away.size) out.push("scenario: Chef Center off today, yet B&T has a backup section or a Backup today badge");
  if (!has(view('Capital'), 'BOK') || !has(view('Sysco'), 'BOK')) out.push('scenario: bok choy missing on another backup ordered today');
  if (has(view('Capital'), 'RICE')) out.push("scenario: rice on Capital while its main vendor, Sysco, is ordered today");

  snap.counts = [{ vendor: 'B&T', id: 'BOK', onHand: 4 }, { vendor: 'Capital', id: 'BOK', onHand: 6 }];
  l = view('Sysco');
  const e = at(l, 'BOK');
  if (has(l, 'BOK') || !e) out.push('scenario: bok choy counted on B&T and Capital is still countable on Sysco');
  else if (e.vendor !== 'B&T' || e.onHand !== 4) out.push('scenario: the bottom names ' + e.vendor + ' (' + e.onHand + '), not the first counted list in vendor order, B&T (4)');
  if (!has(view('B&T'), 'BOK') || !has(view('Capital'), 'BOK')) out.push('scenario: a list that counted bok choy lost it');
  const sigBefore = ctx.elseSig_(l.elsewhere);

  // B&T's count cleared on this phone, not saved yet: Capital's count names it now.
  snap.drafts = { 'B&T': { BOK: null } };
  l = view('Sysco');
  if (!at(l, 'BOK') || at(l, 'BOK').vendor !== 'Capital') out.push("scenario: this phone's cleared count on B&T ignored");
  if (ctx.elseSig_(l.elsewhere) === sigBefore) out.push('scenario: the bottom section changed, its signature did not (no live redraw)');
  snap.drafts = { 'B&T': { SPR: 2 } };
  snap.counts = [];
  if (has(view('Sysco'), 'SPR')) out.push('scenario: bean sprout on Sysco, which does not list it');
  l = view('B&T');
  if (!has(l, 'SPR')) out.push("scenario: B&T's own unsaved count must not move its row");
  snap.drafts = {};

  // Counted on a backup while the main vendor is ordered: the main's list moves it down.
  snap.counts = [{ vendor: 'Capital', id: 'RICE', onHand: 5 }];
  l = view('Sysco');
  if (has(l, 'RICE') || !at(l, 'RICE') || at(l, 'RICE').vendor !== 'Capital') out.push("scenario: rice counted on Capital is still countable on its main vendor's list");
  // Counted on the main vendor: the backups don't list it at all.
  snap.counts = [{ vendor: 'Sysco', id: 'RICE', onHand: 5 }];
  l = view('Capital');
  if (has(l, 'RICE') || at(l, 'RICE')) out.push("scenario: rice counted on Sysco shows on Capital, a backup it doesn't need");
  // ...except in Capital's backup section: Sysco's count instead of Order here.
  let sec = ctx.backupSectionHtml_(l.backups, 'Capital');
  if (!/data-bk="RICE"/.test(sec)) out.push('scenario: rice, counted on Sysco, missing from the backup section on Capital');
  if (/data-bk-here="RICE"/.test(sec)) out.push('scenario: rice, counted on Sysco, still offers Order here on Capital');
  if (sec.indexOf('on Sysco&#39;s list') < 0 || sec.indexOf('<b>5</b>') < 0) out.push("scenario: the backup section doesn't show Sysco's count of rice: " + sec.slice(0, 240));
  const sigCounted = ctx.bkSig_(l.backups);
  snap.counts = [];
  l = view('Capital');
  sec = ctx.backupSectionHtml_(l.backups, 'Capital');
  if (!/data-bk-here="RICE"/.test(sec)) out.push('scenario: rice, counted nowhere, has no Order here on Capital');
  if ((sec.match(/class="bk-sec"/g) || []).length !== 1 || sec.indexOf('Usually from Sysco · 1') < 0) out.push('scenario: the backup section header is wrong: ' + sec.slice(0, 240));
  if (ctx.bkSig_(l.backups) === sigCounted) out.push('scenario: a count on the main list changed the backup section, its signature did not (no live redraw)');
  ctx.bkKept_('Capital').add('RICE');   // Order here
  l = view('Capital');
  if (!has(l, 'RICE') || !l.away.has('RICE') || l.backups.some(b => b.item.id === 'RICE')) out.push('scenario: Order here did not bring rice up into Capital with its Backup today badge');
  if (ctx.backupSectionHtml_(l.backups, 'Capital') !== '') out.push('scenario: an empty backup section draws something');
  ctx.bkKeptByList_.clear();
  // A count on a vendor not ordered today moves nothing; nor does one left on
  // a list that doesn't have the item (Capital has no bean sprout).
  snap.counts = [{ vendor: 'Chef Center', id: 'BOK', onHand: 3 }, { vendor: 'Capital', id: 'SPR', onHand: 3 }];
  l = view('B&T');
  if (!has(l, 'BOK')) out.push("scenario: a count on Chef Center, not ordered today, took bok choy off B&T");
  if (!has(l, 'SPR')) out.push("scenario: a count left on Capital, which doesn't list bean sprout, took it off B&T");

  // The bottom section as drawn: one header per list, the count, no count box.
  snap.counts = [{ vendor: 'B&T', id: 'BOK', onHand: 4 }, { vendor: 'B&T', id: 'SPR', onHand: 1.5 }, { vendor: 'Sysco', id: 'RICE', onHand: 2 }];
  snap.catalog.pickRows.push(['Capital', 'SPR', 'Bean sprout', 'Walk-in', 1, 2]);
  snap.catalog = Object.assign({}, snap.catalog);   // a new catalog: itemLists_ reads it again
  l = view('Capital');
  const html = ctx.elsewhereHtml_(l.elsewhere);
  if (/<input/i.test(html)) out.push('scenario: a row at the bottom has a count box');
  if ((html.match(/else-header/g) || []).length !== 1) out.push('scenario: the bottom section has ' + (html.match(/else-header/g) || []).length + ' headers for one list');
  if (html.indexOf('Counted on B&amp;T&#39;s list today') < 0) out.push('scenario: the bottom header does not name B&T: ' + html.slice(0, 160));
  if (html.indexOf('>4<') < 0 || html.indexOf('>1.5<') < 0) out.push("scenario: the bottom rows don't show B&T's counts");
  if (ctx.elsewhereHtml_([]) !== '') out.push('scenario: an empty bottom section draws something');

  // Emergency Override: every vendor is ordered today, so Chef Center keeps its items.
  snap.counts = [];
  snap.state = Object.assign({}, snap.state, { emergencyOverride: true });
  if (has(view('B&T'), 'BOK') || !has(view('Chef Center'), 'BOK')) out.push('scenario: under Emergency Override bok choy left its main vendor');
  return out;
}

let failed = 0;
const html = SRC(TEMPLATE);
const main = problems(html);
if (main.length) { failed++; console.log('FAIL  ' + main.join('\n      ')); }
else console.log('PASS  count lists on ' + STORES + ' stores: each item on one list, a main vendor off today shows on its backups, ' +
                 'whichever list counts it keeps it (the rest read-only at the bottom), drafts, kept rows for the day, the line naming ' +
                 'the other vendors, Apps Script fallback, Today card = count screen, Emergency Override, the backup section ' +
                 '(Order here, the count from another list, one box per main vendor, the Backup today badge), "Add an item" without backups');

const CONTROLS = [
  { name: 'a counted backup is hidden',
    find: "      if (it.onHand !== null && it.onHand !== '' && it.onHand !== undefined) { shown.push(it); continue; }\n",
    replace: '' },
  { name: 'a today-only add is hidden',
    find: '      const belongs = it.todayOnly || kept.has(it.id) ||',
    replace: '      const belongs = kept.has(it.id) ||' },
  { name: "a main vendor off today hides its items everywhere (the 2026-11-10 report)",
    find: '        (day !== null && !day.ordered(home));',
    replace: '        false;' },
  { name: 'a count on another list is ignored',
    find: '      const other = day !== null ? day.countedOn.get(it.id) : undefined;',
    replace: '      const other = undefined;' },
  { name: 'a count on a list not ordered today moves the item',
    find: '      if (low === here || !ordered.get(low)) continue;\n      const prev',
    replace: '      if (low === here) continue;\n      const prev' },
  { name: "a count on a list that doesn't have the item moves it",
    find: "      if (onHand === null || onHand === undefined || onHand === '' || !listed.has(k)) continue;",
    replace: "      if (onHand === null || onHand === undefined || onHand === '') continue;" },
  { name: "this phone's unsaved counts are ignored",
    find: "      for (const id of Object.keys(draft)) val.set(low + '\\u0001' + id, draft[id]);\n",
    replace: '' },
  { name: 'the bottom names the last counted list, not the first in vendor order',
    find: '      if (!prev || order.get(low) < order.get(prev.vendor.toLowerCase()))',
    replace: '      if (true)' },
  { name: 'Emergency Override ignored',
    find: '                                            inputs.emergencyOverride, inputs.vendorOverrides) > 0);',
    replace: '                                            false, inputs.vendorOverrides) > 0);' },
  { name: 'the bottom rows can be counted',
    find: "          '<span class=\"else-count\">' + escapeHtml(fmtQty_(e.onHand)) + '</span>' +",
    replace: "          '<input class=\"step-val\" value=\"' + escapeHtml(fmtQty_(e.onHand)) + '\">' +" },
  { name: 'a header for every row at the bottom',
    find: '    for (const e of elsewhere) byList.set(e.vendor, (byList.get(e.vendor) || []).concat(e));',
    replace: '    elsewhere.forEach((e, i) => byList.set(e.vendor + i, [e]));' },
  { name: 'a move to the bottom never redraws a live screen',
    find: "    return elsewhere.map(e => e.item.id + '\\u0002' + e.vendor + '\\u0002' + e.onHand).join('\\u0001');",
    replace: "    return elsewhere.map(e => e.item.id).join('\\u0001');" },
  { name: "the main vendor taken even when its list doesn't have the item",
    find: '    if (main && mine.some(v => v.toLowerCase() === main.toLowerCase())) return main;',
    replace: '    if (main) return main;' },
  { name: "the first list taken in pick-row order, not the store's vendor order",
    find: '    if (order.size) for (const l of lists.values()) l.sort((a, b) => order.get(a.toLowerCase()) - order.get(b.toLowerCase()));\n',
    replace: '' },
  { name: 'a dropped vendor counts as a list',
    find: '      if (!v || !id || (order.size && !order.has(v.toLowerCase()))) continue;',
    replace: '      if (!v || !id) continue;' },
  { name: "the line names the list it's on",
    find: '    const others = (lists.get(it.id) || []).filter(v => v.toLowerCase() !== here && v.toLowerCase() !== mainLow);',
    replace: '    const others = (lists.get(it.id) || []).filter(v => v.toLowerCase() !== mainLow);' },
  { name: 'kept rows carry to the next day',
    find: "    const key = (directCycleDate_() || '') + '\\u0001' + String(vendor || '').toLowerCase();",
    replace: "    const key = String(vendor || '').toLowerCase();" },
  { name: "without the catalog, a backup shows on every list it's on",
    find: '    if (!lists) return main || null;',
    replace: '    if (!lists) return null;' },
  { name: 'the Today card counts the hidden rows too',
    find: '      return shownItems_({ vendor: vendor, items: payload.items }).length;',
    replace: '      return payload.items.length;' },
  { name: 'the backup section drops its rows',
    find: '      if (!belongs) { backups.push({ item: it, home: home, other: day !== null ? day.countedOn.get(it.id) : undefined }); continue; }',
    replace: '      if (!belongs) continue;' },
  { name: "the backup section ignores a count on the main vendor's list",
    find: '      if (!belongs) { backups.push({ item: it, home: home, other: day !== null ? day.countedOn.get(it.id) : undefined }); continue; }',
    replace: '      if (!belongs) { backups.push({ item: it, home: home, other: undefined }); continue; }' },
  { name: 'Order here offered for a backup counted on another list',
    find: '          (b.other\n',
    replace: '          (false\n' },
  { name: 'one backup box for every row',
    find: '      const k = String(b.home).toLowerCase();',
    replace: '      const k = b.item.id;' },
  { name: 'a box for each spelling of a main vendor',
    find: '      const k = String(b.home).toLowerCase();',
    replace: '      const k = String(b.home);' },
  { name: 'a Backup today badge on every row',
    find: '      if (home !== null && home.toLowerCase() !== here && (day === null || day.ordered(home))) away.add(it.id);',
    replace: '      away.add(it.id);' },
  { name: "a Backup today badge on a main vendor's day off",
    find: '      if (home !== null && home.toLowerCase() !== here && (day === null || day.ordered(home))) away.add(it.id);',
    replace: '      if (home !== null && home.toLowerCase() !== here) away.add(it.id);' },
  { name: 'a count on the main list never redraws the backup section',
    find: "b.item.id + '\\u0002' + b.home + '\\u0002' + (b.other ? b.other.vendor + '\\u0002' + b.other.onHand : '')).join(",
    replace: "b.item.id + '\\u0002' + b.home).join(" },
  { name: 'nor does its main vendor\'s new name (#166)', find: "b.item.id + '\\u0002' + b.home + '\\u0002' + (b.other", replace: "b.item.id + '\\u0002' + (b.other" },
  { name: 'a renamed vendor\'s items leave its open list (#166)', find: '(items && items[it.id]) || it).primaryVendor', replace: 'it).primaryVendor' },
  { name: '"Add an item" offers the backups again',
    find: '  function openAddItemSheet_() {\n',
    replace: '  function openAddItemSheet_() {\n    if (false) showBackupHere_();\n' }
];
for (const c of CONTROLS) {
  let res;
  try { res = problems(F.plant(html, c.find, c.replace)); }
  catch (e) { failed++; console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`); continue; }
  if (res.length) console.log(`PASS  control "${c.name}" bites (${res[0].slice(0, 120)})`);
  else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite`); }
}

console.log(failed ? `count_lists: ${failed} FAILED` : 'count_lists: ALL PASS');
process.exit(failed ? 1 : 0);
