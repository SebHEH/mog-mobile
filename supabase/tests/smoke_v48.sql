-- =====================================================================
-- MOG schema v48 — smoke test (run AFTER schema_v48.sql)
-- =====================================================================
-- Audit #166: a count for a vendor's old name, on throwaway stores
-- 'zztest48...' made in this run. Checks:
--   * a name the store has: filed there, and the 10-second read is as before;
--   * after a rename: the count, one typed again and one from yesterday go
--     under the new name, with who counted it, and the answer says that name;
--   * capitals only, with the rename in the change log and without;
--   * A became B, B became C, a new B became D: A's counts go to C, B's to D;
--     two renames in one save; a rename taken back with Undo;
--   * an old name a new vendor has by now: the new vendor's;
--   * a vendor removed, or renamed and then removed: the count is taken as
--     sent, and the read says the vendor is gone, also when a new vendor has
--     the last name since, or when the removed one had an older vendor's name
--     (whose counts stay as they are); a removal taken back with Undo;
--   * another store's rename, and an area's, change nothing here, nor does a
--     store with the same vendor names;
--   * the read names the vendor's name of now, and "who's counting" shows a
--     phone on the old list there;
--   * a store whose catalog isn't in the app never hears "gone";
--   * an old session, and a save of over 1,000 items, are refused as before;
--   * privileges: the new helper isn't open to the public key.
--
-- Not covered: a rename and a count in the same moment. PGlite has one
-- connection; the save waits on the store's row, which every rename locks (one
-- row here reads that line in the function's text).
--
-- Rolls itself back, as smoke_v25 on do: every write happens inside one
-- inner block that ends by raising 'mog_smoke48_rollback', which undoes all
-- of it; the results ride out in that error's detail.
-- Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke48', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke48',
    (current_setting('mog.smoke48')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- What Manage sends: a rename, a new vendor, a vendor removed.
create or replace function pg_temp.ren48(p_from text, p_to text, p_what text default 'vendors')
returns jsonb language sql as $$
  select jsonb_build_object('rename', p_what, 'from', p_from, 'to', p_to);
$$;
create or replace function pg_temp.add48(p_name text)
returns jsonb language sql as $$
  select jsonb_build_object('t', 'vendors', 'before', null,
           'after', jsonb_build_object('name', p_name, 'mults', '[1,1,1,1,1,1,1]'::jsonb, 'cutoff', null));
$$;
create or replace function pg_temp.gone48(p_name text)
returns jsonb language sql as $$
  select jsonb_build_object('t', 'vendors', 'before', mog.editor_current('zztest48', 'vendors', jsonb_build_object('name', p_name)), 'after', null);
$$;

-- Where item n's counts of a day are: 'Elpis=5 Ana'. Two rows: both.
create or replace function pg_temp.at48(p_n int, p_day date)
returns text language sql as $$
  select string_agg(k.vendor || '=' || k.on_hand || ' ' || coalesce(k.counted_by, '-'), ', ' order by k.vendor collate "C")
    from mog.counts k where k.slug = 'zztest48' and k.cycle_date = p_day and k.item_id = 'ITEM-' || lpad(p_n::text, 4, '0');
$$;
create or replace function pg_temp.one48(p_n int, p_on_hand numeric)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('id', 'ITEM-' || lpad(p_n::text, 4, '0'), 'onHand', p_on_hand));
$$;

-- What the store calls that vendor now. Two stores' rows at once is an error in
-- Postgres; said here, so it fails one row and not the file.
create or replace function pg_temp.now48(p_name text)
returns text language plpgsql as $$
begin
  return coalesce(mog.vendor_now('zztest48', p_name), 'none');
exception when cardinality_violation then
  return 'more than one';
end;
$$;

