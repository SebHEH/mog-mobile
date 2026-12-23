'use strict';
// GATE: Order history's Invoices (schema_v28.sql; Donny's picks, 2026-12-01).
// Each vendor a store ordered from on a day is one expected invoice; it counts
// as scanned when MarginEdge has that vendor's invoice (Grok Bot sends them
// through mog_invoices_put) dated after the order's day (schema v33; a
// same-day invoice does not count) up to the same store's
// next order from it. The SQL is pinned by supabase/tests/smoke_v28.sql in
// PGlite; here, against the fake Supabase (fake_supabase.js copies its rules):
//   - the fake gives smoke_v28's own answers on smoke_v28's own data, so the
//     fake can't drift from the SQL unnoticed
//   - the app's Order History (host.js getInvoices) and the phone's History
//     (the DIRECT CLIENT block's getInvoices) give the fake's answer, and
//     installed: false (the "not set up yet" page) before v28 runs
//   - the computer's tab (OrderHistory.html) and the phone's view
//     (invoicesViewHtml_) show the counts and one row per order, a vendor's
//     name escaped, "Not scanned yet" where nothing matched, the vendor
//     filter on the computer, and the not-set-up / not-linked / no-orders
//     states
// Each has a planted-defect control.
//
// Run bare: node tests/invoices.test.js
// A passing run ends with "invoices: ALL PASS".

process.env.TZ = 'UTC';   // the fake's "today" is UTC

const path = require('path');
const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices, sliceConst } = require('./slice_js.js');
const H = require('./phone_harness.js');

const SRC = file => F.source(null, file);
const PIN = '4321';
const NOW = Date.UTC(2026, 10, 8, 15);   // 2026-11-08, after smoke_v28's orders
const WEEK = { dateFrom: '2026-11-01', dateTo: '2026-11-07', vendorFilter: 'ALL' };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The fake, from its source text, so a control can plant a defect in it too.
function loadFake(src) {
  const m = { exports: {} };
  const req = p => require(p.indexOf('./') === 0 ? path.join(__dirname, p) : p);
  new Function('require', 'module', 'exports', '__dirname', src)(req, m, m.exports, __dirname);
  return m.exports;
}

function tables() {
  return {
    vendors: [{ name: 'Sysco', mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }],
    areas: [{ name: 'Walk-in', ord: 10 }],
    items: [{ id: 'ITEM-0001', name: 'Thing', primaryVendor: 'Sysco', pack: 'CS', par: 1, active: true, useMult: true,
              notes: '', sku: '', category: '', eligible: ['Sysco'], seq: 1 }],
    pickRows: [{ vendor: 'Sysco', id: 'ITEM-0001', area: 'Walk-in', shelfOrder: 10, seq: 1 }]
  };
}

// smoke_v28's three stores and nine order lines: zztest28 (BOH) and zztest28f
// (FOH) share MarginEdge location 9000028, zztest28x has its own (9000029).
function makeServer(Fk) {
  const sb = new Fk.FakeSupabase(NOW);
  for (const slug of ['zztest28', 'zztest28f', 'zztest28x']) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    s.pins = { pin: PIN };
    s.editorDirect = true;
    s.phoneDirect = true;
    s.profile = { timeZone: 'America/New_York', location: 'ZZ Smoke 28', abbr: 'ZZ28', concept: 'roll-play' };
    s.tables = Fk.checkCatalogTables(tables());
    s.version = 1;
    s.catalog = Fk.catalogFromTables(s);
    s.state = { cycleDate: '2026-11-07', dayOfWeek: 'Sat', emergencyOverride: false, vendorPicks: {}, todaysLog: [] };
  }
  const order = (slug, day, vendor, qty) => sb.stores.get(slug).log.push(
    { cycleDate: day, seq: 1, vendor, id: 'ITEM-0001', name: 'Thing', pack: '', area: '', onHandPrev: null, qty, loggedAt: null });
  order('zztest28', '2026-11-02', 'Sysco', 2);
  order('zztest28', '2026-11-02', 'Sysco', 1);
  order('zztest28', '2026-11-03', 'Sysco', 1);
  order('zztest28', '2026-11-04', 'B&T', 1);
  order('zztest28', '2026-11-05', 'Baldor', 1);
  order('zztest28', '2026-11-06', 'Chef Center', 0);
  order('zztest28f', '2026-11-02', 'Sysco', 1);
  order('zztest28f', '2026-11-04', 'Amazon', 1);
  order('zztest28x', '2026-11-02', 'Sysco', 1);
  return sb;
}

const inv = (id, vendor, day, total, number, status) => ({ orderId: id, vendorName: vendor, vendorId: '82390', invoiceNumber: number || null,
  invoiceDate: day, createdDate: '2026-11-08', status: status || 'CLOSED', orderTotal: total });
