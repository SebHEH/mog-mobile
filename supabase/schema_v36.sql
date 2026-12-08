-- =====================================================================
-- MOG on Supabase — schema v36   (run AFTER schema.sql and v2 to v35)
-- =====================================================================
-- The all-stores read was too slow for PostgREST. v35's mog_orders_export
-- (the one that adds meDeleted) is replaced. v35's other functions stay.
--
-- With a real key and no slug, v35 asked mog.me_matched_orders once, for
-- every MarginEdge location, from the oldest picked cycle among all stores
-- to the newest. One store whose last cycles sit months earlier stretches
-- that span, and the match then walks every other store's orders in it.
-- An invoice at one location can also be taken by an order at another,
-- because the match filters me_unit_id with ANY of the whole list. A wrong
-- key returns BAD_READ_KEY before any of this.
--
-- Measured in PGlite on 10 stores, about 29,000 order lines and 4,500
-- invoices, one location whose cycles sit 90 days earlier than the rest:
-- that one call took 27.7 seconds. The API cancels it. The same lines
-- matched per location, each location only across its own picked cycles,
-- finished in under a second. Order history already matches one location
-- at a time.
--
-- v36 does that. The cycles are still the last N per store, chosen before
-- any invoice is read. Each location is then handed to mog.me_matched_orders
-- on its own. scanned and meDeleted are still whatever that match returns:
-- a removed invoice keeps scanned false and meDeleted, as v35 defined.
--
-- A partial index supports picking those cycles. Re-running is safe: the
-- index is created only if missing, and the functions are replaced. No
-- order line is written.
-- Rollback: re-run public.mog_orders_export from schema_v35.sql. The index
-- and mog.sr_picked_cycles can stay, unread.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mog_orders_export(text, text, date, integer)') is null
     or to_regprocedure('mog.me_matched_orders(bigint[], date, date)') is null
     or to_regprocedure('mog.me_deleted_json(mog.me_invoices)') is null then
    raise exception 'schema_v36 runs after schema_v35 (mog_orders_export, me_matched_orders or me_deleted_json is missing); nothing changed';
  end if;
end;
$$;

-- The per-store cycle pick. qty above zero only, so a zero line does not
-- count as a cycle. p_cycle set means that date; otherwise the p_n newest.
create index if not exists order_log_qty_cycles_idx
  on mog.order_log (slug, cycle_date desc)
  where qty_ordered > 0;

create or replace function mog.sr_picked_cycles(p_slugs text[], p_cycle date, p_n integer)
returns table (slug text, cycle_date date)
language sql stable
set search_path = ''
as $$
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
       limit (p_n)
    ) d on true
   where sc.slug = any (p_slugs);
$$;


-- ---------------------------------------------------------------------
-- The read. Same arguments, same answer, including meDeleted from v35.
-- The match is per location.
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
  v_hash    text;
  v_slug    text := nullif(btrim(coalesce(p_slug, '')), '');
  v_n       integer;
  v_slugs   text[];
  v_matched jsonb := '[]'::jsonb;
  v_count   bigint;
  v_lines   jsonb;
  v_stores  jsonb;
  rec       record;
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

  -- One match per MarginEdge location, spanning only that location's
  -- picked cycles. A quiet store does not pull the other locations in.
  for rec in
    select u.me_unit_id, min(p.cycle_date) as dfrom, max(p.cycle_date) as dto
      from mog.sr_picked_cycles(v_slugs, p_cycle, v_n) p
      join mog.me_units u on u.slug = p.slug
     group by u.me_unit_id
  loop
    v_matched := v_matched || mog.me_matched_orders(array[rec.me_unit_id], rec.dfrom, rec.dto);
  end loop;

  with picked as (
    select p.slug, p.cycle_date
      from mog.sr_picked_cycles(v_slugs, p_cycle, v_n) p
  ),
  matched as (
    select e ->> 'slug' as slug,
           (e ->> 'date')::date as cycle_date,
           mog.vendor_key(e ->> 'vendor') as vkey,
           (e -> 'invoice' is not null and e -> 'invoice' <> 'null'::jsonb) as hit,
           case when e -> 'deleted' is not null and e -> 'deleted' <> 'null'::jsonb
                then e -> 'deleted' end as gone
      from jsonb_array_elements(v_matched) e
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
-- Privileges: the helper stays closed. The export keeps its grant.
-- v35's public functions are not listed here, so their grants stay.
-- ---------------------------------------------------------------------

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
