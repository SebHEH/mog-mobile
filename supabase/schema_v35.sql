-- =====================================================================
-- MOG on Supabase — schema v35   (run AFTER schema.sql and v2 to v34)
-- =====================================================================
-- A MarginEdge invoice that was removed is a third state. It is not scanned,
-- and it is not the same as an order that never had an invoice.
-- Donovan, 2026-12-08.
--
-- Two signals, both from the intake script, both with Grok Bot's intake key
-- (the same key as mog_invoices_put):
--
--   * mog_invoices_deleted(p_key, p_unit, p_deleted): a MarginEdge removal
--     notice. p_deleted is a list of { orderId, invoiceNumber, vendorName,
--     uploadDate, reason }. The match is (p_unit, orderId) only: invoice
--     numbers repeat, so they are not a key. An orderId this unit does not
--     have is reported in unknown and no row is created. A notice for a
--     different unit does not flag the row.
--
--   * mog_invoices_sweep(p_key, p_unit, p_from, p_to, p_order_ids): the day's
--     full list of MarginEdge orderIds for that unit inside the window (the
--     intake uses the trailing 21 days; this accepts 1 to 31). An in-window
--     invoice that is absent twice in a row is flagged "No longer in
--     MarginEdge". One that is in the list again is cleared, when the flag
--     came from this sweep. An invoice whose date is outside the window is
--     left alone. The call writes nothing when the list is too small to be
--     the whole window, or when it matches fewer than half of the live
--     in-window rows (a partial scrape or the wrong unit). It can never
--     flag more than half of those rows in one call, and a window with a
--     single live invoice cannot be flagged this way.
--
-- mog_invoices_put clears the flag on conflict: an invoice sent again is live.
--
-- mog.me_matched_orders (v33) skips a flagged row when it looks for a live
-- invoice, and adds a "deleted" object only when the only match is a flagged
-- one. A live invoice in the same window wins. public.mog_invoices counts
-- scanned and deleted apart. mog.unscanned_missing still lists an order whose
-- only invoice is flagged (it is not scanned) and carries the object so the
-- Sunday email can say so. mog_orders_export keeps scanned false for that
-- order and adds meDeleted, so Store Reports can show the label.
--
-- Re-running is safe: the columns are added only when missing, the functions
-- are replaced, no row is written.
-- Rollback: re-run mog_invoices_put from schema_v28.sql, me_matched_orders,
-- mog_invoices and unscanned_missing from schema_v33.sql, and
-- mog_orders_export from schema_v34.sql, then revoke execute on
-- public.mog_invoices_deleted(text, bigint, jsonb) and
-- public.mog_invoices_sweep(text, bigint, date, date, jsonb). The columns
-- stay, unused. A row already flagged stays flagged until a later put.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mog_invoices_put(text, bigint, text, jsonb)') is null
     or to_regprocedure('mog.me_matched_orders(bigint[], date, date)') is null
     or to_regprocedure('public.mog_invoices(text, date, date)') is null
     or to_regprocedure('mog.unscanned_missing(text, date)') is null
     or to_regprocedure('public.mog_orders_export(text, text, date, integer)') is null then
    raise exception 'schema_v35 runs after schema_v34 (mog_invoices_put, me_matched_orders, mog_invoices, unscanned_missing or mog_orders_export is missing); nothing changed';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- The flag on an invoice row
-- ---------------------------------------------------------------------

alter table mog.me_invoices
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_reason text,
  add column if not exists deleted_source text,
  add column if not exists missing_count integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'me_invoices_deleted_chk' and conrelid = 'mog.me_invoices'::regclass
  ) then
    alter table mog.me_invoices add constraint me_invoices_deleted_chk check (
      missing_count >= 0
      and (
        (deleted_at is null and deleted_source is null)
        or (deleted_at is not null and deleted_source in ('email', 'sweep'))
      )
    );
  end if;
end;
$$;

create index if not exists me_invoices_window_idx on mog.me_invoices (me_unit_id, invoice_date);


-- ---------------------------------------------------------------------
-- What a flagged invoice looks like on an order
-- ---------------------------------------------------------------------

