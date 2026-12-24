-- =====================================================================
-- MOG on Supabase — schema v47   (run AFTER schema.sql and v2 to v46)
-- =====================================================================
-- HQ audit 2026-12-24, P1 6, 7, 17 and 18 (docs/MOG_HQ_Audit_2026_12_24.md):
--   6, 7  HQ renames, merges and removes one of its vendor names in one save,
--         and what it remembers of a store follows when that store renames
--         the vendor;
--   17    a store's time zone is changed in HQ, and a real store that closed
--         is archived and brought back;
--   18    a running LTO is edited, and a finished one archived.
--
-- ---- 6 and 7: the vendor names ----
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
--     update cascade). New: one of a name HQ uses that now says what HQ says too is
--     dropped, and when nothing was remembered for the old name and it is an HQ
--     name of the store's concept (a library or a running LTO has it), it is
--     remembered under the new one. A name remembered by itself like that
--     (`gives_way`; one picked in HQ isn't) goes again when the store gets a
--     vendor of exactly HQ's name. What an LTO added at the store
--     (mog.lto_stores) follows the rename, so a roll back still finds it. The
--     store's answer, its change log and Undo are as before, and nothing in
--     here can make its save fail.
--   * mog_hq_apply locks the stores of p_links and, for this action, every
--     store of the concept too, so that it and a store's rename wait for each
--     other in one order.
--   * mog_hq_data sends `schema`: 47, so HQ's page knows what it can offer.
--
-- ---- 17: a store's time zone, and archiving it ----
--
--   * mog_hq_stores' `edit` takes `timeZone`. The store's day ends at midnight
--     there. Refused: a name Postgres doesn't know, and a change at an hour
--     when the new zone puts the store on another date than it is on now, so
--     no day is closed twice or left out.
--   * mog_hq_stores' `archivePreview`, `archive` (the store's name typed in
--     `confirm`) and `unarchive`: mog.stores.archived_at and archived_by, null
--     at every store until HQ archives one. A real store only (a test store is
--     deleted). Refused while an order or a delivery of Happy Supply is open,
--     or a place of Happy Supply is held at it. Archived:
--       - no close, recap, unscanned-invoices email, watch or alert has it;
--       - every session of it ends, and a sign-in (PIN, manager PIN, Manage,
--         Store Reports' link) answers `Unknown store`, as for a store that
--         isn't there; it isn't the other side of a BOH / FOH pair;
--       - HQ can't edit it or save items to it. An LTO it has can still be
--         edited, ended, rolled back or made standard, and does so there too;
--       - nothing it has is changed: PIN, flags, items, counts, orders.
--     Brought back it is as it was. When its day is over by then, it goes on
--     from today: the days in between, and a recap still owed, are left.
--     The manager PIN is still set at an archived store. Its other side opens
--     only with its own PIN from then on (`pairWas` in the answer, `pair` once
--     it's back), and a day it had counts for that is never closed is named
--     (`skipped`).
--
-- ---- 18: an LTO edited, and archived ----
--
--   * mog_hq_apply's p_lto takes three more actions, each with the LTO's
--     version (CONFLICT when it isn't that any more):
--       `edit`       a running one: its name and items as they become, and in
--                    `stores` the vendors and backups this added there, on top
--                    of what sending it added. The stores' own changes are in
--                    p_changes, only at stores it went to. `takenOut`: the
--                    names of the items edits took out, kept in
--                    mog.ltos.taken_out (a store's item keeps the LTO's id);
--       `archive`, `unarchive`  a finished one: mog.ltos.archived_at and
--                    archived_by. Nothing at a store changes.
--
-- Run it before HQ's page of this release is pushed. The page before it keeps
-- working, and the new one works on v46 without what this file adds.
--
-- Replaces, same signatures: mog.editor_apply_ops (from v44), mog.lto_before
-- and mog.lto_after (from v14), public.mog_hq_apply (from v45),
-- public.mog_hq_data (from v46); mog.night_due, mog.night_problems and
-- mog.unscanned_claim (from v42), mog.night_recap_claim and mog.night_close
-- (from v23), mog.store_side_mates, public.mog_login and
-- public.mog_editor_login (from v41), public.mog_sr_signin (from v38),
-- public.mog_sr_signin_new and mog.store_edit (from v44), mog.wh_state and
-- mog.wh_routes_json (from v21), public.mog_hq_stores (from v40).
-- Adds: mog.lto_swap_vendor, mog.hq_name_used, mog.hq_links_follow,
-- mog.lto_vendor_before, mog.lto_vendor_after, mog.store_archive,
-- mog.store_unarchive; mog.stores.archived_at and archived_by; mog.ltos
-- .archived_at, archived_by, edited_at, edited_by and taken_out;
-- mog.hq_vendor_links.gives_way.
--
-- Rollback: bring back every archived store first (select slug from mog.stores
-- where archived_at is not null), then the replaced functions from the files
-- named; the new functions and columns can stay.
-- Running this file changes no row. Re-running is safe.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mog_hq_library_log(text, text, text, bigint)') is null then
    raise exception 'Run schema_v46.sql (and everything before it) first.';
  end if;
end;
$$;

alter table mog.stores add column if not exists archived_at timestamptz;   -- null: in use
alter table mog.stores add column if not exists archived_by text;
alter table mog.ltos   add column if not exists archived_at timestamptz;   -- null: in HQ's list
alter table mog.ltos   add column if not exists archived_by text;
alter table mog.ltos   add column if not exists edited_at   timestamptz;   -- the last edit while it ran
alter table mog.ltos   add column if not exists edited_by   text;
alter table mog.ltos   add column if not exists taken_out   text[] not null default '{}';   -- names of items edits took out
alter table mog.hq_vendor_links add column if not exists gives_way boolean not null default false;   -- remembered by itself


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
-- cascade). One that HQ uses and that now says what HQ says is dropped (one it
-- doesn't use stays, so an Undo finds it); an HQ name the store no longer has
-- is remembered under the new one, until the store has a vendor of that name
-- again (gives_way). What an LTO added there follows. The store's save never
-- fails for what HQ remembers.
create or replace function mog.hq_links_follow(p_slug text, p_from text, p_to text)
returns void
language plpgsql volatile
set search_path = ''
as $$
begin
  update mog.lto_stores t
     set vendors_added = array_replace(t.vendors_added, p_from, p_to),
         backups_added = (select coalesce(jsonb_agg(case when (e.x -> 'vendors') ? p_from
                                   then e.x || jsonb_build_object('vendors', to_jsonb(array_replace(mog.json_text_array(e.x -> 'vendors'), p_from, p_to)))
                                   else e.x end order by e.n), '[]'::jsonb)
                            from jsonb_array_elements(t.backups_added) with ordinality e(x, n))
   where t.slug = p_slug
     and (p_from = any (t.vendors_added) or exists (select 1 from jsonb_array_elements(t.backups_added) b where (b -> 'vendors') ? p_from));
  delete from mog.hq_vendor_links k
   where k.slug = p_slug and lower(k.hq_name) = lower(p_to)
     and (k.gives_way or (k.vendor = p_to and (select mog.hq_name_used(s.concept, p_to) from mog.stores s where s.slug = p_slug)));
  if lower(p_from) <> lower(p_to) then
    insert into mog.hq_vendor_links (slug, hq_name, vendor)
    select s.slug, p_from, p_to from mog.stores s
     where s.slug = p_slug and mog.hq_name_used(s.concept, p_from)
    on conflict do nothing;
    -- The one just made, or one that said the same as HQ until now.
    update mog.hq_vendor_links k set gives_way = true
     where k.slug = p_slug and lower(k.hq_name) = lower(p_from) and k.vendor = p_to;
  end if;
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
-- v47: what HQ remembers of a renamed vendor (mog.hq_links_follow), and a
-- vendor added under exactly HQ's name.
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
        delete from mog.hq_vendor_links k where k.slug = p_slug and k.gives_way and lower(k.hq_name) = lower(v_a ->> 'name');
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
  for r in select s.slug, coalesce(k.vendor, v.name) as calls, k.gives_way as by_itself
             from mog.stores s
             left join mog.hq_vendor_links k on k.slug = s.slug and lower(k.hq_name) = lower(v_from)
             left join mog.vendors v on v.slug = s.slug and lower(v.name) = lower(v_from)
            where s.concept = v_concept and coalesce(k.vendor, v.name) is not null
            order by s.slug loop
    delete from mog.hq_vendor_links k where k.slug = r.slug and lower(k.hq_name) = lower(v_from);
    if v_how <> 'remove' and lower(r.calls) <> lower(v_to)
       and (v_how = 'rename' or not exists (select 1 from mog.vendors v where v.slug = r.slug and lower(v.name) = lower(v_to))) then
      -- A name picked in HQ stays picked; one the store simply had gives way.
      insert into mog.hq_vendor_links (slug, hq_name, vendor, gives_way)
      values (r.slug, v_to, r.calls, (coalesce(r.by_itself, true) or lower(r.calls) = lower(v_from))
              and not exists (select 1 from mog.vendors v where v.slug = r.slug and lower(v.name) = lower(v_to)))
      on conflict do nothing;
    end if;
  end loop;
end;
$$;

-- Before any store changes. send: the LTO is new, named, of one concept,
-- and created here so its items can name it. more / end / rollback /
-- standard: it exists, is running and is at the version HQ loaded (row
-- locked). Every store a change is for is one the action is about.
-- Schema v47: vendor: mog.lto_vendor_before; edit, archive and unarchive (the
-- last two on a finished LTO, and they change no store); nothing is sent to an
-- archived store.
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
  if v_act is null or v_act not in ('send', 'more', 'end', 'rollback', 'standard', 'edit', 'archive', 'unarchive') then
    raise exception 'REJECTED: an LTO''s action is send, more, edit, end, rollback, standard, archive or unarchive';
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

  if v_act in ('send', 'edit') then
    v_name := mog.js_trim(p_lto ->> 'name');
  end if;
  if v_act = 'edit' then
    if coalesce(v_name, '') = '' or length(v_name) > 80 then
      raise exception 'REJECTED: an LTO needs a name of at most 80 characters';
    end if;
    if jsonb_typeof(p_lto -> 'items') is distinct from 'array' or jsonb_array_length(p_lto -> 'items') not between 1 and 200 then
      raise exception 'REJECTED: an LTO''s items are a list of 1 to 200';
    end if;
    if jsonb_typeof(p_lto -> 'stores') is distinct from 'array' then
      raise exception 'REJECTED: what the edit added at the stores is missing';
    end if;
    if jsonb_typeof(coalesce(p_lto -> 'takenOut', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_lto -> 'takenOut', '[]'::jsonb)) > 2000 then
      raise exception 'REJECTED: the names taken out of an LTO are a list of at most 2000';
    end if;
    select s ->> 'slug' into v_bad from jsonb_array_elements(p_lto -> 'stores') s
     where not exists (select 1 from mog.lto_stores x where x.lto_id = v_id and x.slug = s ->> 'slug') limit 1;
    if found then
      raise exception 'REJECTED: this LTO never went to %', coalesce(v_bad, '(no store)');
    end if;
  end if;

  if v_act = 'send' then
    v_concept := p_lto ->> 'concept';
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
    if v_act in ('archive', 'unarchive') then
      if v_row.status = 'running' then
        raise exception 'REJECTED: LTO "%" is running: end it first', v_row.name;
      end if;
    elsif v_row.status <> 'running' then
      raise exception 'REJECTED: LTO "%" is % already', v_row.name,
        case v_row.status when 'ended' then 'ended' when 'rolledback' then 'rolled back' else 'standard' end;
    end if;
    if jsonb_typeof(p_lto -> 'version') is distinct from 'number' or v_row.version <> (p_lto ->> 'version')::numeric then
      raise exception 'CONFLICT: LTO "%" was changed since HQ loaded it (by %)', v_row.name,
        coalesce(v_row.archived_by, v_row.status_by, v_row.edited_by, v_row.created_by);
    end if;
    v_concept := v_row.concept;
    if v_act = 'more' then
      select x into v_bad from unnest(v_sent) x
       where exists (select 1 from mog.lto_stores s where s.lto_id = v_id and s.slug = x) limit 1;
      if v_bad is not null then
        raise exception 'REJECTED: LTO "%" already went to %', v_row.name, v_bad;
      end if;
    elsif v_act in ('archive', 'unarchive') then
      if cardinality(v_slugs) > 0 then
        raise exception 'REJECTED: archiving an LTO changes no store';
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
    select s.location into v_bad from mog.stores s where s.slug = any (v_sent) and s.archived_at is not null limit 1;
    if found then
      raise exception 'REJECTED: % is archived: bring it back on the Stores page first', v_bad;
    end if;
  end if;
end;
$$;

-- After the stores changed. send / more: one row per store, with the
-- change that sent it (p_out is mog_hq_apply's [{ slug, changeId }]), the
-- vendors it added and the backups it added there. end / rollback /
-- standard: the new status. Returns { id, status, version }, or null.
-- Schema v47: vendor: mog.lto_vendor_after; edit: the name, the items, and what
-- the edit added at a store on top of what sending it added (a roll back takes
-- both off), and the names it took out; archive and unarchive.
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
  elsif v_act = 'edit' then
    for s in select x from jsonb_array_elements(p_lto -> 'stores') x loop
      update mog.lto_stores t
         set vendors_added = t.vendors_added || mog.json_text_array(coalesce(s -> 'vendorsAdded', '[]'::jsonb)),
             backups_added = t.backups_added || coalesce(s -> 'backupsAdded', '[]'::jsonb)
       where t.lto_id = v_id and t.slug = s ->> 'slug';
    end loop;
    update mog.ltos l
       set name = mog.js_trim(p_lto ->> 'name'), items = p_lto -> 'items',
           taken_out = case when p_lto ? 'takenOut' then mog.json_text_array(p_lto -> 'takenOut') else l.taken_out end,
           edited_at = now(), edited_by = p_by, version = l.version + 1
     where l.id = v_id;
  elsif v_act in ('archive', 'unarchive') then
    update mog.ltos l
       set archived_at = case when v_act = 'archive' then now() end,
           archived_by = case when v_act = 'archive' then p_by end, version = l.version + 1
     where l.id = v_id;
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
      -- v47: an archived store changes only with an LTO it has.
      if coalesce(p_lto ->> 'action', '') not in ('edit', 'end', 'rollback', 'standard')
         and exists (select 1 from mog.stores s where s.slug = v_slug and s.archived_at is not null) then
        raise exception 'REJECTED: % is archived: bring it back on the Stores page first',
          (select coalesce(s.location, s.slug) from mog.stores s where s.slug = v_slug);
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
-- v47 `schema`, this file's number, and on an archived store or LTO, and an edited
-- LTO, when and by whom, and what edits took out of it (not there otherwise).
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
             || case when s.archived_at is null then '{}'::jsonb
                     else jsonb_build_object('archivedAt', s.archived_at, 'archivedBy', s.archived_by) end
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
             || case when l.archived_at is null then '{}'::jsonb
                     else jsonb_build_object('archivedAt', l.archived_at, 'archivedBy', l.archived_by) end
             || case when l.edited_at is null then '{}'::jsonb
                     else jsonb_build_object('editedAt', l.edited_at, 'editedBy', l.edited_by, 'takenOut', to_jsonb(l.taken_out)) end
             order by l.created_at desc, l.id)
        from mog.ltos l), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'at', c.at, 'by', c.by_name, 'label', c.label,
                                          'undoneBy', c.undone_by) order by c.id desc)
        from (select * from mog.change_log x where x.by_name like 'HQ · %' order by x.id desc limit 50) c), '[]'::jsonb)));