const SMOKE_INVOICES = [
  inv('zz28-a0', 'Sysco', '2026-11-01', '10', 'S-0'),
  inv('zz28-a1', 'Sysco', '2026-11-03', '100.50', 'S-1'),
  inv('zz28-a2', 'SYSCO', '2026-11-03', '90', 'S-2'),
  inv('zz28-a3', 'Sysco', '2026-11-04', 'abc', 'S-3', 'IMAGE_PENDING'),
  inv('zz28-a4', 'Baldor Specialty Foods Inc.', '2026-11-06', '50', 'B-1'),
  inv('zz28-a5', 'B&T Distributors, LLC', '2026-11-05', '40', 'BT-1'),
  inv('zz28-a6', 'Sysco', '2026-11-03', '-25', 'S-CR'),
  { orderId: '', vendorName: 'Sysco', invoiceDate: '2026-11-03' },
  { orderId: 'zz28-bad1', vendorName: '  ', invoiceDate: '2026-11-03' },
  { orderId: 'zz28-bad2', vendorName: 'Sysco', invoiceDate: '2026-02-30' },
  'just text'
];
const matched = (r, day, vendor) => { const o = ((r && r.data && r.data.orders) || []).find(x => x.date === day && x.vendor === vendor); return o ? (o.invoice ? o.invoice.number : null) : undefined; };

