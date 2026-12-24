-- =====================================================================
-- MOG on Supabase — schema v45   (run AFTER schema.sql and v2 to v44)
-- =====================================================================
-- HQ audit 2026-12-24, P0 (docs/MOG_HQ_Audit_2026_12_24.md): "Set up stores
-- from it" is safe to use before a new store opens.
--
--   * mog_hq_data gives each store `dropped`: the items deleted there and not
--     there now, [{ name, at }], worked out from mog.change_log. A delete that
--     was undone isn't one, nor is the Undo of a change that had added items,
--     nor what HQ itself took off (an LTO rolled back).
--     A setup leaves them out unless the person ticks them back.
--   * mog_hq_apply takes p_library, { concept, side, version }: the library
--     the save was made from. When it was saved since, the whole save is
--     refused with LIBRARY_CHANGED; when a store in the save is of another
--     concept or side, with REJECTED. Left out, nothing is checked, as before.
--   * mog_hq_apply is one function now, its last three arguments optional: the
--     three-, four- and five-argument forms go. An HQ page opened before this
--     file calls it by name with the arguments it has, and keeps working.
--
-- Run it before HQ's page that sends p_library is pushed (that page also works
-- on v44: it leaves p_library out while the stores come without `dropped`).
--
-- Replaces: public.mog_hq_data (from v40, same signature), public.mog_hq_apply
-- (from v14; the wrappers from v12 and v14 are dropped). Adds: mog.dropped_items.
--
-- Don't run schema_v11, v12 or v14 again after this one: each puts a second
-- mog_hq_apply back, and a call by name then fits two.
-- Rollback: drop function public.mog_hq_apply(text, jsonb, jsonb, jsonb, jsonb, jsonb);
-- then run mog_hq_apply from schema_v12.sql (the three-argument one) and
-- schema_v14.sql (the other two) with their grants, and mog_hq_data from v40.
-- Running this file changes no row. Re-running is safe.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.pick_rows_astray(text)') is null then
    raise exception 'Run schema_v44.sql (and everything before it) first.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- What a store deleted
-- ---------------------------------------------------------------------