create or replace function mog.me_deleted_json(p mog.me_invoices)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'number', p.invoice_number,
    'date', to_char(p.invoice_date, 'YYYY-MM-DD'),
    'added', to_char(p.added_date, 'YYYY-MM-DD'),
    'status', p.status,
    'total', p.total,
    'vendor', p.vendor,
    'reason', p.deleted_reason,
    'source', p.deleted_source,
    'deleted', to_char(p.deleted_at at time zone 'America/New_York', 'YYYY-MM-DD'));
$$;


-- ---------------------------------------------------------------------
-- Sending an invoice again clears the flag (v28's put, plus that)
-- ---------------------------------------------------------------------

create or replace function public.mog_invoices_put(p_key text, p_unit bigint, p_unit_name text, p_invoices jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hash    text;
  one       jsonb;
  v_id      text;
  v_vendor  text;
  v_date    date;
  v_new     boolean;
  v_ins     integer := 0;
  v_upd     integer := 0;
  v_skip    jsonb := '[]'::jsonb;
begin
  select m.key_hash into v_hash from mog.me_intake m where m.id;
  if v_hash is null or coalesce(p_key, '') = '' or mog.sha256_hex(p_key) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'BAD_INTAKE_KEY');
  end if;
  if p_unit is null or not exists (select 1 from mog.me_units u where u.me_unit_id = p_unit) then
    return jsonb_build_object('ok', false, 'error', 'UNKNOWN_UNIT');
  end if;
  if jsonb_typeof(p_invoices) is distinct from 'array' then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: invoices must be a list');
  end if;
  if jsonb_array_length(p_invoices) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: at most 2000 invoices per call');
  end if;

  for one in select e from jsonb_array_elements(p_invoices) e loop
    if jsonb_typeof(one) is distinct from 'object' then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('orderId', null, 'reason', 'not an invoice'));
      continue;
    end if;
    v_id := left(btrim(coalesce(one ->> 'orderId', '')), 80);
    v_vendor := left(btrim(coalesce(one ->> 'vendorName', '')), 200);
    v_date := mog.me_date(one ->> 'invoiceDate');
    if v_id = '' or v_vendor = '' or v_date is null then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('orderId', nullif(v_id, ''),
        'reason', case when v_id = '' then 'no orderId' when v_vendor = '' then 'no vendorName' else 'no invoiceDate' end));
      continue;
    end if;
    insert into mog.me_invoices as t
      (me_order_id, me_unit_id, vendor, vendor_key, me_vendor_id, invoice_number, invoice_date, added_date, status, total)
    values
      (v_id, p_unit, v_vendor, mog.vendor_key(v_vendor),
       nullif(left(btrim(coalesce(one ->> 'vendorId', '')), 80), ''),
       nullif(left(btrim(coalesce(one ->> 'invoiceNumber', '')), 80), ''),
       v_date, mog.me_date(one ->> 'createdDate'),
       left(btrim(coalesce(one ->> 'status', '')), 40), mog.me_num(one ->> 'orderTotal'))
    on conflict (me_order_id) do update set
      me_unit_id = excluded.me_unit_id, vendor = excluded.vendor, vendor_key = excluded.vendor_key,
      me_vendor_id = excluded.me_vendor_id, invoice_number = excluded.invoice_number,
      invoice_date = excluded.invoice_date, added_date = excluded.added_date,
      status = excluded.status, total = excluded.total,
      deleted_at = null, deleted_reason = null, deleted_source = null, missing_count = 0,
      updated_at = now()
    returning (t.xmax = 0) into v_new;
    if v_new then v_ins := v_ins + 1; else v_upd := v_upd + 1; end if;
  end loop;

  if btrim(coalesce(p_unit_name, '')) <> '' then
    update mog.me_units u set me_unit_name = left(btrim(p_unit_name), 120)
     where u.me_unit_id = p_unit and u.me_unit_name is distinct from left(btrim(p_unit_name), 120);
  end if;
  update mog.me_intake m set last_put_at = now(), last_put_unit = p_unit, last_put_count = v_ins + v_upd
   where m.id;
  return jsonb_build_object('ok', true, 'data',
    jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'skipped', v_skip));
end;
$$;


-- ---------------------------------------------------------------------
-- A removal notice: flag the row, or report that this unit has no such orderId
-- ---------------------------------------------------------------------