// Part 1: the fake against smoke_v28's own answers.
function fakeProblems(Fk) {
  const out = [];
  const bad = (what, detail) => out.push('fake: ' + what + (detail ? ' (' + JSON.stringify(detail).slice(0, 160) + ')' : ''));
  const sb = makeServer(Fk);
  const tok = slug => sb.handle('mog_editor_login', { p_slug: slug, p_pin: PIN }).data.token;
  const t28 = tok('zztest28'), t28f = tok('zztest28f'), t28x = tok('zztest28x');
  const read = (t, from, to) => sb.handle('mog_invoices', { p_token: t, p_from: from, p_to: to });
  const put = (key, unit, rows, name) => sb.handle('mog_invoices_put', { p_key: key, p_unit: unit, p_unit_name: name || '', p_invoices: rows });

  let r = read(t28, '2026-11-01', '2026-11-07');
  if (!(r.ok && r.data.linked === false && r.data.expected === 0 && r.data.orders.length === 0)) bad('not linked', r);
  sb.meLink(9000028, 'zztest28'); sb.meLink(9000028, 'zztest28f'); sb.meLink(9000029, 'zztest28x');

  if (put('anything', 9000028, []).error !== 'BAD_INTAKE_KEY') bad('no key set');
  const key = sb.meNewKey();
  if (!/^[0-9a-f]{64}$/.test(key)) bad('the key', key);
  if (put('not-the-key', 9000028, []).error !== 'BAD_INTAKE_KEY' || put(null, 9000028, []).error !== 'BAD_INTAKE_KEY') bad('a wrong key');
  if (put(key, 9999999, []).error !== 'UNKNOWN_UNIT') bad('an unknown location');
  if (put(key, 9000028, { orderId: 'zz28-x' }).error !== 'REJECTED: invoices must be a list') bad('not a list');
  r = put(key, 9000028, Array.from({ length: 2001 }, (_, i) => inv('zz28-many-' + i, 'Sysco', '2026-11-03', '1')));
  if (r.error !== 'REJECTED: at most 2000 invoices per call' || sb.me.invoices.has('zz28-many-0')) bad('2001 invoices', r);

  r = put(key, 9000028, SMOKE_INVOICES, 'ZZ Smoke 28 location');
  if (!(r.ok && r.data.inserted === 7 && r.data.updated === 0 &&
        same(r.data.skipped.map(s => s.reason), ['no orderId', 'no vendorName', 'no invoiceDate', 'not an invoice']))) bad('the first put', r);
  const a1 = sb.me.invoices.get('zz28-a1'), a3 = sb.me.invoices.get('zz28-a3');
  if (!(a1 && a1.total === 100.5 && a1.added === '2026-11-08' && a1.vendorKey === 'sysco' && a3 && a3.total === null)) bad('fields kept', [a1, a3]);
  if (!sb.me.units.filter(u => u.unit === 9000028).every(u => u.name === 'ZZ Smoke 28 location')) bad('the location name');
  r = put(key, 9000028, [inv('zz28-a3', 'Sysco', '2026-11-04', '80', 'S-3', 'CLOSED')]);
  if (!(r.data.inserted === 0 && r.data.updated === 1 && sb.me.invoices.get('zz28-a3').status === 'CLOSED')) bad('sending again', r);
  put(key, 9000029, [inv('zz28-b1', 'Sysco', '2026-11-03', '70', 'X-1')]);

  r = read(t28, '2026-11-01', '2026-11-07');
  if (!(r.data.linked && r.data.expected === 4 && r.data.scanned === 2)) bad('BOH counts', r.data);
  if (!same(r.data.orders.map(o => o.date), ['2026-11-05', '2026-11-04', '2026-11-03', '2026-11-02'])) bad('BOH order', r.data.orders);
  if (matched(r, '2026-11-02', 'Sysco') !== 'S-1' || matched(r, '2026-11-03', 'Sysco') !== 'S-3') bad('BOH Sysco', r.data.orders);
  if (matched(r, '2026-11-04', 'B&T') !== null || matched(r, '2026-11-05', 'Baldor') !== null) bad('BOH before aliases', r.data.orders);
  const o3 = r.data.orders.find(o => o.date === '2026-11-03').invoice;
  if (!(o3.date === '2026-11-04' && o3.added === '2026-11-08' && o3.status === 'CLOSED' && o3.total === 80)) bad('the invoice fields', o3);
  r = read(t28f, '2026-11-01', '2026-11-07');
  if (!(r.data.expected === 2 && r.data.scanned === 1 && matched(r, '2026-11-02', 'Sysco') === 'S-2' && matched(r, '2026-11-04', 'Amazon') === null)) bad('FOH', r.data);
  r = read(t28x, '2026-11-01', '2026-11-07');
  if (!(r.data.expected === 1 && matched(r, '2026-11-02', 'Sysco') === 'X-1')) bad('another location', r.data);
  r = read(t28, '2026-11-03', '2026-11-07');
  if (!(r.data.expected === 3 && matched(r, '2026-11-03', 'Sysco') === 'S-3')) bad('the window', r.data);

  sb.meAlias('Baldor Specialty Foods Inc.', 'Baldor'); sb.meAlias('B&T Distributors LLC', 'B&T');
  r = read(t28, '2026-11-01', '2026-11-07');
  if (!(r.data.scanned === 4 && matched(r, '2026-11-04', 'B&T') === 'BT-1' && matched(r, '2026-11-05', 'Baldor') === 'B-1')) bad('aliases', r.data);

  // A window that ends before the next order: FOH orders Amazon again on 11-06, its invoice is dated 11-07.
  sb.stores.get('zztest28f').log.push({ cycleDate: '2026-11-06', seq: 1, vendor: 'Amazon', id: 'ITEM-0001', name: 'Thing', pack: '', area: '',
                                        onHandPrev: null, qty: 1, loggedAt: null });
  put(key, 9000028, [inv('zz28-c1', 'Amazon.com', '2026-11-07', '30', 'AMZ-1')]);
  r = read(t28f, '2026-11-01', '2026-11-05');
  if (!(r.data.expected === 2 && r.data.scanned === 1 && matched(r, '2026-11-04', 'Amazon') === null)) bad('a window ending before the next order', r.data);
  r = read(t28f, '2026-11-01', '2026-11-07');
  if (!(r.data.expected === 3 && r.data.scanned === 2 && matched(r, '2026-11-06', 'Amazon') === 'AMZ-1' &&
        matched(r, '2026-11-04', 'Amazon') === null)) bad('the next order\'s own invoice', r.data);

  if (read('bogus', '2026-11-01', '2026-11-07').error !== 'SESSION_EXPIRED') bad('a bogus token');
  if (read(t28, '2026-11-07', '2026-11-01').error !== 'REJECTED: the start date is after the end date') bad('start after end');
  r = read(t28, null, null);
  if (!(r.ok && r.data.to === r.data.today && (Date.parse(r.data.to) - Date.parse(r.data.from)) / 86400000 === 90)) bad('the default window', r.data);

  const vk = Fk.vendorKey;
  if (!(vk('Gold Crust Baking Co., Inc.') === 'gold crust baking' && vk('The Chef Warehouse') === 'chef warehouse' &&
        vk('B&T Distributors LLC') === 'b t distributors' && vk('Amazon.com') === 'amazon' && vk('  SYSCO ') === 'sysco' && vk(null) === '')) bad('vendor_key');

  // schema v33: an invoice dated the order's own day does not match it. 11-02's
  // Sysco keeps S-1 (dated 11-03); an order whose only invoice is that day stays missing.
  put(key, 9000028, [inv('zz28-same', 'Sysco', '2026-11-02', '15', 'S-SAME')]);
  sb.stores.get('zztest28').log.push({ cycleDate: '2026-11-07', seq: 1, vendor: 'Depot', id: 'ITEM-0001', name: 'Thing', pack: '', area: '',
                                      onHandPrev: null, qty: 1, loggedAt: null });
  sb.stores.get('zztest28').log.push({ cycleDate: '2026-11-06', seq: 1, vendor: 'CreditOnly', id: 'ITEM-0001', name: 'Thing', pack: '', area: '',
                                      onHandPrev: null, qty: 1, loggedAt: null });
  put(key, 9000028, [inv('zz28-depot', 'Depot', '2026-11-07', '12', 'D-SAME'),
                     inv('zz28-cronly', 'CreditOnly', '2026-11-07', '-8', 'CR-ONLY')]);
  r = read(t28, '2026-11-01', '2026-11-07');
  if (matched(r, '2026-11-02', 'Sysco') !== 'S-1') bad('a same-day invoice does not take 11-02 (it keeps S-1)', r.data && r.data.orders);
  if (matched(r, '2026-11-07', 'Depot') !== null) bad('an order whose only invoice is the same day stays missing', matched(r, '2026-11-07', 'Depot'));
  if (matched(r, '2026-11-06', 'CreditOnly') !== null) bad('a credit is not an order\'s invoice', matched(r, '2026-11-06', 'CreditOnly'));
  sb.stores.get('zztest28').log.pop();
  sb.stores.get('zztest28').log.pop();
  sb.me.invoices.delete('zz28-same');
  sb.me.invoices.delete('zz28-depot');
  sb.me.invoices.delete('zz28-cronly');
  return { out, sb, key };
}

