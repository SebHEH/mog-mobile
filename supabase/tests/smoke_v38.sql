-- =====================================================================
-- MOG schema v38 — smoke test (run AFTER schema_v38.sql)
-- =====================================================================
-- Store Reports' sign-in: a one-time code its server asks for with its own
-- key, which the app trades for the same store session a store PIN gives.
-- Throwaway stores, PIN 4321 each: zz38a (in the Store Reports map, synced,
-- phones on), zz38b (mapped, phones off), zz38c (mapped, phones on, never
-- synced), zz38t (mapped, a test store), zz38n (synced, not mapped).
-- Checks:
--   * the key: with none set, blank, null or wrong, every request is
--     BAD_SIGNIN_KEY and makes no code; a new key is 64 hex characters,
--     only its hash is kept, and the key before it stops working;
--   * the store: unknown, not in the map, or a test store is UNKNOWN_STORE;
--   * a code: 64 lowercase hex, the slug cleaned, 60 seconds; only its hash
--     is kept, with the name trimmed, its whitespace one space, at most 40
--     characters; the key row counts the codes it made;
--   * the sign-in: the store PIN's answer (snapshot, token, expiresAt) plus
--     srName, a 'store' session for 12 hours like the PIN's, and the token
--     works for the phone's calls;
--   * once only: the same code again, a wrong code, another store's code and
--     an expired code are SIGNIN_EXPIRED;
--   * the PIN lockout: a code never counts toward it or clears it, and a
--     store locked out by wrong PINs still takes a good code;
--   * the store's state: phones off is USE_EXEC, never synced is
--     STORE_NOT_SYNCED, a store that isn't there is Unknown store, as
--     mog_login answers, and the code stays unused;
--   * mog_login: a wrong PIN still counts, and the right one signs in;
--   * grants: anon may call the two entry points, never the key function
--     or the tables.
--
-- Rolls itself back, like smoke_v25: every write happens inside one inner
-- block that ends by raising 'mog_smoke38_rollback', which undoes all of it,
-- the key row included; the results ride out in that error's detail. It
-- refuses to start when a throwaway row is already there.
-- Every row should say PASS.
-- =====================================================================

select set_config('mog.smoke38', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke38',
    (current_setting('mog.smoke38')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 500))))::text,
    false);
$$;

-- A throwaway store with PIN 4321: synced (a catalog and a cycle) or not,
-- its phones on or off.
create or replace function pg_temp.store38(p_slug text, p_synced boolean, p_phones boolean)
returns void language plpgsql as $$
declare
  k text;
begin
  k := mog.provision_store(p_slug);
  perform public.mog_sync_set_pins(p_slug, k, '4321', null);
  if p_synced then
    perform mog.replace_catalog_tables(p_slug, jsonb_build_object(
      'profile', jsonb_build_object('timeZone', 'America/New_York', 'location', 'ZZ38 Rosslyn BOH', 'abbr', 'Z38', 'concept', 'roll-play'),
      'vendors', '[{"name": "ZZ38 Sysco", "mults": [1,1,1,1,1,1,1], "cutoff": null}]'::jsonb,
      'areas', '[]'::jsonb, 'items', '[]'::jsonb, 'pickRows', '[]'::jsonb));
    perform public.mog_sync_push_catalog(p_slug, k, 1, mog.catalog_from_tables(p_slug));
    insert into mog.store_state (slug, cycle_date, day_of_week) values (p_slug, date '2026-12-07', 'Mon')
    on conflict (slug) do update set cycle_date = excluded.cycle_date;
  end if;
  perform public.mog_sync_set_phone_direct(p_slug, k, p_phones);
end;
$$;

-- The code row a code made (by its hash), as jsonb; null when there is none.
create or replace function pg_temp.code38(p_code text)
returns jsonb language sql as $$
  select to_jsonb(x) from mog.sr_signins x where x.code_hash = mog.sha256_hex(p_code);
$$;

do $$
declare
  v_key_before   text;
  v_set_before   timestamptz;
  v_used_before  timestamptz;
  v_made_before  bigint;
  v_out    text;
  key1     text;
  key2     text;
  r        jsonb;
  rsr      jsonb;
  rpin     jsonb;
  code     text;
  code2    text;
  code3    text;
  code_b   text;
  code_c   text;
  tok      text;
  n_sess   bigint;
  ok_all   boolean;
