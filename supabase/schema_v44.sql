-- =====================================================================
-- MOG on Supabase — schema v44   (run AFTER schema.sql and v2 to v43)
-- =====================================================================
-- Audit 2026-12-22 (docs/MOG_Audit_2026_12_22.md, "Re-probed"), #112 to
-- #114, #119, #125, #129 and #130:
--
--   * #130: a save or an Undo in Manage or HQ never leaves an item on the
--     count list of a vendor it doesn't have, or an inactive item on any
--     list. Two people editing at once, and an Undo after a later change,
--     could. It answers CONFLICT, as for any row someone else changed: the
--     page takes fresh tables and tries again, or asks for a reload. An item
--     that already holds such a row (none at any store, read 2026-12-22)
--     stays editable: only a new one is refused.
--   * #129: a storage area or a vendor isn't deleted while items are still on
--     it. A normal save moves them off first, in the same save; what's left
--     came from someone else, and an Undo of "added an area" used to wipe
--     their rows for good.
--   * An Undo refused by the first rule names the change to undo first.
--   * #112: a store PIN changed in HQ also signs out the location's other
--     side, where that PIN signs in too (v41).
--   * #113: Edit store keeps the site and the code the store has when the
--     page leaves them out, as it did the address and the test tick, so an
--     old form can send only what it changed.
--   * #114: Edit store's answer says when the save ended or made a BOH | FOH
--     pair.
--   * #119: a count outside 0 to 100000 is skipped, so it no longer blanks
--     the count saved before it.
--   * #125: the name Store Reports sends is cut at 40 characters, as People
--     takes, not 60.
--
-- Run it only once app v0.48.0 is at every store: before it, a phone still
-- signed in with an old PIN sends it every 10 seconds, and #112 would let it
-- lock out the other side too. HQ's page that sends only what changed comes
-- after this file.
--
-- Replaces (same signatures): mog.editor_apply_ops (from v29),
-- mog_editor_undo (from v8), mog.store_set_pin (from v26), mog.store_edit
-- (from v42), mog.upsert_counts (from v32), mog_save_counts2 (from v5),
-- mog_sr_signin_new (from v38). Adds: mog.pick_rows_astray.
--
-- Rollback: re-run each function from the version above (create or replace).
-- Running this file changes no row. Re-running is safe.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.store_sibling(text)') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'mog' and table_name = 'me_invoices' and column_name = 'missed_on') then
    raise exception 'Run schema_v43.sql (and everything before it) first.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- #129, #130  Count lists and item cards stay in step, whoever saves
-- ---------------------------------------------------------------------

-- Count-list rows a store's items shouldn't have: on a vendor the item's card
-- doesn't name, or of an inactive item.
create or replace function mog.pick_rows_astray(p_slug text)
returns setof mog.pick_rows
language sql stable security definer
set search_path = ''
as $$
  select p.* from mog.pick_rows p
    join mog.items i on i.slug = p.slug and i.item_id = p.item_id
   where p.slug = p_slug
     and (not i.active or not (p.vendor = any (i.eligible_vendors) or p.vendor is not distinct from i.primary_vendor));
$$;

-- Apply ops to a store's tables (v16), an item's route written too (v21), and
-- a vendor's MarginEdge name (v29).
-- A vendor renamed: the route's vendor follows (on update cascade), as
-- its main vendor does; a vendor removed empties it (on delete set null).
-- v44: no change leaves a count-list row its item shouldn't have (audit
-- #130), or deletes a vendor or an area that still has items (#129).
create or replace function mog.editor_apply_ops(p_slug text, p_ops jsonb)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  op    jsonb;
  v_t   text;
  v_b   jsonb;
  v_a   jsonb;
  v_row jsonb;
  v_cur jsonb;
  v_bad text;
  v_old text[];
