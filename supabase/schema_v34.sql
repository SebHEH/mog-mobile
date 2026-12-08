-- =====================================================================
-- MOG on Supabase — schema v34   (run AFTER schema.sql and v2 to v33)
-- =====================================================================
-- Store Reports reads closed order lines. One purpose key, read-only.
-- The nightly pull and a manager opening a screen both call the same
-- function. Nothing is pushed to Store Reports, and this key cannot write.
--
--   * mog.sr_stores: which MOG store a Store Reports store-and-dept is.
--     The ten production stores only. The test store leidtyson is not here.
--     A store with is_test set is never returned, even with a row.
--       rpr / rprfo   -> rp_ross,       boh / foh
--       rpt / rptfo   -> rp_tys,        boh / foh
--       rpfr / rpfrf  -> rp_fc,         boh / foh
--       tnyt / tnytf  -> tny_tys,       boh / foh
--       tnyr / tnyrf  -> tny_rockville, boh / foh
--   * mog.sr_read: the hash of Store Reports' read key, one row. A
--     maintainer makes the key once in the SQL Editor with
--       select mog.sr_read_new_key();
--     which shows it once and keeps only its hash (as mog.me_intake_new_key
--     does). It goes straight into Store Reports' script properties.
--     Running it again takes the place of the old key, which stops working
--     at once. Until a key exists, the export refuses every call.
--
--   * mog_orders_export(p_key, p_slug, p_cycle, p_cycles): the only way in.
--     p_slug null (or blank) is every store this key may read. p_cycle null
--     and p_cycles null is each store's latest closed cycle (the newest
--     date in mog.order_log; the open cycle is not in the log until the
--     close writes it). p_cycles is that many newest closed cycles per
--     store, 1 to 14. Passing both a cycle and a count is refused.
--     At most 20000 lines; a wider ask is refused so the caller narrows it.
--
--     A line is one mog.order_log row with a quantity above zero. qty is
--     that stored quantity: the close wrote it from OrderMath, and this
--     function does not work the quantity out again. par is the item's
--     catalog par now (mog.items.par), null when the item is no longer in
--     the catalog. The close does not store the par it used that night.
--     item and pack are the name and pack that were logged.
--     scanned is the invoice flag from mog.me_matched_orders (schema v33):
--     true when that vendor order took an invoice, false when the store is
--     linked to MarginEdge and it did not, null when the store is not
--     linked. It is the vendor order's flag, so every line of that vendor
--     on that cycle shares it.
--
-- Answers { ok, data: { slug, cycle, cycles, stores, lines } } or
-- { ok: false, error }. Stores with nothing in the window are still listed,
-- with cycles [].
--
-- Re-running is safe: the tables are made only if missing, the map rows are
-- written only when a mapped store exists and is not a test, and a row
-- already holding those values is left as it is. No order line is written.
-- Rollback: revoke execute on public.mog_orders_export(text, text, date,
-- integer) from anon, authenticated. The two tables can stay, unread.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.me_matched_orders(bigint[], date, date)') is null
     or to_regclass('mog.order_log') is null
     or to_regclass('mog.items') is null
     or to_regprocedure('mog.sha256_hex(text)') is null then
    raise exception 'schema_v34 runs after schema_v33 (mog.me_matched_orders, order_log, items or sha256_hex is missing); nothing changed';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- The map, and the key's hash
-- ---------------------------------------------------------------------

create table if not exists mog.sr_stores (
  slug     text primary key references mog.stores (slug),
  sr_store text not null check (sr_store ~ '^[a-z0-9_]{2,40}$'),
  dept     text not null check (dept in ('boh', 'foh'))
);
alter table mog.sr_stores enable row level security;

create table if not exists mog.sr_read (
  id              boolean primary key default true check (id),
  key_hash        text,
  key_set_at      timestamptz,
  last_read_at    timestamptz,
  last_read_lines integer
);
alter table mog.sr_read enable row level security;
insert into mog.sr_read (id) values (true) on conflict (id) do nothing;

-- The ten stores, when each one exists and is not a test. A dept that
-- disagrees with mog.stores.side stops the file before the function is
-- opened. A test store already in the map stops it too.
do $$
declare
  v_bad text;
begin
  insert into mog.sr_stores (slug, sr_store, dept)
  select s.slug, m.sr_store, m.dept
    from (values
      ('rpr',    'rp_ross',       'boh'),
      ('rprfo',  'rp_ross',       'foh'),
      ('rpt',    'rp_tys',        'boh'),
      ('rptfo',  'rp_tys',        'foh'),
      ('rpfr',   'rp_fc',         'boh'),
      ('rpfrf',  'rp_fc',         'foh'),
      ('tnyt',   'tny_tys',       'boh'),
      ('tnytf',  'tny_tys',       'foh'),
      ('tnyr',   'tny_rockville', 'boh'),
      ('tnyrf',  'tny_rockville', 'foh')
    ) as m(slug, sr_store, dept)
    join mog.stores s on s.slug = m.slug and not s.is_test
  on conflict (slug) do update
    set sr_store = excluded.sr_store,
        dept     = excluded.dept
    where mog.sr_stores.sr_store is distinct from excluded.sr_store
       or mog.sr_stores.dept is distinct from excluded.dept;

  select string_agg(s.slug, ', ' order by s.slug) into v_bad
    from mog.sr_stores m
    join mog.stores s on s.slug = m.slug
   where s.side is not null and upper(m.dept) is distinct from s.side;
  if v_bad is not null then
    raise exception 'schema_v34: Store Reports dept disagrees with mog.stores.side for %', v_bad;
  end if;
  if exists (select 1 from mog.sr_stores m join mog.stores s on s.slug = m.slug where s.is_test) then
    raise exception 'schema_v34: a test store is in the Store Reports map';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- The key. SQL Editor only: not granted below.
-- ---------------------------------------------------------------------

-- 64 random hex characters, shown once. Only the hash is kept.
create or replace function mog.sr_read_new_key()
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_key text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into mog.sr_read (id, key_hash, key_set_at)
  values (true, mog.sha256_hex(v_key), now())
  on conflict (id) do update
    set key_hash = excluded.key_hash, key_set_at = excluded.key_set_at;
  return v_key;
end;
$$;


-- ---------------------------------------------------------------------
-- The read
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
    join mog.stores s on s.slug = m.slug and not s.is_test -- readable stores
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
           (e -> 'invoice' is not null and e -> 'invoice' <> 'null'::jsonb) as hit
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
                then coalesce(h.hit, false) end as scanned
      from picked p
      join mog.sr_stores m on m.slug = p.slug
      join mog.order_log l
        on l.slug = p.slug and l.cycle_date = p.cycle_date and l.qty_ordered > 0
      left join mog.items i on i.slug = l.slug and i.item_id = l.item_id
      left join lateral (
        select bool_or(mt.hit) as hit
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
             (select coalesce(jsonb_agg(jsonb_build_object(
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
                     ) order by l.slug, l.cycle_date, l.seq), '[]'::jsonb)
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
-- Privileges: lock the internals; open exactly the entry point below.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.mog_orders_export(text, text, date, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
