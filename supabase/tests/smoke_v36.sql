-- =====================================================================
-- MOG schema v36 — smoke test (run AFTER schema_v36.sql)
-- =====================================================================
-- The all-stores read, at the size that made v34 miss the API timeout.
-- Ten throwaway stores in five MarginEdge locations (zz361a/b through
-- zz365a/b). Four locations order every day from 2026-09-01 through
-- 2026-11-29, ten vendors, four lines each. The fifth location ordered
-- only on Sep 1, 2 and 3. One invoice per vendor per day, dated the
-- next day. 4,500 invoices, about 29,000 order lines.
--
-- A null slug with p_cycles 3 is Store Reports' pull. v35 matched every
-- location in one span (Sep 1 through Nov 29) and that took 31.7 seconds
-- on this shape. v36 matches each location on its own cycles. This file
-- checks:
--   * that pull finishes in under 8 seconds and returns the three newest
--     cycles per store (the fifth location's are Sep 1-3, not November);
--   * the shared location still gives the invoice to one store: zz361a
--     is scanned, zz361b is not, and that agrees with mog.me_matched_orders
--     for that location alone;
--   * the helper is closed and the export stays open.
--
-- On a database that already has the ten live map rows, those rows are
-- pointed at zz36p* test stores for the run, so the pull does not read
-- them. The file puts the map and the read key back. It refuses to start
-- when a throwaway row is already there.
--
-- Rolls itself back, like smoke_v25. Every row should say PASS.
-- =====================================================================

select set_config('mog.smoke36', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke36',
    (current_setting('mog.smoke36')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 500))))::text,
    false);
$$;

create or replace function pg_temp.ex(p_key text, p_slug text, p_cycle date, p_cycles integer)
returns jsonb language sql as $$
  select public.mog_orders_export(p_key, p_slug, p_cycle, p_cycles);
$$;

create or replace function pg_temp.line36(r jsonb, p_slug text, p_day text, p_item text)
returns jsonb language sql as $$
  select e
    from jsonb_array_elements(r -> 'data' -> 'lines') e
   where e ->> 'slug' = p_slug and e ->> 'cycle' = p_day and e ->> 'itemId' = p_item;
$$;

create or replace function pg_temp.cycles36(r jsonb, p_slug text)
returns jsonb language sql as $$
  select e -> 'cycles'
    from jsonb_array_elements(r -> 'data' -> 'stores') e
   where e ->> 'slug' = p_slug;
$$;

do $$
declare
  v_hash_before text;
  v_read_before timestamptz;
  v_lines_before integer;
  v_map_before jsonb;
  v_out text;
  v_live text;
  v_i integer;
  v_t0 timestamptz;
  v_ms integer;
  key36 text;
  r jsonb;
  direct jsonb;
  ten text[] := array['rpr','rprfo','rpt','rptfo','rpfr','rpfrf','tnyt','tnytf','tnyr','tnyrf'];