// schema v35: a removed invoice is not scanned. Its own server, so smoke_v28's rows stay as they were.
function deletionProblems(Fk) {
  const out = [];
  const bad = (what, detail) => out.push('removed: ' + what + (detail ? ' (' + JSON.stringify(detail).slice(0, 180) + ')' : ''));
  const sb = makeServer(Fk);
  sb.meLink(9000028, 'zztest28');
  sb.meLink(9000029, 'zztest28x');
  const key = sb.meNewKey();
  const put = (unit, rows) => sb.handle('mog_invoices_put', { p_key: key, p_unit: unit, p_unit_name: '', p_invoices: rows });
  const mark = (unit, rows) => sb.handle('mog_invoices_deleted', { p_key: key, p_unit: unit, p_deleted: rows });
  const sweep = (from, to, ids) => sb.handle('mog_invoices_sweep', { p_key: key, p_unit: 9000028, p_from: from, p_to: to, p_order_ids: ids });
  const order = (day, vendor) => sb.stores.get('zztest28').log.push(
    { cycleDate: day, seq: 1, vendor, id: 'ITEM-0001', name: 'Thing', pack: '', area: '', onHandPrev: null, qty: 1, loggedAt: null });
  order('2026-12-01', 'ZZ35 Sysco');
  order('2026-12-02', 'ZZ35 Baldor');
  order('2026-12-03', 'ZZ35 Chef');
  // A fresh sign-in each time: the sweeps below move the clock a day on.
  const read = () => sb.handle('mog_invoices', { p_token: sb.handle('mog_editor_login', { p_slug: 'zztest28', p_pin: PIN }).data.token,
                                                 p_from: '2026-12-01', p_to: '2026-12-07' });
  const row = id => sb.me.invoices.get(id);

  if (sb.handle('mog_invoices_deleted', { p_key: 'nope', p_unit: 9000028, p_deleted: [] }).error !== 'BAD_INTAKE_KEY') bad('a wrong key on a notice');
  if (sb.handle('mog_invoices_sweep', { p_key: '', p_unit: 9000028, p_from: '2026-12-01', p_to: '2026-12-21', p_order_ids: [] }).error !== 'BAD_INTAKE_KEY') bad('a blank key on a sweep');

  put(9000028, [
    inv('zz35-aold', 'ZZ35 Sysco', '2026-12-02', '11', 'AOLD-1'),
    inv('zz35-live', 'ZZ35 Sysco', '2026-12-02', '40', 'LIVE-1'),
    inv('zz35-gone', 'ZZ35 Baldor', '2026-12-03', '20', 'GONE-1'),
    inv('zz35-miss', 'ZZ35 Chef', '2026-12-04', '30', 'MISS-1'),
    inv('zz35-miss2', 'ZZ35 Other', '2026-12-04', '31', 'MISS-2'),
    inv('zz35-out', 'ZZ35 Sysco', '2026-10-01', '5', 'OUT-1'),
    inv('zz35-s1', 'ZZ35 Filler', '2026-12-20', '1', 'S-1'),
    inv('zz35-s2', 'ZZ35 Filler', '2026-12-20', '1', 'S-2'),
    inv('zz35-s3', 'ZZ35 Filler', '2026-12-20', '1', 'S-3'),
    inv('zz35-s4', 'ZZ35 Filler', '2026-12-20', '1', 'S-4')
  ]);

  let r = mark(9000029, [{ orderId: 'zz35-gone', reason: 'missing page' }]);
  if (!(r.ok && r.data.marked === 0 && same(r.data.unknown, ['zz35-gone']) && !row('zz35-gone').deletedAt)) bad('wrong unit marks nothing', r);
  r = mark(9000028, [
    { orderId: 'zz35-aold', reason: 'unclear image' },
    { orderId: 'zz35-gone', reason: 'missing page' },
    { orderId: 'zz35-nope', reason: 'missing page' }
  ]);
  if (!(r.ok && r.data.marked === 2 && same(r.data.unknown, ['zz35-nope']) && !sb.me.invoices.has('zz35-nope'))) bad('unknown id reported, not created', r);
  if (!(row('zz35-gone').deletedSource === 'email' && row('zz35-gone').deletedReason === 'missing page' && row('zz35-aold').deletedReason === 'unclear image')) bad('the reason is kept');

  r = sweep('2026-12-15', '2026-12-21', ['zz35-s1']);
  if (r.error !== 'REJECTED: invoice list looks partial (1 ids, 1 matching, for 4 in-window invoices); nothing flagged' || row('zz35-s4').missingCount !== 0) bad('a short list is refused', r);
  r = sweep('2026-12-15', '2026-12-21', ['zz35-s1', 'zz35-s2', 'zz35-s3']);
  if (!(r.ok && r.data.flagged === 0 && row('zz35-s4').missingCount === 1 && !row('zz35-s4').deletedAt)) bad('the first absence does not flag', r);
  if (row('zz35-out').missingCount !== 0 || row('zz35-out').deletedAt) bad('an invoice outside the window is untouched', row('zz35-out'));
  // v43 (audit #110): the same list again that day counts nothing; the next day's does.
  r = sweep('2026-12-15', '2026-12-21', ['zz35-s1', 'zz35-s2', 'zz35-s3']);
  if (!(r.ok && r.data.missed === 0 && r.data.flagged === 0 && row('zz35-s4').missingCount === 1 && !row('zz35-s4').deletedAt)) bad('a second list the same day counts again', r);
  sb.nowMs += 86400000;
  r = sweep('2026-12-15', '2026-12-21', ['zz35-s1', 'zz35-s2', 'zz35-s3']);
  if (!(r.ok && r.data.flagged === 1 && row('zz35-s4').deletedSource === 'sweep' && row('zz35-s4').deletedReason === 'No longer in MarginEdge')) bad('the second absence flags', r);
  r = sweep('2026-12-15', '2026-12-21', ['zz35-s1', 'zz35-s2', 'zz35-s3', 'zz35-s4']);
  if (!(r.ok && r.data.revived === 1 && !row('zz35-s4').deletedAt && row('zz35-s4').missingCount === 0)) bad('present again clears a sweep flag', r);

  sweep('2026-12-03', '2026-12-05', ['zz35-miss2']);
  sb.nowMs += 86400000;
  r = sweep('2026-12-03', '2026-12-05', ['zz35-miss2']);
  if (!(r.ok && row('zz35-miss').deletedSource === 'sweep' && row('zz35-out').missingCount === 0)) bad('two absences flag the in-window invoice only', r);

  r = read();
  const at = (day, vendor) => (r.data.orders || []).find(o => o.date === day && o.vendor === vendor);
  const sys = at('2026-12-01', 'ZZ35 Sysco'), bal = at('2026-12-02', 'ZZ35 Baldor'), chef = at('2026-12-03', 'ZZ35 Chef');
  if (!(r.data.expected === 3 && r.data.scanned === 1 && r.data.deleted === 2)) bad('counts keep scanned and deleted apart', r.data);
  if (!(sys && sys.invoice && sys.invoice.number === 'LIVE-1' && !sys.deleted)) bad('a live invoice wins', sys);
  if (!(bal && !bal.invoice && bal.deleted && bal.deleted.source === 'email' && bal.deleted.number === 'GONE-1' && bal.deleted.reason === 'missing page' && bal.deleted.deleted === '2026-11-08')) bad('a deleted-only order', bal);
  if (!(chef && !chef.invoice && chef.deleted && chef.deleted.source === 'sweep' && chef.deleted.number === 'MISS-1')) bad('a sweep-only order', chef);

  put(9000028, [inv('zz35-gone', 'ZZ35 Baldor', '2026-12-03', '20', 'GONE-1')]);
  if (row('zz35-gone').deletedAt || row('zz35-gone').missingCount !== 0) bad('sending the invoice again clears the flag');
  if (row('zz35-aold').deletedSource !== 'email') bad('a different flagged invoice stays flagged');
  r = read();
  const bal2 = (r.data.orders || []).find(o => o.date === '2026-12-02' && o.vendor === 'ZZ35 Baldor');
  if (!(r.data.scanned === 2 && r.data.deleted === 1 && bal2 && bal2.invoice && bal2.invoice.number === 'GONE-1' && !bal2.deleted)) bad('the order scans again', r.data);
  return out;
}

