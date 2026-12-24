-- =====================================================================
-- MOG on Supabase — schema v47   (run AFTER schema.sql and v2 to v46)
-- =====================================================================
-- HQ audit 2026-12-24, P1 6 and 7 (docs/MOG_HQ_Audit_2026_12_24.md): HQ
-- renames, merges and removes one of its vendor names in one save, and what
-- it remembers of a store follows when that store renames the vendor.
--
-- An HQ vendor name is only text: in mog.library_items, in mog.ltos.items and
-- as hq_name in mog.hq_vendor_links.
--
--   * mog_hq_apply's p_lto takes one more action, `vendor`:
--       { action: 'vendor', how: 'rename' | 'merge' | 'remove', concept, from,
--         to, ltos: [{ id, version }] }
--     The libraries come whole in p_libraries and a store's own rename in
--     p_changes, as ever; this action does the rest in the same save:
--       - every running LTO of the concept that names `from` names `to`
--         instead (removed: it goes from the backups), no item with a vendor
--         twice. Each has to be in `ltos` at its version, or CONFLICT;
--       - what each store of the concept calls `from` (its remembered name,
--         else its vendor of that name) is remembered under `to`. Not when it
--         calls it `to` itself or has a name for `to` already, and, merged,
--         not when it has a vendor called `to`. Nothing stays under `from`;
--       - CONFLICT when `from` isn't an HQ name any more, when a rename's `to`
--         is one by now, or when a library or an LTO still has `from`
--         afterwards (an item HQ hadn't loaded).
--   * A store renames a vendor (Manage, HQ, an Undo: all in
--     mog.editor_apply_ops): a remembered name of it follows, as before (on
--     update cascade). New: one that now says what HQ says too is dropped, and
--     when nothing was remembered for the old name and it is an HQ name of the
--     store's concept (a library or a running LTO has it), it is remembered
--     under the new one. The store's answer, its change log and Undo are as
--     before, and nothing in here can make its save fail.
--   * mog_hq_apply locks the stores of p_links and, for this action, every
--     store of the concept too, so that it and a store's rename wait for each
--     other in one order.
--   * mog_hq_data sends `schema`: 47, so HQ's page knows what it can offer.
--
-- Run it before HQ's page with the Vendors list is pushed. The page before it
-- keeps working, and the new one works on v46 without rename, merge and remove.
--
-- Replaces, same signatures: mog.editor_apply_ops (from v44), mog.lto_before
-- and mog.lto_after (from v14), public.mog_hq_apply (from v45),
-- public.mog_hq_data (from v46). Adds: mog.lto_swap_vendor, mog.hq_name_used,
-- mog.hq_links_follow, mog.lto_vendor_before, mog.lto_vendor_after.
--
-- Rollback: those five from the files named; the new ones can stay.
-- Running this file changes no row. Re-running is safe.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mog_hq_library_log(text, text, text, bigint)') is null then
    raise exception 'Run schema_v46.sql (and everything before it) first.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- An HQ vendor name: where it is, and what follows it
-- ---------------------------------------------------------------------

-- An LTO's items with one vendor name in place of another (null: taken off).
-- As a library's: no item has a vendor twice, and the main one is no backup.
-- An item without p_from stays as it was sent.
create or replace function mog.lto_swap_vendor(p_items jsonb, p_from text, p_to text)
returns jsonb
language sql immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(case when not x.has then x.it else x.it || jsonb_build_object('vendor', x.main, 'backups', (
           select coalesce(jsonb_agg(b.v order by b.n), '[]'::jsonb)
             from (select distinct on (lower(c.v)) c.v, c.n
                     from (select case when lower(btrim(y.v)) = lower(p_from) then p_to else y.v end as v, y.n
                             from unnest(x.backs) with ordinality y(v, n)) c
                    where c.v is not null and lower(c.v) is distinct from lower(x.main)
                    order by lower(c.v), c.n) b)) end order by x.n), '[]'::jsonb)
    from (select e.it, e.n, k.backs,
                 case when lower(btrim(e.it ->> 'vendor')) = lower(p_from) then p_to else e.it ->> 'vendor' end as main,
                 coalesce(lower(btrim(e.it ->> 'vendor')) = lower(p_from), false)
                   or exists (select 1 from unnest(k.backs) z where lower(btrim(z)) = lower(p_from)) as has
            from jsonb_array_elements(p_items) with ordinality e(it, n)
           cross join lateral (select mog.json_text_array(case when jsonb_typeof(e.it -> 'backups') = 'array' then e.it -> 'backups' else '[]'::jsonb end) as backs) k) x;
