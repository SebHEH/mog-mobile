-- =====================================================================
-- MOG on Supabase — schema v48   (run AFTER schema.sql and v2 to v47)
-- =====================================================================
-- Audit #166 (docs/MOG_Audit_2026_12_22.md): a vendor renamed while a phone
-- still has its old list open. What was counted there after that went under
-- the old name: the phone showed it as ordered, the night's order left it
-- out, and nothing said so.
--
-- Decided 2026-12-25:
--   * a count for a vendor's old name goes under its name of now, by itself:
--     on every app version, and one that waited on the phone too;
--   * a vendor removed for good: the phone says so and goes back to Today.
--     This file only tells it (`vendorGone`); its counts are taken as before
--     and ordered nowhere, since a vendor goes only once no list has it;
--   * an old name that a new vendor has by now: the count goes to the vendor
--     with that name. A known limit: a phone sends the name and nothing else.
--
-- What it does:
--   * mog.vendor_now(slug, name): what the store calls that vendor now. The
--     vendor with that name, in any capitals; else where the change log leads,
--     which Manage, Undo and HQ all write: the last time a vendor left that
--     name, then the first time after it one left the next name, and so on.
--     (A becomes B, B becomes C, a new B becomes D: a count for A belongs to
--     C.) A vendor leaves its name when it's renamed or removed; removed, and
--     not put back by Undo, is where it ends. Null: no vendor.
--   * mog_save_counts2 files under that name, and answers it (`vendor`). With
--     no vendor it keeps the name it got, as before.
--   * mog_snapshot2, the 10-second read: `vendorNow` when the vendor the phone
--     has open is called something else now, `vendorGone` when it's gone.
--     Neither is there otherwise, so the answer is as before. "Who's counting"
--     shows a phone on the old list at the vendor's name of now.
--
-- mog_save_counts (v3) stays as it is: the app calls it only where
-- mog_save_counts2 is missing.
--
-- Run it before the app that uses the two fields is pushed (v0.50.0). The app
-- before it keeps working, and its counts are already filed right.
--
-- Replaces (same signatures): mog_save_counts2 (from v44), mog_snapshot2 (from
-- v9). Adds: mog.vendor_now.
-- Rollback: those two functions again from the files named; the new one can stay.
-- Running this file changes no row. Re-running is safe.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.hq_links_follow(text, text, text)') is null then
    raise exception 'Run schema_v47.sql (and everything before it) first.';
  end if;
end;
$$;

create or replace function mog.vendor_now(p_slug text, p_name text)
returns text
language sql stable strict security definer   -- strict: no list open, no look in the log
set search_path = ''
as $$
  with recursive moves as (   -- each time a vendor left a name; removed: became nothing
    select row_number() over (order by l.id, o.ord) as n,
           coalesce(o.op ->> 'from', o.op -> 'before' ->> 'name') as was, o.op ->> 'to' as became
      from mog.change_log l cross join lateral jsonb_array_elements(l.ops) with ordinality as o(op, ord)
     where l.slug = p_slug and (l.ops @> '[{"rename": "vendors"}]'::jsonb or l.ops @> '[{"t": "vendors"}]'::jsonb)
       and (o.op ->> 'rename' = 'vendors'
            or (o.op ->> 't' = 'vendors' and o.op ->> 'after' is null and l.undone_by is null))
  ), steps as (
    (select r.n, r.became from moves r where r.was = p_name order by r.n desc limit 1)
    union all
    select x.n, x.became from steps s cross join lateral
      (select r.n, r.became from moves r where r.was = s.became and r.n > s.n order by r.n limit 1) x
  )
  select coalesce(
    (select v.name from mog.vendors v where v.slug = p_slug and lower(v.name) = lower(p_name)),
    (select v.name from mog.vendors v where v.slug = p_slug
        and lower(v.name) = lower((select s.became from steps s order by s.n desc limit 1))));
$$;

