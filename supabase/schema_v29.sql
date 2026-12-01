-- =====================================================================
-- MOG on Supabase — schema v29   (run AFTER schema.sql and v2 to v28)
-- =====================================================================
-- A vendor's MarginEdge name: the name its invoices carry in MarginEdge
-- when it differs from the store's own (Baldor is "Baldor Specialty Foods
-- Inc." there). Set per store on the app's Vendors page, under the name
-- (Donny's pick, 2026-12-01: each store's own vendor, like its delivery
-- days), and used by Order history's Invoices to match.
--
-- Adds:
--   * mog.vendors.me_name: text, '' = none, 200 characters at most.
--   * mog.vendor_me_name_clean(text): trimmed the way the app trims
--     (mog.js_trim); longer than 200 characters raises, so the save is
--     refused.
--
-- Replaces (same signatures):
--   * mog.vendor_row_json (from v10): a vendor row carries meName only when
--     it has one, so every store's tables read exactly as before until
--     someone saves one.
--   * mog.editor_fields_match (from v21): a vendor's meName is compared too
--     (empty = none), so Undo of an older vendor change is refused (CONFLICT)
--     instead of wiping a MarginEdge name saved since.
--   * mog.editor_apply_ops (from v21): a vendor's insert and update write its
--     meName. Nothing else changes.
--   * public.mog_invoices (from v28): an order also takes an invoice under its
--     vendor's MarginEdge name (the store's vendor by the order's vendor name,
--     compared loosely with mog.vendor_key, as the vendor's own name still
--     is). The company-wide alias list (mog.me_vendor_aliases) still counts.
--
-- No new public function: the name is saved with mog_editor_apply (logged in
-- Changes, undoable). Phones don't get it: the catalog is unchanged.
-- Not covered: mog.copy_store_catalog (SQL Editor only, for test stores)
-- doesn't copy it, as it doesn't copy contacts.
--
-- mog.editor_apply_ops (copied from v21) has the word delete in it, so this
-- file goes in through the SQL Editor, not the connector.
-- Re-running is safe (IF NOT EXISTS / CREATE OR REPLACE).
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mog_invoices(text, date, date)') is null then
    raise exception 'Run schema_v28.sql first: mog_invoices is missing.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- The column
-- ---------------------------------------------------------------------

alter table mog.vendors add column if not exists me_name text not null default ''
  check (char_length(me_name) <= 200);


-- ---------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------

-- What a MarginEdge name may be: trimmed the way the app trims, '' = none.
-- Longer than 200 characters raises, so the whole save is refused.
create or replace function mog.vendor_me_name_clean(p text)
returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  v text := coalesce(mog.js_trim(p), '');
begin
  if length(v) > 200 then
    raise exception 'MarginEdge name is longer than 200 characters';
  end if;
  return v;
end;
$$;

-- A vendor as the editor reads it: contact (v10) and meName (v29) only when
-- it has one.
create or replace function mog.vendor_row_json(v mog.vendors)
returns jsonb
language sql immutable
set search_path = ''
as $$
  select jsonb_build_object('name', v.name, 'mults', to_jsonb(v.mults), 'cutoff', v.cutoff)
         || case when v.contact <> '{}'::jsonb then jsonb_build_object('contact', v.contact) else '{}'::jsonb end
         || case when v.me_name <> '' then jsonb_build_object('meName', v.me_name) else '{}'::jsonb end;
$$;

