-- =====================================================================
-- MOG schema v41 — smoke test (run AFTER schema_v41.sql)
-- =====================================================================
-- One PIN opens both sides of a location (mog.store_sibling, mog_login,
-- mog_editor_login), on three throwaway Lei'd Poke test stores made in HQ
-- in this run by the throwaway HQ person 'zz smoke 41': 'zztest41' (ZZ
-- Smoke 41 BOH), 'zztest41f' (ZZ Smoke 41 FOH) and 'zztest41x' (ZZ Smoke
-- 41x FOH, another place). Checks:
--   * the pair: BOH and FOH at the same place are each other's other side;
--     a store at another place has none;
--   * the BOH PIN signs in at FOH and the FOH PIN at BOH, as a store
--     session; the answer names the other side with its vendors today
--     (every vendor under Emergency Override); a store with no other side
--     gets no "sibling" and refuses another store's PIN;
--   * the lockout counts at the store signed in to, and the other side's
--     PIN clears it there;
--   * a second store at the same place on the same side ends the pair
--     both ways; a different test tick is no pair;
--   * Manage's sign-in (mog_editor_login) takes the other side's PIN too;
--   * privileges: the helpers aren't open to the public key.
--
-- Rolls itself back, as smoke_v40 does: every write happens inside one
-- inner block that ends by raising 'mog_smoke41_rollback', which undoes
-- all of it; the results ride out in that error's detail. Every row should
-- say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke41', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke41',
    (current_setting('mog.smoke41')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

do $$
declare
  tok    text;
  boh    jsonb := jsonb_build_object('concept', 'leid', 'side', 'BOH', 'site', 'ZZ Smoke 41', 'slug', 'zztest41',
                                     'abbr', 'ZZ41B', 'timeZone', 'America/New_York', 'address', '',
                                     'pin', '61541', 'gmEmail', '', 'isTest', true);
  r      jsonb;
  ok3    boolean;
  v_dow  integer;
  v_mult numeric[];
  v_out  text;
begin
  if exists (select 1 from mog.stores where slug like 'zztest41%')
     or exists (select 1 from mog.hq_users where name like 'zz smoke 41%') then
    raise exception 'smoke_v41: a zztest41 store or a zz smoke 41 HQ person already exists; this file never keeps one, so look before running';
  end if;

  begin
    insert into mog.hq_users (name, roles) values ('zz smoke 41', '{hq}');
    tok := mog.hq_new_session('zz smoke 41') -> 'data' ->> 'token';
    ok3 := (public.mog_hq_stores(tok, 'create', boh) ->> 'ok')::boolean
       and (public.mog_hq_stores(tok, 'create', boh || '{"side": "FOH", "slug": "zztest41f", "abbr": "ZZ41F", "pin": "61542"}') ->> 'ok')::boolean
       and (public.mog_hq_stores(tok, 'create', boh || '{"side": "FOH", "site": "ZZ Smoke 41x", "slug": "zztest41x", "abbr": "ZZ41X", "pin": "61543"}') ->> 'ok')::boolean;
    perform pg_temp.chk('setup: three throwaway test stores made in HQ', ok3,
      (select jsonb_agg(s.location order by s.slug) from mog.stores s where s.slug like 'zztest41%'));

    -- FOH orders from two vendors: one on its current day, one never.
    v_dow := (select array_position(array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], st.day_of_week)
                from mog.store_state st where st.slug = 'zztest41f');
    v_mult := array_fill(0::numeric, array[7]);
    v_mult[v_dow] := 1;
    insert into mog.vendors (slug, name, mults) values
      ('zztest41f', 'ZZ Today', v_mult), ('zztest41f', 'ZZ Never', array_fill(0::numeric, array[7]));

    -- ---- The pair ----
    perform pg_temp.chk('pair: BOH and FOH at the same place are each other''s other side; another place has none',
      mog.store_sibling('zztest41') = 'zztest41f' and mog.store_sibling('zztest41f') = 'zztest41'
        and mog.store_sibling('zztest41x') is null and mog.store_sibling('zznosuch41') is null,
      jsonb_build_object('boh', mog.store_sibling('zztest41'), 'foh', mog.store_sibling('zztest41f'),
                         'x', mog.store_sibling('zztest41x')));

    -- ---- One PIN opens both ----
    r := public.mog_login('zztest41f', '61541');
    perform pg_temp.chk('the BOH PIN signs in at FOH as a store session; the answer names BOH',
      (r ->> 'ok')::boolean and r -> 'data' ->> 'authType' = 'store' and r -> 'data' ->> 'token' is not null
        and r -> 'data' -> 'sibling' ->> 'slug' = 'zztest41' and r -> 'data' -> 'sibling' ->> 'side' = 'BOH'
        and (r -> 'data' -> 'sibling' ->> 'vendorsToday')::int = 0, r -> 'data' -> 'sibling');
    r := public.mog_login('zztest41', '61542');
    perform pg_temp.chk('the FOH PIN signs in at BOH; the answer names FOH with its 1 vendor today',
      (r ->> 'ok')::boolean and r -> 'data' ->> 'authType' = 'store'
        and r -> 'data' -> 'sibling' = '{"slug": "zztest41f", "side": "FOH", "vendorsToday": 1}'::jsonb,
      r -> 'data' -> 'sibling');
    update mog.store_state set emergency_override = true where slug = 'zztest41f';
    perform pg_temp.chk('Emergency Override on at FOH: every vendor counts (2)',
      (public.mog_login('zztest41', '61541') -> 'data' -> 'sibling' ->> 'vendorsToday')::int = 2, null);
    r := public.mog_login('zztest41x', '61543');
    perform pg_temp.chk('a store with no other side: its own PIN signs in, no "sibling" in the answer',
      (r ->> 'ok')::boolean and not (r -> 'data' ? 'sibling'), null);
    r := public.mog_login('zztest41x', '61541');
    perform pg_temp.chk('a store with no other side refuses another store''s PIN, and counts it',
      r ->> 'error' = 'Invalid PIN' and (select s.fail_count from mog.stores s where s.slug = 'zztest41x') = 1,
      r || jsonb_build_object('fails', (select s.fail_count from mog.stores s where s.slug = 'zztest41x')));

    -- ---- The lockout ----
    perform public.mog_login('zztest41f', '00000');
    perform pg_temp.chk('a wrong PIN counts at the store signed in to, not its other side',
      (select s.fail_count from mog.stores s where s.slug = 'zztest41f') = 1
        and (select s.fail_count from mog.stores s where s.slug = 'zztest41') = 0, null);
    r := public.mog_login('zztest41f', '61541');
    perform pg_temp.chk('the other side''s PIN clears the counter there',
      (r ->> 'ok')::boolean and (select s.fail_count from mog.stores s where s.slug = 'zztest41f') = 0,
      jsonb_build_object('ok', r -> 'ok', 'error', r -> 'error',
                         'fails', (select s.fail_count from mog.stores s where s.slug = 'zztest41f')));

    -- ---- Manage's sign-in ----
    r := public.mog_editor_login('zztest41', '61542');
    perform pg_temp.chk('Manage: the FOH PIN signs in at BOH, a wrong one is still refused',
      (r ->> 'ok')::boolean and r -> 'data' ->> 'token' is not null
        and public.mog_editor_login('zztest41', '00000') ->> 'error' = 'Invalid PIN', null);

    -- ---- No pair ----
    update mog.stores set location = (select s.location from mog.stores s where s.slug = 'zztest41f')
     where slug = 'zztest41x';
    perform pg_temp.chk('a second FOH at the place ends the pair both ways; the other PIN is refused',
      mog.store_sibling('zztest41') is null and mog.store_sibling('zztest41f') is null
        and public.mog_login('zztest41f', '61541') ->> 'error' = 'Invalid PIN'
        and not (public.mog_login('zztest41f', '61542') -> 'data' ? 'sibling'), null);
    update mog.stores set location = 'Lei''d Poke ZZ Smoke 41x FOH (TEST)' where slug = 'zztest41x';
    update mog.stores set is_test = false where slug = 'zztest41f';
    perform pg_temp.chk('a different test tick is no pair',
      mog.store_sibling('zztest41') is null and mog.store_sibling('zztest41f') is null, null);
    update mog.stores set is_test = true where slug = 'zztest41f';
    perform pg_temp.chk('back as it was, the pair is back',
      mog.store_sibling('zztest41') = 'zztest41f', null);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the helpers are not open to the public key; the two sign-ins are',
      not has_function_privilege('anon', 'mog.store_sibling(text)', 'execute')
        and not has_function_privilege('anon', 'mog.sibling_pin_ok(text, text)', 'execute')
        and not has_function_privilege('anon', 'mog.sibling_json(text)', 'execute')
        and not has_function_privilege('anon', 'mog.vendors_today(text)', 'execute')
        and has_function_privilege('anon', 'public.mog_login(text, text)', 'execute')
        and has_function_privilege('anon', 'public.mog_editor_login(text, text)', 'execute'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke41_rollback' using detail = current_setting('mog.smoke41');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke41_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke41', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept (stores, state, catalog, vendors, HQ people)',
    not exists (select 1 from mog.stores where slug like 'zztest41%')
      and not exists (select 1 from mog.store_state where slug like 'zztest41%')
      and not exists (select 1 from mog.catalog where slug like 'zztest41%')
      and not exists (select 1 from mog.vendors where slug like 'zztest41%')
      and not exists (select 1 from mog.hq_users where name like 'zz smoke 41%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke41')::jsonb) with ordinality as e(c, n)
 order by e.n;