-- mog_save_counts (schema v3) plus who saved: each saved item's count
-- remembers p_by (null when the person skipped the name step). v48: a
-- vendor's old name is its name of now (mog.vendor_now).
create or replace function public.mog_save_counts2(
  p_token text, p_cycle_date date, p_vendor text, p_items jsonb, p_by text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_sess   mog.sessions%rowtype;
  v_vendor text := trim(coalesce(p_vendor, ''));
  v_by     text := nullif(left(btrim(coalesce(p_by, '')), 40), '');
  v_cycle  date;
  v_n      integer;
begin
  select * into v_sess from mog.sessions
   where token_hash = mog.sha256_hex(p_token) and expires_at > now();
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SESSION_EXPIRED');
  end if;
  if not mog.phone_direct_on(v_sess.slug) then
    return jsonb_build_object('ok', false, 'error', 'USE_EXEC');
  end if;
  if v_vendor = '' or length(v_vendor) > 100 then
    return jsonb_build_object('ok', false, 'error', 'Vendor is required.');
  end if;
  if p_cycle_date is null then
    return jsonb_build_object('ok', false, 'error', 'Cycle date is required.');
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'items must be an array');
  end if;
  if jsonb_array_length(p_items) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'Too many items in one save');
  end if;

  -- A rename holds the store's row until its counts have moved (Manage, Undo
  -- and HQ all lock it first): wait for it, or this one lands behind it.
  perform 1 from mog.stores s where s.slug = v_sess.slug for key share;
  v_vendor := coalesce(mog.vendor_now(v_sess.slug, v_vendor), v_vendor);
  v_n := mog.upsert_counts(v_sess.slug, p_cycle_date, v_vendor, p_items);
  update mog.counts k
     set counted_by = v_by
   where k.slug = v_sess.slug and k.cycle_date = p_cycle_date and k.vendor = v_vendor
     and k.updated_at = now()   -- v44: only the rows this save wrote
     and k.item_id in (select trim(coalesce(e ->> 'id', '')) from jsonb_array_elements(p_items) e);

  select cycle_date into v_cycle from mog.store_state where slug = v_sess.slug;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'saved',     v_n,
    'vendor',    v_vendor,
    'cycleDate', to_char(v_cycle, 'YYYY-MM-DD'),
    'stale',     v_cycle is distinct from p_cycle_date));
end;
$$;

-- v5's 10-second read, plus what this device's name stands for now: nameNow
-- (renamed: store this instead) or nameGone (removed: ask again). v48: the
-- same for the vendor it has open, vendorNow or vendorGone, only when true.
create or replace function public.mog_snapshot2(
  p_token text, p_have_version bigint default null,
  p_device text default null, p_name text default null, p_vendor text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_sess mog.sessions%rowtype;
  v_snap jsonb;
  v_now  jsonb;
  v_vendor text;
begin
  select * into v_sess from mog.sessions
   where token_hash = mog.sha256_hex(p_token) and expires_at > now();
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SESSION_EXPIRED');
  end if;
  if not mog.phone_direct_on(v_sess.slug) then
    return jsonb_build_object('ok', false, 'error', 'USE_EXEC');
  end if;
  v_snap := mog.snapshot_json(v_sess.slug, v_sess.auth_type, p_have_version);
  if not (v_snap ->> 'ok')::boolean then
    return v_snap;
  end if;
  v_now := mog.person_now(v_sess.slug, p_name);
  v_vendor := mog.vendor_now(v_sess.slug, p_vendor);
  if p_device is not null then
    perform mog.touch_presence(v_sess.slug, p_device, p_name, coalesce(v_vendor, p_vendor));
  end if;
  return jsonb_build_object('ok', true, 'data',
    (v_snap -> 'data') || mog.live_json(v_sess.slug, p_device)
    || jsonb_build_object('nameNow', case when v_now ->> 'status' = 'renamed' then v_now ->> 'name' end,
                          'nameGone', v_now ->> 'status' = 'removed')
    || case when v_vendor <> p_vendor then jsonb_build_object('vendorNow', v_vendor)
            when v_vendor is null and p_vendor is not null and (v_snap -> 'data' ->> 'editorDirect')::boolean
              then jsonb_build_object('vendorGone', true)
            else '{}'::jsonb end);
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
    'public.mog_save_counts2(text, date, text, jsonb, text)',
    'public.mog_snapshot2(text, bigint, text, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
