-- =====================================================================
-- MOG on Supabase — schema v28   (run AFTER schema.sql and v2 to v27)
-- =====================================================================
-- Invoices: has each vendor order's invoice been scanned into MarginEdge?
-- (Donny's picks, 2026-12-01: matched per order; Grok Bot writes with its
-- own key; vendor names matched loosely plus an alias list; shown on the
-- app's Order history on a computer and on the phone's History.)
--
--   * mog.me_invoices: MarginEdge's invoices ("orders" in its API), one row
--     per MarginEdge orderId, as Grok Bot sends them from what it reads in
--     MarginEdge. Sending one again updates it (its status moves from
--     IMAGE_PENDING to CLOSED, say).
--   * mog.me_units: which stores a MarginEdge location (restaurant unit)
--     covers. One location holds both its BOH and FOH stores' invoices.
--     Filled once by supabase/me_units.sql.
--   * mog.me_vendor_aliases: a MarginEdge vendor name that still differs
--     from the store's after the loose match (mog.vendor_key ignores case,
--     punctuation and endings like Inc., LLC and Co.).
--   * mog.me_intake: the hash of Grok Bot's key, one row. A maintainer
--     makes the key once in the SQL Editor with
--       select mog.me_intake_new_key();
--     which shows it once and keeps only its hash (as backup_role.sql does
--     with its password: the key is never typed, so it isn't in the query
--     text, the Editor's saved queries or a chat). It goes straight into
--     Grok Bot's settings. Running it again replaces the key. Until a key
--     exists, the intake refuses every call.
--
--   * mog_invoices_put(p_key, p_unit, p_unit_name, p_invoices): Grok Bot's
--     one way in. p_unit is MarginEdge's restaurantUnitId; p_invoices is a
--     list of MarginEdge's own fields per invoice: orderId, vendorName,
--     vendorId, invoiceNumber, invoiceDate (YYYY-MM-DD), createdDate (the
--     day it was entered), status, orderTotal. At most 2000 per call.
--     Answers { inserted, updated, skipped: [{ orderId, reason }] }.
--   * mog_invoices(p_token, p_from, p_to): the store's expected invoices in
--     the window (each vendor it ordered from on a day: the order log's
--     lines with something ordered), newest first, each with the MarginEdge
--     invoice it was matched to, or null; plus the counts. The phone's and
--     the app's own session token, as mog_history.
--
-- Matching, at the store's MarginEdge location (the orders of every store
-- it covers, together, oldest first): an order takes the earliest invoice
-- not yet taken from that vendor, dated from the order's day up to and
-- including the same store's next order from that vendor, at most 14 days
-- on. A credit (a negative total) is never an order's invoice. Orders up to
-- 14 days before the window take their invoices first, so an invoice is
-- counted once; orders up to 14 days after it still end its last orders'
-- days, so a window that ends in the past matches as a later one would.
--
-- Rollback: nothing else reads these tables. Revoke the two entry points,
-- or leave them: they answer only what Grok Bot has sent.
-- Re-running this file is safe (IF NOT EXISTS / CREATE OR REPLACE / ON
-- CONFLICT DO NOTHING); it changes no row.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mog_history(text, date, date)') is null
     or to_regclass('mog.manager_pin') is null
     or to_regprocedure('public.mog_sync_set_recap_sent(text, text, date)') is null then
    raise exception 'Run schema_v27.sql (and everything before it) first.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

-- Which stores each MarginEdge location covers (its BOH and FOH).
create table if not exists mog.me_units (
  me_unit_id    bigint not null,
  slug          text not null references mog.stores (slug),
  me_unit_name  text not null default '',
  primary key (me_unit_id, slug)
);
create index if not exists me_units_slug_idx on mog.me_units (slug);
alter table mog.me_units enable row level security;

