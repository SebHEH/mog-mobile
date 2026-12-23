-- =====================================================================
-- MOG schema v44 — smoke test (run AFTER schema_v44.sql)
-- =====================================================================
-- Audit 2026-12-22, #112 to #114, #119, #125, #129 and #130, on throwaway
-- stores 'zztest44...' made in this run. Checks:
--   * count lists and cards: a row on a vendor someone took off the item, or
--     of an item someone made inactive, is refused and nothing is written;
--     a save that takes the card's vendor off before the row still goes; an
--     item that already holds such a row stays editable;
--   * Undo: refused when it would put such a row back, naming the change to
--     the item's vendors or Active tick, not a later pack edit; undone in
--     the order it says, everything is back;
--   * a storage area or a vendor with items still on it isn't removed by an
--     Undo, and the rows stay; a normal save that moves them off first goes;
--   * a PIN change signs out both sides of the location, and nobody else;
--   * Edit store: what is left out stays (site, code, address, test tick);
--     an empty site is still refused; the answer names a pair that ended or
--     started, and only then;
--   * counts: a number over 100000 or below 0 leaves the count before it and
--     who made it; text that isn't a number is still blank;
--   * Store Reports' name is cut at 40;
--   * privileges: the new helper isn't open to the public key.
--
-- It mints the sign-in key inside the block that rolls back; the last row
-- proves the key's hash is as it was.
-- Rolls itself back, as smoke_v25 on do: every write happens inside one
-- inner block that ends by raising 'mog_smoke44_rollback', which undoes all
-- of it; the results ride out in that error's detail.
-- Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke44', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke44',
    (current_setting('mog.smoke44')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- One change as a page sends it: the row as it is now, and with p_set over it
-- (p_set null: the row goes; no such row yet: p_set is the new row).
create or replace function pg_temp.op44(p_t text, p_key jsonb, p_set jsonb)
returns jsonb language sql as $$
  select jsonb_build_object('t', p_t, 'before', c.cur, 'after',
           case when p_set is null then null else coalesce(c.cur, p_key) || p_set end)
    from (select mog.editor_current('zztest44', p_t, p_key) as cur) c;
$$;
create or replace function pg_temp.row44(p_vendor text, p_id text, p_area text)
returns jsonb language sql as $$
  select pg_temp.op44('pickRows', jsonb_build_object('vendor', p_vendor, 'id', p_id),
           case when p_area is null then null else jsonb_build_object('area', p_area, 'shelfOrder', 10) end);
$$;
create or replace function pg_temp.item44(p_id text, p_set jsonb)
returns jsonb language sql as $$
  select pg_temp.op44('items', jsonb_build_object('id', p_id), p_set);
$$;

-- An item's card and lists, to compare: 'V,W | V@Walk-in,W@Walk-in'.
create or replace function pg_temp.is44(p_id text)
returns text language sql as $$
  select array_to_string(i.eligible_vendors, ',') || ' | ' || coalesce((
           select string_agg(p.vendor || '@' || p.area, ',' order by p.vendor) from mog.pick_rows p
            where p.slug = i.slug and p.item_id = i.item_id), '')
    from mog.items i where i.slug = 'zztest44' and i.item_id = p_id;
$$;

-- An Edit store save with only these keys: its answer, or the refusal.
create or replace function pg_temp.edit44(p_row jsonb)
returns jsonb language plpgsql as $$
begin
  return mog.store_edit('zz smoke 44', p_row || '{"slug": "zztest44"}');
exception when raise_exception then
  return jsonb_build_object('error', sqlerrm);
end;
$$;

do $$
declare
  v_key_before text;
  tok   text;     -- HQ's session
  ed    text;     -- Manage's, at zztest44
  boh   jsonb := jsonb_build_object('concept', 'leid', 'side', 'BOH', 'site', 'ZZ Smoke 44', 'slug', 'zztest44',
                                    'abbr', 'ZZ44B', 'timeZone', 'America/New_York', 'address', '1 Test St',
                                    'pin', '61441', 'gmEmail', '', 'isTest', true);
  r     jsonb;
  r2    jsonb;
  c1    bigint;
  c2    bigint;
  c3    bigint;
  v_ops jsonb;
  v_day date;
  t_b   text;
  t_x   text;
  v_ok  boolean;
  v_out text;
begin
  select k.key_hash into v_key_before from mog.sr_signin k where k.id;

  if exists (select 1 from mog.stores where slug like 'zztest44%')
     or exists (select 1 from mog.hq_users where name like 'zz smoke 44%') then
    raise exception 'smoke_v44: a zztest44 store or a zz smoke 44 HQ person already exists; this file never keeps one, so look before running';
  end if;

  begin
    insert into mog.hq_users (name, roles) values ('zz smoke 44', '{hq}');
    tok := mog.hq_new_session('zz smoke 44') -> 'data' ->> 'token';
    v_ok := (public.mog_hq_stores(tok, 'create', boh) ->> 'ok')::boolean
        and (public.mog_hq_stores(tok, 'create', boh || '{"side": "FOH", "slug": "zztest44f", "abbr": "ZZ44F", "pin": "61442"}') ->> 'ok')::boolean
        and (public.mog_hq_stores(tok, 'create', boh || '{"side": "FOH", "site": "ZZ Smoke 44x", "slug": "zztest44x", "abbr": "ZZ44X", "pin": "61443"}') ->> 'ok')::boolean;
    insert into mog.vendors (slug, name, mults) select 'zztest44', n, array_fill(1::numeric, array[7]) from unnest(array['V', 'W']) n;
    insert into mog.areas (slug, name, ord) values ('zztest44', 'Walk-in', 10);
    insert into mog.items (slug, item_id, name, primary_vendor, eligible_vendors, seq) values
      ('zztest44', 'ITEM-0001', 'Lime', 'V', '{V,W}', 1),
      ('zztest44', 'ITEM-0002', 'Mint', 'V', '{V}', 2),
      ('zztest44', 'ITEM-0003', 'Salt', 'V', '{V}', 3);
    insert into mog.pick_rows (slug, vendor, item_id, area, shelf_order, seq) values
      ('zztest44', 'V', 'ITEM-0001', 'Walk-in', 10, 1), ('zztest44', 'V', 'ITEM-0002', 'Walk-in', 20, 2),
      ('zztest44', 'V', 'ITEM-0003', 'Walk-in', 30, 3);
    ed := public.mog_editor_login('zztest44', '61441') -> 'data' ->> 'token';
    perform pg_temp.chk('setup: a BOH and FOH pair and a store alone, three items, Manage signed in',
      v_ok and ed is not null and mog.store_sibling('zztest44') = 'zztest44f' and mog.store_sibling('zztest44x') is null, null);

    -- ---- #130 two people at once ----
    -- Page B's change is made from tables read before page A's save.
    v_ops := jsonb_build_array(pg_temp.row44('W', 'ITEM-0001', 'Walk-in'));
    r := public.mog_editor_apply(ed, 'A: W off Lime', 'A', jsonb_build_array(pg_temp.item44('ITEM-0001', '{"eligible": ["V"]}')));
    r2 := public.mog_editor_apply(ed, 'B: Lime on W''s list', 'B', v_ops);
    perform pg_temp.chk('two people: a row on a vendor someone just took off the item is refused, nothing written',
      (r ->> 'ok')::boolean and r2 ->> 'error' like 'CONFLICT%' and pg_temp.is44('ITEM-0001') = 'V | V@Walk-in', r2);

    r := public.mog_editor_apply(ed, 'A: W on Mint', 'A', jsonb_build_array(pg_temp.item44('ITEM-0002', '{"eligible": ["V", "W"]}')));
    v_ops := jsonb_build_array(pg_temp.row44('W', 'ITEM-0002', 'Walk-in'));
    r := public.mog_editor_apply(ed, 'A: Mint inactive', 'A', jsonb_build_array(
           pg_temp.item44('ITEM-0002', '{"active": false}'), pg_temp.row44('V', 'ITEM-0002', null)));
    r2 := public.mog_editor_apply(ed, 'B: Mint on W''s list', 'B', v_ops);
    perform pg_temp.chk('two people: a row of an item someone just made inactive is refused, nothing written',
      (r ->> 'ok')::boolean and r2 ->> 'error' like 'CONFLICT%' and pg_temp.is44('ITEM-0002') = 'V,W | ', r2);
    r := public.mog_editor_apply(ed, 'Mint active again', 'A', jsonb_build_array(
           pg_temp.item44('ITEM-0002', '{"active": true, "eligible": ["V"]}'), pg_temp.row44('V', 'ITEM-0002', 'Walk-in')));
    perform pg_temp.chk('one save that makes an item active and gives it its row goes',
      (r ->> 'ok')::boolean and pg_temp.is44('ITEM-0002') = 'V | V@Walk-in', r);

    r := public.mog_editor_apply(ed, 'W on Lime', 'A', jsonb_build_array(
           pg_temp.row44('W', 'ITEM-0001', 'Walk-in'), pg_temp.item44('ITEM-0001', '{"eligible": ["V", "W"]}')));
    perform pg_temp.chk('the row before the card in one save goes: only the end counts',
      (r ->> 'ok')::boolean and pg_temp.is44('ITEM-0001') = 'V,W | V@Walk-in,W@Walk-in', r);

    -- An item left with such a row by an older version.
    insert into mog.pick_rows (slug, vendor, item_id, area, shelf_order, seq) values ('zztest44', 'W', 'ITEM-0003', 'Walk-in', 40, 9);
    r := public.mog_editor_apply(ed, 'Salt: pack', 'A', jsonb_build_array(pg_temp.item44('ITEM-0003', '{"pack": "BOX"}')));
    r2 := public.mog_editor_apply(ed, 'Salt and Mint', 'A', jsonb_build_array(
            pg_temp.item44('ITEM-0003', '{"pack": "BAG"}'), pg_temp.row44('W', 'ITEM-0002', 'Walk-in')));
    perform pg_temp.chk('an item that already holds such a row stays editable; another item''s new one is still refused',
      (r ->> 'ok')::boolean and r2 ->> 'error' like 'CONFLICT%'
        and (select i.pack from mog.items i where i.slug = 'zztest44' and i.item_id = 'ITEM-0003') = 'BOX', r2);

    -- ---- #130 Undo ----
    c1 := (public.mog_editor_apply(ed, 'Lime off W''s list', 'A', jsonb_build_array(pg_temp.row44('W', 'ITEM-0001', null))) -> 'data' ->> 'changeId')::bigint;
    c2 := (public.mog_editor_apply(ed, 'W off Lime', 'A', jsonb_build_array(pg_temp.item44('ITEM-0001', '{"eligible": ["V"]}'))) -> 'data' ->> 'changeId')::bigint;
    c3 := (public.mog_editor_apply(ed, 'Lime: pack', 'A', jsonb_build_array(pg_temp.item44('ITEM-0001', '{"pack": "BOX"}'))) -> 'data' ->> 'changeId')::bigint;
    r := public.mog_editor_undo(ed, c1, 'A');
    perform pg_temp.chk('Undo that would put the row back is refused and names the change to the item''s vendors, not the pack edit after it',
      r ->> 'error' = 'CONFLICT' and (r -> 'laterChange' ->> 'id')::bigint = c2 and pg_temp.is44('ITEM-0001') = 'V | V@Walk-in', r);
    r := public.mog_editor_undo(ed, c2, 'A');
    perform pg_temp.chk('a row changed since still names the last change that touched it, as before',
      r ->> 'error' = 'CONFLICT' and (r -> 'laterChange' ->> 'id')::bigint = c3, r);
    v_ok := (public.mog_editor_undo(ed, c3, 'A') ->> 'ok')::boolean and (public.mog_editor_undo(ed, c2, 'A') ->> 'ok')::boolean
        and (public.mog_editor_undo(ed, c1, 'A') ->> 'ok')::boolean;
    perform pg_temp.chk('undone in the order it says, the card and the row are back',
      v_ok and pg_temp.is44('ITEM-0001') = 'V,W | V@Walk-in,W@Walk-in', to_jsonb(pg_temp.is44('ITEM-0001')));
    c1 := (public.mog_editor_apply(ed, 'Lime off W''s list again', 'A', jsonb_build_array(pg_temp.row44('W', 'ITEM-0001', null))) -> 'data' ->> 'changeId')::bigint;
    c2 := (public.mog_editor_apply(ed, 'Lime inactive', 'A', jsonb_build_array(
             pg_temp.item44('ITEM-0001', '{"active": false}'), pg_temp.row44('V', 'ITEM-0001', null))) -> 'data' ->> 'changeId')::bigint;
    r := public.mog_editor_undo(ed, c1, 'A');
    perform pg_temp.chk('Undo that would put an inactive item on a list names the change that made it inactive',
      r ->> 'error' = 'CONFLICT' and (r -> 'laterChange' ->> 'id')::bigint = c2, r);
    r := public.mog_editor_undo(ed, c2, 'A');

    -- ---- #129 an area or a vendor with items still on it ----
    c1 := (public.mog_editor_apply(ed, 'Added Freezer', 'A', jsonb_build_array(pg_temp.op44('areas', '{"name": "Freezer"}', '{"ord": 20}'))) -> 'data' ->> 'changeId')::bigint;
    r2 := public.mog_editor_apply(ed, 'Mint to Freezer', 'A', jsonb_build_array(pg_temp.row44('V', 'ITEM-0002', 'Freezer')));
    r := public.mog_editor_undo(ed, c1, 'A');
    perform pg_temp.chk('Undo of an added area with an item in it is refused, and the item keeps its row',
      (r2 ->> 'ok')::boolean and r ->> 'error' = 'CONFLICT' and pg_temp.is44('ITEM-0002') = 'V | V@Freezer', r);
    r := public.mog_editor_apply(ed, 'Removed Freezer', 'A', jsonb_build_array(
           pg_temp.row44('V', 'ITEM-0002', 'Walk-in'), pg_temp.op44('areas', '{"name": "Freezer"}', null)));
    perform pg_temp.chk('an area removed with its item moved off in the same save goes',
      (r ->> 'ok')::boolean and pg_temp.is44('ITEM-0002') = 'V | V@Walk-in', r);

    c1 := (public.mog_editor_apply(ed, 'Added Q', 'A', jsonb_build_array(
             pg_temp.op44('vendors', '{"name": "Q"}', '{"mults": [1,1,1,1,1,1,1], "cutoff": null}'))) -> 'data' ->> 'changeId')::bigint;
    r2 := public.mog_editor_apply(ed, 'Q on Mint', 'A', jsonb_build_array(pg_temp.item44('ITEM-0002', '{"eligible": ["V", "Q"]}')));
    r := public.mog_editor_undo(ed, c1, 'A');
    perform pg_temp.chk('Undo of an added vendor still on an item''s card is refused',
      (r2 ->> 'ok')::boolean and r ->> 'error' = 'CONFLICT' and exists (select 1 from mog.vendors where slug = 'zztest44' and name = 'Q'), r);
    insert into mog.vendors (slug, name, mults) values ('zztest44', 'Q', array_fill(1::numeric, array[7])) on conflict do nothing;   -- there already, unless the row above failed
    update mog.items set primary_vendor = 'Q', eligible_vendors = '{V}' where slug = 'zztest44' and item_id = 'ITEM-0002';
    insert into mog.pick_rows (slug, vendor, item_id, area, shelf_order, seq) values ('zztest44', 'Q', 'ITEM-0002', 'Walk-in', 50, 10);
    r := public.mog_editor_undo(ed, c1, 'A');
    perform pg_temp.chk('and so is one whose count list still has an item its card forgot',
      r ->> 'error' = 'CONFLICT' and pg_temp.is44('ITEM-0002') = 'V | Q@Walk-in,V@Walk-in', r);
    r := public.mog_editor_apply(ed, 'Removed Q', 'A', jsonb_build_array(
           pg_temp.item44('ITEM-0002', '{"primaryVendor": "V"}'), pg_temp.row44('Q', 'ITEM-0002', null), pg_temp.op44('vendors', '{"name": "Q"}', null)));
    perform pg_temp.chk('a vendor removed with its rows and its name on the cards in the same save goes',
      (r ->> 'ok')::boolean and pg_temp.is44('ITEM-0002') = 'V | V@Walk-in', r);

    -- ---- #119 a number no count can be ----
    v_day := (select st.cycle_date from mog.store_state st where st.slug = 'zztest44');
    t_b := public.mog_login('zztest44', '61441') -> 'data' ->> 'token';
    r := public.mog_save_counts2(t_b, v_day, 'V', '[{"id": "ITEM-0001", "onHand": 5}, {"id": "ITEM-0002", "onHand": 7}]', 'Ana');
    update mog.counts set updated_at = updated_at - interval '1 minute' where slug = 'zztest44';
    r := public.mog_save_counts2(t_b, v_day, 'V', '[{"id": "ITEM-0001", "onHand": 200000}, {"id": "ITEM-0002", "onHand": 8}]', 'Ben');
    perform pg_temp.chk('counts: 200000 leaves the 5 before it and who counted it; the other item is saved',
      (r -> 'data' ->> 'saved')::int = 1
        and (select string_agg(k.item_id || '=' || k.on_hand || ' ' || k.counted_by, ', ' order by k.item_id)
               from mog.counts k where k.slug = 'zztest44') = 'ITEM-0001=5 Ana, ITEM-0002=8 Ben', r);
    r := public.mog_save_counts2(t_b, v_day, 'V', '[{"id": "ITEM-0001", "onHand": -5}]', 'Ben');
    perform pg_temp.chk('counts: a number below 0 is skipped too',
      (r -> 'data' ->> 'saved')::int = 0 and (select k.on_hand from mog.counts k where k.slug = 'zztest44' and k.item_id = 'ITEM-0001') = 5, r);
    r := public.mog_save_counts2(t_b, v_day, 'V', '[{"id": "ITEM-0001", "onHand": null}]', 'Ben');
    perform pg_temp.chk('counts: a count cleared on the phone is still stored blank',
      (r -> 'data' ->> 'saved')::int = 1 and exists (select 1 from mog.counts k where k.slug = 'zztest44' and k.item_id = 'ITEM-0001' and k.on_hand is null), r);

    -- ---- #112 a PIN change ----
    t_b := public.mog_login('zztest44', '61442') -> 'data' ->> 'token';   -- BOH, opened with the FOH PIN
    perform public.mog_login('zztest44f', '61442');
    t_x := public.mog_login('zztest44x', '61443') -> 'data' ->> 'token';
    v_ok := (public.mog_snapshot(t_b) ->> 'ok')::boolean;
    r := mog.store_set_pin('zz smoke 44', 'zztest44f', '61449');
    r2 := public.mog_snapshot(t_b);
    perform pg_temp.chk('a PIN change at FOH signs out everyone at BOH too, and counts both',
      v_ok and r2 ->> 'error' = 'SESSION_EXPIRED' and (r ->> 'signedOut')::int >= 3
        and not exists (select 1 from mog.sessions s where s.slug in ('zztest44', 'zztest44f')), r);
    r2 := public.mog_snapshot(t_x);
    perform pg_temp.chk('and nobody at another location', (r2 ->> 'ok')::boolean, r2 -> 'error');
    r := public.mog_login('zztest44', '61449');
    r2 := public.mog_login('zztest44', '61442');
    perform pg_temp.chk('the new PIN opens BOH, the old one no longer does',
      (r ->> 'ok')::boolean and r2 ->> 'error' = 'Invalid PIN', r2);
    r := mog.store_set_pin('zz smoke 44', 'zztest44x', '61448');
    perform pg_temp.chk('a store with no other side signs out its own only',
      (r ->> 'signedOut')::int = 1 and exists (select 1 from mog.sessions s where s.slug = 'zztest44'), r);

    -- ---- #113 Edit store: what's left out stays ----
    r := pg_temp.edit44('{"abbr": "ZZ44N"}');
    perform pg_temp.chk('Edit store: the code alone keeps the name, the address and the test tick',
      r -> 'changed' = '["code"]' and r ->> 'location' = 'Lei''d Poke ZZ Smoke 44 BOH (TEST)' and r ->> 'address' = '1 Test St'
        and (r ->> 'isTest')::boolean and r ->> 'abbr' = 'ZZ44N', r);
    r := pg_temp.edit44('{"address": "9 Pike"}');
    perform pg_temp.chk('Edit store: the address alone keeps the name and the code',
      r -> 'changed' = '["address"]' and r ->> 'location' = 'Lei''d Poke ZZ Smoke 44 BOH (TEST)' and r ->> 'abbr' = 'ZZ44N', r);
    r := pg_temp.edit44('{}');
    perform pg_temp.chk('Edit store: nothing sent changes nothing, and names no pair',
      r -> 'changed' = '[]' and not r ? 'pair' and not r ? 'pairWas', r);
    r := pg_temp.edit44('{"site": ""}');
    perform pg_temp.chk('Edit store: an empty site is still refused', r ->> 'error' like 'REJECTED: the site is 2 to 40 letters%', r);
    update mog.stores set location = 'Lei’d Poke ZZ Smoke 44 BOH (TEST)' where slug = 'zztest44';
    r := pg_temp.edit44('{"abbr": "ZZ44B"}');
    perform pg_temp.chk('Edit store: a name with a curly apostrophe keeps its site',
      r ->> 'location' = 'Lei''d Poke ZZ Smoke 44 BOH (TEST)' and r ->> 'abbr' = 'ZZ44B', r);

    -- ---- #114 a pair that ends or starts ----
    r := pg_temp.edit44('{"site": "ZZ Smoke 44 East"}');
    perform pg_temp.chk('Edit store: a new site that ends the pair says whose',
      r ->> 'pairWas' = 'Lei''d Poke ZZ Smoke 44 FOH (TEST)' and r ? 'pair' and r -> 'pair' = 'null'::jsonb, r);
    r := pg_temp.edit44('{"site": "ZZ Smoke 44x"}');
    perform pg_temp.chk('Edit store: one that starts a pair names it',
      r ->> 'pair' = 'Lei''d Poke ZZ Smoke 44x FOH (TEST)' and r -> 'pairWas' = 'null'::jsonb, r);
    r := pg_temp.edit44('{"abbr": "ZZ44N"}');
    perform pg_temp.chk('Edit store: a pair left as it is isn''t mentioned', not r ? 'pair' and not r ? 'pairWas', r);

    -- ---- #125 Store Reports' name ----
    perform mog.provision_store('zztest44s');
    insert into mog.sr_stores (slug, sr_store, dept) values ('zztest44s', 'zz44', 'boh');
    v_out := mog.sr_signin_new_key();
    r := public.mog_sr_signin_new(v_out, 'zztest44s', 'Maria Guadalupe Hernandez Villanueva de la Cruz');
    perform pg_temp.chk('Store Reports: a name of 47 characters is cut at 40, as People takes',
      (r ->> 'ok')::boolean and (select g.name from mog.sr_signins g where g.slug = 'zztest44s') = 'Maria Guadalupe Hernandez Villanueva de',
      (select to_jsonb(g.name) from mog.sr_signins g where g.slug = 'zztest44s'));

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the new helper isn''t open to the public key; the three entry points still are',
      not has_function_privilege('anon', 'mog.pick_rows_astray(text)', 'execute')
        and not has_function_privilege('anon', 'mog.editor_apply_ops(text, jsonb)', 'execute')
        and has_function_privilege('anon', 'public.mog_editor_undo(text, bigint, text)', 'execute')
        and has_function_privilege('anon', 'public.mog_save_counts2(text, date, text, jsonb, text)', 'execute')
        and has_function_privilege('anon', 'public.mog_sr_signin_new(text, text, text)', 'execute'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke44_rollback' using detail = current_setting('mog.smoke44');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke44_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke44', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept, and Store Reports'' key is unchanged',
    not exists (select 1 from mog.stores where slug like 'zztest44%')
      and not exists (select 1 from mog.items where slug like 'zztest44%')
      and not exists (select 1 from mog.counts where slug like 'zztest44%')
      and not exists (select 1 from mog.change_log where slug like 'zztest44%')
      and not exists (select 1 from mog.sr_signins where slug like 'zztest44%')
      and not exists (select 1 from mog.hq_users where name like 'zz smoke 44%')
      and (select k.key_hash from mog.sr_signin k where k.id) is not distinct from v_key_before, null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke44')::jsonb) with ordinality as e(c, n)
 order by e.n;
