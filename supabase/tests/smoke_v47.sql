-- =====================================================================
-- MOG schema v47 — smoke test (run AFTER schema_v47.sql)
-- =====================================================================
-- HQ audit 2026-12-24, P1 6, 7, 17 and 18, on three test stores of a concept no other
-- store has ('zz-smoke47'), its two libraries and an LTO. Checks:
--   * a store renames a vendor: a remembered name follows; with none, an HQ
--     name is remembered under the new one (a library's or a running LTO's,
--     no other); one that says what HQ says is dropped; Undo puts names,
--     items, places and counts back; a save about something else, or a name
--     that can't be remembered, changes nothing about that store's save;
--     one remembered by itself goes when the store has a vendor of HQ's name
--     again, one picked in HQ stays; what an LTO added there follows;
--   * mog_hq_apply's action `vendor`: rename (libraries, LTO, a store's own
--     rename, what the others call it), merge (no vendor twice on an item)
--     and remove; refused, with nothing written, on an older LTO, a taken
--     name, a name that is gone, an item HQ hadn't loaded, a main vendor in an
--     LTO, a store of another concept;
--   * a store's time zone: a name nobody knows and a change to another date
--     refused, a change on the same date saved, the phones' catalog with it;
--   * a store archived: refused with something of Happy Supply open; then no
--     close, recap, Sunday email, alert or sign-in, its sessions gone, no
--     pair, not in Happy Supply's lists, no save from HQ but its LTO's; and
--     brought back after some days it goes on from today;
--   * an LTO edited, archived and back; an older version is a CONFLICT.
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

-- What the night would do at a store, and what it would alert about.
create or replace function pg_temp.due47(p_at timestamptz) returns text language sql as $$
  select coalesce(string_agg(d ->> 'step', ' ' order by d ->> 'step'), '') from jsonb_array_elements(mog.night_due(p_at)) d where d ->> 'slug' = 'zztest47b';
$$;
create or replace function pg_temp.prob47(p_at timestamptz) returns text language sql as $$
  select coalesce(string_agg(d ->> 'kind', ' ' order by d ->> 'kind'), '') from jsonb_array_elements(mog.night_problems(p_at)) d where d ->> 'slug' = 'zztest47b';
$$;
-- One action on the second LTO, at the version p_v (null: the one it has).
create or replace function pg_temp.do47(p_tok text, p_act text, p_more jsonb default '{}', p_changes jsonb default '[]', p_v int default null) returns jsonb language sql as $$
  select public.mog_hq_apply(p_token => p_tok, p_changes => p_changes, p_links => '[]', p_lto => jsonb_build_object('action', p_act, 'id', 'lto_zzsmoke47b',
    'version', coalesce(p_v, (select l.version from mog.ltos l where l.id = 'lto_zzsmoke47b')::int)) || p_more);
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
  z_ok  text;     -- a zone on the same date as New York right now, and one on another
  z_no  text;
  sun   timestamptz := timestamptz '2026-12-06 13:00:00+00';   -- Sunday 8:00 AM New York
  today date := (now() at time zone 'America/New_York')::date;
  ph    text;     -- the phone's session at zztest47b
  v_loc text;
  v_id  bigint;