end;
$$;


-- ---------------------------------------------------------------------
-- A store's time zone, and archiving a store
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
  v_zone    text;
  v_loc     text;
  v_changed text[] := '{}';
  v_was     text := mog.store_sibling(v_slug);
  v_pair    text;
begin
  select * into v_st from mog.stores s where s.slug = v_slug for update;
  if not found then
    raise exception 'REJECTED: there''s no store %', coalesce(nullif(v_slug, ''), '(none)');
  end if;
  if v_st.archived_at is not null then
    raise exception 'REJECTED: % is archived: bring it back first', coalesce(v_st.location, v_slug);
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
  -- v47: the store's day ends at midnight in its zone (mog.night_due). A change
  -- that moves it to another date would close a day twice or leave one out.
  v_zone := case when p_row ? 'timeZone' then btrim(coalesce(p_row ->> 'timeZone', '')) else mog.store_tz(v_slug) end;
  if v_zone <> mog.store_tz(v_slug) then
    if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_zone) then
      raise exception 'REJECTED: % isn''t a time zone', coalesce(nullif(v_zone, ''), '(none)');
    end if;
    if (now() at time zone v_zone)::date <> (now() at time zone mog.store_tz(v_slug))::date then
      raise exception 'REJECTED: it''s another date there right now, so the store would close a day twice or leave one out. Try again during the day';
    end if;
    v_changed := v_changed || 'zone'::text;
  end if;

  if v_st.location is distinct from v_loc then v_changed := v_changed || 'name'::text; end if;
  if v_st.abbr is distinct from v_abbr then v_changed := v_changed || 'code'::text; end if;
  if v_st.address is distinct from v_address then v_changed := v_changed || 'address'::text; end if;
  if v_st.is_test is distinct from v_test then v_changed := v_changed || 'test'::text; end if;

  if cardinality(v_changed) > 0 then
    update mog.stores
       set location = v_loc, abbr = v_abbr, address = v_address, is_test = v_test,
           time_zone = case when 'zone' = any (v_changed) then v_zone else time_zone end,
           edited_at = now(), edited_by = p_by
     where slug = v_slug;
  end if;
  -- The phones' catalog carries the name, the code and the zone.
  if v_changed && array['name', 'code', 'zone'] then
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