$$;

-- Does a library or a running LTO of the concept have this vendor name?
create or replace function mog.hq_name_used(p_concept text, p_name text)
returns boolean
language sql volatile
set search_path = ''
as $$
  select exists (select 1 from mog.library_items i
                  where i.concept = p_concept and (lower(i.vendor) = lower(p_name)
                     or exists (select 1 from unnest(i.backups) b where lower(b) = lower(p_name))))
      or exists (select 1 from mog.ltos l
                  where l.concept = p_concept and l.status = 'running' and mog.lto_swap_vendor(l.items, p_name, null) <> l.items);
$$;

-- A store renamed a vendor, and its remembered names followed (on update
-- cascade). One that now says what HQ says is dropped; an HQ name the store no
-- longer has is remembered under the new one. The store's save never fails
-- for what HQ remembers.
create or replace function mog.hq_links_follow(p_slug text, p_from text, p_to text)
returns void
language plpgsql volatile
set search_path = ''
as $$
begin
  delete from mog.hq_vendor_links k where k.slug = p_slug and k.vendor = p_to and lower(k.hq_name) = lower(p_to);
  insert into mog.hq_vendor_links (slug, hq_name, vendor)
  select s.slug, p_from, p_to from mog.stores s
   where s.slug = p_slug and lower(p_from) <> lower(p_to) and mog.hq_name_used(s.concept, p_from)
  on conflict do nothing;
exception when others then
  raise warning 'hq_links_follow % % to %: %', p_slug, p_from, p_to, sqlerrm;
end;
$$;

-- Apply ops to a store's tables (v16), an item's route written too (v21), and
-- a vendor's MarginEdge name (v29).
-- A vendor renamed: the route's vendor follows (on update cascade), as
-- its main vendor does; a vendor removed empties it (on delete set null).
-- v44: no change leaves a count-list row its item shouldn't have (audit
-- #130), or deletes a vendor or an area that still has items (#129).
-- v47: what HQ remembers of a renamed vendor (mog.hq_links_follow).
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
      perform mog.hq_links_follow(p_slug, op ->> 'from', op ->> 'to');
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


-- ---------------------------------------------------------------------
-- p_lto's action `vendor` (see the header)
-- ---------------------------------------------------------------------

-- Before any store changes: the names, and every running LTO that has `from`
-- at the version HQ loaded (rows locked).
create or replace function mog.lto_vendor_before(p_lto jsonb, p_changes jsonb)
returns void
language plpgsql volatile
set search_path = ''
as $$
declare
  v_how     text := p_lto ->> 'how';
  v_concept text := p_lto ->> 'concept';
  v_from    text := p_lto ->> 'from';
  v_to      text := p_lto ->> 'to';
  v_bad     text;
  v_n       integer := 0;
  r         mog.ltos;