begin
  select k.key_hash, k.key_set_at, k.last_used_at, k.codes_made
    into v_key_before, v_set_before, v_used_before, v_made_before
    from mog.sr_signin k where k.id;

  if exists (select 1 from mog.stores where slug like 'zz38%')
     or exists (select 1 from mog.sr_stores where slug like 'zz38%')
     or exists (select 1 from mog.sr_signins where slug like 'zz38%')
     or exists (select 1 from mog.sessions where slug like 'zz38%') then
    raise exception 'smoke_v38: a zz38 store, code or session already exists; this file never keeps one, so look before running';
  end if;

  begin
    perform pg_temp.store38('zz38a', true, true);
    perform pg_temp.store38('zz38b', true, false);
    perform pg_temp.store38('zz38c', false, true);
    perform pg_temp.store38('zz38t', true, true);
    perform pg_temp.store38('zz38n', true, true);
    update mog.stores set is_test = true where slug = 'zz38t';
    insert into mog.sr_stores (slug, sr_store, dept) values
      ('zz38a', 'sr38', 'boh'), ('zz38b', 'sr38', 'foh'), ('zz38c', 'sr38c', 'boh'), ('zz38t', 'sr38t', 'boh');

    -- ---- The key ----
    update mog.sr_signin set key_hash = null where id;
    r := public.mog_sr_signin_new('anything', 'zz38a', 'Ana');
    perform pg_temp.chk('key: with no key set, a request is BAD_SIGNIN_KEY and makes no code',
      r = '{"ok": false, "error": "BAD_SIGNIN_KEY"}'::jsonb
        and not exists (select 1 from mog.sr_signins where slug like 'zz38%'), r);

    key1 := mog.sr_signin_new_key();
    perform pg_temp.chk('key: 64 hex characters shown once; only its hash is kept',
      key1 ~ '^[0-9a-f]{64}$'
        and (select key_hash from mog.sr_signin where id) = mog.sha256_hex(key1)
        and (select key_hash from mog.sr_signin where id) <> key1
        and (select key_set_at from mog.sr_signin where id) = now(), null);

    ok_all := true;
    foreach code in array array['', '   ', 'not-the-key', upper(key1), key1 || 'x'] loop
      r := public.mog_sr_signin_new(code, 'zz38a', 'Ana');
      ok_all := ok_all and r = '{"ok": false, "error": "BAD_SIGNIN_KEY"}'::jsonb;
    end loop;
    r := public.mog_sr_signin_new(null, 'zz38a', 'Ana');
    perform pg_temp.chk('key: a blank, null or wrong key is BAD_SIGNIN_KEY and makes no code',
      ok_all and r ->> 'error' = 'BAD_SIGNIN_KEY'
        and not exists (select 1 from mog.sr_signins where slug like 'zz38%'), r);

    -- ---- The store ----
    ok_all := true;
    foreach code in array array['nosuchstore38', 'zz38n', 'zz38t', ''] loop
      r := public.mog_sr_signin_new(key1, code, 'Ana');
      ok_all := ok_all and r = '{"ok": false, "error": "UNKNOWN_STORE"}'::jsonb;
    end loop;
    perform pg_temp.chk('store: unknown, not in the Store Reports map, or a test store is UNKNOWN_STORE, and no code',
      ok_all and not exists (select 1 from mog.sr_signins where slug like 'zz38%'), null);

    -- ---- A code ----
    r := public.mog_sr_signin_new(' ' || key1 || ' ', '  ZZ38A ', '  Ana   María' || chr(9) || chr(10) || ' Pérez  ');
    code := r -> 'data' ->> 'code';
    perform pg_temp.chk('code: 64 lowercase hex, the slug cleaned, 60 seconds',
      (r ->> 'ok') = 'true'
        and code ~ '^[0-9a-f]{64}$'
        and r -> 'data' ->> 'slug' = 'zz38a'
        and r -> 'data' -> 'expiresInSec' = '60'::jsonb
        and (select array_agg(k order by k) from jsonb_object_keys(r -> 'data') k) = array['code', 'expiresInSec', 'slug'], r);

    perform pg_temp.chk('code: only its hash is kept, with the name cleaned, made now, for 60 seconds',
      pg_temp.code38(code) ->> 'slug' = 'zz38a'
        and pg_temp.code38(code) ->> 'name' = 'Ana María Pérez'
        and (pg_temp.code38(code) ->> 'made_at')::timestamptz = now()
        and (pg_temp.code38(code) ->> 'expires_at')::timestamptz = now() + interval '60 seconds'
        and pg_temp.code38(code) -> 'used_at' = 'null'::jsonb
        and not exists (select 1 from mog.sr_signins where code_hash = code or name = code),
      pg_temp.code38(code));

    code2 := public.mog_sr_signin_new(key1, 'zz38a', repeat('x', 100)) -> 'data' ->> 'code';
    code3 := public.mog_sr_signin_new(key1, 'zz38a', repeat('Ana ', 30)) -> 'data' ->> 'code';
    perform pg_temp.chk('code: a long name is cut to 40 characters (v44), with no space left at the end',
      pg_temp.code38(code2) ->> 'name' = repeat('x', 40)
        and length(pg_temp.code38(code3) ->> 'name') <= 40
        and pg_temp.code38(code3) ->> 'name' = btrim(pg_temp.code38(code3) ->> 'name')
        and pg_temp.code38(code3) ->> 'name' like 'Ana Ana %'
        and code2 <> code and code3 <> code and code3 <> code2,
      jsonb_build_object('x', pg_temp.code38(code2) ->> 'name', 'ana', pg_temp.code38(code3) ->> 'name'));

    perform pg_temp.chk('key: the key row counts the codes it made, and when',
      (select codes_made from mog.sr_signin where id) = coalesce(v_made_before, 0) + 3
        and (select last_used_at from mog.sr_signin where id) = now(), null);

    -- ---- The sign-in ----
    rsr := public.mog_sr_signin('zz38a', code);
    rpin := public.mog_login('zz38a', '4321');
    tok := rsr -> 'data' ->> 'token';
    perform pg_temp.chk('sign-in: the store PIN''s answer, plus srName',
      (rsr ->> 'ok') = 'true' and (rpin ->> 'ok') = 'true'
        and ((rsr -> 'data') - 'token' - 'srName') = ((rpin -> 'data') - 'token')
        and rsr -> 'data' ->> 'srName' = 'Ana María Pérez'
        and rsr -> 'data' ->> 'authType' = 'store'
        and rsr -> 'data' -> 'isManagerMode' = 'false'::jsonb
        and rsr -> 'data' ? 'expiresAt' and rsr -> 'data' ? 'catalog' and rsr -> 'data' ? 'state',
      jsonb_build_object('sr', (rsr -> 'data') - 'catalog', 'pinKeys', (select jsonb_agg(k) from jsonb_object_keys(rpin -> 'data') k)));

    perform pg_temp.chk('sign-in: a store session for 12 hours, like the PIN''s',
      tok ~ '^[0-9a-f]{64}$' and tok <> code
        and exists (select 1 from mog.sessions v
                     where v.token_hash = mog.sha256_hex(tok) and v.slug = 'zz38a'
                       and v.auth_type = 'store' and v.expires_at = now() + interval '12 hours')
        and exists (select 1 from mog.sessions v
                     where v.token_hash = mog.sha256_hex(rpin -> 'data' ->> 'token') and v.slug = 'zz38a'
                       and v.auth_type = 'store' and v.expires_at = now() + interval '12 hours')
        and not exists (select 1 from mog.sessions v where v.token_hash = tok),
      null);

    perform pg_temp.chk('sign-in: the token works for the phone''s calls (snapshot, snapshot2, people_join)',
      public.mog_snapshot(tok, null) ->> 'ok' = 'true'
        and public.mog_snapshot(tok, null) -> 'data' ->> 'authType' = 'store'
        and public.mog_snapshot2(tok, null, 'zz38device0001', 'Ana María Pérez', null) ->> 'ok' = 'true'
        and public.mog_people_join(tok, 'Ana María Pérez') -> 'data' ->> 'name' = 'Ana María Pérez',
      public.mog_snapshot(tok, null) - 'data');

    -- ---- Once only ----
    select count(*) into n_sess from mog.sessions where slug = 'zz38a';
    r := public.mog_sr_signin('zz38a', code);
    perform pg_temp.chk('once: the code is marked used, and the same code again is SIGNIN_EXPIRED',
      (pg_temp.code38(code) ->> 'used_at')::timestamptz = now()
        and r = '{"ok": false, "error": "SIGNIN_EXPIRED"}'::jsonb
        and (select count(*) from mog.sessions where slug = 'zz38a') = n_sess, r);

    ok_all := true;
    foreach code_b in array array['', 'bogus', encode(extensions.gen_random_bytes(32), 'hex'), key1] loop
      r := public.mog_sr_signin('zz38a', code_b);
      ok_all := ok_all and r = '{"ok": false, "error": "SIGNIN_EXPIRED"}'::jsonb;
    end loop;
    r := public.mog_sr_signin('zz38a', null);
    perform pg_temp.chk('once: a wrong, blank or null code, or the key itself, is SIGNIN_EXPIRED',
      ok_all and r ->> 'error' = 'SIGNIN_EXPIRED'
        and (select count(*) from mog.sessions where slug = 'zz38a') = n_sess, r);

    r := public.mog_sr_signin('zz38c', code2);
    rsr := public.mog_sr_signin('nosuchstore38', code2);
    perform pg_temp.chk('once: a code made for another store is SIGNIN_EXPIRED there, and stays unused',
      r ->> 'error' = 'SIGNIN_EXPIRED' and rsr ->> 'error' = 'SIGNIN_EXPIRED'
        and pg_temp.code38(code2) -> 'used_at' = 'null'::jsonb
        and public.mog_sr_signin(' ZZ38A', upper(code2)) ->> 'ok' = 'true', r);

    update mog.sr_signins set expires_at = now() - interval '1 second' where code_hash = mog.sha256_hex(code3);
    r := public.mog_sr_signin('zz38a', code3);
    perform pg_temp.chk('once: an expired code is SIGNIN_EXPIRED, and stays unused',
      r = '{"ok": false, "error": "SIGNIN_EXPIRED"}'::jsonb
        and pg_temp.code38(code3) -> 'used_at' = 'null'::jsonb, r);

    -- ---- The PIN lockout ----
    update mog.stores set fail_count = 3, locked_until = null where slug = 'zz38a';
    ok_all := true;
    foreach code_b in array array['bogus1', 'bogus2', 'bogus3', 'bogus4', 'bogus5', 'bogus6'] loop
      ok_all := ok_all and public.mog_sr_signin('zz38a', code_b) ->> 'error' = 'SIGNIN_EXPIRED';
    end loop;
    code_b := public.mog_sr_signin_new(key1, 'zz38a', 'Bo') -> 'data' ->> 'code';
    r := public.mog_sr_signin('zz38a', code_b);
    perform pg_temp.chk('lockout: a code never counts toward the PIN lockout or clears it',
      ok_all and (r ->> 'ok') = 'true'
        and (select fail_count = 3 and locked_until is null from mog.stores where slug = 'zz38a'), r - 'data');

    update mog.stores set fail_count = 5, locked_until = now() + interval '5 minutes' where slug = 'zz38a';
    rpin := public.mog_login('zz38a', '4321');
    code_b := public.mog_sr_signin_new(key1, 'zz38a', 'Bo') -> 'data' ->> 'code';
    r := public.mog_sr_signin('zz38a', code_b);
    perform pg_temp.chk('lockout: a store locked out by wrong PINs still takes a good code, and stays locked',
      rpin ->> 'error' = 'Too many attempts'
        and (r ->> 'ok') = 'true' and r -> 'data' ->> 'srName' = 'Bo'
        and (select fail_count = 5 and locked_until = now() + interval '5 minutes' from mog.stores where slug = 'zz38a'),
      jsonb_build_object('pin', rpin, 'sr', r - 'data'));

    -- ---- The store's state ----
    code_b := public.mog_sr_signin_new(key1, 'zz38b', 'Bo') -> 'data' ->> 'code';
    r := public.mog_sr_signin('zz38b', code_b);
    perform pg_temp.chk('state: phones off is USE_EXEC, as mog_login answers, and the code stays unused',
      r = '{"ok": false, "error": "USE_EXEC"}'::jsonb
        and public.mog_login('zz38b', '4321') ->> 'error' = 'USE_EXEC'
        and pg_temp.code38(code_b) -> 'used_at' = 'null'::jsonb
        and not exists (select 1 from mog.sessions where slug = 'zz38b'), r);

    code_c := public.mog_sr_signin_new(key1, 'zz38c', 'Bo') -> 'data' ->> 'code';
    r := public.mog_sr_signin('zz38c', code_c);
    perform pg_temp.chk('state: a store never synced is STORE_NOT_SYNCED, as mog_login answers, and the code stays unused',
      r ->> 'error' = 'STORE_NOT_SYNCED'
        and public.mog_login('zz38c', '4321') ->> 'error' = 'STORE_NOT_SYNCED'
        and pg_temp.code38(code_c) -> 'used_at' = 'null'::jsonb
        and not exists (select 1 from mog.sessions where slug = 'zz38c'), r);

    insert into mog.sr_signins (code_hash, slug, name, expires_at)
    values (mog.sha256_hex('zz38gone-code'), 'zz38gone', '', now() + interval '60 seconds');
    r := public.mog_sr_signin('zz38gone', 'zz38gone-code');
    perform pg_temp.chk('state: a store that isn''t there is Unknown store, as mog_login answers',
      r = '{"ok": false, "error": "Unknown store"}'::jsonb
        and public.mog_login('zz38gone', '4321') ->> 'error' = 'Unknown store'
        and pg_temp.code38('zz38gone-code') -> 'used_at' = 'null'::jsonb, r);

    -- ---- mog_login as before ----
    update mog.stores set fail_count = 0, locked_until = null where slug = 'zz38a';
    r := public.mog_login('zz38a', 'zz38-not-a-pin');   -- no store's or manager's PIN
    rpin := public.mog_login('zz38a', '4321');
    perform pg_temp.chk('mog_login: a wrong PIN still counts, and the right one signs in and clears it',
      r ->> 'error' = 'Invalid PIN'
        and (rpin ->> 'ok') = 'true' and rpin -> 'data' ->> 'authType' = 'store'
        and not (rpin -> 'data' ? 'srName')
        and (select fail_count from mog.stores where slug = 'zz38a') = 0, r);

    -- ---- The key again ----
    key2 := mog.sr_signin_new_key();
    r := public.mog_sr_signin_new(key1, 'zz38a', 'Ana');
    perform pg_temp.chk('key: a new key takes the place of the old one, which stops working at once',
      key2 <> key1 and r ->> 'error' = 'BAD_SIGNIN_KEY'
        and public.mog_sr_signin_new(key2, 'zz38a', 'Ana') ->> 'ok' = 'true', r);

    -- ---- Grants ----
    perform pg_temp.chk('grants: anon may call the two entry points, never the key function or the tables',
      has_function_privilege('anon', 'public.mog_sr_signin_new(text, text, text)', 'execute')
        and has_function_privilege('anon', 'public.mog_sr_signin(text, text)', 'execute')
        and has_function_privilege('authenticated', 'public.mog_sr_signin(text, text)', 'execute')
        and not has_function_privilege('anon', 'mog.sr_signin_new_key()', 'execute')
        and not has_function_privilege('authenticated', 'mog.sr_signin_new_key()', 'execute')
        and not has_function_privilege('public', 'mog.sr_signin_new_key()', 'execute')
        and not has_table_privilege('anon', 'mog.sr_signins', 'select')
        and not has_table_privilege('anon', 'mog.sr_signin', 'select')
        and not has_table_privilege('authenticated', 'mog.sr_signins', 'select'), null);

    raise exception 'mog_smoke38_rollback' using detail = current_setting('mog.smoke38');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke38_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke38', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept, and the sign-in key is as it was',
    not exists (select 1 from mog.stores where slug like 'zz38%')
      and not exists (select 1 from mog.sr_stores where slug like 'zz38%')
      and not exists (select 1 from mog.sr_signins where slug like 'zz38%')
      and not exists (select 1 from mog.sessions where slug like 'zz38%')
      and (select key_hash from mog.sr_signin where id) is not distinct from v_key_before
      and (select key_set_at from mog.sr_signin where id) is not distinct from v_set_before
      and (select last_used_at from mog.sr_signin where id) is not distinct from v_used_before
      and (select codes_made from mog.sr_signin where id) is not distinct from v_made_before, null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke38')::jsonb) with ordinality as e(c, n)
 order by e.n;