-- HQ archives a real store that closed (HQ audit P1, 17). p_confirm null: only
-- the checks, for the step before it. Everything the store has stays, its PIN
-- and its switches too; its sessions end here. A second press after a lost
-- answer finds it archived and says so. pairWas: its other side, which only its
-- own PIN opens from then on.
create or replace function mog.store_archive(p_by text, p_slug text, p_confirm text)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  s      mog.stores%rowtype;
  v_what text;
  v_pair jsonb;
begin
  select * into s from mog.stores where slug = lower(btrim(coalesce(p_slug, ''))) for update;
  if not found then
    raise exception 'REJECTED: there''s no store %', coalesce(nullif(btrim(p_slug), ''), '(none)');
  end if;
  if coalesce(s.is_test, false) then
    raise exception 'REJECTED: % is a test store: delete it instead', s.location;
  end if;
  if s.archived_at is not null then
    raise exception 'REJECTED: % is archived already (by %)', s.location, s.archived_by;
  end if;
  select string_agg(o.number, ', ' order by o.number) into v_what
    from mog.wh_orders o where o.slug = s.slug and o.held_at is null and o.status in ('sent', 'shipped');
  if v_what is not null then
    raise exception 'REJECTED: % has a Happy Supply order that isn''t finished (%): receive or cancel it first', s.location, v_what;
  end if;
  select string_agg(o.number, ', ' order by o.number) into v_what
    from mog.wh_orders o where o.slug = s.slug and o.held_at is not null and o.status = 'ordered';
  if v_what is not null then
    raise exception 'REJECTED: % has a delivery that isn''t checked in (%): check it in first', s.location, v_what;
  end if;
  select l.name into v_what from mog.wh_locations l where l.held_store = s.slug order by l.name limit 1;
  if v_what is not null then
    raise exception 'REJECTED: the Happy Supply place % is held at %: move it to another store first', v_what, s.location;
  end if;
  v_pair := coalesce((select jsonb_build_object('pairWas', o.location) from mog.stores o where o.slug = mog.store_sibling(s.slug)), '{}'::jsonb);
  if p_confirm is null then
    return jsonb_build_object('slug', s.slug, 'location', s.location, 'archived', false) || v_pair;
  end if;
  -- A curly or a straight apostrophe is the same to the person typing.
  if lower(regexp_replace(translate(btrim(p_confirm), chr(8216) || chr(8217), ''''''), '\s+', ' ', 'g'))
     <> lower(translate(s.location, chr(8216) || chr(8217), '''''')) then
    raise exception 'REJECTED: type % to archive it', s.location;
  end if;
  update mog.stores set archived_at = now(), archived_by = p_by where slug = s.slug;
  delete from mog.sessions where slug = s.slug;
  return jsonb_build_object('slug', s.slug, 'location', s.location, 'archived', true) || v_pair;
