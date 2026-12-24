-- =====================================================================
-- MOG schema v46 — smoke test (run AFTER schema_v46.sql)
-- =====================================================================
-- HQ audit 2026-12-24, P1 10 and 14, on libraries of a concept no store has
-- ('zz-smoke46'). Checks:
--   * every library item has an id, and the new read is open, its helpers not;
--   * a renamed item sent with its id is the same item and keeps the names it
--     had; other capitals alone aren't a rename; what a page sends as `was`
--     is ignored; a name some item has now is in nobody's `was`;
--   * an item sent without an id, as an older HQ page does, is matched by
--     name, unless the item of that name is there under its id;
--   * another library's id, or no uuid at all: a new item. The same id twice:
--     refused, nothing written;
--   * an item a restored list brings back has its id and older names again,
--     and an older name never leads to two items;
--   * mog_hq_library_log: newest first, 20 at a time, each with the list
--     before it, one library at a time, for an HQ sign-in only.
--
-- Rolls itself back, as smoke_v25 on do: every write happens inside one
-- inner block that ends by raising 'mog_smoke46_rollback', which undoes all
-- of it; the results ride out in that error's detail.
-- Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke46', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke46',
    (current_setting('mog.smoke46')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- The BOH library as "name<older names>" in its order, and an item's id by name.
create or replace function pg_temp.lib46() returns text language sql as $$
  select coalesce(string_agg(i.name || '<' || array_to_string(i.was, ',') || '>', ' ' order by i.ord), '')
    from mog.library_items i where i.concept = 'zz-smoke46' and i.side = 'BOH';
$$;
create or replace function pg_temp.id46(p_name text) returns text language sql as $$
  select i.id::text from mog.library_items i where i.concept = 'zz-smoke46' and i.side = 'BOH' and i.name = p_name;
$$;
-- One save of a list, at the version the library has now.
create or replace function pg_temp.save46(p_tok text, p_side text, p_items jsonb) returns jsonb language sql as $$
  select public.mog_hq_apply(p_token => p_tok, p_changes => '[]', p_links => '[]', p_libraries => jsonb_build_array(jsonb_build_object(
    'concept', 'zz-smoke46', 'side', p_side, 'label', 'smoke', 'items', p_items,
    'version', coalesce((select l.version from mog.libraries l where l.concept = 'zz-smoke46' and l.side = p_side), 0))));
$$;

do $$
declare
  tok   text;
  r     jsonb;
  s1    jsonb;
  s2    jsonb;
  lime  text;
  salt  text;
  foh   text;
  keep  text;
  v_ok  boolean;
  v_out text;
begin
  if exists (select 1 from mog.hq_users where name like 'zz smoke 46%') or exists (select 1 from mog.libraries where concept = 'zz-smoke46')
     or exists (select 1 from mog.library_log where concept = 'zz-smoke46') then
    raise exception 'smoke_v46: a zz smoke 46 HQ person or its library already exists; this file never keeps one, so look before running';
  end if;

  begin
    insert into mog.hq_users (name, roles) values ('zz smoke 46', '{hq}');
    tok := mog.hq_new_session('zz smoke 46') -> 'data' ->> 'token';
    r := pg_temp.save46(tok, 'BOH', '[{"name": "Lime", "vendor": "Sysco"}, {"name": "Salt", "vendor": "B&T"}, {"name": "Mint", "vendor": "Sysco"}]');
    v_ok := (r ->> 'ok')::boolean;
    r := pg_temp.save46(tok, 'FOH', '[{"name": "Cups", "vendor": "Sysco"}]');
    r := pg_temp.save46(tok, 'FOH', '[{"name": "Cups", "vendor": "Sysco"}]');   -- so its log holds the id too
    lime := pg_temp.id46('Lime'); salt := pg_temp.id46('Salt');
    select i.id::text into foh from mog.library_items i where i.concept = 'zz-smoke46' and i.side = 'FOH';
    perform pg_temp.chk('setup: two libraries, every item with an id of its own',
      v_ok and (r ->> 'ok')::boolean and not exists (select 1 from mog.library_items i where i.id is null)
        and (select count(distinct i.id) = 4 from mog.library_items i where i.concept = 'zz-smoke46'), r);
    perform pg_temp.chk('privileges: the new read is open to the public key, the save''s helper and the tables aren''t',
      has_function_privilege('anon', 'public.mog_hq_library_log(text, text, text, bigint)', 'execute')
        and has_function_privilege('anon', 'public.mog_hq_data(text)', 'execute')
        and not has_function_privilege('anon', 'mog.library_put(text, jsonb)', 'execute')
        and not has_table_privilege('anon', 'mog.library_log', 'select') and not has_table_privilege('anon', 'mog.library_items', 'select'), null);

    -- ---- A rename ----
    r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('id', lime, 'name', 'Limes', 'vendor', 'Sysco', 'was', '["Made up"]'::jsonb),
           jsonb_build_object('id', salt, 'name', 'SALT', 'vendor', 'B&T'), '{"name": "Mint", "vendor": "Sysco"}'::jsonb));
    perform pg_temp.chk('a renamed item sent with its id is the same item, its old name kept; not what the page sends as old names',
      (r ->> 'ok')::boolean and pg_temp.id46('Limes') = lime and pg_temp.lib46() like 'Limes<Lime> %', to_jsonb(pg_temp.lib46()));
    perform pg_temp.chk('other capitals alone aren''t an older name', pg_temp.lib46() = 'Limes<Lime> SALT<> Mint<>' and pg_temp.id46('SALT') = salt, to_jsonb(pg_temp.lib46()));
    r := public.mog_hq_data(tok);
    select l -> 'items' -> 0 into s1 from jsonb_array_elements(r -> 'data' -> 'libraries') l where l ->> 'concept' = 'zz-smoke46' and l ->> 'side' = 'BOH';
    perform pg_temp.chk('HQ''s read sends each item''s id and older names', s1 ->> 'id' = lime and s1 -> 'was' = '["Lime"]' and s1 ->> 'name' = 'Limes', s1);

    -- ---- Without ids, as an HQ page opened before v46 sends a list ----
    r := pg_temp.save46(tok, 'BOH', '[{"name": "limes", "vendor": "B&T"}, {"name": "Salt", "vendor": "B&T"}, {"name": "Mint tea", "vendor": "Sysco"}]');
    perform pg_temp.chk('without ids, an item is matched by its name in any capitals and keeps its older names; another name is a new item',
      (r ->> 'ok')::boolean and pg_temp.lib46() = 'limes<Lime> Salt<> Mint tea<>' and pg_temp.id46('limes') = lime and pg_temp.id46('Salt') = salt, to_jsonb(pg_temp.lib46()));

    -- ---- Whose name is it now ----
    r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('id', lime, 'name', 'Key limes', 'vendor', 'Sysco'),
           '{"name": "limes", "vendor": "Sysco"}'::jsonb, jsonb_build_object('id', salt, 'name', 'Salt', 'vendor', 'B&T')));
    perform pg_temp.chk('a new item takes the name of one renamed in the same save: two items, and that name is nobody''s older name',
      (r ->> 'ok')::boolean and pg_temp.lib46() = 'Key limes<Lime> limes<> Salt<>' and pg_temp.id46('Key limes') = lime and pg_temp.id46('limes') <> lime, to_jsonb(pg_temp.lib46()));
    keep := pg_temp.id46('limes');
    r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('id', lime, 'name', 'limes', 'vendor', 'Sysco'),
           jsonb_build_object('id', keep, 'name', 'Key limes', 'vendor', 'Sysco'), jsonb_build_object('id', salt, 'name', 'Salt', 'vendor', 'B&T')));
    perform pg_temp.chk('two items that swap names keep their ids, and neither name is an older one',
      (r ->> 'ok')::boolean and pg_temp.lib46() = 'limes<Lime> Key limes<> Salt<>' and pg_temp.id46('limes') = lime and pg_temp.id46('Key limes') = keep, to_jsonb(pg_temp.lib46()));

    -- ---- Ids that aren't this list's ----
    s1 := to_jsonb(pg_temp.lib46());
    r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('id', lime, 'name', 'A', 'vendor', 'Sysco'), jsonb_build_object('id', lime, 'name', 'B', 'vendor', 'Sysco')));
    perform pg_temp.chk('the same id twice: refused, nothing written', r ->> 'error' = 'REJECTED: two items of the list are sent as the same one' and to_jsonb(pg_temp.lib46()) = s1, r);
    r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('id', foh, 'name', 'Cups', 'vendor', 'Sysco'), '{"id": "no uuid", "name": "Ice", "vendor": "Sysco"}'::jsonb,
           jsonb_build_object('id', foh || 'x', 'name', 'Salt', 'vendor', 'B&T')));
    perform pg_temp.chk('an id of another library, or none at all: matched by name, else a new item with an id of its own',
      (r ->> 'ok')::boolean and pg_temp.lib46() = 'Cups<> Ice<> Salt<>' and pg_temp.id46('Cups') <> foh and pg_temp.id46('Salt') = salt
        and exists (select 1 from mog.library_items i where i.side = 'FOH' and i.id::text = foh and i.concept = 'zz-smoke46'), r);

    -- ---- A list put back ----
    r := pg_temp.save46(tok, 'BOH', '[{"name": "Lime", "vendor": "Sysco"}]');
    r := pg_temp.save46(tok, 'BOH', '[{"name": "Lemon", "vendor": "Sysco"}]');
    r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('id', lime, 'name', 'Key limes', 'vendor', 'Sysco'), '{"name": "Lemon", "vendor": "Sysco"}'::jsonb));
    perform pg_temp.chk('an item brought back by its id is that item again, with the names it had',
      (r ->> 'ok')::boolean and pg_temp.id46('Key limes') = lime and pg_temp.lib46() = 'Key limes<Lime,limes> Lemon<>', to_jsonb(pg_temp.lib46()));
    r := pg_temp.save46(tok, 'BOH', '[{"name": "Lime", "vendor": "Sysco"}]');
    r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('id', pg_temp.id46('Lime'), 'name', 'Citrus', 'vendor', 'Sysco')));
    r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('id', pg_temp.id46('Citrus'), 'name', 'Citrus', 'vendor', 'Sysco'),
           jsonb_build_object('id', lime, 'name', 'Key limes', 'vendor', 'Sysco')));
    perform pg_temp.chk('an older name two items had leads to one of them only', pg_temp.lib46() = 'Citrus<Lime> Key limes<limes>', to_jsonb(pg_temp.lib46()));

    -- ---- The saves ----
    for n in 1..13 loop
      r := pg_temp.save46(tok, 'BOH', jsonb_build_array(jsonb_build_object('name', 'N' || n, 'vendor', 'Sysco')));
    end loop;
    s1 := public.mog_hq_library_log(tok, 'zz-smoke46', 'BOH') -> 'data' -> 'saves';
    s2 := public.mog_hq_library_log(tok, 'zz-smoke46', 'BOH', (s1 -> 19 ->> 'id')::bigint) -> 'data' -> 'saves';
    perform pg_temp.chk('History: newest first, 20 at a time, each with the version it made; the next 20 go on from there',
      jsonb_array_length(s1) = 20 and (select version = (s1 -> 0 ->> 'version')::bigint from mog.libraries where concept = 'zz-smoke46' and side = 'BOH')
        and (s1 -> 19 ->> 'version')::int = (s1 -> 0 ->> 'version')::int - 19 and (s2 -> 0 ->> 'version')::int = (s1 -> 19 ->> 'version')::int - 1
        and s2 -> (jsonb_array_length(s2) - 1) ->> 'version' = '1',
      jsonb_build_array(jsonb_array_length(s1), jsonb_array_length(s2), s1 -> 19 -> 'version'));
    perform pg_temp.chk('History: who, when, the label, and the list before that save with its ids',
      s1 -> 0 ->> 'by' = 'HQ · zz smoke 46' and s1 -> 0 ->> 'label' = 'smoke' and (s1 -> 0 ->> 'at')::timestamptz is not null
        and s1 -> 0 -> 'before' -> 0 ->> 'name' = 'N12' and length(s1 -> 0 -> 'before' -> 0 ->> 'id') = 36
        and s2 -> (jsonb_array_length(s2) - 1) -> 'before' = '[]', s1 -> 0);
    r := public.mog_hq_library_log(tok, 'zz-smoke46', 'FOH');
    perform pg_temp.chk('History: one library''s only', jsonb_array_length(r -> 'data' -> 'saves') = 2, r);
    r := public.mog_hq_library_log('nobody', 'zz-smoke46', 'BOH');
    perform pg_temp.chk('History: no sign-in, no answer', r = '{"ok": false, "error": "SESSION_EXPIRED"}', r);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke46_rollback' using detail = current_setting('mog.smoke46');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke46_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke46', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept',
    not exists (select 1 from mog.libraries where concept = 'zz-smoke46')
      and not exists (select 1 from mog.library_items where concept = 'zz-smoke46')
      and not exists (select 1 from mog.library_log where concept = 'zz-smoke46')
      and not exists (select 1 from mog.hq_users where name like 'zz smoke 46%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke46')::jsonb) with ordinality as e(c, n)
 order by e.n;
