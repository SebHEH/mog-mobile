-- =====================================================================
-- MOG schema v29 — smoke test (run AFTER schema_v29.sql)
-- =====================================================================
-- A vendor's MarginEdge name (mog.vendors.me_name, meName in the editor's
-- rows), on two throwaway stores sharing the MarginEdge location 9000039:
-- 'zztest29' (BOH) and 'zztest29f' (FOH), each with a vendor "Baldor".
-- Checks:
--   * nothing changes until a name is saved: no vendor has one, and the
--     tables read exactly as before;
--   * the clean rule: trimmed, null is none, 200 characters fine, 201 refused;
--   * a save through mog_editor_apply: stored trimmed and read back as
--     meName; only spaces is none; too long is refused, nothing written; a
--     new vendor saves with one; a days change carries it; a rename keeps it;
--   * a change read before the name was saved is refused (CONFLICT), so is
--     Undo of an older change, and Undo of the save takes the name off;
--   * Invoices: Baldor's order takes an invoice from "Baldor Specialty Foods
--     Inc." once BOH's Baldor has that MarginEdge name, never before; FOH's
--     Baldor, with none, still doesn't (one store's name never changes
--     another's), and takes the other invoice once it has its own; Undo takes
--     the match away again;
--   * privileges: the clean rule isn't open to the public key.
--
-- Rolls itself back, as smoke_v25 and smoke_v28 do: every write happens
-- inside one inner block that ends by raising 'mog_smoke29_rollback', which
-- undoes all of it; the results ride out in that error's detail. Every row
-- should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke29', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke29',
    (current_setting('mog.smoke29')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- A throwaway store with Baldor and Sysco, its editor in the app: the editor's token.
create or replace function pg_temp.store29(p_slug text)
returns text language plpgsql as $$
declare
  k text;
begin
  k := mog.provision_store(p_slug);
  perform public.mog_sync_set_pins(p_slug, k, '4321', null);
  perform mog.replace_catalog_tables(p_slug, jsonb_build_object(
    'profile', jsonb_build_object('timeZone', 'America/New_York', 'location', 'ZZ Smoke 29', 'abbr', 'ZZ29', 'concept', 'roll-play'),
    'vendors', '[{"name": "Baldor", "mults": [1,1,1,1,1,0,0], "cutoff": "10:00"},
                 {"name": "Sysco", "mults": [1,1,1,1,1,1,1], "cutoff": null}]'::jsonb,
    'areas', '[]'::jsonb, 'items', '[]'::jsonb, 'pickRows', '[]'::jsonb));
  perform public.mog_sync_push_catalog(p_slug, k, 1, mog.catalog_from_tables(p_slug));
  insert into mog.store_state (slug, cycle_date, day_of_week) values (p_slug, date '2026-11-07', 'Sat')
  on conflict (slug) do update set cycle_date = excluded.cycle_date;
  perform public.mog_sync_set_phone_direct(p_slug, k, true);
  perform public.mog_sync_switch_editor(p_slug, k, false);
  return public.mog_editor_login(p_slug, '4321') -> 'data' ->> 'token';
end;
$$;

-- One order-log line: the store ordered one of something from p_vendor that day.
create or replace function pg_temp.order29(p_slug text, p_day date, p_vendor text)
returns void language sql as $$
  insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, qty_ordered)
  values (p_slug, p_day, 1, p_vendor, 'ITEM-0001', 'Thing', 1);
$$;

-- One scanned invoice at the location, as the intake keeps it.
create or replace function pg_temp.inv29(p_id text, p_vendor text, p_day date)
returns void language sql as $$
  insert into mog.me_invoices (me_order_id, me_unit_id, vendor, vendor_key, invoice_number, invoice_date, status, total)
  values (p_id, 9000039, p_vendor, mog.vendor_key(p_vendor), p_id, p_day, 'CLOSED', 10);
$$;

-- The invoice number an order was matched to (null: none), from a mog_invoices answer.
create or replace function pg_temp.matched29(r jsonb, p_day text, p_vendor text)
returns text language sql as $$
  select o -> 'invoice' ->> 'number'
    from jsonb_array_elements(r -> 'data' -> 'orders') o
   where o ->> 'date' = p_day and o ->> 'vendor' = p_vendor;
$$;

-- A vendor row as the editor reads it.
create or replace function pg_temp.vendor29(p_slug text, p_name text)
returns jsonb language sql as $$
  select mog.editor_current(p_slug, 'vendors', jsonb_build_object('name', p_name));
$$;

-- One vendor change saved the way the app saves it: the answer.
create or replace function pg_temp.save29(p_tok text, p_before jsonb, p_after jsonb)
returns jsonb language sql as $$
  select public.mog_editor_apply(p_tok, 'Updated vendor (smoke v29)', 'Smoke',
           jsonb_build_array(jsonb_build_object('t', 'vendors', 'before', p_before, 'after', p_after)));
$$;

do $$
declare
  t29      text;    -- editor tokens
  t29f     text;
  r        jsonb;
  cur      jsonb;   -- a vendor row as read before a change
  cid_days bigint;
  cid_name bigint;
  v_ok     boolean;
  v_out    text;
