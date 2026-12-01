-- =====================================================================
-- MOG schema v28 — smoke test (run AFTER schema_v28.sql)
-- =====================================================================
-- Invoices: Grok Bot's intake (mog_invoices_put) and each vendor order
-- matched to a scanned MarginEdge invoice (mog_invoices), on three
-- throwaway stores: 'zztest28' (BOH) and 'zztest28f' (FOH) share the
-- MarginEdge location 9000028, 'zztest28x' has its own (9000029).
-- Checks:
--   * the key: none set refuses everything; mog.me_intake_new_key makes a
--     64-character key and keeps only its hash; a wrong key is refused;
--   * the intake: an unknown location, a body that isn't a list and more
--     than 2000 invoices are refused; bad rows are skipped with a reason;
--     sending an invoice again updates it; the location's name is kept;
--   * the match: a store not linked to a location; the loose vendor match
--     (case, punctuation, Inc. and LLC); an alias for the rest; BOH and FOH
--     sharing a vendor never share an invoice; a credit and an invoice
--     dated before the order never count; a window's earlier orders take
--     their invoices first; a window that ends before the next order never
--     gives its last order that next order's invoice, and counts only its
--     own days; one location never sees another's invoices;
--   * a bogus token, a start after the end, the default window;
--   * privileges: two entry points open, the internals and tables closed.
--
-- Rolls itself back, as smoke_v25 does: every write happens inside one
-- inner block that ends by raising 'mog_smoke28_rollback', which undoes
-- all of it (the key included); the results ride out in that error's
-- detail. Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke28', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke28',
    (current_setting('mog.smoke28')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- A throwaway store a phone can sign in to, its editor in the app: its token.
create or replace function pg_temp.store28(p_slug text)
returns text language plpgsql as $$
declare
  k text;
begin
  k := mog.provision_store(p_slug);
  perform public.mog_sync_set_pins(p_slug, k, '4321', null);
  perform mog.replace_catalog_tables(p_slug, jsonb_build_object(
    'profile', jsonb_build_object('timeZone', 'America/New_York', 'location', 'ZZ Smoke 28', 'abbr', 'ZZ28', 'concept', 'roll-play'),
    'vendors', '[{"name": "Sysco", "mults": [1,1,1,1,1,1,1], "cutoff": null}]'::jsonb,
    'areas', '[]'::jsonb, 'items', '[]'::jsonb, 'pickRows', '[]'::jsonb));
  perform public.mog_sync_push_catalog(p_slug, k, 1, mog.catalog_from_tables(p_slug));
  insert into mog.store_state (slug, cycle_date, day_of_week) values (p_slug, date '2026-11-07', 'Sat')
  on conflict (slug) do update set cycle_date = excluded.cycle_date;
  perform public.mog_sync_set_phone_direct(p_slug, k, true);
  perform public.mog_sync_switch_editor(p_slug, k, false);
  return public.mog_login(p_slug, '4321') -> 'data' ->> 'token';
end;
$$;

-- One order-log line: the store ordered p_qty of something from p_vendor that day.
create or replace function pg_temp.order28(p_slug text, p_day date, p_vendor text, p_qty numeric)
returns void language sql as $$
  insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, qty_ordered)
  values (p_slug, p_day, 1, p_vendor, 'ITEM-0001', 'Thing', p_qty);
$$;

-- One invoice as MarginEdge's API gives it.
create or replace function pg_temp.inv28(p_id text, p_vendor text, p_day text, p_total text, p_number text default null,
                                         p_status text default 'CLOSED', p_added text default '2026-11-08')
returns jsonb language sql as $$
  select jsonb_build_object('orderId', p_id, 'vendorName', p_vendor, 'vendorId', '82390', 'invoiceNumber', p_number,
                            'invoiceDate', p_day, 'createdDate', p_added, 'status', p_status, 'orderTotal', p_total);
$$;

-- The invoice number an order was matched to (null: none), from a mog_invoices answer.
create or replace function pg_temp.matched28(r jsonb, p_day text, p_vendor text)
returns text language sql as $$
  select o -> 'invoice' ->> 'number'
    from jsonb_array_elements(r -> 'data' -> 'orders') o
   where o ->> 'date' = p_day and o ->> 'vendor' = p_vendor;