create or replace function public.mog_invoices_deleted(p_key text, p_unit bigint, p_deleted jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hash    text;
  one       jsonb;
  v_id      text;
  v_reason  text;
  v_marked  integer := 0;
  v_unknown jsonb := '[]'::jsonb;
begin
  select m.key_hash into v_hash from mog.me_intake m where m.id;
  if v_hash is null or coalesce(p_key, '') = '' or mog.sha256_hex(p_key) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'BAD_INTAKE_KEY');
  end if;
  if p_unit is null or not exists (select 1 from mog.me_units u where u.me_unit_id = p_unit) then
    return jsonb_build_object('ok', false, 'error', 'UNKNOWN_UNIT');
  end if;
  if jsonb_typeof(p_deleted) is distinct from 'array' then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: deleted must be a list');
  end if;
  if jsonb_array_length(p_deleted) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: at most 2000 invoices per call');
  end if;

  for one in select e from jsonb_array_elements(p_deleted) e loop
    if jsonb_typeof(one) is distinct from 'object' then
      v_unknown := v_unknown || jsonb_build_array('null'::jsonb);
      continue;
    end if;
    v_id := left(btrim(coalesce(one ->> 'orderId', '')), 80);
    if v_id = '' then
      v_unknown := v_unknown || jsonb_build_array('null'::jsonb);
      continue;
    end if;
    v_reason := nullif(left(btrim(coalesce(one ->> 'reason', '')), 200), '');
    update mog.me_invoices i
       set deleted_at = now(),
           deleted_reason = v_reason,
           deleted_source = 'email',
           missing_count = 0,
           updated_at = now()
     where i.me_order_id = v_id and i.me_unit_id = p_unit;
    if found then
      v_marked := v_marked + 1;
    else
      v_unknown := v_unknown || jsonb_build_array(to_jsonb(v_id));
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'data',
    jsonb_build_object('marked', v_marked, 'unknown', v_unknown));
end;
$$;


-- ---------------------------------------------------------------------
-- The day's orderId list: two absences flag, a return clears, a short list refuses
-- ---------------------------------------------------------------------

create or replace function public.mog_invoices_sweep(
  p_key text, p_unit bigint, p_from date, p_to date, p_order_ids jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hash    text;
  v_ids     text[] := '{}';
  v_live    integer := 0;
  v_listed  integer := 0;
  v_matched integer := 0;
  v_missed  integer := 0;
  v_flagged integer := 0;
  v_reset   integer := 0;
  v_revived integer := 0;
begin
  select m.key_hash into v_hash from mog.me_intake m where m.id;
  if v_hash is null or coalesce(p_key, '') = '' or mog.sha256_hex(p_key) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'BAD_INTAKE_KEY');
  end if;
  if p_unit is null or not exists (select 1 from mog.me_units u where u.me_unit_id = p_unit) then
    return jsonb_build_object('ok', false, 'error', 'UNKNOWN_UNIT');
  end if;
  if p_from is null or p_to is null or p_from > p_to or (p_to - p_from) > 30 then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: the window must be 1 to 31 days');
  end if;
  if jsonb_typeof(p_order_ids) is distinct from 'array' then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: order ids must be a list');
  end if;
  if exists (select 1 from jsonb_array_elements(p_order_ids) e where jsonb_typeof(e) is distinct from 'string') then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: order ids must be strings');
  end if;
  if jsonb_array_length(p_order_ids) > 5000 then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: at most 5000 order ids per call');
  end if;

  select coalesce(array_agg(distinct left(btrim(e), 80)), '{}') into v_ids
    from jsonb_array_elements_text(p_order_ids) e
   where btrim(e) <> '';
  v_listed := cardinality(v_ids);

  select count(*)::int into v_live
    from mog.me_invoices i
   where i.me_unit_id = p_unit
     and i.invoice_date between p_from and p_to
     and i.deleted_at is null;
  select count(*)::int into v_matched
    from mog.me_invoices i
   where i.me_unit_id = p_unit
     and i.invoice_date between p_from and p_to
     and i.deleted_at is null
     and i.me_order_id = any (v_ids);

  -- Half or more of the live in-window rows must be in the list, and the list
  -- itself must be at least half as long. Otherwise this is a partial scrape
  -- or the wrong unit, and nothing is written.
  if v_live > 0 and (v_listed * 2 < v_live or v_matched * 2 < v_live) then
    return jsonb_build_object('ok', false, 'error',
      'REJECTED: invoice list looks partial (' || v_listed::text || ' ids, ' || v_matched::text
      || ' matching, for ' || v_live::text || ' in-window invoices); nothing flagged');
  end if;

  with bumped as (
    update mog.me_invoices i
       set missing_count = i.missing_count + 1,
           deleted_at = case when i.missing_count + 1 >= 2 then now() else null end,
           deleted_reason = case when i.missing_count + 1 >= 2 then 'No longer in MarginEdge' else null end,
           deleted_source = case when i.missing_count + 1 >= 2 then 'sweep' else null end,
           updated_at = now()
     where i.me_unit_id = p_unit
       and i.invoice_date between p_from and p_to
       and i.deleted_at is null
       and not (i.me_order_id = any (v_ids))
    returning (missing_count >= 2) as flagged
  )
  select count(*)::int, count(*) filter (where flagged)::int
    into v_missed, v_flagged
    from bumped;

  with due as (
    select i.me_order_id,
           (i.deleted_source = 'sweep') as was_sweep,
           (i.missing_count <> 0 or i.deleted_source = 'sweep') as changes
      from mog.me_invoices i
     where i.me_unit_id = p_unit
       and i.invoice_date between p_from and p_to
       and i.me_order_id = any (v_ids)
  ),
  upd as (
    update mog.me_invoices i
       set missing_count = 0,
           deleted_at = case when i.deleted_source = 'sweep' then null else i.deleted_at end,
           deleted_reason = case when i.deleted_source = 'sweep' then null else i.deleted_reason end,
           deleted_source = case when i.deleted_source = 'sweep' then null else i.deleted_source end,
           updated_at = now()
      from due d
     where i.me_order_id = d.me_order_id
       and d.changes
    returning d.was_sweep
  )
  select count(*)::int, count(*) filter (where was_sweep)::int
    into v_reset, v_revived
    from upd;

  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'live', v_live, 'listed', v_listed, 'matched', v_matched,
    'missed', v_missed, 'flagged', v_flagged, 'reset', v_reset, 'revived', v_revived));
