-- =====================================================================
-- MOG schema v39 — smoke test (run AFTER schema_v39.sql)
-- =====================================================================
-- HQ → Stores takes a test store away for good (mog.store_retire, through
-- mog_hq_stores 'retirePreview' and 'retire'). Throwaway stores, made the
-- way HQ's New store makes them: zz39t (a test store with a row in every
-- table that names a store), zz39u (a test store a Happy Supply place is
-- held at) and zz39r (a real store). HQ people 'zz smoke 39' (hq) and
-- 'zz smoke 39w' (warehouse only).
-- Checks:
--   * mog.store_rows names every table with a slug column, and its counts
--     add up to the rows those tables hold for the store;
--   * the refusals: no such store, a real store, a Happy Supply place held
--     at the store, a confirm that isn't the web address (blank, wrong,
--     another store's, or left out through HQ), a bogus token and a
--     warehouse-only person; each one changes nothing;
--   * the preview changes nothing and shows what the retire takes;
--   * the retire: the store's row and every row naming it, in every table,
--     are gone, Happy Supply order lines included; its retired row keeps
--     its name, who made it, who took it away and the preview's counts;
--     another test store, the real store, the warehouse's stock, moves,
--     products and places, MarginEdge's invoices and the LTO stay;
--   * the address is retired: New store refuses it, through HQ too, and a
--     second retire finds no store;
--   * grants: anon may call mog_hq_stores, never the new helpers or the
--     retired table.
--
-- Rolls itself back, like smoke_v25: every write happens inside one inner
-- block that ends by raising 'mog_smoke39_rollback', which undoes all of
-- it; the results ride out in that error's detail. It refuses to start
-- when a throwaway row is already there. No statement here removes a row
-- by itself (the Supabase connector runs this file).
-- Every row should say PASS.
-- =====================================================================

select set_config('mog.smoke39', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke39',
    (current_setting('mog.smoke39')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 500))))::text,
    false);
$$;

-- Rows naming the store in every table with a slug column, read from the
-- database's own catalog (so a table added later is counted too).
create or replace function pg_temp.slug_rows39(p_slug text)
returns jsonb language plpgsql as $$
declare
  t   text;
  n   bigint;
  out jsonb := '{}'::jsonb;
begin
  for t in
    select c.table_name::text from information_schema.columns c
      join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name
     where c.table_schema = 'mog' and c.column_name = 'slug' and x.table_type = 'BASE TABLE'
       and c.table_name not in ('stores', 'stores_retired')
     order by 1
  loop
    execute format('select count(*) from mog.%I where slug = $1', t) into n using p_slug;
    out := out || jsonb_build_object(t, n);
  end loop;
  return out;
end;
$$;

create or replace function pg_temp.sum39(p jsonb)
returns numeric language sql as $$
  select coalesce(sum(value::numeric), 0) from jsonb_each_text(p);
$$;

do $$
declare
  v_out    text;
  tok      text;
  wtok     text;
  r        jsonb;
  pre      jsonb;
  rows_t   jsonb;
  rows_u   jsonb;
  rows_r   jsonb;
  ok_all   boolean;
  c        text;
  v_prod   bigint;
  v_place  bigint;
  v_held   bigint;
  v_order  bigint;
  v_moves  bigint;
  v_stock  numeric;
  v_inv    bigint;