$$;

do $$
declare
  t28   text;   -- tokens
  t28f  text;
  t28x  text;
  key28 text;
  r     jsonb;
  old_hash text;
  v_out text;
begin
  if exists (select 1 from mog.stores where slug in ('zztest28', 'zztest28f', 'zztest28x'))
     or exists (select 1 from mog.me_invoices where me_order_id like 'zz28-%') then
    raise exception 'smoke_v28: a zztest28 store or zz28 invoice already exists; this file never keeps one, so look before running';
  end if;
  select m.key_hash into old_hash from mog.me_intake m where m.id;

  begin
    t28  := pg_temp.store28('zztest28');
    t28f := pg_temp.store28('zztest28f');
    t28x := pg_temp.store28('zztest28x');
    perform pg_temp.chk('setup: three throwaway stores signed in',
      t28 is not null and t28f is not null and t28x is not null, null);

    -- ---- The orders ----
    perform pg_temp.order28('zztest28',  date '2026-11-02', 'Sysco', 2);
    perform pg_temp.order28('zztest28',  date '2026-11-02', 'Sysco', 1);        -- two lines, one expected invoice
    perform pg_temp.order28('zztest28',  date '2026-11-03', 'Sysco', 1);
    perform pg_temp.order28('zztest28',  date '2026-11-04', 'B&T', 1);
    perform pg_temp.order28('zztest28',  date '2026-11-05', 'Baldor', 1);
    perform pg_temp.order28('zztest28',  date '2026-11-06', 'Chef Center', 0);  -- nothing ordered: none expected
    perform pg_temp.order28('zztest28f', date '2026-11-02', 'Sysco', 1);
    perform pg_temp.order28('zztest28f', date '2026-11-04', 'Amazon', 1);
    perform pg_temp.order28('zztest28x', date '2026-11-02', 'Sysco', 1);

    -- ---- Not linked to a MarginEdge location yet ----
    r := public.mog_invoices(t28, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('read: a store not linked to a location answers linked false, nothing expected',
      (r ->> 'ok')::boolean and not (r -> 'data' ->> 'linked')::boolean
        and (r -> 'data' ->> 'expected')::int = 0 and jsonb_array_length(r -> 'data' -> 'orders') = 0, r);

    insert into mog.me_units (me_unit_id, slug) values (9000028, 'zztest28'), (9000028, 'zztest28f'), (9000029, 'zztest28x');

    -- ---- The key ----
    update mog.me_intake set key_hash = null where id;
    r := public.mog_invoices_put('anything', 9000028, '', '[]'::jsonb);
    perform pg_temp.chk('intake: with no key set, every call is BAD_INTAKE_KEY', r ->> 'error' = 'BAD_INTAKE_KEY', r);
    key28 := mog.me_intake_new_key();
    perform pg_temp.chk('intake: me_intake_new_key makes 64 hex characters and keeps only their hash',
      key28 ~ '^[0-9a-f]{64}$'
        and (select m.key_hash from mog.me_intake m where m.id) = mog.sha256_hex(key28)
        and (select m.key_hash from mog.me_intake m where m.id) <> key28, null);
    r := public.mog_invoices_put('not-the-key', 9000028, '', '[]'::jsonb);
    perform pg_temp.chk('intake: a wrong key is BAD_INTAKE_KEY', r ->> 'error' = 'BAD_INTAKE_KEY', r);
    r := public.mog_invoices_put(null, 9000028, '', '[]'::jsonb);
    perform pg_temp.chk('intake: no key at all is BAD_INTAKE_KEY', r ->> 'error' = 'BAD_INTAKE_KEY', r);

    -- ---- The intake's refusals ----
    r := public.mog_invoices_put(key28, 9999999, '', '[]'::jsonb);
    perform pg_temp.chk('intake: a location no store is linked to is UNKNOWN_UNIT', r ->> 'error' = 'UNKNOWN_UNIT', r);
    r := public.mog_invoices_put(key28, 9000028, '', '{"orderId": "zz28-x"}'::jsonb);
    perform pg_temp.chk('intake: a body that is not a list is refused', r ->> 'error' = 'REJECTED: invoices must be a list', r);
    r := public.mog_invoices_put(key28, 9000028, '',
      (select jsonb_agg(pg_temp.inv28('zz28-many-' || g, 'Sysco', '2026-11-03', '1')) from generate_series(1, 2001) g));
    perform pg_temp.chk('intake: more than 2000 invoices in one call is refused, nothing written',
      r ->> 'error' = 'REJECTED: at most 2000 invoices per call'
        and not exists (select 1 from mog.me_invoices where me_order_id like 'zz28-many-%'), r);

    -- ---- The invoices ----
    r := public.mog_invoices_put(key28, 9000028, 'ZZ Smoke 28 location', jsonb_build_array(
      pg_temp.inv28('zz28-a0', 'Sysco', '2026-11-01', '10', 'S-0'),                        -- before any order
      pg_temp.inv28('zz28-a1', 'Sysco', '2026-11-03', '100.50', 'S-1'),
      pg_temp.inv28('zz28-a2', 'SYSCO', '2026-11-03', '90', 'S-2'),
      pg_temp.inv28('zz28-a3', 'Sysco', '2026-11-04', 'abc', 'S-3', 'IMAGE_PENDING'),
      pg_temp.inv28('zz28-a4', 'Baldor Specialty Foods Inc.', '2026-11-06', '50', 'B-1'),
      pg_temp.inv28('zz28-a5', 'B&T Distributors, LLC', '2026-11-05', '40', 'BT-1'),
      pg_temp.inv28('zz28-a6', 'Sysco', '2026-11-03', '-25', 'S-CR'),                      -- a credit
      jsonb_build_object('orderId', '', 'vendorName', 'Sysco', 'invoiceDate', '2026-11-03'),
      jsonb_build_object('orderId', 'zz28-bad1', 'vendorName', '  ', 'invoiceDate', '2026-11-03'),
      jsonb_build_object('orderId', 'zz28-bad2', 'vendorName', 'Sysco', 'invoiceDate', '2026-02-30'),
      to_jsonb('just text'::text)));
    perform pg_temp.chk('intake: 7 invoices written, 4 bad rows skipped with their reasons, in order',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'inserted')::int = 7 and (r -> 'data' ->> 'updated')::int = 0
        and (select array_agg(s ->> 'reason' order by n) from jsonb_array_elements(r -> 'data' -> 'skipped') with ordinality x(s, n))
            = array['no orderId', 'no vendorName', 'no invoiceDate', 'not an invoice']
        and not exists (select 1 from mog.me_invoices where me_order_id in ('zz28-bad1', 'zz28-bad2')), r);
    perform pg_temp.chk('intake: fields kept as sent (total, added day, status, the match key); a total that is not a number is null',
      (select total = 100.50 and added_date = date '2026-11-08' and status = 'CLOSED' and invoice_number = 'S-1'
              and vendor_key = 'sysco' from mog.me_invoices where me_order_id = 'zz28-a1')
        and (select total is null and status = 'IMAGE_PENDING' from mog.me_invoices where me_order_id = 'zz28-a3')
        and (select vendor_key from mog.me_invoices where me_order_id = 'zz28-a4') = 'baldor specialty foods', null);
    perform pg_temp.chk('intake: the location''s name is kept on both its stores, the call recorded',
      (select bool_and(u.me_unit_name = 'ZZ Smoke 28 location') from mog.me_units u where u.me_unit_id = 9000028)
        and (select m.last_put_unit = 9000028 and m.last_put_count = 7 from mog.me_intake m where m.id), null);
    r := public.mog_invoices_put(key28, 9000028, '', jsonb_build_array(pg_temp.inv28('zz28-a3', 'Sysco', '2026-11-04', '80', 'S-3', 'CLOSED')));
    perform pg_temp.chk('intake: sending an invoice again updates it (status and total), none added',
      (r -> 'data' ->> 'inserted')::int = 0 and (r -> 'data' ->> 'updated')::int = 1
        and (select status = 'CLOSED' and total = 80 from mog.me_invoices where me_order_id = 'zz28-a3')
        and (select count(*) from mog.me_invoices where me_order_id like 'zz28-a%') = 7, r);
    r := public.mog_invoices_put(key28, 9000029, '', jsonb_build_array(pg_temp.inv28('zz28-b1', 'Sysco', '2026-11-03', '70', 'X-1')));
    perform pg_temp.chk('intake: the other location''s invoice written', (r -> 'data' ->> 'inserted')::int = 1, r);

    -- ---- The match, no aliases ----
    r := public.mog_invoices(t28, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('match BOH: 4 expected (two lines one day are one; nothing ordered is none), 2 scanned',
      (r -> 'data' ->> 'linked')::boolean and (r -> 'data' ->> 'expected')::int = 4 and (r -> 'data' ->> 'scanned')::int = 2, r);
    perform pg_temp.chk('match BOH: newest first; 11-02 takes S-1 (not the earlier S-0, not the credit), 11-03 takes S-3',
      (select array_agg(o ->> 'date' order by n) from jsonb_array_elements(r -> 'data' -> 'orders') with ordinality x(o, n))
          = array['2026-11-05', '2026-11-04', '2026-11-03', '2026-11-02']
        and pg_temp.matched28(r, '2026-11-02', 'Sysco') = 'S-1' and pg_temp.matched28(r, '2026-11-03', 'Sysco') = 'S-3', r);
    perform pg_temp.chk('match BOH: B&T and Baldor are missing until an alias names them',
      pg_temp.matched28(r, '2026-11-04', 'B&T') is null and pg_temp.matched28(r, '2026-11-05', 'Baldor') is null
        and (select o -> 'invoice' from jsonb_array_elements(r -> 'data' -> 'orders') o where o ->> 'vendor' = 'B&T') = 'null'::jsonb, r);
    perform pg_temp.chk('match BOH: the invoice''s day, added day, status and total come along',
      (select o -> 'invoice' ->> 'date' = '2026-11-04' and o -> 'invoice' ->> 'added' = '2026-11-08'
              and o -> 'invoice' ->> 'status' = 'CLOSED' and (o -> 'invoice' ->> 'total')::numeric = 80
         from jsonb_array_elements(r -> 'data' -> 'orders') o where o ->> 'date' = '2026-11-03'), r);
    r := public.mog_invoices(t28f, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('match FOH: the same location, the same vendor: it takes the other Sysco invoice (SYSCO, S-2), never S-1',
      (r -> 'data' ->> 'expected')::int = 2 and (r -> 'data' ->> 'scanned')::int = 1
        and pg_temp.matched28(r, '2026-11-02', 'Sysco') = 'S-2' and pg_temp.matched28(r, '2026-11-04', 'Amazon') is null, r);
    r := public.mog_invoices(t28x, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('match: a store at another location sees only its own location''s invoice',
      (r -> 'data' ->> 'expected')::int = 1 and pg_temp.matched28(r, '2026-11-02', 'Sysco') = 'X-1', r);
    r := public.mog_invoices(t28, '2026-11-03', '2026-11-07');
    perform pg_temp.chk('match: the window''s earlier orders take their invoices first (11-03 keeps S-3, never S-1)',
      (r -> 'data' ->> 'expected')::int = 3 and pg_temp.matched28(r, '2026-11-03', 'Sysco') = 'S-3', r);

    -- ---- Aliases ----
    insert into mog.me_vendor_aliases (me_vendor, vendor) values ('Baldor Specialty Foods Inc.', 'Baldor'), ('B&T Distributors LLC', 'B&T');
    r := public.mog_invoices(t28, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('aliases: B&T takes "B&T Distributors, LLC" (the alias spelled without the comma), Baldor its invoice: 4 of 4',
      (r -> 'data' ->> 'scanned')::int = 4 and pg_temp.matched28(r, '2026-11-04', 'B&T') = 'BT-1'
        and pg_temp.matched28(r, '2026-11-05', 'Baldor') = 'B-1', r);

    -- ---- A window that ends before the next order ----
    -- FOH orders Amazon again on 11-06; its invoice is dated 11-07. The 11-04 Amazon order
    -- has none of its own: its days end at 11-06, so 11-07's invoice is never its, whatever the window.
    perform pg_temp.order28('zztest28f', date '2026-11-06', 'Amazon', 1);
    r := public.mog_invoices_put(key28, 9000028, '', jsonb_build_array(pg_temp.inv28('zz28-c1', 'Amazon.com', '2026-11-07', '30', 'AMZ-1')));
    r := public.mog_invoices(t28f, '2026-11-01', '2026-11-05');
    perform pg_temp.chk('match: a window ending before the next order counts only its own days, and its last order never takes the next one''s invoice',
      (r -> 'data' ->> 'expected')::int = 2 and (r -> 'data' ->> 'scanned')::int = 1
        and pg_temp.matched28(r, '2026-11-04', 'Amazon') is null, r);
    r := public.mog_invoices(t28f, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('match: the next order takes its own invoice (11-06 Amazon takes AMZ-1), the 11-04 one stays missing',
      (r -> 'data' ->> 'expected')::int = 3 and (r -> 'data' ->> 'scanned')::int = 2
        and pg_temp.matched28(r, '2026-11-06', 'Amazon') = 'AMZ-1' and pg_temp.matched28(r, '2026-11-04', 'Amazon') is null, r);

    -- ---- Refusals and the default window ----
    r := public.mog_invoices('bogus', '2026-11-01', '2026-11-07');
    perform pg_temp.chk('read: a bogus token is SESSION_EXPIRED', r ->> 'error' = 'SESSION_EXPIRED', r);
    r := public.mog_invoices(t28, '2026-11-07', '2026-11-01');
    perform pg_temp.chk('read: a start after the end is refused', r ->> 'error' = 'REJECTED: the start date is after the end date', r);
    r := public.mog_invoices(t28, null, null);
    perform pg_temp.chk('read: no dates means the last 90 days to the store''s today',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'to') = r -> 'data' ->> 'today'
        and (r -> 'data' ->> 'to')::date - (r -> 'data' ->> 'from')::date = 90, r);

    -- ---- The loose match itself ----
    perform pg_temp.chk('vendor_key: case, punctuation, the and Inc./LLC/Co./.com left out',
      mog.vendor_key('Gold Crust Baking Co., Inc.') = 'gold crust baking'
        and mog.vendor_key('The Chef Warehouse') = 'chef warehouse'
        and mog.vendor_key('B&T Distributors LLC') = 'b t distributors'
        and mog.vendor_key('Amazon.com') = 'amazon'
        and mog.vendor_key('  SYSCO ') = 'sysco'
        and mog.vendor_key(null) = '', null);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the two entry points are open; the key maker and the helpers are not',
      has_function_privilege('anon', 'public.mog_invoices_put(text, bigint, text, jsonb)', 'execute')
        and has_function_privilege('anon', 'public.mog_invoices(text, date, date)', 'execute')
        and not has_function_privilege('anon', 'mog.me_intake_new_key()', 'execute')
        and not has_function_privilege('anon', 'mog.vendor_key(text)', 'execute')
        and not has_function_privilege('anon', 'mog.me_date(text)', 'execute'), null);
    perform pg_temp.chk('anon: the four tables are not readable',
      not has_table_privilege('anon', 'mog.me_invoices', 'select')
        and not has_table_privilege('anon', 'mog.me_units', 'select')
        and not has_table_privilege('anon', 'mog.me_vendor_aliases', 'select')
        and not has_table_privilege('anon', 'mog.me_intake', 'select'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke28_rollback' using detail = current_setting('mog.smoke28');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke28_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke28', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept (stores, orders, invoices, links, aliases, the key)',
    not exists (select 1 from mog.stores where slug in ('zztest28', 'zztest28f', 'zztest28x'))
      and not exists (select 1 from mog.order_log where slug in ('zztest28', 'zztest28f', 'zztest28x'))
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz28-%')
      and not exists (select 1 from mog.me_units where me_unit_id in (9000028, 9000029))
      and not exists (select 1 from mog.me_vendor_aliases where vendor in ('Baldor', 'B&T') and me_vendor in ('Baldor Specialty Foods Inc.', 'B&T Distributors LLC'))
      and (select m.key_hash from mog.me_intake m where m.id) is not distinct from old_hash, null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke28')::jsonb) with ordinality as e(c, n)
 order by e.n;
