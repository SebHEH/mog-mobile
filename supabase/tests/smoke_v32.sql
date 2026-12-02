-- =====================================================================
-- MOG schema v32 — smoke test (run AFTER schema_v32.sql)
-- =====================================================================
-- Audit #39, #59, #60 and #61 on the throwaway store 'zztest32' (its phone
-- signed in, its catalog in the app). Checks:
--   * #61 mog.items refuses a par below 0, above 100000 or NaN, and text
--     over its length (SKU 300, notes 2000); a blank par and the limits
--     themselves are fine;
--   * #60 a count save (mog_save_counts2) stores the store's items only,
--     on the current cycle and the 7 days before it (none for a future day
--     or 8 days back), on hand 0 to 100000 (else blank); a store whose
--     catalog isn't in the app still takes any item;
--   * #39 a recap try that missed someone is "try again" (the flag unset,
--     the log row not OK) until the third, then "partly sent" (the flag
--     set); everyone reached is "sent" (OK); nobody on the third "gave up";
--   * #59 mog_recipients_save2 saves when the list as loaded is the stored
--     one (in any order, the address in any case), answers CONFLICT with the
--     list now and saves nothing when it isn't, and needs the list as
--     loaded;
--   * the new function is open to anon, its helper isn't.
--
-- Rolls itself back, like smoke_v25: every write happens inside one inner
-- block that ends by raising 'mog_smoke32_rollback', which undoes all of it;
-- the results ride out in that error's detail. Nothing is ever kept. Every
-- row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke32', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke32',
    (current_setting('mog.smoke32')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- Does this statement break a check on mog.items? (true: refused)
create or replace function pg_temp.refused32(p_sql text)
returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when check_violation then
  return true;
end;
$$;

create or replace function pg_temp.count32(p_item text, p_cycle date)
returns numeric language sql as $$
  select k.on_hand from mog.counts k where k.slug = 'zztest32' and k.item_id = p_item and k.cycle_date = p_cycle;
$$;

create or replace function pg_temp.has32(p_item text, p_cycle date)
returns boolean language sql as $$
  select exists (select 1 from mog.counts k where k.slug = 'zztest32' and k.item_id = p_item and k.cycle_date = p_cycle);
$$;

do $$
declare
  k     text;
  tok   text;
  r     jsonb;
  cur   jsonb;
  v_out text;
  c0    date := date '2026-11-20';
  tabs  jsonb := '{
    "profile": {"timeZone": "America/New_York", "location": "ZZ Smoke 32", "abbr": "ZZ32", "concept": "roll-play"},
    "vendors": [{"name": "Sysco", "mults": [1,1,1,1,1,1,1], "cutoff": null}],
    "areas":   [{"name": "Walk-in", "ord": 10}],
    "items":   [{"id": "ITEM-0001", "name": "Lime", "primaryVendor": "Sysco", "pack": "CS", "par": 3, "active": true,
                 "useMult": true, "notes": "", "sku": "", "category": "", "eligible": ["Sysco"], "seq": 1},
                {"id": "ITEM-0002", "name": "Mint", "primaryVendor": "Sysco", "pack": "BU", "par": 2, "active": true,
                 "useMult": true, "notes": "", "sku": "", "category": "", "eligible": ["Sysco"], "seq": 2}],
    "pickRows": [{"vendor": "Sysco", "id": "ITEM-0001", "area": "Walk-in", "shelfOrder": 10, "seq": 1},
                 {"vendor": "Sysco", "id": "ITEM-0002", "area": "Walk-in", "shelfOrder": 20, "seq": 2}]}';