begin
  select m.key_hash, m.last_read_at, m.last_read_lines
    into v_hash_before, v_read_before, v_lines_before
    from mog.sr_read m where m.id;
  select coalesce(jsonb_agg(jsonb_build_object('slug', m.slug, 'sr_store', m.sr_store, 'dept', m.dept) order by m.slug), '[]'::jsonb)
    into v_map_before
    from mog.sr_stores m
   where m.slug = any (ten) or m.slug like 'zz36p%';

  if exists (select 1 from mog.stores where slug like 'zz36%')
     or exists (select 1 from mog.sr_stores where slug like 'zz36%')
     or exists (select 1 from mog.order_log where slug like 'zz36%')
     or exists (select 1 from mog.me_invoices where me_order_id like 'zz36inv-%' or me_unit_id between 910361 and 910365)
     or exists (select 1 from mog.me_units where me_unit_id between 910361 and 910365) then
    raise exception 'smoke_v36: a zz36 store, invoice or unit 910361-910365 already exists; this file never keeps one, so look before running';
  end if;

  begin
    foreach v_live in array ten loop
      if exists (select 1 from mog.sr_stores where slug = v_live) then
        perform mog.provision_store('zz36p' || v_live);
        update mog.stores set is_test = true where slug = 'zz36p' || v_live;
        update mog.sr_stores set slug = 'zz36p' || v_live where slug = v_live;
      end if;
    end loop;

    for v_i in 1..5 loop
      perform mog.provision_store('zz36' || v_i || 'a');
      perform mog.provision_store('zz36' || v_i || 'b');
      insert into mog.sr_stores (slug, sr_store, dept) values
        ('zz36' || v_i || 'a', 'sr36', 'boh'),
        ('zz36' || v_i || 'b', 'sr36', 'foh');
      insert into mog.me_units (me_unit_id, slug, me_unit_name) values
        (910360 + v_i, 'zz36' || v_i || 'a', 'ZZ36'),
        (910360 + v_i, 'zz36' || v_i || 'b', 'ZZ36');
    end loop;

    insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, qty_ordered)
    select 'zz36' || g.n || s.side, dy.d::date, (v.n - 1) * 4 + ln.n,
           'Vendor ' || v.n, 'I' || v.n || '-' || ln.n, 'Item', 1
      from generate_series(1, 5) g(n)
      cross join (values ('a'), ('b')) s(side)
      cross join generate_series(date '2026-09-01', date '2026-11-29', interval '1 day') dy(d)
      cross join generate_series(1, 10) v(n)
      cross join generate_series(1, 4) ln(n)
     where g.n < 5 or dy.d::date <= date '2026-09-03';

    insert into mog.me_invoices (me_order_id, me_unit_id, vendor, vendor_key, invoice_number, invoice_date, status, total)
    select 'zz36inv-' || g.n || '-' || to_char(dy.d::date, 'YYYYMMDD') || '-' || v.n,
           910360 + g.n, 'Vendor ' || v.n, mog.vendor_key('Vendor ' || v.n),
           'N', dy.d::date + 1, 'CLOSED', 10
      from generate_series(1, 5) g(n)
      cross join generate_series(date '2026-09-01', date '2026-11-29', interval '1 day') dy(d)
      cross join generate_series(1, 10) v(n);

    key36 := mog.sr_read_new_key();
    v_t0 := clock_timestamp();
    r := pg_temp.ex(key36, null, null, 3);
    v_ms := (extract(epoch from clock_timestamp() - v_t0) * 1000)::int;

    perform pg_temp.chk('perf: three cycles across every store finishes in under 8 seconds',
      (r ->> 'ok') = 'true'
        and r -> 'data' -> 'cycles' = '3'::jsonb
        and r -> 'data' -> 'slug' = 'null'::jsonb
        and v_ms < 8000
        and pg_temp.cycles36(r, 'zz361a') = '["2026-11-27","2026-11-28","2026-11-29"]'::jsonb
        and pg_temp.cycles36(r, 'zz365a') = '["2026-09-01","2026-09-02","2026-09-03"]'::jsonb
        and jsonb_array_length(r -> 'data' -> 'lines') = 1200,
      jsonb_build_object('ms', v_ms, 'lines', jsonb_array_length(r -> 'data' -> 'lines')));

    direct := mog.me_matched_orders(array[910361]::bigint[], date '2026-11-29', date '2026-11-29');
    perform pg_temp.chk('match: one location, the earlier store takes the invoice and the other does not',
      (pg_temp.line36(r, 'zz361a', '2026-11-29', 'I1-1') -> 'scanned') = 'true'::jsonb
        and (pg_temp.line36(r, 'zz361b', '2026-11-29', 'I1-1') -> 'scanned') = 'false'::jsonb
        and (pg_temp.line36(r, 'zz361a', '2026-11-29', 'I1-1') ->> 'qty') = '1'
        and (pg_temp.line36(r, 'zz361a', '2026-11-29', 'I1-1') -> 'par') = 'null'::jsonb
        and exists (
          select 1 from jsonb_array_elements(direct) e
           where e ->> 'slug' = 'zz361a' and e ->> 'vendor' = 'Vendor 1' and e -> 'invoice' is not null
             and e -> 'invoice' <> 'null'::jsonb)
        and exists (
          select 1 from jsonb_array_elements(direct) e
           where e ->> 'slug' = 'zz361b' and e ->> 'vendor' = 'Vendor 1'
             and coalesce(e -> 'invoice', 'null'::jsonb) = 'null'::jsonb),
      direct);

    perform pg_temp.chk('anon: the export stays open and the cycle pick stays closed',
      has_function_privilege('anon', 'public.mog_orders_export(text, text, date, integer)', 'execute')
        and not has_function_privilege('anon', 'mog.sr_picked_cycles(text[], date, integer)', 'execute')
        and not has_function_privilege('authenticated', 'mog.sr_picked_cycles(text[], date, integer)', 'execute'), null);

    raise exception 'mog_smoke36_rollback' using detail = current_setting('mog.smoke36');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke36_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke36', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept, and the map and the read key are as they were',
    not exists (select 1 from mog.stores where slug like 'zz36%')
      and not exists (select 1 from mog.sr_stores where slug like 'zz36%')
      and not exists (select 1 from mog.order_log where slug like 'zz36%')
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz36inv-%')
      and not exists (select 1 from mog.me_units where me_unit_id between 910361 and 910365)
      and (select coalesce(jsonb_agg(jsonb_build_object('slug', m.slug, 'sr_store', m.sr_store, 'dept', m.dept) order by m.slug), '[]'::jsonb)
             from mog.sr_stores m
            where m.slug = any (ten) or m.slug like 'zz36p%')
          is not distinct from v_map_before
      and (select key_hash from mog.sr_read where id) is not distinct from v_hash_before
      and (select last_read_at from mog.sr_read where id) is not distinct from v_read_before
      and (select last_read_lines from mog.sr_read where id) is not distinct from v_lines_before, null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke36')::jsonb) with ordinality as e(c, n)
 order by e.n;
