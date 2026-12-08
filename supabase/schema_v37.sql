-- =====================================================================
-- MOG on Supabase — schema v37   (run AFTER schema.sql and v2 to v36)
-- =====================================================================
-- Store Reports' Orders screen shows each order's MarginEdge invoice the way
-- Order History's Invoices tab does: the invoice number, its date and
-- MarginEdge's status. Donovan, 2026-12-08.
--
-- mog_orders_export keeps every field it sends and adds two, each only where
-- it has a value, so a store that is not linked to MarginEdge reads as before:
--
--   * a line's meInvoice { number, date, status }: the live invoice that
--     mog.me_matched_orders gave the line's vendor on its night (the same
--     match that sets scanned true). A removed invoice still sends meDeleted
--     and no meInvoice, as v35 defined.
--   * a store's meAsOf 'YYYY-MM-DD HH24:MI', in the store's time zone: when
--     MarginEdge's invoices for its location were last sent in (Order
--     History's "As of").
--
-- The read key, the 1-to-14 cycles, the cycle pick and v36's one-location
-- matching are unchanged. Re-running is safe: the function is replaced, and
-- nothing is written but the export's read stamp, as before.
-- Rollback: re-run public.mog_orders_export from schema_v36.sql.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mog_orders_export(text, text, date, integer)') is null
     or to_regprocedure('mog.sr_picked_cycles(text[], date, integer)') is null
     or to_regprocedure('mog.me_matched_orders(bigint[], date, date)') is null
     or to_regprocedure('mog.store_tz(text)') is null then
    raise exception 'schema_v37 runs after schema_v36 (mog_orders_export, sr_picked_cycles, me_matched_orders or store_tz is missing); nothing changed';
  end if;
end;
$$;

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
           case when e -> 'invoice' is not null and e -> 'invoice' <> 'null'::jsonb
                then e -> 'invoice' end as inv,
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
                then h.gone end as gone,
           case when exists (select 1 from mog.me_units u where u.slug = l.slug)
                 and coalesce(h.hit, false)
                then h.inv end as inv
      from picked p
      join mog.sr_stores m on m.slug = p.slug
      join mog.order_log l
        on l.slug = p.slug and l.cycle_date = p.cycle_date and l.qty_ordered > 0
      left join mog.items i on i.slug = l.slug and i.item_id = l.item_id
      left join lateral (
        select bool_or(mt.hit) as hit,
               (array_agg(mt.gone) filter (where mt.gone is not null))[1] as gone,
               (array_agg(mt.inv) filter (where mt.inv is not null))[1] as inv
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
           ), '[]'::jsonb) as cycles,
           (select to_char(max(i.updated_at) at time zone mog.store_tz(m.slug), 'YYYY-MM-DD HH24:MI')
              from mog.me_invoices i
              join mog.me_units u on u.me_unit_id = i.me_unit_id
             where u.slug = m.slug) as me_as_of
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
                       || case when l.inv is not null then jsonb_build_object('meInvoice', jsonb_build_object(
                              'number', l.inv ->> 'number',
                              'date', l.inv ->> 'date',
                              'status', l.inv ->> 'status'))
                            else '{}'::jsonb end
                       order by l.slug, l.cycle_date, l.seq), '[]'::jsonb)
                from raw_lines l) as lines,
             (select coalesce(jsonb_agg(jsonb_build_object(
                       'slug', s.slug,
                       'srStore', s.sr_store,
                       'dept', s.dept,
                       'cycles', s.cycles
                     ) || case when s.me_as_of is not null then jsonb_build_object('meAsOf', s.me_as_of)
                          else '{}'::jsonb end
                     order by s.slug), '[]'::jsonb)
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
-- Privileges: the export keeps its grant; every internal stays closed.
-- Earlier versions' public functions are not listed here, so their grants stay.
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