end;
$$;


-- ---------------------------------------------------------------------
-- The match: a live invoice wins; a flagged one is its own object
-- ---------------------------------------------------------------------

-- Every order at these MarginEdge locations in [p_from, p_to], oldest first,
-- each with the invoice it took or null. v33: the invoice date is after the
-- order date. v35: a flagged invoice is not a live match. When the only
-- invoice the order would take is flagged, the row carries "deleted" and
-- "invoice" is null. A live invoice in the same window is taken instead.
create or replace function mog.me_matched_orders(p_units bigint[], p_from date, p_to date)
returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  v_used text[] := '{}';
  v_list jsonb := '[]'::jsonb;
  v_live boolean;
  v_gone boolean;
  ord    record;
  inv    mog.me_invoices%rowtype;
begin
  if p_units is null or cardinality(p_units) = 0 or p_from is null or p_to is null or p_from > p_to then
    return '[]'::jsonb;
  end if;
  for ord in
    with orders as (
      select l.slug, l.cycle_date, min(l.vendor) as vendor, mog.vendor_key(l.vendor) as vkey,
             count(*)::int as items,
             max(nullif(mog.vendor_key(nullif(v.me_name, '')), '')) as mkey
        from mog.order_log l
        left join mog.vendors v on v.slug = l.slug and v.name = l.vendor
       where l.slug in (select u.slug from mog.me_units u where u.me_unit_id = any (p_units))
         and l.qty_ordered > 0 and l.vendor <> ''
         and l.cycle_date between p_from - 14 and p_to + 14
       group by l.slug, l.cycle_date, mog.vendor_key(l.vendor)
    )
    select o.slug, o.cycle_date, o.vendor, o.vkey, o.mkey, o.items,
           least(o.cycle_date + 14,
                 coalesce((select min(n.cycle_date) from orders n
                            where n.slug = o.slug and n.vkey = o.vkey and n.cycle_date > o.cycle_date),
                          o.cycle_date + 14)) as last_day
      from orders o
     order by o.cycle_date, o.slug, o.vkey
  loop
    select i.* into inv
      from mog.me_invoices i
     where i.me_unit_id = any (p_units)
       and i.invoice_date > ord.cycle_date and i.invoice_date <= ord.last_day
       and coalesce(i.total, 0) >= 0
       and i.deleted_at is null
       and not (i.me_order_id = any (v_used))
       and (i.vendor_key = ord.vkey or i.vendor_key = ord.mkey
            or i.vendor_key in (select mog.vendor_key(a.me_vendor) from mog.me_vendor_aliases a
                                 where mog.vendor_key(a.vendor) = ord.vkey))
     order by i.invoice_date, i.me_order_id
     limit 1;
    v_live := found;
    v_gone := false;
    if not v_live then
      select i.* into inv
        from mog.me_invoices i
       where i.me_unit_id = any (p_units)
         and i.invoice_date > ord.cycle_date and i.invoice_date <= ord.last_day
         and coalesce(i.total, 0) >= 0
         and i.deleted_at is not null
         and not (i.me_order_id = any (v_used))
         and (i.vendor_key = ord.vkey or i.vendor_key = ord.mkey
              or i.vendor_key in (select mog.vendor_key(a.me_vendor) from mog.me_vendor_aliases a
                                   where mog.vendor_key(a.vendor) = ord.vkey))
       order by i.invoice_date, i.me_order_id
       limit 1;
      v_gone := found;
    end if;
    if v_live or v_gone then
      v_used := v_used || inv.me_order_id;
    end if;
    if ord.cycle_date between p_from and p_to then
      v_list := v_list || jsonb_build_array(
        jsonb_build_object(
          'slug', ord.slug,
          'date', to_char(ord.cycle_date, 'YYYY-MM-DD'),
          'vendor', ord.vendor,
          'items', ord.items,
          'invoice', case when v_live then jsonb_build_object(
              'number', inv.invoice_number, 'date', to_char(inv.invoice_date, 'YYYY-MM-DD'),
              'added', to_char(inv.added_date, 'YYYY-MM-DD'), 'status', inv.status,
              'total', inv.total, 'vendor', inv.vendor) end)
        || case when v_gone then jsonb_build_object('deleted', mog.me_deleted_json(inv)) else '{}'::jsonb end);
    end if;
  end loop;
  return v_list;
