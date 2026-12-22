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
  -- v44 (audit #113): the site and the code too keep what the store has when
  -- left out. The site is what's between the concept and the side in its name.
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

  return jsonb_build_object('slug', v_slug, 'location', v_loc, 'was', v_st.location,
    'abbr', v_abbr, 'address', v_address, 'isTest', v_test, 'wasTest', v_st.is_test,
    'changed', to_jsonb(v_changed),
    'web', 'name' = any (v_changed) or 'address' = any (v_changed) or 'test' = any (v_changed));
end;
$$;
