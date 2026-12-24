-- =====================================================================
-- MOG schema v47 — smoke test (run AFTER schema_v47.sql)
-- =====================================================================
-- HQ audit 2026-12-24, P1 6 and 7, on three test stores of a concept no other
-- store has ('zz-smoke47'), its two libraries and an LTO. Checks:
--   * a store renames a vendor: a remembered name follows; with none, an HQ
--     name is remembered under the new one (a library's or a running LTO's,
--     no other); one that says what HQ says is dropped; Undo puts names,
--     items, places and counts back; a save about something else, or a name
--     that can't be remembered, changes nothing about that store's save;
--   * mog_hq_apply's action `vendor`: rename (libraries, LTO, a store's own
--     rename, what the others call it), merge (no vendor twice on an item)
--     and remove; refused, with nothing written, on an older LTO, a taken
--     name, a name that is gone, an item HQ hadn't loaded, a main vendor in an
--     LTO, a store of another concept.
--
-- Rolls itself back, as smoke_v25 on do: every write happens inside one
-- inner block that ends by raising 'mog_smoke47_rollback', which undoes all
-- of it; the results ride out in that error's detail.
-- Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke47', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke47',
    (current_setting('mog.smoke47')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- What HQ remembers: "a:Sysco>Sysco Foods", by the store's last letter.
create or replace function pg_temp.links47(p_slug text default 'zztest47%') returns text language sql as $$
  select coalesce(string_agg(right(k.slug, 1) || ':' || k.hq_name || '>' || k.vendor, ' ' order by k.slug, k.hq_name collate "C"), '')
    from mog.hq_vendor_links k where k.slug like p_slug;
$$;
-- One rename in Manage.
create or replace function pg_temp.ren47(p_ed text, p_from text, p_to text) returns jsonb language sql as $$
  select public.mog_editor_apply(p_ed, 'Renamed vendor "' || p_from || '" to "' || p_to || '"', 'GM',
    jsonb_build_array(jsonb_build_object('rename', 'vendors', 'from', p_from, 'to', p_to)));
$$;
-- A library as HQ sends it, one vendor name in place of another.
create or replace function pg_temp.put47(p_side text, p_from text, p_to text) returns jsonb language sql as $$
  select jsonb_build_object('concept', 'zz-smoke47', 'side', p_side, 'version', l.version, 'label', 'smoke',
           'items', mog.lto_swap_vendor((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'vendor', i.vendor, 'backups', to_jsonb(i.backups)) order by i.ord)
                                           from mog.library_items i where i.concept = l.concept and i.side = l.side), p_from, p_to))
    from mog.libraries l where l.concept = 'zz-smoke47' and l.side = p_side;
$$;
-- "Lime=Sysco/B&T Salt=B&T/" for a library, an LTO's items or a store's.
create or replace function pg_temp.lib47(p_side text) returns text language sql as $$
  select string_agg(i.name || '=' || i.vendor || '/' || array_to_string(i.backups, ','), ' ' order by i.ord) from mog.library_items i where i.concept = 'zz-smoke47' and i.side = p_side;
$$;
create or replace function pg_temp.lto47() returns text language sql as $$
  select l.version || ' ' || l.status || ' ' || (select string_agg((i ->> 'name') || '=' || (i ->> 'vendor') || '/' || array_to_string(mog.json_text_array(i -> 'backups'), ','), ' ' order by n)
           from jsonb_array_elements(l.items) with ordinality e(i, n)) from mog.ltos l where l.id = 'lto_zzsmoke47';
