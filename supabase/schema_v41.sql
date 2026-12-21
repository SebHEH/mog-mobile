-- =====================================================================
-- MOG on Supabase — schema v41   (run AFTER schema.sql and v2 to v40)
-- =====================================================================
-- One guide per location, BOH and FOH inside it (Sebastian, 2026-12-21):
-- a location's two stores stay two stores (their own vendors, order days,
-- counts, close and recap), and the app shows a BOH | FOH switch between
-- them. One PIN opens both sides: the BOH store PIN signs in at FOH and the
-- FOH store PIN at BOH. The manager PIN is unchanged.
--
-- Two stores are each other's other side when they have the same concept,
-- the same place (the name without its BOH or FOH word) and the same test
-- tick, one is BOH and the other FOH, and neither has a second match. So
-- Roll Play Rosslyn BOH and FOH pair up, Lei'd Poke Tysons FOH (no BOH)
-- pairs with nothing, and a store made in HQ for the other side of a place
-- pairs as soon as it exists. Nothing is stored: rename one side's site in
-- HQ and the pair ends until the other side is renamed too.
--
-- Adds (internal, not exposed):
--   * mog.store_place_key(location): the name without its BOH / FOH word.
--   * mog.store_side_mates(slug): every store that could be its other side.
--   * mog.store_sibling(slug): the other side, when there is exactly one
--     each way; else null.
--   * mog.sibling_pin_ok(slug, pin): the other side's store PIN matches.
--   * mog.vendors_today(slug): how many vendors the store orders from on its
--     current day (all of them under Emergency Override), the number its
--     Today screen shows.
--   * mog.sibling_json(slug): {"sibling": {slug, side, vendorsToday}}, or {}.
--
-- Replaces (same signatures):
--   * public.mog_login (from v3): the other side's store PIN signs in as a
--     store session; a good sign-in's answer carries "sibling" when the
--     store has one. Everything else as before: the lockout counts at the
--     store signed in to, a wrong PIN is still one failure.
--   * public.mog_editor_login (from v6): the same PIN rule, so Manage on a
--     computer takes either side's PIN.
--
-- Rollback: re-run mog_login from schema_v3.sql and mog_editor_login from
-- schema_v6.sql (create or replace). The helpers are then read by nothing.
-- Re-running is safe (CREATE OR REPLACE only); no table or row changes.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.store_edit(text, jsonb)') is null
     or to_regprocedure('mog.snapshot_json(text, text, bigint)') is null then
    raise exception 'Run schema_v40.sql (and everything before it) first.';
  end if;
end;
$$;

-- The place in a store's name: the name without its BOH or FOH word,
-- lower case ("Roll Play Rosslyn BOH" -> "roll play rosslyn").
create or replace function mog.store_place_key(p_location text)
returns text
language sql immutable
set search_path = ''
as $$
  select lower(btrim(regexp_replace(coalesce(p_location, ''), '\s+(BOH|FOH)\M', '', 'gi')))
$$;

-- Every store that could be this store's other side.
create or replace function mog.store_side_mates(p_slug text)
returns setof text
language sql stable security definer
set search_path = ''
as $$
  select o.slug
    from mog.stores s
    join mog.stores o
      on o.slug <> s.slug
     and o.concept = s.concept
     and coalesce(o.is_test, false) = coalesce(s.is_test, false)
     and s.side in ('BOH', 'FOH') and o.side in ('BOH', 'FOH') and o.side <> s.side
     and mog.store_place_key(o.location) = mog.store_place_key(s.location)
   where s.slug = p_slug
     and mog.store_place_key(s.location) <> ''
$$;

-- The store's other side: only when each has exactly one match, so a PIN
-- is never shared with a store that has a second match of its own.
create or replace function mog.store_sibling(p_slug text)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_mates text[];
begin
  select array_agg(m) into v_mates from mog.store_side_mates(p_slug) m;
  if coalesce(array_length(v_mates, 1), 0) <> 1 then
    return null;
  end if;
  if (select count(*) from mog.store_side_mates(v_mates[1])) <> 1 then
    return null;
  end if;
  return v_mates[1];
end;
$$;

-- The other side's store PIN matches (never its manager PIN: that one is
-- the same at every store and is checked on its own).
create or replace function mog.sibling_pin_ok(p_slug text, p_pin text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select o.pin_hash is not null
           and extensions.crypt(coalesce(p_pin, ''), o.pin_hash) = o.pin_hash
      from mog.stores o
     where o.slug = mog.store_sibling(p_slug)), false)
$$;

-- How many vendors the store orders from on its current day: the Today
-- screen's "Vendors today" (OrderMath's buildDashboardPayload_), every
-- vendor under Emergency Override.
create or replace function mog.vendors_today(p_slug text)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select count(*)::integer
    from mog.vendors v
    join mog.store_state st on st.slug = v.slug
   where v.slug = p_slug
     and (st.emergency_override
          or coalesce(v.mults[array_position(array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], st.day_of_week)], 0) > 0)
$$;

-- The "sibling" part of a sign-in's answer, or nothing.
create or replace function mog.sibling_json(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object('sibling', jsonb_build_object(
             'slug', o.slug, 'side', o.side, 'vendorsToday', mog.vendors_today(o.slug)))
      from mog.stores o
     where o.slug = mog.store_sibling(p_slug)), '{}'::jsonb)
$$;

