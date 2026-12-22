'use strict';
// Shared: the real catalogEdit.js at bb9ae01, the repo's own fake of
// mog.editor_apply_ops, a catalog generator that satisfies A, B, C, the rule
// checker, and argument makers that build what each page really sends.
const fs = require('fs'), path = require('path'), Module = require('module');
const SRC = path.join(__dirname, '..');   // the repo
const CE_FILE = process.env.CE_FILE || path.join(SRC, 'template/editor/catalogEdit.js');

function loadWith(file, extra) {
  const m = new Module(file, module);
  m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
  m._compile(fs.readFileSync(file, 'utf8') + extra, file);
  return m.exports;
}
// catalogEdit.js: `this` at module top is module.exports, so api is exported.
const CE = loadWith(CE_FILE, '');
const FAKE = loadWith(path.join(SRC, 'tests/fake_supabase.js'), '\nmodule.exports.editorApplyOps = editorApplyOps;');
const serverApply = FAKE.editorApplyOps;

const clone = x => JSON.parse(JSON.stringify(x));
const lc = s => String(s == null ? '' : s).trim().toLowerCase();
function rng(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const R = rnd => ({
  chance: p => rnd() < p, int: n => Math.floor(rnd() * n), pick: a => a[Math.floor(rnd() * a.length)],
  some: (a, p) => a.filter(() => rnd() < p),
  shuffle: a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
});

// ---- The rules ----
// card = the raw stored list plus the main vendor. D and E are extra looks:
// D a card naming a vendor the store no longer has, E a main vendor missing
// from its own stored list.
function violations(t) {
  const out = [], byId = new Map(t.items.map(i => [i.id, i])), vend = new Set(t.vendors.map(v => lc(v.name)));
  const rowsOf = new Map();
  for (const r of t.pickRows) { if (!rowsOf.has(r.id)) rowsOf.set(r.id, []); rowsOf.get(r.id).push(r); }
  for (const r of t.pickRows) {
    const it = byId.get(r.id);
    if (!it) { out.push({ rule: 'B', id: r.id, vendor: r.vendor, why: 'missing item' }); continue; }
    if (it.active !== true) { out.push({ rule: 'B', id: r.id, vendor: r.vendor, why: 'inactive item' }); continue; }
    const card = new Set((it.eligible || []).concat(it.primaryVendor || []).map(lc));
    if (!card.has(lc(r.vendor))) out.push({ rule: 'A', id: r.id, vendor: r.vendor, why: 'row, not on the card' });
  }
  for (const it of t.items) {
    const card = Array.from(new Set([it.primaryVendor].concat(it.eligible || []).filter(Boolean).map(lc)));
    for (const v of card) if (!vend.has(v)) out.push({ rule: 'D', id: it.id, vendor: v, why: 'card names a vendor the store has not' });
    if (it.primaryVendor && !(it.eligible || []).some(v => lc(v) === lc(it.primaryVendor))) out.push({ rule: 'E', id: it.id, vendor: it.primaryVendor, why: 'main vendor not in its stored list' });
    if (it.active !== true) continue;
    const rows = rowsOf.get(it.id) || [];
    if (!rows.some(r => String(r.area || '').trim())) continue;
    const have = new Set(rows.map(r => lc(r.vendor)));
    for (const v of card) if (vend.has(v) && !have.has(v)) out.push({ rule: 'C', id: it.id, vendor: v, why: 'on the card, no row' });
  }
  return out;
}
const rulesOf = v => Array.from(new Set(v.map(x => x.rule))).sort().join('');

// ---- A catalog that holds A, B, C (and D, E) ----
const VN = ['Sysco', 'ELPIS', 'Webstaurant', 'Amazon', 'Funtea', 'US Foods', 'Chefs Warehouse'];
const AN = ['Walk-in', 'Dry Storage', 'Freezer', 'Front', 'Bar'];
const PRODS = [1, 2, 3];
function makeTables(rnd, small) {
  const q = R(rnd);
  const vendors = q.shuffle(VN).slice(0, 2 + q.int(small ? 2 : 4)).map(n => {
    const v = { name: q.chance(0.1) ? n.toLowerCase() : n, mults: q.chance(0.8) ? [1, 0, 0, 1, 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0], cutoff: q.chance(0.3) ? '16:00' : null };
    if (q.chance(0.2)) v.meName = n + ' Inc';
    if (q.chance(0.2)) v.contact = { phone: '555-0100' };
    return v;
  });
  const names = vendors.map(v => v.name);
  const areas = q.shuffle(AN).slice(0, 2 + q.int(3)).map((n, i) => ({ name: n, ord: (i + 1) * 10 }));
  const ltos = q.chance(0.5) ? [{ id: 'lto_a', name: 'Lunar', sentAt: '2026-12-01', status: 'running' }] : [];
  const items = [], pickRows = [], n = (small ? 2 : 3) + q.int(small ? 3 : 12);
  let seq = 2, rs = 2;
  const usedProd = new Set(), shelf = new Map();
  for (let i = 1; i <= n; i++) {
    const id = 'ITEM-' + String(i).padStart(4, '0');
    const primary = q.chance(0.18) ? null : q.pick(names);          // no main vendor: its vendor was removed
    const backups = q.some(names.filter(v => v !== primary), 0.35);
    const eligible = (primary ? [primary] : []).concat(backups);
    if (primary && eligible.length > 1 && q.chance(0.25)) eligible.push(eligible.shift());   // after a switch the stored list keeps its old order
    const active = q.chance(0.85);
    const it = { id, name: q.chance(0.05) && i > 1 ? 'Item 1' : 'Item ' + i, primaryVendor: primary, pack: q.pick(['CS', 'EA', '']),
                 par: q.chance(0.2) ? null : q.int(40) / 4, active, useMult: q.chance(0.6), notes: '', sku: '', category: '', eligible, seq: seq++ };
    if (ltos.length && q.chance(0.25)) it.lto = 'lto_a';
    if (q.chance(0.15)) {
      const p = q.pick(PRODS);
      if (!usedProd.has(p)) { usedProd.add(p); it.whProduct = p; if (q.chance(0.5)) it.whPlace = 1 + q.int(2); if (q.chance(0.85)) it.whVendor = q.pick(names); }
    }
    items.push(it);
    if (!active || !eligible.length || q.chance(0.25)) continue;    // no area anywhere
    const area = q.pick(areas).name;
    for (const v of eligible) {
      const a = q.chance(0.2) ? q.pick(areas).name : area;          // lists can keep it in different areas
      const k = v + '|' + a; shelf.set(k, (shelf.get(k) || 0) + 10);
      pickRows.push({ vendor: v, id, area: a, shelfOrder: shelf.get(k), seq: 0 });
    }
  }
  if (process.env.BLANK) for (const it of items) if (it.active && !pickRows.some(r => r.id === it.id)) for (const v of it.eligible) if (q.chance(0.5)) pickRows.push({ vendor: v, id: it.id, area: null, shelfOrder: null, seq: 0 });
  if (process.env.CASEV) for (const it of items) it.eligible = it.eligible.map(v => (v !== it.primaryVendor && q.chance(0.3) ? v.toUpperCase() : v));
  const mixed = q.shuffle(pickRows); mixed.forEach(r => { r.seq = rs++; });
  const t = { vendors, areas, items, pickRows: mixed };
  if (ltos.length) t.ltos = ltos;
  return t;
}

// ---- What each page sends ----
let uniq = 0;
const view = t => CE.call(t, 'getAllItemsForView', []).result;
function itemDraft(it) {   // Items.html draftFrom
  return { name: it.name, pack: it.pack, par: it.par === '' ? '' : String(it.par), useMult: !!it.useMult, active: !!it.active, area: it.storageArea || '',
           vendor: it.vendor || '', backups: (it.eligibleVendors || []).filter(x => lc(x) !== lc(it.vendor)), origVendor: it.vendor || '' };
}
function shDraft(p) {
  return { notYet: p.unassigned.slice(), groups: p.groups.slice().sort((a, b) => a.areaOrder - b.areaOrder).map(g => ({ area: g.area, items: g.items.slice() })) };
}
const shPayload = D => [].concat.apply([], D.groups.map(g => g.items.map(it => ({ id: it.id, name: it.name, area: g.area }))));

const G = {
  // The item panel: one or two fields changed.
  commitUpsertItem(t, rnd) {
    const q = R(rnd), rows = view(t), vs = CE.vendorList(t);
    if (!vs.length) return null;
    if (q.chance(0.2) || !rows.length) {   // Add an item
      const vendor = q.pick(vs), backups = q.some(vs.filter(v => v !== vendor), 0.3);
      return { sig: 'add', args: [{ mode: 'add', name: 'New ' + (++uniq), vendor, pack: 'CS', par: 2, useMult: true, active: true,
                                    eligibleVendors: [vendor].concat(backups), areaName: q.chance(0.6) && t.areas.length ? q.pick(t.areas).name : '' }] };
    }
    const it = q.pick(rows), d = itemDraft(it), did = [];
    for (let k = 1 + q.int(2); k > 0; k--) {
      const what = q.pick(['pack', 'name', 'par', 'area', 'addb', 'rmb', 'main', 'active', 'mult']);
      if (what === 'pack') d.pack = 'P' + (++uniq);
      else if (what === 'name') d.name = 'Renamed ' + (++uniq);
      else if (what === 'par') d.par = String(1 + q.int(9));
      else if (what === 'mult') d.useMult = !d.useMult;
      else if (what === 'area') { if (!d.active || !t.areas.length) continue; d.area = q.pick(t.areas).name; }
      else if (what === 'active') d.active = !d.active;
      else if (what === 'addb') {
        const free = vs.filter(v => lc(v) !== lc(d.vendor) && !d.backups.some(b => lc(b) === lc(v)));
        if (!d.vendor || !free.length) continue;
        d.backups = d.backups.concat(q.pick(free));
      } else if (what === 'rmb') {
        const can = d.backups.filter(v => !(d.origVendor && lc(v) === lc(d.origVendor) && lc(d.vendor) !== lc(d.origVendor)));
        if (!can.length) continue;
        const x = q.pick(can); d.backups = d.backups.filter(v => v !== x);
      } else if (what === 'main') {
        if (!d.backups.length || !d.vendor) continue;
        const x = q.pick(d.backups); d.backups = [d.vendor].concat(d.backups.filter(v => v !== x)); d.vendor = x;
      }
      did.push(what);
    }
    if (!d.vendor) { d.vendor = q.pick(vs); d.backups = d.backups.filter(v => lc(v) !== lc(d.vendor)); did.push('pickmain'); }
    if (d.par === '') d.par = '3';   // the page refuses a blank par
    const payload = { mode: 'edit', name: d.name.trim() || 'x', vendor: d.vendor, pack: d.pack, par: Number(d.par), useMult: d.useMult, active: d.active,
                      eligibleVendors: [d.vendor].concat(d.backups), areaName: (d.active && d.area && d.area !== it.storageArea) ? d.area : '', lookup: it.id };
    return { sig: 'edit:' + (Array.from(new Set(did)).sort().join('+') || 'same'), args: [payload] };
  },
  // No page sends this one now (Items.html has its own bulk calls): the API is still allowed.
  commitSwitchActiveVendor(t, rnd) {
    const q = R(rnd), c = view(t).filter(i => i.eligibleVendors.length);
    if (!c.length) return null;
    const it = q.pick(c);
    return { sig: it.vendor ? '' : 'nomain', args: [it.id, q.pick(it.eligibleVendors)] };
  },
  // host.js reviewOps: the vendor's whole list plus the one item a phone added
  // ('review'); a free list as the old Assign tab sent ('list').
  commitSetVendorItems(t, rnd) {
    const q = R(rnd), v = q.pick(t.vendors).name, act = t.items.filter(i => i.active).map(i => i.id);
    if (q.chance(0.5)) {
      const on = t.pickRows.filter(p => p.vendor === v).map(p => p.id), free = act.filter(id => on.indexOf(id) < 0);
      if (!free.length) return null;
      return { sig: 'review', args: [v, on.concat(q.pick(free))] };
    }
    return { sig: 'list', args: [v, q.some(t.items.map(i => i.id), 0.5)] };
  },
  commitDeleteItem(t, rnd) { const q = R(rnd); return t.items.length ? { sig: '', args: [q.pick(t.items).id] } : null; },
  commitSetItemsArea(t, rnd) {
    const q = R(rnd), ids = q.some(t.items.map(i => i.id), 0.35);
    return ids.length && t.areas.length ? { sig: '', args: [ids, q.pick(t.areas).name] } : null;
  },
  commitSetItemsActive(t, rnd) { const q = R(rnd), ids = q.some(t.items.map(i => i.id), 0.35), on = q.chance(0.5); return ids.length ? { sig: on ? 'on' : 'off', args: [ids, on] } : null; },
  commitSetItemsVendor(t, rnd) {
    const q = R(rnd), ids = q.some(t.items.map(i => i.id), 0.4), add = q.chance(0.5);
    return ids.length ? { sig: add ? 'add' : 'remove', args: [ids, q.pick(t.vendors).name, add] } : null;
  },
  commitImportItems(t, rnd) {
    const q = R(rnd), nv = q.chance(0.5) ? ['Imp ' + (++uniq)] : [], vs = CE.vendorList(t).concat(nv), items = [];
    for (let k = q.int(4); k > 0; k--) { const p = q.pick(vs); items.push({ name: q.chance(0.2) && t.items.length ? q.pick(t.items).name : 'Imp item ' + (++uniq), primaryVendor: p, eligible: [p].concat(q.some(vs.filter(v => v !== p), 0.3)), sku: '', category: '' }); }
    return nv.length || items.length ? { sig: '', args: [{ newVendors: nv, items }] } : null;
  },
  commitAddVendor(t, rnd) { return { sig: '', args: ['Added ' + (++uniq), [1, 0, 0, 0, 0, 0, 0], '4:00 PM'] }; },
  commitUpdateVendorMultsAndCutoff(t, rnd) { const q = R(rnd); return { sig: '', args: [q.pick(t.vendors).name, [q.int(3), 0, 2, 0, 0, 1, 0], q.chance(0.5) ? '' : '15:30'] }; },
  commitRemoveVendor(t, rnd) { const q = R(rnd); return t.vendors.length > 1 ? { sig: '', args: [q.pick(t.vendors).name] } : null; },
  commitSaveVendor(t, rnd) {
    const q = R(rnd), base = { mults: [0, 1, 0, 0, 1, 0, 0], cutoff: q.chance(0.5) ? '' : '14:00', meName: q.chance(0.3) ? 'ME ' + (++uniq) : '', contact: q.chance(0.3) ? { email: 'a@b.c' } : {} };
    if (q.chance(0.3)) return { sig: 'add', args: [Object.assign({ mode: 'add', name: 'Vend ' + (++uniq) }, base)] };
    const v = q.pick(t.vendors).name, p = Object.assign({ mode: 'edit', name: v }, base);
    if (q.chance(0.6)) { p.newName = q.chance(0.4) ? (v === v.toUpperCase() ? v.toLowerCase() : v.toUpperCase()) : 'Ren ' + (++uniq); if (p.newName === v) delete p.newName; }
    return { sig: p.newName ? (lc(p.newName) === lc(v) ? 'rename case' : 'rename') : 'edit', args: [p] };
  },
  // hq/index.html rolloutPlan: new vendors first, the store's own names after.
  commitHqRollout(t, rnd) {
    const q = R(rnd), add = q.chance(0.5) ? [{ name: 'HQ ' + (++uniq), mults: [0, 0, 1, 0, 0, 0, 0], cutoff: '', contact: {} }] : [];
    const vs = CE.vendorList(t).concat(add.map(v => v.name)), items = [], lto = t.ltos && q.chance(0.6) ? 'lto_a' : '';
    for (let k = 1 + q.int(3); k > 0; k--) { const p = q.pick(vs); items.push({ name: q.chance(0.6) && t.items.length ? q.pick(t.items).name : 'HQ item ' + (++uniq), pack: 'CS', notes: '', vendor: p, backups: q.some(vs, 0.3) }); }
    return { sig: lto ? 'lto' : 'plain', args: [{ label: 'L', vendors: add, lto, items }] };
  },
  commitHqLto(t, rnd) {
    const q = R(rnd); if (!t.ltos) return null;
    const action = q.pick(['end', 'rollback', 'standard']);
    const own = t.items.filter(i => i.lto !== 'lto_a');
    const backupsAdded = q.some(own, 0.4).map(i => ({ id: i.id, name: i.name, vendors: q.some(t.vendors.map(v => v.name), 0.5) }));
    return { sig: action, args: [{ action, lto: 'lto_a', name: 'Lunar', vendorsAdded: q.some(t.vendors.map(v => v.name), 0.4), backupsAdded }] };
  },
  // hq/warehouse.js routePlan: one of end, putBack, or a route.
  commitHqRoutes(t, rnd) {
    const q = R(rnd), pid = q.pick(PRODS), linked = t.items.find(i => i.whProduct === pid), prod = { id: pid, name: 'Prod ' + pid, pack: q.pick(['CASE', '']) };
    const a = { product: prod, routes: [], end: [], putBack: [] };
    const how = q.int(5);
    if (linked && how === 0) { a.end.push(linked.id); return { sig: 'end', args: [a] }; }
    if (linked && how === 1) {
      if (!linked.whVendor || lc(linked.whVendor) === lc(linked.primaryVendor)) return null;   // the page offers it only when the main vendor moved
      a.putBack.push(linked.id); return { sig: 'putBack' + (linked.primaryVendor ? '' : ':nomain'), args: [a] };
    }
    const act = t.items.filter(i => i.active), newItem = !act.length || q.chance(0.2), it = newItem ? null : q.pick(act);
    if (linked && (!it || it.id !== linked.id)) a.end.push(linked.id);
    const nv = q.chance(0.3) ? { name: 'Happy ' + (++uniq), mults: [0, 1, 0, 0, 0, 0, 0], cutoff: '', contact: {} } : null;
    const place = q.chance(0.5) ? null : 1 + q.int(2);
    a.routes.push({ itemId: it ? it.id : '', newItem: it ? null : { name: 'Prod item ' + (++uniq) }, place, placeName: 'X', vendor: nv ? nv.name : q.pick(t.vendors).name, newVendor: nv });
    return { sig: 'route' + (it ? (it.primaryVendor ? '' : ':nomain') : ':new'), args: [a] };
  },
  // Areas.html arPayload.
  commitStorageAreasDraft(t, rnd) {
    const q = R(rnd); let rows = CE.call(t, 'getAreasPage', []).result.map(a => ({ name: a.name, origName: a.name })), did = [];
    if (rows.length > 1 && q.chance(0.35)) { rows.splice(q.int(rows.length), 1); did.push('delete'); }
    if (rows.length && q.chance(0.35)) {
      const r = q.pick(rows), gone = t.areas.map(a => a.name).find(n => !rows.some(x => x.name === n));
      r.name = gone && q.chance(0.5) ? gone : 'Area ' + (++uniq); did.push('rename');
    }
    if (rows.length > 1 && q.chance(0.2)) { const [x, y] = q.shuffle(rows); const s = x.name; x.name = y.name; y.name = s; did.push('swap'); }
    if (q.chance(0.3)) { rows.push({ name: 'Area ' + (++uniq), origName: null }); did.push('add'); }
    if (q.chance(0.3)) { rows = q.shuffle(rows); did.push('order'); }
    return { sig: did.indexOf('delete') >= 0 ? 'with a delete' : 'no delete', args: [rows] };
  },
  // ShelfToSheet.html: load the list, move things, save the whole list.
  commitReorderPickPath(t, rnd) {
    const q = R(rnd), v = q.pick(t.vendors).name, D = shDraft(CE.call(t, 'getShelfPage', [v]).result.path);
    if (!D.groups.length) return null;
    let off = false;
    for (let k = 1 + q.int(4); k > 0; k--) {
      const lists = [D.notYet].concat(D.groups.map(g => g.items)), from = q.pick(lists.filter(l => l.length)); if (!from) return null;
      const it = from.splice(q.int(from.length), 1)[0];
      const allowOff = q.chance(0.25) && from !== D.notYet;
      const to = allowOff ? D.notYet : q.pick(D.groups).items;
      to.splice(q.int(to.length + 1), 0, it);
    }
    const payload = shPayload(D); if (!payload.length) return null;
    const had = new Set(t.pickRows.filter(r => r.vendor === v).map(r => r.id)); payload.forEach(x => had.delete(x.id)); off = had.size > 0;
    return { sig: off ? 'something moved Off' : 'nothing Off', args: [v, payload] };
  },
  commitPlaceBackupVendors() { return { sig: '', args: [] }; }
};

// ---- Shrink a failing scenario: drop items, vendors, areas, card names, extras ----
function shrink(t0, args0, fails) {
  let t = clone(t0), args = clone(args0), again = true;
  const tryT = c => { if (fails(c, args)) { t = c; again = true; return true; } return false; };
  const tryA = c => { if (fails(t, c)) { args = c; again = true; return true; } return false; };
  while (again) {
    again = false;
    for (const it of t.items.slice()) { const c = clone(t); c.items = c.items.filter(x => x.id !== it.id); c.pickRows = c.pickRows.filter(r => r.id !== it.id); tryT(c); }
    for (const v of t.vendors.slice()) {
      const c = clone(t); c.vendors = c.vendors.filter(x => x.name !== v.name); c.pickRows = c.pickRows.filter(r => r.vendor !== v.name);
      for (const it of c.items) { it.eligible = it.eligible.filter(x => x !== v.name); if (it.primaryVendor === v.name) it.primaryVendor = null; if (it.whVendor === v.name) delete it.whVendor; }
      tryT(c);
    }
    for (const it of t.items.slice()) for (const v of it.eligible.slice()) {
      const c = clone(t), x = c.items.find(y => y.id === it.id); if (!x || x.primaryVendor === v) continue;
      x.eligible = x.eligible.filter(y => y !== v); c.pickRows = c.pickRows.filter(r => !(r.id === it.id && r.vendor === v)); tryT(c);
    }
    for (const a of t.areas.slice()) if (!t.pickRows.some(r => r.area === a.name)) { const c = clone(t); c.areas = c.areas.filter(x => x.name !== a.name); tryT(c); }
    for (const it of t.items) for (const k of ['lto', 'whProduct', 'whPlace', 'whVendor']) if (it[k] !== undefined) { const c = clone(t); delete c.items.find(y => y.id === it.id)[k]; tryT(c); }
    for (let i = 0; i < args.length; i++) {
      const walk = (get) => { const arr = get(args[i]); if (!Array.isArray(arr)) return; for (let j = arr.length - 1; j >= 0; j--) { const c = clone(args); get(c[i]).splice(j, 1); tryA(c); } };
      for (const k of [x => x, x => x && x.items, x => x && x.routes, x => x && x.end, x => x && x.putBack, x => x && x.vendors, x => x && x.vendorsAdded, x => x && x.backupsAdded, x => x && x.eligibleVendors]) { try { walk(k); } catch (e) { /* not this shape */ } }
    }
  }
  return { t, args };
}
const show = t => ({ vendors: t.vendors.map(v => v.name).join(', '), areas: t.areas.map(a => a.name).join(', '),
  items: t.items.map(i => i.id + (i.active ? '' : ' INACTIVE') + ' main=' + (i.primaryVendor || 'none') + ' card=[' + i.eligible.join(', ') + ']' + (i.lto ? ' lto' : '') + (i.whProduct ? ' route p' + i.whProduct + '/' + (i.whVendor || '-') : '')),
  rows: t.pickRows.map(r => r.vendor + ' / ' + r.id + ' @ ' + r.area) });

module.exports = { CE, serverApply, FAKE, clone, lc, rng, R, violations, rulesOf, makeTables, G, shrink, show, CE_FILE };