begin
  if v_how is null or v_how not in ('rename', 'merge', 'remove') then
    raise exception 'REJECTED: a vendor name is renamed, merged or removed';
  end if;
  if coalesce(v_from, '') = '' or (v_how = 'remove') <> (v_to is null)
     or (v_how <> 'remove' and (v_to = '' or v_to <> mog.js_trim(v_to) or length(v_to) > 100 or v_to = v_from))
     or (v_how = 'merge' and lower(v_to) = lower(v_from)) then
    raise exception 'REJECTED: a vendor name becomes another one, of at most 100 characters';
  end if;
  if jsonb_typeof(p_lto -> 'ltos') is distinct from 'array' then
    raise exception 'REJECTED: the LTOs'' versions are missing';
  end if;
  select c ->> 'slug' into v_bad from jsonb_array_elements(p_changes) c
   where not exists (select 1 from mog.stores s where s.slug = c ->> 'slug' and s.concept = v_concept) limit 1;
  if found then
    raise exception 'REJECTED: % isn''t a % store', coalesce(v_bad, '(no store)'), coalesce(v_concept, '(none)');
  end if;
  if not mog.hq_name_used(v_concept, v_from)
     and not exists (select 1 from mog.hq_vendor_links k join mog.stores s on s.slug = k.slug
                      where s.concept = v_concept and lower(k.hq_name) = lower(v_from)) then
    raise exception 'CONFLICT: "%" isn''t one of HQ''s vendor names any more', v_from;
  end if;
  if v_how = 'rename' and lower(v_to) <> lower(v_from) and mog.hq_name_used(v_concept, v_to) then
    raise exception 'CONFLICT: "%" is one of HQ''s vendor names now', v_to;
  end if;
  for r in select l.* from mog.ltos l
            where l.concept = v_concept
              and (l.id in (select x ->> 'id' from jsonb_array_elements(p_lto -> 'ltos') x)
                   or (l.status = 'running' and mog.lto_swap_vendor(l.items, v_from, null) <> l.items))
            order by l.id for update loop
    v_n := v_n + 1;
    if r.status <> 'running' or not exists (select 1 from jsonb_array_elements(p_lto -> 'ltos') x
                                             where x ->> 'id' = r.id and x -> 'version' = to_jsonb(r.version)) then
      raise exception 'CONFLICT: LTO "%" was sent or changed since HQ loaded it', r.name;
    end if;
    if v_how = 'remove' and exists (select 1 from jsonb_array_elements(r.items) i where lower(btrim(i ->> 'vendor')) = lower(v_from)) then
      raise exception 'REJECTED: "%" is a main vendor in LTO "%"', v_from, r.name;
    end if;
  end loop;
  if v_n <> jsonb_array_length(p_lto -> 'ltos') then
    raise exception 'CONFLICT: an LTO with "%" isn''t there any more', v_from;
  end if;
end;
$$;

-- After the stores and the libraries changed: the LTOs' items, then what HQ
-- remembers at each store of the concept.
create or replace function mog.lto_vendor_after(p_lto jsonb)
returns void
language plpgsql volatile
set search_path = ''
as $$
declare
  v_how     text := p_lto ->> 'how';
  v_concept text := p_lto ->> 'concept';
  v_from    text := p_lto ->> 'from';
  v_to      text := p_lto ->> 'to';
  r         record;
begin
  update mog.ltos l set items = mog.lto_swap_vendor(l.items, v_from, v_to), version = l.version + 1
   where l.concept = v_concept and l.status = 'running' and mog.lto_swap_vendor(l.items, v_from, null) <> l.items;
  if lower(v_to) is distinct from lower(v_from) and mog.hq_name_used(v_concept, v_from) then
    raise exception 'CONFLICT: a library has "%" on an item HQ hadn''t loaded', v_from;
  end if;
  for r in select s.slug, coalesce(k.vendor, v.name) as calls
             from mog.stores s
             left join mog.hq_vendor_links k on k.slug = s.slug and lower(k.hq_name) = lower(v_from)
             left join mog.vendors v on v.slug = s.slug and lower(v.name) = lower(v_from)
            where s.concept = v_concept and coalesce(k.vendor, v.name) is not null
            order by s.slug loop
    delete from mog.hq_vendor_links k where k.slug = r.slug and lower(k.hq_name) = lower(v_from);
    if v_how <> 'remove' and lower(r.calls) <> lower(v_to)
       and (v_how = 'rename' or not exists (select 1 from mog.vendors v where v.slug = r.slug and lower(v.name) = lower(v_to))) then
      insert into mog.hq_vendor_links (slug, hq_name, vendor) values (r.slug, v_to, r.calls) on conflict do nothing;
    end if;
  end loop;
end;
$$;

