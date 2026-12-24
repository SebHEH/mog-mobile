-- =====================================================================
-- MOG schema v45 — smoke test (run AFTER schema_v45.sql)
-- =====================================================================
-- HQ audit 2026-12-24, P0, on throwaway stores 'zztest45...' made in this run
-- and a library of a concept no store has ('zz-smoke45'). Checks:
--   * one mog_hq_apply, open to the public key; the new helper isn't; a call
--     with three, four or five arguments still works and checks no library;
--   * a new store's setup, the ops as catalogEdit.js makes them (vendors with
--     days, storage areas, items, places on the count lists, pars): taken by
--     an empty store, and the store's own Undo leaves it empty again;
--   * the library it was made from: an older version refuses the whole save
--     (LIBRARY_CHANGED), a store of another side or concept too, in a change
--     or in a remembered vendor name, and nothing is written;
--   * what a store deleted: named with when; not after its Undo, not when it's
--     there again under that name, not for an item renamed, and not for the
--     items the Undo of a setup took off.
--
-- Rolls itself back, as smoke_v25 on do: every write happens inside one
-- inner block that ends by raising 'mog_smoke45_rollback', which undoes all
-- of it; the results ride out in that error's detail.
-- Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke45', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke45',
    (current_setting('mog.smoke45')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- One item's row now, and with p_set over it (p_set null: the row goes).
create or replace function pg_temp.item45(p_id text, p_set jsonb)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('t', 'items', 'before', c.cur, 'after',
           case when p_set is null then null else coalesce(c.cur, jsonb_build_object('id', p_id)) || p_set end))
    from (select mog.editor_current('zztest45', 'items', jsonb_build_object('id', p_id)) as cur) c;
$$;

do $$
declare
  tok   text;     -- HQ's session
  ed    text;     -- Manage's, at zztest45
  boh   jsonb := jsonb_build_object('concept', 'leid', 'side', 'BOH', 'site', 'ZZ Smoke 45', 'slug', 'zztest45',
                                    'abbr', 'ZZ45B', 'timeZone', 'America/New_York', 'address', '1 Test St',
                                    'pin', '61451', 'gmEmail', '', 'isTest', true);
  lib   jsonb := '{"concept": "zz-smoke45", "side": "BOH", "version": 0, "label": "smoke", "items": [
                    {"name": "Lime", "pack": "CS", "vendor": "Sysco", "backups": ["B&T"], "notes": "ripe"},
                    {"name": "Salt", "pack": "CS", "vendor": "B&T", "backups": [], "notes": ""},
                    {"name": "Yuzu", "pack": "EA", "vendor": "Sysco", "backups": [], "notes": ""}]}';
  v1    jsonb := '{"concept": "zz-smoke45", "side": "BOH", "version": 1}';
  setup jsonb := '[{"t":"vendors","key":"Sysco","before":null,"after":{"name":"Sysco","mults":[1,0,0,1,0,0,0],"cutoff":null}},
    {"t":"vendors","key":"B&T","before":null,"after":{"name":"B&T","mults":[0,0,0,0,0,0,0],"cutoff":null}},
    {"t":"areas","key":"Walk-in","before":null,"after":{"name":"Walk-in","ord":10}},
    {"t":"areas","key":"Dry Storage","before":null,"after":{"name":"Dry Storage","ord":20}},
    {"t":"items","key":"ITEM-0001","before":null,"after":{"id":"ITEM-0001","name":"Lime","primaryVendor":"Sysco","pack":"CS","par":3,"active":true,"useMult":true,"notes":"ripe","sku":"","category":"","eligible":["Sysco","B&T"],"seq":1}},
    {"t":"items","key":"ITEM-0002","before":null,"after":{"id":"ITEM-0002","name":"Salt","primaryVendor":"B&T","pack":"CS","par":2,"active":true,"useMult":true,"notes":"","sku":"","category":"","eligible":["B&T"],"seq":2}},
    {"t":"items","key":"ITEM-0003","before":null,"after":{"id":"ITEM-0003","name":"Yuzu","primaryVendor":"Sysco","pack":"EA","par":null,"active":true,"useMult":true,"notes":"","sku":"","category":"","eligible":["Sysco"],"seq":3}},
    {"t":"pickRows","key":"Sysco\u0001ITEM-0001","before":null,"after":{"vendor":"Sysco","id":"ITEM-0001","area":"Walk-in","shelfOrder":10,"seq":1}},
    {"t":"pickRows","key":"B&T\u0001ITEM-0001","before":null,"after":{"vendor":"B&T","id":"ITEM-0001","area":"Walk-in","shelfOrder":20,"seq":2}},
    {"t":"pickRows","key":"B&T\u0001ITEM-0002","before":null,"after":{"vendor":"B&T","id":"ITEM-0002","area":"Dry Storage","shelfOrder":10,"seq":3}}]';
  r     jsonb;
  t0    jsonb;    -- the empty store
  t1    jsonb;
  c1    bigint;
  c2    bigint;
  v_ok  boolean;
  v_out text;
