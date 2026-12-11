-- =====================================================================
-- MOG on Supabase — schema v40   (run AFTER schema.sql and v2 to v39)
-- =====================================================================
-- HQ → Stores → Edit store (Donny's picks, 2026-12-10): a store's site (the
-- place in its name), store code, delivery address and test tick, in one
-- save. Its web address, concept, side, time zone and PINs stay: the web
-- address is bookmarked and files every phone's drafts, a different concept
-- is a new store, the time zone decides when its nightly close runs, and
-- the PINs have their own buttons.
--
-- Adds:
--   * mog.stores.edited_at, edited_by: the last edit in HQ (when, and who).
--   * mog.store_edit(by, row): mog.store_create's rules for the site and the
--     store code; the name made the same way ("<Concept> <Site> <Side>",
--     plus " (TEST)" on a test store); a name another store has is refused.
--     A save that changes nothing writes nothing. A new name or code goes to
--     the phones' catalog (mog.editor_publish), as a new store's does.
--
-- Replaces (same signatures):
--   * public.mog_hq_stores (from v39): the 'edit' action, beside v39's Delete.
--   * public.mog_hq_data (from v26): each store's editedAt and editedBy.
--
-- Not here: the store's web page and the hub read stores.json, so a new
-- name, address or test tick reaches them when Claude updates the store's
-- entry there ("Update <slug>", the mog-add-store skill).
--
-- Rollback: re-run mog_hq_stores from schema_v39.sql and mog_hq_data from schema_v26.sql
-- (create or replace). The two columns are read by nothing else.
-- Nothing in this file removes a row, so the connector can run it.
-- Re-running is safe (IF NOT EXISTS / CREATE OR REPLACE).
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.store_retire(text, text, text)') is null
     or to_regprocedure('mog.store_create(text, jsonb)') is null then
    raise exception 'Run schema_v39.sql (and everything before it) first.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- Who last edited a store in HQ
-- ---------------------------------------------------------------------

alter table mog.stores add column if not exists edited_at timestamptz;   -- the last Edit store save that changed something
alter table mog.stores add column if not exists edited_by text;          -- the HQ person


-- ---------------------------------------------------------------------
-- Edit store
-- ---------------------------------------------------------------------

-- HQ → Stores → Edit store: the site, the store code, the delivery address
-- and the test tick. A key left out of p_row keeps what the store has (the
-- address, the test tick); the site and the code are always sent. Answers
-- what the store is now, what it was, and which of name, code, address and
-- test changed; web is true when stores.json needs updating too.
create or replace function mog.store_edit(p_by text, p_row jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_slug    text := lower(btrim(coalesce(p_row ->> 'slug', '')));
  v_site    text := regexp_replace(btrim(coalesce(p_row ->> 'site', '')), '\s+', ' ', 'g');
  v_abbr    text := upper(btrim(coalesce(p_row ->> 'abbr', '')));
  v_st      mog.stores%rowtype;
  v_cname   text;
  v_address text;
  v_test    boolean;
  v_loc     text;
  v_changed text[] := '{}';
begin
  select * into v_st from mog.stores s where s.slug = v_slug for update;
  if not found then
    raise exception 'REJECTED: there''s no store %', coalesce(nullif(v_slug, ''), '(none)');
  end if;
  v_cname := mog.concept_name(coalesce(v_st.concept, ''));
  if v_cname is null then
    raise exception 'REJECTED: % has no concept HQ knows, so its name can''t be made here', coalesce(v_st.location, v_slug);
  end if;
  if v_st.side is null or v_st.side not in ('BOH', 'FOH') then
    raise exception 'REJECTED: % has no side (BOH or FOH), so its name can''t be made here', coalesce(v_st.location, v_slug);
  end if;
  v_address := case when p_row ? 'address' then nullif(btrim(coalesce(p_row ->> 'address', '')), '') else v_st.address end;
  v_test := case when p_row ? 'isTest' then coalesce((p_row ->> 'isTest')::boolean, v_st.is_test) else v_st.is_test end;

  if length(v_site) < 2 or length(v_site) > 40 then
    raise exception 'REJECTED: the site is 2 to 40 letters (the place, like Ballston)';
  end if;
  if v_site ~* '\m(BOH|FOH)\M' then
    raise exception 'REJECTED: leave BOH or FOH out of the site: the side stays %', v_st.side;
  end if;
  if lower(v_site) like lower(v_cname) || '%' then
    raise exception 'REJECTED: the site is the place only (like Ballston), without the concept';
  end if;
  v_loc := v_cname || ' ' || v_site || ' ' || v_st.side || case when v_test then ' (TEST)' else '' end;
  if exists (select 1 from mog.stores s where s.slug <> v_slug and lower(s.location) = lower(v_loc)) then
    raise exception 'REJECTED: there''s already a store called %', v_loc;
  end if;
  if v_abbr !~ '^[A-Z0-9]{2,10}$' then
    raise exception 'REJECTED: the store code is 2 to 10 capital letters or digits';
  end if;
  if v_address is not null and length(v_address) > 200 then
    raise exception 'REJECTED: the address is 200 characters at most';
  end if;

  if v_st.location is distinct from v_loc then v_changed := v_changed || 'name'::text; end if;
  if v_st.abbr is distinct from v_abbr then v_changed := v_changed || 'code'::text; end if;
  if v_st.address is distinct from v_address then v_changed := v_changed || 'address'::text; end if;
  if v_st.is_test is distinct from v_test then v_changed := v_changed || 'test'::text; end if;

  if cardinality(v_changed) > 0 then
    update mog.stores
       set location = v_loc, abbr = v_abbr, address = v_address, is_test = v_test,
           edited_at = now(), edited_by = p_by
     where slug = v_slug;
  end if;
  -- The phones' catalog carries the name and the code.
  if 'name' = any (v_changed) or 'code' = any (v_changed) then
    perform mog.editor_publish(v_slug);
  end if;

  return jsonb_build_object('slug', v_slug, 'location', v_loc, 'was', v_st.location,
    'abbr', v_abbr, 'address', v_address, 'isTest', v_test, 'wasTest', v_st.is_test,
    'changed', to_jsonb(v_changed),
    'web', 'name' = any (v_changed) or 'address' = any (v_changed) or 'test' = any (v_changed));
end;
$$;

-- ---------------------------------------------------------------------
-- HQ's store calls: the edit action, and who last edited each store
-- ---------------------------------------------------------------------

-- p_action: 'create' (p_row: mog.store_create's row), 'edit' (mog.store_edit's,
-- v40), 'pin' ({ slug, pin }),
-- 'managerPin' ({ pin }), 'retirePreview' ({ slug }: what a test store's
-- Delete would take) or 'retire' ({ slug, confirm }: the Delete, confirm
-- being the store's web address, v39). Answers { ok, data } or { ok: false, error },
-- the error 'REJECTED: ...' saying what to fix.
create or replace function public.mog_hq_stores(p_token text, p_action text, p_row jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_name text := mog.hq_session(p_token);
  v_out  jsonb;
begin
  if v_name is null then
    return jsonb_build_object('ok', false, 'error', 'SESSION_EXPIRED');
  end if;
  begin
    if jsonb_typeof(p_row) is distinct from 'object' then
      raise exception 'REJECTED: nothing to save';
    end if;
    if p_action = 'create' then
      v_out := mog.store_create(v_name, p_row);
    elsif p_action = 'edit' then
      v_out := mog.store_edit(v_name, p_row);
    elsif p_action = 'pin' then
      v_out := mog.store_set_pin(v_name, p_row ->> 'slug', p_row ->> 'pin');
    elsif p_action = 'managerPin' then
      v_out := mog.manager_pin_set(v_name, p_row ->> 'pin');
    elsif p_action = 'retirePreview' then
      v_out := mog.store_retire(v_name, p_row ->> 'slug', null);
    elsif p_action = 'retire' then
      v_out := mog.store_retire(v_name, p_row ->> 'slug', coalesce(p_row ->> 'confirm', ''));
    else
      raise exception 'REJECTED: HQ can create or edit a store, set a PIN or the manager PIN, or delete a test store';
    end if;
  exception when others then
    return mog.wh_error(sqlerrm);
  end;
  return jsonb_build_object('ok', true, 'data', v_out);
end;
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
-- Privileges: lock the internals; open exactly the entry points below.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.mog_hq_stores(text, text, jsonb)',
    'public.mog_hq_data(text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
