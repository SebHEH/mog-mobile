-- =====================================================================
-- MOG on Supabase — schema v38   (run AFTER schema.sql and v2 to v37)
-- =====================================================================
-- Store Reports opens a store's Order Guide already signed in (Donny,
-- 2026-12-09). A person signed in to Store Reports taps its button; Store
-- Reports' server asks this database for a one-time code with its own key
-- and opens https://sebheh.github.io/mog-mobile/<slug>/#sr=<code>; the app
-- trades the code for the same store session a store PIN gives. Who gets a
-- code (shift leads and up) and for which store and side is decided on
-- Store Reports' server. This side trusts only the key.
--
--   * mog.sr_signin: the hash of Store Reports' sign-in key, one row. A
--     maintainer makes the key once in the SQL Editor with
--       select mog.sr_signin_new_key();
--     which shows it once and keeps only its hash (as mog.sr_read_new_key
--     does). It goes straight into Store Reports' editor tool
--     mogSetSignInKey() (Scripts/DataMog.gs there), never into a chat or
--     the repo. Running it again takes the place of the old key, which stops
--     working at once. Until a key exists, every request for a code is
--     refused. It is its own key: the read key (mog.sr_read) stays read-only.
--   * mog.sr_signins: one row per code: the code's sha256 (never the code),
--     the store, the name Store Reports sent, when it was made, when it
--     expires (60 seconds later) and when it was used. Rows are kept as the
--     record of who came in from Store Reports.
--
--   * mog_sr_signin_new(p_key, p_slug, p_name): Store Reports' server asks
--     for a code. The key first (unset, blank or wrong: BAD_SIGNIN_KEY);
--     then the slug must be a store in mog.sr_stores that is not a test
--     (else UNKNOWN_STORE). The name is trimmed, inner whitespace made one
--     space, at most 60 characters. Answers
--       { ok, data: { code: <64 lowercase hex>, slug, expiresInSec: 60 } }.
--   * mog_sr_signin(p_slug, p_code): the app trades the code. The unused,
--     unexpired code for that store (its row locked) is marked used, and the
--     answer is exactly what a store-PIN mog_login gives (the snapshot, a
--     token for a 12-hour 'store' session, expiresAt) plus srName. A wrong,
--     used or expired code, or one made for another store, is
--     SIGNIN_EXPIRED. The store's own state is refused as mog_login refuses
--     it (Unknown store, USE_EXEC, STORE_NOT_SYNCED), and the code stays
--     unused then. A code is not a PIN guess: it never counts toward the
--     store's PIN lockout, never clears it, and a store locked out by wrong
--     PINs still takes a good code.
--
-- mog_login is not redefined here: its body does its own housekeeping of
-- old sessions, a word this file can't hold (the connector refuses a file
-- that names it), and its answers must not change. So mog_sr_signin calls
-- mog_login's snapshot helper (mog.snapshot_json) and copies its session
-- insert, said again where it is copied. Old sessions are still cleared by
-- the next store-PIN sign-in, as before.
--
-- Re-running is safe: the tables are made only if missing, the key row only
-- if it isn't there, and the functions are replaced. No row is changed.
-- Rollback: revoke execute on public.mog_sr_signin_new(text, text, text) and
-- public.mog_sr_signin(text, text) from anon, authenticated. The tables can
-- stay, unread; sessions already handed out end on their own within 12 hours
-- (or at once with a store PIN change in HQ).
-- =====================================================================

do $$
begin
  if coalesce(position('meInvoice' in pg_get_functiondef(
         to_regprocedure('public.mog_orders_export(text, text, date, integer)'))), 0) = 0
     or to_regclass('mog.sr_stores') is null
     or to_regclass('mog.sessions') is null
     or to_regprocedure('mog.snapshot_json(text, text, bigint)') is null
     or to_regprocedure('mog.sha256_hex(text)') is null then
    raise exception 'schema_v38 runs after schema_v37 (mog_orders_export with meInvoice, sr_stores, sessions, snapshot_json or sha256_hex is missing); nothing changed';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- The key's hash, and the codes
-- ---------------------------------------------------------------------

create table if not exists mog.sr_signin (
  id           boolean primary key default true check (id),
  key_hash     text,
  key_set_at   timestamptz,
  last_used_at timestamptz,                    -- the last code made with the key
  codes_made   bigint not null default 0
);
alter table mog.sr_signin enable row level security;
insert into mog.sr_signin (id) values (true) on conflict (id) do nothing;

