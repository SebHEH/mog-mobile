-- =====================================================================
-- MOG schema v40 — smoke test (run AFTER schema_v40.sql)
-- =====================================================================
-- HQ → Stores → Edit store (mog_hq_stores 'edit', mog.store_edit), on two
-- throwaway Lei'd Poke test stores made in HQ in this run, 'zztest40' and
-- 'zztest40b', by the throwaway HQ person 'zz smoke 40'. Checks:
--   * who may: no sign-in, and a warehouse-only person, are SESSION_EXPIRED;
--   * a new site renames the store: its row and the phones' catalog; who
--     and when are recorded; the answer says what changed and that
--     stores.json needs updating too;
--   * the test tick off makes it live (no "(TEST)"); a new code reaches the
--     catalog; an empty address clears it; a key left out keeps its value;
--   * a save that changes nothing writes nothing;
--   * the rest of the store stays (web address, concept, side, time zone,
--     PIN, its switches, who made it), and its PIN still signs in;
--   * refusals, each writing nothing; a name another store has;
--   * mog_hq_data carries editedAt and editedBy; an unknown action's
--     message names edit;
--   * privileges: mog.store_edit isn't open to the public key.
--
-- Rolls itself back, as smoke_v25 and smoke_v26 do: every write happens
-- inside one inner block that ends by raising 'mog_smoke40_rollback',
-- which undoes all of it; the results ride out in that error's detail.
-- Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke40', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke40',
    (current_setting('mog.smoke40')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- An edit's error ('' when it saved).
create or replace function pg_temp.bad40(p_tok text, p_row jsonb)
returns text language sql as $$
  select coalesce(public.mog_hq_stores(p_tok, 'edit', p_row) ->> 'error', '');
$$;

-- What an edit must leave alone, as one value to compare before and after.
create or replace function pg_temp.kept40(p_slug text)
returns jsonb language sql as $$
  select jsonb_build_object('slug', s.slug, 'concept', s.concept, 'side', s.side, 'tz', s.time_zone,
           'pin', s.pin_hash, 'mpin', s.master_pin_hash, 'phone', s.phone_direct, 'editor', s.editor_direct,
           'close', s.close_direct, 'by', s.created_by, 'at', s.created_at, 'pinAt', s.pin_set_at, 'sync', s.sync_key_hash)
    from mog.stores s where s.slug = p_slug;
$$;

do $$
declare
  tok    text;
  wtok   text;
  good   jsonb := jsonb_build_object('concept', 'leid', 'side', 'BOH', 'site', 'ZZ Smoke 40', 'slug', 'zztest40',
                                     'abbr', 'ZZ40B', 'timeZone', 'America/New_York', 'address', '1 Smoke St',
                                     'pin', '61537', 'gmEmail', '', 'isTest', true);
  edit   jsonb := jsonb_build_object('slug', 'zztest40', 'site', 'ZZ Smoke 40', 'abbr', 'ZZ40B',
                                     'address', '1 Smoke St', 'isTest', true);
  r      jsonb;
  kept   jsonb;
  v_ver  bigint;
  v_at   timestamptz;
  v_out  text;
begin
  if exists (select 1 from mog.stores where slug like 'zztest40%')
     or exists (select 1 from mog.hq_users where name like 'zz smoke 40%') then
    raise exception 'smoke_v40: a zztest40 store or a zz smoke 40 HQ person already exists; this file never keeps one, so look before running';
  end if;

  begin
    insert into mog.hq_users (name, roles) values ('zz smoke 40', '{hq}'), ('zz smoke 40w', '{warehouse}');
    tok  := mog.hq_new_session('zz smoke 40')  -> 'data' ->> 'token';
    wtok := mog.hq_new_session('zz smoke 40w') -> 'data' ->> 'token';
    r := public.mog_hq_stores(tok, 'create', good);
    perform pg_temp.chk('setup: two throwaway test stores made in HQ',
      (r ->> 'ok')::boolean and r -> 'data' ->> 'location' = 'Lei''d Poke ZZ Smoke 40 BOH (TEST)'
        and (public.mog_hq_stores(tok, 'create', good || '{"site": "ZZ Smoke 40b", "slug": "zztest40b", "abbr": "ZZ40C", "pin": "61538"}') ->> 'ok')::boolean, r);
    kept := pg_temp.kept40('zztest40');

    -- ---- Who may ----
    perform pg_temp.chk('who may: no sign-in, and a warehouse-only person, get SESSION_EXPIRED; nothing changed',
      public.mog_hq_stores('nope', 'edit', edit || '{"site": "ZZ Smoke 40x"}') ->> 'error' = 'SESSION_EXPIRED'
        and public.mog_hq_stores(wtok, 'edit', edit || '{"site": "ZZ Smoke 40x"}') ->> 'error' = 'SESSION_EXPIRED'
        and exists (select 1 from mog.stores s where s.slug = 'zztest40' and s.location = 'Lei''d Poke ZZ Smoke 40 BOH (TEST)'
                       and s.edited_at is null), null);

    -- ---- A new site ----
    v_ver := (select c.version from mog.catalog c where c.slug = 'zztest40');
    r := public.mog_hq_stores(tok, 'edit', edit || '{"site": "  ZZ   Smoke 40x "}');
    perform pg_temp.chk('rename: the new name in the answer, with what it was, what changed and that stores.json follows',
      (r ->> 'ok')::boolean and r -> 'data' ->> 'location' = 'Lei''d Poke ZZ Smoke 40x BOH (TEST)'
        and r -> 'data' ->> 'was' = 'Lei''d Poke ZZ Smoke 40 BOH (TEST)'
        and r -> 'data' -> 'changed' = '["name"]'::jsonb and (r -> 'data' ->> 'web')::boolean, r);
    perform pg_temp.chk('rename: the row and the phones'' catalog carry it; who and when recorded',
      exists (select 1 from mog.stores s where s.slug = 'zztest40' and s.location = 'Lei''d Poke ZZ Smoke 40x BOH (TEST)'
                 and s.edited_by = 'zz smoke 40' and s.edited_at is not null)
        and exists (select 1 from mog.catalog c where c.slug = 'zztest40' and c.version > v_ver
                       and c.payload ->> 'location' = 'Lei''d Poke ZZ Smoke 40x BOH (TEST)'), null);
    r := public.mog_hq_stores(tok, 'edit', '{"slug": "zztest40", "site": "ZZ Smoke 40x", "abbr": "ZZ40B"}'::jsonb);
    perform pg_temp.chk('a key left out keeps what the store has (the address, the test tick)',
      (r ->> 'ok')::boolean and r -> 'data' -> 'changed' = '[]'::jsonb
        and exists (select 1 from mog.stores s where s.slug = 'zztest40' and s.is_test and s.address = '1 Smoke St'), r);

    -- ---- Live, the code, the address ----
    r := public.mog_hq_stores(tok, 'edit', edit || '{"site": "ZZ Smoke 40x", "isTest": false}');
    perform pg_temp.chk('live: the test tick off drops "(TEST)" from the name; changed name and test',
      (r ->> 'ok')::boolean and r -> 'data' ->> 'location' = 'Lei''d Poke ZZ Smoke 40x BOH'
        and r -> 'data' -> 'changed' = '["name", "test"]'::jsonb and not (r -> 'data' ->> 'isTest')::boolean
        and (r -> 'data' ->> 'wasTest')::boolean
        and exists (select 1 from mog.stores s where s.slug = 'zztest40' and not s.is_test), r);
    r := public.mog_hq_stores(tok, 'edit', edit || '{"site": "ZZ Smoke 40x", "isTest": false, "abbr": " zz40x ", "address": "  "}');
    perform pg_temp.chk('code and address: the code in capitals, also in the catalog; an empty address clears it',
      (r ->> 'ok')::boolean and r -> 'data' -> 'changed' = '["code", "address"]'::jsonb and (r -> 'data' ->> 'web')::boolean
        and exists (select 1 from mog.stores s where s.slug = 'zztest40' and s.abbr = 'ZZ40X' and s.address is null)
        and exists (select 1 from mog.catalog c where c.slug = 'zztest40' and c.payload ->> 'abbr' = 'ZZ40X'), r);

    -- ---- Nothing changed ----
    -- now() doesn't move inside one transaction, so mark who and when first:
    -- a save that writes anyway puts this run's values back over the marks.
    v_at := timestamptz '2000-01-01 00:00:00+00';
    update mog.stores set edited_at = v_at, edited_by = 'zz mark 40' where slug = 'zztest40';
    v_ver := (select c.version from mog.catalog c where c.slug = 'zztest40');
    r := public.mog_hq_stores(tok, 'edit', edit || '{"site": "ZZ Smoke 40x", "isTest": false, "abbr": "ZZ40X", "address": ""}');
    perform pg_temp.chk('a save that changes nothing writes nothing (who and when, the catalog)',
      (r ->> 'ok')::boolean and r -> 'data' -> 'changed' = '[]'::jsonb and not (r -> 'data' ->> 'web')::boolean
        and exists (select 1 from mog.stores s where s.slug = 'zztest40' and s.edited_at = v_at and s.edited_by = 'zz mark 40')
        and (select c.version from mog.catalog c where c.slug = 'zztest40') = v_ver, r);

    -- ---- The rest stays ----
    perform pg_temp.chk('the rest stays: web address, concept, side, time zone, PINs, switches, who made it',
      pg_temp.kept40('zztest40') = kept, jsonb_build_object('now', pg_temp.kept40('zztest40'), 'was', kept));
    perform pg_temp.chk('its PIN still signs in: an edit signs no one out',
      (public.mog_login('zztest40', '61537') ->> 'ok')::boolean, null);

    -- ---- Refusals ----
    perform pg_temp.chk('refused: site (short, BOH in it, the concept in it), code, long address, no such store',
      pg_temp.bad40(tok, edit || '{"site": "Z"}') like 'REJECTED: the site is 2 to 40%'
        and pg_temp.bad40(tok, edit || '{"site": "Smoke FOH"}') = 'REJECTED: leave BOH or FOH out of the site: the side stays BOH'
        and pg_temp.bad40(tok, edit || '{"site": "Lei''d Poke Smoke"}') like 'REJECTED: the site is the place only%'
        and pg_temp.bad40(tok, edit || '{"abbr": "Z"}') like 'REJECTED: the store code%'
        and pg_temp.bad40(tok, edit || jsonb_build_object('address', repeat('x', 201))) = 'REJECTED: the address is 200 characters at most'
        and pg_temp.bad40(tok, edit || '{"slug": "zznosuch40"}') = 'REJECTED: there''s no store zznosuch40'
        and exists (select 1 from mog.stores s where s.slug = 'zztest40' and s.location = 'Lei''d Poke ZZ Smoke 40x BOH'
                       and s.abbr = 'ZZ40X'),
      jsonb_build_object('foh', pg_temp.bad40(tok, edit || '{"site": "Smoke FOH"}')));
    perform pg_temp.chk('refused: a name another store has, and nothing written',
      pg_temp.bad40(tok, '{"slug": "zztest40b", "site": "ZZ Smoke 40x", "abbr": "ZZ40C", "isTest": false}'::jsonb)
          = 'REJECTED: there''s already a store called Lei''d Poke ZZ Smoke 40x BOH'
        and exists (select 1 from mog.stores s where s.slug = 'zztest40b' and s.location = 'Lei''d Poke ZZ Smoke 40b BOH (TEST)'), null);

    -- ---- HQ's read, the unknown action ----
    perform pg_temp.chk('mog_hq_data: the store carries editedAt and editedBy; one never edited has nulls',
      (select e ->> 'editedBy' = 'zz mark 40' and e ->> 'editedAt' like '2000-01-01%'
         from jsonb_array_elements(public.mog_hq_data(tok) -> 'data' -> 'stores') e where e ->> 'slug' = 'zztest40')
        and (select e -> 'editedBy' = 'null'::jsonb
               from jsonb_array_elements(public.mog_hq_data(tok) -> 'data' -> 'stores') e where e ->> 'slug' = 'zztest40b'), null);
    perform pg_temp.chk('an unknown action: the message names edit',
      public.mog_hq_stores(tok, 'rename', edit) ->> 'error' like 'REJECTED: HQ can create or edit a store, set a PIN or the manager PIN, or %', null);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: mog.store_edit is not open to the public key; the two entry points are',
      not has_function_privilege('anon', 'mog.store_edit(text, jsonb)', 'execute')
        and has_function_privilege('anon', 'public.mog_hq_stores(text, text, jsonb)', 'execute')
        and has_function_privilege('anon', 'public.mog_hq_data(text)', 'execute'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke40_rollback' using detail = current_setting('mog.smoke40');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke40_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke40', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept (stores, state, catalog, HQ people)',
    not exists (select 1 from mog.stores where slug like 'zztest40%')
      and not exists (select 1 from mog.store_state where slug like 'zztest40%')
      and not exists (select 1 from mog.catalog where slug like 'zztest40%')
      and not exists (select 1 from mog.hq_users where name like 'zz smoke 40%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke40')::jsonb) with ordinality as e(c, n)
 order by e.n;