begin
  if exists (select 1 from mog.stores where slug like 'zztest45%')
     or exists (select 1 from mog.hq_users where name like 'zz smoke 45%')
     or exists (select 1 from mog.libraries where concept = 'zz-smoke45') then
    raise exception 'smoke_v45: a zztest45 store, a zz smoke 45 HQ person or its library already exists; this file never keeps one, so look before running';
  end if;

  begin
    insert into mog.hq_users (name, roles) values ('zz smoke 45', '{hq}');
    tok := mog.hq_new_session('zz smoke 45') -> 'data' ->> 'token';
    v_ok := (public.mog_hq_stores(tok, 'create', boh) ->> 'ok')::boolean
        and (public.mog_hq_stores(tok, 'create', boh || '{"side": "FOH", "slug": "zztest45f", "abbr": "ZZ45F", "pin": "61452"}') ->> 'ok')::boolean
        and (public.mog_hq_stores(tok, 'create', boh || '{"site": "ZZ Smoke 45x", "slug": "zztest45x", "abbr": "ZZ45X", "pin": "61453"}') ->> 'ok')::boolean;
    update mog.stores set concept = 'zz-smoke45' where slug in ('zztest45', 'zztest45f');
    ed := public.mog_editor_login('zztest45', '61451') -> 'data' ->> 'token';
    r := public.mog_hq_apply(p_token => tok, p_changes => '[]', p_links => '[]', p_libraries => jsonb_build_array(lib));
    perform pg_temp.chk('setup: three empty stores and a library, saved with four arguments', v_ok and ed is not null and (r ->> 'ok')::boolean, r);
    t0 := mog.tables_json('zztest45');

    -- ---- One function ----
    perform pg_temp.chk('one mog_hq_apply, open to the public key; the new helper is closed',
      (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'mog_hq_apply')
        and has_function_privilege('anon', 'public.mog_hq_apply(text, jsonb, jsonb, jsonb, jsonb, jsonb)', 'execute')
        and has_function_privilege('anon', 'public.mog_hq_data(text)', 'execute')
        and not has_function_privilege('anon', 'mog.dropped_items(text)', 'execute'), null);

    -- ---- The library a setup was made from ----
    r := public.mog_hq_apply(p_token => tok, p_changes => jsonb_build_array(jsonb_build_object('slug', 'zztest45', 'label', 'x', 'ops', setup)),
                             p_links => '[{"slug": "zztest45", "hqName": "Sysco", "vendor": "Sysco"}]', p_library => v1 || '{"version": 0}');
    perform pg_temp.chk('an older version of the library: LIBRARY_CHANGED, with the version now and who saved it',
      r ->> 'error' = 'LIBRARY_CHANGED' and r ->> 'detail' = 'version 1 now, saved by HQ · zz smoke 45', r);
    perform pg_temp.chk('and nothing is written',
      mog.tables_json('zztest45') = t0 and not exists (select 1 from mog.change_log where slug = 'zztest45')
        and not exists (select 1 from mog.hq_vendor_links where slug = 'zztest45'), null);
    r := public.mog_hq_apply(p_token => tok, p_changes => jsonb_build_array(jsonb_build_object('slug', 'zztest45', 'label', 'x', 'ops', setup),
                               jsonb_build_object('slug', 'zztest45f', 'label', 'x', 'ops', setup)), p_links => '[]', p_library => v1);
    v_ok := r ->> 'error' like 'REJECTED: % isn''t a % BOH store';
    r := public.mog_hq_apply(p_token => tok, p_changes => jsonb_build_array(jsonb_build_object('slug', 'zztest45', 'label', 'x', 'ops', setup)),
                             p_links => '[{"slug": "zztest45f", "hqName": "Zed", "vendor": null}]', p_library => v1);
    perform pg_temp.chk('a store of the other side, in a change or a vendor name: the whole save is refused, nothing written',
      v_ok and r ->> 'error' like 'REJECTED: % isn''t a % BOH store' and mog.tables_json('zztest45') = t0
        and not exists (select 1 from mog.items where slug = 'zztest45f'), r);
    r := public.mog_hq_apply(p_token => tok, p_changes => jsonb_build_array(jsonb_build_object('slug', 'zztest45x', 'label', 'x', 'ops', setup)), p_links => '[]', p_library => v1);
    perform pg_temp.chk('a store of another concept: refused', r ->> 'error' like 'REJECTED: % isn''t a % BOH store', r);
    r := public.mog_hq_apply(p_token => tok, p_changes => '[]', p_links => '[]', p_library => '"zz"');
    perform pg_temp.chk('a library that isn''t an object: refused', r ->> 'error' = 'library must be an object', r);

    -- ---- A new store's setup and its Undo ----
    r := public.mog_hq_apply(p_token => tok, p_changes => jsonb_build_array(jsonb_build_object('slug', 'zztest45', 'label', 'Set up', 'ops', setup)),
                             p_links => '[]', p_library => v1);
    c1 := (r -> 'data' -> 'changes' -> 0 ->> 'changeId')::bigint;
    t1 := mog.tables_json('zztest45');
    perform pg_temp.chk('the setup is taken: vendors with days, areas in order, items, places on both vendors'' lists, pars',
      (r ->> 'ok')::boolean and jsonb_array_length(t1 -> 'vendors') = 2 and jsonb_array_length(t1 -> 'items') = 3
        and (select array_agg(a.name order by a.ord) = '{Walk-in,Dry Storage}' from mog.areas a where a.slug = 'zztest45')
        and (select v.mults = '{1,0,0,1,0,0,0}' from mog.vendors v where v.slug = 'zztest45' and v.name = 'Sysco')
        and (select string_agg(p.vendor || '/' || i.name || '/' || p.area || '/' || p.shelf_order::integer, ' ' order by p.seq) = 'Sysco/Lime/Walk-in/10 B&T/Lime/Walk-in/20 B&T/Salt/Dry Storage/10'
               from mog.pick_rows p join mog.items i on i.slug = p.slug and i.item_id = p.item_id where p.slug = 'zztest45')
        and (select string_agg(i.name || '=' || coalesce(i.par::integer::text, 'none'), ' ' order by i.seq) = 'Lime=3 Salt=2 Yuzu=none' from mog.items i where i.slug = 'zztest45'), r);
    r := public.mog_editor_undo(ed, c1, 'GM');
    perform pg_temp.chk('the store''s Undo leaves it empty again, and what it took off isn''t "deleted"',
      (r ->> 'ok')::boolean and mog.tables_json('zztest45') = t0 and mog.dropped_items('zztest45') = '[]'::jsonb, r);

    -- ---- What a store deleted (and the three-argument call) ----
    r := public.mog_hq_apply(tok, jsonb_build_array(jsonb_build_object('slug', 'zztest45', 'label', 'again', 'ops', setup)), '[]');
    v_ok := (r ->> 'ok')::boolean;
    r := public.mog_editor_apply(ed, 'Deleted Yuzu', 'GM', pg_temp.item45('ITEM-0003', null));
    c2 := (r -> 'data' ->> 'changeId')::bigint;
    perform pg_temp.chk('an old page''s call saves; an item deleted then is named, with when',
      v_ok and mog.dropped_items('zztest45') = jsonb_build_array(jsonb_build_object('name', 'Yuzu', 'at', (select l.at from mog.change_log l where l.id = c2))),
      mog.dropped_items('zztest45'));
    r := public.mog_hq_data(tok);
    perform pg_temp.chk('HQ reads it with its store, and every store has the list',
      (select s -> 'dropped' -> 0 ->> 'name' = 'Yuzu' from jsonb_array_elements(r -> 'data' -> 'stores') s where s ->> 'slug' = 'zztest45')
        and (select bool_and(jsonb_typeof(s -> 'dropped') = 'array') from jsonb_array_elements(r -> 'data' -> 'stores') s), null);
    r := public.mog_editor_undo(ed, c2, 'GM');
    perform pg_temp.chk('its Undo: no longer deleted', (r ->> 'ok')::boolean and mog.dropped_items('zztest45') = '[]'::jsonb, mog.dropped_items('zztest45'));
    r := public.mog_editor_undo(ed, (r -> 'data' ->> 'changeId')::bigint, 'GM');
    perform pg_temp.chk('the Undo undone: deleted again', (r ->> 'ok')::boolean and mog.dropped_items('zztest45') -> 0 ->> 'name' = 'Yuzu', mog.dropped_items('zztest45'));
    r := public.mog_editor_apply(ed, 'Added', 'GM', '[{"t": "items", "before": null, "after": {"id": "ITEM-0009", "name": "yuzu", "primaryVendor": "Sysco", "pack": "", "par": null,
           "active": true, "useMult": true, "notes": "", "sku": "", "category": "", "eligible": ["Sysco"], "seq": 9}}]');
    v_ok := (r ->> 'ok')::boolean;
    perform pg_temp.chk('there again under that name, in any case: not deleted', v_ok and mog.dropped_items('zztest45') = '[]'::jsonb, mog.dropped_items('zztest45'));
    r := public.mog_editor_apply(ed, 'Renamed', 'GM', pg_temp.item45('ITEM-0009', '{"name": "Yuzu juice"}'));
    perform pg_temp.chk('an item renamed isn''t deleted: only the first Yuzu is',
      (r ->> 'ok')::boolean and jsonb_array_length(mog.dropped_items('zztest45')) = 1 and mog.dropped_items('zztest45') -> 0 ->> 'name' = 'Yuzu', mog.dropped_items('zztest45'));

    r := public.mog_editor_apply(ed, 'Deleted', 'GM', pg_temp.item45('ITEM-0009', null));
    c2 := (r -> 'data' ->> 'changeId')::bigint;
    v_ok := jsonb_array_length(mog.dropped_items('zztest45')) = 2;
    r := public.mog_editor_undo(ed, c2, 'GM');
    v_ok := v_ok and (r ->> 'ok')::boolean;
    r := public.mog_editor_apply(ed, 'Renamed', 'GM', pg_temp.item45('ITEM-0009', '{"name": "Yuzu tea"}'));
    perform pg_temp.chk('a delete undone, then the item renamed: its old name isn''t deleted either',
      v_ok and (r ->> 'ok')::boolean and jsonb_array_length(mog.dropped_items('zztest45')) = 1, mog.dropped_items('zztest45'));

    -- HQ takes an item off, as an LTO's Roll back does.
    r := public.mog_hq_apply(tok, jsonb_build_array(jsonb_build_object('slug', 'zztest45', 'label', 'Rolled back', 'ops', pg_temp.item45('ITEM-0009', null))), '[]');
    perform pg_temp.chk('an item HQ took off isn''t one the store deleted',
      (r ->> 'ok')::boolean and not exists (select 1 from mog.items where slug = 'zztest45' and item_id = 'ITEM-0009')
        and jsonb_array_length(mog.dropped_items('zztest45')) = 1, mog.dropped_items('zztest45'));

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke45_rollback' using detail = current_setting('mog.smoke45');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke45_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke45', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept',
    not exists (select 1 from mog.stores where slug like 'zztest45%')
      and not exists (select 1 from mog.items where slug like 'zztest45%')
      and not exists (select 1 from mog.change_log where slug like 'zztest45%')
      and not exists (select 1 from mog.libraries where concept = 'zz-smoke45')
      and not exists (select 1 from mog.library_log where concept = 'zz-smoke45')
      and not exists (select 1 from mog.hq_users where name like 'zz smoke 45%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke45')::jsonb) with ordinality as e(c, n)
 order by e.n;