end;
$$;

-- Back as it was. Archived and brought back on one day, nothing else changes.
-- Else the store's day is over and its phones were off: it goes on from today,
-- as a new cycle starts (mog.close_cycle), and no close or recap of the days
-- before runs: `skipped` is the day it was in, when it has counts of it.
-- `pair` is its other side again. Pressed again after a lost answer it changes
-- nothing.
create or replace function mog.store_unarchive(p_by text, p_slug text)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  s      mog.stores%rowtype;
  v_day  date;
  v_skip date;
begin
  select * into s from mog.stores where slug = lower(btrim(coalesce(p_slug, ''))) for update;
  if not found then
    raise exception 'REJECTED: there''s no store %', coalesce(nullif(btrim(p_slug), ''), '(none)');
  end if;
  if s.archived_at is not null then
    v_day := mog.night_local(s.slug, now())::date;
    select t.cycle_date into v_skip from mog.store_state t
     where t.slug = s.slug and t.cycle_date < v_day
       and exists (select 1 from mog.counts c where c.slug = t.slug and c.cycle_date = t.cycle_date and c.on_hand is not null);
    update mog.store_state
       set cycle_date = v_day, day_of_week = to_char(v_day, 'Dy'), emergency_override = false,
           vendor_picks = '{}'::jsonb, todays_log = '[]'::jsonb, updated_at = now(),
           recap_due = null, recap_tries = 0, recap_next_at = null
     where slug = s.slug and cycle_date < v_day;
    update mog.stores set archived_at = null, archived_by = null where slug = s.slug;
  end if;
  return jsonb_build_object('slug', s.slug, 'location', s.location, 'archived', false,
    'cycleDate', (select to_char(t.cycle_date, 'YYYY-MM-DD') from mog.store_state t where t.slug = s.slug))
    || coalesce((select jsonb_build_object('pair', o.location) from mog.stores o where o.slug = mog.store_sibling(s.slug)), '{}'::jsonb)
    || case when v_skip is null then '{}'::jsonb else jsonb_build_object('skipped', to_char(v_skip, 'YYYY-MM-DD')) end;
end;
$$;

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
    elsif p_action = 'archivePreview' then
      v_out := mog.store_archive(v_name, p_row ->> 'slug', null);
    elsif p_action = 'archive' then
      v_out := mog.store_archive(v_name, p_row ->> 'slug', coalesce(p_row ->> 'confirm', ''));
    elsif p_action = 'unarchive' then
      v_out := mog.store_unarchive(v_name, p_row ->> 'slug');
    else
      raise exception 'REJECTED: HQ can create or edit a store, set a PIN or the manager PIN, or archive a store or delete a test store';
    end if;
  exception when others then
    return mog.wh_error(sqlerrm);
  end;
  return jsonb_build_object('ok', true, 'data', v_out);
end;
$$;


-- ---------------------------------------------------------------------
-- What leaves an archived store out: the night, the sign-ins, the other side
-- of a pair, and Happy Supply's lists
-- ---------------------------------------------------------------------

-- What the night owes, as [{ slug, step }], closes first:
--   close     a store Supabase closes whose cycle is behind its own today,
--             from midnight its time.
--   recap     a recap a close of ours owes, under 3 tries, its 15 minutes up.
--   shadow    a store Apps Script still closes, between 3:00 and 3:20 AM its
--             time, once per cycle.
--   backup    (v24, slug null) the backup watchdog's alert.
--   alert     (v31, slug null) the maintainer's alert.
--   unscanned (v33) this store's weekly unscanned-invoices email: Sunday from
--             8:00 AM New York, a MarginEdge-linked store that is not a test
--             store, with the switch on (v42, mog.stores.unscanned_on), an
--             active GM and a feed that isn't behind, and this Sunday not yet
--             sent, quiet or given up, and not waiting out its 15 minutes.
create or replace function mog.night_due(p_at timestamptz default now())
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', d.slug, 'step', d.step) order by d.ord, d.slug), '[]'::jsonb)
    from (
      select s.slug, 'close' as step, 1 as ord
        from mog.stores s
        join mog.store_state st on st.slug = s.slug
        join mog.catalog c on c.slug = s.slug
       where s.close_direct and s.archived_at is null
         and st.cycle_date < mog.night_local(s.slug, p_at)::date
      union all
      select st.slug, 'recap', 2
        from mog.store_state st
        join mog.stores s on s.slug = st.slug and s.archived_at is null
       where st.recap_due is not null and st.recap_tries < 3
         and (st.recap_next_at is null or st.recap_next_at <= p_at)
      union all
      select s.slug, 'shadow', 3
        from mog.stores s
        join mog.store_state st on st.slug = s.slug
        join mog.catalog c on c.slug = s.slug
       where not s.close_direct and not s.is_test and s.archived_at is null
         and st.cycle_date < mog.night_local(s.slug, p_at)::date
         and mog.night_local(s.slug, p_at)::time >= time '03:00'
         and mog.night_local(s.slug, p_at)::time <  time '03:20'
         and not exists (select 1 from mog.night_log g
                          where g.slug = s.slug and g.step = 'shadow' and g.cycle_date = st.cycle_date)
      union all
      select null::text, 'backup', 4
       where coalesce((mog.backup_status(p_at) ->> 'due')::boolean, false)
      union all
      select null::text, 'alert', 5
       where jsonb_array_length(mog.night_alert_status(p_at)) > 0
      union all
      select s.slug, 'unscanned', 6
        from mog.stores s
       where mog.unscanned_open(p_at)
         and s.unscanned_on
         and not s.is_test and s.archived_at is null
         and exists (select 1 from mog.me_units u where u.slug = s.slug)
         and exists (select 1 from mog.recipients r
                      where r.slug = s.slug and r.active and r.gm and coalesce(btrim(r.email), '') <> '')
         and not exists (select 1 from mog.unscanned_runs g
                          where g.slug = s.slug and g.sunday = mog.unscanned_sunday(p_at)
                            and (g.state is not null or g.tries >= 3 or g.next_at > p_at))
         and not mog.unscanned_feed_stale(s.slug, p_at)
    ) d;
$$;