begin
  -- Items that hold such a row already stay editable: only a new one is refused.
  v_old := array(select r.item_id from mog.pick_rows_astray(p_slug) r);
  for op in select e from jsonb_array_elements(p_ops) e loop
    if jsonb_typeof(op) <> 'object' then
      raise exception 'BAD_OP: %', left(op::text, 200);
    end if;
    if op ? 'shift' then
      if op ->> 'shift' is distinct from 'items' or jsonb_typeof(op -> 'from') is distinct from 'number' then
        raise exception 'BAD_OP: %', left(op::text, 200);
      end if;
      update mog.items set seq = seq + 1 where slug = p_slug and seq >= (op ->> 'from')::integer;
      continue;
    end if;
    -- An area renamed (schema v8): its pick rows follow (on update cascade).
    -- A vendor renamed (schema v15): its items' main vendor, its pick rows
    -- and HQ's remembered names follow the same way; its name in the items'
    -- vendor lists, the store's counts, "just today" edits, override day
    -- picks and presence are renamed here. A count already saved under the
    -- new name keeps its place (the old one stays, unread).
    if op ? 'rename' then
      if coalesce(op ->> 'rename', '') not in ('areas', 'vendors') or jsonb_typeof(op -> 'from') is distinct from 'string'
         or jsonb_typeof(op -> 'to') is distinct from 'string' then
        raise exception 'BAD_OP: %', left(op::text, 200);
      end if;
      if op ->> 'rename' = 'areas' then
        if not exists (select 1 from mog.areas a where a.slug = p_slug and a.name = op ->> 'from') then
          raise exception 'CONFLICT: areas % has changed', op ->> 'from';
        end if;
        if exists (select 1 from mog.areas a where a.slug = p_slug and a.name <> op ->> 'from'
                      and lower(a.name) = lower(op ->> 'to')) then
          raise exception 'CONFLICT: areas % is already there', op ->> 'to';
        end if;
        update mog.areas set name = op ->> 'to' where slug = p_slug and name = op ->> 'from';
        continue;
      end if;
      if not exists (select 1 from mog.vendors v where v.slug = p_slug and v.name = op ->> 'from') then
        raise exception 'CONFLICT: vendors % has changed', op ->> 'from';
      end if;
      if exists (select 1 from mog.vendors v where v.slug = p_slug and v.name <> op ->> 'from'
                    and lower(v.name) = lower(op ->> 'to')) then
        raise exception 'CONFLICT: vendors % is already there', op ->> 'to';
      end if;
      update mog.vendors set name = op ->> 'to' where slug = p_slug and name = op ->> 'from';
      update mog.items set eligible_vendors = array_replace(eligible_vendors, op ->> 'from', op ->> 'to')
       where slug = p_slug and (op ->> 'from') = any (eligible_vendors);
      update mog.counts k set vendor = op ->> 'to'
       where k.slug = p_slug and k.vendor = op ->> 'from'
         and not exists (select 1 from mog.counts c where c.slug = p_slug and c.cycle_date = k.cycle_date
                            and c.vendor = op ->> 'to' and c.item_id = k.item_id);
      update mog.quick_edits set vendor = op ->> 'to' where slug = p_slug and vendor = op ->> 'from';
      update mog.store_state
         set vendor_picks = (vendor_picks - (op ->> 'from')) || jsonb_build_object(op ->> 'to', vendor_picks -> (op ->> 'from'))
       where slug = p_slug and vendor_picks ? (op ->> 'from');
      update mog.presence set vendor = op ->> 'to' where slug = p_slug and vendor = op ->> 'from';
      continue;
    end if;

    v_t := op ->> 't';
    v_b := nullif(op -> 'before', 'null'::jsonb);
    v_a := nullif(op -> 'after',  'null'::jsonb);
    v_row := coalesce(v_a, v_b);
    if v_row is null or v_t is null or v_t not in ('items', 'pickRows', 'vendors', 'areas') then
      raise exception 'BAD_OP: %', left(op::text, 200);
    end if;
    if v_a is not null and v_b is not null and mog.editor_ident(v_t, v_a) is distinct from mog.editor_ident(v_t, v_b) then
      raise exception 'BAD_OP: before and after are different rows';
    end if;

    v_cur := mog.editor_current(p_slug, v_t, v_row);
    if v_b is null then
      if v_cur is not null then
        raise exception 'CONFLICT: % % is already there', v_t, mog.editor_ident(v_t, v_row);
      end if;
    elsif v_cur is null or not mog.editor_fields_match(v_t, v_cur, v_b) then
      raise exception 'CONFLICT: % % has changed', v_t, mog.editor_ident(v_t, v_row);
    end if;

    if v_t = 'items' then
      if v_a is not null then
        select x into v_bad from unnest(mog.json_text_array(v_a -> 'eligible')) x
         where not exists (select 1 from mog.vendors v where v.slug = p_slug and v.name = x) limit 1;
        if v_bad is not null then
          raise exception 'Vendor "%" is not listed', v_bad;
        end if;
        -- v21: a route's vendor is one of the store's, and its place is a place.
        if nullif(v_a ->> 'whVendor', '') is not null
           and not exists (select 1 from mog.vendors v where v.slug = p_slug and v.name = v_a ->> 'whVendor') then
          raise exception 'Vendor "%" is not listed', v_a ->> 'whVendor';
        end if;
        if nullif(v_a ->> 'whPlace', '') is not null
           and not exists (select 1 from mog.wh_locations l where l.id = (v_a ->> 'whPlace')::bigint) then
          raise exception 'REJECTED: that place isn''t in the warehouse any more';
        end if;
      end if;
      if v_a is null then
        delete from mog.items where slug = p_slug and item_id = v_b ->> 'id';
      elsif v_b is null then
        insert into mog.items (slug, item_id, name, primary_vendor, pack, par, active, use_mult,
                               notes, sku, category, eligible_vendors, seq, lto, wh_product, wh_place, wh_vendor)
        values (p_slug, v_a ->> 'id', coalesce(v_a ->> 'name', ''), nullif(v_a ->> 'primaryVendor', ''),
                coalesce(v_a ->> 'pack', ''), (v_a ->> 'par')::numeric,
                coalesce((v_a ->> 'active')::boolean, true), coalesce((v_a ->> 'useMult')::boolean, true),
                coalesce(v_a ->> 'notes', ''), coalesce(v_a ->> 'sku', ''), coalesce(v_a ->> 'category', ''),
                mog.json_text_array(v_a -> 'eligible'),
                coalesce((v_a ->> 'seq')::integer,
                         (select coalesce(max(i.seq), 0) + 1 from mog.items i where i.slug = p_slug)),
                nullif(v_a ->> 'lto', ''), (v_a ->> 'whProduct')::bigint,
                (nullif(v_a ->> 'whPlace', ''))::bigint, nullif(v_a ->> 'whVendor', ''));
      else
        update mog.items
           set name = coalesce(v_a ->> 'name', ''), primary_vendor = nullif(v_a ->> 'primaryVendor', ''),
               pack = coalesce(v_a ->> 'pack', ''), par = (v_a ->> 'par')::numeric,
               active = coalesce((v_a ->> 'active')::boolean, true), use_mult = coalesce((v_a ->> 'useMult')::boolean, true),
               notes = coalesce(v_a ->> 'notes', ''), sku = coalesce(v_a ->> 'sku', ''),
               category = coalesce(v_a ->> 'category', ''), eligible_vendors = mog.json_text_array(v_a -> 'eligible'),
               lto = nullif(v_a ->> 'lto', ''), wh_product = (v_a ->> 'whProduct')::bigint,
               wh_place = (nullif(v_a ->> 'whPlace', ''))::bigint, wh_vendor = nullif(v_a ->> 'whVendor', '')
         where slug = p_slug and item_id = v_a ->> 'id';
      end if;

    elsif v_t = 'pickRows' then
      if v_a is null then
        delete from mog.pick_rows where slug = p_slug and vendor = v_b ->> 'vendor' and item_id = v_b ->> 'id';
      elsif v_b is null then
        insert into mog.pick_rows (slug, vendor, item_id, area, shelf_order, seq)
        values (p_slug, v_a ->> 'vendor', v_a ->> 'id', nullif(v_a ->> 'area', ''), (v_a ->> 'shelfOrder')::numeric,
                coalesce((v_a ->> 'seq')::integer,
                         (select coalesce(max(p.seq), 0) + 1 from mog.pick_rows p where p.slug = p_slug)));
      else
        update mog.pick_rows
           set area = nullif(v_a ->> 'area', ''), shelf_order = (v_a ->> 'shelfOrder')::numeric,
               seq = coalesce((v_a ->> 'seq')::integer, seq)
         where slug = p_slug and vendor = v_a ->> 'vendor' and item_id = v_a ->> 'id';
      end if;

    elsif v_t = 'vendors' then
      if v_a is null then
        -- v44: its rows and its name on the cards go by their own ops first;
        -- what's left came from someone else.
        if exists (select 1 from mog.pick_rows p where p.slug = p_slug and p.vendor = v_b ->> 'name')
           or exists (select 1 from mog.items i where i.slug = p_slug and (v_b ->> 'name') = any (i.eligible_vendors)) then
          raise exception 'CONFLICT: vendors % has items on it', v_b ->> 'name';
        end if;
        delete from mog.vendors where slug = p_slug and name = v_b ->> 'name';
      elsif v_b is null then
        insert into mog.vendors (slug, name, mults, cutoff, contact, me_name)
        values (p_slug, v_a ->> 'name',
                array(select m.x::numeric from jsonb_array_elements_text(coalesce(v_a -> 'mults', '[0,0,0,0,0,0,0]')) with ordinality m(x, o) order by m.o),
                nullif(v_a ->> 'cutoff', ''), mog.vendor_contact_clean(v_a -> 'contact'),
                mog.vendor_me_name_clean(v_a ->> 'meName'));
      else
        update mog.vendors
           set mults = array(select m.x::numeric from jsonb_array_elements_text(coalesce(v_a -> 'mults', '[0,0,0,0,0,0,0]')) with ordinality m(x, o) order by m.o),
               cutoff = nullif(v_a ->> 'cutoff', ''),
               contact = mog.vendor_contact_clean(v_a -> 'contact'),
               me_name = mog.vendor_me_name_clean(v_a ->> 'meName')
         where slug = p_slug and name = v_a ->> 'name';
      end if;

    else   -- areas
      if v_a is null then
        if exists (select 1 from mog.pick_rows p where p.slug = p_slug and p.area = v_b ->> 'name') then
          raise exception 'CONFLICT: areas % has items in it', v_b ->> 'name';
        end if;
        delete from mog.areas where slug = p_slug and name = v_b ->> 'name';
      elsif v_b is null then
        insert into mog.areas (slug, name, ord) values (p_slug, v_a ->> 'name', (v_a ->> 'ord')::numeric);
      else
        update mog.areas set ord = (v_a ->> 'ord')::numeric where slug = p_slug and name = v_a ->> 'name';
      end if;
    end if;
  end loop;

  -- v44: another editor changed the item meanwhile, or an Undo puts a row
  -- back after its vendor came off. The detail is the item, for Undo.
  select 'pickRows ' || r.vendor || ' / ' || r.item_id, r.item_id into v_bad, v_t
    from mog.pick_rows_astray(p_slug) r where r.item_id <> all (v_old) limit 1;
  if v_bad is not null then
    raise exception 'CONFLICT: % is not on the item any more', v_bad using detail = v_t;
  end if;