do $$
declare
  store jsonb := jsonb_build_object('concept', 'leid', 'side', 'BOH', 'site', 'ZZ Smoke 48', 'slug', 'zztest48',
                                    'abbr', 'ZZ48B', 'timeZone', 'America/New_York', 'address', '1 Test St',
                                    'pin', '61481', 'gmEmail', '', 'isTest', true);
  tok   text;     -- HQ's session
  ed    text;     -- Manage's, at zztest48
  edx   text;     -- and at zztest48x
  ph    text;     -- a phone's, at zztest48
  phx   text;
  v_day date;
  r     jsonb;
  r2    jsonb;
  v_ok  boolean;
  v_out text;
begin
  if exists (select 1 from mog.stores where slug like 'zztest48%')
     or exists (select 1 from mog.hq_users where name like 'zz smoke 48%') then
    raise exception 'smoke_v48: a zztest48 store or a zz smoke 48 HQ person already exists; this file never keeps one, so look before running';
  end if;

  begin
    insert into mog.hq_users (name, roles) values ('zz smoke 48', '{hq}');
    tok := mog.hq_new_session('zz smoke 48') -> 'data' ->> 'token';
    v_ok := (public.mog_hq_stores(tok, 'create', store) ->> 'ok')::boolean
        and (public.mog_hq_stores(tok, 'create', store || '{"site": "ZZ Smoke 48x", "slug": "zztest48x", "abbr": "ZZ48X", "pin": "61482"}') ->> 'ok')::boolean;
    insert into mog.vendors (slug, name, mults)
      select 'zztest48', n, array_fill(1::numeric, array[7]) from unnest(array['Elpis', 'W', 'A1', 'Moved', 'X1', 'U1', 'Gone1', 'Q1', 'R1', 'S1']) n;
    insert into mog.vendors (slug, name, mults) values ('zztest48x', 'Only there', array_fill(1::numeric, array[7]));
    insert into mog.areas (slug, name, ord) values ('zztest48', 'Dry', 10);
    insert into mog.items (slug, item_id, name, seq) select 'zztest48', 'ITEM-' || lpad(n::text, 4, '0'), 'Item ' || n, n from generate_series(1, 16) n;
    ed  := public.mog_editor_login('zztest48', '61481') -> 'data' ->> 'token';
    edx := public.mog_editor_login('zztest48x', '61482') -> 'data' ->> 'token';
    ph  := public.mog_login('zztest48', '61481') -> 'data' ->> 'token';
    phx := public.mog_login('zztest48x', '61482') -> 'data' ->> 'token';
    v_day := (select st.cycle_date from mog.store_state st where st.slug = 'zztest48');
    perform pg_temp.chk('setup: two stores, a phone and Manage signed in at both', v_ok and ed is not null and edx is not null and ph is not null and phx is not null, null);

    -- ---- A name the store has ----
    r := public.mog_save_counts2(ph, v_day, 'Elpis', pg_temp.one48(1, 5), 'Ana');
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'Elpis');
    perform pg_temp.chk('a vendor the store has: filed there, and the read says nothing about it',
      pg_temp.at48(1, v_day) = 'Elpis=5 Ana' and r -> 'data' ->> 'vendor' = 'Elpis' and (r2 ->> 'ok')::boolean
        and not (r2 -> 'data') ? 'vendorNow' and not (r2 -> 'data') ? 'vendorGone', r);

    -- ---- Renamed ----
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('Elpis', 'Elpis Foods')));
    r := public.mog_save_counts2(ph, v_day, 'Elpis', pg_temp.one48(1, 6) || pg_temp.one48(2, 7), 'Ben');
    perform pg_temp.chk('renamed: a count for the old name is filed under the new one, one typed again replaces the first, and the answer says the name',
      pg_temp.at48(1, v_day) = 'Elpis Foods=6 Ben' and pg_temp.at48(2, v_day) = 'Elpis Foods=7 Ben'
        and r -> 'data' = jsonb_build_object('saved', 2, 'vendor', 'Elpis Foods', 'cycleDate', to_char(v_day, 'YYYY-MM-DD'), 'stale', false), r);
    r := public.mog_save_counts2(ph, v_day - 1, 'Elpis', pg_temp.one48(1, 2), 'Ana');
    perform pg_temp.chk('renamed: a count that waited since yesterday goes under the new name on its own day',
      pg_temp.at48(1, v_day - 1) = 'Elpis Foods=2 Ana' and pg_temp.at48(1, v_day) = 'Elpis Foods=6 Ben' and (r -> 'data' ->> 'stale')::boolean, r);
    r := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'Elpis');
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-b', 'Ben', null);
    perform pg_temp.chk('renamed: the read tells the phone on the old list the name of now',
      r -> 'data' ->> 'vendorNow' = 'Elpis Foods' and not (r -> 'data') ? 'vendorGone', r -> 'data' -> 'vendorNow');
    perform pg_temp.chk('renamed: the others see that phone at the new name, and a phone with no list open hears nothing',
      r2 -> 'data' -> 'presence' @> '[{"name": "Ana", "vendor": "Elpis Foods"}]' and not (r2 -> 'data') ? 'vendorNow' and not (r2 -> 'data') ? 'vendorGone',
      r2 -> 'data' -> 'presence');

    -- ---- Capitals ----
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('Elpis Foods', 'ELPIS FOODS')));
    r := public.mog_save_counts2(ph, v_day, 'Elpis Foods', pg_temp.one48(3, 1), 'Ana');
    r := public.mog_save_counts2(ph, v_day, 'Elpis', pg_temp.one48(4, 2), 'Ana');
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'Elpis Foods');
    perform pg_temp.chk('only the capitals changed: under the name as it is written now, from the name before that too, and the read says so',
      pg_temp.at48(3, v_day) = 'ELPIS FOODS=1 Ana' and pg_temp.at48(4, v_day) = 'ELPIS FOODS=2 Ana' and r2 -> 'data' ->> 'vendorNow' = 'ELPIS FOODS', r2 -> 'data' -> 'vendorNow');
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.gone48('Moved'), pg_temp.add48('MOVED')));
    r2 := public.mog_save_counts2(ph, v_day, 'Moved', pg_temp.one48(5, 3), 'Ana');
    perform pg_temp.chk('the same name in other capitals with no rename in the log: that vendor''s', (r ->> 'ok')::boolean and pg_temp.at48(5, v_day) = 'MOVED=3 Ana', r2);

    -- ---- More than one rename ----
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('A1', 'B1')));
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('B1', 'C1')));
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.add48('B1')));
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('B1', 'D1')));
    r := public.mog_save_counts2(ph, v_day, 'A1', pg_temp.one48(6, 4), 'Ana');
    perform pg_temp.chk('A became B, B became C, a new B became D: a count for A is C''s', pg_temp.at48(6, v_day) = 'C1=4 Ana', r);
    r := public.mog_save_counts2(ph, v_day, 'B1', pg_temp.one48(7, 5), 'Ana');
    perform pg_temp.chk('and one for B is D''s, the vendor that had the name last', pg_temp.at48(7, v_day) = 'D1=5 Ana', r);
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('X1', 'X2'), pg_temp.ren48('X2', 'X3')));
    r := public.mog_save_counts2(ph, v_day, 'X1', pg_temp.one48(8, 6), 'Ana');
    perform pg_temp.chk('two renames in one save, in their order', pg_temp.at48(8, v_day) = 'X3=6 Ana', r);
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('U1', 'U2')));
    r2 := public.mog_editor_undo(ed, (r -> 'data' ->> 'changeId')::bigint, 'GM');
    r := public.mog_save_counts2(ph, v_day, 'U2', pg_temp.one48(9, 7), 'Ana');
    perform pg_temp.chk('a rename taken back: a count for the name in between is the old one''s again', (r2 ->> 'ok')::boolean and pg_temp.at48(9, v_day) = 'U1=7 Ana', r);

    -- ---- The name is a new vendor's now ----
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('D1', 'F1'), pg_temp.add48('D1')));
    r := public.mog_save_counts2(ph, v_day, 'D1', pg_temp.one48(10, 8), 'Ana');
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'D1');
    perform pg_temp.chk('an old name a new vendor has: the count is the new vendor''s, and the read says nothing',
      pg_temp.at48(10, v_day) = 'D1=8 Ana' and not (r2 -> 'data') ? 'vendorNow' and not (r2 -> 'data') ? 'vendorGone', r);

    -- ---- Removed ----
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.gone48('Gone1')));
    r := public.mog_save_counts2(ph, v_day, 'Gone1', pg_temp.one48(11, 9), 'Ana');
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'Gone1');
    perform pg_temp.chk('removed: the count is taken as it was sent, and the read says the vendor is gone',
      pg_temp.at48(11, v_day) = 'Gone1=9 Ana' and (r -> 'data' ->> 'saved')::int = 1 and r2 -> 'data' -> 'vendorGone' = 'true' and not (r2 -> 'data') ? 'vendorNow', r);
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('F1', 'G1')));
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.gone48('G1')));
    r := public.mog_save_counts2(ph, v_day, 'F1', pg_temp.one48(12, 1), 'Ana');
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'F1');
    perform pg_temp.chk('renamed, then removed: the same',
      pg_temp.at48(12, v_day) = 'F1=1 Ana' and r2 -> 'data' -> 'vendorGone' = 'true' and not (r2 -> 'data') ? 'vendorNow', r);

    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.add48('G1')));
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'F1');
    perform pg_temp.chk('renamed, removed, and a new vendor has that name since: it isn''t the one the phone had, so still gone',
      (r ->> 'ok')::boolean and r2 -> 'data' -> 'vendorGone' = 'true' and not (r2 -> 'data') ? 'vendorNow', r2 -> 'data' -> 'vendorNow');
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('R1', 'R2'), pg_temp.add48('R1')));
    r := public.mog_save_counts2(ph, v_day, 'R2', pg_temp.one48(15, 12), 'Ben');
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.gone48('R1')));
    r := public.mog_save_counts2(ph, v_day, 'R1', pg_temp.one48(15, 2), 'Ana');
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'R1');
    perform pg_temp.chk('an old name used again, and that vendor removed: gone, and the count of the vendor that had the name before stays',
      pg_temp.at48(15, v_day) = 'R1=2 Ana, R2=12 Ben' and r2 -> 'data' -> 'vendorGone' = 'true' and not (r2 -> 'data') ? 'vendorNow', to_jsonb(pg_temp.at48(15, v_day)));
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('S1', 'S2')));
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.gone48('S2')));
    r2 := public.mog_editor_undo(ed, (r -> 'data' ->> 'changeId')::bigint, 'GM');
    r := public.mog_save_counts2(ph, v_day, 'S1', pg_temp.one48(16, 5), 'Ana');
    perform pg_temp.chk('a removal taken back with Undo: a count for the name before is that vendor''s again', (r2 ->> 'ok')::boolean and pg_temp.at48(16, v_day) = 'S2=5 Ana', r);

    -- ---- Not this store's, not a vendor's ----
    r := public.mog_editor_apply(edx, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('Only there', 'W')));
    r2 := public.mog_save_counts2(ph, v_day, 'Only there', pg_temp.one48(13, 2), 'Ana');
    perform pg_temp.chk('another store''s rename changes nothing here', (r ->> 'ok')::boolean and pg_temp.at48(13, v_day) = 'Only there=2 Ana', r2);
    r := public.mog_editor_apply(ed, 'smoke', 'GM', jsonb_build_array(pg_temp.ren48('Dry', 'W', 'areas'), pg_temp.ren48('Q1', 'Q2')));
    r2 := public.mog_save_counts2(ph, v_day, 'Dry', pg_temp.one48(14, 3), 'Ana');
    perform pg_temp.chk('nor does an area''s, in the same save as a vendor''s', (r ->> 'ok')::boolean and pg_temp.at48(14, v_day) = 'Dry=3 Ana', r2);

    insert into mog.vendors (slug, name, mults) select 'zztest48x', v.name, v.mults from mog.vendors v where v.slug = 'zztest48' and v.name <> 'W';
    perform pg_temp.chk('another store with the same vendor names: each name is this store''s',
      pg_temp.now48('ELPIS FOODS') = 'ELPIS FOODS' and pg_temp.now48('Elpis') = 'ELPIS FOODS', to_jsonb(pg_temp.now48('ELPIS FOODS') || ', ' || pg_temp.now48('Elpis')));

    -- ---- A store whose catalog isn't in the app ----
    update mog.stores set editor_direct = false where slug = 'zztest48x';
    r := public.mog_save_counts2(phx, (select st.cycle_date from mog.store_state st where st.slug = 'zztest48x'), 'Nobody', '[{"id": "A", "onHand": 1}]', 'Ana');
    r2 := public.mog_snapshot2(phx, null, 'smoke48-phone-x', 'Ana', 'Nobody');
    perform pg_temp.chk('a store whose catalog isn''t in the app: any vendor''s count is taken, and none is called gone',
      (r -> 'data' ->> 'saved')::int = 1 and r -> 'data' ->> 'vendor' = 'Nobody' and (r2 ->> 'ok')::boolean and not (r2 -> 'data') ? 'vendorGone', r);

    -- ---- As before ----
    perform pg_temp.chk('a save waits for a rename at work, then looks the name up (read from its text)',
      (select position('for key share' in p.prosrc) between 1 and position('mog.vendor_now(' in p.prosrc)
         from pg_proc p where p.oid = 'public.mog_save_counts2(text, date, text, jsonb, text)'::regprocedure), null);
    r := public.mog_save_counts2(ph, v_day, 'W', (select jsonb_agg(jsonb_build_object('id', 'ITEM-0001', 'onHand', 1)) from generate_series(1, 1001)), 'Ana');
    perform pg_temp.chk('over 1,000 items in one save: refused', r ->> 'error' = 'Too many items in one save', r);
    update mog.sessions set expires_at = now() - interval '1 minute' where token_hash = mog.sha256_hex(ph);
    r := public.mog_save_counts2(ph, v_day, 'W', pg_temp.one48(1, 1), 'Ana');
    r2 := public.mog_snapshot2(ph, null, 'smoke48-phone-a', 'Ana', 'W');
    perform pg_temp.chk('an old session: neither saved nor read', r ->> 'error' = 'SESSION_EXPIRED' and r2 ->> 'error' = 'SESSION_EXPIRED' and pg_temp.at48(1, v_day) = 'ELPIS FOODS=6 Ben', r);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the new helper isn''t open to the public key; the two entry points still are',
      not has_function_privilege('anon', 'mog.vendor_now(text, text)', 'execute')
        and has_function_privilege('anon', 'public.mog_save_counts2(text, date, text, jsonb, text)', 'execute')
        and has_function_privilege('anon', 'public.mog_snapshot2(text, bigint, text, text, text)', 'execute'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke48_rollback' using detail = current_setting('mog.smoke48');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke48_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke48', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept',
    not exists (select 1 from mog.stores where slug like 'zztest48%')
      and not exists (select 1 from mog.vendors where slug like 'zztest48%')
      and not exists (select 1 from mog.counts where slug like 'zztest48%')
      and not exists (select 1 from mog.change_log where slug like 'zztest48%')
      and not exists (select 1 from mog.presence where slug like 'zztest48%')
      and not exists (select 1 from mog.hq_users where name like 'zz smoke 48%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke48')::jsonb) with ordinality as e(c, n)
 order by e.n;