begin
  if exists (select 1 from mog.stores where slug like 'zz39%')
     or exists (select 1 from mog.stores_retired where slug like 'zz39%')
     or exists (select 1 from mog.hq_users where name like 'zz smoke 39%')
     or exists (select 1 from mog.wh_locations where name like 'ZZ39 %')
     or exists (select 1 from mog.wh_products where name like 'ZZ39 %')
     or exists (select 1 from mog.ltos where id = 'lto_zz39smoke01') then
    raise exception 'smoke_v39: a zz39 store, retired row, HQ person, place, product or LTO already exists; this file never keeps one, so look before running';
  end if;
  select count(*) into v_inv from mog.me_invoices;

  begin
    insert into mog.hq_users (name, roles) values ('zz smoke 39', '{hq}'), ('zz smoke 39w', '{warehouse}');
    tok  := mog.hq_new_session('zz smoke 39')  -> 'data' ->> 'token';
    wtok := mog.hq_new_session('zz smoke 39w') -> 'data' ->> 'token';

    perform mog.store_create('zz smoke 39', jsonb_build_object('concept', 'roll-play', 'side', 'BOH', 'site', 'Zz Thirtynine T',
      'slug', 'zz39t', 'abbr', 'ZZ39T', 'pin', '583920', 'gmEmail', 'zz39t@example.com', 'isTest', true));
    perform mog.store_create('zz smoke 39', jsonb_build_object('concept', 'roll-play', 'side', 'BOH', 'site', 'Zz Thirtynine U',
      'slug', 'zz39u', 'abbr', 'ZZ39U', 'pin', '583921', 'isTest', true));
    perform mog.store_create('zz smoke 39', jsonb_build_object('concept', 'roll-play', 'side', 'BOH', 'site', 'Zz Thirtynine R',
      'slug', 'zz39r', 'abbr', 'ZZ39R', 'pin', '583922', 'gmEmail', 'zz39r@example.com', 'isTest', false));

    -- zz39t: a row in every table that names a store.
    insert into mog.vendors (slug, name) values ('zz39t', 'ZZ39 Sysco');
    insert into mog.areas (slug, name, ord) values ('zz39t', 'ZZ39 Walk-in', 1);
    insert into mog.items (slug, item_id, seq, name, primary_vendor) values ('zz39t', 'zz39-1', 1, 'ZZ39 Rice', 'ZZ39 Sysco');
    insert into mog.pick_rows (slug, vendor, item_id, area, seq) values ('zz39t', 'ZZ39 Sysco', 'zz39-1', 'ZZ39 Walk-in', 1);
    insert into mog.counts (slug, cycle_date, vendor, item_id, on_hand) values ('zz39t', date '2026-12-09', 'ZZ39 Sysco', 'zz39-1', 3);
    insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, qty_ordered) values ('zz39t', date '2026-12-09', 1, 'ZZ39 Sysco', 'zz39-1', 2);
    insert into mog.night_log (slug, step, ok, cycle_date) values ('zz39t', 'close', true, date '2026-12-09');
    insert into mog.store_people (slug, name) values ('zz39t', 'ZZ39 Ana');
    insert into mog.change_log (slug, label, ops) values ('zz39t', 'ZZ39 change', '[]'::jsonb);
    insert into mog.quick_edits (slug, cycle_date, kind, item_id) values ('zz39t', date '2026-12-09', 'par_today', 'zz39-1');
    insert into mog.ltos (id, concept, name, created_by) values ('lto_zz39smoke01', 'roll-play', 'ZZ39 promo', 'zz smoke 39');
    insert into mog.lto_stores (lto_id, slug, sent_by) values ('lto_zz39smoke01', 'zz39t', 'zz smoke 39');
    insert into mog.hq_vendor_links (slug, hq_name, vendor) values ('zz39t', 'ZZ39 HQ Sysco', 'ZZ39 Sysco');
    insert into mog.sessions (token_hash, slug, auth_type, expires_at) values (mog.sha256_hex('zz39-phone'), 'zz39t', 'store', now() + interval '1 hour');
    insert into mog.presence (slug, device_id) values ('zz39t', 'zz39-device');
    insert into mog.night_alerts (slug, kind, cycle_date, first_at, last_at) values ('zz39t', 'close', date '2026-12-09', now(), now());
    insert into mog.unscanned_runs (slug, sunday) values ('zz39t', date '2026-12-06');
    insert into mog.unscanned_sent (slug, sunday, email) values ('zz39t', date '2026-12-06', 'zz39t@example.com');
    insert into mog.sr_signins (code_hash, slug, expires_at) values (mog.sha256_hex('zz39-code'), 'zz39t', now() + interval '1 minute');
    insert into mog.me_units (me_unit_id, slug, me_unit_name) values (990039, 'zz39t', 'ZZ39 unit');
    insert into mog.sr_stores (slug, sr_store, dept) values ('zz39t', 'zz39', 'boh');
    -- A Happy Supply order with a line, and a move that names it.
    insert into mog.wh_products (name) values ('ZZ39 Shrimp') returning id into v_prod;
    insert into mog.wh_locations (name) values ('ZZ39 Warehouse') returning id into v_place;
    insert into mog.wh_stock (product_id, location_id, cases) values (v_prod, v_place, 7);
    insert into mog.wh_orders (number, slug, vendor, cycle_date, status) values ('ZZ39-0001', 'zz39t', 'ZZ39 Sysco', date '2026-12-09', 'shipped')
      returning id into v_order;
    insert into mog.wh_order_lines (order_id, ord, item_id, item_name, product_id, cases, location_id) values (v_order, 1, 'zz39-1', 'ZZ39 Rice', v_prod, 1, v_place);
    insert into mog.wh_moves (by_name, product_id, location_id, cases, kind, ref, cases_after, avg_after)
      values ('zz smoke 39', v_prod, v_place, -1, 'shipped', 'ZZ39-0001', 7, 0);

    -- zz39u: a test store a Happy Supply place is held at; zz39r: a real store.
    insert into mog.vendors (slug, name) values ('zz39u', 'ZZ39 Sysco'), ('zz39r', 'ZZ39 Sysco');
    insert into mog.items (slug, item_id, seq, name, primary_vendor) values
      ('zz39u', 'zz39-1', 1, 'ZZ39 Rice', 'ZZ39 Sysco'), ('zz39r', 'zz39-1', 1, 'ZZ39 Rice', 'ZZ39 Sysco');
    insert into mog.counts (slug, cycle_date, vendor, item_id, on_hand) values
      ('zz39u', date '2026-12-09', 'ZZ39 Sysco', 'zz39-1', 4), ('zz39r', date '2026-12-09', 'ZZ39 Sysco', 'zz39-1', 5);
    insert into mog.wh_locations (name, held_by, held_store) values ('ZZ39 Shelf', 'ZZ39 Rosslyn', 'zz39u') returning id into v_held;

    rows_t := pg_temp.slug_rows39('zz39t');
    rows_u := pg_temp.slug_rows39('zz39u');
    rows_r := pg_temp.slug_rows39('zz39r');
    select count(*) into v_moves from mog.wh_moves where product_id = v_prod;
    select cases into v_stock from mog.wh_stock where product_id = v_prod and location_id = v_place;

    -- ---- What a store has ----
    pre := mog.store_rows('zz39t');
    perform pg_temp.chk('store_rows: one count for every table with a slug column (24)',
      (select count(*) from jsonb_object_keys(pre)) = (select count(*) from jsonb_object_keys(rows_t))
        and (select count(*) from jsonb_object_keys(pre)) = 24, jsonb_build_object('rows', pre, 'tables', rows_t));
    perform pg_temp.chk('the throwaway test store has a row in every table that names a store',
      not exists (select 1 from jsonb_each_text(rows_t) where value::numeric < 1), rows_t);
    perform pg_temp.chk('store_rows: its counts add up to the rows those tables hold',
      pg_temp.sum39(pre) = pg_temp.sum39(rows_t)
        and (pre ->> 'items')::int = 1 and (pre ->> 'whOrders')::int = 1 and (pre ->> 'recipients')::int = 1
        and (pre ->> 'catalog')::int = 1 and (pre ->> 'cycle')::int = 1, jsonb_build_object('rows', pre, 'tables', rows_t));

    -- ---- Refusals ----
    r := public.mog_hq_stores(tok, 'retirePreview', '{"slug": "nosuchstore"}'::jsonb);
    perform pg_temp.chk('refused: a store that isn''t there',
      r ->> 'ok' = 'false' and r ->> 'error' like 'REJECTED: there''s no store%', r);

    r := public.mog_hq_stores(tok, 'retire', '{"slug": "zz39r", "confirm": "zz39r"}'::jsonb);
    perform pg_temp.chk('refused: a real store, even with its web address typed; nothing of it changes',
      r ->> 'ok' = 'false' and r ->> 'error' like '%is a real store: only a test store can be%'
        and public.mog_hq_stores(tok, 'retirePreview', '{"slug": "zz39r"}'::jsonb) ->> 'ok' = 'false'
        and pg_temp.slug_rows39('zz39r') = rows_r and exists (select 1 from mog.stores where slug = 'zz39r'), r);

    r := public.mog_hq_stores(tok, 'retire', '{"slug": "zz39u", "confirm": "zz39u"}'::jsonb);
    perform pg_temp.chk('refused: a Happy Supply place is held at the store; nothing changes',
      r ->> 'ok' = 'false' and r ->> 'error' like '%the Happy Supply place ZZ39 Shelf is held at%'
        and pg_temp.slug_rows39('zz39u') = rows_u
        and (select held_store from mog.wh_locations where id = v_held) = 'zz39u', r);

    ok_all := true;
    foreach c in array array['', '   ', 'zz39', 'zz39u', 'rprfo'] loop
      r := public.mog_hq_stores(tok, 'retire', jsonb_build_object('slug', 'zz39t', 'confirm', c));
      ok_all := ok_all and r ->> 'ok' = 'false' and r ->> 'error' like 'REJECTED: type the web address zz39t to%';
    end loop;
    r := public.mog_hq_stores(tok, 'retire', '{"slug": "zz39t"}'::jsonb);
    perform pg_temp.chk('refused: a confirm that isn''t the web address, or none (never a preview then); nothing changes',
      ok_all and r ->> 'ok' = 'false' and r ->> 'error' like 'REJECTED: type the web address zz39t to%'
        and pg_temp.slug_rows39('zz39t') = rows_t and exists (select 1 from mog.stores where slug = 'zz39t'), r);

    r := public.mog_hq_stores('not-a-token', 'retire', '{"slug": "zz39t", "confirm": "zz39t"}'::jsonb);
    perform pg_temp.chk('refused: a bogus token, and a warehouse-only person, are SESSION_EXPIRED; nothing changes',
      r = '{"ok": false, "error": "SESSION_EXPIRED"}'::jsonb
        and public.mog_hq_stores(wtok, 'retire', '{"slug": "zz39t", "confirm": "zz39t"}'::jsonb) = '{"ok": false, "error": "SESSION_EXPIRED"}'::jsonb
        and pg_temp.slug_rows39('zz39t') = rows_t, r);

    -- ---- The preview ----
    r := public.mog_hq_stores(tok, 'retirePreview', '{"slug": " ZZ39T "}'::jsonb);
    perform pg_temp.chk('preview: the store, its rows and retired false; nothing changes',
      r ->> 'ok' = 'true' and r -> 'data' ->> 'slug' = 'zz39t' and r -> 'data' ->> 'location' = 'Roll Play Zz Thirtynine T BOH (TEST)'
        and r -> 'data' -> 'rows' = pre and r -> 'data' ->> 'retired' = 'false'
        and pg_temp.slug_rows39('zz39t') = rows_t
        and not exists (select 1 from mog.stores_retired where slug = 'zz39t'), r);

    -- ---- The retire ----
    r := public.mog_hq_stores(tok, 'retire', '{"slug": "zz39t", "confirm": " ZZ39T "}'::jsonb);
    perform pg_temp.chk('retire: answers retired true with the preview''s counts',
      r ->> 'ok' = 'true' and r -> 'data' ->> 'retired' = 'true' and r -> 'data' -> 'rows' = pre
        and r -> 'data' ->> 'slug' = 'zz39t', r);
    perform pg_temp.chk('retire: the store''s row and every row naming it, in every table, are gone',
      not exists (select 1 from mog.stores where slug = 'zz39t')
        and pg_temp.sum39(pg_temp.slug_rows39('zz39t')) = 0, pg_temp.slug_rows39('zz39t'));
    perform pg_temp.chk('retire: its Happy Supply order lines go with the order',
      not exists (select 1 from mog.wh_order_lines where order_id = v_order)
        and not exists (select 1 from mog.wh_orders where id = v_order), null);
    perform pg_temp.chk('retire: its retired row keeps its name, who made it, who took it away and the counts',
      exists (select 1 from mog.stores_retired x where x.slug = 'zz39t' and x.location = 'Roll Play Zz Thirtynine T BOH (TEST)'
        and x.concept = 'roll-play' and x.is_test and x.made_by = 'zz smoke 39' and x.made_at is not null
        and x.retired_by = 'zz smoke 39' and x.retired_at = now() and x.row_counts = pre),
      (select to_jsonb(x) from mog.stores_retired x where x.slug = 'zz39t'));
    perform pg_temp.chk('retire: the other test store and the real store are untouched',
      pg_temp.slug_rows39('zz39u') = rows_u and pg_temp.slug_rows39('zz39r') = rows_r
        and exists (select 1 from mog.stores where slug = 'zz39u') and exists (select 1 from mog.stores where slug = 'zz39r'),
      jsonb_build_object('u', pg_temp.slug_rows39('zz39u'), 'r', pg_temp.slug_rows39('zz39r')));
    perform pg_temp.chk('retire: the warehouse''s stock, moves, product and places stay; so do the LTO and MarginEdge''s invoices',
      (select count(*) from mog.wh_moves where product_id = v_prod) = v_moves
        and exists (select 1 from mog.wh_moves where product_id = v_prod and ref = 'ZZ39-0001')
        and (select cases from mog.wh_stock where product_id = v_prod and location_id = v_place) = v_stock
        and exists (select 1 from mog.wh_products where id = v_prod)
        and exists (select 1 from mog.wh_locations where id = v_place)
        and (select held_store from mog.wh_locations where id = v_held) = 'zz39u'
        and exists (select 1 from mog.ltos where id = 'lto_zz39smoke01')
        and (select count(*) from mog.me_invoices) = v_inv, null);

    -- ---- The address is retired ----
    r := public.mog_hq_stores(tok, 'create', jsonb_build_object('concept', 'roll-play', 'side', 'BOH', 'site', 'Zz Thirtynine Again',
      'slug', 'zz39t', 'abbr', 'ZZ39A', 'pin', '583923', 'isTest', true));
    perform pg_temp.chk('retired address: New store refuses it, through HQ too',
      r ->> 'ok' = 'false' and r ->> 'error' like 'REJECTED: the web address zz39t belonged to a %'
        and not exists (select 1 from mog.stores where slug = 'zz39t'), r);
    r := public.mog_hq_stores(tok, 'retire', '{"slug": "zz39t", "confirm": "zz39t"}'::jsonb);
    perform pg_temp.chk('retired address: a second retire finds no store',
      r ->> 'ok' = 'false' and r ->> 'error' like 'REJECTED: there''s no store%', r);

    -- ---- Grants ----
    perform pg_temp.chk('grants: anon may call mog_hq_stores, never the new helpers or the retired table',
      has_function_privilege('anon', 'public.mog_hq_stores(text, text, jsonb)', 'execute')
        and has_function_privilege('authenticated', 'public.mog_hq_stores(text, text, jsonb)', 'execute')
        and not has_function_privilege('anon', 'mog.store_retire(text, text, text)', 'execute')
        and not has_function_privilege('authenticated', 'mog.store_retire(text, text, text)', 'execute')
        and not has_function_privilege('public', 'mog.store_retire(text, text, text)', 'execute')
        and not has_function_privilege('anon', 'mog.store_rows(text)', 'execute')
        and not has_table_privilege('anon', 'mog.stores_retired', 'select')
        and not has_table_privilege('authenticated', 'mog.stores_retired', 'select'), null);

    raise exception 'mog_smoke39_rollback' using detail = current_setting('mog.smoke39');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke39_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke39', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept',
    not exists (select 1 from mog.stores where slug like 'zz39%')
      and not exists (select 1 from mog.stores_retired where slug like 'zz39%')
      and not exists (select 1 from mog.hq_users where name like 'zz smoke 39%')
      and not exists (select 1 from mog.wh_locations where name like 'ZZ39 %')
      and not exists (select 1 from mog.wh_products where name like 'ZZ39 %')
      and not exists (select 1 from mog.wh_moves where ref = 'ZZ39-0001')
      and not exists (select 1 from mog.ltos where id = 'lto_zz39smoke01')
      and not exists (select 1 from mog.me_units where me_unit_id = 990039), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke39')::jsonb) with ordinality as e(c, n)
 order by e.n;
