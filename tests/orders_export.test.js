'use strict';
// GATE: Store Reports' read of closed order lines (schema_v34.sql).
// The SQL (who the key may read, which cycles, the logged quantity, the
// invoice flag from mog.me_matched_orders) is pinned by
// supabase/tests/smoke_v34.sql in PGlite. Here:
//   - the schema file is the contract: the ten-store map, leidtyson left
//     out, the refusals, qty taken from mog.order_log, the match left to
//     mog.me_matched_orders, and no delete/truncate (so the connector can
//     run the file);
//   - the fake answers mog_orders_export with those refusals and returns
//     the quantity it was given, not one worked out from par. It does not
//     match invoices.
// One planted defect in the fake must be caught.
//
// Run bare: node tests/orders_export.test.js
// A passing run ends with "orders_export: ALL PASS".

const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const SQL = fs.readFileSync(path.join(REPO, 'supabase/schema_v34.sql'), 'utf8');
const SQL36 = fs.readFileSync(path.join(REPO, 'supabase/schema_v36.sql'), 'utf8');
const SQL37 = fs.readFileSync(path.join(REPO, 'supabase/schema_v37.sql'), 'utf8');
const FAKE_SRC = fs.readFileSync(path.join(__dirname, 'fake_supabase.js'), 'utf8');

const MAP = [
  ['rpr', 'rp_ross', 'boh'],
  ['rprfo', 'rp_ross', 'foh'],
  ['rpt', 'rp_tys', 'boh'],
  ['rptfo', 'rp_tys', 'foh'],
  ['rpfr', 'rp_fc', 'boh'],
  ['rpfrf', 'rp_fc', 'foh'],
  ['tnyt', 'tny_tys', 'boh'],
  ['tnytf', 'tny_tys', 'foh'],
  ['tnyr', 'tny_rockville', 'boh'],
  ['tnyrf', 'tny_rockville', 'foh']
];

let failed = 0;
function check(name, ok, detail) {
  if (ok) console.log('PASS  ' + name);
  else { failed++; console.log('FAIL  ' + name + (detail ? ' :: ' + detail : '')); }
}

function loadFake(src) {
  const m = { exports: {} };
  const req = p => require(p.indexOf('./') === 0 ? path.join(__dirname, p) : p);
  new Function('require', 'module', 'exports', '__dirname', src)(req, m, m.exports, __dirname);
  return m.exports;
}

// ---- The schema file is the contract ----
const tuples = [];
const re = /\('([a-z0-9]+)',\s+'([a-z0-9_]+)',\s+'(boh|foh)'\)/g;
let m;
while ((m = re.exec(SQL))) tuples.push([m[1], m[2], m[3]]);
check('schema: the map is the ten stores, and leidtyson is not one of them',
  JSON.stringify(tuples) === JSON.stringify(MAP) && tuples.every(t => t[0] !== 'leidtyson'));
check('schema: the export and the key function have the v34 signatures',
  /function public\.mog_orders_export\(\s*p_key text,\s*p_slug text default null,\s*p_cycle date default null,\s*p_cycles integer default null\)/.test(SQL)
    && /function mog\.sr_read_new_key\(\)/.test(SQL));
check('schema: a bad key, an unknown store, both arguments and a wide count are refused',
  SQL.includes("'BAD_READ_KEY'") && SQL.includes("'UNKNOWN_STORE'")
    && SQL.includes('REJECTED: pass a cycle or a number of cycles, not both')
    && SQL.includes('REJECTED: cycles must be from 1 to 14')
    && SQL.includes('REJECTED: too many lines; ask for fewer cycles')
    && SQL.includes('v_count > 20000') && SQL.includes('p_cycles > 14'));
check('schema: qty is the logged quantity, and scanned is mog.me_matched_orders',
  SQL.includes("'qty', l.qty_ordered") && SQL.includes('mog.me_matched_orders(v_units, b.dfrom, b.dto)')
    && !/computeSuggestedQty_/.test(SQL));
check('schema: the file has no delete or truncate, so the connector can run it',
  !/\bdelete\b/i.test(SQL) && !/\btruncate\b/i.test(SQL));
