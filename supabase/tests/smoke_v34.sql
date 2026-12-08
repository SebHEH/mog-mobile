-- =====================================================================
-- MOG schema v34 — smoke test (run AFTER schema_v34.sql)
-- =====================================================================
-- Store Reports' read-only export, on throwaway stores zztest34 (BOH),
-- zztest34f (FOH, same MarginEdge location), zztest34u (mapped, not linked),
-- zztest34t (a test store given a map row anyway) and zztest34x (no map row).
-- Checks:
--   * no key, a wrong key and a blank key are refused, and the answer has
--     no lines; the key function shows 64 hex characters and keeps the hash;
--     minting again makes the first key stop working;
--   * a null or blank slug is every mapped store that is not a test; an
--     unknown slug, the test store and the unmapped store are refused;
--   * a null cycle is each store's newest closed cycle; a count of 2 is the
--     two newest; 0, 15 and both arguments are refused; 14 is accepted;
--   * qty is the logged quantity, not one worked out from the catalog par;
--     par is the catalog par now; a missing item has a null par; the logged
--     name and pack come back; a zero quantity is left out;
--   * scanned comes from the invoice match: the next day's invoice counts
--     for the one store that took it, the other store at that location does
--     not, an invoice on the order's own day does not, a credit does not,
--     and a store with no MarginEdge location is null rather than false;
--   * the call does not change the order log;
--   * anon can run the export and cannot run the key function or read the
--     tables.
--
-- Live rows stay out of it. Vendor names and the MarginEdge unit are
-- throwaways (ZZ34 …, unit 9000034). A null slug means every mapped store,
-- and on the live database that is the ten production stores: the invoice
-- match then walks their orders and the run does not finish. For this run
-- those map rows are pointed at zz34* stores marked as tests, which the
-- export skips, so a null slug reads only the throwaways. The live orders
-- are not matched. The file refuses to start
-- when a throwaway row is already there, and it puts the map and the read
-- key back as they were.
--
-- Rolls itself back, like smoke_v25: every write happens inside one inner
-- block that ends by raising 'mog_smoke34_rollback', which undoes all of it;
-- the results ride out in that error's detail. Nothing is ever kept. Every
-- row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke34', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke34',
    (current_setting('mog.smoke34')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 500))))::text,
    false);
$$;

create or replace function pg_temp.ex(p_key text, p_slug text, p_cycle date, p_cycles integer)
returns jsonb language sql as $$
  select public.mog_orders_export(p_key, p_slug, p_cycle, p_cycles);
$$;

-- The cycles a store came back with, oldest first.
create or replace function pg_temp.cycles34(r jsonb, p_slug text)
returns jsonb language sql as $$
  select e -> 'cycles'
    from jsonb_array_elements(r -> 'data' -> 'stores') e
   where e ->> 'slug' = p_slug;
$$;

-- One logged line.
create or replace function pg_temp.line34(r jsonb, p_slug text, p_day text, p_item text)
returns jsonb language sql as $$
  select e
    from jsonb_array_elements(r -> 'data' -> 'lines') e
   where e ->> 'slug' = p_slug and e ->> 'cycle' = p_day and e ->> 'itemId' = p_item;
$$;

do $$
declare
  v_hash_before text;
  v_read_before timestamptz;
  v_lines_before integer;
  v_map_before jsonb;
  v_out text;
  key34 text;
  key2  text;
  r     jsonb;
  one   jsonb;
  day   jsonb;
  n_log integer;
  v_live text;
  ten   text[] := array['rpr','rprfo','rpt','rptfo','rpfr','rpfrf','tnyt','tnytf','tnyr','tnyrf'];
