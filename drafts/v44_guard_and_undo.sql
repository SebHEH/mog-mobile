-- Rows a store's items shouldn't have: on a vendor the item doesn't list, or
-- of an inactive item.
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
  -- Items holding such a row already stay editable: only a new one is refused.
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
        -- v44: its rows and its name on the cards go by their own ops first; what's left came from someone else.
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

  -- v44: no change leaves an item on the list of a vendor it doesn't have, or an
  -- inactive item on any (another editor changed the item meanwhile, or an Undo
  -- puts a row back after the vendor came off).
  select 'pickRows ' || r.vendor || ' / ' || r.item_id, r.item_id into v_bad, v_t
    from mog.pick_rows_astray(p_slug) r where r.item_id <> all (v_old) limit 1;
  if v_bad is not null then
    raise exception 'CONFLICT: % is not on the item any more', v_bad using detail = v_t;
  end if;
end;
$$;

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
      get stacked diagnostics v_item = pg_exception_detail;   -- v44: the item whose card changed
      if v_item <> '' then
        select * into v_later from mog.change_log l
         where l.slug = v_slug and l.id > c.id and l.undone_by is null
           and exists (
             select 1 from jsonb_array_elements(l.ops) le
              where le ->> 't' = 'items' and le -> 'after' ->> 'id' = v_item
                and (le -> 'before' -> 'eligible', le -> 'before' -> 'active') is distinct from (le -> 'after' -> 'eligible', le -> 'after' -> 'active'))
         order by l.id desc limit 1;
      else
      select * into v_later from mog.change_log l
       where l.slug = v_slug and l.id > c.id and l.undone_by is null
         and exists (
           select 1 from jsonb_array_elements(l.ops) le, jsonb_array_elements(c.ops) ce
            where not (le ? 'shift') and not (ce ? 'shift') and not (le ? 'rename') and not (ce ? 'rename')
              and le ->> 't' = ce ->> 't'
              and mog.editor_ident(le ->> 't', coalesce(nullif(le -> 'after', 'null'::jsonb), le -> 'before'))
                = mog.editor_ident(ce ->> 't', coalesce(nullif(ce -> 'after', 'null'::jsonb), ce -> 'before')))
       order by l.id desc limit 1;
      end if;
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