-- v1's sign-in (lockout first, 5 failures -> 5 minutes, success clears the
-- counter, token + snapshot in one round trip), with the switch checked
-- before anything else touches the store.
create or replace function public.mog_login(p_slug text, p_pin text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s       mog.stores%rowtype;
  v_type  text;
  v_count integer;
  v_token text;
  v_snap  jsonb;
begin
  select * into s from mog.stores
   where slug = lower(trim(coalesce(p_slug, '')))
     for update;                          -- serializes concurrent sign-ins per store
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Unknown store');
  end if;
  if not s.phone_direct then
    return jsonb_build_object('ok', false, 'error', 'USE_EXEC');
  end if;

  if s.locked_until is not null then
    if s.locked_until > now() then
      return jsonb_build_object('ok', false, 'error', 'Too many attempts', 'lockout', true,
        'retryAfterMs', ceil(extract(epoch from (s.locked_until - now())) * 1000)::bigint);
    end if;
    update mog.stores set fail_count = 0, locked_until = null where slug = s.slug;
    s.fail_count := 0;
    s.locked_until := null;
  end if;

  if s.pin_hash is not null
     and extensions.crypt(coalesce(p_pin, ''), s.pin_hash) = s.pin_hash then
    v_type := 'store';
  elsif s.master_pin_hash is not null
     and extensions.crypt(coalesce(p_pin, ''), s.master_pin_hash) = s.master_pin_hash then
    v_type := 'master';
  elsif mog.sibling_pin_ok(s.slug, p_pin) then
    v_type := 'store';                    -- schema v41: the other side's store PIN
  end if;

  if v_type is null then
    v_count := s.fail_count + 1;
    if v_count >= 5 then
      update mog.stores
         set fail_count = v_count, locked_until = now() + interval '5 minutes'
       where slug = s.slug;
      return jsonb_build_object('ok', false, 'error', 'Too many attempts', 'lockout', true,
        'retryAfterMs', 300000);
    end if;
    update mog.stores set fail_count = v_count where slug = s.slug;
    return jsonb_build_object('ok', false, 'error', 'Invalid PIN');
  end if;

  if s.fail_count <> 0 then
    update mog.stores set fail_count = 0, locked_until = null where slug = s.slug;
  end if;

  v_snap := mog.snapshot_json(s.slug, v_type, null);
  if not (v_snap ->> 'ok')::boolean then
    return v_snap;                        -- e.g. STORE_NOT_SYNCED: no session handed out
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into mog.sessions (token_hash, slug, auth_type, expires_at)
  values (mog.sha256_hex(v_token), s.slug, v_type, now() + interval '12 hours');
  delete from mog.sessions where expires_at < now() - interval '1 day';   -- housekeeping

  return jsonb_build_object('ok', true, 'data',
    (v_snap -> 'data') || jsonb_build_object(
      'token',     v_token,
      'expiresAt', now() + interval '12 hours') || mog.sibling_json(s.slug));
end;
$$;

-- mog_login's rules (schema v3): lockout first, 5 failures -> 5 minutes, a
-- success clears the counter, the master PIN works too. The switch checked
-- here is editor_direct, before the PIN, so a store whose editor still runs
-- in the Sheet never touches its lockout counter.
create or replace function public.mog_editor_login(p_slug text, p_pin text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s       mog.stores%rowtype;
  v_type  text;
  v_count integer;
  v_token text;
begin
  select * into s from mog.stores
   where slug = lower(trim(coalesce(p_slug, '')))
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Unknown store');
  end if;
  if not s.editor_direct then
    return jsonb_build_object('ok', false, 'error', 'EDITOR_NOT_DIRECT');
  end if;

  if s.locked_until is not null then
    if s.locked_until > now() then
      return jsonb_build_object('ok', false, 'error', 'Too many attempts', 'lockout', true,
        'retryAfterMs', ceil(extract(epoch from (s.locked_until - now())) * 1000)::bigint);
    end if;
    update mog.stores set fail_count = 0, locked_until = null where slug = s.slug;
    s.fail_count := 0;
  end if;

  if s.pin_hash is not null
     and extensions.crypt(coalesce(p_pin, ''), s.pin_hash) = s.pin_hash then
    v_type := 'store';
  elsif s.master_pin_hash is not null
     and extensions.crypt(coalesce(p_pin, ''), s.master_pin_hash) = s.master_pin_hash then
    v_type := 'master';
  elsif mog.sibling_pin_ok(s.slug, p_pin) then
    v_type := 'store';                    -- schema v41: the other side's store PIN
  end if;

  if v_type is null then
    v_count := s.fail_count + 1;
    if v_count >= 5 then
      update mog.stores
         set fail_count = v_count, locked_until = now() + interval '5 minutes'
       where slug = s.slug;
      return jsonb_build_object('ok', false, 'error', 'Too many attempts', 'lockout', true,
        'retryAfterMs', 300000);
    end if;
    update mog.stores set fail_count = v_count where slug = s.slug;
    return jsonb_build_object('ok', false, 'error', 'Invalid PIN');
  end if;

  if s.fail_count <> 0 then
    update mog.stores set fail_count = 0, locked_until = null where slug = s.slug;
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into mog.sessions (token_hash, slug, auth_type, expires_at)
  values (mog.sha256_hex(v_token), s.slug, v_type, now() + interval '12 hours');
  delete from mog.sessions where expires_at < now() - interval '1 day';

  return jsonb_build_object('ok', true, 'data',
    mog.editor_data(s.slug) || jsonb_build_object('token', v_token, 'expiresAt', now() + interval '12 hours'));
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
    'public.mog_login(text, text)',
    'public.mog_editor_login(text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