end;
$$;

-- Undo one change (v8). v44: when it would put a count-list row back that its
-- item shouldn't have, laterChange is the change to that item's vendors or
-- Active tick, not one that touched the same rows.
create or replace function public.mog_editor_undo(p_token text, p_change_id bigint, p_by text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v       jsonb := mog.editor_session(p_token);
  v_slug  text;
  c       mog.change_log%rowtype;
  v_inv   jsonb;
  v_id    bigint;
  v_ver   bigint;
  v_later mog.change_log%rowtype;
  v_item  text;
begin
  if not (v ->> 'ok')::boolean then
    return v;
  end if;
  v_slug := v ->> 'slug';
  perform 1 from mog.stores s where s.slug = v_slug for update;
  select * into c from mog.change_log l where l.id = p_change_id and l.slug = v_slug for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Unknown change');
  end if;
  if c.undone_by is not null then
    return jsonb_build_object('ok', false, 'error', 'ALREADY_UNDONE');
  end if;

  -- Each change reversed, last first; a renamed area goes back. Seq shifts
  -- stay: a gap in the order changes nothing.
  select coalesce(jsonb_agg(case when x.e ? 'rename'
                                 then jsonb_build_object('rename', x.e ->> 'rename', 'from', x.e -> 'to', 'to', x.e -> 'from')
                                 else jsonb_build_object('t', x.e ->> 't', 'before', x.e -> 'after', 'after', x.e -> 'before') end
                            order by x.o desc), '[]'::jsonb)
    into v_inv
    from jsonb_array_elements(c.ops) with ordinality x(e, o)
   where not (x.e ? 'shift');

  begin
    perform mog.editor_apply_ops(v_slug, v_inv);
  exception when others then
    if sqlerrm like 'CONFLICT: %' then
      get stacked diagnostics v_item = pg_exception_detail;
      select * into v_later from mog.change_log l
       where l.slug = v_slug and l.id > c.id and l.undone_by is null
         and case when v_item <> '' then exists (
           select 1 from jsonb_array_elements(l.ops) le
            where le ->> 't' = 'items' and le -> 'after' ->> 'id' = v_item
              and (le -> 'before' -> 'eligible', le -> 'before' -> 'active')
                  is distinct from (le -> 'after' -> 'eligible', le -> 'after' -> 'active'))
         else exists (
           select 1 from jsonb_array_elements(l.ops) le, jsonb_array_elements(c.ops) ce
            where not (le ? 'shift') and not (ce ? 'shift') and not (le ? 'rename') and not (ce ? 'rename')
              and le ->> 't' = ce ->> 't'
              and mog.editor_ident(le ->> 't', coalesce(nullif(le -> 'after', 'null'::jsonb), le -> 'before'))
                = mog.editor_ident(ce ->> 't', coalesce(nullif(ce -> 'after', 'null'::jsonb), ce -> 'before'))) end
       order by l.id desc limit 1;
      return jsonb_build_object('ok', false, 'error', 'CONFLICT', 'detail', substr(sqlerrm, 11),
        'laterChange', case when v_later.id is null then null
                            else jsonb_build_object('id', v_later.id, 'label', v_later.label, 'by', v_later.by_name, 'at', v_later.at) end);
    end if;
    return jsonb_build_object('ok', false, 'error', 'REJECTED: ' || sqlerrm);
  end;

  insert into mog.change_log (slug, by_name, label, ops, undoes)
  values (v_slug, nullif(left(btrim(coalesce(p_by, '')), 40), ''), left('Undo: ' || c.label, 300), v_inv, c.id)
  returning id into v_id;
  update mog.change_log set undone_by = v_id where id = c.id;
  if c.undoes is not null then
    update mog.change_log set undone_by = null where id = c.undoes;   -- undoing an undo puts the change back
  end if;
  v_ver := mog.editor_publish(v_slug);
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('changeId', v_id, 'catalogVersion', v_ver));
end;
$$;

