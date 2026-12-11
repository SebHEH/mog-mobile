-- =====================================================================
-- MOG on Supabase — schema v39   (run AFTER schema.sql and v2 to v38)
-- =====================================================================
-- HQ → Stores deletes a test store (Sebastian, 2026-12-10; the walkthrough's
-- three picks: delete for good, the web address retired for good, any test
-- store). Trial stores like leidtyson stop piling up.
--
--   * mog.stores_retired: one row per deleted store, kept for good: its web
--     address, name, concept, who made it and when, who deleted it and when,
--     and how many rows of each kind went with it.
--   * mog.store_rows(slug): how many rows of each kind the store has, in
--     every table that names it. HQ shows it before the delete, and the
--     retired row keeps what was deleted.
--   * mog.store_retire(by, slug, confirm): with no confirm, a preview (the
--     store and its rows); with confirm equal to the store's web address, the
--     store's row and everything under it go in one transaction, and its
--     retired row is written. Refused (REJECTED: ...) for a store that isn't
--     there, a store that isn't a test store (is_test), a Happy Supply place
--     held at the store (wh_locations.held_store), and a confirm that isn't
--     the web address. What goes:
--       - the 18 tables that point at mog.stores with on delete cascade
--         (catalog, store_state, counts, sessions, order_log, vendors, areas,
--         items, pick_rows, presence, store_people, change_log, quick_edits,
--         recipients, lto_stores, wh_orders and their lines, night_log;
--         hq_vendor_links through vendors);
--       - the 4 that name the store with no link (night_alerts,
--         unscanned_runs, unscanned_sent, sr_signins) and the 2 whose link
--         would stop the delete (me_units, sr_stores), cleared here first.
--     Not touched: MarginEdge's invoices (keyed by unit), the warehouse's
--     stock and its move history (a deleted Happy Supply order's moves stay,
--     with its number), LTOs and libraries.
--   * mog_hq_stores gains 'retirePreview' and 'retire' ({ slug, confirm }),
--     HQ's Delete on a test store (hq role). No new public entry point.
--   * mog.store_create (v26) refuses a retired web address: phones keep a
--     store's drafts and unsent counts under its address (ns s_<slug>), and
--     old home-screen icons point at it, so a new store there would pick up
--     the deleted one's leftovers.
--
-- This file deletes data only when HQ's Delete is used, never when it runs.
-- Its function bodies hold the word the Supabase connector refuses, so a
-- maintainer pastes it in the SQL Editor (skill mog-supabase-schema).
--
-- Re-running is safe: the table is made only if missing, the functions are
-- replaced, and no row is changed.
-- Rollback: re-run mog.store_create and public.mog_hq_stores from
-- schema_v26.sql (create or replace). mog.stores_retired can stay, unread.
-- A deleted store comes back only from the nightly off-site backup
-- (SebHEH/mog-backup, restore steps in its README), its rows by hand.
-- =====================================================================

do $$
begin
  if to_regclass('mog.sr_signins') is null
     or to_regprocedure('mog.store_create(text, jsonb)') is null
     or to_regprocedure('public.mog_hq_stores(text, text, jsonb)') is null
     or to_regclass('mog.unscanned_runs') is null
     or to_regclass('mog.night_alerts') is null then
    raise exception 'Run schema_v38.sql (and everything before it) first.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- What a deleted store leaves: its row here, for good
-- ---------------------------------------------------------------------

create table if not exists mog.stores_retired (
  slug       text primary key,
  location   text not null,
  concept    text,
  is_test    boolean not null,
  made_by    text,                          -- mog.stores.created_by; null = it came from a Sheet
  made_at    timestamptz,
  retired_at timestamptz not null default now(),
  retired_by text not null,                 -- the HQ person
  row_counts jsonb not null default '{}'::jsonb   -- mog.store_rows at the delete
);
alter table mog.stores_retired enable row level security;

-- ---------------------------------------------------------------------
-- A store's rows, in every table that names it
-- ---------------------------------------------------------------------