begin
  if exists (select 1 from mog.stores where slug like 'zztest47%') or exists (select 1 from mog.hq_users where name like 'zz smoke 47%')
     or exists (select 1 from mog.libraries where concept = 'zz-smoke47') or exists (select 1 from mog.library_log where concept = 'zz-smoke47')
     or exists (select 1 from mog.ltos where concept = 'zz-smoke47') or exists (select 1 from mog.me_units where me_unit_id = 9000047)
     or exists (select 1 from mog.wh_locations where name = 'ZZ 47 place') then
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

    -- ---- Remembered by itself, it gives way; what an LTO added there follows ----
    delete from mog.hq_vendor_links where slug = 'zztest47a';
    r := pg_temp.ren47(ed, 'Sysco', 'Sysco OLD');
    v_out := pg_temp.links47();
    r := public.mog_editor_apply(ed, 'Added', 'GM', jsonb_build_array(jsonb_set(vend, '{after,name}', '"Sysco"')));
    v_out := v_out || ' / ' || pg_temp.links47();
    r := public.mog_editor_apply(ed, 'Removed', 'GM', jsonb_build_array(jsonb_build_object('t', 'vendors', 'before', mog.editor_current('zztest47a', 'vendors', '{"name": "Sysco"}'), 'after', null)));
    r := pg_temp.ren47(ed, 'Sysco OLD', 'Sysco');
    v_ok := (r ->> 'ok')::boolean;
    perform pg_temp.chk('a store renames its Sysco, then adds a Sysco: HQ no longer remembers the one put aside', v_ok and v_out = 'a:Sysco>Sysco OLD / ', to_jsonb(v_out));
    insert into mog.hq_vendor_links (slug, hq_name, vendor) values ('zztest47a', 'Sysco', 'Sysco');
    r := pg_temp.ren47(ed, 'Sysco', 'Sysco OLD');
    v_out := pg_temp.links47();
    r := pg_temp.ren47(ed, 'Our own', 'Sysco');
    v_out := v_out || ' / ' || pg_temp.links47();
    r := pg_temp.ren47(ed, 'Sysco', 'Our own');
    delete from mog.hq_vendor_links where slug = 'zztest47a';
    r := pg_temp.ren47(ed, 'Sysco OLD', 'Sysco');
    perform pg_temp.chk('the same when HQ had it under its own name, and when another vendor gets that name', (r ->> 'ok')::boolean and v_out = 'a:Sysco>Sysco OLD / ', to_jsonb(v_out));
    insert into mog.hq_vendor_links (slug, hq_name, vendor) values ('zztest47a', 'Sysco', 'Our own');
    r := pg_temp.ren47(ed, 'Sysco', 'Sysco DC');
    r := public.mog_editor_apply(ed, 'Added', 'GM', jsonb_build_array(jsonb_set(vend, '{after,name}', '"Sysco"')));
    v_out := pg_temp.links47();
    r := public.mog_editor_apply(ed, 'Removed', 'GM', jsonb_build_array(jsonb_build_object('t', 'vendors', 'before', mog.editor_current('zztest47a', 'vendors', '{"name": "Sysco"}'), 'after', null)));
    r := pg_temp.ren47(ed, 'Sysco DC', 'Sysco');
    perform pg_temp.chk('one picked in HQ stays when the store adds a vendor of HQ''s name', (r ->> 'ok')::boolean and v_out = 'a:Sysco>Our own' and pg_temp.links47() = v_out, to_jsonb(v_out));
    delete from mog.hq_vendor_links where slug = 'zztest47a';
    insert into mog.hq_vendor_links (slug, hq_name, vendor) values ('zztest47a', 'Nobody', 'Our own');
    r := pg_temp.ren47(ed, 'Our own', 'Nobody');
    r := public.mog_editor_undo(ed, (r -> 'data' ->> 'changeId')::bigint, 'GM');
    perform pg_temp.chk('a remembered name no list uses is there again after a rename onto it and its Undo', (r ->> 'ok')::boolean and pg_temp.links47() = 'a:Nobody>Our own', to_jsonb(pg_temp.links47()));
    insert into mog.lto_stores (lto_id, slug, sent_by, vendors_added, backups_added)
      values ('lto_zzsmoke47', 'zztest47a', 'HQ · zz smoke 47', '{Zed,Own}', '[{"id": "ITEM-0001", "name": "Lime", "vendors": ["B&T", "Zed"]}, {"id": "ITEM-0002", "vendors": ["B&T"]}]');
    r := pg_temp.ren47(ed, 'Zed', 'Zed Farms');
    c1 := (r -> 'data' ->> 'changeId')::bigint;
    v_ok := (select vendors_added = '{Zed Farms,Own}' and backups_added = '[{"id": "ITEM-0001", "name": "Lime", "vendors": ["B&T", "Zed Farms"]}, {"id": "ITEM-0002", "vendors": ["B&T"]}]'
               from mog.lto_stores where lto_id = 'lto_zzsmoke47' and slug = 'zztest47a');
    r := public.mog_editor_undo(ed, c1, 'GM');
    perform pg_temp.chk('a vendor or a backup an LTO added is renamed: its roll back finds it under the new name, and after the Undo under the old one',
      v_ok and (r ->> 'ok')::boolean and (select vendors_added = '{Zed,Own}' and backups_added -> 0 -> 'vendors' = '["B&T", "Zed"]' from mog.lto_stores where lto_id = 'lto_zzsmoke47' and slug = 'zztest47a'), r);
    delete from mog.lto_stores where lto_id = 'lto_zzsmoke47';
    delete from mog.hq_vendor_links where slug = 'zztest47a';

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
    perform pg_temp.chk('what HQ picked for a store stays picked; what a store simply had gives way to a vendor of the new name',
      (select string_agg(right(k.slug, 1) || ' ' || k.gives_way, ', ' order by k.slug) = 'b false, c true' from mog.hq_vendor_links k where k.slug like 'zztest47%'), null);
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

    -- ---- A store's time zone (17) ----
    select z into z_ok from unnest('{America/Chicago,America/Halifax}'::text[]) z where (now() at time zone z)::date = today limit 1;
    select z into z_no from unnest('{Pacific/Kiritimati,Etc/GMT+12}'::text[]) z where (now() at time zone z)::date <> today limit 1;
    r := public.mog_hq_stores(tok, 'edit', '{"slug": "zztest47x", "timeZone": "America/Ballston"}');
    v_ok := r ->> 'error' = 'REJECTED: America/Ballston isn''t a time zone';
    r := public.mog_hq_stores(tok, 'edit', '{"slug": "zztest47x", "timeZone": ""}');
    v_ok := v_ok and r ->> 'error' = 'REJECTED: (none) isn''t a time zone';
    r := public.mog_hq_stores(tok, 'edit', jsonb_build_object('slug', 'zztest47x', 'timeZone', z_no, 'address', '2 Test St'));
    perform pg_temp.chk('time zone: a name nobody knows, and one on another date right now, are refused; nothing of that save is written',
      v_ok and r ->> 'error' like 'REJECTED: it''s another date there right now%Try again during the day'
        and (select time_zone = 'America/New_York' and address = '1 Test St' from mog.stores where slug = 'zztest47x'), r);
    r := public.mog_hq_stores(tok, 'edit', jsonb_build_object('slug', 'zztest47x', 'timeZone', z_ok));
    v_ok := (r ->> 'ok')::boolean and r -> 'data' -> 'changed' = '["zone"]' and not (r -> 'data' ->> 'web')::boolean
      and (select time_zone = z_ok from mog.stores where slug = 'zztest47x') and (select payload ->> 'timeZone' = z_ok from mog.catalog where slug = 'zztest47x')
      and mog.night_local('zztest47x', now()) = now() at time zone z_ok;
    r := public.mog_hq_stores(tok, 'edit', jsonb_build_object('slug', 'zztest47x', 'timeZone', z_ok));
    v_ok := v_ok and r -> 'data' -> 'changed' = '[]';
    r := public.mog_hq_stores(tok, 'edit', '{"slug": "zztest47x", "address": "3 Test St"}');
    perform pg_temp.chk('time zone: one on the same date is saved, for the phones and the night too; saved again, or left out, it isn''t a change',
      v_ok and r -> 'data' -> 'changed' = '["address"]' and (select time_zone = z_ok from mog.stores where slug = 'zztest47x'), r);

    -- ---- A store archived (17) ----
    update mog.stores set is_test = false, location = 'ZZ Leid''s 47 BOH', unscanned_on = true where slug = 'zztest47b';
    update mog.stores set is_test = false, location = 'ZZ Leid''s 47 FOH', side = 'FOH' where slug = 'zztest47c';
    v_loc := 'ZZ Leid''s 47 BOH';
    update mog.store_state set cycle_date = today - 3, recap_due = today - 4, emergency_override = true, todays_log = '[1]' where slug = 'zztest47b';
    insert into mog.recipients (slug, pos, name, email, active, gm) values ('zztest47b', 1, 'GM', 'zz47b@example.com', true, true);
    insert into mog.me_units (me_unit_id, slug) values (9000047, 'zztest47b');
    insert into mog.me_invoices (me_order_id, me_unit_id, vendor, vendor_key, invoice_date, updated_at)
      values ('zz47-b', 9000047, 'ZZ47', mog.vendor_key('ZZ47'), date '2026-12-01', sun - interval '14 hours');
    insert into mog.counts (slug, cycle_date, vendor, item_id, on_hand) values ('zztest47b', today - 3, 'B&T', 'ITEM-0009', 2);
    insert into mog.vendors (slug, name, mults) values ('zztest47b', 'ZZ47 Only here', '{0,0,0,0,0,0,0}');
    insert into mog.wh_products (name) values ('ZZ 47 product') returning id into v_id;
    insert into mog.items (slug, item_id, name, active, seq, wh_product) values ('zztest47b', 'ITEM-0009', 'ZZ Routed', true, 1, v_id);
    ph := public.mog_login('zztest47b', '61472') -> 'data' ->> 'token';
    ed := public.mog_editor_login('zztest47b', '61472') -> 'data' ->> 'token';
    insert into mog.sr_signins (code_hash, slug, name, made_at, expires_at) values (mog.sha256_hex('zz47code'), 'zztest47b', 'ZZ', now(), now() + interval '60 seconds');
    v_ok := (public.mog_snapshot(ph) ->> 'ok')::boolean and (public.mog_editor_get(ed) ->> 'ok')::boolean and mog.store_sibling('zztest47b') = 'zztest47c'
      and pg_temp.due47(now()) = 'close recap' and pg_temp.prob47(now()) like 'close%' and pg_temp.due47(sun) like '%unscanned%'
      and exists (select 1 from jsonb_array_elements(mog.wh_state('x') -> 'stores') s where s ->> 'slug' = 'zztest47b')
      and mog.wh_state('x') -> 'vendorNames' ? 'ZZ47 Only here' and mog.wh_state('x') -> 'routes' @> '[{"slug": "zztest47b"}]'
      and not exists (select 1 from jsonb_array_elements(public.mog_hq_data(tok) -> 'data' -> 'stores') s where s ->> 'slug' like 'zztest47%' and s ? 'archivedAt');
    perform pg_temp.chk('before: a real store with a close, a recap and the Sunday email due, a pair, two sessions, in every list', v_ok, to_jsonb(pg_temp.due47(now()) || ' / ' || pg_temp.due47(sun)));

    r := public.mog_hq_stores(tok, 'archive', '{"slug": "zztest47a", "confirm": "x"}');
    perform pg_temp.chk('archive: a test store is refused', r ->> 'error' like 'REJECTED: % is a test store%', r);
    insert into mog.wh_locations (name, held_by, held_store) values ('ZZ 47 place', 'ZZ 47 holder', 'zztest47b') returning id into v_id;
    r := public.mog_hq_stores(tok, 'archivePreview', '{"slug": "zztest47b"}');
    v_ok := r ->> 'error' like 'REJECTED: the Happy Supply place ZZ 47 place is held at ' || v_loc || '%';
    update mog.wh_locations set held_store = null where id = v_id;
    insert into mog.wh_orders (number, slug, vendor, cycle_date, status, held_at) values ('ZZ47-1', 'zztest47b', 'x', today - 9, 'sent', null), ('ZZ47-2', 'zztest47b', 'x', today - 8, 'shipped', null),
      ('ZZ47-3', 'zztest47b', 'x', today - 7, 'ordered', v_id), ('ZZ47-4', 'zztest47b', 'x', today - 6, 'cancelled', null);
    r := public.mog_hq_stores(tok, 'archive', jsonb_build_object('slug', 'zztest47b', 'confirm', v_loc));
    v_ok := v_ok and r ->> 'error' = 'REJECTED: ' || v_loc || ' has a Happy Supply order that isn''t finished (ZZ47-1, ZZ47-2): receive or cancel it first';
    update mog.wh_orders set status = 'received' where number in ('ZZ47-1', 'ZZ47-2');
    r := public.mog_hq_stores(tok, 'archivePreview', '{"slug": "zztest47b"}');
    perform pg_temp.chk('archive: refused with a place held there, an order open or a delivery not checked in, each named',
      v_ok and r ->> 'error' = 'REJECTED: ' || v_loc || ' has a delivery that isn''t checked in (ZZ47-3): check it in first', r);
    update mog.wh_orders set status = 'received' where number = 'ZZ47-3';
    r := public.mog_hq_stores(tok, 'archivePreview', '{"slug": "zztest47b"}');
    v_ok := (r ->> 'ok')::boolean and r -> 'data' = jsonb_build_object('slug', 'zztest47b', 'location', v_loc, 'archived', false, 'pairWas', 'ZZ Leid''s 47 FOH');
    r := public.mog_hq_stores(tok, 'archive', '{"slug": "zztest47b", "confirm": "zztest47b"}');
    perform pg_temp.chk('archive: the look before it, and another name typed, write nothing',
      v_ok and r ->> 'error' = 'REJECTED: type ' || v_loc || ' to archive it' and (select archived_at is null from mog.stores where slug = 'zztest47b')
        and (public.mog_snapshot(ph) ->> 'ok')::boolean, r);
    s0 := (select to_jsonb(s)::text || mog.tables_json(s.slug)::text || (select to_jsonb(t)::text from mog.store_state t where t.slug = s.slug) || (select count(*) from mog.counts c where c.slug = s.slug)
             from mog.stores s where s.slug = 'zztest47b');
    r := public.mog_hq_stores(tok, 'archive', jsonb_build_object('slug', 'zztest47b', 'confirm', ' zz  leid' || chr(8217) || 's 47 boh '));
    perform pg_temp.chk('archived with its name typed, other capitals, spaces and apostrophe; nothing else of it changed',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'archived')::boolean and r -> 'data' ->> 'pairWas' = 'ZZ Leid''s 47 FOH' and (select archived_at is not null and archived_by = 'zz smoke 47' from mog.stores where slug = 'zztest47b')
        and s0 = (select to_jsonb(s) || '{"archived_at": null, "archived_by": null}' || '{}' from mog.stores s where s.slug = 'zztest47b')::text || mog.tables_json('zztest47b')::text
          || (select to_jsonb(t)::text from mog.store_state t where t.slug = 'zztest47b') || (select count(*) from mog.counts c where c.slug = 'zztest47b'), r);
    r := public.mog_hq_stores(tok, 'archive', jsonb_build_object('slug', 'zztest47b', 'confirm', v_loc));
    perform pg_temp.chk('archived twice: refused, by whom it was', r ->> 'error' = 'REJECTED: ' || v_loc || ' is archived already (by zz smoke 47)', r);

    perform pg_temp.chk('archived: the night has no close, recap or Sunday email for it, and nothing to alert about',
      pg_temp.due47(now()) = '' and pg_temp.prob47(now()) = '' and pg_temp.due47(sun) = '', to_jsonb(pg_temp.due47(now()) || ' / ' || pg_temp.prob47(now()) || ' / ' || pg_temp.due47(sun)));
    update mog.store_state set recap_tries = 3 where slug = 'zztest47b';
    v_ok := pg_temp.prob47(now()) = '';
    update mog.me_invoices set updated_at = sun - interval '3 days' where me_order_id = 'zz47-b';
    v_ok := v_ok and pg_temp.prob47(sun) = '';
    insert into mog.unscanned_runs (slug, sunday, tries, state) values ('zztest47b', '2026-12-06', 3, 'gave_up');
    v_ok := v_ok and pg_temp.prob47(sun) = '';
    update mog.stores set archived_at = null where slug = 'zztest47b';
    v_out := pg_temp.prob47(sun);
    update mog.unscanned_runs set state = null, tries = 0 where slug = 'zztest47b';
    v_out := v_out || ' / ' || pg_temp.prob47(sun);
    update mog.stores set archived_at = now() where slug = 'zztest47b';
    update mog.store_state set recap_tries = 0 where slug = 'zztest47b';
    update mog.me_invoices set updated_at = sun - interval '14 hours' where me_order_id = 'zz47-b';
    perform pg_temp.chk('archived: no alert about a recap or a Sunday email that gave up, or old invoices; in use, each of them alerts',
      v_ok and v_out = 'recap unscanned / feed recap', to_jsonb(v_out));
    r := mog.night_recap_claim('zztest47b', now());
    v_ok := r = '{"due": false}';
    r := mog.unscanned_claim('zztest47b', sun);
    v_ok := v_ok and r ->> 'reason' = 'not a store this email covers';
    r := mog.night_close('zztest47b', today - 3, today, to_char(today, 'Dy'), '[]', now(), 1);
    perform pg_temp.chk('archived: a claim or a close already on its way does nothing', v_ok and r ->> 'error' = 'NOT_CLOSE_DIRECT'
      and (select cycle_date = today - 3 from mog.store_state where slug = 'zztest47b'), r);

    v_ok := public.mog_snapshot(ph) ->> 'error' = 'SESSION_EXPIRED' and public.mog_editor_get(ed) ->> 'error' = 'SESSION_EXPIRED';
    perform pg_temp.chk('archived: the sessions on its phones and in Manage are over', v_ok, null);
    v_ok := public.mog_login('zztest47b', '61472') = '{"ok": false, "error": "Unknown store"}' and public.mog_editor_login('zztest47b', '61472') = '{"ok": false, "error": "Unknown store"}'
      and public.mog_login('zztest47b', '000') ->> 'error' = 'Unknown store';
    r := public.mog_sr_signin('zztest47b', 'zz47code');
    v_ok := v_ok and r ->> 'error' = 'Unknown store';
    insert into mog.sr_stores (slug, sr_store, dept) values ('zztest47b', 'zz_smoke47', 'boh');
    r := public.mog_sr_signin_new(mog.sr_signin_new_key(), 'zztest47b', 'ZZ');
    perform pg_temp.chk('archived: no sign-in, by PIN, in Manage or through Store Reports, and no wrong-PIN count',
      v_ok and r ->> 'error' = 'UNKNOWN_STORE' and (select fail_count = 0 from mog.stores where slug = 'zztest47b') and not exists (select 1 from mog.sessions where slug = 'zztest47b'), r);
    perform pg_temp.chk('archived: it is nobody''s other side, and has none', mog.store_sibling('zztest47c') is null and mog.store_sibling('zztest47b') is null, null);
    t0 := mog.wh_state('x');
    perform pg_temp.chk('archived: Happy Supply''s stores, routes and vendor names are without it, the others are there',
      not exists (select 1 from jsonb_array_elements(t0 -> 'stores') s where s ->> 'slug' = 'zztest47b') and exists (select 1 from jsonb_array_elements(t0 -> 'stores') s where s ->> 'slug' = 'zztest47c')
        and not t0 -> 'vendorNames' ? 'ZZ47 Only here' and not t0 -> 'routes' @> '[{"slug": "zztest47b"}]', null);
    select s into t0 from jsonb_array_elements(public.mog_hq_data(tok) -> 'data' -> 'stores') s where s ->> 'slug' = 'zztest47b';
    perform pg_temp.chk('archived: HQ still reads it, with when and by whom, and its items', t0 ->> 'archivedBy' = 'zz smoke 47' and t0 ? 'archivedAt' and jsonb_array_length(t0 -> 'tables' -> 'items') = 1, null);
    r := public.mog_hq_stores(tok, 'edit', '{"slug": "zztest47b", "address": "9 Test St"}');
    v_ok := r ->> 'error' = 'REJECTED: ' || v_loc || ' is archived: bring it back first';
    r := public.mog_hq_apply(p_token => tok, p_links => '[]', p_changes => jsonb_build_array(jsonb_build_object('slug', 'zztest47b', 'label', 'x', 'ops', jsonb_build_array(jsonb_set(vend, '{after,name}', '"New"')))));
    perform pg_temp.chk('archived: HQ can''t edit it or save to it', v_ok and r ->> 'error' = 'REJECTED: ' || v_loc || ' is archived: bring it back on the Stores page first', r);
    r := public.mog_hq_stores(tok, 'managerPin', '{"pin": "86414747"}');
    perform pg_temp.chk('archived: the manager PIN is still set there', (r ->> 'ok')::boolean
      and (select s.master_pin_hash = m.pin_hash from mog.stores s, mog.manager_pin m where s.slug = 'zztest47b')
      and (public.mog_hq_data(tok) -> 'data' -> 'managerPin' ->> 'everyStore')::boolean, null);

    -- ---- An LTO edited and archived (18), one of its stores archived ----
    update mog.stores set archived_at = null, unscanned_on = false where slug = 'zztest47b';
    va := '[{"name": "ZZ Mango", "pack": "CS", "vendor": "B&T", "backups": [], "notes": ""}]';
    r := public.mog_hq_apply(p_token => tok, p_links => '[]', p_changes => '[{"slug": "zztest47a", "label": "x", "ops": [{"t": "items", "key": "ITEM-0047", "before": null, "after": {"id": "ITEM-0047", "name": "ZZ Mango", "primaryVendor": "B&T", "pack": "CS", "par": null, "active": true, "useMult": true, "notes": "", "sku": "", "category": "", "eligible": ["B&T"], "seq": 47, "lto": "lto_zzsmoke47b"}}]}]',
      p_lto => jsonb_build_object('action', 'send', 'id', 'lto_zzsmoke47b', 'concept', 'zz-smoke47', 'name', 'ZZ Two', 'items', va,
        'stores', '[{"slug": "zztest47a", "vendorsAdded": ["Sent"], "backupsAdded": []}, {"slug": "zztest47b", "vendorsAdded": [], "backupsAdded": []}]'::jsonb));
    v_ok := (r ->> 'ok')::boolean;
    update mog.stores set archived_at = now() where slug = 'zztest47b';
    s0 := (select to_jsonb(l)::text from mog.ltos l where l.id = 'lto_zzsmoke47b') || mog.tables_json('zztest47a')::text;
    t0 := jsonb_build_object('name', 'ZZ Two B', 'items', (va || '[{"name": "Boba", "pack": "", "vendor": "Zed", "backups": [], "notes": ""}]'), 'stores', '[{"slug": "zztest47a", "vendorsAdded": ["Edited"], "backupsAdded": [{"id": "ITEM-0001", "vendors": ["Zed"]}]}]'::jsonb);
    r := pg_temp.do47(tok, 'edit', t0, '[{"slug": "zztest47a", "label": "x", "ops": [{"t": "items", "key": "ITEM-0047", "before": {"pack": "CS"}, "after": {"pack": "EA"}}]}]', 0);
    v_ok := v_ok and r ->> 'error' = 'CONFLICT' and r ->> 'detail' = 'LTO "ZZ Two" was changed since HQ loaded it (by HQ · zz smoke 47)';
    v_ok := v_ok and pg_temp.do47(tok, 'edit', t0 || '{"items": []}') ->> 'error' like 'REJECTED: an LTO''s items are a list of 1 to 200'
      and pg_temp.do47(tok, 'edit', t0 || '{"name": " "}') ->> 'error' like 'REJECTED: an LTO needs a name%' and pg_temp.do47(tok, 'edit', t0 || jsonb_build_object('name', repeat('x', 81))) ->> 'error' like 'REJECTED: an LTO needs a name%'
      and pg_temp.do47(tok, 'edit', t0 || '{"takenOut": "Mango"}') ->> 'error' like 'REJECTED: the names taken out of an LTO are a list%'
      and pg_temp.do47(tok, 'edit', t0 || '{"stores": [{"slug": "zztest47c"}]}') ->> 'error' = 'REJECTED: this LTO never went to zztest47c'
      and pg_temp.do47(tok, 'edit', t0, '[{"slug": "zztest47c", "label": "x", "ops": [{"t": "x"}]}]') ->> 'error' = 'REJECTED: LTO "ZZ Two" never went to zztest47c'
      and pg_temp.do47(tok, 'archive') ->> 'error' = 'REJECTED: LTO "ZZ Two" is running: end it first';
    perform pg_temp.chk('LTO edit: an older version is CONFLICT; no items, no name, a store it never went to, and archiving it while it runs are refused; nothing written',
      v_ok and s0 = (select to_jsonb(l)::text from mog.ltos l where l.id = 'lto_zzsmoke47b') || mog.tables_json('zztest47a')::text, r);
    select jsonb_build_array(jsonb_build_object('slug', x.slug, 'label', 'x', 'ops', jsonb_build_array(jsonb_build_object('t', 'items', 'key', x.id,
             'before', mog.editor_current(x.slug, 'items', jsonb_build_object('id', x.id)), 'after', mog.editor_current(x.slug, 'items', jsonb_build_object('id', x.id)) || x.to_)))) into va
      from (values ('zztest47a', 'ITEM-0047', '{"pack": "EA"}'::jsonb)) x(slug, id, to_);
    va := va || (select jsonb_build_array(jsonb_build_object('slug', 'zztest47b', 'label', 'x', 'ops', jsonb_build_array(jsonb_build_object('t', 'items', 'key', 'ITEM-0009',
             'before', mog.editor_current('zztest47b', 'items', '{"id": "ITEM-0009"}'), 'after', mog.editor_current('zztest47b', 'items', '{"id": "ITEM-0009"}') || '{"pack": "BX"}')))));
    r := pg_temp.do47(tok, 'edit', t0 || '{"takenOut": ["Old one", "Older"]}', va);
    perform pg_temp.chk('LTO edit: its name, items and version, and the change at its stores, an archived one too',
      (r ->> 'ok')::boolean and r -> 'data' -> 'lto' = '{"id": "lto_zzsmoke47b", "status": "running", "version": 2}'
        and (select l.name = 'ZZ Two B' and l.items = t0 -> 'items' and l.edited_by = 'HQ · zz smoke 47' and l.status_by is null from mog.ltos l where l.id = 'lto_zzsmoke47b')
        and (select pack = 'EA' from mog.items where slug = 'zztest47a' and item_id = 'ITEM-0047') and (select pack = 'BX' from mog.items where slug = 'zztest47b' and item_id = 'ITEM-0009'), r);
    perform pg_temp.chk('LTO edit: the vendors and backups it added are kept with what sending it added, for a roll back',
      (select vendors_added = '{Sent,Edited}' and backups_added = '[{"id": "ITEM-0001", "vendors": ["Zed"]}]' from mog.lto_stores where lto_id = 'lto_zzsmoke47b' and slug = 'zztest47a')
        and (select vendors_added = '{}' from mog.lto_stores where lto_id = 'lto_zzsmoke47b' and slug = 'zztest47b'), null);
    r := public.mog_hq_apply(p_token => tok, p_links => '[]', p_changes => '[]', p_lto => jsonb_build_object('action', 'send', 'id', 'lto_zzsmoke47c', 'concept', 'zz-smoke47', 'name', 'ZZ Three', 'items', '[]'::jsonb, 'stores', '[{"slug": "zztest47b"}]'::jsonb));
    perform pg_temp.chk('no LTO is sent to an archived store', r ->> 'error' = 'REJECTED: ' || v_loc || ' is archived: bring it back on the Stores page first', r);
    v_ok := (pg_temp.do47(tok, 'end') ->> 'ok')::boolean;
    v_ok := v_ok and pg_temp.do47(tok, 'edit', t0) ->> 'error' = 'REJECTED: LTO "ZZ Two B" is ended already'
      and pg_temp.do47(tok, 'archive', '{}', '[]', 2) ->> 'error' = 'CONFLICT'
      and pg_temp.do47(tok, 'archive', '{}', '[{"slug": "zztest47a", "ops": [{"t": "x"}]}]') ->> 'error' = 'REJECTED: archiving an LTO changes no store';
    r := pg_temp.do47(tok, 'archive');
    select l into va from jsonb_array_elements(public.mog_hq_data(tok) -> 'data' -> 'ltos') l where l ->> 'id' = 'lto_zzsmoke47b';
    v_ok := v_ok and r -> 'data' -> 'lto' = '{"id": "lto_zzsmoke47b", "status": "ended", "version": 4}' and va ->> 'archivedBy' = 'HQ · zz smoke 47' and va ? 'archivedAt' and va ? 'editedAt';
    r := pg_temp.do47(tok, 'unarchive');
    select l into va from jsonb_array_elements(public.mog_hq_data(tok) -> 'data' -> 'ltos') l where l ->> 'id' = 'lto_zzsmoke47b';
    perform pg_temp.chk('a finished LTO is archived and brought back, at its version, still ended; an ended one isn''t edited',
      v_ok and (r ->> 'ok')::boolean and not va ? 'archivedAt' and va ->> 'status' = 'ended', r);
    perform pg_temp.chk('HQ reads the names an edit took out, and not on an LTO nobody edited', va -> 'takenOut' = '["Old one", "Older"]'
      and exists (select 1 from jsonb_array_elements(public.mog_hq_data(tok) -> 'data' -> 'ltos') l where l ->> 'id' = 'lto_zzsmoke47' and not l ? 'takenOut'), va);

    -- ---- The store brought back after some days (17) ----
    r := public.mog_hq_stores(tok, 'unarchive', '{"slug": "zztest47b"}');
    perform pg_temp.chk('brought back after some days: it goes on from today, with no close or recap of the days before; the day with counts, and its pair, are named',
      (r ->> 'ok')::boolean and r -> 'data' ->> 'cycleDate' = to_char(today, 'YYYY-MM-DD') and r -> 'data' ->> 'skipped' = to_char(today - 3, 'YYYY-MM-DD')
        and r -> 'data' ->> 'pair' = 'ZZ Leid''s 47 FOH' and pg_temp.due47(now()) = '' and pg_temp.prob47(now()) = ''
        and (select cycle_date = today and day_of_week = to_char(today, 'Dy') and not emergency_override and todays_log = '[]' and recap_due is null from mog.store_state where slug = 'zztest47b')
        and not exists (select 1 from mog.order_log where slug = 'zztest47b'), r);
    perform pg_temp.chk('and the next midnight closes it', pg_temp.due47(now() + interval '24 hours') = 'close', to_jsonb(pg_temp.due47(now() + interval '24 hours')));
    r := public.mog_login('zztest47b', '61472');
    perform pg_temp.chk('and its PIN, its pair, its counts and its place in the lists are back', (r ->> 'ok')::boolean and mog.store_sibling('zztest47b') = 'zztest47c'
      and (select on_hand = 2 from mog.counts where slug = 'zztest47b' and cycle_date = today - 3) and mog.wh_state('x') -> 'vendorNames' ? 'ZZ47 Only here', to_jsonb(left(r::text, 200)));
    update mog.store_state set recap_due = today - 1, emergency_override = true, todays_log = '[1]' where slug = 'zztest47b';
    t0 := (select to_jsonb(t) from mog.store_state t where t.slug = 'zztest47b');
    r := public.mog_hq_stores(tok, 'unarchive', '{"slug": "zztest47b"}');
    v_ok := (r ->> 'ok')::boolean and not r -> 'data' ? 'skipped' and t0 = (select to_jsonb(t) from mog.store_state t where t.slug = 'zztest47b');
    r := public.mog_hq_stores(tok, 'archive', jsonb_build_object('slug', 'zztest47b', 'confirm', v_loc));
    v_ok := v_ok and (r ->> 'ok')::boolean;
    r := public.mog_hq_stores(tok, 'unarchive', '{"slug": "zztest47b"}');
    perform pg_temp.chk('brought back on the day it was archived, or pressed twice: the day it was in goes on as it was',
      v_ok and (r ->> 'ok')::boolean and t0 = (select to_jsonb(t) from mog.store_state t where t.slug = 'zztest47b') and pg_temp.due47(now()) = 'recap', r);
    perform pg_temp.chk('privileges: the sign-ins and HQ''s stores stay open to the public key, archiving isn''t',
      has_function_privilege('anon', 'public.mog_login(text, text)', 'execute') and has_function_privilege('anon', 'public.mog_editor_login(text, text)', 'execute')
        and has_function_privilege('anon', 'public.mog_sr_signin(text, text)', 'execute') and has_function_privilege('anon', 'public.mog_sr_signin_new(text, text, text)', 'execute')
        and has_function_privilege('anon', 'public.mog_hq_stores(text, text, jsonb)', 'execute') and not has_function_privilege('anon', 'mog.store_archive(text, text, text)', 'execute')
        and not has_function_privilege('anon', 'mog.store_unarchive(text, text)', 'execute') and not has_function_privilege('anon', 'mog.night_due(timestamptz)', 'execute'), null);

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
      and not exists (select 1 from mog.hq_vendor_links where slug like 'zztest47%') and not exists (select 1 from mog.hq_users where name like 'zz smoke 47%')
      and not exists (select 1 from mog.me_units where me_unit_id = 9000047) and not exists (select 1 from mog.wh_orders where number like 'ZZ47-%')
      and not exists (select 1 from mog.wh_locations where name = 'ZZ 47 place') and not exists (select 1 from mog.sr_signins where slug like 'zztest47%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke47')::jsonb) with ordinality as e(c, n)
 order by e.n;