$$;
-- One save of a vendor name; p_ltos null sends the LTO at its version.
create or replace function pg_temp.act47(p_tok text, p_how text, p_from text, p_to text, p_libs jsonb, p_changes jsonb default '[]', p_ltos jsonb default null) returns jsonb language sql as $$
  select public.mog_hq_apply(p_token => p_tok, p_changes => p_changes, p_links => '[]', p_libraries => p_libs,
    p_lto => jsonb_build_object('action', 'vendor', 'how', p_how, 'concept', 'zz-smoke47', 'from', p_from, 'to', p_to,
      'ltos', coalesce(p_ltos, (select jsonb_build_array(jsonb_build_object('id', l.id, 'version', l.version)) from mog.ltos l where l.id = 'lto_zzsmoke47'))));
$$;

do $$
declare
  tok   text;     -- HQ's session
  ed    text;     -- Manage's, at zztest47a
  boh   jsonb := jsonb_build_object('concept', 'leid', 'side', 'BOH', 'site', 'ZZ Smoke 47a', 'slug', 'zztest47a',
                                    'abbr', 'ZZ47A', 'timeZone', 'America/New_York', 'address', '1 Test St',
                                    'pin', '61471', 'gmEmail', '', 'isTest', true);
  vend  jsonb := '{"t": "vendors", "before": null, "after": {"mults": [1,0,0,1,0,0,0], "cutoff": "16:00"}}';
  va    jsonb;
  r     jsonb;
  t0    jsonb;
  s0    text;
  c1    bigint;
  c2    bigint;
  v_ok  boolean;
  v_out text;