create table if not exists mog.sr_signins (
  code_hash  text primary key,                 -- sha256 hex; the code itself only ever travels
  slug       text not null,
  name       text not null default '',
  made_at    timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);
alter table mog.sr_signins enable row level security;


-- ---------------------------------------------------------------------
-- The key. SQL Editor only: not granted below.
-- ---------------------------------------------------------------------

-- 64 random hex characters, shown once. Only the hash is kept.
create or replace function mog.sr_signin_new_key()
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_key text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into mog.sr_signin (id, key_hash, key_set_at)
  values (true, mog.sha256_hex(v_key), now())
  on conflict (id) do update
    set key_hash = excluded.key_hash, key_set_at = excluded.key_set_at;
  return v_key;
end;
$$;


-- ---------------------------------------------------------------------
-- Store Reports' server: a code for one store and one person
-- ---------------------------------------------------------------------

create or replace function public.mog_sr_signin_new(p_key text, p_slug text, p_name text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_key  text := btrim(coalesce(p_key, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_name text;
  v_code text;
begin
  select k.key_hash into v_hash from mog.sr_signin k where k.id;
  if v_hash is null or v_key = '' or mog.sha256_hex(v_key) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'BAD_SIGNIN_KEY');
  end if;
  if not exists (select 1
                   from mog.sr_stores m
                   join mog.stores s on s.slug = m.slug and not s.is_test
                  where m.slug = v_slug) then
    return jsonb_build_object('ok', false, 'error', 'UNKNOWN_STORE');
  end if;

  -- Trimmed, every run of whitespace one space, at most 60 characters (and
  -- trimmed again, so a cut never leaves a space at the end).
  v_name := btrim(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 60));
  v_code := encode(extensions.gen_random_bytes(32), 'hex');
  insert into mog.sr_signins (code_hash, slug, name, made_at, expires_at)
  values (mog.sha256_hex(v_code), v_slug, v_name, now(), now() + interval '60 seconds');
  update mog.sr_signin
     set last_used_at = now(),
         codes_made = codes_made + 1
   where id;

  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'code', v_code,
    'slug', v_slug,
    'expiresInSec', 60));
end;
$$;


-- ---------------------------------------------------------------------
-- The app: the code for the store's session
-- ---------------------------------------------------------------------

create or replace function public.mog_sr_signin(p_slug text, p_code text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_slug  text := lower(btrim(coalesce(p_slug, '')));
  c       mog.sr_signins%rowtype;
  s       mog.stores%rowtype;
  v_snap  jsonb;
  v_token text;
begin
  -- The code first, whatever the store: a probe with a made-up code gets
  -- the same answer at every store, and no PIN counter is read or moved.
  select * into c
    from mog.sr_signins x
   where x.code_hash = mog.sha256_hex(lower(btrim(coalesce(p_code, ''))))
     and x.slug = v_slug
     and x.used_at is null
     and x.expires_at > now()
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIGNIN_EXPIRED');
  end if;

  -- The store's own state, refused as mog_login refuses it. The code stays
  -- unused: nobody came in.
  select * into s from mog.stores where slug = v_slug;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Unknown store');
  end if;
  if not s.phone_direct then
    return jsonb_build_object('ok', false, 'error', 'USE_EXEC');
  end if;
  v_snap := mog.snapshot_json(s.slug, 'store', null);
  if not (v_snap ->> 'ok')::boolean then
    return v_snap;                        -- e.g. STORE_NOT_SYNCED: no session handed out
  end if;

  update mog.sr_signins set used_at = now() where code_hash = c.code_hash;

  -- Copied from mog_login's success path (schema_v3.sql): the same session
  -- row, 'store', 12 hours, and the same answer. Not shared through a helper,
  -- because mog_login can't be redefined in a file the connector runs (see
  -- the header); keep the two in step.
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into mog.sessions (token_hash, slug, auth_type, expires_at)
  values (mog.sha256_hex(v_token), s.slug, 'store', now() + interval '12 hours');

  return jsonb_build_object('ok', true, 'data',
    (v_snap -> 'data') || jsonb_build_object(
      'token',     v_token,
      'expiresAt', now() + interval '12 hours',
      'srName',    c.name));
end;
$$;


-- ---------------------------------------------------------------------
-- Privileges: lock the internals; open exactly the two entry points.
-- Earlier versions' public functions are not listed here, so their grants stay.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.mog_sr_signin_new(text, text, text)',
    'public.mog_sr_signin(text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
