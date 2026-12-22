-- =====================================================================
-- MOG on Supabase — schema v43   (run AFTER schema.sql and v2 to v42)
-- =====================================================================
-- Audit 2026-12-22 (docs/MOG_Audit_2026_12_22.md), #110: one bad MarginEdge
-- scrape, sent twice, marked good invoices "No longer in MarginEdge".
-- public.mog_invoices_sweep (v35) counted a miss per call and took a list
-- holding half the invoices. Now:
--
--   * an invoice's misses count once a day (New York), so the second miss
--     that marks it is always from another day's list
--     (mog.me_invoices.missed_on: the day of its last counted miss);
--   * a list missing more than a tenth of the window's live invoices, and
--     more than 2, is refused like v35's half list, and nothing is written.
--     The 2 keep a short window usable (4 invoices, 1 really removed).
--
-- The answer's "missed" is the misses counted by this call: 0 when the same
-- list comes again that day. A removal notice (mog_invoices_deleted) still
-- marks at once, and an id that is back still clears a sweep's mark.
--
-- Replaces (same signature): public.mog_invoices_sweep (from v35).
-- Adds: mog.me_invoices.missed_on.
-- Rollback: re-run mog_invoices_sweep from schema_v35.sql; the column stays,
-- unused. Nothing in this file changes a row. Re-running is safe.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.unscanned_feed_stale(text, timestamptz)') is null
     or to_regprocedure('public.mog_invoices_sweep(text, bigint, date, date, jsonb)') is null then
    raise exception 'Run schema_v42.sql (and everything before it) first.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- The day of an invoice's last counted miss
-- ---------------------------------------------------------------------

alter table mog.me_invoices add column if not exists missed_on date;


-- ---------------------------------------------------------------------
-- The day's orderId list: absent on two days flags, a return clears, a
-- list missing over a tenth refuses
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
  v_today   date := (now() at time zone 'America/New_York')::date;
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

  -- Half or more of the live in-window rows must be in the list, the list
  -- itself must be at least half as long, and no more than a tenth of the rows
  -- (or 2) may be missing from it (v43). Otherwise this is a partial scrape or
  -- the wrong unit, and nothing is written.
  if v_live > 0 and (v_listed * 2 < v_live or v_matched * 2 < v_live
                     or v_live - v_matched > greatest(2, v_live / 10)) then
    return jsonb_build_object('ok', false, 'error',
      'REJECTED: invoice list looks partial (' || v_listed::text || ' ids, ' || v_matched::text
      || ' matching, for ' || v_live::text || ' in-window invoices); nothing flagged');
  end if;

  with bumped as (
    update mog.me_invoices i
       set missing_count = i.missing_count + 1,
           missed_on = v_today,
           deleted_at = case when i.missing_count + 1 >= 2 then now() else null end,
           deleted_reason = case when i.missing_count + 1 >= 2 then 'No longer in MarginEdge' else null end,
           deleted_source = case when i.missing_count + 1 >= 2 then 'sweep' else null end,
           updated_at = now()
     where i.me_unit_id = p_unit
       and i.invoice_date between p_from and p_to
       and i.deleted_at is null
       and not (i.me_order_id = any (v_ids))
       and (i.missing_count = 0 or i.missed_on is distinct from v_today)   -- one miss a day (v43)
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
-- Privileges: lock the internals. No new public entry point (create or
-- replace keeps mog_invoices_sweep's grants from v35).
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

notify pgrst, 'reload schema';