-- What is wrong at p_at, as [{ slug, kind, cycle, location, ... }], by store:
--   close  close_direct on and the cycle still behind the store's own today
--          an hour after its midnight: { failedTries, lastTry } from the
--          last 24 hours of mog.night_log (lastTry null: no close was even
--          tried);
--   recap  recap_due gave up (3 tries, the last one's 15 minutes up, not
--          sent): { tries, lastTry } from that cycle's last recap row;
-- and on a Sunday from 8:00 AM New York, for a store whose Sunday email is on
-- (v42, audit #109; cycle is that Sunday):
--   unscanned  this Sunday's email gave up, or was tried 3 times with no
--              outcome kept (each run died): { tries, sent, failed, lastTry };
--   feed       it's still owed, and MarginEdge's feed is behind:
--              { newestAt }, null when there is no invoice at all.
create or replace function mog.night_problems(p_at timestamptz default now())
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(p.j order by p.slug, p.kind), '[]'::jsonb)
    from (
      select s.slug, 'close' as kind, jsonb_build_object(
               'slug', s.slug, 'kind', 'close', 'cycle', to_char(st.cycle_date, 'YYYY-MM-DD'),
               'location', coalesce(s.location, ''),
               'failedTries', (select count(*) from mog.night_log g
                                where g.slug = s.slug and g.step = 'close' and not g.ok
                                  and g.at > p_at - interval '24 hours' and g.at <= p_at),
               'lastTry', (select jsonb_build_object('at', g.at, 'ok', g.ok,
                                                     'error', coalesce(g.detail ->> 'error', g.detail ->> 'reason'))
                             from mog.night_log g
                            where g.slug = s.slug and g.step = 'close'
                              and g.at > p_at - interval '24 hours' and g.at <= p_at
                            order by g.at desc, g.id desc limit 1)) as j
        from mog.stores s
        join mog.store_state st on st.slug = s.slug
        join mog.catalog c on c.slug = s.slug
       where s.close_direct and s.archived_at is null
         and st.cycle_date < (mog.night_local(s.slug, p_at) - interval '1 hour')::date
      union all
      select s.slug, 'recap', jsonb_build_object(
               'slug', s.slug, 'kind', 'recap', 'cycle', to_char(st.recap_due, 'YYYY-MM-DD'),
               'location', coalesce(s.location, ''), 'tries', st.recap_tries,
               'lastTry', (select jsonb_build_object('at', g.at, 'ok', g.ok,
                                                     'error', coalesce(g.detail -> 'errors' ->> 0, g.detail ->> 'error'),
                                                     'sent', g.detail -> 'sent', 'failed', g.detail -> 'failed')
                             from mog.night_log g
                            where g.slug = s.slug and g.step = 'recap' and g.cycle_date = st.recap_due and g.at <= p_at
                            order by g.at desc, g.id desc limit 1))
        from mog.stores s
        join mog.store_state st on st.slug = s.slug
       where st.recap_due is not null and st.recap_tries >= 3 and s.archived_at is null
         and st.recap_sent_for is distinct from st.recap_due
         and (st.recap_next_at is null or st.recap_next_at <= p_at)
      union all
      select s.slug, 'unscanned', jsonb_build_object(
               'slug', s.slug, 'kind', 'unscanned', 'cycle', to_char(g.sunday, 'YYYY-MM-DD'),
               'location', coalesce(s.location, ''), 'tries', g.tries, 'sent', g.sent, 'failed', g.failed,
               'lastTry', (select jsonb_build_object('at', l.at, 'ok', l.ok,
                                                     'error', coalesce(l.detail -> 'errors' ->> 0, l.detail ->> 'error'))
                             from mog.night_log l
                            where l.slug = s.slug and l.step = 'unscanned' and l.cycle_date = g.sunday and l.at <= p_at
                            order by l.at desc, l.id desc limit 1))
        from mog.stores s
        join mog.unscanned_runs g on g.slug = s.slug and g.sunday = mog.unscanned_sunday(p_at)
       where mog.unscanned_open(p_at) and s.unscanned_on and not s.is_test and s.archived_at is null
         and (g.state = 'gave_up'
              or (g.state is null and g.tries >= 3 and (g.next_at is null or g.next_at <= p_at)))
      union all
      select s.slug, 'feed', jsonb_build_object(
               'slug', s.slug, 'kind', 'feed', 'cycle', to_char(mog.unscanned_sunday(p_at), 'YYYY-MM-DD'),
               'location', coalesce(s.location, ''),
               'newestAt', (select max(i.updated_at) from mog.me_invoices i
                              join mog.me_units u on u.me_unit_id = i.me_unit_id where u.slug = s.slug))
        from mog.stores s
       where mog.unscanned_open(p_at) and s.unscanned_on and not s.is_test and s.archived_at is null
         and exists (select 1 from mog.recipients r
                      where r.slug = s.slug and r.active and r.gm and coalesce(btrim(r.email), '') <> '')
         and not exists (select 1 from mog.unscanned_runs g
                          where g.slug = s.slug and g.sunday = mog.unscanned_sunday(p_at)
                            and (g.state is not null or g.tries >= 3))
         and mog.unscanned_feed_stale(s.slug, p_at)
    ) p;
$$;

-- Take the recap a close of ours owes, for one try: { due: false } when
-- there's none, it went out already (the flag names its cycle), it was
-- tried 3 times, or its 15 minutes aren't up. Else the try is counted and
-- the next one set 15 minutes on, before anything is sent, so two runs
-- can't both send it; with the store's name, concept, the cycle's log
-- (mog_sync_get_log's rows) and its active recipients, in order.
create or replace function mog.night_recap_claim(p_slug text, p_at timestamptz default now())
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  st mog.store_state%rowtype;
  s  mog.stores%rowtype;
begin
  select * into st from mog.store_state where slug = p_slug for update;
  if not found or st.recap_due is null
     or exists (select 1 from mog.stores x where x.slug = p_slug and x.archived_at is not null) then
    return jsonb_build_object('due', false);
  end if;
  if st.recap_sent_for is not distinct from st.recap_due then
    update mog.store_state set recap_due = null, recap_next_at = null where slug = p_slug;
    return jsonb_build_object('due', false, 'reason', 'already sent');
  end if;
  if st.recap_tries >= 3 then
    return jsonb_build_object('due', false, 'reason', 'tried 3 times');
  end if;
  if st.recap_next_at is not null and st.recap_next_at > p_at then
    return jsonb_build_object('due', false, 'reason', 'next try later');
  end if;
  update mog.store_state
     set recap_tries = st.recap_tries + 1, recap_next_at = p_at + interval '15 minutes'
   where slug = p_slug;
  select * into s from mog.stores where slug = p_slug;
  return jsonb_build_object(
    'due', true, 'cycle', to_char(st.recap_due, 'YYYY-MM-DD'), 'attempt', st.recap_tries + 1,
    'location', coalesce(s.location, ''), 'concept', coalesce(s.concept, ''),
    'rows', mog.night_log_rows(p_slug, st.recap_due),
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object('name', r.name, 'email', r.email) order by r.pos)
        from mog.recipients r
       where r.slug = p_slug and r.active and coalesce(r.email, '') <> ''), '[]'::jsonb));
end;
$$;

-- Supabase's close of one store (the rows worked out by OrderMath.gs in the
-- function, from night_plan's snapshot), through mog.close_cycle. A cycle
-- that logged rows owes its recap, unless one already went out for it (the
-- Daily summary during the day). Every call leaves a 'close' row in
-- mog.night_log. Refused when the store isn't close_direct (any more).
create or replace function mog.night_close(
  p_slug text, p_closing date, p_new_cycle date, p_new_dow text,
  p_rows jsonb, p_at timestamptz default now(), p_ms integer default null)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  r       jsonb;
  d       jsonb;
  v_recap text := null;