-- Does the stored row still look the way the editor read it (v10), an
-- item's lto (v14), whProduct (v16) and route (whPlace, whVendor, v21), and a
-- vendor's MarginEdge name (meName, v29) too, cleaned on both sides as a
-- contact is, so a name sent with spaces around it still matches what was kept.
create or replace function mog.editor_fields_match(p_t text, p_cur jsonb, p_want jsonb)
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(bool_and(
           coalesce(nullif(nullif(case when f = 'contact' then mog.vendor_contact_clean(p_cur -> f)
                                       when f = 'meName' then to_jsonb(mog.vendor_me_name_clean(p_cur ->> f))
                                       else p_cur -> f end,
                                  '""'::jsonb), '{}'::jsonb), 'null'::jsonb) =
           coalesce(nullif(nullif(case when f = 'contact' then mog.vendor_contact_clean(p_want -> f)
                                       when f = 'meName' then to_jsonb(mog.vendor_me_name_clean(p_want ->> f))
                                       else p_want -> f end,
                                  '""'::jsonb), '{}'::jsonb), 'null'::jsonb)), false)
    from unnest(case p_t
      when 'items'    then array['name','primaryVendor','pack','par','active','useMult','notes','sku','category','eligible','lto','whProduct','whPlace','whVendor']
      when 'pickRows' then array['area','shelfOrder']
      when 'vendors'  then array['mults','cutoff','contact','meName']
      when 'areas'    then array['ord'] end) f;
$$;

-- Apply ops to a store's tables (v16), an item's route written too (v21), and
-- a vendor's MarginEdge name (v29).
-- A vendor renamed: the route's vendor follows (on update cascade), as
-- its main vendor does; a vendor removed empties it (on delete set null).
create or replace function mog.editor_apply_ops(p_slug text, p_ops jsonb)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  op    jsonb;
  v_t   text;
  v_b   jsonb;
  v_a   jsonb;
  v_row jsonb;
  v_cur jsonb;
  v_bad text;