begin
  if exists (select 1 from mog.stores where slug in ('zztest29', 'zztest29f'))
     or exists (select 1 from mog.me_invoices where me_order_id like 'zz29-%')
     or exists (select 1 from mog.me_units where me_unit_id = 9000039) then
    raise exception 'smoke_v29: a zztest29 store, a zz29 invoice or the location 9000039 already exists; this file never keeps one, so look before running';
  end if;

  begin
    t29  := pg_temp.store29('zztest29');
    t29f := pg_temp.store29('zztest29f');
    insert into mog.me_units (me_unit_id, slug, me_unit_name)
    values (9000039, 'zztest29', 'ZZ Smoke 29'), (9000039, 'zztest29f', 'ZZ Smoke 29');
    perform pg_temp.order29('zztest29',  date '2026-11-02', 'Baldor');
    perform pg_temp.order29('zztest29f', date '2026-11-02', 'Baldor');
    perform pg_temp.inv29('zz29-b1', 'Baldor Specialty Foods Inc.', date '2026-11-03');
    perform pg_temp.inv29('zz29-b2', 'Baldor Specialty Foods Inc.', date '2026-11-03');
    perform pg_temp.chk('setup: two throwaway stores signed in to the editor, one MarginEdge location',
      t29 is not null and t29f is not null, null);

    -- ---- Nothing changes until a name is saved ----
    perform pg_temp.chk('start: no vendor has a MarginEdge name, and the tables read as before',
      (select bool_and(me_name = '') from mog.vendors where slug in ('zztest29', 'zztest29f'))
        and not exists (select 1 from jsonb_array_elements(mog.tables_json('zztest29') -> 'vendors') e where e ? 'meName')
        and pg_temp.vendor29('zztest29', 'Baldor') = '{"name": "Baldor", "mults": [1,1,1,1,1,0,0], "cutoff": "10:00"}'::jsonb, null);

    -- ---- The clean rule ----
    perform pg_temp.chk('clean: trimmed, null and only spaces are none, 200 characters is fine',
      mog.vendor_me_name_clean('  Baldor Specialty Foods Inc.  ') = 'Baldor Specialty Foods Inc.'
        and mog.vendor_me_name_clean(null) = '' and mog.vendor_me_name_clean('   ') = ''
        and length(mog.vendor_me_name_clean(repeat('x', 200))) = 200, null);
    begin
      perform mog.vendor_me_name_clean(repeat('x', 201));
      v_ok := false;
    exception when others then
      v_ok := sqlerrm like 'MarginEdge name is longer than 200 characters%';
    end;
    perform pg_temp.chk('clean: 201 characters is refused', v_ok, null);

    -- ---- Invoices before any name ----
    r := public.mog_invoices(t29, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('invoices: before a MarginEdge name, Baldor''s order doesn''t take "Baldor Specialty Foods Inc."',
      (r -> 'data' ->> 'expected')::int = 1 and (r -> 'data' ->> 'scanned')::int = 0
        and pg_temp.matched29(r, '2026-11-02', 'Baldor') is null, r);

    -- ---- A change before any name (its Undo is refused further down) ----
    cur := pg_temp.vendor29('zztest29', 'Baldor');
    r := pg_temp.save29(t29, cur, cur || '{"mults": [2,1,1,1,1,0,0]}');
    cid_days := (r -> 'data' ->> 'changeId')::bigint;
    perform pg_temp.chk('days: a change with no MarginEdge name saves as before', (r ->> 'ok')::boolean, r);

    -- ---- Saving a name ----
    cur := pg_temp.vendor29('zztest29', 'Baldor');
    r := pg_temp.save29(t29, cur, cur || '{"meName": "  Baldor Specialty Foods Inc. "}');
    cid_name := (r -> 'data' ->> 'changeId')::bigint;
    perform pg_temp.chk('save: stored trimmed, read back as meName, on that vendor only',
      (r ->> 'ok')::boolean
        and (select me_name = 'Baldor Specialty Foods Inc.' from mog.vendors where slug = 'zztest29' and name = 'Baldor')
        and pg_temp.vendor29('zztest29', 'Baldor') ->> 'meName' = 'Baldor Specialty Foods Inc.'
        and (select count(*) = 1 from jsonb_array_elements(mog.tables_json('zztest29') -> 'vendors') e where e ? 'meName'), r);

    -- ---- A stale read ----
    r := pg_temp.save29(t29, cur, cur || '{"mults": [3,1,1,1,1,0,0]}');
    perform pg_temp.chk('conflict: a change read before the name was saved is refused, nothing written',
      r ->> 'error' = 'CONFLICT'
        and (select mults[1] = 2 and me_name = 'Baldor Specialty Foods Inc.' from mog.vendors where slug = 'zztest29' and name = 'Baldor'), r);

    -- ---- Invoices with the name ----
    r := public.mog_invoices(t29, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('invoices: with the name, Baldor''s order takes the first "Baldor Specialty Foods Inc." invoice',
      (r -> 'data' ->> 'scanned')::int = 1 and pg_temp.matched29(r, '2026-11-02', 'Baldor') = 'zz29-b1', r);
    r := public.mog_invoices(t29f, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('invoices: FOH''s Baldor, with no name of its own, still doesn''t take one',
      (r -> 'data' ->> 'expected')::int = 1 and (r -> 'data' ->> 'scanned')::int = 0
        and pg_temp.matched29(r, '2026-11-02', 'Baldor') is null, r);
    cur := pg_temp.vendor29('zztest29f', 'Baldor');
    r := pg_temp.save29(t29f, cur, cur || '{"meName": "BALDOR SPECIALTY FOODS, INC"}');
    r := public.mog_invoices(t29f, '2026-11-01', '2026-11-07');
    perform pg_temp.chk('invoices: once FOH names it too (spelled loosely), it takes the other invoice, never BOH''s',
      (r -> 'data' ->> 'scanned')::int = 1 and pg_temp.matched29(r, '2026-11-02', 'Baldor') = 'zz29-b2', r);

    -- ---- Undo ----
    r := public.mog_editor_undo(t29, cid_days, null);
    perform pg_temp.chk('undo: the change before the name is refused, so the name stays',
      r ->> 'error' = 'CONFLICT'
        and (select me_name = 'Baldor Specialty Foods Inc.' from mog.vendors where slug = 'zztest29' and name = 'Baldor'), r);
    r := public.mog_editor_undo(t29, cid_name, null);
    perform pg_temp.chk('undo: the name comes off, the tables no longer carry it, and the match goes with it',
      (r ->> 'ok')::boolean
        and (select me_name = '' from mog.vendors where slug = 'zztest29' and name = 'Baldor')
        and not exists (select 1 from jsonb_array_elements(mog.tables_json('zztest29') -> 'vendors') e where e ? 'meName')
        and (public.mog_invoices(t29, '2026-11-01', '2026-11-07') -> 'data' ->> 'scanned')::int = 0, r);

    -- ---- Only spaces, too long ----
    cur := pg_temp.vendor29('zztest29', 'Sysco');
    r := pg_temp.save29(t29, cur, cur || '{"meName": "   "}');
    perform pg_temp.chk('save: only spaces is no name, and the row reads as before',
      (r ->> 'ok')::boolean
        and (select me_name = '' from mog.vendors where slug = 'zztest29' and name = 'Sysco')
        and not (pg_temp.vendor29('zztest29', 'Sysco') ? 'meName'), r);
    cur := pg_temp.vendor29('zztest29', 'Sysco');
    r := pg_temp.save29(t29, cur, cur || jsonb_build_object('meName', repeat('x', 201)));
    perform pg_temp.chk('too long: a 201-character MarginEdge name is refused, nothing written',
      r ->> 'error' like 'REJECTED%'
        and (select me_name = '' from mog.vendors where slug = 'zztest29' and name = 'Sysco'), r);

    -- ---- A new vendor with a name; a days change and a rename carry it ----
    r := public.mog_editor_apply(t29, 'Added vendor "Depot"', 'Smoke',
           '[{"t": "vendors", "before": null,
              "after": {"name": "Depot", "mults": [0,0,0,0,0,0,0], "cutoff": null, "meName": "Restaurant Depot LLC"}}]'::jsonb);
    perform pg_temp.chk('add: a new vendor saves with its MarginEdge name',
      (r ->> 'ok')::boolean
        and (select me_name = 'Restaurant Depot LLC' from mog.vendors where slug = 'zztest29' and name = 'Depot'), r);
    cur := pg_temp.vendor29('zztest29', 'Depot');
    r := pg_temp.save29(t29, cur, cur || '{"mults": [1,0,0,0,0,0,0]}');
    perform pg_temp.chk('days: a change that carries the name keeps it',
      (r ->> 'ok')::boolean
        and (select mults[1] = 1 and me_name = 'Restaurant Depot LLC' from mog.vendors where slug = 'zztest29' and name = 'Depot'), r);
    r := public.mog_editor_apply(t29, 'Renamed vendor "Depot" to "Restaurant Depot"', null,
           '[{"rename": "vendors", "from": "Depot", "to": "Restaurant Depot"}]'::jsonb);
    perform pg_temp.chk('rename: the vendor keeps its MarginEdge name under its new name',
      (r ->> 'ok')::boolean
        and (select me_name = 'Restaurant Depot LLC' from mog.vendors where slug = 'zztest29' and name = 'Restaurant Depot'), r);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the clean rule is not open to the public key; Invoices still is',
      not has_function_privilege('anon', 'mog.vendor_me_name_clean(text)', 'execute')
        and has_function_privilege('anon', 'public.mog_invoices(text, date, date)', 'execute'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke29_rollback' using detail = current_setting('mog.smoke29');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke29_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke29', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept (stores, orders, invoices, the location)',
    not exists (select 1 from mog.stores where slug in ('zztest29', 'zztest29f'))
      and not exists (select 1 from mog.order_log where slug in ('zztest29', 'zztest29f'))
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz29-%')
      and not exists (select 1 from mog.me_units where me_unit_id = 9000039), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke29')::jsonb) with ordinality as e(c, n)
 order by e.n;
