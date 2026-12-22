-- =====================================================================
-- MOG schema v35 — smoke test (run AFTER schema_v35.sql)
-- =====================================================================
-- A removed MarginEdge invoice is its own state, on throwaway store
-- zztest35 (unit 9000350) and zztest35b (unit 9000351, the wrong unit).
-- Checks:
--   * a bad intake key, an unknown unit, a non-list and a window longer
--     than 31 days are refused and write nothing;
--   * a notice flags by (unit, orderId); the other unit flags nothing;
--     an orderId this unit does not have is reported and not created;
--   * a live invoice in the same window wins over a flagged one;
--   * an order whose only invoice is flagged is not scanned, and the
--     counts agree in mog_invoices, the Sunday list and the export;
--   * sending that invoice again clears the flag and it scans;
--   * the sweep flags on the second absence, not the first; a return
--     clears a sweep flag; a short list and a list that matches under
--     half the live rows are refused and write nothing;
--   * an invoice dated outside the window is left alone.
--
-- Vendor names, order ids and unit ids are throwaways (ZZ35 …, zz35- …,
-- units 9000350 and 9000351). The file refuses to start when one is
-- already there. It mints the intake key and the Store Reports key inside
-- the block that rolls back, and the last rows prove both hashes and
-- every throwaway row are as they were.
--
-- Rolls itself back, like smoke_v25: every write happens inside one inner
-- block that ends by raising 'mog_smoke35_rollback', which undoes all of
-- it; the results ride out in that error's detail. Nothing is ever kept.
-- Every row should say PASS.
-- =====================================================================

select set_config('mog.smoke35', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke35',
    (current_setting('mog.smoke35')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 500))))::text,
    false);
$$;

create or replace function pg_temp.inv35(p_id text, p_vendor text, p_day date, p_number text, p_total text)
returns jsonb language sql as $$
  select jsonb_build_object(
    'orderId', p_id, 'vendorName', p_vendor, 'invoiceNumber', p_number,
    'invoiceDate', to_char(p_day, 'YYYY-MM-DD'), 'createdDate', '2026-11-08',
    'status', 'CLOSED', 'orderTotal', p_total);
$$;

create or replace function pg_temp.store35(p_slug text)
returns text language plpgsql as $$
declare
  k text;
begin
  k := mog.provision_store(p_slug);
  perform public.mog_sync_set_pins(p_slug, k, '4321', null);
  perform mog.replace_catalog_tables(p_slug, jsonb_build_object(
    'profile', jsonb_build_object('timeZone', 'America/New_York', 'location', 'ZZ35 Rosslyn BOH', 'abbr', 'Z35', 'concept', 'roll-play'),
    'vendors', '[{"name": "ZZ35 Sysco", "mults": [1,1,1,1,1,1,1], "cutoff": null}]'::jsonb,
    'areas', '[]'::jsonb, 'items', '[]'::jsonb, 'pickRows', '[]'::jsonb));
  perform public.mog_sync_push_catalog(p_slug, k, 1, mog.catalog_from_tables(p_slug));
  insert into mog.store_state (slug, cycle_date, day_of_week) values (p_slug, date '2026-11-29', 'Sun')
  on conflict (slug) do update set cycle_date = excluded.cycle_date;
  perform public.mog_sync_set_phone_direct(p_slug, k, true);
  perform public.mog_sync_switch_editor(p_slug, k, false);
  return public.mog_login(p_slug, '4321') -> 'data' ->> 'token';
end;
$$;

create or replace function pg_temp.ord35(r jsonb, p_day text, p_vendor text)
returns jsonb language sql as $$
  select o
    from jsonb_array_elements(r -> 'data' -> 'orders') o
   where o ->> 'date' = p_day and o ->> 'vendor' = p_vendor;
$$;

create or replace function pg_temp.line35(r jsonb, p_day text)
returns jsonb language sql as $$
  select e
    from jsonb_array_elements(r -> 'data' -> 'lines') e
   where e ->> 'slug' = 'zztest35' and e ->> 'cycle' = p_day;