begin
  if not exists (select 1 from mog.stores s where s.slug = p_slug and s.close_direct and s.archived_at is null) then
    r := jsonb_build_object('ok', false, 'error', 'NOT_CLOSE_DIRECT');
  else
    r := mog.close_cycle(p_slug, p_closing, p_new_cycle, p_new_dow, p_rows, '[]'::jsonb, p_at);
  end if;
  d := coalesce(r -> 'data', '{}'::jsonb);
  if coalesce((d ->> 'closed')::boolean, false) then
    v_recap := 'nothing ordered';
    if coalesce((d ->> 'logged')::integer, 0) > 0 then
      if exists (select 1 from mog.store_state st where st.slug = p_slug and st.recap_sent_for = p_closing) then
        v_recap := 'already sent';
      else
        update mog.store_state
           set recap_due = p_closing, recap_tries = 0, recap_next_at = null
         where slug = p_slug;
        v_recap := 'due';
      end if;
    end if;
  end if;
  perform mog.night_note(p_slug, 'close', p_closing, coalesce((r ->> 'ok')::boolean, false),
    jsonb_strip_nulls(jsonb_build_object(
      'closed', d -> 'closed', 'logged', d -> 'logged', 'reason', d -> 'reason', 'cycleDate', d -> 'cycleDate',
      'heldError', d -> 'heldError', 'error', r -> 'error', 'recap', v_recap, 'ms', p_ms)));
  return r || jsonb_build_object('recapDue', v_recap is not distinct from 'due');
end;
$$;

-- Take this Sunday's email for one store, before anything is sent. Answers
-- { due: false } (with quiet when the week was recorded as nothing to send)
-- or { due: true, sunday, from, to, location, concept, attempt, missing,
-- recipients }. recipients are the active GMs not already accepted, in pos
-- order, the address trimmed. A second run inside the 15 minutes does not
-- take it again.
create or replace function mog.unscanned_claim(p_slug text, p_at timestamptz default now())
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  s        mog.stores%rowtype;
  g        mog.unscanned_runs%rowtype;
  v_sunday date := mog.unscanned_sunday(p_at);
  v_from   date := v_sunday - 8;
  v_to     date := v_sunday - 2;
  v_missing jsonb;
  v_recips  jsonb;
begin
  if not mog.unscanned_open(p_at) then
    return jsonb_build_object('due', false, 'reason', 'not Sunday 8:00 AM New York');
  end if;
  select * into s from mog.stores where slug = p_slug;
  if not found or s.is_test or s.archived_at is not null then
    return jsonb_build_object('due', false, 'reason', 'not a store this email covers');
  end if;
  if not s.unscanned_on then
    return jsonb_build_object('due', false, 'reason', 'not turned on for this store');
  end if;
  if not exists (select 1 from mog.me_units u where u.slug = p_slug) then
    return jsonb_build_object('due', false, 'reason', 'not linked to MarginEdge');
  end if;
  -- No active GM: nothing to send, and no row written, so a GM added later
  -- this Sunday is still mailed. The night does not name such a store either.
  if not exists (select 1 from mog.recipients r
                  where r.slug = p_slug and r.active and r.gm and coalesce(btrim(r.email), '') <> '') then
    return jsonb_build_object('due', false, 'reason', 'no active GM recipients');
  end if;
  -- No row either while MarginEdge's feed is behind (v42, audit #108): it's
  -- sent once the invoices arrive this Sunday; the maintainer is told.
  if mog.unscanned_feed_stale(p_slug, p_at) then
    return jsonb_build_object('due', false, 'reason', 'MarginEdge''s invoices are over 36 hours old');
  end if;

  insert into mog.unscanned_runs (slug, sunday)
  values (p_slug, v_sunday)
  on conflict (slug, sunday) do nothing;
  select * into g from mog.unscanned_runs where slug = p_slug and sunday = v_sunday for update;

  if g.state is not null or g.tries >= 3 then
    return jsonb_build_object('due', false, 'reason', coalesce(g.state, 'tried 3 times'));
  end if;
  if g.next_at is not null and g.next_at > p_at then
    return jsonb_build_object('due', false, 'reason', 'next try later');
  end if;

  v_missing := mog.unscanned_missing(p_slug, v_sunday);
  if jsonb_array_length(v_missing) = 0 then
    update mog.unscanned_runs
       set state = 'quiet',
           detail = jsonb_build_object('why', 'nothing missing', 'from', to_char(v_from, 'YYYY-MM-DD'), 'to', to_char(v_to, 'YYYY-MM-DD'))
     where slug = p_slug and sunday = v_sunday;
    perform mog.night_note(p_slug, 'unscanned', v_sunday, true,
      jsonb_build_object('state', 'quiet', 'why', 'nothing missing'));
    return jsonb_build_object('due', false, 'quiet', true, 'reason', 'nothing missing');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('name', q.name, 'email', q.email) order by q.pos), '[]'::jsonb)
    into v_recips
    from (
      select distinct on (lower(btrim(r.email))) r.pos, r.name, btrim(r.email) as email
        from mog.recipients r
       where r.slug = p_slug and r.active and r.gm and coalesce(btrim(r.email), '') <> ''
         and not exists (select 1 from mog.unscanned_sent x
                          where x.slug = p_slug and x.sunday = v_sunday and x.email = lower(btrim(r.email)))
       order by lower(btrim(r.email)), r.pos
    ) q;

  if jsonb_array_length(v_recips) = 0 then
    update mog.unscanned_runs set state = 'sent' where slug = p_slug and sunday = v_sunday;
    return jsonb_build_object('due', false, 'reason', 'already sent');
  end if;

  update mog.unscanned_runs
     set tries = g.tries + 1, next_at = p_at + interval '15 minutes'
   where slug = p_slug and sunday = v_sunday;

  return jsonb_build_object(
    'due', true, 'slug', p_slug,
    'sunday', to_char(v_sunday, 'YYYY-MM-DD'),
    'from', to_char(v_from, 'YYYY-MM-DD'), 'to', to_char(v_to, 'YYYY-MM-DD'),
    'attempt', g.tries + 1,
    'location', coalesce(s.location, ''), 'concept', coalesce(s.concept, ''),
    'missing', v_missing, 'recipients', v_recips);
end;
$$;

-- Every store that could be this store's other side.
create or replace function mog.store_side_mates(p_slug text)
returns setof text
language sql stable security definer
set search_path = ''
as $$
  select o.slug
    from mog.stores s
    join mog.stores o
      on o.slug <> s.slug
     and o.concept = s.concept
     and coalesce(o.is_test, false) = coalesce(s.is_test, false)
     and s.side in ('BOH', 'FOH') and o.side in ('BOH', 'FOH') and o.side <> s.side
     and mog.store_place_key(o.location) = mog.store_place_key(s.location)
   where s.slug = p_slug and s.archived_at is null and o.archived_at is null
     and mog.store_place_key(s.location) <> ''