begin
  if exists (select 1 from mog.stores where slug like 'zztest47%') or exists (select 1 from mog.hq_users where name like 'zz smoke 47%')
     or exists (select 1 from mog.libraries where concept = 'zz-smoke47') or exists (select 1 from mog.library_log where concept = 'zz-smoke47')
     or exists (select 1 from mog.ltos where concept = 'zz-smoke47') then
    raise exception 'smoke_v47: a zztest47 store, a zz smoke 47 HQ person, its library or LTO already exists; this file never keeps one, so look before running';
  end if;

  begin
    insert into mog.hq_users (name, roles) values ('zz smoke 47', '{hq}');
    tok := mog.hq_new_session('zz smoke 47') -> 'data' ->> 'token';
    v_ok := (public.mog_hq_stores(tok, 'create', boh) ->> 'ok')::boolean
        and (public.mog_hq_stores(tok, 'create', boh || '{"site": "ZZ Smoke 47b", "slug": "zztest47b", "abbr": "ZZ47B", "pin": "61472"}') ->> 'ok')::boolean
        and (public.mog_hq_stores(tok, 'create', boh || '{"site": "ZZ Smoke 47c", "slug": "zztest47c", "abbr": "ZZ47C", "pin": "61473"}') ->> 'ok')::boolean
        and (public.mog_hq_stores(tok, 'create', boh || '{"site": "ZZ Smoke 47x", "slug": "zztest47x", "abbr": "ZZ47X", "pin": "61474"}') ->> 'ok')::boolean;
    update mog.stores set concept = 'zz-smoke47' where slug in ('zztest47a', 'zztest47b', 'zztest47c');
    ed := public.mog_editor_login('zztest47a', '61471') -> 'data' ->> 'token';
    -- Store a: Sysco, B&T, Zed, Own. b: Sysco Foods, B&T. c: Sysco. x (another concept): Sysco.
    select jsonb_agg(x.op) into va from (
      select vend || jsonb_build_object('key', n) || jsonb_build_object('after', (vend -> 'after') || jsonb_build_object('name', n)) as op from unnest('{Sysco,B&T,Zed,Own}'::text[]) n
      union all select '{"t":"areas","key":"Walk-in","before":null,"after":{"name":"Walk-in","ord":10}}'
      union all select '{"t":"items","key":"ITEM-0001","before":null,"after":{"id":"ITEM-0001","name":"Lime","primaryVendor":"Sysco","pack":"CS","par":3,"active":true,"useMult":true,"notes":"","sku":"","category":"","eligible":["Sysco","B&T"],"seq":1}}'
      union all select '{"t":"pickRows","key":"x","before":null,"after":{"vendor":"Sysco","id":"ITEM-0001","area":"Walk-in","shelfOrder":10,"seq":1}}'
      union all select '{"t":"pickRows","key":"y","before":null,"after":{"vendor":"B&T","id":"ITEM-0001","area":"Walk-in","shelfOrder":10,"seq":2}}') x;
    r := public.mog_hq_apply(p_token => tok, p_links => '[]', p_changes => jsonb_build_array(jsonb_build_object('slug', 'zztest47a', 'label', 'x', 'ops', va),
           jsonb_build_object('slug', 'zztest47b', 'label', 'x', 'ops', jsonb_build_array(jsonb_set(vend, '{after,name}', '"Sysco Foods"'), jsonb_set(vend, '{after,name}', '"B&T"'))),
           jsonb_build_object('slug', 'zztest47c', 'label', 'x', 'ops', jsonb_build_array(jsonb_set(vend, '{after,name}', '"Sysco"'))),
           jsonb_build_object('slug', 'zztest47x', 'label', 'x', 'ops', jsonb_build_array(jsonb_set(vend, '{after,name}', '"Sysco"')))),
           p_libraries => '[{"concept": "zz-smoke47", "side": "BOH", "version": 0, "items": [{"name": "Lime", "vendor": "Sysco", "backups": ["B&T", "US Foods"]}, {"name": "Salt", "vendor": "B&T", "backups": ["Sysco"]}]},
                            {"concept": "zz-smoke47", "side": "FOH", "version": 0, "items": [{"name": "Cups", "vendor": "Sysco"}]}]');
    v_ok := v_ok and (r ->> 'ok')::boolean;
    insert into mog.ltos (id, concept, name, items, created_by) values ('lto_zzsmoke47', 'zz-smoke47', 'ZZ Mango',
      '[{"name": "Mango", "vendor": "Sysco", "backups": ["B&T"], "pack": "CS"}, {"name": "Boba", "vendor": "Zed", "backups": []}]', 'HQ · zz smoke 47');
    insert into mog.store_state (slug, cycle_date, day_of_week) values ('zztest47a', current_date, 'Mon') on conflict (slug) do update set cycle_date = excluded.cycle_date;
    insert into mog.counts (slug, cycle_date, vendor, item_id, on_hand) values ('zztest47a', current_date, 'Sysco', 'ITEM-0001', 2);
    perform pg_temp.chk('setup: four stores, two libraries, an LTO, nothing remembered', v_ok and ed is not null and pg_temp.links47() = '', r);
    perform pg_temp.chk('privileges: HQ''s read and save stay open to the public key, the new helpers don''t; HQ''s read sends the schema''s number',
      has_function_privilege('anon', 'public.mog_hq_apply(text, jsonb, jsonb, jsonb, jsonb, jsonb)', 'execute') and has_function_privilege('anon', 'public.mog_hq_data(text)', 'execute')
        and not has_function_privilege('anon', 'mog.lto_swap_vendor(jsonb, text, text)', 'execute') and not has_function_privilege('anon', 'mog.hq_name_used(text, text)', 'execute')
        and not has_function_privilege('anon', 'mog.hq_links_follow(text, text, text)', 'execute') and not has_function_privilege('anon', 'mog.lto_vendor_before(jsonb, jsonb)', 'execute')
        and not has_function_privilege('anon', 'mog.lto_vendor_after(jsonb)', 'execute') and not has_function_privilege('anon', 'mog.editor_apply_ops(text, jsonb)', 'execute')
        and (public.mog_hq_data(tok) -> 'data' ->> 'schema')::int >= 47, null);

    -- ---- A store renames a vendor ----
    t0 := mog.tables_json('zztest47a');
    r := pg_temp.ren47(ed, 'Sysco', 'Sysco DC');
    c1 := (r -> 'data' ->> 'changeId')::bigint;
    perform pg_temp.chk('a rename with nothing remembered: HQ''s name is remembered under the new one', (r ->> 'ok')::boolean and pg_temp.links47() = 'a:Sysco>Sysco DC', to_jsonb(pg_temp.links47()));
    perform pg_temp.chk('the store''s answer and its change log are as before',
      (select array_agg(k order by k) = '{catalogVersion,changeId}' from jsonb_object_keys(r -> 'data') k)
        and (select l.label = 'Renamed vendor "Sysco" to "Sysco DC"' and l.ops = '[{"rename": "vendors", "from": "Sysco", "to": "Sysco DC"}]' from mog.change_log l where l.id = c1), r);
    r := pg_temp.ren47(ed, 'Sysco DC', 'SDC');
    c2 := (r -> 'data' ->> 'changeId')::bigint;
    perform pg_temp.chk('a rename with a remembered name: it follows, and nothing is added', (r ->> 'ok')::boolean and pg_temp.links47() = 'a:Sysco>SDC', to_jsonb(pg_temp.links47()));
    r := public.mog_editor_undo(ed, c2, 'GM');
    perform pg_temp.chk('its Undo: the remembered name goes back too', (r ->> 'ok')::boolean and pg_temp.links47() = 'a:Sysco>Sysco DC', to_jsonb(pg_temp.links47()));
    r := public.mog_editor_undo(ed, c1, 'GM');
    perform pg_temp.chk('the first one''s Undo: the store says what HQ says, so nothing is remembered; its items, places and counts are back',
      (r ->> 'ok')::boolean and pg_temp.links47() = '' and mog.tables_json('zztest47a') = t0
        and (select vendor = 'Sysco' and on_hand = 2 from mog.counts where slug = 'zztest47a'), to_jsonb(pg_temp.links47()));
    r := pg_temp.ren47(ed, 'Own', 'Our own');
    v_ok := (r ->> 'ok')::boolean and pg_temp.links47() = '';
    r := pg_temp.ren47(ed, 'Sysco', 'SYSCO');
    perform pg_temp.chk('a vendor HQ has no name for, and other capitals alone: nothing is remembered', v_ok and (r ->> 'ok')::boolean and pg_temp.links47() = '', to_jsonb(pg_temp.links47()));
    r := pg_temp.ren47(ed, 'SYSCO', 'Sysco');
    r := pg_temp.ren47(ed, 'Zed', 'Zed Farms');
    v_ok := pg_temp.links47() = 'a:Zed>Zed Farms';
    r := pg_temp.ren47(ed, 'Zed Farms', 'Zed');
    v_ok := v_ok and pg_temp.links47() = '';
    update mog.ltos set status = 'ended' where id = 'lto_zzsmoke47';
    r := pg_temp.ren47(ed, 'Zed', 'Zed Farms');
    perform pg_temp.chk('a name only an LTO has counts while the LTO runs, not after', v_ok and (r ->> 'ok')::boolean and pg_temp.links47() = '', to_jsonb(pg_temp.links47()));
    update mog.ltos set status = 'running' where id = 'lto_zzsmoke47';
    r := pg_temp.ren47(ed, 'Zed Farms', 'Zed');
    insert into mog.hq_vendor_links (slug, hq_name, vendor) values ('zztest47a', 'US Foods', 'B&T') on conflict do nothing;
    r := pg_temp.ren47(ed, 'B&T', 'US Foods');
    c1 := (r -> 'data' ->> 'changeId')::bigint;
    perform pg_temp.chk('a rename onto the name HQ remembers it by: that one is dropped, and HQ''s other name for it is remembered',
      (r ->> 'ok')::boolean and pg_temp.links47() = 'a:B&T>US Foods', to_jsonb(pg_temp.links47()));
    r := public.mog_editor_undo(ed, c1, 'GM');
    perform pg_temp.chk('and its Undo puts both back', (r ->> 'ok')::boolean and pg_temp.links47() = 'a:US Foods>B&T', to_jsonb(pg_temp.links47()));
    insert into mog.hq_vendor_links (slug, hq_name, vendor) values ('zztest47a', 'Sysco', 'Our own') on conflict do nothing;
    r := pg_temp.ren47(ed, 'Sysco', 'Sysco DC');
    perform pg_temp.chk('an HQ name remembered for another vendor there stays as it is', (r ->> 'ok')::boolean and pg_temp.links47() = 'a:Sysco>Our own a:US Foods>B&T', to_jsonb(pg_temp.links47()));
    r := pg_temp.ren47(ed, 'Sysco DC', 'Sysco');
    s0 := pg_temp.links47();
    r := public.mog_editor_apply(ed, 'Par', 'GM', jsonb_build_array(jsonb_build_object('t', 'items', 'before', mog.editor_current('zztest47a', 'items', '{"id": "ITEM-0001"}'),
           'after', mog.editor_current('zztest47a', 'items', '{"id": "ITEM-0001"}') || '{"par": 9}')));
    perform pg_temp.chk('a save about something else leaves what HQ remembers alone', (r ->> 'ok')::boolean and pg_temp.links47() = s0
      and (select par = 9 from mog.items where slug = 'zztest47a'), r);
    perform mog.hq_links_follow('zztest47c', 'Sysco', 'Not there');
    perform pg_temp.chk('a name that can''t be remembered raises nothing', pg_temp.links47() = s0, to_jsonb(pg_temp.links47()));

    -- ---- HQ renames a vendor: refused, nothing written ----
    r := public.mog_hq_apply(p_token => tok, p_changes => '[]', p_links => '[{"slug": "zztest47a", "hqName": "Sysco", "vendor": null}, {"slug": "zztest47a", "hqName": "US Foods", "vendor": null}, {"slug": "zztest47b", "hqName": "Sysco", "vendor": "Sysco Foods"}]');
    s0 := pg_temp.lib47('BOH') || pg_temp.lib47('FOH') || pg_temp.lto47() || pg_temp.links47() || mog.tables_json('zztest47a');
    va := jsonb_build_array(pg_temp.put47('BOH', 'Sysco', 'Sysco Inc'), pg_temp.put47('FOH', 'Sysco', 'Sysco Inc'));
    perform pg_temp.chk('a rename of no kind, to nothing, to itself, to a name of 101 characters, or merged into its own capitals: refused',
      pg_temp.act47(tok, 'swap', 'Sysco', 'X', va) ->> 'error' like 'REJECTED: a vendor name is renamed%'
        and pg_temp.act47(tok, 'rename', 'Sysco', null, va) ->> 'error' like 'REJECTED: a vendor name becomes%' and pg_temp.act47(tok, 'rename', 'Sysco', 'Sysco', va) ->> 'error' like 'REJECTED: a vendor name becomes%'
        and pg_temp.act47(tok, 'rename', 'Sysco', repeat('x', 101), va) ->> 'error' like 'REJECTED: a vendor name becomes%' and pg_temp.act47(tok, 'merge', 'Sysco', 'SYSCO', va) ->> 'error' like 'REJECTED: a vendor name becomes%'
        and pg_temp.act47(tok, 'remove', 'Sysco', 'X', va) ->> 'error' like 'REJECTED: a vendor name becomes%', null);
    r := pg_temp.act47(tok, 'rename', 'Sysco', 'Sysco Inc', va, '[{"slug": "zztest47x", "label": "x", "ops": [{"rename": "vendors", "from": "Sysco", "to": "Sysco Inc"}]}]');
    perform pg_temp.chk('a rename at a store of another concept: refused', r ->> 'error' = 'REJECTED: zztest47x isn''t a zz-smoke47 store', r);
    r := pg_temp.act47(tok, 'rename', 'Sysco', 'Sysco Inc', va, '[]', '[{"id": "lto_zzsmoke47", "version": 0}]');
    v_ok := r ->> 'error' = 'CONFLICT' and r ->> 'detail' = 'LTO "ZZ Mango" was sent or changed since HQ loaded it';
    r := pg_temp.act47(tok, 'rename', 'Sysco', 'Sysco Inc', va, '[]', '[]');
    perform pg_temp.chk('an LTO at an older version, or one HQ hadn''t loaded: CONFLICT', v_ok and r ->> 'error' = 'CONFLICT' and r ->> 'detail' like 'LTO "ZZ Mango"%', r);
    r := pg_temp.act47(tok, 'rename', 'Sysco', 'Sysco Inc', va, '[]', '[{"id": "lto_zzsmoke47", "version": 1}, {"id": "lto_zznotthere", "version": 1}]');
    perform pg_temp.chk('an LTO that isn''t there: CONFLICT', r ->> 'detail' = 'an LTO with "Sysco" isn''t there any more', r);
    r := pg_temp.act47(tok, 'rename', 'Sysco', 'b&t', va);
    v_ok := r ->> 'detail' = '"b&t" is one of HQ''s vendor names now';
    r := pg_temp.act47(tok, 'rename', 'Nobody', 'Somebody', '[]', '[]', '[]');
    perform pg_temp.chk('a name that is taken by now, or gone: CONFLICT', v_ok and r ->> 'detail' = '"Nobody" isn''t one of HQ''s vendor names any more', r);
    r := pg_temp.act47(tok, 'rename', 'Sysco', 'Sysco Inc', jsonb_build_array(va -> 0));
    perform pg_temp.chk('a library that keeps the old name, not sent: CONFLICT', r ->> 'detail' = 'a library has "Sysco" on an item HQ hadn''t loaded', r);
    perform pg_temp.chk('and none of those wrote anything', pg_temp.lib47('BOH') || pg_temp.lib47('FOH') || pg_temp.lto47() || pg_temp.links47() || mog.tables_json('zztest47a') = s0, null);

    -- ---- Saved ----
    r := pg_temp.act47(tok, 'rename', 'Sysco', 'Sysco Inc', va, '[{"slug": "zztest47a", "label": "Renamed vendor \"Sysco\" to \"Sysco Inc\"", "ops": [{"rename": "vendors", "from": "Sysco", "to": "Sysco Inc"}]}]');
    c1 := (r -> 'data' -> 'changes' -> 0 ->> 'changeId')::bigint;
    perform pg_temp.chk('HQ renames: both libraries and the LTO, main vendor and backup',
      (r ->> 'ok')::boolean and pg_temp.lib47('BOH') = 'Lime=Sysco Inc/B&T,US Foods Salt=B&T/Sysco Inc' and pg_temp.lib47('FOH') = 'Cups=Sysco Inc/'
        and pg_temp.lto47() = '2 running Mango=Sysco Inc/B&T Boba=Zed/', to_jsonb(pg_temp.lib47('BOH') || ' ' || pg_temp.lto47()));
    perform pg_temp.chk('an LTO keeps the rest of an item, and an item without the name as it was sent',
      (select l.items -> 0 ->> 'pack' = 'CS' and l.items -> 1 = '{"name": "Boba", "vendor": "Zed", "backups": []}' and l.status_at is null from mog.ltos l where l.id = 'lto_zzsmoke47'), null);
    perform pg_temp.chk('the ticked store has the new name, in its own change; the others keep theirs, remembered under HQ''s new name',
      (select primary_vendor = 'Sysco Inc' from mog.items where slug = 'zztest47a') and (select by_name = 'HQ · zz smoke 47' from mog.change_log where id = c1)
        and pg_temp.links47() = 'b:Sysco Inc>Sysco Foods c:Sysco Inc>Sysco', to_jsonb(pg_temp.links47()));
    perform pg_temp.chk('a store of another concept isn''t touched', (select string_agg(name, ',') = 'Sysco' from mog.vendors where slug = 'zztest47x') and pg_temp.links47('zztest47x') = '', null);
    r := public.mog_editor_undo(ed, c1, 'GM');
    perform pg_temp.chk('the store undoes its rename: HQ remembers what it calls it', (r ->> 'ok')::boolean
      and pg_temp.links47() = 'a:Sysco Inc>Sysco b:Sysco Inc>Sysco Foods c:Sysco Inc>Sysco', to_jsonb(pg_temp.links47()));

    -- ---- Merged ----
    r := pg_temp.act47(tok, 'merge', 'Sysco Inc', 'B&T', jsonb_build_array(pg_temp.put47('BOH', 'Sysco Inc', 'B&T'), pg_temp.put47('FOH', 'Sysco Inc', 'B&T')));
    perform pg_temp.chk('merged: no item has the vendor twice, in a library or the LTO',
      (r ->> 'ok')::boolean and pg_temp.lib47('BOH') = 'Lime=B&T/US Foods Salt=B&T/' and pg_temp.lto47() = '3 running Mango=B&T/ Boba=Zed/', to_jsonb(pg_temp.lib47('BOH') || ' ' || pg_temp.lto47()));
    perform pg_temp.chk('merged: remembered only where the store has no vendor of that name; the stores keep their vendors',
      pg_temp.links47() = 'c:B&T>Sysco' and (select string_agg(name, ',' order by name collate "C") = 'B&T,Our own,Sysco,Zed' from mog.vendors where slug = 'zztest47a'), to_jsonb(pg_temp.links47()));

    -- ---- Removed ----
    r := pg_temp.act47(tok, 'remove', 'Zed', null, '[]');
    v_ok := r ->> 'error' = 'REJECTED: "Zed" is a main vendor in LTO "ZZ Mango"';
    r := pg_temp.act47(tok, 'remove', 'B&T', null, '[]', '[]', '[]');
    perform pg_temp.chk('removed while it is a main vendor: refused, nothing written', v_ok and not (r ->> 'ok')::boolean and pg_temp.links47() = 'c:B&T>Sysco', r);
    insert into mog.hq_vendor_links (slug, hq_name, vendor) values ('zztest47b', 'US Foods', 'Sysco Foods') on conflict do nothing;
    update mog.ltos set items = '[{"name": "Mango", "vendor": "B&T", "backups": ["us foods", "Zed"]}]' where id = 'lto_zzsmoke47';
    r := pg_temp.act47(tok, 'remove', 'US Foods', null, jsonb_build_array(pg_temp.put47('BOH', 'US Foods', null)));
    perform pg_temp.chk('removed: off the backups, and what was remembered under it goes; the store keeps its vendor',
      (r ->> 'ok')::boolean and pg_temp.lib47('BOH') = 'Lime=B&T/ Salt=B&T/' and pg_temp.lto47() = '4 running Mango=B&T/Zed' and pg_temp.links47() = 'c:B&T>Sysco'
        and exists (select 1 from mog.vendors where slug = 'zztest47b' and name = 'Sysco Foods'), to_jsonb(pg_temp.lib47('BOH') || ' ' || pg_temp.lto47() || ' ' || pg_temp.links47()));

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke47_rollback' using detail = current_setting('mog.smoke47');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke47_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke47', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept',
    not exists (select 1 from mog.stores where slug like 'zztest47%') and not exists (select 1 from mog.libraries where concept = 'zz-smoke47')
      and not exists (select 1 from mog.library_log where concept = 'zz-smoke47') and not exists (select 1 from mog.ltos where concept = 'zz-smoke47')
      and not exists (select 1 from mog.hq_vendor_links where slug like 'zztest47%') and not exists (select 1 from mog.hq_users where name like 'zz smoke 47%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke47')::jsonb) with ordinality as e(c, n)
 order by e.n;