$$;

do $$
declare
  v_intake_before text;
  v_read_before text;
  v_out text;
  key35 text;
  skey  text;
  t35   text;
  r     jsonb;
  o     jsonb;
  v_ny  text;
  sun   date := date '2026-11-29';
begin
  select m.key_hash into v_intake_before from mog.me_intake m where m.id;
  select m.key_hash into v_read_before from mog.sr_read m where m.id;

  if exists (select 1 from mog.stores where slug like 'zztest35%')
     or exists (select 1 from mog.me_invoices where me_order_id like 'zz35-%' or me_unit_id in (9000350, 9000351))
     or exists (select 1 from mog.me_units where me_unit_id in (9000350, 9000351))
     or exists (select 1 from mog.order_log where slug like 'zztest35%')
     or exists (select 1 from mog.sr_stores where slug like 'zztest35%')
     or exists (select 1 from mog.items where slug like 'zztest35%') then
    raise exception 'smoke_v35: a zztest35 store, a zz35 invoice or unit 9000350-51 already exists; this file never keeps one, so look before running';
  end if;

  begin
    key35 := mog.me_intake_new_key();
    skey := mog.sr_read_new_key();
    v_ny := to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD');

    r := public.mog_invoices_deleted('not-the-key', 9000350, '[]'::jsonb);
    perform pg_temp.chk('key: a wrong key is refused on a notice and on a sweep, and a blank key too',
      r ->> 'error' = 'BAD_INTAKE_KEY'
        and public.mog_invoices_deleted(null, 9000350, '[]'::jsonb) ->> 'error' = 'BAD_INTAKE_KEY'
        and public.mog_invoices_sweep('not-the-key', 9000350, date '2026-12-01', date '2026-12-21', '[]'::jsonb) ->> 'error' = 'BAD_INTAKE_KEY',
      r);

    t35 := pg_temp.store35('zztest35');
    perform mog.provision_store('zztest35b');
    update mog.stores set location = 'ZZ35 Rosslyn BOH', concept = 'roll-play' where slug = 'zztest35';
    insert into mog.me_units (me_unit_id, slug, me_unit_name) values
      (9000350, 'zztest35', 'ZZ35'),
      (9000351, 'zztest35b', 'ZZ35 other');
    insert into mog.sr_stores (slug, sr_store, dept) values ('zztest35', 'zz35_ross', 'boh');
    insert into mog.items (slug, item_id, name, primary_vendor, pack, par, seq) values
      ('zztest35', 'CHICKEN', 'Chicken thigh', 'ZZ35 Sysco', 'CS', 4, 1);
    insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, pack, on_hand_prev, qty_ordered) values
      ('zztest35', date '2026-11-21', 1, 'ZZ35 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 2),
      ('zztest35', date '2026-11-22', 1, 'ZZ35 Baldor', 'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 2),
      ('zztest35', date '2026-11-23', 1, 'ZZ35 Sysco',  'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 2),
      ('zztest35', date '2026-11-24', 1, 'ZZ35 Chef',   'CHICKEN', 'Chicken thigh', '6/5 lb', 0, 2);
    perform pg_temp.chk('setup: the store signed in', t35 is not null and length(t35) > 20, null);

    r := public.mog_invoices_deleted(key35, 9990035, '[]'::jsonb);
    perform pg_temp.chk('unit: an unknown unit is refused', r ->> 'error' = 'UNKNOWN_UNIT', r);
    r := public.mog_invoices_deleted(key35, 9000350, '{"orderId":"zz35-x"}'::jsonb);
    perform pg_temp.chk('shape: a notice has to be a list, and a sweep window longer than 31 days is refused',
      r ->> 'error' = 'REJECTED: deleted must be a list'
        and public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2027-01-01', '[]'::jsonb) ->> 'error'
            = 'REJECTED: the window must be 1 to 31 days'
        and public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2026-12-21', '{"a":1}'::jsonb) ->> 'error'
            = 'REJECTED: order ids must be a list', r);

    r := public.mog_invoices_put(key35, 9000350, 'ZZ35', jsonb_build_array(
      pg_temp.inv35('zz35-live',  'ZZ35 Sysco',   date '2026-11-22', 'LIVE-1', '40'),
      pg_temp.inv35('zz35-aold',  'ZZ35 Sysco',   date '2026-11-22', 'AOLD-1', '11'),
      pg_temp.inv35('zz35-gone',  'ZZ35 Baldor',  date '2026-11-23', 'GONE-1', '20'),
      pg_temp.inv35('zz35-miss',  'ZZ35 Chef',    date '2026-11-25', 'MISS-1', '30'),
      pg_temp.inv35('zz35-miss2', 'ZZ35 Other',   date '2026-11-25', 'MISS-2', '31'),
      pg_temp.inv35('zz35-out',   'ZZ35 Sysco',   date '2026-10-01', 'OUT-1',  '5'),
      pg_temp.inv35('zz35-s1',    'ZZ35 Filler',  date '2026-12-10', 'S-1', '1'),
      pg_temp.inv35('zz35-s2',    'ZZ35 Filler',  date '2026-12-10', 'S-2', '1'),
      pg_temp.inv35('zz35-s3',    'ZZ35 Filler',  date '2026-12-10', 'S-3', '1'),
      pg_temp.inv35('zz35-s4',    'ZZ35 Filler',  date '2026-12-10', 'S-4', '1')));
    perform pg_temp.chk('put: ten invoices land', (r ->> 'ok')::boolean and (r -> 'data' ->> 'inserted')::int = 10, r);

    r := public.mog_invoices_deleted(key35, 9000351, jsonb_build_array(jsonb_build_object('orderId', 'zz35-gone', 'reason', 'missing page')));
    perform pg_temp.chk('wrong unit: the notice reports the id and flags nothing',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'marked')::int = 0
        and r -> 'data' -> 'unknown' = '["zz35-gone"]'::jsonb
        and (select i.deleted_at is null from mog.me_invoices i where i.me_order_id = 'zz35-gone'), r);

    r := public.mog_invoices_deleted(key35, 9000350, jsonb_build_array(
      jsonb_build_object('orderId', 'zz35-aold', 'invoiceNumber', 'OTHER', 'vendorName', 'Someone', 'uploadDate', '2026-11-08', 'reason', 'unclear image'),
      jsonb_build_object('orderId', 'zz35-gone', 'invoiceNumber', 'GONE-1', 'vendorName', 'ZZ35 Baldor', 'reason', 'missing page'),
      jsonb_build_object('orderId', 'zz35-nope', 'reason', 'missing page')));
    perform pg_temp.chk('notice: two known orderIds are flagged, the unknown id is reported and not created',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'marked')::int = 2
        and r -> 'data' -> 'unknown' = '["zz35-nope"]'::jsonb
        and not exists (select 1 from mog.me_invoices where me_order_id = 'zz35-nope')
        and (select i.deleted_source = 'email' and i.deleted_reason = 'unclear image' and i.invoice_number = 'AOLD-1'
               from mog.me_invoices i where i.me_order_id = 'zz35-aold')
        and (select i.deleted_source = 'email' and i.deleted_reason = 'missing page' and i.missing_count = 0
               from mog.me_invoices i where i.me_order_id = 'zz35-gone')
        and (select i.deleted_at is null from mog.me_invoices i where i.me_order_id = 'zz35-live'), r);

    r := public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2026-12-21', '["zz35-s1"]'::jsonb);
    perform pg_temp.chk('sweep: a short list is refused and writes nothing',
      r ->> 'error' = 'REJECTED: invoice list looks partial (1 ids, 1 matching, for 4 in-window invoices); nothing flagged'
        and (select count(*) = 4 and bool_and(missing_count = 0 and deleted_at is null)
               from mog.me_invoices where me_order_id in ('zz35-s1', 'zz35-s2', 'zz35-s3', 'zz35-s4')), r);

    r := public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2026-12-21',
      '["zz35-foreign-1","zz35-foreign-2","zz35-foreign-3","zz35-foreign-4"]'::jsonb);
    perform pg_temp.chk('sweep: a list that matches none of the live rows is refused',
      r ->> 'error' = 'REJECTED: invoice list looks partial (4 ids, 0 matching, for 4 in-window invoices); nothing flagged'
        and (select bool_and(missing_count = 0) from mog.me_invoices where me_order_id like 'zz35-s%'), r);

    r := public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2026-12-21',
      '["zz35-s1","zz35-s2","zz35-s3"]'::jsonb);
    perform pg_temp.chk('sweep: the first absence counts and does not flag, and an invoice outside the window is untouched',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'missed')::int = 1 and (r -> 'data' ->> 'flagged')::int = 0
        and (select i.missing_count = 1 and i.deleted_at is null from mog.me_invoices i where i.me_order_id = 'zz35-s4')
        and (select i.missing_count = 0 and i.deleted_at is null and i.invoice_date = date '2026-10-01'
               from mog.me_invoices i where i.me_order_id = 'zz35-out'), r);

    r := public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2026-12-21', '["zz35-s1"]'::jsonb);
    perform pg_temp.chk('sweep: a short list after a miss is still a no-op',
      r ->> 'ok' = 'false' and (r ->> 'error') like 'REJECTED: invoice list looks partial%'
        and (select i.missing_count = 1 and i.deleted_at is null from mog.me_invoices i where i.me_order_id = 'zz35-s4'), r);

    -- v43: a miss counts once a day, so the second one is another day's.
    update mog.me_invoices set missed_on = missed_on - 1 where me_order_id like 'zz35-%';
    r := public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2026-12-21',
      '["zz35-s1","zz35-s2","zz35-s3"]'::jsonb);
    perform pg_temp.chk('sweep: the second absence flags No longer in MarginEdge',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'flagged')::int = 1
        and (select i.missing_count = 2 and i.deleted_source = 'sweep' and i.deleted_reason = 'No longer in MarginEdge'
               and to_char(i.deleted_at at time zone 'America/New_York', 'YYYY-MM-DD') = v_ny
               from mog.me_invoices i where i.me_order_id = 'zz35-s4'), r);

    r := public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2026-12-21',
      '["zz35-s1","zz35-s2","zz35-s3","zz35-s4"]'::jsonb);
    perform pg_temp.chk('sweep: an id that is back clears the sweep flag',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'revived')::int = 1
        and (select i.deleted_at is null and i.deleted_source is null and i.missing_count = 0
               from mog.me_invoices i where i.me_order_id = 'zz35-s4'), r);

    r := public.mog_invoices_sweep(key35, 9000350, date '2026-12-01', date '2026-12-21',
      '["zz35-s1","zz35-s2","zz35-s3"]'::jsonb);
    perform pg_temp.chk('sweep: one absence after a return does not flag',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'flagged')::int = 0
        and (select i.missing_count = 1 and i.deleted_at is null from mog.me_invoices i where i.me_order_id = 'zz35-s4'), r);

    r := public.mog_invoices_sweep(key35, 9000350, date '2026-11-24', date '2026-11-26', '["zz35-miss2"]'::jsonb);
    update mog.me_invoices set missed_on = missed_on - 1 where me_order_id like 'zz35-%';
    r := public.mog_invoices_sweep(key35, 9000350, date '2026-11-24', date '2026-11-26', '["zz35-miss2"]'::jsonb);
    perform pg_temp.chk('sweep: two absences flag the in-window invoice and leave the October invoice alone',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'live')::int = 2 and (r -> 'data' ->> 'flagged')::int = 1
        and (select i.deleted_source = 'sweep' and i.deleted_reason = 'No longer in MarginEdge'
               from mog.me_invoices i where i.me_order_id = 'zz35-miss')
        and (select i.deleted_at is null and i.missing_count = 0 from mog.me_invoices i where i.me_order_id = 'zz35-out'), r);

    r := public.mog_invoices(t35, date '2026-11-21', date '2026-11-27');
    o := pg_temp.ord35(r, '2026-11-21', 'ZZ35 Sysco');
    perform pg_temp.chk('match: a live invoice wins over a flagged one on the same order, and the counts keep the three states apart',
      (r ->> 'ok')::boolean
        and (r -> 'data' ->> 'expected')::int = 4
        and (r -> 'data' ->> 'scanned')::int = 1
        and (r -> 'data' ->> 'deleted')::int = 2
        and o -> 'invoice' ->> 'number' = 'LIVE-1'
        and not (o ? 'deleted')
        and (pg_temp.ord35(r, '2026-11-22', 'ZZ35 Baldor') -> 'invoice') = 'null'::jsonb
        and pg_temp.ord35(r, '2026-11-22', 'ZZ35 Baldor') -> 'deleted' ->> 'source' = 'email'
        and pg_temp.ord35(r, '2026-11-22', 'ZZ35 Baldor') -> 'deleted' ->> 'number' = 'GONE-1'
        and pg_temp.ord35(r, '2026-11-22', 'ZZ35 Baldor') -> 'deleted' ->> 'reason' = 'missing page'
        and pg_temp.ord35(r, '2026-11-22', 'ZZ35 Baldor') -> 'deleted' ->> 'deleted' = v_ny
        and (pg_temp.ord35(r, '2026-11-23', 'ZZ35 Sysco') -> 'invoice') = 'null'::jsonb
        and not (pg_temp.ord35(r, '2026-11-23', 'ZZ35 Sysco') ? 'deleted')
        and pg_temp.ord35(r, '2026-11-24', 'ZZ35 Chef') -> 'deleted' ->> 'source' = 'sweep'
        and pg_temp.ord35(r, '2026-11-24', 'ZZ35 Chef') -> 'deleted' ->> 'number' = 'MISS-1', r);

    perform pg_temp.chk('sunday list: a flagged invoice is not scanned, and it carries the reason',
      mog.unscanned_missing('zztest35', sun) = jsonb_build_array(
        jsonb_build_object('date', '2026-11-22', 'vendor', 'ZZ35 Baldor', 'items', 1, 'days', 7)
          || jsonb_build_object('deleted', pg_temp.ord35(r, '2026-11-22', 'ZZ35 Baldor') -> 'deleted'),
        jsonb_build_object('date', '2026-11-23', 'vendor', 'ZZ35 Sysco', 'items', 1, 'days', 6),
        jsonb_build_object('date', '2026-11-24', 'vendor', 'ZZ35 Chef', 'items', 1, 'days', 5)
          || jsonb_build_object('deleted', pg_temp.ord35(r, '2026-11-24', 'ZZ35 Chef') -> 'deleted')),
      mog.unscanned_missing('zztest35', sun));

    r := public.mog_orders_export(skey, 'zztest35', null, 4);
    perform pg_temp.chk('export: scanned is false for a flagged invoice, with the label, and true when a live one won',
      (r ->> 'ok')::boolean
        and (pg_temp.line35(r, '2026-11-21') -> 'scanned') = 'true'::jsonb
        and not (pg_temp.line35(r, '2026-11-21') ? 'meDeleted')
        and (pg_temp.line35(r, '2026-11-21') ->> 'qty')::int = 2
        and (pg_temp.line35(r, '2026-11-21') ->> 'par')::int = 4
        and (pg_temp.line35(r, '2026-11-22') -> 'scanned') = 'false'::jsonb
        and pg_temp.line35(r, '2026-11-22') -> 'meDeleted' ->> 'label' = 'Deleted in MarginEdge #GONE-1'
        and pg_temp.line35(r, '2026-11-22') -> 'meDeleted' ->> 'source' = 'email'
        and pg_temp.line35(r, '2026-11-22') -> 'meDeleted' ->> 'reason' = 'missing page'
        and (pg_temp.line35(r, '2026-11-23') -> 'scanned') = 'false'::jsonb
        and not (pg_temp.line35(r, '2026-11-23') ? 'meDeleted')
        and (pg_temp.line35(r, '2026-11-24') -> 'scanned') = 'false'::jsonb
        and pg_temp.line35(r, '2026-11-24') -> 'meDeleted' ->> 'label' = 'No longer in MarginEdge #MISS-1'
        and pg_temp.line35(r, '2026-11-24') -> 'meDeleted' ->> 'source' = 'sweep', r);

    r := public.mog_invoices_put(key35, 9000350, '', jsonb_build_array(
      pg_temp.inv35('zz35-gone', 'ZZ35 Baldor', date '2026-11-23', 'GONE-1', '20')));
    perform pg_temp.chk('put again: the flagged invoice is live, and that order scans',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'updated')::int = 1
        and (select i.deleted_at is null and i.deleted_source is null and i.missing_count = 0
               from mog.me_invoices i where i.me_order_id = 'zz35-gone')
        and (select i.deleted_source = 'email' from mog.me_invoices i where i.me_order_id = 'zz35-aold'), r);
    r := public.mog_invoices(t35, date '2026-11-21', date '2026-11-27');
    perform pg_temp.chk('put again: the order takes the invoice that was sent back, and the other flag stays',
      (r -> 'data' ->> 'scanned')::int = 2 and (r -> 'data' ->> 'deleted')::int = 1
        and pg_temp.ord35(r, '2026-11-22', 'ZZ35 Baldor') -> 'invoice' ->> 'number' = 'GONE-1'
        and not (pg_temp.ord35(r, '2026-11-22', 'ZZ35 Baldor') ? 'deleted')
        and pg_temp.ord35(r, '2026-11-21', 'ZZ35 Sysco') -> 'invoice' ->> 'number' = 'LIVE-1'
        and pg_temp.ord35(r, '2026-11-24', 'ZZ35 Chef') -> 'deleted' ->> 'source' = 'sweep', r);

    perform pg_temp.chk('anon: the two calls are open, the helper and the table are not',
      has_function_privilege('anon', 'public.mog_invoices_deleted(text, bigint, jsonb)', 'execute')
        and has_function_privilege('anon', 'public.mog_invoices_sweep(text, bigint, date, date, jsonb)', 'execute')
        and has_function_privilege('anon', 'public.mog_invoices(text, date, date)', 'execute')
        and has_function_privilege('anon', 'public.mog_orders_export(text, text, date, integer)', 'execute')
        and not has_function_privilege('anon', 'mog.me_deleted_json(mog.me_invoices)', 'execute')
        and not has_function_privilege('anon', 'mog.me_matched_orders(bigint[], date, date)', 'execute')
        and not has_table_privilege('anon', 'mog.me_invoices', 'select'), null);

    raise exception 'mog_smoke35_rollback' using detail = current_setting('mog.smoke35');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke35_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke35', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept, and the two keys are unchanged',
    not exists (select 1 from mog.stores where slug like 'zztest35%')
      and not exists (select 1 from mog.order_log where slug like 'zztest35%')
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz35-%')
      and not exists (select 1 from mog.me_units where me_unit_id in (9000350, 9000351))
      and not exists (select 1 from mog.sr_stores where slug like 'zztest35%')
      and not exists (select 1 from mog.items where slug like 'zztest35%')
      and (select m.key_hash is not distinct from v_intake_before from mog.me_intake m where m.id)
      and (select m.key_hash is not distinct from v_read_before from mog.sr_read m where m.id), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke35')::jsonb) with ordinality as e(c, n)
 order by e.n;