$$;

-- v1's sign-in (lockout first, 5 failures -> 5 minutes, success clears the
-- counter, token + snapshot in one round trip), with the switch checked
-- before anything else touches the store.
create or replace function public.mog_login(p_slug text, p_pin text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s       mog.stores%rowtype;
  v_type  text;
  v_count integer;
  v_token text;
  v_snap  jsonb;
begin
  select * into s from mog.stores
   where slug = lower(trim(coalesce(p_slug, '')))
     for update;                          -- serializes concurrent sign-ins per store
  if not found or s.archived_at is not null then   -- v47: an archived store
    return jsonb_build_object('ok', false, 'error', 'Unknown store');
  end if;
  if not s.phone_direct then
    return jsonb_build_object('ok', false, 'error', 'USE_EXEC');
  end if;

  if s.locked_until is not null then
    if s.locked_until > now() then
      return jsonb_build_object('ok', false, 'error', 'Too many attempts', 'lockout', true,
        'retryAfterMs', ceil(extract(epoch from (s.locked_until - now())) * 1000)::bigint);
    end if;
    update mog.stores set fail_count = 0, locked_until = null where slug = s.slug;
    s.fail_count := 0;
    s.locked_until := null;
  end if;

  if s.pin_hash is not null
     and extensions.crypt(coalesce(p_pin, ''), s.pin_hash) = s.pin_hash then
    v_type := 'store';
  elsif s.master_pin_hash is not null
     and extensions.crypt(coalesce(p_pin, ''), s.master_pin_hash) = s.master_pin_hash then
    v_type := 'master';
  elsif mog.sibling_pin_ok(s.slug, p_pin) then
    v_type := 'store';                    -- schema v41: the other side's store PIN
  end if;

  if v_type is null then
    v_count := s.fail_count + 1;
    if v_count >= 5 then
      update mog.stores
         set fail_count = v_count, locked_until = now() + interval '5 minutes'
       where slug = s.slug;
      return jsonb_build_object('ok', false, 'error', 'Too many attempts', 'lockout', true,
        'retryAfterMs', 300000);
    end if;
    update mog.stores set fail_count = v_count where slug = s.slug;
    return jsonb_build_object('ok', false, 'error', 'Invalid PIN');
  end if;

  if s.fail_count <> 0 then
    update mog.stores set fail_count = 0, locked_until = null where slug = s.slug;
  end if;

  v_snap := mog.snapshot_json(s.slug, v_type, null);
  if not (v_snap ->> 'ok')::boolean then
    return v_snap;                        -- e.g. STORE_NOT_SYNCED: no session handed out
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into mog.sessions (token_hash, slug, auth_type, expires_at)
  values (mog.sha256_hex(v_token), s.slug, v_type, now() + interval '12 hours');
  delete from mog.sessions where expires_at < now() - interval '1 day';   -- housekeeping

  return jsonb_build_object('ok', true, 'data',
    (v_snap -> 'data') || jsonb_build_object(
      'token',     v_token,
      'expiresAt', now() + interval '12 hours') || mog.sibling_json(s.slug));
end;
$$;

-- mog_login's rules (schema v3): lockout first, 5 failures -> 5 minutes, a
-- success clears the counter, the master PIN works too. The switch checked
-- here is editor_direct, before the PIN, so a store whose editor still runs
-- in the Sheet never touches its lockout counter.
create or replace function public.mog_editor_login(p_slug text, p_pin text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s       mog.stores%rowtype;
  v_type  text;
  v_count integer;
  v_token text;
begin
  select * into s from mog.stores
   where slug = lower(trim(coalesce(p_slug, '')))
     for update;
  if not found or s.archived_at is not null then   -- v47: an archived store
    return jsonb_build_object('ok', false, 'error', 'Unknown store');
  end if;
  if not s.editor_direct then
    return jsonb_build_object('ok', false, 'error', 'EDITOR_NOT_DIRECT');
  end if;

  if s.locked_until is not null then
    if s.locked_until > now() then
      return jsonb_build_object('ok', false, 'error', 'Too many attempts', 'lockout', true,
        'retryAfterMs', ceil(extract(epoch from (s.locked_until - now())) * 1000)::bigint);
    end if;
    update mog.stores set fail_count = 0, locked_until = null where slug = s.slug;
    s.fail_count := 0;
  end if;

  if s.pin_hash is not null
     and extensions.crypt(coalesce(p_pin, ''), s.pin_hash) = s.pin_hash then
    v_type := 'store';
  elsif s.master_pin_hash is not null
     and extensions.crypt(coalesce(p_pin, ''), s.master_pin_hash) = s.master_pin_hash then
    v_type := 'master';
  elsif mog.sibling_pin_ok(s.slug, p_pin) then
    v_type := 'store';                    -- schema v41: the other side's store PIN
  end if;

  if v_type is null then
    v_count := s.fail_count + 1;
    if v_count >= 5 then
      update mog.stores
         set fail_count = v_count, locked_until = now() + interval '5 minutes'
       where slug = s.slug;
      return jsonb_build_object('ok', false, 'error', 'Too many attempts', 'lockout', true,
        'retryAfterMs', 300000);
    end if;
    update mog.stores set fail_count = v_count where slug = s.slug;
    return jsonb_build_object('ok', false, 'error', 'Invalid PIN');
  end if;

  if s.fail_count <> 0 then
    update mog.stores set fail_count = 0, locked_until = null where slug = s.slug;
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into mog.sessions (token_hash, slug, auth_type, expires_at)
  values (mog.sha256_hex(v_token), s.slug, v_type, now() + interval '12 hours');
  delete from mog.sessions where expires_at < now() - interval '1 day';

  return jsonb_build_object('ok', true, 'data',
    mog.editor_data(s.slug) || jsonb_build_object('token', v_token, 'expiresAt', now() + interval '12 hours'));
end;
$$;

create or replace function public.mog_sr_signin(p_slug text, p_code text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_slug  text := lower(btrim(coalesce(p_slug, '')));
  c       mog.sr_signins%rowtype;
  s       mog.stores%rowtype;
  v_snap  jsonb;
  v_token text;
begin
  -- The code first, whatever the store: a probe with a made-up code gets
  -- the same answer at every store, and no PIN counter is read or moved.
  select * into c
    from mog.sr_signins x
   where x.code_hash = mog.sha256_hex(lower(btrim(coalesce(p_code, ''))))
     and x.slug = v_slug
     and x.used_at is null
     and x.expires_at > now()
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIGNIN_EXPIRED');
  end if;

  -- The store's own state, refused as mog_login refuses it. The code stays
  -- unused: nobody came in.
  select * into s from mog.stores where slug = v_slug for key share;   -- waits for HQ archiving it
  if not found or s.archived_at is not null then
    return jsonb_build_object('ok', false, 'error', 'Unknown store');
  end if;
  if not s.phone_direct then
    return jsonb_build_object('ok', false, 'error', 'USE_EXEC');
  end if;
  v_snap := mog.snapshot_json(s.slug, 'store', null);
  if not (v_snap ->> 'ok')::boolean then
    return v_snap;                        -- e.g. STORE_NOT_SYNCED: no session handed out
  end if;

  update mog.sr_signins set used_at = now() where code_hash = c.code_hash;

  -- Copied from mog_login's success path (schema_v3.sql): the same session
  -- row, 'store', 12 hours, and the same answer. Not shared through a helper,
  -- because mog_login can't be redefined in a file the connector runs (see
  -- the header); keep the two in step.
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into mog.sessions (token_hash, slug, auth_type, expires_at)
  values (mog.sha256_hex(v_token), s.slug, 'store', now() + interval '12 hours');

  return jsonb_build_object('ok', true, 'data',
    (v_snap -> 'data') || jsonb_build_object(
      'token',     v_token,
      'expiresAt', now() + interval '12 hours',
      'srName',    c.name));
end;
$$;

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
                   join mog.stores s on s.slug = m.slug and not s.is_test and s.archived_at is null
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

-- Every store item linked to an HQ item, for HQ's Stock, Items and Places:
-- its route (placeId empty = HEH's own; vendor empty = no route yet, or its
-- vendor was removed) beside what the store has now (its main vendor,
-- active, par), so the page can say when a route is broken.
create or replace function mog.wh_routes_json()
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'slug', i.slug, 'store', coalesce(s.location, i.slug), 'isTest', s.is_test, 'concept', coalesce(s.concept, ''),
           'itemId', i.item_id, 'item', i.name, 'productId', i.wh_product, 'placeId', i.wh_place, 'vendor', i.wh_vendor,
           'mainVendor', i.primary_vendor, 'active', i.active, 'par', i.par, 'pack', i.pack)
           order by i.wh_product, s.is_test, s.location, i.slug, i.item_id), '[]'::jsonb)
    from mog.items i join mog.stores s on s.slug = i.slug
   where i.wh_product is not null and s.archived_at is null;
