-- =====================================================================
-- MOG schema v43 — smoke test (run AFTER schema_v43.sql)
-- =====================================================================
-- Audit 2026-12-22, #110, on throwaway store zztest43 (unit 9000430).
-- Checks:
--   * the audit's case: a list holding 6 of 10 invoices is refused, twice,
--     and nothing is marked;
--   * a list missing 2 counts one miss each, dated today (New York); the
--     same list again that day counts nothing and marks nothing; the next
--     day's marks them;
--   * an id that is back clears the mark, and its next absence starts again
--     at one;
--   * 40 invoices: 4 missing is taken, 5 is refused;
--   * the public key can still call the sweep and nothing new.
--
-- The next day is made by dating the last miss a day back (now() can't move
-- inside one statement). It mints the intake key inside the block that rolls
-- back; the last row proves the key's hash is as it was.
--
-- Rolls itself back, as smoke_v25 on do: every write happens inside one
-- inner block that ends by raising 'mog_smoke43_rollback', which undoes all
-- of it; the results ride out in that error's detail.
-- Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke43', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke43',
    (current_setting('mog.smoke43')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- Invoices zz43-<prefix><from..to>, dated p_day, as the intake sends them.
create or replace function pg_temp.inv43(p_prefix text, p_n integer, p_day date)
returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object(
           'orderId', 'zz43-' || p_prefix || n, 'vendorName', 'ZZ43 Filler', 'invoiceNumber', upper(p_prefix) || n,
           'invoiceDate', to_char(p_day, 'YYYY-MM-DD'), 'createdDate', to_char(p_day, 'YYYY-MM-DD'),
           'status', 'CLOSED', 'orderTotal', '1'))
    from generate_series(1, p_n) n;
$$;

-- The first p_n of those ids, as a sweep lists them.
create or replace function pg_temp.ids43(p_prefix text, p_n integer)
returns jsonb language sql as $$
  select jsonb_agg('zz43-' || p_prefix || n) from generate_series(1, p_n) n;
$$;

do $$
declare
  v_intake_before text;
  v_out text;
  key43 text;
  r     jsonb;
  v_ny  date := (now() at time zone 'America/New_York')::date;