begin
  if exists (select 1 from mog.stores where slug = 'zztest32') then
    raise exception 'smoke_v32: a store zztest32 already exists; this file never keeps one, so look before running';
  end if;

  begin
    k := mog.provision_store('zztest32');
    perform public.mog_sync_set_pins('zztest32', k, '4321', null);
    perform mog.replace_catalog_tables('zztest32', tabs);
    perform public.mog_sync_push_catalog('zztest32', k, 1, mog.catalog_from_tables('zztest32'));
    insert into mog.store_state (slug, cycle_date, day_of_week) values ('zztest32', c0, 'Fri')
    on conflict (slug) do update set cycle_date = excluded.cycle_date;
    perform public.mog_sync_set_phone_direct('zztest32', k, true);
    perform public.mog_sync_switch_editor('zztest32', k, false);
    tok := public.mog_login('zztest32', '4321') -> 'data' ->> 'token';

    -- ---- #61 mog.items ----
    perform pg_temp.chk('items: par below 0, above 100000 and NaN are refused',
      pg_temp.refused32($q$update mog.items set par = -5 where slug = 'zztest32' and item_id = 'ITEM-0001'$q$)
        and pg_temp.refused32($q$update mog.items set par = 100001 where slug = 'zztest32' and item_id = 'ITEM-0001'$q$)
        and pg_temp.refused32($q$update mog.items set par = 'NaN' where slug = 'zztest32' and item_id = 'ITEM-0001'$q$), null);
    perform pg_temp.chk('items: a blank par, 0 and 100000 are fine',
      not pg_temp.refused32($q$update mog.items set par = null where slug = 'zztest32' and item_id = 'ITEM-0001'$q$)
        and not pg_temp.refused32($q$update mog.items set par = 0 where slug = 'zztest32' and item_id = 'ITEM-0001'$q$)
        and not pg_temp.refused32($q$update mog.items set par = 100000 where slug = 'zztest32' and item_id = 'ITEM-0001'$q$), null);
    perform pg_temp.chk('items: SKU 300 and notes 2000 are fine; 301 and 2001 are refused',
      not pg_temp.refused32($q$update mog.items set sku = repeat('s', 300), notes = repeat('n', 2000) where slug = 'zztest32' and item_id = 'ITEM-0001'$q$)
        and pg_temp.refused32($q$update mog.items set sku = repeat('s', 301) where slug = 'zztest32' and item_id = 'ITEM-0001'$q$)
        and pg_temp.refused32($q$update mog.items set notes = repeat('n', 2001) where slug = 'zztest32' and item_id = 'ITEM-0001'$q$)
        and pg_temp.refused32($q$update mog.items set pack = repeat('p', 101) where slug = 'zztest32' and item_id = 'ITEM-0001'$q$)
        and pg_temp.refused32($q$update mog.items set category = repeat('c', 101) where slug = 'zztest32' and item_id = 'ITEM-0001'$q$), null);

    -- ---- #60 the count save ----
    r := public.mog_save_counts2(tok, c0, 'Sysco', '[{"id": "ITEM-0001", "onHand": 3}, {"id": "NOSUCH", "onHand": 4}]', 'Smoke');
    perform pg_temp.chk('counts: the store''s item is stored, an item it doesn''t have is not',
      (r -> 'data' ->> 'saved')::int = 1 and pg_temp.count32('ITEM-0001', c0) = 3 and not pg_temp.has32('NOSUCH', c0), r);
    r := public.mog_save_counts2(tok, c0 + 1, 'Sysco', '[{"id": "ITEM-0001", "onHand": 5}]', 'Smoke');
    perform pg_temp.chk('counts: nothing for a future day',
      (r -> 'data' ->> 'saved')::int = 0 and not pg_temp.has32('ITEM-0001', c0 + 1), r);
    r := public.mog_save_counts2(tok, c0 - 8, 'Sysco', '[{"id": "ITEM-0001", "onHand": 5}]', 'Smoke');
    perform pg_temp.chk('counts: nothing for 8 days back',
      (r -> 'data' ->> 'saved')::int = 0 and not pg_temp.has32('ITEM-0001', c0 - 8), r);
    r := public.mog_save_counts2(tok, c0 - 7, 'Sysco', '[{"id": "ITEM-0001", "onHand": 6}]', 'Smoke');
    perform pg_temp.chk('counts: 7 days back still lands, answered late (stale)',
      (r -> 'data' ->> 'saved')::int = 1 and (r -> 'data' ->> 'stale')::boolean and pg_temp.count32('ITEM-0001', c0 - 7) = 6, r);
    r := public.mog_save_counts2(tok, c0, 'Sysco', '[{"id": "ITEM-0001", "onHand": 1e300}, {"id": "ITEM-0002", "onHand": -5}]', 'Smoke');
    perform pg_temp.chk('counts: on hand above 100000 or below 0 is stored blank',
      pg_temp.has32('ITEM-0001', c0) and pg_temp.count32('ITEM-0001', c0) is null
        and pg_temp.has32('ITEM-0002', c0) and pg_temp.count32('ITEM-0002', c0) is null, r);
    r := public.mog_save_counts2(tok, c0, 'Sysco', '[{"id": "ITEM-0001", "onHand": 100000}, {"id": "ITEM-0002", "onHand": 0}]', 'Smoke');
    perform pg_temp.chk('counts: 0 and 100000 are stored',
      pg_temp.count32('ITEM-0001', c0) = 100000 and pg_temp.count32('ITEM-0002', c0) = 0, r);
    update mog.stores set editor_direct = false where slug = 'zztest32';
    perform mog.upsert_counts('zztest32', c0, 'Sysco', '[{"id": "OLDITEM", "onHand": 2}]');
    perform pg_temp.chk('counts: a store whose catalog isn''t in the app still takes any item', pg_temp.count32('OLDITEM', c0) = 2, null);
    update mog.stores set editor_direct = true where slug = 'zztest32';

    -- ---- #39 the recap ----
    update mog.store_state set recap_due = c0, recap_tries = 1, recap_sent_for = null where slug = 'zztest32';
    r := mog.night_recap_done('zztest32', c0, 2, 1, '{"attempt": 1}');
    perform pg_temp.chk('recap: try 1 missed someone: try again, the flag unset, the log row not OK',
      r ->> 'state' = 'try again'
        and (select recap_sent_for is null and recap_due = c0 from mog.store_state where slug = 'zztest32')
        and (select not ok from mog.night_log where slug = 'zztest32' and step = 'recap' order by id desc limit 1), r);
    update mog.store_state set recap_tries = 2 where slug = 'zztest32';
    r := mog.night_recap_done('zztest32', c0, 2, 1, '{"attempt": 2}');
    perform pg_temp.chk('recap: try 2 missed someone: still try again', r ->> 'state' = 'try again', r);
    update mog.store_state set recap_tries = 3 where slug = 'zztest32';
    r := mog.night_recap_done('zztest32', c0, 2, 1, '{"attempt": 3}');
    perform pg_temp.chk('recap: try 3 missed someone: partly sent, the flag set, the log row not OK',
      r ->> 'state' = 'partly sent'
        and (select recap_sent_for = c0 and recap_due is null from mog.store_state where slug = 'zztest32')
        and (select not ok from mog.night_log where slug = 'zztest32' and step = 'recap' order by id desc limit 1), r);
    update mog.store_state set recap_due = c0 - 1, recap_tries = 1, recap_sent_for = null where slug = 'zztest32';
    r := mog.night_recap_done('zztest32', c0 - 1, 3, 0, '{"attempt": 1}');
    perform pg_temp.chk('recap: everyone reached: sent, the log row OK',
      r ->> 'state' = 'sent' and (select ok from mog.night_log where slug = 'zztest32' and step = 'recap' order by id desc limit 1), r);
    update mog.store_state set recap_due = c0 - 2, recap_tries = 3, recap_sent_for = null where slug = 'zztest32';
    r := mog.night_recap_done('zztest32', c0 - 2, 0, 3, '{"attempt": 3}');
    perform pg_temp.chk('recap: nobody reached on try 3: gave up, still owed',
      r ->> 'state' = 'gave up' and (select recap_due = c0 - 2 from mog.store_state where slug = 'zztest32'), r);

    -- ---- #59 recipients ----
    r := public.mog_recipients_save(tok, '[{"name": "Ana", "email": "ana@example.com", "active": true},
                                            {"name": "Bob", "email": "bob@example.com", "active": true}]', false);
    cur := public.mog_recipients_get(tok) -> 'data' -> 'recipients';
    r := public.mog_recipients_save2(tok, cur || '[{"name": "Cy", "email": "cy@example.com", "active": true}]', cur, false);
    perform pg_temp.chk('recipients: saved when the list as loaded is the stored one',
      (r ->> 'ok')::boolean and jsonb_array_length(mog.recipients_json('zztest32')) = 3, r);
    r := public.mog_recipients_save2(tok, cur || '[{"name": "Dee", "email": "dee@example.com", "active": true}]', cur, false);
    perform pg_temp.chk('recipients: a list loaded before someone else''s save gets CONFLICT and the list now; nothing saved',
      r ->> 'error' like 'CONFLICT:%' and jsonb_array_length(r -> 'recipients') = 3
        and not exists (select 1 from mog.recipients where slug = 'zztest32' and email = 'dee@example.com'), r);
    cur := public.mog_recipients_get(tok) -> 'data' -> 'recipients';
    r := public.mog_recipients_save2(tok, cur,
      (select jsonb_agg(jsonb_set(e, '{email}', to_jsonb(upper(e ->> 'email'))) order by e ->> 'name' desc) from jsonb_array_elements(cur) e), false);
    perform pg_temp.chk('recipients: the list as loaded matches in any order and any case of the address', (r ->> 'ok')::boolean, r);
    r := public.mog_recipients_save2(tok, cur, null, false);
    perform pg_temp.chk('recipients: the list as loaded is required', not (r ->> 'ok')::boolean and r ->> 'error' not like 'CONFLICT%', r);
    perform pg_temp.chk('anon: mog_recipients_save2 open, mog.recipients_sig closed',
      has_function_privilege('anon', 'public.mog_recipients_save2(text, jsonb, jsonb, boolean)', 'execute')
        and not has_function_privilege('anon', 'mog.recipients_sig(jsonb)', 'execute')
        and not has_function_privilege('anon', 'mog.upsert_counts(text, date, text, jsonb)', 'execute'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke32_rollback' using detail = current_setting('mog.smoke32');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke32_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke32', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept (store, state, items, counts, recipients, night log)',
    not exists (select 1 from mog.stores where slug = 'zztest32')
      and not exists (select 1 from mog.store_state where slug = 'zztest32')
      and not exists (select 1 from mog.items where slug = 'zztest32')
      and not exists (select 1 from mog.counts where slug = 'zztest32')
      and not exists (select 1 from mog.recipients where slug = 'zztest32')
      and not exists (select 1 from mog.night_log where slug = 'zztest32'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke32')::jsonb) with ordinality as e(c, n)
 order by e.n;