-- What HQ's Delete shows first, and the retired row keeps. Every table with
-- a slug column that means this store is here (smoke_v39 checks the list
-- against the database's own catalog).
create or replace function mog.store_rows(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'items',       (select count(*) from mog.items x where x.slug = p_slug),
    'vendors',     (select count(*) from mog.vendors x where x.slug = p_slug),
    'areas',       (select count(*) from mog.areas x where x.slug = p_slug),
    'pickRows',    (select count(*) from mog.pick_rows x where x.slug = p_slug),
    'counts',      (select count(*) from mog.counts x where x.slug = p_slug),
    'orderLines',  (select count(*) from mog.order_log x where x.slug = p_slug),
    'nightLog',    (select count(*) from mog.night_log x where x.slug = p_slug),
    'recipients',  (select count(*) from mog.recipients x where x.slug = p_slug),
    'people',      (select count(*) from mog.store_people x where x.slug = p_slug),
    'changes',     (select count(*) from mog.change_log x where x.slug = p_slug),
    'quickEdits',  (select count(*) from mog.quick_edits x where x.slug = p_slug),
    'whOrders',    (select count(*) from mog.wh_orders x where x.slug = p_slug),
    'ltoSent',     (select count(*) from mog.lto_stores x where x.slug = p_slug),
    'hqLinks',     (select count(*) from mog.hq_vendor_links x where x.slug = p_slug),
    'sessions',    (select count(*) from mog.sessions x where x.slug = p_slug),
    'presence',    (select count(*) from mog.presence x where x.slug = p_slug),
    'catalog',     (select count(*) from mog.catalog x where x.slug = p_slug),
    'cycle',       (select count(*) from mog.store_state x where x.slug = p_slug),
    'alerts',      (select count(*) from mog.night_alerts x where x.slug = p_slug),
    'unscanned',   (select count(*) from mog.unscanned_runs x where x.slug = p_slug),
    'unscannedTo', (select count(*) from mog.unscanned_sent x where x.slug = p_slug),
    'srCodes',     (select count(*) from mog.sr_signins x where x.slug = p_slug),
    'meUnits',     (select count(*) from mog.me_units x where x.slug = p_slug),
    'srMap',       (select count(*) from mog.sr_stores x where x.slug = p_slug));
$$;

-- ---------------------------------------------------------------------
-- HQ's Delete on a test store
-- ---------------------------------------------------------------------

-- p_confirm null: a preview, nothing changes. p_confirm the store's web
-- address: the store and every row under it go, in this transaction, and
-- its retired row is written. Raises 'REJECTED: ...' with what to do.
create or replace function mog.store_retire(p_by text, p_slug text, p_confirm text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s       mog.stores%rowtype;
  v_place text;
  v_rows  jsonb;
begin
  select * into s from mog.stores where slug = lower(btrim(coalesce(p_slug, ''))) for update;
  if not found then
    raise exception 'REJECTED: there''s no store %', coalesce(nullif(btrim(p_slug), ''), '(none)');
  end if;
  if not coalesce(s.is_test, false) then
    raise exception 'REJECTED: % is a real store: only a test store can be deleted', s.location;
  end if;
  select l.name into v_place from mog.wh_locations l where l.held_store = s.slug order by l.name limit 1;
  if v_place is not null then
    raise exception 'REJECTED: the Happy Supply place % is held at %: move it to another store first', v_place, s.location;
  end if;
  v_rows := mog.store_rows(s.slug);
  if p_confirm is null then
    return jsonb_build_object('slug', s.slug, 'location', s.location, 'rows', v_rows, 'retired', false);
  end if;
  if lower(btrim(p_confirm)) is distinct from s.slug then
    raise exception 'REJECTED: type the web address % to delete %', s.slug, s.location;
  end if;

  -- The tables that name the store with no link, and the two whose link
  -- would stop the store's own row from going.
  delete from mog.night_alerts   where slug = s.slug;
  delete from mog.unscanned_sent where slug = s.slug;
  delete from mog.unscanned_runs where slug = s.slug;
  delete from mog.sr_signins     where slug = s.slug;
  delete from mog.me_units       where slug = s.slug;
  delete from mog.sr_stores      where slug = s.slug;
  -- The store's row: the 18 tables that point at it go with it (cascade).
  delete from mog.stores where slug = s.slug;

  insert into mog.stores_retired (slug, location, concept, is_test, made_by, made_at, retired_at, retired_by, row_counts)
  values (s.slug, s.location, s.concept, s.is_test, s.created_by, s.created_at, now(), p_by, v_rows)
  on conflict (slug) do update
    set location = excluded.location, concept = excluded.concept, is_test = excluded.is_test,
        made_by = excluded.made_by, made_at = excluded.made_at, retired_at = excluded.retired_at,
        retired_by = excluded.retired_by, row_counts = excluded.row_counts;

  return jsonb_build_object('slug', s.slug, 'location', s.location, 'rows', v_rows, 'retired', true);
end;
$$;

-- ---------------------------------------------------------------------
-- v26's New store, refusing a retired web address
-- ---------------------------------------------------------------------

-- A new store, in one transaction (R5). p_row: { concept, side, site,
-- slug, abbr, timeZone?, address?, pin, gmEmail?, isTest? }. Raises
-- 'REJECTED: ...' with what to fix. The store's name is
-- "<concept name> <site> <side>", plus " (TEST)" for a test store.
create or replace function mog.store_create(p_by text, p_row jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_concept text := btrim(coalesce(p_row ->> 'concept', ''));
  v_cname   text := mog.concept_name(btrim(coalesce(p_row ->> 'concept', '')));
  v_side    text := upper(btrim(coalesce(p_row ->> 'side', '')));
  v_site    text := regexp_replace(btrim(coalesce(p_row ->> 'site', '')), '\s+', ' ', 'g');
  v_slug    text := lower(btrim(coalesce(p_row ->> 'slug', '')));
  v_abbr    text := upper(btrim(coalesce(p_row ->> 'abbr', '')));
  v_tz      text := coalesce(nullif(btrim(coalesce(p_row ->> 'timeZone', '')), ''), 'America/New_York');
  v_address text := nullif(btrim(coalesce(p_row ->> 'address', '')), '');
  v_pin     text := coalesce(p_row ->> 'pin', '');
  v_email   text := lower(nullif(btrim(coalesce(p_row ->> 'gmEmail', '')), ''));
  v_test    boolean := coalesce((p_row ->> 'isTest')::boolean, false);
  v_loc     text;
  v_day     date;
begin
  if v_cname is null then
    raise exception 'REJECTED: pick the concept';
  end if;
  if v_side not in ('BOH', 'FOH') then
    raise exception 'REJECTED: pick BOH or FOH';
  end if;
  if length(v_site) < 2 or length(v_site) > 40 then
    raise exception 'REJECTED: the site is 2 to 40 letters (the place, like Ballston)';
  end if;
  if v_site ~* '\m(BOH|FOH)\M' then
    raise exception 'REJECTED: leave BOH or FOH out of the site: pick the side instead';
  end if;
  if lower(v_site) like lower(v_cname) || '%' then
    raise exception 'REJECTED: the site is the place only (like Ballston), without the concept';
  end if;
  v_loc := v_cname || ' ' || v_site || ' ' || v_side || case when v_test then ' (TEST)' else '' end;
  if exists (select 1 from mog.stores s where lower(s.location) = lower(v_loc)) then
    raise exception 'REJECTED: there''s already a store called %', v_loc;
  end if;

  if v_slug !~ '^[a-z0-9]{2,20}$' then
    raise exception 'REJECTED: the web address is 2 to 20 lowercase letters or digits, no spaces or dashes';
  end if;
  -- Folders the site already has at its root (hq/, docs/, ...).
  if v_slug in ('hq', 'docs', 'icons', 'supabase', 'template', 'tests', 'scripts', 'brand', 'assets', 'editor', 'preview') then
    raise exception 'REJECTED: the web address % is taken by the site itself', v_slug;
  end if;
  if exists (select 1 from mog.stores s where s.slug = v_slug) then
    raise exception 'REJECTED: the web address % is taken', v_slug;
  end if;
  -- v39: a deleted store's address is retired for good (phones may still
  -- hold its drafts and unsent counts under it).
  if exists (select 1 from mog.stores_retired r where r.slug = v_slug) then
    raise exception 'REJECTED: the web address % belonged to a deleted store: pick another (phones may still hold its counts)', v_slug;
  end if;
  if v_abbr !~ '^[A-Z0-9]{2,10}$' then
    raise exception 'REJECTED: the store code is 2 to 10 capital letters or digits';
  end if;
  begin
    perform now() at time zone v_tz;
  exception when others then
    raise exception 'REJECTED: % isn''t a time zone', v_tz;
  end;
  if v_address is not null and length(v_address) > 200 then
    raise exception 'REJECTED: the address is 200 characters at most';
  end if;
  if not mog.pin_ok(v_pin) then
    raise exception 'REJECTED: the store PIN is 4 to 8 digits';
  end if;
  if mog.is_manager_pin(v_pin) then
    raise exception 'REJECTED: that''s the manager PIN: a store PIN must be different';
  end if;
  if v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 120) then
    raise exception 'REJECTED: the GM email doesn''t look like an email address';
  end if;

  -- A sync key nobody holds: no Sheet will ever write to this store.
  insert into mog.stores (slug, sync_key_hash, pin_hash, time_zone, location, abbr, concept, side,
                          phone_direct, editor_direct, close_direct, is_test, recipients_seeded,
                          address, created_by, pin_set_at, pin_set_by)
  values (v_slug, mog.sha256_hex(encode(extensions.gen_random_bytes(32), 'hex')),
          extensions.crypt(v_pin, extensions.gen_salt('bf', 8)), v_tz, v_loc, v_abbr, v_concept, v_side,
          true, true, true, v_test, true,
          v_address, p_by, now(), p_by);

  v_day := (now() at time zone v_tz)::date;
  insert into mog.store_state (slug, cycle_date, day_of_week)
  values (v_slug, v_day, to_char(v_day, 'Dy'));

  if v_email is not null then
    insert into mog.recipients (slug, pos, name, email, active, gm)
    values (v_slug, 1, 'GM', v_email, true, true);
  end if;

  perform mog.editor_publish(v_slug);   -- the empty catalog the phones read

  return jsonb_build_object('slug', v_slug, 'location', v_loc, 'abbr', v_abbr, 'isTest', v_test,
    'cycleDate', to_char(v_day, 'YYYY-MM-DD'), 'dayOfWeek', to_char(v_day, 'Dy'),
    'managerPin', exists (select 1 from mog.manager_pin), 'recipients', case when v_email is null then 0 else 1 end);
end;
$$;

-- ---------------------------------------------------------------------
-- HQ's entry point (v26), with the test store's Delete
-- ---------------------------------------------------------------------

-- p_action: 'create' (p_row: mog.store_create's row), 'pin' ({ slug, pin }),
-- 'managerPin' ({ pin }), 'retirePreview' ({ slug }: what a test store's
-- Delete would take) or 'retire' ({ slug, confirm }: the Delete, confirm
-- being the store's web address, v39). Answers { ok, data } or { ok: false, error },
-- the error 'REJECTED: ...' saying what to fix.
create or replace function public.mog_hq_stores(p_token text, p_action text, p_row jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_name text := mog.hq_session(p_token);
  v_out  jsonb;
begin
  if v_name is null then
    return jsonb_build_object('ok', false, 'error', 'SESSION_EXPIRED');
  end if;
  begin
    if jsonb_typeof(p_row) is distinct from 'object' then
      raise exception 'REJECTED: nothing to save';
    end if;
    if p_action = 'create' then
      v_out := mog.store_create(v_name, p_row);
    elsif p_action = 'pin' then
      v_out := mog.store_set_pin(v_name, p_row ->> 'slug', p_row ->> 'pin');
    elsif p_action = 'managerPin' then
      v_out := mog.manager_pin_set(v_name, p_row ->> 'pin');
    elsif p_action = 'retirePreview' then
      v_out := mog.store_retire(v_name, p_row ->> 'slug', null);
    elsif p_action = 'retire' then
      v_out := mog.store_retire(v_name, p_row ->> 'slug', coalesce(p_row ->> 'confirm', ''));
    else
      raise exception 'REJECTED: HQ can create a store, set a PIN or the manager PIN, or delete a test store';
    end if;
  exception when others then
    return mog.wh_error(sqlerrm);
  end;
  return jsonb_build_object('ok', true, 'data', v_out);
end;
$$;

-- ---------------------------------------------------------------------
-- Privileges: lock the internals; mog_hq_stores stays open (v26's grant,
-- given again). Earlier versions' public functions keep their grants.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.mog_hq_stores(text, text, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