begin
  for op in select e from jsonb_array_elements(p_ops) e loop
    if jsonb_typeof(op) <> 'object' then
      raise exception 'BAD_OP: %', left(op::text, 200);
    end if;
    if op ? 'shift' then
      if op ->> 'shift' is distinct from 'items' or jsonb_typeof(op -> 'from') is distinct from 'number' then
        raise exception 'BAD_OP: %', left(op::text, 200);
      end if;
      update mog.items set seq = seq + 1 where slug = p_slug and seq >= (op ->> 'from')::integer;
      continue;
    end if;
    -- An area renamed (schema v8): its pick rows follow (on update cascade).
    -- A vendor renamed (schema v15): its items' main vendor, its pick rows
    -- and HQ's remembered names follow the same way; its name in the items'
    -- vendor lists, the store's counts, "just today" edits, override day
    -- picks and presence are renamed here. A count already saved under the
    -- new name keeps its place (the old one stays, unread).
    if op ? 'rename' then
      if coalesce(op ->> 'rename', '') not in ('areas', 'vendors') or jsonb_typeof(op -> 'from') is distinct from 'string'
         or jsonb_typeof(op -> 'to') is distinct from 'string' then
        raise exception 'BAD_OP: %', left(op::text, 200);
      end if;
      if op ->> 'rename' = 'areas' then
        if not exists (select 1 from mog.areas a where a.slug = p_slug and a.name = op ->> 'from') then
          raise exception 'CONFLICT: areas % has changed', op ->> 'from';
        end if;
        if exists (select 1 from mog.areas a where a.slug = p_slug and a.name <> op ->> 'from'
                      and lower(a.name) = lower(op ->> 'to')) then
          raise exception 'CONFLICT: areas % is already there', op ->> 'to';
        end if;
        update mog.areas set name = op ->> 'to' where slug = p_slug and name = op ->> 'from';
        continue;
      end if;
      if not exists (select 1 from mog.vendors v where v.slug = p_slug and v.name = op ->> 'from') then
        raise exception 'CONFLICT: vendors % has changed', op ->> 'from';
      end if;
      if exists (select 1 from mog.vendors v where v.slug = p_slug and v.name <> op ->> 'from'
                    and lower(v.name) = lower(op ->> 'to')) then
        raise exception 'CONFLICT: vendors % is already there', op ->> 'to';
      end if;
      update mog.vendors set name = op ->> 'to' where slug = p_slug and name = op ->> 'from';
      update mog.items set eligible_vendors = array_replace(eligible_vendors, op ->> 'from', op ->> 'to')
       where slug = p_slug and (op ->> 'from') = any (eligible_vendors);
      update mog.counts k set vendor = op ->> 'to'
       where k.slug = p_slug and k.vendor = op ->> 'from'
         and not exists (select 1 from mog.counts c where c.slug = p_slug and c.cycle_date = k.cycle_date
                            and c.vendor = op ->> 'to' and c.item_id = k.item_id);
      update mog.quick_edits set vendor = op ->> 'to' where slug = p_slug and vendor = op ->> 'from';
      update mog.store_state
         set vendor_picks = (vendor_picks - (op ->> 'from')) || jsonb_build_object(op ->> 'to', vendor_picks -> (op ->> 'from'))
       where slug = p_slug and vendor_picks ? (op ->> 'from');
      update mog.presence set vendor = op ->> 'to' where slug = p_slug and vendor = op ->> 'from';
      continue;
    end if;

    v_t := op ->> 't';
    v_b := nullif(op -> 'before', 'null'::jsonb);
    v_a := nullif(op -> 'after',  'null'::jsonb);
    v_row := coalesce(v_a, v_b);
    if v_row is null or v_t is null or v_t not in ('items', 'pickRows', 'vendors', 'areas') then
      raise exception 'BAD_OP: %', left(op::text, 200);
    end if;
    if v_a is not null and v_b is not null and mog.editor_ident(v_t, v_a) is distinct from mog.editor_ident(v_t, v_b) then
      raise exception 'BAD_OP: before and after are different rows';
    end if;

    v_cur := mog.editor_current(p_slug, v_t, v_row);
    if v_b is null then
      if v_cur is not null then
        raise exception 'CONFLICT: % % is already there', v_t, mog.editor_ident(v_t, v_row);
      end if;
    elsif v_cur is null or not mog.editor_fields_match(v_t, v_cur, v_b) then
      raise exception 'CONFLICT: % % has changed', v_t, mog.editor_ident(v_t, v_row);
    end if;

    if v_t = 'items' then
      if v_a is not null then
        select x into v_bad from unnest(mog.json_text_array(v_a -> 'eligible')) x
         where not exists (select 1 from mog.vendors v where v.slug = p_slug and v.name = x) limit 1;
        if v_bad is not null then
          raise exception 'Vendor "%" is not listed', v_bad;
        end if;
        -- v21: a route's vendor is one of the store's, and its place is a place.
        if nullif(v_a ->> 'whVendor', '') is not null
           and not exists (select 1 from mog.vendors v where v.slug = p_slug and v.name = v_a ->> 'whVendor') then
          raise exception 'Vendor "%" is not listed', v_a ->> 'whVendor';
        end if;
        if nullif(v_a ->> 'whPlace', '') is not null
           and not exists (select 1 from mog.wh_locations l where l.id = (v_a ->> 'whPlace')::bigint) then
          raise exception 'REJECTED: that place isn''t in the warehouse any more';
        end if;
      end if;
      if v_a is null then
        delete from mog.items where slug = p_slug and item_id = v_b ->> 'id';
      elsif v_b is null then
        insert into mog.items (slug, item_id, name, primary_vendor, pack, par, active, use_mult,
                               notes, sku, category, eligible_vendors, seq, lto, wh_product, wh_place, wh_vendor)
        values (p_slug, v_a ->> 'id', coalesce(v_a ->> 'name', ''), nullif(v_a ->> 'primaryVendor', ''),
                coalesce(v_a ->> 'pack', ''), (v_a ->> 'par')::numeric,
                coalesce((v_a ->> 'active')::boolean, true), coalesce((v_a ->> 'useMult')::boolean, true),
                coalesce(v_a ->> 'notes', ''), coalesce(v_a ->> 'sku', ''), coalesce(v_a ->> 'category', ''),
                mog.json_text_array(v_a -> 'eligible'),
                coalesce((v_a ->> 'seq')::integer,
                         (select coalesce(max(i.seq), 0) + 1 from mog.items i where i.slug = p_slug)),
                nullif(v_a ->> 'lto', ''), (v_a ->> 'whProduct')::bigint,
                (nullif(v_a ->> 'whPlace', ''))::bigint, nullif(v_a ->> 'whVendor', ''));
      else
        update mog.items
           set name = coalesce(v_a ->> 'name', ''), primary_vendor = nullif(v_a ->> 'primaryVendor', ''),
               pack = coalesce(v_a ->> 'pack', ''), par = (v_a ->> 'par')::numeric,
               active = coalesce((v_a ->> 'active')::boolean, true), use_mult = coalesce((v_a ->> 'useMult')::boolean, true),
               notes = coalesce(v_a ->> 'notes', ''), sku = coalesce(v_a ->> 'sku', ''),
               category = coalesce(v_a ->> 'category', ''), eligible_vendors = mog.json_text_array(v_a -> 'eligible'),
               lto = nullif(v_a ->> 'lto', ''), wh_product = (v_a ->> 'whProduct')::bigint,
               wh_place = (nullif(v_a ->> 'whPlace', ''))::bigint, wh_vendor = nullif(v_a ->> 'whVendor', '')
         where slug = p_slug and item_id = v_a ->> 'id';
      end if;

    elsif v_t = 'pickRows' then
      if v_a is null then
        delete from mog.pick_rows where slug = p_slug and vendor = v_b ->> 'vendor' and item_id = v_b ->> 'id';
      elsif v_b is null then
        insert into mog.pick_rows (slug, vendor, item_id, area, shelf_order, seq)
        values (p_slug, v_a ->> 'vendor', v_a ->> 'id', nullif(v_a ->> 'area', ''), (v_a ->> 'shelfOrder')::numeric,
                coalesce((v_a ->> 'seq')::integer,
                         (select coalesce(max(p.seq), 0) + 1 from mog.pick_rows p where p.slug = p_slug)));
      else
        update mog.pick_rows
           set area = nullif(v_a ->> 'area', ''), shelf_order = (v_a ->> 'shelfOrder')::numeric,
               seq = coalesce((v_a ->> 'seq')::integer, seq)
         where slug = p_slug and vendor = v_a ->> 'vendor' and item_id = v_a ->> 'id';
      end if;

    elsif v_t = 'vendors' then
      if v_a is null then
        delete from mog.vendors where slug = p_slug and name = v_b ->> 'name';
      elsif v_b is null then
        insert into mog.vendors (slug, name, mults, cutoff, contact, me_name)
        values (p_slug, v_a ->> 'name',
                array(select m.x::numeric from jsonb_array_elements_text(coalesce(v_a -> 'mults', '[0,0,0,0,0,0,0]')) with ordinality m(x, o) order by m.o),
                nullif(v_a ->> 'cutoff', ''), mog.vendor_contact_clean(v_a -> 'contact'),
                mog.vendor_me_name_clean(v_a ->> 'meName'));
      else
        update mog.vendors
           set mults = array(select m.x::numeric from jsonb_array_elements_text(coalesce(v_a -> 'mults', '[0,0,0,0,0,0,0]')) with ordinality m(x, o) order by m.o),
               cutoff = nullif(v_a ->> 'cutoff', ''),
               contact = mog.vendor_contact_clean(v_a -> 'contact'),
               me_name = mog.vendor_me_name_clean(v_a ->> 'meName')
         where slug = p_slug and name = v_a ->> 'name';
      end if;

    else   -- areas
      if v_a is null then
        delete from mog.areas where slug = p_slug and name = v_b ->> 'name';
      elsif v_b is null then
        insert into mog.areas (slug, name, ord) values (p_slug, v_a ->> 'name', (v_a ->> 'ord')::numeric);
      else
        update mog.areas set ord = (v_a ->> 'ord')::numeric where slug = p_slug and name = v_a ->> 'name';
      end if;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- Invoices: the vendor's MarginEdge name counts too