end;
$$;


-- The store's expected invoices. scanned and deleted are separate counts.
-- An order is one or the other or neither. The "deleted" key is on an order
-- only when that is the state it is in.
create or replace function public.mog_invoices(p_token text, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v       jsonb := mog.editor_session(p_token);
  v_slug  text;
  v_tz    text;
  v_today date;
  v_to    date;
  v_from  date;
  v_units bigint[];
  v_list  jsonb := '[]'::jsonb;
  v_exp   integer := 0;
  v_scan  integer := 0;
  v_del   integer := 0;
  one     jsonb;
  v_row   jsonb;
begin
  if not (v ->> 'ok')::boolean then
    return v;
  end if;
  v_slug := v ->> 'slug';
  v_tz := mog.store_tz(v_slug);
  v_today := (now() at time zone v_tz)::date;
  v_to := coalesce(p_to, v_today);
  v_from := coalesce(p_from, v_to - 90);
  if v_from > v_to then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: the start date is after the end date');
  end if;
  select coalesce(array_agg(distinct u.me_unit_id), '{}') into v_units
    from mog.me_units u where u.slug = v_slug;

  if cardinality(v_units) > 0 then
    for one in
      select e from jsonb_array_elements(mog.me_matched_orders(v_units, v_from, v_to)) e
       where e ->> 'slug' = v_slug
    loop
      v_exp := v_exp + 1;
      v_row := jsonb_build_object(
        'date', one ->> 'date', 'vendor', one ->> 'vendor', 'invoice', one -> 'invoice');
      if one -> 'invoice' is not null and one -> 'invoice' <> 'null'::jsonb then
        v_scan := v_scan + 1;
      elsif one -> 'deleted' is not null and one -> 'deleted' <> 'null'::jsonb then
        v_del := v_del + 1;
        v_row := v_row || jsonb_build_object('deleted', one -> 'deleted');
      end if;
      v_list := v_list || jsonb_build_array(v_row);
    end loop;
  end if;

  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'linked', cardinality(v_units) > 0,
    'from', to_char(v_from, 'YYYY-MM-DD'), 'to', to_char(v_to, 'YYYY-MM-DD'),
    'today', to_char(v_today, 'YYYY-MM-DD'),
    'asOf', (select to_char(max(i.updated_at) at time zone v_tz, 'YYYY-MM-DD HH24:MI')
               from mog.me_invoices i where i.me_unit_id = any (v_units)),
    'expected', v_exp, 'scanned', v_scan, 'deleted', v_del,
    'orders', (select coalesce(jsonb_agg(e order by e ->> 'date' desc, e ->> 'vendor'), '[]'::jsonb)
                 from jsonb_array_elements(v_list) e)));