begin
  select m.key_hash into v_intake_before from mog.me_intake m where m.id;

  if exists (select 1 from mog.stores where slug like 'zztest43%')
     or exists (select 1 from mog.me_invoices where me_order_id like 'zz43-%' or me_unit_id = 9000430)
     or exists (select 1 from mog.me_units where me_unit_id = 9000430) then
    raise exception 'smoke_v43: a zztest43 store, a zz43 invoice or unit 9000430 already exists; this file never keeps one, so look before running';
  end if;

  begin
    key43 := mog.me_intake_new_key();
    perform mog.provision_store('zztest43');
    insert into mog.me_units (me_unit_id, slug, me_unit_name) values (9000430, 'zztest43', 'ZZ43');
    r := public.mog_invoices_put(key43, 9000430, 'ZZ43',
           pg_temp.inv43('a', 10, date '2026-12-10') || pg_temp.inv43('b', 40, date '2026-11-10'));
    perform pg_temp.chk('setup: 50 invoices land', (r -> 'data' ->> 'inserted')::int = 50, r);

    -- ---- The audit's case: 6 of 10, twice ----
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-12-01', date '2026-12-21', pg_temp.ids43('a', 6));
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-12-01', date '2026-12-21', pg_temp.ids43('a', 6));
    perform pg_temp.chk('partial: a list holding 6 of 10 is refused, twice, and nothing is counted or marked',
      r ->> 'error' = 'REJECTED: invoice list looks partial (6 ids, 6 matching, for 10 in-window invoices); nothing flagged'
        and (select bool_and(i.missing_count = 0 and i.missed_on is null and i.deleted_at is null)
               from mog.me_invoices i where i.me_order_id like 'zz43-a%'), r);

    -- ---- One miss a day ----
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-12-01', date '2026-12-21', pg_temp.ids43('a', 8));
    perform pg_temp.chk('day: 2 of 10 missing count one miss each, dated today in New York, and mark nothing',
      (r -> 'data' ->> 'missed')::int = 2 and (r -> 'data' ->> 'flagged')::int = 0
        and (select count(*) = 2 and bool_and(i.missing_count = 1 and i.missed_on = v_ny and i.deleted_at is null)
               from mog.me_invoices i where i.me_order_id in ('zz43-a9', 'zz43-a10')), r);
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-12-01', date '2026-12-21', pg_temp.ids43('a', 8));
    perform pg_temp.chk('day: the same list again that day counts nothing and marks nothing',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'missed')::int = 0 and (r -> 'data' ->> 'flagged')::int = 0
        and (select count(*) = 2 and bool_and(i.missing_count = 1 and i.deleted_at is null)
               from mog.me_invoices i where i.me_order_id in ('zz43-a9', 'zz43-a10')), r);
    update mog.me_invoices set missed_on = missed_on - 1 where me_order_id like 'zz43-a%';
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-12-01', date '2026-12-21', pg_temp.ids43('a', 8));
    perform pg_temp.chk('day: missing from the next day''s list too marks them No longer in MarginEdge',
      (r -> 'data' ->> 'flagged')::int = 2
        and (select count(*) = 2 and bool_and(i.missing_count = 2 and i.deleted_source = 'sweep' and i.deleted_reason = 'No longer in MarginEdge')
               from mog.me_invoices i where i.me_order_id in ('zz43-a9', 'zz43-a10')), r);

    -- ---- Back, then gone again ----
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-12-01', date '2026-12-21', pg_temp.ids43('a', 10));
    perform pg_temp.chk('back: both in the list again clears the marks',
      (r -> 'data' ->> 'revived')::int = 2
        and (select bool_and(i.missing_count = 0 and i.deleted_at is null) from mog.me_invoices i where i.me_order_id like 'zz43-a%'), r);
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-12-01', date '2026-12-21', pg_temp.ids43('a', 9));
    perform pg_temp.chk('back: an absence after that starts again at one, the same day too',
      (r -> 'data' ->> 'missed')::int = 1 and (r -> 'data' ->> 'flagged')::int = 0
        and (select i.missing_count = 1 and i.missed_on = v_ny and i.deleted_at is null from mog.me_invoices i where i.me_order_id = 'zz43-a10'), r);

    -- ---- A tenth ----
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-11-01', date '2026-11-20', pg_temp.ids43('b', 35));
    perform pg_temp.chk('tenth: 5 of 40 missing is refused, and nothing is counted',
      r ->> 'error' = 'REJECTED: invoice list looks partial (35 ids, 35 matching, for 40 in-window invoices); nothing flagged'
        and (select bool_and(i.missing_count = 0) from mog.me_invoices i where i.me_order_id like 'zz43-b%'), r);
    r := public.mog_invoices_sweep(key43, 9000430, date '2026-11-01', date '2026-11-20', pg_temp.ids43('b', 36));
    perform pg_temp.chk('tenth: 4 of 40 missing is taken',
      (r -> 'data' ->> 'live')::int = 40 and (r -> 'data' ->> 'missed')::int = 4 and (r -> 'data' ->> 'flagged')::int = 0, r);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the sweep is still open to the public key, and invoices still aren''t',
      has_function_privilege('anon', 'public.mog_invoices_sweep(text, bigint, date, date, jsonb)', 'execute')
        and not has_table_privilege('anon', 'mog.me_invoices', 'select'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke43_rollback' using detail = current_setting('mog.smoke43');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke43_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke43', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept, and the intake key is unchanged',
    not exists (select 1 from mog.stores where slug like 'zztest43%')
      and not exists (select 1 from mog.me_units where me_unit_id = 9000430)
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz43-%')
      and (select m.key_hash is not distinct from v_intake_before from mog.me_intake m where m.id), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke43')::jsonb) with ordinality as e(c, n)
 order by e.n;
