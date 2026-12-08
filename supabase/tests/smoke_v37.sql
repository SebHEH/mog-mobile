-- =====================================================================
-- MOG schema v37 — smoke test (run AFTER schema_v37.sql)
-- =====================================================================
-- mog_orders_export sends each line's MarginEdge invoice (meInvoice) and
-- each linked store's meAsOf. Three throwaway stores: zz37a and zz37b share
-- one MarginEdge location (910371), zz37c is linked to none. On the night
-- of 2026-11-28 zz37a orders from Vendor A (invoice A-100, IMAGE_PENDING),
-- Vendor B (no invoice) and Vendor C (invoice C-300, removed by email), and
-- zz37b orders from Vendor A too; zz37c orders from Vendor A. This file
-- checks:
--   * the line whose invoice MarginEdge has carries { number, date, status };
--   * a line with no invoice carries none, and a removed one sends
--     meDeleted and no meInvoice;
--   * at the shared location only the store that took the invoice carries
--     it (the same store that reads scanned true);
--   * a linked store says when its invoices were last sent in, in its time
--     zone; an unlinked store says nothing new and reads scanned null;
--   * every other field of a line is as v36 sends it;
--   * the export stays open.
--
-- Each read names one throwaway store (p_slug), so no live store is read.
-- Rolls itself back, like smoke_v25: no row of it is kept, and the read key
-- is as it was. It refuses to start when a throwaway row is already there.
-- Every row should say PASS.
-- =====================================================================

select set_config('mog.smoke37', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke37',
    (current_setting('mog.smoke37')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 500))))::text,
    false);
$$;

create or replace function pg_temp.ex(p_key text, p_slug text, p_cycle date, p_cycles integer)
returns jsonb language sql as $$
  select public.mog_orders_export(p_key, p_slug, p_cycle, p_cycles);
$$;

create or replace function pg_temp.line37(r jsonb, p_slug text, p_day text, p_item text)
returns jsonb language sql as $$
  select e
    from jsonb_array_elements(r -> 'data' -> 'lines') e
   where e ->> 'slug' = p_slug and e ->> 'cycle' = p_day and e ->> 'itemId' = p_item;
$$;

create or replace function pg_temp.store37(r jsonb, p_slug text)
returns jsonb language sql as $$
  select e
    from jsonb_array_elements(r -> 'data' -> 'stores') e
   where e ->> 'slug' = p_slug;
$$;

do $$
declare
  v_hash_before text;
  v_read_before timestamptz;
  v_lines_before integer;
  v_out text;
  key37 text;
  ra jsonb;
  rb jsonb;
  rc jsonb;
  la jsonb;