end;
$$;


-- Orders in that Sunday's window that no live invoice took. A flagged invoice
-- is still here (it is not scanned); the object rides along when there is one.
create or replace function mog.unscanned_missing(p_slug text, p_sunday date)
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(
             jsonb_build_object(
               'date', e ->> 'date',
               'vendor', e ->> 'vendor',
               'items', (e ->> 'items')::int,
               'days', (p_sunday - (e ->> 'date')::date))
             || case when e -> 'deleted' is not null and e -> 'deleted' <> 'null'::jsonb
                     then jsonb_build_object('deleted', e -> 'deleted') else '{}'::jsonb end
             order by e ->> 'date', e ->> 'vendor')
      from jsonb_array_elements(mog.me_matched_orders(
             coalesce((select array_agg(distinct u.me_unit_id) from mog.me_units u where u.slug = p_slug), '{}'),
             p_sunday - 8, p_sunday - 2)) e
     where e ->> 'slug' = p_slug
       and coalesce(e -> 'invoice', 'null'::jsonb) = 'null'::jsonb
  ), '[]'::jsonb);
$$;


-- ---------------------------------------------------------------------
-- Store Reports: scanned stays false; meDeleted says which kind, when there is one
-- ---------------------------------------------------------------------

create or replace function public.mog_orders_export(
  p_key text,
  p_slug text default null,
  p_cycle date default null,
  p_cycles integer default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hash   text;
  v_slug   text := nullif(btrim(coalesce(p_slug, '')), '');
  v_n      integer;
  v_slugs  text[];
  v_units  bigint[];
  v_count  bigint;
  v_lines  jsonb;
  v_stores jsonb;
begin
  select m.key_hash into v_hash from mog.sr_read m where m.id;
  if v_hash is null or coalesce(p_key, '') = '' or mog.sha256_hex(p_key) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'BAD_READ_KEY');
  end if;
  if p_cycle is not null and p_cycles is not null then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: pass a cycle or a number of cycles, not both');
  end if;
  if p_cycles is not null and (p_cycles < 1 or p_cycles > 14) then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: cycles must be from 1 to 14');
  end if;
  v_n := coalesce(p_cycles, 1);

  select coalesce(array_agg(m.slug order by m.slug), '{}') into v_slugs
    from mog.sr_stores m
    join mog.stores s on s.slug = m.slug and not s.is_test
   where v_slug is null or m.slug = v_slug;
  if v_slug is not null and cardinality(v_slugs) = 0 then
    return jsonb_build_object('ok', false, 'error', 'UNKNOWN_STORE');
  end if;

  select coalesce(array_agg(distinct u.me_unit_id), '{}') into v_units
    from mog.me_units u
   where u.slug = any (v_slugs);

  with picked as (
    select sc.slug, d.cycle_date
      from mog.sr_stores sc
      join lateral (
        select q.cycle_date
          from (
            select distinct l.cycle_date
              from mog.order_log l
             where l.slug = sc.slug
               and l.qty_ordered > 0
               and (p_cycle is null or l.cycle_date = p_cycle)
          ) q
         order by q.cycle_date desc
         limit (v_n)
      ) d on true
     where sc.slug = any (v_slugs)
  ),
  bounds as (
    select min(p.cycle_date) as dfrom, max(p.cycle_date) as dto from picked p
  ),
  matched as (
    select e ->> 'slug' as slug,
           (e ->> 'date')::date as cycle_date,
           mog.vendor_key(e ->> 'vendor') as vkey,
           (e -> 'invoice' is not null and e -> 'invoice' <> 'null'::jsonb) as hit,
           case when e -> 'deleted' is not null and e -> 'deleted' <> 'null'::jsonb
                then e -> 'deleted' end as gone
      from bounds b
      cross join lateral jsonb_array_elements(
        case when cardinality(v_units) = 0 or b.dfrom is null then '[]'::jsonb
             else mog.me_matched_orders(v_units, b.dfrom, b.dto) end
      ) e
  ),
  raw_lines as (
    select m.slug, m.sr_store, m.dept, l.cycle_date, l.seq, l.vendor, l.item_id,
           l.item_name, l.pack, l.qty_ordered, i.par,
           case when exists (select 1 from mog.me_units u where u.slug = l.slug)
                then coalesce(h.hit, false) end as scanned,
           case when exists (select 1 from mog.me_units u where u.slug = l.slug)
                 and not coalesce(h.hit, false)
                then h.gone end as gone
      from picked p
      join mog.sr_stores m on m.slug = p.slug
      join mog.order_log l
        on l.slug = p.slug and l.cycle_date = p.cycle_date and l.qty_ordered > 0
      left join mog.items i on i.slug = l.slug and i.item_id = l.item_id
      left join lateral (
        select bool_or(mt.hit) as hit,
               (array_agg(mt.gone) filter (where mt.gone is not null))[1] as gone
          from matched mt
         where mt.slug = l.slug
           and mt.cycle_date = l.cycle_date
           and mt.vkey = mog.vendor_key(l.vendor)
      ) h on true
  ),
  store_rows as (
    select m.slug, m.sr_store, m.dept,
           coalesce((
             select jsonb_agg(to_char(p.cycle_date, 'YYYY-MM-DD') order by p.cycle_date)
               from picked p
              where p.slug = m.slug
           ), '[]'::jsonb) as cycles
      from mog.sr_stores m
     where m.slug = any (v_slugs)
  )
  select c.n, c.lines, c.stores
    into v_count, v_lines, v_stores
    from (
      select (select count(*) from raw_lines) as n,
             (select coalesce(jsonb_agg(
                       jsonb_build_object(
                         'slug', l.slug,
                         'srStore', l.sr_store,
                         'dept', l.dept,
                         'cycle', to_char(l.cycle_date, 'YYYY-MM-DD'),
                         'vendor', l.vendor,
                         'itemId', l.item_id,
                         'item', l.item_name,
                         'pack', l.pack,
                         'qty', l.qty_ordered,
                         'par', coalesce(to_jsonb(l.par), 'null'::jsonb),
                         'scanned', coalesce(to_jsonb(l.scanned), 'null'::jsonb)
                       ) || case when l.gone is not null then jsonb_build_object('meDeleted', jsonb_build_object(
                              'label', (case when l.gone ->> 'source' = 'sweep'
                                             then 'No longer in MarginEdge' else 'Deleted in MarginEdge' end)
                                       || (case when coalesce(l.gone ->> 'number', '') <> ''
                                                then ' #' || (l.gone ->> 'number') else '' end),
                              'source', l.gone ->> 'source',
                              'reason', l.gone ->> 'reason',
                              'number', l.gone ->> 'number',
                              'deleted', l.gone ->> 'deleted'))
                            else '{}'::jsonb end
                       order by l.slug, l.cycle_date, l.seq), '[]'::jsonb)
                from raw_lines l) as lines,
             (select coalesce(jsonb_agg(jsonb_build_object(
                       'slug', s.slug,
                       'srStore', s.sr_store,
                       'dept', s.dept,
                       'cycles', s.cycles
                     ) order by s.slug), '[]'::jsonb)
                from store_rows s) as stores
    ) c;

  if v_count > 20000 then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: too many lines; ask for fewer cycles');
  end if;

  update mog.sr_read
     set last_read_at = now(),
         last_read_lines = v_count
   where id;

  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'slug', coalesce(to_jsonb(v_slug), 'null'::jsonb),
    'cycle', coalesce(to_jsonb(to_char(p_cycle, 'YYYY-MM-DD')), 'null'::jsonb),
    'cycles', case when p_cycle is null then to_jsonb(v_n) else 'null'::jsonb end,
    'stores', v_stores,
    'lines', v_lines));
end;
$$;


-- ---------------------------------------------------------------------
-- Privileges: lock the internals; open the two new entry points.
-- Replacing mog_invoices, mog_invoices_put and mog_orders_export keeps
-- the grants they already have.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.mog_invoices_deleted(text, bigint, jsonb)',
    'public.mog_invoices_sweep(text, bigint, date, date, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