-- Before any store changes. send: the LTO is new, named, of one concept,
-- and created here so its items can name it. more / end / rollback /
-- standard: it exists, is running and is at the version HQ loaded (row
-- locked). Every store a change is for is one the action is about.
-- vendor (schema v47): mog.lto_vendor_before.
-- Raises CONFLICT: / REJECTED: for mog_hq_apply.
create or replace function mog.lto_before(p_by text, p_lto jsonb, p_changes jsonb)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_act     text := p_lto ->> 'action';
  v_id      text := p_lto ->> 'id';
  v_row     mog.ltos;
  v_name    text;
  v_concept text;
  v_slugs   text[];
  v_sent    text[];
  v_bad     text;
begin
  if p_lto is null then
    return;
  end if;
  if v_act = 'vendor' then
    perform mog.lto_vendor_before(p_lto, p_changes);
    return;
  end if;
  if v_act is null or v_act not in ('send', 'more', 'end', 'rollback', 'standard') then
    raise exception 'REJECTED: an LTO''s action is send, more, end, rollback or standard';
  end if;
  if v_id is null or v_id !~ '^lto_[a-z0-9]{8,40}$' then
    raise exception 'REJECTED: no LTO called %', coalesce(v_id, '(none)');
  end if;
  select coalesce(array_agg(distinct c ->> 'slug'), '{}') into v_slugs
    from jsonb_array_elements(p_changes) c
   where case when jsonb_typeof(c -> 'ops') = 'array' then jsonb_array_length(c -> 'ops') else 1 end > 0;

  if v_act in ('send', 'more') then
    if jsonb_typeof(p_lto -> 'stores') is distinct from 'array' or jsonb_array_length(p_lto -> 'stores') = 0
       or jsonb_array_length(p_lto -> 'stores') > 50 then
      raise exception 'REJECTED: an LTO goes to 1 to 50 stores';
    end if;
    select coalesce(array_agg(s ->> 'slug'), '{}') into v_sent from jsonb_array_elements(p_lto -> 'stores') s;
    select x into v_bad from unnest(v_slugs) x where not (x = any (v_sent)) limit 1;
    if v_bad is not null then
      raise exception 'REJECTED: a change at %, which the LTO isn''t going to', v_bad;
    end if;
  end if;

  if v_act = 'send' then
    v_concept := p_lto ->> 'concept';
    v_name := mog.js_trim(p_lto ->> 'name');
    if v_concept is null or v_concept !~ '^[a-z0-9-]{1,30}$' then
      raise exception 'REJECTED: no concept called %', coalesce(v_concept, '(none)');
    end if;
    if v_name = '' or length(v_name) > 80 then
      raise exception 'REJECTED: an LTO needs a name of at most 80 characters';
    end if;
    if jsonb_typeof(p_lto -> 'items') is distinct from 'array' or jsonb_array_length(p_lto -> 'items') > 200 then
      raise exception 'REJECTED: an LTO''s items are a list of at most 200';
    end if;
    if exists (select 1 from mog.ltos l where l.id = v_id) then
      raise exception 'REJECTED: that LTO was already sent';
    end if;
    insert into mog.ltos (id, concept, name, items, created_by)
    values (v_id, v_concept, v_name, p_lto -> 'items', p_by);
  else
    select * into v_row from mog.ltos l where l.id = v_id for update;
    if not found then
      raise exception 'REJECTED: no LTO called %', v_id;
    end if;
    if v_row.status <> 'running' then
      raise exception 'REJECTED: LTO "%" is % already', v_row.name,
        case v_row.status when 'ended' then 'ended' when 'rolledback' then 'rolled back' else 'standard' end;
    end if;
    if jsonb_typeof(p_lto -> 'version') is distinct from 'number' or v_row.version <> (p_lto ->> 'version')::numeric then
      raise exception 'CONFLICT: LTO "%" was changed since HQ loaded it (by %)', v_row.name,
        coalesce(v_row.status_by, v_row.created_by);
    end if;
    v_concept := v_row.concept;
    if v_act = 'more' then
      select x into v_bad from unnest(v_sent) x
       where exists (select 1 from mog.lto_stores s where s.lto_id = v_id and s.slug = x) limit 1;
      if v_bad is not null then
        raise exception 'REJECTED: LTO "%" already went to %', v_row.name, v_bad;
      end if;
    else
      select x into v_bad from unnest(v_slugs) x
       where not exists (select 1 from mog.lto_stores s where s.lto_id = v_id and s.slug = x) limit 1;
      if v_bad is not null then
        raise exception 'REJECTED: LTO "%" never went to %', v_row.name, v_bad;
      end if;
    end if;
  end if;

  if v_act in ('send', 'more') then
    select x into v_bad from unnest(v_sent) x
     where not exists (select 1 from mog.stores s where s.slug = x and s.concept = v_concept) limit 1;
    if v_bad is not null then
      raise exception 'REJECTED: % isn''t a % store', coalesce(v_bad, '(no store)'), v_concept;
    end if;
  end if;