check('schema: anon is granted the export and not the key function',
  SQL.includes("'public.mog_orders_export(text, text, date, integer)'")
    && /grant execute on function %s to anon, authenticated/.test(SQL)
    && !/grant execute on function mog\.sr_read_new_key/.test(SQL));
check('schema v36: each location is matched on its own cycles, and meDeleted stays',
  SQL36.includes('mog.me_matched_orders(array[rec.me_unit_id], rec.dfrom, rec.dto)')
    && SQL36.includes('mog.sr_picked_cycles')
    && SQL36.includes("'meDeleted'")
    && !SQL36.includes('me_matched_orders(v_units')
    && !/\bdelete\b/i.test(SQL36) && !/\btruncate\b/i.test(SQL36));

// Schema v37 (2026-12-08): each line's live invoice from the same match (meInvoice: number, date and status, never the
// total or MarginEdge's vendor name), only on a line whose vendor-night took one; a store's meAsOf from its own
// location's invoices, in its time zone. v36's per-location match, meDeleted and the grant are unchanged, and the
// file can go through the connector (no delete, truncate or drop). smoke_v37.sql pins the values in PGlite.
const v37Ok = sql => sql.includes("then e -> 'invoice' end as inv")
    && /and coalesce\(h\.hit, false\)\s+then h\.inv end as inv/.test(sql)
    && /'meInvoice', jsonb_build_object\(\s*'number', l\.inv ->> 'number',\s*'date', l\.inv ->> 'date',\s*'status', l\.inv ->> 'status'\)\)/.test(sql)
    && !/'meInvoice'[\s\S]{0,200}'total'/.test(sql)
    && /where u\.slug = m\.slug\) as me_as_of/.test(sql) && sql.includes('at time zone mog.store_tz(m.slug)')
    && sql.includes("jsonb_build_object('meAsOf', s.me_as_of)")
    && sql.includes('mog.me_matched_orders(array[rec.me_unit_id], rec.dfrom, rec.dto)') && sql.includes("'meDeleted'")
    && sql.includes("'public.mog_orders_export(text, text, date, integer)'")
    && !/\b(delete|truncate|drop)\b/i.test(sql);
check('schema v37: meInvoice from the live match only, number/date/status; meAsOf per linked store; v36 kept', v37Ok(SQL37));
// The control: a v37 that also sent the invoice's total must fail the check above.
check('control: an meInvoice carrying the total is caught',
  !v37Ok(SQL37.replace("'status', l.inv ->> 'status'))", "'status', l.inv ->> 'status', 'total', l.inv ->> 'total'))")));

// ---- The fake's refusals, and a stored quantity ----
function seed(Fk) {
  const sb = new Fk.FakeSupabase(Date.UTC(2026, 11, 8, 15));
  const key = sb.srNewKey();
  sb.sr.map.push(
    { slug: 'zztest34', srStore: 'rp_ross', dept: 'boh', isTest: false },
    { slug: 'zztest34f', srStore: 'rp_ross', dept: 'foh', isTest: false },
    { slug: 'zztest34t', srStore: 'rp_ross', dept: 'boh', isTest: true }
  );
  sb.sr.lines.push(
    { slug: 'zztest34', cycle: '2026-12-01', seq: 1, vendor: 'ZZ34 Sysco', itemId: 'CHICKEN', item: 'Chicken thigh', pack: '6/5 lb', qty: 3, par: 12, scanned: true },
    { slug: 'zztest34', cycle: '2026-12-02', seq: 1, vendor: 'ZZ34 Sysco', itemId: 'CHICKEN', item: 'Chicken thigh', pack: '6/5 lb', qty: 5, par: 12, scanned: false },
    { slug: 'zztest34', cycle: '2026-12-02', seq: 2, vendor: 'ZZ34 Sysco', itemId: 'ZERO', item: 'Zero thing', pack: '', qty: 0, par: 1, scanned: false },
    { slug: 'zztest34f', cycle: '2026-12-01', seq: 1, vendor: 'ZZ34 Sysco', itemId: 'CHICKEN', item: 'Chicken thigh', pack: '6/5 lb', qty: 4, par: 8, scanned: false }
  );
  return { sb, key };
}