-- MarginEdge's invoices, as Grok Bot sends them.
create table if not exists mog.me_invoices (
  me_order_id     text primary key,                 -- MarginEdge's orderId
  me_unit_id      bigint not null,                  -- its restaurantUnitId
  vendor          text not null,                    -- its vendorName
  vendor_key      text not null,                    -- mog.vendor_key(vendor), for the match
  me_vendor_id    text,
  invoice_number  text,
  invoice_date    date not null,
  added_date      date,                             -- its createdDate: the day it was entered
  status          text not null default '',
  total           numeric,
  received_at     timestamptz not null default now(),   -- first sent
  updated_at      timestamptz not null default now()    -- last sent
);
create index if not exists me_invoices_match_idx on mog.me_invoices (me_unit_id, vendor_key, invoice_date);
alter table mog.me_invoices enable row level security;

-- A MarginEdge vendor name and the store vendor name it stands for, when the
-- loose match (mog.vendor_key) doesn't make them the same.
create table if not exists mog.me_vendor_aliases (
  me_vendor  text not null,          -- as MarginEdge spells it
  vendor     text not null,          -- as the stores spell it
  primary key (me_vendor, vendor)
);
alter table mog.me_vendor_aliases enable row level security;

-- Grok Bot's key (its hash only) and its last call.
create table if not exists mog.me_intake (
  id              boolean primary key default true check (id),
  key_hash        text,
  key_set_at      timestamptz,
  last_put_at     timestamptz,
  last_put_unit   bigint,
  last_put_count  integer
);
alter table mog.me_intake enable row level security;
insert into mog.me_intake (id) values (true) on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Internals
-- ---------------------------------------------------------------------

-- A vendor name for matching: lower case, punctuation as spaces, and the
-- words the, inc, incorporated, llc, ltd, co, corp, corporation, company
-- and com left out. "Gold Crust Baking Co., Inc." and "gold crust baking"
-- are the same vendor; "Amazon.com" is "amazon".
create or replace function mog.vendor_key(p_name text)
returns text
language sql immutable
set search_path = ''
as $$
  select btrim(regexp_replace(
           regexp_replace(
             regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', ' ', 'g'),
             '\m(the|inc|incorporated|llc|ltd|co|corp|corporation|company|com)\M', ' ', 'g'),
           ' +', ' ', 'g'));
$$;

-- A YYYY-MM-DD day, or null for anything else (2026-02-30 included).
create or replace function mog.me_date(p text)
returns date
language plpgsql immutable
set search_path = ''
as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  return p::date;
exception when others then
  return null;
end;
$$;

-- A number, or null for anything else.
create or replace function mog.me_num(p text)
returns numeric
language plpgsql immutable
set search_path = ''
as $$
begin
  if p is null or btrim(p) = '' then
    return null;
  end if;
  return btrim(p)::numeric;
exception when others then
  return null;
end;
$$;

-- Makes Grok Bot's key: 64 random hex characters, shown once to the
-- maintainer who runs it in the SQL Editor; only its hash is kept. A new key
-- replaces the old one, which stops working at once.
create or replace function mog.me_intake_new_key()
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_key text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into mog.me_intake (id, key_hash, key_set_at) values (true, mog.sha256_hex(v_key), now())
  on conflict (id) do update set key_hash = excluded.key_hash, key_set_at = excluded.key_set_at;
  return v_key;
end;
$$;

-- ---------------------------------------------------------------------
-- Grok Bot's intake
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
      status = excluded.status, total = excluded.total, updated_at = now()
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
-- The store's expected invoices, each matched to a scanned one or none
-- ---------------------------------------------------------------------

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
        select l.slug, l.cycle_date, min(l.vendor) as vendor, mog.vendor_key(l.vendor) as vkey
          from mog.order_log l
         where l.slug in (select u.slug from mog.me_units u where u.me_unit_id = any (v_units))
           and l.qty_ordered > 0 and l.vendor <> ''
           and l.cycle_date between v_from - 14 and v_to + 14
         group by l.slug, l.cycle_date, mog.vendor_key(l.vendor)
      )
      select o.slug, o.cycle_date, o.vendor, o.vkey,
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
         and (i.vendor_key = ord.vkey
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
    'public.mog_invoices_put(text, bigint, text, jsonb)',
    'public.mog_invoices(text, date, date)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