// The editor page's host, as editor_host.test.js builds it.
function makeTab(sb, srcOf) {
  const store = new Map();
  const ctx = {
    console: { log() {}, info() {}, warn() {}, error() {} },   // host.js logs the raw text of what it puts in words (audit #70)
    setTimeout, clearTimeout, AbortController, URLSearchParams,
    fetch: sb.fetchFn(),
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    location: { search: '', hash: '', href: '', reload() {}, replace() {} },
    document: { body: null, head: null, getElementById: () => null }
  };
  ctx.window = ctx;
  ctx.MOG_SUPABASE = { url: H.SB_URL, key: 'pub', slug: 'zztest28' };
  ctx.MOG_EDITOR_PAGE = 'history';
  vm.createContext(ctx);
  vm.runInContext(srcOf('apps-script/OrderMath.gs'), ctx, { filename: 'orderMath.js' });
  vm.runInContext(srcOf('template/editor/catalogEdit.js'), ctx);
  vm.runInContext(srcOf('template/editor/host.js'), ctx);
  const rpc = (name, ...args) => new Promise((resolve, reject) =>
    ctx.google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[name](...args));
  return {
    signIn: async () => (await rpc('editorAuth', PIN)).token,
    tool: async (token, fn, ...args) => (await rpc('webedit_call', token, fn, args, { envelope: 1 })).result
  };
}

// Part 2: the computer's host and the phone, against the fake.
async function clientProblems(Fk, srcOf, sb) {
  const out = [];
  const want = Object.assign({ installed: true }, sb.invoicesFor('zztest28', WEEK.dateFrom, WEEK.dateTo, sb.today()));
  const tab = makeTab(sb, srcOf);
  const token = await tab.signIn();
  let got;
  try { got = await tab.tool(token, 'getInvoices', WEEK); } catch (e) { got = { error: e.message }; }
  if (!same(got, want)) out.push('host: getInvoices isn\'t the fake\'s answer: ' + JSON.stringify(got).slice(0, 160));
  sb.httpFor.mog_invoices = 404;
  try { got = await tab.tool(token, 'getInvoices', WEEK); } catch (e) { got = { error: e.message }; }
  if (!same(got, { installed: false })) out.push('host: before v28 it should answer installed: false, got ' + JSON.stringify(got).slice(0, 120));
  delete sb.httpFor.mog_invoices;

  const phone = H.makePhone(H.phoneScript(srcOf), sb, () => '{}', { slug: 'zztest28', pin: PIN });
  let r = await phone.answer('getInvoices', { dateFrom: WEEK.dateFrom, dateTo: WEEK.dateTo });
  if (!(r.ok && same(r.data, want))) out.push('phone: getInvoices isn\'t the fake\'s answer: ' + JSON.stringify(r).slice(0, 160));
  sb.httpFor.mog_invoices = 404;
  r = await phone.answer('getInvoices', { dateFrom: WEEK.dateFrom, dateTo: WEEK.dateTo });
  if (!(r.ok && same(r.data, { installed: false }))) out.push('phone: before v28 it should answer installed: false, got ' + JSON.stringify(r).slice(0, 120));
  delete sb.httpFor.mog_invoices;
  if (phone.calls.exec.length) out.push('phone: called /exec');
  return { out, data: want };
}