-- ---------------------------------------------------------------------
-- #112  A PIN change signs out the location's other side too
-- ---------------------------------------------------------------------

-- A store's PIN, set in HQ (R6). Every phone and computer signed in at the
-- store is signed out, and its lockout is cleared. v44 (audit #112): so is
-- everyone at its other side, where this PIN signs in too (v41).
create or replace function mog.store_set_pin(p_by text, p_slug text, p_pin text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s     mog.stores%rowtype;
  v_out integer;
begin
  select * into s from mog.stores where slug = lower(btrim(coalesce(p_slug, ''))) for update;
  if not found then
    raise exception 'REJECTED: there''s no store %', coalesce(p_slug, '(none)');
  end if;
  if not mog.pin_ok(p_pin) then
    raise exception 'REJECTED: the store PIN is 4 to 8 digits';
  end if;
  if mog.is_manager_pin(p_pin) then
    raise exception 'REJECTED: that''s the manager PIN: a store PIN must be different';
  end if;
  update mog.stores
     set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
         pin_set_at = now(), pin_set_by = p_by, fail_count = 0, locked_until = null
   where slug = s.slug;
  delete from mog.sessions where slug in (s.slug, mog.store_sibling(s.slug));
  get diagnostics v_out = row_count;
  return jsonb_build_object('slug', s.slug, 'location', s.location, 'signedOut', v_out);
end;
$$;

-- ---------------------------------------------------------------------
-- #113, #114  Edit store: what was left out stays; a pair made or ended
-- ---------------------------------------------------------------------

-- HQ → Stores → Edit store: the site, the store code, the delivery address
-- and the test tick. A key left out of p_row keeps what the store has (v44,
-- audit #113: the site and the code too). Answers
-- what the store is now, what it was, and which of name, code, address and
-- test changed; web is true when stores.json needs updating too.
-- v42 (audit #106): a store in use never becomes a test store, since a
-- test store can be deleted with everything it holds.
-- v44 (audit #114): when the save ends or makes a BOH | FOH pair
-- (mog.store_sibling), pairWas and pair name the other side before and after.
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
  v_was     text := mog.store_sibling(v_slug);
  v_pair    text;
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
  -- The site is what's between the concept and the side in the store's name.
  if not p_row ? 'site' then
    v_site := regexp_replace(regexp_replace(btrim(v_st.location), '\s*\(TEST\)$', '', 'i'), '\s+(BOH|FOH)$', '', 'i');
    if lower(translate(v_site, '’‘', '''''')) like lower(v_cname) || ' %' then
      v_site := btrim(substr(v_site, length(v_cname) + 2));
    end if;
  end if;
  if not p_row ? 'abbr' then v_abbr := upper(btrim(coalesce(v_st.abbr, ''))); end if;
  v_address := case when p_row ? 'address' then nullif(btrim(coalesce(p_row ->> 'address', '')), '') else v_st.address end;
  v_test := case when p_row ? 'isTest' then coalesce((p_row ->> 'isTest')::boolean, v_st.is_test) else v_st.is_test end;

  if v_test and not v_st.is_test and (
       exists (select 1 from mog.order_log o where o.slug = v_slug)
       or exists (select 1 from mog.counts c where c.slug = v_slug)
       or exists (select 1 from mog.me_units u where u.slug = v_slug)
       or exists (select 1 from mog.sr_stores r where r.slug = v_slug)) then
    raise exception 'REJECTED: % is in use (it has counts, orders or a link to MarginEdge or Store Reports), so it can''t become a test store: a test store can be deleted', v_st.location;
  end if;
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

  v_pair := mog.store_sibling(v_slug);
  return jsonb_build_object('slug', v_slug, 'location', v_loc, 'was', v_st.location,
    'abbr', v_abbr, 'address', v_address, 'isTest', v_test, 'wasTest', v_st.is_test,
    'changed', to_jsonb(v_changed),
    'web', 'name' = any (v_changed) or 'address' = any (v_changed) or 'test' = any (v_changed))
    || case when v_pair is distinct from v_was then jsonb_build_object(
         'pairWas', (select s.location from mog.stores s where s.slug = v_was),
         'pair',    (select s.location from mog.stores s where s.slug = v_pair)) else '{}'::jsonb end;
end;
$$;

-- ---------------------------------------------------------------------
-- #119  A number no count can be is skipped
-- ---------------------------------------------------------------------

-- Upsert count rows for one cycle. p_default_vendor (KM saves) wins over a
-- per-row "vendor" (Apps Script imports). Duplicate ids inside one payload
-- collapse to the LAST one, so a single save can never hit the
-- "ON CONFLICT cannot affect row a second time" error.
-- v32 (audit #60): only the store's current cycle and the 7 days before it
-- (none at all for a day outside them, never a future one); once the
-- store's catalog is in the app (editor_direct), only items it has; on hand
-- from 0 to 100000. v44 (audit #119): any other number is skipped, so it
-- never wipes the count saved before; text that isn't a number is blank.
create or replace function mog.upsert_counts(p_slug text, p_cycle_date date, p_default_vendor text, p_rows jsonb)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_n      integer;
  v_cycle  date;
  v_editor boolean;
begin
  select st.cycle_date into v_cycle from mog.store_state st where st.slug = p_slug;
  if v_cycle is not null and (p_cycle_date > v_cycle or p_cycle_date < v_cycle - 7) then
    return 0;
  end if;
  select coalesce(s.editor_direct, false) into v_editor from mog.stores s where s.slug = p_slug;
  insert into mog.counts as k (slug, cycle_date, vendor, item_id, on_hand, updated_at)
  select p_slug, p_cycle_date, d.vendor, d.item_id, d.on_hand, now()
    from (
      select distinct on (x.vendor, x.item_id) x.vendor, x.item_id, x.on_hand
        from (
          select trim(coalesce(p_default_vendor, t.e ->> 'vendor', '')) as vendor,
                 trim(coalesce(t.e ->> 'id', ''))                       as item_id,
                 mog.to_onhand(t.e -> 'onHand')                         as on_hand,
                 t.ord
            from jsonb_array_elements(p_rows) with ordinality as t(e, ord)
        ) x
       where x.vendor <> '' and x.item_id <> ''
         and length(x.vendor) <= 100 and length(x.item_id) <= 100   -- real names are short; caps abuse
         and (not coalesce(v_editor, false)
              or exists (select 1 from mog.items i where i.slug = p_slug and i.item_id = x.item_id))
       order by x.vendor, x.item_id, x.ord desc
    ) d
   where d.on_hand is null or (d.on_hand >= 0 and d.on_hand <= 100000)
  on conflict (slug, cycle_date, vendor, item_id)
  do update set on_hand = excluded.on_hand, updated_at = excluded.updated_at;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- mog_save_counts (schema v3) plus who saved: each saved item's count
-- remembers p_by (null when the person skipped the name step).
create or replace function public.mog_save_counts2(
  p_token text, p_cycle_date date, p_vendor text, p_items jsonb, p_by text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_sess   mog.sessions%rowtype;
  v_vendor text := trim(coalesce(p_vendor, ''));
  v_by     text := nullif(left(btrim(coalesce(p_by, '')), 40), '');
  v_cycle  date;
  v_n      integer;
begin
  select * into v_sess from mog.sessions
   where token_hash = mog.sha256_hex(p_token) and expires_at > now();
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SESSION_EXPIRED');
  end if;
  if not mog.phone_direct_on(v_sess.slug) then
    return jsonb_build_object('ok', false, 'error', 'USE_EXEC');
  end if;
  if v_vendor = '' or length(v_vendor) > 100 then
    return jsonb_build_object('ok', false, 'error', 'Vendor is required.');
  end if;
  if p_cycle_date is null then
    return jsonb_build_object('ok', false, 'error', 'Cycle date is required.');
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'items must be an array');
  end if;
  if jsonb_array_length(p_items) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'Too many items in one save');
  end if;

  v_n := mog.upsert_counts(v_sess.slug, p_cycle_date, v_vendor, p_items);
  update mog.counts k
     set counted_by = v_by
   where k.slug = v_sess.slug and k.cycle_date = p_cycle_date and k.vendor = v_vendor
     and k.updated_at = now()   -- v44: only the rows this save wrote
     and k.item_id in (select trim(coalesce(e ->> 'id', '')) from jsonb_array_elements(p_items) e);

  select cycle_date into v_cycle from mog.store_state where slug = v_sess.slug;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'saved',     v_n,
    'vendor',    v_vendor,
    'cycleDate', to_char(v_cycle, 'YYYY-MM-DD'),
    'stale',     v_cycle is distinct from p_cycle_date));
end;
$$;

-- ---------------------------------------------------------------------
-- #125  Store Reports' name, as long as People takes
-- ---------------------------------------------------------------------

create or replace function public.mog_sr_signin_new(p_key text, p_slug text, p_name text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_key  text := btrim(coalesce(p_key, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_name text;
  v_code text;
begin
  select k.key_hash into v_hash from mog.sr_signin k where k.id;
  if v_hash is null or v_key = '' or mog.sha256_hex(v_key) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'BAD_SIGNIN_KEY');
  end if;
  if not exists (select 1
                   from mog.sr_stores m
                   join mog.stores s on s.slug = m.slug and not s.is_test
                  where m.slug = v_slug) then
    return jsonb_build_object('ok', false, 'error', 'UNKNOWN_STORE');
  end if;

  -- Trimmed, every run of whitespace one space, at most 40 characters, as
  -- People takes (v44, audit #125; trimmed again, so a cut never leaves a
  -- space at the end).
  v_name := btrim(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 40));
  v_code := encode(extensions.gen_random_bytes(32), 'hex');
  insert into mog.sr_signins (code_hash, slug, name, made_at, expires_at)
  values (mog.sha256_hex(v_code), v_slug, v_name, now(), now() + interval '60 seconds');
  update mog.sr_signin
     set last_used_at = now(),
         codes_made = codes_made + 1
   where id;

  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'code', v_code,
    'slug', v_slug,
    'expiresInSec', 60));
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
    'public.mog_editor_undo(text, bigint, text)',
    'public.mog_save_counts2(text, date, text, jsonb, text)',
    'public.mog_sr_signin_new(text, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
