-- =====================================================================
-- MOG on Supabase — schema v46   (run AFTER schema.sql and v2 to v45)
-- =====================================================================
-- HQ audit 2026-12-24, P1 10 and 14 (docs/MOG_HQ_Audit_2026_12_24.md): a
-- library item that is renamed stays the same item, and HQ can show and put
-- back what a library held before.
--
--   * mog.library_items gets `id` (a default, so every row there gets one) and
--     `was`, the names the item had before.
--   * mog.library_put knows an item sent with its id. One without an id (an HQ
--     page opened before this file) is matched by name, as before; else it's
--     new. A new name (not only other capitals) puts the old one in `was`,
--     worked out from the stored row: what a page sends as `was` is ignored. A
--     name some item has now is in nobody's `was`.
--       - An id this library doesn't have now is looked up in its own log, so
--         an item that a restored list brings back is the same item, with its
--         older names.
--       - An id it never had (another library's, or no id at all in it) is
--         treated as new: matched by name, else given an id of its own.
--       - The same id twice in one list is refused (REJECTED).
--   * mog.library_log's lists hold `id` and `was` from now on. The older ones
--     stay as they are.
--   * mog_hq_data sends `id` and `was` with each library item.
--   * mog_hq_library_log(token, concept, side, before): a library's saves,
--     newest first, 20 at a time, each with the list before it.
--
-- Run it before HQ's page that shows History is pushed. The page before it
-- keeps working (it sends no ids), and the new one works on v45 without History.
--
-- Replaces: mog.library_put (from v12, same signature), public.mog_hq_data
-- (from v45, same signature). Adds: public.mog_hq_library_log.
--
-- Rollback: mog.library_put from schema_v12.sql and mog_hq_data from
-- schema_v45.sql, and drop function public.mog_hq_library_log(text, text, text, bigint).
-- The two columns can stay: v12's save fills them with their defaults.
-- The first run gives every library item its id; running it again changes no row.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.dropped_items(text)') is null then
    raise exception 'Run schema_v45.sql (and everything before it) first.';
  end if;
end;
$$;

alter table mog.library_items add column if not exists id uuid not null default gen_random_uuid();
alter table mog.library_items add column if not exists was text[] not null default '{}' check (array_position(was, null) is null);
create unique index if not exists library_items_id on mog.library_items (id);


-- ---------------------------------------------------------------------
-- A library's save: which item is which
-- ---------------------------------------------------------------------

-- One library saved whole, as HQ sends it:
--   { concept, side, version, label, seededFrom?, items: [{ id?, name, pack, vendor, backups, notes }] }
-- version is the one HQ loaded (0 = none yet): another one now is a
-- CONFLICT. The items are cleaned as catalogEdit.js cleanLibrary cleans
-- them (trimmed, backups without the main vendor or repeats) and refused
-- as it refuses them (no name, no main vendor, a name twice, too long).
-- id (schema v46): the item it is, whatever its name is now; see the header.
-- Raises CONFLICT: / REJECTED: for mog_hq_apply. Returns { concept, side, version }.
create or replace function mog.library_put(p_by text, p_lib jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_concept text := p_lib ->> 'concept';
  v_side    text := p_lib ->> 'side';
  v_items   jsonb := p_lib -> 'items';
  v_have    bigint;
  v_last    text;
  v_before  jsonb;
  v_new     bigint;
  v_n       integer := 0;
  it        jsonb;
  b         jsonb;
  v_name    text;
  v_vendor  text;
  v_pack    text;
  v_notes   text;
  v_back    text;
  v_backups text[];
  v_what    text;
  v_ids     text[];
  v_known   jsonb;
  v_old     jsonb;
  v_was     text[];
begin
  if jsonb_typeof(p_lib) is distinct from 'object' then
    raise exception 'REJECTED: a library must be an object';
  end if;
  if v_concept is null or v_concept !~ '^[a-z0-9-]{1,30}$' then
    raise exception 'REJECTED: no concept called %', coalesce(v_concept, '(none)');
  end if;
  if v_side is null or v_side not in ('BOH', 'FOH') then
    raise exception 'REJECTED: a library''s side is BOH or FOH';
  end if;
  if jsonb_typeof(p_lib -> 'version') is distinct from 'number' then
    raise exception 'REJECTED: the library''s version is missing';
  end if;
  if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items) > 2000 then
    raise exception 'REJECTED: a library''s items are a list of at most 2000';
  end if;

  insert into mog.libraries (concept, side) values (v_concept, v_side) on conflict do nothing;
  select l.version, l.updated_by into v_have, v_last
    from mog.libraries l where l.concept = v_concept and l.side = v_side for update;
  if v_have <> (p_lib ->> 'version')::numeric then
    raise exception 'CONFLICT: the % % library was saved since HQ loaded it (by %)', v_concept, v_side, coalesce(v_last, 'someone');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'was', to_jsonb(i.was), 'name', i.name, 'pack', i.pack, 'vendor', i.vendor,
                                               'backups', to_jsonb(i.backups), 'notes', i.notes) order by i.ord), '[]'::jsonb)
    into v_before
    from mog.library_items i where i.concept = v_concept and i.side = v_side;
  delete from mog.library_items i where i.concept = v_concept and i.side = v_side;

  -- Which item is which (schema v46): this library's rows by id, and for an id
  -- it doesn't have now, the last its log knows of it.
  v_ids := array(select x ->> 'id' from jsonb_array_elements(v_items) x where jsonb_typeof(x) = 'object' and x ->> 'id' is not null);
  if cardinality(v_ids) <> (select count(distinct u) from unnest(v_ids) u) then
    raise exception 'REJECTED: two items of the list are sent as the same one';
  end if;
  select coalesce(jsonb_object_agg(e ->> 'id', e), '{}'::jsonb) into v_known from jsonb_array_elements(v_before) e;
  if exists (select 1 from unnest(v_ids) u where not v_known ? u) then
    select coalesce(jsonb_object_agg(e ->> 'id', e order by g.id), '{}'::jsonb) || v_known into v_known
      from mog.library_log g cross join lateral jsonb_array_elements(g.items_before) e
     where g.concept = v_concept and g.side = v_side and e ->> 'id' = any (v_ids);
  end if;

  for it in select x from jsonb_array_elements(v_items) x loop
    v_n := v_n + 1;
    if jsonb_typeof(it) is distinct from 'object' then
      raise exception 'REJECTED: item % isn''t an item', v_n;
    end if;
    v_name := mog.js_trim(it ->> 'name');
    v_what := case when v_name = '' then 'Item ' || v_n else '"' || left(v_name, 60) || '"' end;
    if v_name = '' then
      raise exception 'REJECTED: Item % has no name', v_n;
    end if;
    if length(v_name) > 300 then
      raise exception 'REJECTED: % is longer than 300 characters', v_what;
    end if;
    if exists (select 1 from mog.library_items i
                where i.concept = v_concept and i.side = v_side and lower(i.name) = lower(v_name)) then
      raise exception 'REJECTED: % is in the library twice', v_what;
    end if;
    v_vendor := mog.js_trim(it ->> 'vendor');
    if v_vendor = '' then
      raise exception 'REJECTED: % has no main vendor', v_what;
    end if;
    if length(v_vendor) > 100 then
      raise exception 'REJECTED: %''s main vendor is longer than 100 characters', v_what;
    end if;
    v_backups := '{}';
    if jsonb_typeof(it -> 'backups') = 'array' then
      for b in select y from jsonb_array_elements(it -> 'backups') y loop
        v_back := case when jsonb_typeof(b) = 'string' then mog.js_trim(b #>> '{}') else '' end;
        if v_back = '' or lower(v_back) = lower(v_vendor)
           or exists (select 1 from unnest(v_backups) u where lower(u) = lower(v_back)) then
          continue;
        end if;
        if length(v_back) > 100 then
          raise exception 'REJECTED: %''s backup vendor "%" is longer than 100 characters', v_what, left(v_back, 40);
        end if;
        v_backups := v_backups || v_back;
      end loop;
    end if;
    if cardinality(v_backups) > 20 then
      raise exception 'REJECTED: % has more than 20 backup vendors', v_what;
    end if;
    v_pack := mog.js_trim(it ->> 'pack');
    v_notes := mog.js_trim(it ->> 'notes');
    if length(v_pack) > 300 then
      raise exception 'REJECTED: %''s pack is longer than 300 characters', v_what;
    end if;
    if length(v_notes) > 1000 then
      raise exception 'REJECTED: %''s notes are longer than 1000 characters', v_what;
    end if;
    v_old := v_known -> (it ->> 'id');
    if v_old is null then
      -- By name, unless the item of that name was sent too, under its id.
      select e into v_old from jsonb_array_elements(v_before) e
       where lower(e ->> 'name') = lower(v_name) and not (e ->> 'id' = any (v_ids));
    end if;
    v_was := array(select jsonb_array_elements_text(v_old -> 'was'));
    if lower(v_old ->> 'name') <> lower(v_name) then
      v_was := v_was || (v_old ->> 'name');
    end if;
    insert into mog.library_items (id, was, concept, side, ord, name, pack, vendor, backups, notes)
    values (coalesce((v_old ->> 'id')::uuid, gen_random_uuid()), v_was, v_concept, v_side, v_n, v_name, v_pack, v_vendor, v_backups, v_notes);
  end loop;
  -- An older name leads to one item: never one that has another item's name
  -- now, nor two items that both had it (one of them brought back).
  update mog.library_items i set was = array(
      select w from unnest(i.was) with ordinality u(w, n)
       where not exists (select 1 from mog.library_items o
                          where o.concept = v_concept and o.side = v_side
                            and (lower(o.name) = lower(w) or (o.ord < i.ord and exists (select 1 from unnest(o.was) z where lower(z) = lower(w)))))
       order by n)
   where i.concept = v_concept and i.side = v_side and i.was <> '{}';

  update mog.libraries l
     set version = l.version + 1, updated_at = now(), updated_by = p_by,
         seeded_from = case when p_lib ? 'seededFrom'
                            then nullif(left(mog.js_trim(p_lib ->> 'seededFrom'), 100), '') else l.seeded_from end
   where l.concept = v_concept and l.side = v_side
  returning l.version into v_new;
  insert into mog.library_log (concept, side, by_name, label, version, items_before)
  values (v_concept, v_side, p_by,
          left(coalesce(nullif(mog.js_trim(p_lib ->> 'label'), ''), 'Saved the library'), 300), v_new, v_before);
  return jsonb_build_object('concept', v_concept, 'side', v_side, 'version', v_new);
end;
$$;


-- v12's read, plus every LTO with the stores it went to; v26 HQ → Stores'
-- fields; v40 who last edited each store; v46 each library item's id and older names.
create or replace function public.mog_hq_data(p_token text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_name text := mog.hq_session(p_token);
begin
  if v_name is null then
    return jsonb_build_object('ok', false, 'error', 'SESSION_EXPIRED');
  end if;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'name', v_name,
    -- v26: the one manager PIN: null until it's first set in HQ.
    'managerPin', (select jsonb_build_object('setAt', m.set_at, 'setBy', m.set_by,
                     'everyStore', not exists (select 1 from mog.stores s where s.master_pin_hash is distinct from m.pin_hash))
                     from mog.manager_pin m),
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'slug', s.slug, 'location', s.location, 'abbr', s.abbr, 'concept', coalesce(s.concept, ''),
               'isTest', s.is_test, 'editorDirect', s.editor_direct, 'side', s.side,
               'tables', case when s.editor_direct then mog.tables_json(s.slug) end)
             -- v26: what HQ → Stores shows
             || jsonb_build_object(
               'timeZone', coalesce(nullif(s.time_zone, ''), 'America/New_York'), 'address', s.address,
               'createdAt', s.created_at, 'createdBy', s.created_by, 'pinSetAt', s.pin_set_at, 'pinSetBy', s.pin_set_by,
               'editedAt', s.edited_at, 'editedBy', s.edited_by,
               'hasPin', s.pin_hash is not null, 'phoneDirect', s.phone_direct, 'closeDirect', s.close_direct,
               'recipients', (select count(*) from mog.recipients r where r.slug = s.slug and r.active and r.email <> ''),
               'managerPin', m.pin_hash is not null and s.master_pin_hash is not distinct from m.pin_hash)
             -- v45: what the store deleted
             || jsonb_build_object('dropped', mog.dropped_items(s.slug))
             order by coalesce(s.concept, ''), s.is_test, s.location, s.slug)
        from mog.stores s left join mog.manager_pin m on true), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('slug', l.slug, 'hqName', l.hq_name, 'vendor', l.vendor) order by l.hq_name, l.slug)
        from mog.hq_vendor_links l), '[]'::jsonb),
    'libraries', coalesce((
      select jsonb_agg(jsonb_build_object(
               'concept', l.concept, 'side', l.side, 'version', l.version, 'seededFrom', l.seeded_from,
               'updatedAt', l.updated_at, 'updatedBy', l.updated_by,
               'items', coalesce((
                 select jsonb_agg(jsonb_build_object('id', i.id, 'was', to_jsonb(i.was), 'name', i.name, 'pack', i.pack, 'vendor', i.vendor,
                                                     'backups', to_jsonb(i.backups), 'notes', i.notes) order by i.ord)
                   from mog.library_items i where i.concept = l.concept and i.side = l.side), '[]'::jsonb))
             order by l.concept, l.side)
        from mog.libraries l), '[]'::jsonb),
    'ltos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'concept', l.concept, 'name', l.name, 'items', l.items, 'status', l.status,
               'version', l.version, 'createdAt', l.created_at, 'createdBy', l.created_by,
               'statusAt', l.status_at, 'statusBy', l.status_by,
               'stores', coalesce((
                 select jsonb_agg(jsonb_build_object('slug', s.slug, 'sentAt', s.sent_at, 'sentBy', s.sent_by,
                                                     'changeId', s.change_id, 'vendorsAdded', to_jsonb(s.vendors_added),
                                                     'backupsAdded', s.backups_added) order by s.sent_at, s.slug)
                   from mog.lto_stores s where s.lto_id = l.id), '[]'::jsonb))
             order by l.created_at desc, l.id)
        from mog.ltos l), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'at', c.at, 'by', c.by_name, 'label', c.label,
                                          'undoneBy', c.undone_by) order by c.id desc)
        from (select * from mog.change_log x where x.by_name like 'HQ · %' order by x.id desc limit 50) c), '[]'::jsonb)));
end;
$$;


-- ---------------------------------------------------------------------
-- A library's saves (HQ → Libraries → History)
-- ---------------------------------------------------------------------

-- Newest first, 20 at a time (p_before: the id of the last one shown): who
-- saved when, the label, the version the save made and the list before it. The
-- list after a save is the one before the next.
create or replace function public.mog_hq_library_log(p_token text, p_concept text, p_side text, p_before bigint default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if mog.hq_session(p_token) is null then
    return jsonb_build_object('ok', false, 'error', 'SESSION_EXPIRED');
  end if;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('saves', coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'at', g.at, 'by', g.by_name, 'label', g.label, 'version', g.version,
                                        'before', g.items_before) order by g.id desc)
      from (select * from mog.library_log x
             where x.concept = p_concept and x.side = p_side and (p_before is null or x.id < p_before)
             order by x.id desc limit 20) g), '[]'::jsonb)));
end;
$$;


-- ---------------------------------------------------------------------
-- Privileges: lock the internals; open exactly the entry points below.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.mog_hq_data(text)',
    'public.mog_hq_library_log(text, text, text, bigint)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