$$;

-- v20's read, with every store's route (v21) and without a product's par,
-- stores and via.
create or replace function mog.wh_state(p_name text)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'name', p_name,
    'roles', (select to_jsonb(u.roles) from mog.hq_users u where u.name = p_name),
    'settings', (select jsonb_build_object('markupPct', w.markup_pct, 'deliveryFee', w.delivery_fee, 'version', w.version,
                                           'updatedAt', w.updated_at, 'updatedBy', w.updated_by)
                   from mog.wh_settings w where w.id),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'ord', l.ord, 'active', l.active)
                                            || case when l.held_by is null then '{}'::jsonb
                                                    else jsonb_build_object('heldBy', l.held_by, 'lastCount',
                                                           (select max(m.at) from mog.wh_moves m
                                                             where m.location_id = l.id and m.kind = 'count' and m.ref is null)) end
                                            || case when l.held_store is null then '{}'::jsonb
                                                    else jsonb_build_object('heldStore', l.held_store, 'store',
                                                           (select coalesce(s.location, s.slug) from mog.stores s where s.slug = l.held_store)) end
                                            || case when l.count_how is null then '{}'::jsonb else jsonb_build_object('countHow', l.count_how) end
                                            || case when l.held_by is not null then '{}'::jsonb
                                                    else coalesce((select jsonb_build_object('lastCount', max(m.at)) from mog.wh_moves m
                                                                    where m.location_id = l.id and m.kind = 'count' and m.ref is null
                                                                   having max(m.at) is not null), '{}'::jsonb) end
                                            order by l.ord, lower(l.name))
                             from mog.wh_locations l), '[]'::jsonb),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'active', s.active) order by lower(s.name))
                             from mog.wh_suppliers s), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', p.name, 'pack', p.pack, 'avgCost', p.avg_cost,
               'handlingFee', p.handling_fee, 'active', p.active, 'version', p.version,
               'updatedAt', p.updated_at, 'updatedBy', p.updated_by,
               'stock', coalesce((select jsonb_object_agg(s.location_id::text, s.cases)
                                    from mog.wh_stock s where s.product_id = p.id and s.cases <> 0), '{}'::jsonb),
               'inTransit', mog.wh_in_transit(p.id),
               'lastReceipt', (select jsonb_build_object('ref', m.ref, 'at', m.at) from mog.wh_moves m
                                where m.product_id = p.id and m.kind = 'received' order by m.id desc limit 1))
             || case when p.concept is null then '{}'::jsonb else jsonb_build_object('concept', p.concept) end
             || coalesce((select jsonb_build_object('places', jsonb_agg(jsonb_build_object('locationId', pp.location_id, 'lowPoint', pp.low_point)
                                                                   order by pp.location_id))
                            from mog.wh_product_places pp where pp.product_id = p.id having count(*) > 0), '{}'::jsonb)
             order by lower(p.name))
        from mog.wh_products p), '[]'::jsonb),
    'pos', coalesce((
      select jsonb_agg(mog.wh_po_json(x.id) order by x.id desc)
        from (select id from mog.wh_pos where status = 'ordered'
              union all
              (select id from mog.wh_pos where status <> 'ordered' order by id desc limit 30)) x), '[]'::jsonb),
    'transfers', coalesce((
      select jsonb_agg(mog.wh_transfer_json(x.id) order by x.id desc)
        from (select id from mog.wh_transfers where status = 'in_transit'
              union all
              (select id from mog.wh_transfers where status <> 'in_transit' order by id desc limit 30)) x), '[]'::jsonb),
    'orders', mog.wh_orders_json(),
    'deliveries', mog.wh_deliveries_json(),
    'routes', mog.wh_routes_json(),
    'vendorNames', coalesce((
      select jsonb_agg(x.name order by lower(x.name), x.name)
        from (select distinct on (lower(y.name)) y.name
                from (select k.hq_name as name from mog.hq_vendor_links k
                      union all
                      select v.name from mog.vendors v join mog.stores s on s.slug = v.slug where not s.is_test and s.archived_at is null) y
               order by lower(y.name), y.name) x), '[]'::jsonb),
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object('slug', s.slug, 'location', s.location, 'concept', coalesce(s.concept, ''),
                                          'side', s.side, 'isTest', s.is_test)
                       order by coalesce(s.concept, ''), s.is_test, s.location, s.slug)
        from mog.stores s where s.archived_at is null), '[]'::jsonb));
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
    'public.mog_hq_apply(text, jsonb, jsonb, jsonb, jsonb, jsonb)',
    'public.mog_hq_stores(text, text, jsonb)',
    'public.mog_login(text, text)',
    'public.mog_editor_login(text, text)',
    'public.mog_sr_signin(text, text)',
    'public.mog_sr_signin_new(text, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