const escapeHtml = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const count = (s, re) => (String(s).match(re) || []).length;
// The answer drawn: the fake's, plus two orders nothing matched, one whose vendor's name needs escaping.
const withOdd = data => Object.assign({}, data, { orders: data.orders.concat([
  { date: '2026-10-31', vendor: 'Sysco', invoice: null },
  { date: '2026-11-01', vendor: '<b>Odd</b> & Co', invoice: null }]) });

// Part 3: the phone's view and the computer's tab, drawn.
function viewProblems(srcOf, data) {
  const out = [];
  const shown = withOdd(data).orders;
  const EXP = shown.length, SCAN = shown.filter(o => o.invoice).length, MISS = EXP - SCAN;
  const DAYS = new Set(shown.map(o => o.date)).size;
  const SYSCO = shown.filter(o => o.vendor === 'Sysco');
  if (MISS < 2 || SCAN < 2) return ['the drawn answer should hold at least 2 scanned and 2 missing orders: ' + EXP + '/' + SCAN];
  // The phone: invoicesViewHtml_ and its switch, with the page's escapeHtml (an arrow slices() can't lift).
  try {
    const html = srcOf('template/index.html');
    if (html.indexOf(".replace(/\"/g, '&quot;').replace(/'/g, '&#39;');") < 0) return ['index.html\'s escapeHtml changed: update the copy here'];
    const ctx = { state: { historyMode: 'invoices' }, t: k => k, escapeHtml, formatHistoryDate: d => d };
    vm.createContext(ctx);
    vm.runInContext(slices(html, ['invoicesViewHtml_', 'historyTabsHtml_']), ctx);
    const v = ctx.invoicesViewHtml_(withOdd(data));
    const nums = (v.match(/class="inv-num">(\d+)</g) || []).map(x => Number(/>(\d+)</.exec(x)[1]));
    if (!same(nums, [EXP, SCAN, MISS, 0])) out.push('phone view: counts should be ' + [EXP, SCAN, MISS, 0] + ' (expected, scanned, not scanned, deleted): ' + JSON.stringify(nums));
    if (count(v, /class="inv-row/g) !== EXP || count(v, /class="inv-row missing"/g) !== MISS) out.push('phone view: one row per order, the missing ones marked');
    if (count(v, />invNotScanned</g) !== MISS || v.indexOf('#S-1') < 0) out.push('phone view: "Not scanned yet" on each missing order, and the invoice number');
    if (count(v, /class="area-header"/g) !== DAYS) out.push('phone view: one day header per order day');
    if (v.indexOf('&lt;b&gt;Odd&lt;/b&gt; &amp; Co') < 0 || v.indexOf('<b>Odd</b>') >= 0) out.push('phone view: a vendor\'s name isn\'t escaped');
    if (v.indexOf('class="hist-tab active" data-hist-mode="invoices"') < 0) out.push('phone view: the switch isn\'t on Invoices');
    if (ctx.invoicesViewHtml_({ installed: false }).indexOf('invNotSetUp') < 0) out.push('phone view: not set up');
    if (ctx.invoicesViewHtml_({ installed: true, linked: false, orders: [] }).indexOf('invNotLinked') < 0) out.push('phone view: not linked');
    if (ctx.invoicesViewHtml_({ installed: true, linked: true, orders: [] }).indexOf('invNoOrders') < 0) out.push('phone view: no orders');
    const flagged = ctx.invoicesViewHtml_({ installed: true, linked: true, orders: [
      { date: '2026-11-04', vendor: 'Baldor', invoice: null, deleted: { number: 'G-1', source: 'email', reason: 'missing page', deleted: '2026-12-08' } },
      { date: '2026-11-05', vendor: 'Chef', invoice: null, deleted: { number: 'C-1', source: 'sweep', reason: 'No longer in MarginEdge', deleted: '2026-12-07' } }
    ] });
    const fn = (flagged.match(/class="inv-num">(\d+)</g) || []).map(x => Number(/>(\d+)</.exec(x)[1]));
    if (!same(fn, [2, 0, 0, 2])) out.push('phone view: deleted is its own count: ' + JSON.stringify(fn));
    if (flagged.indexOf('invDeletedEmail #G-1') < 0 || flagged.indexOf('invDeletedSweep #C-1') < 0) out.push('phone view: the two removal labels');
    if (flagged.indexOf('missing page · 2026-12-08') < 0 || flagged.indexOf('class="inv-row deleted"') < 0) out.push('phone view: the reason and date are on the row');
    if (flagged.indexOf('invNotScanned') >= 0 || flagged.indexOf('class="inv-row missing"') >= 0) out.push('phone view: a flagged invoice is not "not scanned"');
  } catch (e) { out.push('phone view did not load: ' + e.message); }

  // The computer: OrderHistory.html's invoiceRows / invoicesTableHtml / invStatus.
  try {
    const page = srcOf('apps-script/OrderHistory.html');
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext('var LANG = "en";\n' + sliceConst(page, 'T') + '\n' +
      slices(page, ['t', 'esc', 'fmtDateDisplay', 'invoiceRows', 'invStatus', 'invoicesTableHtml', 'getFilters']), ctx);
    // Custom dates picked the wrong way round are read as the same window (audit #70).
    const box = { 'vendor-filter': 'ALL', 'date-from': '2026-12-20', 'date-to': '2026-12-01' };
    ctx.document = { getElementById: id => ({ value: box[id] }) };
    const f = ctx.getFilters();
    box['date-to'] = '';
    const open = ctx.getFilters();
    if (!same([f.dateFrom, f.dateTo, open.dateFrom, open.dateTo], ['2026-12-01', '2026-12-20', '2026-12-20', ''])) out.push('tab: the dates sent: ' + JSON.stringify([f, open]));
    const all = ctx.invoiceRows(withOdd(data), 'ALL'), sysco = ctx.invoiceRows(withOdd(data), 'Sysco');
    if (!same([all.expected, all.scanned, all.missing], [EXP, SCAN, MISS])) out.push('tab: counts ' + JSON.stringify([all.expected, all.scanned, all.missing]));
    if (!same([sysco.expected, sysco.scanned], [SYSCO.length, SYSCO.filter(o => o.invoice).length]) || sysco.orders.some(o => o.vendor !== 'Sysco')) {
      out.push('tab: the vendor filter: ' + JSON.stringify([sysco.expected, sysco.scanned]));
    }
    const table = ctx.invoicesTableHtml(all.orders);
    if (count(table, /<tr class="inv-(scanned|missing)">/g) !== EXP || count(table, /<tr class="inv-missing">/g) !== MISS) out.push('tab: one row per order, the missing ones marked');
    if (count(table, /Not scanned yet/g) !== MISS || table.indexOf('S-1') < 0) out.push('tab: "Not scanned yet" on each missing order, and the invoice number');
    if (table.indexOf('&lt;b&gt;Odd&lt;/b&gt; &amp; Co') < 0 || table.indexOf('<b>Odd</b>') >= 0) out.push('tab: a vendor\'s name isn\'t escaped');
    if (ctx.invStatus('IMAGE_PENDING') !== 'Image pending' || ctx.invStatus('') !== '—') out.push('tab: the status in words');
    vm.runInContext('LANG = "es"', ctx);
    if (count(ctx.invoicesTableHtml(all.orders), /Sin escanear/g) !== MISS) out.push('tab: Spanish');
    const flaggedOrders = [
      { date: '2026-11-04', vendor: 'Baldor', invoice: null, deleted: { number: 'G-1', source: 'email', reason: 'missing page', deleted: '2026-12-08' } },
      { date: '2026-11-05', vendor: 'Chef', invoice: null, deleted: { number: 'C-1', source: 'sweep', reason: 'No longer in MarginEdge', deleted: '2026-12-07' } }
    ];
    const flaggedRows = ctx.invoiceRows({ orders: flaggedOrders }, 'ALL');
    if (!same([flaggedRows.expected, flaggedRows.scanned, flaggedRows.missing, flaggedRows.deleted], [2, 0, 0, 2])) out.push('tab: deleted is its own count');
    const flaggedTable = ctx.invoicesTableHtml(flaggedOrders);
    if (flaggedTable.indexOf('Eliminada en MarginEdge #G-1') < 0 || flaggedTable.indexOf('Ya no está en MarginEdge #C-1') < 0) out.push('tab: Spanish removal labels');
    if (flaggedTable.indexOf('title="missing page · 2026-12-08"') < 0 || flaggedTable.indexOf('inv-deleted-tag') < 0) out.push('tab: the reason and date are the tooltip');
    if (flaggedTable.indexOf('Sin escanear') >= 0 || flaggedTable.indexOf('inv-missing') >= 0) out.push('tab: a flagged invoice is not the missing tag');
    vm.runInContext('LANG = "en"', ctx);
    if (ctx.invoicesTableHtml(flaggedOrders).indexOf('Deleted in MarginEdge #G-1') < 0) out.push('tab: English removal label');
  } catch (e) { out.push('the tab did not load: ' + e.message); }
  return out;
}

async function problems(srcOf) {
  let Fk;
  try { Fk = loadFake(srcOf('tests/fake_supabase.js')); } catch (e) { return ['the fake did not load: ' + e.message]; }
  const one = fakeProblems(Fk);
  if (one.out.length) return one.out;
  const removed = deletionProblems(Fk);
  if (removed.length) return removed;
  const two = await clientProblems(Fk, srcOf, one.sb);
  return two.out.concat(viewProblems(srcOf, two.data));
}

const CONTROLS = [
  { name: 'the fake counts a miss on every list, not once a day (v43)', file: 'tests/fake_supabase.js',
    find: '    } else if (!i.deletedAt && !(i.missingCount && i.missedOn === this.today())) {', replace: '    } else if (!i.deletedAt) {' },
  { name: 'the fake matches an invoice on the order\'s own day', file: 'tests/fake_supabase.js',
    find: 'i.date > o.date && i.date <= lastDay', replace: 'i.date >= o.date && i.date <= lastDay' },
  { name: 'the fake counts a credit as an order\'s invoice', file: 'tests/fake_supabase.js',
    find: 'filter(i => units.indexOf(i.unit) >= 0 && !(i.total !== null && i.total < 0))', replace: 'filter(i => units.indexOf(i.unit) >= 0)' },
  { name: 'the fake lets BOH and FOH share an invoice', file: 'tests/fake_supabase.js',
    find: '    if (pick) used.add(pick.id);\n', replace: '' },
  { name: 'the fake ends a window\'s last orders at the window', file: 'tests/fake_supabase.js',
    find: 'r.cycleDate < lo || r.cycleDate > hi)', replace: 'r.cycleDate < lo || r.cycleDate > to)' },
  { name: 'the fake counts orders after the window', file: 'tests/fake_supabase.js',
    find: 'if (o.slug !== slug || o.date < from || o.date > to) continue;', replace: 'if (o.slug !== slug || o.date < from) continue;' },
  { name: 'host.js: no "not set up yet" before v28', file: 'template/editor/host.js',
    find: "        if (/HTTP 404/.test(String(e && e.message))) return { installed: false };\n", replace: '' },
  { name: 'host.js: the dates swapped', file: 'template/editor/host.js',
    find: "r = await rpc('mog_invoices', { p_token: H.token, p_from: f.dateFrom || null, p_to: f.dateTo || null });",
    replace: "r = await rpc('mog_invoices', { p_token: H.token, p_from: f.dateTo || null, p_to: f.dateFrom || null });" },
  { name: 'phone: "not set up yet" says installed', file: 'template/index.html',
    find: "          if (!/HTTP 404/.test(String(e && e.message))) throw e;\n          data = { installed: false };",
    replace: "          if (!/HTTP 404/.test(String(e && e.message))) throw e;\n          data = { installed: true, linked: false, orders: [] };" },
  { name: 'phone view: scanned shows the expected count', file: 'template/index.html',
    find: "stat(scanned, 'invScanned', 'ok')", replace: "stat(orders.length, 'invScanned', 'ok')" },
  { name: 'phone view: the vendor\'s name unescaped', file: 'template/index.html',
    find: "'<span class=\"inv-vendor\">' + escapeHtml(o.vendor) + '</span>'", replace: "'<span class=\"inv-vendor\">' + o.vendor + '</span>'" },
  { name: 'tab: dates the wrong way round are refused', file: 'apps-script/OrderHistory.html',
    find: 'var turned = from && to && from > to;', replace: 'var turned = false;' },
  { name: 'tab: the vendor filter ignored', file: 'apps-script/OrderHistory.html',
    find: "    if (vendorFilter && vendorFilter !== 'ALL') orders = orders.filter(function(o) { return o.vendor === vendorFilter; });\n", replace: '' },
  { name: 'tab: no "Not scanned yet" tag', file: 'apps-script/OrderHistory.html',
    find: "'<td colspan=\"3\"><span class=\"inv-missing-tag\">' + esc(t('notScanned')) + '</span></td>'", replace: "'<td colspan=\"3\"></td>'" },
  { name: 'tab: the vendor\'s name unescaped', file: 'apps-script/OrderHistory.html',
    find: "html += '<td class=\"col-vendor\">' + esc(o.vendor) + '</td>';", replace: "html += '<td class=\"col-vendor\">' + o.vendor + '</td>';" },
  { name: 'the fake treats a flagged invoice as live', file: 'tests/fake_supabase.js',
    find: 'const pick = pickOf(invoices.filter(i => !i.deletedAt));', replace: 'const pick = pickOf(invoices);' },
  { name: 'the fake flags an invoice on the first absence', file: 'tests/fake_supabase.js',
    find: 'if (i.missingCount >= 2) {', replace: 'if (i.missingCount >= 1) {' },
  { name: 'the fake accepts a short sweep list', file: 'tests/fake_supabase.js',
    find: 'if (live > 0 && (ids.length * 2 < live', replace: 'if (false && (ids.length * 2 < live' },
  { name: 'the fake keeps a flag when the invoice is sent again', file: 'tests/fake_supabase.js',
    find: 'deletedAt: null, deletedReason: null, deletedSource: null, missingCount: 0',
    replace: 'deletedAt: (me.invoices.get(id) || {}).deletedAt || null, deletedReason: (me.invoices.get(id) || {}).deletedReason || null, deletedSource: (me.invoices.get(id) || {}).deletedSource || null, missingCount: (me.invoices.get(id) || {}).missingCount || 0' },
  { name: 'phone view: a flagged invoice shows as not scanned', file: 'template/index.html',
    find: "'<span class=\"inv-state deleted\">' + escapeHtml(label) +", replace: "'<span class=\"inv-state\">' + escapeHtml(t('invNotScanned')) +" },
  { name: 'tab: a flagged invoice shows as not scanned', file: 'apps-script/OrderHistory.html',
    find: '      } else if (del) {', replace: '      } else if (false) {' }
];

(async () => {
  let failed = 0;
  const main = await problems(SRC);
  if (main.length) { failed++; console.log('FAIL  ' + main.join('\n      ')); }
  else console.log('PASS  invoices: the fake gives smoke_v28\'s answers; host.js and the phone give the fake\'s, and "not set up yet" ' +
                   'before v28; the tab and the phone view show the counts, a row per order, escaped names, the filter and the empty states');
  for (const c of CONTROLS) {
    let res;
    try {
      const planted = F.plant(SRC(c.file), c.find, c.replace);
      res = await problems(f => (f === c.file ? planted : SRC(f)));
    } catch (e) { failed++; console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`); continue; }
    if (res.length) console.log(`PASS  control "${c.name}" bites (${res[0].slice(0, 120)})`);
    else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite`); }
  }
  console.log(failed ? `invoices: ${failed} FAILED` : 'invoices: ALL PASS');
  process.exit(failed ? 1 : 0);
})();