begin
  select m.key_hash, m.last_read_at, m.last_read_lines
    into v_hash_before, v_read_before, v_lines_before
    from mog.sr_read m where m.id;

  if exists (select 1 from mog.stores where slug like 'zz37%')
     or exists (select 1 from mog.sr_stores where slug like 'zz37%')
     or exists (select 1 from mog.order_log where slug like 'zz37%')
     or exists (select 1 from mog.me_invoices where me_order_id like 'zz37inv-%' or me_unit_id = 910371)
     or exists (select 1 from mog.me_units where me_unit_id = 910371) then
    raise exception 'smoke_v37: a zz37 store, invoice or unit 910371 already exists; this file never keeps one, so look before running';
  end if;

  begin
    perform mog.provision_store('zz37a');
    perform mog.provision_store('zz37b');
    perform mog.provision_store('zz37c');
    insert into mog.sr_stores (slug, sr_store, dept) values
      ('zz37a', 'sr37', 'boh'), ('zz37b', 'sr37', 'foh'), ('zz37c', 'sr37x', 'boh');
    insert into mog.me_units (me_unit_id, slug, me_unit_name) values
      (910371, 'zz37a', 'ZZ37'), (910371, 'zz37b', 'ZZ37');

    insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, qty_ordered) values
      ('zz37a', date '2026-11-28', 1, 'Vendor A', 'IA', 'Item A', 2),
      ('zz37a', date '2026-11-28', 2, 'Vendor B', 'IB', 'Item B', 3),
      ('zz37a', date '2026-11-28', 3, 'Vendor C', 'IC', 'Item C', 4),
      ('zz37b', date '2026-11-28', 1, 'Vendor A', 'IA2', 'Item A2', 1),
      ('zz37c', date '2026-11-28', 1, 'Vendor A', 'IA3', 'Item A3', 5);

    insert into mog.me_invoices (me_order_id, me_unit_id, vendor, vendor_key, invoice_number, invoice_date, status, total, updated_at)
    values ('zz37inv-a', 910371, 'Vendor A', mog.vendor_key('Vendor A'), 'A-100', date '2026-11-29', 'IMAGE_PENDING', 12.5,
            timestamptz '2026-11-30 14:05:00-05');
    insert into mog.me_invoices (me_order_id, me_unit_id, vendor, vendor_key, invoice_number, invoice_date, status, total, updated_at,
                                 deleted_at, deleted_source, deleted_reason)
    values ('zz37inv-c', 910371, 'Vendor C', mog.vendor_key('Vendor C'), 'C-300', date '2026-11-29', 'CLOSED', 30,
            timestamptz '2026-11-30 09:00:00-05', timestamptz '2026-11-30 10:00:00-05', 'email', 'missing page');

    key37 := mog.sr_read_new_key();
    ra := pg_temp.ex(key37, 'zz37a', null, 3);
    rb := pg_temp.ex(key37, 'zz37b', null, 3);
    rc := pg_temp.ex(key37, 'zz37c', null, 3);
    la := pg_temp.line37(ra, 'zz37a', '2026-11-28', 'IA');

    perform pg_temp.chk('invoice: the line whose invoice MarginEdge has carries its number, date and status',
      (ra ->> 'ok') = 'true'
        and la -> 'meInvoice' = '{"number":"A-100","date":"2026-11-29","status":"IMAGE_PENDING"}'::jsonb
        and la -> 'scanned' = 'true'::jsonb
        and not (la ? 'meDeleted'), ra);

    perform pg_temp.chk('invoice: a line with no invoice carries none',
      pg_temp.line37(ra, 'zz37a', '2026-11-28', 'IB') -> 'scanned' = 'false'::jsonb
        and not (pg_temp.line37(ra, 'zz37a', '2026-11-28', 'IB') ? 'meInvoice')
        and not (pg_temp.line37(ra, 'zz37a', '2026-11-28', 'IB') ? 'meDeleted'), ra);

    perform pg_temp.chk('invoice: a removed invoice sends meDeleted and no meInvoice',
      pg_temp.line37(ra, 'zz37a', '2026-11-28', 'IC') -> 'scanned' = 'false'::jsonb
        and pg_temp.line37(ra, 'zz37a', '2026-11-28', 'IC') -> 'meDeleted' ->> 'number' = 'C-300'
        and not (pg_temp.line37(ra, 'zz37a', '2026-11-28', 'IC') ? 'meInvoice'), ra);

    perform pg_temp.chk('invoice: at a shared location only the store that took the invoice carries it',
      (rb ->> 'ok') = 'true'
        and pg_temp.line37(rb, 'zz37b', '2026-11-28', 'IA2') -> 'scanned' = 'false'::jsonb
        and not (pg_temp.line37(rb, 'zz37b', '2026-11-28', 'IA2') ? 'meInvoice'), rb);

    perform pg_temp.chk('asOf: a linked store says when its invoices were last sent in; an unlinked store says nothing new',
      pg_temp.store37(ra, 'zz37a') ->> 'meAsOf' = to_char(timestamptz '2026-11-30 14:05:00-05' at time zone mog.store_tz('zz37a'), 'YYYY-MM-DD HH24:MI')
        and pg_temp.store37(rb, 'zz37b') ->> 'meAsOf' = pg_temp.store37(ra, 'zz37a') ->> 'meAsOf'
        and (rc ->> 'ok') = 'true'
        and not (pg_temp.store37(rc, 'zz37c') ? 'meAsOf')
        and pg_temp.line37(rc, 'zz37c', '2026-11-28', 'IA3') -> 'scanned' = 'null'::jsonb
        and not (pg_temp.line37(rc, 'zz37c', '2026-11-28', 'IA3') ? 'meInvoice'),
      jsonb_build_object('a', pg_temp.store37(ra, 'zz37a'), 'c', pg_temp.store37(rc, 'zz37c')));

    perform pg_temp.chk('shape: every other field of a line is as v36 sends it',
      (select array_agg(k order by k) from jsonb_object_keys(la) k)
        = array['cycle','dept','item','itemId','meInvoice','pack','par','qty','scanned','slug','srStore','vendor']
        and la ->> 'slug' = 'zz37a' and la ->> 'srStore' = 'sr37' and la ->> 'dept' = 'boh' and la ->> 'cycle' = '2026-11-28'
        and la ->> 'vendor' = 'Vendor A' and la ->> 'item' = 'Item A' and (la ->> 'qty')::numeric = 2,
      la);

    perform pg_temp.chk('anon: the export stays open',
      has_function_privilege('anon', 'public.mog_orders_export(text, text, date, integer)', 'execute'), null);

    raise exception 'mog_smoke37_rollback' using detail = current_setting('mog.smoke37');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke37_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke37', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept, and the read key is as it was',
    not exists (select 1 from mog.stores where slug like 'zz37%')
      and not exists (select 1 from mog.sr_stores where slug like 'zz37%')
      and not exists (select 1 from mog.order_log where slug like 'zz37%')
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz37inv-%')
      and not exists (select 1 from mog.me_units where me_unit_id = 910371)
      and (select key_hash from mog.sr_read where id) is not distinct from v_hash_before
      and (select last_read_at from mog.sr_read where id) is not distinct from v_read_before
      and (select last_read_lines from mog.sr_read where id) is not distinct from v_lines_before, null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke37')::jsonb) with ordinality as e(c, n)
 order by e.n;