-- ---------------------------------------------------------------------

-- The store's expected invoices (v28), each matched to a scanned one or none.
-- v29: an order also takes an invoice under its vendor's MarginEdge name.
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
  v_used  text[] := '{}';
  v_list  jsonb := '[]'::jsonb;
  v_exp   integer := 0;
  v_scan  integer := 0;
  v_hit   boolean;
  ord     record;
  inv     mog.me_invoices%rowtype;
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
    for ord in
      with orders as (
        select l.slug, l.cycle_date, min(l.vendor) as vendor, mog.vendor_key(l.vendor) as vkey,
               max(nullif(mog.vendor_key(nullif(v.me_name, '')), '')) as mkey
          from mog.order_log l
          left join mog.vendors v on v.slug = l.slug and v.name = l.vendor
         where l.slug in (select u.slug from mog.me_units u where u.me_unit_id = any (v_units))
           and l.qty_ordered > 0 and l.vendor <> ''
           and l.cycle_date between v_from - 14 and v_to + 14
         group by l.slug, l.cycle_date, mog.vendor_key(l.vendor)
      )
      select o.slug, o.cycle_date, o.vendor, o.vkey, o.mkey,
             least(o.cycle_date + 14,
                   coalesce((select min(n.cycle_date) from orders n
                              where n.slug = o.slug and n.vkey = o.vkey and n.cycle_date > o.cycle_date),
                            o.cycle_date + 14)) as last_day
        from orders o
       order by o.cycle_date, o.slug, o.vkey
    loop
      select i.* into inv
        from mog.me_invoices i
       where i.me_unit_id = any (v_units)
         and i.invoice_date >= ord.cycle_date and i.invoice_date <= ord.last_day
         and coalesce(i.total, 0) >= 0
         and not (i.me_order_id = any (v_used))
         and (i.vendor_key = ord.vkey or i.vendor_key = ord.mkey
              or i.vendor_key in (select mog.vendor_key(a.me_vendor) from mog.me_vendor_aliases a
                                   where mog.vendor_key(a.vendor) = ord.vkey))
       order by i.invoice_date, i.me_order_id
       limit 1;
      v_hit := found;
      if v_hit then
        v_used := v_used || inv.me_order_id;
      end if;
      if ord.slug = v_slug and ord.cycle_date between v_from and v_to then
        v_exp := v_exp + 1;
        if v_hit then
          v_scan := v_scan + 1;
        end if;
        v_list := v_list || jsonb_build_array(jsonb_build_object(
          'date', to_char(ord.cycle_date, 'YYYY-MM-DD'), 'vendor', ord.vendor,
          'invoice', case when v_hit then jsonb_build_object(
              'number', inv.invoice_number, 'date', to_char(inv.invoice_date, 'YYYY-MM-DD'),
              'added', to_char(inv.added_date, 'YYYY-MM-DD'), 'status', inv.status,
              'total', inv.total, 'vendor', inv.vendor) end));
      end if;
    end loop;
  end if;

  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'linked', cardinality(v_units) > 0,
    'from', to_char(v_from, 'YYYY-MM-DD'), 'to', to_char(v_to, 'YYYY-MM-DD'),
    'today', to_char(v_today, 'YYYY-MM-DD'),
    'asOf', (select to_char(max(i.updated_at) at time zone v_tz, 'YYYY-MM-DD HH24:MI')
               from mog.me_invoices i where i.me_unit_id = any (v_units)),
    'expected', v_exp, 'scanned', v_scan,
    'orders', (select coalesce(jsonb_agg(e order by e ->> 'date' desc, e ->> 'vendor'), '[]'::jsonb)
                 from jsonb_array_elements(v_list) e)));
end;
$$;

-- ---------------------------------------------------------------------
-- Privileges: lock the internals; open exactly the entry points below.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.mog_invoices(text, date, date)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