-- A store's items deleted and not there now, by name, with the last time:
-- [{ name, at }]. Undone: its delete doesn't count (undone_by). An Undo's own
-- deletes don't either (undoes): it took back items a change had added. Nor do
-- HQ's own ("HQ · name"): an LTO rolled back isn't the store's doing. An
-- item renamed isn't deleted: its row goes on under the new name.
create or replace function mog.dropped_items(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', d.name, 'at', d.at) order by lower(d.name)), '[]'::jsonb)
    from (select distinct on (lower(x.name)) x.name, x.at
            from (select btrim(o.op -> 'before' ->> 'name') as name, l.at, l.id
                    from mog.change_log l cross join lateral jsonb_array_elements(l.ops) o(op)
                   where l.slug = p_slug and l.undoes is null and l.undone_by is null
                     and coalesce(l.by_name, '') not like 'HQ · %'
                     and o.op ->> 't' = 'items' and nullif(o.op -> 'after', 'null'::jsonb) is null) x
           where x.name <> ''
             and not exists (select 1 from mog.items i where i.slug = p_slug and lower(btrim(i.name)) = lower(x.name))
           order by lower(x.name), x.id desc) d;
$$;


-- v12's read, plus every LTO with the stores it went to; v26 HQ → Stores'
-- fields; v40 who last edited each store.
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
                 select jsonb_agg(jsonb_build_object('name', i.name, 'pack', i.pack, 'vendor', i.vendor,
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
-- HQ's save: one function, the library a setup was made from checked
-- ---------------------------------------------------------------------

create or replace function public.mog_hq_apply(p_token text, p_changes jsonb, p_links jsonb, p_libraries jsonb default null,
                                                p_lto jsonb default null, p_library jsonb default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_name text := mog.hq_session(p_token);
  v_by   text;
  ch     jsonb;
  l      jsonb;
  lib    jsonb;
  v_libs jsonb := '[]'::jsonb;
  v_slug text;
  v_ops  jsonb;
  v_id   bigint;
  v_ver  bigint;
  v_out  jsonb := '[]'::jsonb;
  v_lto  jsonb;
  v_have bigint;
  v_last text;
begin
  if v_name is null then
    return jsonb_build_object('ok', false, 'error', 'SESSION_EXPIRED');
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 50 then
    return jsonb_build_object('ok', false, 'error', 'changes must be an array of at most 50 stores');
  end if;
  if p_links is not null and (jsonb_typeof(p_links) <> 'array' or jsonb_array_length(p_links) > 1000) then
    return jsonb_build_object('ok', false, 'error', 'links must be an array');
  end if;
  if p_libraries is not null and (jsonb_typeof(p_libraries) <> 'array' or jsonb_array_length(p_libraries) > 20) then
    return jsonb_build_object('ok', false, 'error', 'libraries must be an array of at most 20');
  end if;
  if p_lto is not null and jsonb_typeof(p_lto) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'lto must be an object');
  end if;
  if p_library is not null and jsonb_typeof(p_library) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'library must be an object');
  end if;
  v_by := left('HQ · ' || v_name, 40);

  -- One editor write at a time per store (as mog_editor_apply), taken in
  -- slug order so two HQ saves never wait on each other in a circle.
  perform 1 from mog.stores s
   where s.slug in (select c ->> 'slug' from jsonb_array_elements(p_changes) c)
   order by s.slug for update;

  begin
    -- The library a setup was made from (schema v45): still at that version,
    -- and only stores of its concept and side in the save.
    if p_library is not null then
      select l.version, l.updated_by into v_have, v_last
        from mog.libraries l where l.concept = p_library ->> 'concept' and l.side = p_library ->> 'side' for share;
      if p_library -> 'version' is distinct from to_jsonb(coalesce(v_have, 0)) then
        raise exception 'LIBRARY_CHANGED: %', case when v_have is null then 'it isn''t there any more'
          else format('version %s now, saved by %s', v_have, coalesce(v_last, 'someone')) end;
      end if;
      select coalesce(s.location, s.slug) into v_slug from mog.stores s
       where s.slug in (select c ->> 'slug' from jsonb_array_elements(p_changes) c
                        union select k ->> 'slug' from jsonb_array_elements(coalesce(p_links, '[]'::jsonb)) k)
         and (s.concept is distinct from p_library ->> 'concept' or s.side is distinct from p_library ->> 'side')
       order by s.slug limit 1;
      if found then
        raise exception 'REJECTED: % isn''t a % % store', v_slug, mog.concept_name(p_library ->> 'concept'), p_library ->> 'side';
      end if;
    end if;

    -- The LTO first (schema v14): a new one exists before its items name it.
    perform mog.lto_before(v_by, p_lto, p_changes);

    for ch in select c from jsonb_array_elements(p_changes) c order by c ->> 'slug' loop
      v_slug := ch ->> 'slug';
      v_ops := ch -> 'ops';
      if not exists (select 1 from mog.stores s where s.slug = v_slug and s.editor_direct) then
        raise exception 'REJECTED: % isn''t on the app''s editor', coalesce(v_slug, '(no store)');
      end if;
      if v_ops is null or jsonb_typeof(v_ops) <> 'array' then
        raise exception 'REJECTED: % ops must be an array', v_slug;
      end if;
      if jsonb_array_length(v_ops) = 0 then
        continue;
      end if;
      if jsonb_array_length(v_ops) > 5000 then
        raise exception 'REJECTED: too many changes at once for %', v_slug;
      end if;
      begin
        perform mog.editor_apply_ops(v_slug, v_ops);
      exception when others then
        if sqlerrm like 'CONFLICT: %' then
          raise exception 'CONFLICT: % %', v_slug, substr(sqlerrm, 11);
        end if;
        raise exception 'REJECTED: % %', v_slug, sqlerrm;
      end;
      insert into mog.change_log (slug, by_name, label, ops)
      values (v_slug, v_by, left(coalesce(nullif(btrim(coalesce(ch ->> 'label', '')), ''), 'HQ change'), 300), v_ops)
      returning id into v_id;
      v_ver := mog.editor_publish(v_slug);
      v_out := v_out || jsonb_build_array(jsonb_build_object('slug', v_slug, 'changeId', v_id, 'catalogVersion', v_ver));
    end loop;

    -- What each store calls an HQ vendor, after the vendors above exist.
    -- A link with no vendor forgets it.
    for l in select x from jsonb_array_elements(coalesce(p_links, '[]'::jsonb)) x loop
      delete from mog.hq_vendor_links k
       where k.slug = l ->> 'slug' and lower(k.hq_name) = lower(btrim(coalesce(l ->> 'hqName', '')));
      if nullif(l ->> 'vendor', '') is not null then
        insert into mog.hq_vendor_links (slug, hq_name, vendor)
        values (l ->> 'slug', btrim(l ->> 'hqName'), l ->> 'vendor');
      end if;
    end loop;

    -- Whole libraries (schema v12), each at the version HQ loaded.
    for lib in select x from jsonb_array_elements(coalesce(p_libraries, '[]'::jsonb)) x loop
      v_libs := v_libs || jsonb_build_array(mog.library_put(v_by, lib));
    end loop;

    -- The LTO's record, with each store's change (schema v14).
    v_lto := mog.lto_after(v_by, p_lto, v_out);
  exception when others then
    if sqlerrm like 'LIBRARY_CHANGED: %' then
      return jsonb_build_object('ok', false, 'error', 'LIBRARY_CHANGED', 'detail', substr(sqlerrm, 18));
    end if;
    if sqlerrm like 'CONFLICT: %' then
      return jsonb_build_object('ok', false, 'error', 'CONFLICT', 'detail', substr(sqlerrm, 11));
    end if;
    if sqlerrm like 'REJECTED: %' then
      return jsonb_build_object('ok', false, 'error', sqlerrm);
    end if;
    return jsonb_build_object('ok', false, 'error', 'REJECTED: ' || sqlerrm);
  end;

  return jsonb_build_object('ok', true, 'data', jsonb_build_object('by', v_by, 'changes', v_out, 'libraries', v_libs, 'lto', v_lto));
end;
$$;

-- The older forms: with them here, a call by name fits two functions.
drop function if exists public.mog_hq_apply(text, jsonb, jsonb);
drop function if exists public.mog_hq_apply(text, jsonb, jsonb, jsonb);
drop function if exists public.mog_hq_apply(text, jsonb, jsonb, jsonb, jsonb);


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
    'public.mog_hq_apply(text, jsonb, jsonb, jsonb, jsonb, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