const Fk = loadFake(FAKE_SRC);
const first = seed(Fk);
check('fake: the key is 64 hex characters and only its hash is kept',
  /^[0-9a-f]{64}$/.test(first.key) && first.sb.sr.keyHash !== first.key && first.sb.sr.keyHash.length === 64);
const refused = first.sb.handle('mog_orders_export', { p_key: 'not-the-key' });
check('fake: a missing, wrong or blank key is refused',
  refused.error === 'BAD_READ_KEY' && !refused.data
    && first.sb.handle('mog_orders_export', { p_key: '' }).error === 'BAD_READ_KEY'
    && first.sb.handle('mog_orders_export', { p_key: null }).error === 'BAD_READ_KEY');
const again = first.sb.srNewKey();
check('fake: minting again makes the first key stop working',
  again !== first.key && first.sb.handle('mog_orders_export', { p_key: first.key }).error === 'BAD_READ_KEY');

const { sb, key } = seed(Fk);
check('fake: an unknown slug and a test store are refused',
  sb.handle('mog_orders_export', { p_key: key, p_slug: 'nosuch' }).error === 'UNKNOWN_STORE'
    && sb.handle('mog_orders_export', { p_key: key, p_slug: 'zztest34t' }).error === 'UNKNOWN_STORE');
check('fake: both arguments, 0 and 15 are refused',
  sb.handle('mog_orders_export', { p_key: key, p_slug: 'zztest34', p_cycle: '2026-12-02', p_cycles: 1 }).error
      === 'REJECTED: pass a cycle or a number of cycles, not both'
    && sb.handle('mog_orders_export', { p_key: key, p_cycles: 0 }).error === 'REJECTED: cycles must be from 1 to 14'
    && sb.handle('mog_orders_export', { p_key: key, p_cycles: 15 }).error === 'REJECTED: cycles must be from 1 to 14');

const latest = sb.handle('mog_orders_export', { p_key: key, p_slug: 'zztest34' });
const line = latest.data.lines[0];
check('fake: the newest cycle comes back, with the stored quantity and not a zero',
  latest.ok === true && latest.data.cycles === 1 && latest.data.cycle === null
    && latest.data.stores[0].cycles.join(',') === '2026-12-02'
    && latest.data.lines.length === 1
    && line.qty === 5 && line.par === 12 && line.item === 'Chicken thigh' && line.scanned === false
    && line.srStore === 'rp_ross' && line.dept === 'boh');
const both = sb.handle('mog_orders_export', { p_key: key, p_cycles: 2 });
const slugs = both.data.stores.map(s => s.slug).join(',');
check('fake: a null slug skips the test store, and two cycles keep the stored scan flag',
  slugs === 'zztest34,zztest34f'
    && both.data.lines.some(l => l.slug === 'zztest34' && l.cycle === '2026-12-01' && l.qty === 3 && l.scanned === true)
    && !both.data.lines.some(l => l.slug === 'zztest34t' || l.qty === 0));

// A planted defect: the key check can no longer fail. The refusal above must throw.
const planted = FAKE_SRC.replace(
  "if (!sr.keyHash || key === '' || sha256hex(key) !== sr.keyHash) return err('BAD_READ_KEY');",
  "if (false) return err('BAD_READ_KEY');");
check('fake: the planted source is different', planted !== FAKE_SRC);
let caught = false;
try {
  const bad = new (loadFake(planted).FakeSupabase)(0);
  const answer = bad.handle('mog_orders_export', { p_key: 'not-the-key' });
  if (answer.error !== 'BAD_READ_KEY') throw new Error('refused with ' + JSON.stringify(answer));
} catch (e) {
  caught = true;
}
check('fake: a key check that never refuses is caught', caught);

if (failed) {
  console.log('orders_export: ' + failed + ' FAILED');
  process.exit(1);
}
console.log('orders_export: ALL PASS');