begin
  select m.key_hash, m.last_read_at, m.last_read_lines
    into v_hash_before, v_read_before, v_lines_before
    from mog.sr_read m where m.id;
  select coalesce(jsonb_agg(jsonb_build_object('slug', m.slug, 'sr_store', m.sr_store, 'dept', m.dept) order by m.slug), '[]'::jsonb)
    into v_map_before
    from mog.sr_stores m
   where m.slug = any (ten) or m.slug like 'zz34r%' or m.slug like 'zz34t%';

  if exists (select 1 from mog.stores where slug like 'zztest34%')
     or exists (select 1 from mog.sr_stores where slug like 'zztest34%')
     or exists (select 1 from mog.order_log where slug like 'zztest34%')
     or exists (select 1 from mog.items where slug like 'zztest34%')
     or exists (select 1 from mog.me_invoices where me_order_id like 'zz34-%' or me_unit_id = 9000034)
     or exists (select 1 from mog.me_units where me_unit_id = 9000034)
     or exists (select 1 from mog.stores where slug like 'zz34r%' or slug like 'zz34t%')
     or exists (select 1 from mog.sr_stores where slug like 'zz34r%' or slug like 'zz34t%') then
    raise exception 'smoke_v34: a zztest34 store, map row, zz34 invoice or unit 9000034 already exists; this file never keeps one, so look before running';
  end if;

  begin
    perform mog.provision_store('zztest34');
    perform mog.provision_store('zztest34f');
    perform mog.provision_store('zztest34u');
    perform mog.provision_store('zztest34t');
    perform mog.provision_store('zztest34x');
    update mog.stores set location = 'ZZ Rosslyn BOH', concept = 'roll-play' where slug = 'zztest34';
    update mog.stores set location = 'ZZ Rosslyn FOH', concept = 'roll-play' where slug = 'zztest34f';
    update mog.stores set location = 'ZZ Tysons BOH', concept = 'roll-play' where slug = 'zztest34u';
    update mog.stores set is_test = true, location = 'ZZ Test BOH', concept = 'roll-play' where slug = 'zztest34t';
    update mog.stores set location = 'ZZ Unmapped BOH', concept = 'roll-play' where slug = 'zztest34x';

    insert into mog.sr_stores (slug, sr_store, dept) values
      ('zztest34',  'rp_ross', 'boh'),
      ('zztest34f', 'rp_ross', 'foh'),
      ('zztest34u', 'rp_tys',  'boh'),
      ('zztest34t', 'rp_ross', 'boh');

    insert into mog.vendors (slug, name, mults) values
      ('zztest34',  'ZZ34 Sysco',  '{1,1,1,1,1,1,1}'),
      ('zztest34f', 'ZZ34 Sysco',  '{1,1,1,1,1,1,1}'),
      ('zztest34f', 'ZZ34 Baldor', '{1,1,1,1,1,1,1}'),
      ('zztest34u', 'ZZ34 Sysco',  '{1,1,1,1,1,1,1}');
    insert into mog.items (slug, item_id, name, primary_vendor, pack, par, seq) values
      ('zztest34',  'CHICKEN', 'Chicken thigh now', 'ZZ34 Sysco',  'CS', 12, 1),
      ('zztest34f', 'CHICKEN', 'Chicken thigh now', 'ZZ34 Sysco',  'CS',  8, 1),
      ('zztest34f', 'BREAD',   'Bread now',         'ZZ34 Baldor', 'CS',  6, 2),
      ('zztest34u', 'CHICKEN', 'Chicken thigh now', 'ZZ34 Sysco',  'CS',  9, 1);

    -- Three closed cycles at BOH. The logged qty is not the par, and the
    -- logged name and pack are not the catalog's. GONE has no item row.
    -- A zero quantity is logged and must not come back.
    insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, pack, on_hand_prev, qty_ordered) values
      ('zztest34',  date '2026-11-30', 1, 'ZZ34 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 1),
      ('zztest34',  date '2026-12-01', 1, 'ZZ34 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 3),
      ('zztest34',  date '2026-12-01', 2, 'ZZ34 Sysco',  'GONE',    'Gone thing',    '',       0, 2),
      ('zztest34',  date '2026-12-02', 1, 'ZZ34 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 5),
      ('zztest34',  date '2026-12-02', 2, 'ZZ34 Sysco',  'ZERO',    'Zero thing',    '',       0, 0),
      ('zztest34f', date '2026-12-01', 1, 'ZZ34 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 4),
      ('zztest34f', date '2026-12-01', 2, 'ZZ34 Baldor', 'BREAD',   'Bread',         '1 loaf', 0, 1),
      ('zztest34u', date '2026-12-03', 1, 'ZZ34 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 7),
      ('zztest34t', date '2026-12-02', 1, 'ZZ34 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 9),
      ('zztest34x', date '2026-12-02', 1, 'ZZ34 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 8);

    insert into mog.me_units (me_unit_id, slug, me_unit_name) values
      (9000034, 'zztest34',  'ZZ34'),
      (9000034, 'zztest34f', 'ZZ34');
    insert into mog.me_invoices (me_order_id, me_unit_id, vendor, vendor_key, invoice_number, invoice_date, status, total) values
      ('zz34-day',    9000034, 'ZZ34 Sysco', mog.vendor_key('ZZ34 Sysco'), 'INV-1', date '2026-12-02', 'CLOSED', 40),
      ('zz34-credit', 9000034, 'ZZ34 Sysco', mog.vendor_key('ZZ34 Sysco'), 'CR-1',  date '2026-12-03', 'CLOSED', -5);

    perform pg_temp.chk('map: the ten live stores are mapped when they exist, leidtyson is not, and no other test store is',
      not exists (select 1 from mog.sr_stores where slug = 'leidtyson')
        and not exists (
          select 1 from mog.stores s
           where s.slug = any (ten) and not s.is_test
             and not exists (select 1 from mog.sr_stores m where m.slug = s.slug))
        and not exists (
          select 1 from mog.sr_stores m
          join mog.stores s on s.slug = m.slug
         where s.is_test and s.slug not like 'zztest34%')
        and (select side = 'BOH' from mog.stores where slug = 'zztest34')
        and (select side = 'FOH' from mog.stores where slug = 'zztest34f'), null);

    -- Point each live map row at a zz34* store so a null slug cannot read it.
    foreach v_live in array ten loop
      if exists (select 1 from mog.sr_stores where slug = v_live) then
        perform mog.provision_store('zz34' || v_live);
        update mog.stores set is_test = true where slug = 'zz34' || v_live;
        update mog.sr_stores set slug = 'zz34' || v_live where slug = v_live;
      end if;
    end loop;

    -- ---- The key, before one exists for this call ----
    r := pg_temp.ex('not-the-key', null, null, null);
    perform pg_temp.chk('key: a missing, wrong or blank key is refused',
      r = '{"ok":false,"error":"BAD_READ_KEY"}'::jsonb
        and pg_temp.ex(null, null, null, null) = r
        and pg_temp.ex('', null, null, null) = r
        and r -> 'data' is null, r);

    key34 := mog.sr_read_new_key();
    perform pg_temp.chk('key: sr_read_new_key makes 64 hex characters and keeps only their hash',
      key34 ~ '^[0-9a-f]{64}$'
        and (select key_hash = mog.sha256_hex(key34) and key_hash <> key34 from mog.sr_read where id), null);
    key2 := mog.sr_read_new_key();
    perform pg_temp.chk('key: minting again makes the first key stop working',
      key2 <> key34
        and (pg_temp.ex(key34, null, null, null) ->> 'error') = 'BAD_READ_KEY'
        and (pg_temp.ex(key2, 'zztest34', null, null) ->> 'ok') = 'true', null);
    key34 := key2;

    -- ---- Who the key may read ----
    r := pg_temp.ex(key34, null, null, null);
    perform pg_temp.chk('scope: a null slug lists only the mapped stores that are not tests',
      (r ->> 'ok') = 'true'
        and r -> 'data' -> 'slug' = 'null'::jsonb
        and r -> 'data' -> 'cycles' = '1'::jsonb
        and (select coalesce(jsonb_agg(e ->> 'slug' order by e ->> 'slug'), '[]'::jsonb)
               from jsonb_array_elements(r -> 'data' -> 'stores') e)
            = '["zztest34","zztest34f","zztest34u"]'::jsonb
        and not exists (select 1 from jsonb_array_elements(r -> 'data' -> 'lines') e
                         where e ->> 'slug' in ('zztest34t', 'zztest34x')), r);
    perform pg_temp.chk('scope: a blank slug is the same, and an unknown, test or unmapped slug is refused',
      pg_temp.ex(key34, '   ', null, null) -> 'data' -> 'stores' = r -> 'data' -> 'stores'
        and (pg_temp.ex(key34, 'nosuch', null, null) ->> 'error') = 'UNKNOWN_STORE'
        and (pg_temp.ex(key34, 'ZZTEST34', null, null) ->> 'error') = 'UNKNOWN_STORE'
        and (pg_temp.ex(key34, 'zztest34t', null, null) ->> 'error') = 'UNKNOWN_STORE'
        and (pg_temp.ex(key34, 'zztest34x', null, null) ->> 'error') = 'UNKNOWN_STORE', r);

    -- ---- Which cycles ----
    perform pg_temp.chk('latest: each store''s newest closed cycle only',
      pg_temp.cycles34(r, 'zztest34') = '["2026-12-02"]'::jsonb
        and pg_temp.cycles34(r, 'zztest34f') = '["2026-12-01"]'::jsonb
        and pg_temp.cycles34(r, 'zztest34u') = '["2026-12-03"]'::jsonb, r);
    r := pg_temp.ex(key34, 'zztest34', null, 2);
    perform pg_temp.chk('range: 2 returns the two newest closed cycles',
      (r ->> 'ok') = 'true'
        and r -> 'data' -> 'cycles' = '2'::jsonb
        and r -> 'data' -> 'cycle' = 'null'::jsonb
        and pg_temp.cycles34(r, 'zztest34') = '["2026-12-01","2026-12-02"]'::jsonb, r);
    r := pg_temp.ex(key34, 'zztest34', null, 14);
    perform pg_temp.chk('range: 0, 15 and both arguments are refused; 14 is accepted',
      (r ->> 'ok') = 'true'
        and pg_temp.cycles34(r, 'zztest34') = '["2026-11-30","2026-12-01","2026-12-02"]'::jsonb
        and (pg_temp.ex(key34, 'zztest34', null, 0) ->> 'error') = 'REJECTED: cycles must be from 1 to 14'
        and (pg_temp.ex(key34, 'zztest34', null, 15) ->> 'error') = 'REJECTED: cycles must be from 1 to 14'
        and (pg_temp.ex(key34, 'zztest34', date '2026-12-02', 1) ->> 'error')
            = 'REJECTED: pass a cycle or a number of cycles, not both', r);
    r := pg_temp.ex(key34, 'zztest34', date '2026-11-30', null);
    perform pg_temp.chk('cycle: one date is that date only',
      (r ->> 'ok') = 'true'
        and r -> 'data' ->> 'cycle' = '2026-11-30'
        and r -> 'data' -> 'cycles' = 'null'::jsonb
        and r -> 'data' ->> 'slug' = 'zztest34'
        and pg_temp.cycles34(r, 'zztest34') = '["2026-11-30"]'::jsonb
        and jsonb_array_length(r -> 'data' -> 'lines') = 1, r);

    -- ---- The line, as logged ----
    r := pg_temp.ex(key34, 'zztest34', date '2026-12-01', null);
    one := pg_temp.line34(r, 'zztest34', '2026-12-01', 'CHICKEN');
    perform pg_temp.chk('qty: the logged quantity is returned, not one worked out from par',
      one -> 'qty' = '3'::jsonb
        and one -> 'par' = '12'::jsonb
        and one ->> 'item' = 'Chicken thigh'
        and one ->> 'pack' = '6/5 lb'
        and one ->> 'vendor' = 'ZZ34 Sysco'
        and one ->> 'srStore' = 'rp_ross'
        and one ->> 'dept' = 'boh', one);
    one := pg_temp.line34(r, 'zztest34', '2026-12-01', 'GONE');
    perform pg_temp.chk('line: a missing item has a null par, and the lines follow the close''s order',
      one ? 'par' and one -> 'par' = 'null'::jsonb
        and one -> 'qty' = '2'::jsonb
        and one ->> 'item' = 'Gone thing'
        and (select string_agg(e ->> 'itemId', ',' order by t.n)
               from jsonb_array_elements(r -> 'data' -> 'lines') with ordinality t(e, n))
            = 'CHICKEN,GONE', one);
    r := pg_temp.ex(key34, 'zztest34', date '2026-12-02', null);
    perform pg_temp.chk('line: a zero quantity is left out',
      jsonb_array_length(r -> 'data' -> 'lines') = 1
        and pg_temp.line34(r, 'zztest34', '2026-12-02', 'ZERO') is null
        and (pg_temp.line34(r, 'zztest34', '2026-12-02', 'CHICKEN') -> 'qty') = '5'::jsonb, r);

    -- ---- The invoice flag, from mog.me_matched_orders ----
    r := pg_temp.ex(key34, null, date '2026-12-01', null);
    perform pg_temp.chk('scanned: the next day''s invoice counts for the store that took it',
      (pg_temp.line34(r, 'zztest34', '2026-12-01', 'CHICKEN') -> 'scanned') = 'true'::jsonb
        and (pg_temp.line34(r, 'zztest34', '2026-12-01', 'GONE') -> 'scanned') = 'true'::jsonb
        and (pg_temp.line34(r, 'zztest34f', '2026-12-01', 'CHICKEN') -> 'scanned') = 'false'::jsonb
        and pg_temp.line34(r, 'zztest34f', '2026-12-01', 'CHICKEN') ->> 'dept' = 'foh'
        and pg_temp.line34(r, 'zztest34f', '2026-12-01', 'CHICKEN') ->> 'srStore' = 'rp_ross', r);
    r := pg_temp.ex(key34, null, date '2026-12-02', null);
    day := pg_temp.ex(key34, 'zztest34f', date '2026-12-01', null);
    one := pg_temp.ex(key34, 'zztest34u', null, null);
    perform pg_temp.chk('scanned: none, a credit and an unlinked store are not a scanned invoice',
      (pg_temp.line34(r, 'zztest34', '2026-12-02', 'CHICKEN') -> 'scanned') = 'false'::jsonb
        and (pg_temp.line34(day, 'zztest34f', '2026-12-01', 'BREAD') -> 'scanned') = 'false'::jsonb
        and (pg_temp.line34(one, 'zztest34u', '2026-12-03', 'CHICKEN') ? 'scanned')
        and (pg_temp.line34(one, 'zztest34u', '2026-12-03', 'CHICKEN') -> 'scanned') = 'null'::jsonb, r);

    -- ---- It only reads ----
    select count(*) into n_log from mog.order_log where slug like 'zztest34%';
    r := pg_temp.ex(key34, null, null, 14);
    perform pg_temp.chk('read: the call does not change the order log, and records that it was read',
      (select count(*) = n_log from mog.order_log where slug like 'zztest34%')
        and (r ->> 'ok') = 'true'
        and (select last_read_lines = jsonb_array_length(r -> 'data' -> 'lines')
               and last_read_at is not null
               from mog.sr_read where id), r);

    perform pg_temp.chk('anon: the export is open; the key function and the tables are closed',
      has_function_privilege('anon', 'public.mog_orders_export(text, text, date, integer)', 'execute')
        and has_function_privilege('authenticated', 'public.mog_orders_export(text, text, date, integer)', 'execute')
        and not has_function_privilege('anon', 'mog.sr_read_new_key()', 'execute')
        and not has_function_privilege('authenticated', 'mog.sr_read_new_key()', 'execute')
        and not has_table_privilege('anon', 'mog.sr_stores', 'select')
        and not has_table_privilege('anon', 'mog.sr_read', 'select')
        and not has_table_privilege('anon', 'mog.sr_stores', 'insert')
        and not has_table_privilege('anon', 'mog.order_log', 'select'), null);

    raise exception 'mog_smoke34_rollback' using detail = current_setting('mog.smoke34');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke34_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke34', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept, and the read key is as it was',
    not exists (select 1 from mog.stores where slug like 'zztest34%')
      and not exists (select 1 from mog.sr_stores where slug like 'zztest34%')
      and not exists (select 1 from mog.order_log where slug like 'zztest34%')
      and not exists (select 1 from mog.items where slug like 'zztest34%')
      and not exists (select 1 from mog.vendors where slug like 'zztest34%')
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz34-%')
      and not exists (select 1 from mog.me_units where me_unit_id = 9000034)
      and not exists (select 1 from mog.stores where slug like 'zz34r%' or slug like 'zz34t%')
      and (select coalesce(jsonb_agg(jsonb_build_object('slug', m.slug, 'sr_store', m.sr_store, 'dept', m.dept) order by m.slug), '[]'::jsonb)
             from mog.sr_stores m
            where m.slug = any (ten) or m.slug like 'zz34r%' or m.slug like 'zz34t%')
          is not distinct from v_map_before
      and (select key_hash from mog.sr_read where id) is not distinct from v_hash_before
      and (select last_read_at from mog.sr_read where id) is not distinct from v_read_before
      and (select last_read_lines from mog.sr_read where id) is not distinct from v_lines_before, null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke34')::jsonb) with ordinality as e(c, n)
 order by e.n;