end;
$$;

-- After the stores changed. send / more: one row per store, with the
-- change that sent it (p_out is mog_hq_apply's [{ slug, changeId }]), the
-- vendors it added and the backups it added there. end / rollback /
-- standard: the new status. Returns { id, status, version }, or null.
-- vendor (schema v47): mog.lto_vendor_after.
create or replace function mog.lto_after(p_by text, p_lto jsonb, p_out jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_act text := p_lto ->> 'action';
  v_id  text := p_lto ->> 'id';
  s     jsonb;
begin
  if p_lto is null then
    return null;
  end if;
  if v_act = 'vendor' then
    perform mog.lto_vendor_after(p_lto);
    return null;
  end if;
  if v_act in ('send', 'more') then
    for s in select x from jsonb_array_elements(p_lto -> 'stores') x loop
      if jsonb_typeof(s) is distinct from 'object'
         or jsonb_typeof(coalesce(s -> 'vendorsAdded', '[]'::jsonb)) <> 'array'
         or jsonb_typeof(coalesce(s -> 'backupsAdded', '[]'::jsonb)) <> 'array'
         or jsonb_array_length(coalesce(s -> 'backupsAdded', '[]'::jsonb)) > 2000 then
        raise exception 'REJECTED: each store of an LTO is { slug, vendorsAdded, backupsAdded }';
      end if;
      insert into mog.lto_stores (lto_id, slug, sent_by, change_id, vendors_added, backups_added)
      values (v_id, s ->> 'slug', p_by,
              (select (o ->> 'changeId')::bigint from jsonb_array_elements(p_out) o where o ->> 'slug' = s ->> 'slug'),
              mog.json_text_array(coalesce(s -> 'vendorsAdded', '[]'::jsonb)),
              coalesce(s -> 'backupsAdded', '[]'::jsonb));
    end loop;
    if v_act = 'more' then
      update mog.ltos l set version = l.version + 1 where l.id = v_id;
    end if;
  else
    update mog.ltos l
       set status = case v_act when 'end' then 'ended' when 'rollback' then 'rolledback' else 'standard' end,
           status_at = now(), status_by = p_by, version = l.version + 1
     where l.id = v_id;
  end if;
  return (select jsonb_build_object('id', l.id, 'status', l.status, 'version', l.version) from mog.ltos l where l.id = v_id);
end;
$$;


-- ---------------------------------------------------------------------
-- HQ's read and its save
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
  -- slug order so two HQ saves never wait on each other in a circle. v47: the
  -- stores whose remembered names it writes too.
  perform 1 from mog.stores s
   where s.slug in (select c ->> 'slug' from jsonb_array_elements(p_changes) c
                    union select k ->> 'slug' from jsonb_array_elements(coalesce(p_links, '[]'::jsonb)) k)
      or (p_lto ->> 'action' = 'vendor' and s.concept = p_lto ->> 'concept')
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

-- v12's read, plus every LTO with the stores it went to; v26 HQ → Stores'
-- fields; v40 who last edited each store; v46 each library item's id and older names;
-- v47 `schema`, this file's number.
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
    'name', v_name, 'schema', 47,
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
