-- =====================================================================
-- MOG schema v42 — smoke test (run AFTER schema_v42.sql)
-- =====================================================================
-- Audit 2026-12-22, #106, #108 and #109, on throwaway stores 'zztest42...'
-- made in this run. Checks:
--   * Edit store: a store with an order, a count, a MarginEdge unit or a
--     Store Reports link can't become a test store, and nothing is written;
--     so HQ still can't remove it; its other edits still save; a store
--     never used can; a test store with counts stays editable;
--   * the Sunday email: off for a new store, on by its switch only; it waits,
--     with no row written, while MarginEdge's invoices are over 36 hours
--     old, and is owed again once they arrive;
--   * the maintainer's alert: a feed that is behind, an email that gave up,
--     one whose three runs died; not with the switch off, not on Monday, not
--     while a try is still ahead; the claim records both new kinds;
--   * privileges: the new helper isn't open to the public key.
--
-- Rolls itself back, as smoke_v25 on do: every write happens inside one
-- inner block that ends by raising 'mog_smoke42_rollback', which undoes all
-- of it; the results ride out in that error's detail.
-- Every row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke42', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke42',
    (current_setting('mog.smoke42')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- A Roll Play store as HQ has them, at site 'ZZ Smoke <key>', BOH.
create or replace function pg_temp.store42(p_slug text, p_site text)
returns void language plpgsql as $$
begin
  perform mog.provision_store(p_slug);
  update mog.stores set concept = 'roll-play', side = 'BOH', abbr = upper(right(p_slug, 6)),
         location = mog.concept_name('roll-play') || ' ' || p_site || ' BOH'
   where slug = p_slug;
end;
$$;

-- An Edit store save: 'saved', or the refusal (which undoes its own writes).
create or replace function pg_temp.edit42(p_slug text, p_site text, p_test boolean)
returns text language plpgsql as $$
begin
  perform mog.store_edit('zz smoke 42', jsonb_build_object('slug', p_slug, 'site', p_site, 'abbr', upper(right(p_slug, 6)), 'isTest', p_test));
  return 'saved';
exception when raise_exception then
  return sqlerrm;
end;
$$;

-- HQ's removal of a test store, the address typed: 'gone', or the refusal.
create or replace function pg_temp.retire42(p_slug text)
returns text language plpgsql as $$
begin
  perform mog.store_retire('zz smoke 42', p_slug, p_slug);
  return 'gone';
exception when raise_exception then
  return sqlerrm;
end;
$$;

-- Is this store's Sunday email owed at p_at?
create or replace function pg_temp.owed42(p_slug text, p_at timestamptz)
returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(mog.night_due(p_at)) e
                  where e ->> 'step' = 'unscanned' and e ->> 'slug' = p_slug);
$$;

-- The problem of this kind the night names for this store, or null.
create or replace function pg_temp.prob42(p_slug text, p_kind text, p_at timestamptz)
returns jsonb language sql as $$
  select e from jsonb_array_elements(mog.night_problems(p_at)) e
   where e ->> 'slug' = p_slug and e ->> 'kind' = p_kind;
$$;

do $$
declare
  t8    timestamptz := timestamptz '2026-12-06 13:00:00+00';   -- Sunday 8:00 AM New York
  sun   date := date '2026-12-06';
  r     jsonb;
  v     text;
  v_out text;
begin
  if exists (select 1 from mog.stores where slug like 'zztest42%')
     or exists (select 1 from mog.me_units where me_unit_id between 9000042 and 9000045) then
    raise exception 'smoke_v42: a zztest42 store or unit 9000042-45 already exists; this file never keeps one, so look before running';
  end if;

  begin
    -- ---- #106: Edit store ----
    perform pg_temp.store42('zztest42o', 'ZZ Smoke 42o');
    perform pg_temp.store42('zztest42c', 'ZZ Smoke 42c');
    perform pg_temp.store42('zztest42u', 'ZZ Smoke 42u');
    perform pg_temp.store42('zztest42s', 'ZZ Smoke 42s');
    perform pg_temp.store42('zztest42n', 'ZZ Smoke 42n');
    insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, qty_ordered)
    values ('zztest42o', date '2026-12-01', 1, 'ZZ42 Sysco', 'ITEM-0001', 'ZZ42 Item', 3);
    insert into mog.counts (slug, cycle_date, vendor, item_id, on_hand)
    values ('zztest42c', date '2026-12-01', 'ZZ42 Sysco', 'ITEM-0001', 1);
    insert into mog.me_units (me_unit_id, slug) values (9000045, 'zztest42u');
    insert into mog.sr_stores (slug, sr_store, dept) values ('zztest42s', 'zz_smoke_42', 'boh');

    v := pg_temp.edit42('zztest42o', 'ZZ Smoke 42o', true);
    perform pg_temp.chk('edit: a store with an order can''t become a test store, and nothing is written',
      v like 'REJECTED: Roll Play ZZ Smoke 42o BOH is in use %'
        and exists (select 1 from mog.stores s where s.slug = 'zztest42o' and not s.is_test
                      and s.location = 'Roll Play ZZ Smoke 42o BOH' and s.edited_at is null), to_jsonb(v));
    v := pg_temp.retire42('zztest42o');
    perform pg_temp.chk('remove: so HQ still can''t remove it',
      v like '%is a real store%' and exists (select 1 from mog.order_log where slug = 'zztest42o'), to_jsonb(v));
    v := pg_temp.edit42('zztest42c', 'ZZ Smoke 42c', true);
    perform pg_temp.chk('edit: nor one with a count', v like 'REJECTED: % is in use %', to_jsonb(v));
    v := pg_temp.edit42('zztest42u', 'ZZ Smoke 42u', true);
    perform pg_temp.chk('edit: nor one linked to MarginEdge', v like 'REJECTED: % is in use %', to_jsonb(v));
    v := pg_temp.edit42('zztest42s', 'ZZ Smoke 42s', true);
    perform pg_temp.chk('edit: nor one linked to Store Reports', v like 'REJECTED: % is in use %', to_jsonb(v));
    v := pg_temp.edit42('zztest42o', 'ZZ Smoke 42x', false);
    perform pg_temp.chk('edit: a store in use still takes a new name',
      v = 'saved' and exists (select 1 from mog.stores s where s.slug = 'zztest42o' and s.location = 'Roll Play ZZ Smoke 42x BOH'), to_jsonb(v));
    v := pg_temp.edit42('zztest42n', 'ZZ Smoke 42n', true);
    perform pg_temp.chk('edit: a store never used can become a test store',
      v = 'saved' and exists (select 1 from mog.stores s where s.slug = 'zztest42n' and s.is_test), to_jsonb(v));
    insert into mog.counts (slug, cycle_date, vendor, item_id, on_hand)
    values ('zztest42n', date '2026-12-01', 'ZZ42 Sysco', 'ITEM-0001', 1);
    v := pg_temp.edit42('zztest42n', 'ZZ Smoke 42m', true);
    perform pg_temp.chk('edit: a test store with counts of its own stays editable',
      v = 'saved' and exists (select 1 from mog.stores s where s.slug = 'zztest42n' and s.is_test
                                and s.location = 'Roll Play ZZ Smoke 42m BOH (TEST)'), to_jsonb(v));

    -- ---- #108: the switch and the feed ----
    perform pg_temp.store42('zztest42a', 'ZZ Smoke 42a');
    perform pg_temp.store42('zztest42b', 'ZZ Smoke 42b');
    perform pg_temp.store42('zztest42d', 'ZZ Smoke 42d');
    insert into mog.me_units (me_unit_id, slug) values (9000042, 'zztest42a'), (9000043, 'zztest42b'), (9000044, 'zztest42d');
    insert into mog.recipients (slug, pos, name, email, active, gm) values
      ('zztest42a', 1, 'GM', 'zz42a@example.com', true, true),
      ('zztest42b', 1, 'GM', 'zz42b@example.com', true, true),
      ('zztest42d', 1, 'GM', 'zz42d@example.com', true, true);
    insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, qty_ordered) values
      ('zztest42a', date '2026-12-01', 1, 'ZZ42 Missing', 'ITEM-0001', 'ZZ42 Item', 3),
      ('zztest42b', date '2026-12-01', 1, 'ZZ42 Missing', 'ITEM-0001', 'ZZ42 Item', 3),
      ('zztest42d', date '2026-12-01', 1, 'ZZ42 Missing', 'ITEM-0001', 'ZZ42 Item', 3);
    insert into mog.me_invoices (me_order_id, me_unit_id, vendor, vendor_key, invoice_date, updated_at) values
      ('zz42-a', 9000042, 'ZZ42 Other', mog.vendor_key('ZZ42 Other'), date '2026-12-01', t8 - interval '14 hours'),
      ('zz42-b', 9000043, 'ZZ42 Other', mog.vendor_key('ZZ42 Other'), date '2026-12-01', t8 - interval '14 hours'),
      ('zz42-d', 9000044, 'ZZ42 Other', mog.vendor_key('ZZ42 Other'), date '2026-12-01', t8 - interval '14 hours');

    r := mog.unscanned_claim('zztest42a', t8);
    perform pg_temp.chk('switch: off for a new store, so the night names it nowhere and the claim refuses, with no row',
      not (select bool_or(s.unscanned_on) from mog.stores s where s.slug like 'zztest42%')
        and not pg_temp.owed42('zztest42a', t8) and r ->> 'reason' = 'not turned on for this store'
        and not exists (select 1 from mog.unscanned_runs g where g.slug = 'zztest42a'), r);
    update mog.stores set unscanned_on = true where slug in ('zztest42a', 'zztest42b', 'zztest42d');
    perform pg_temp.chk('switch: on, with Saturday evening''s invoices in, the email is owed',
      pg_temp.owed42('zztest42a', t8) and pg_temp.prob42('zztest42a', 'feed', t8) is null, mog.night_due(t8));

    update mog.me_invoices set updated_at = t8 - interval '36 hours' where me_order_id = 'zz42-a';
    perform pg_temp.chk('feed: invoices exactly 36 hours old still count',
      not mog.unscanned_feed_stale('zztest42a', t8) and pg_temp.owed42('zztest42a', t8), null);
    update mog.me_invoices set updated_at = t8 - interval '36 hours 1 second' where me_order_id = 'zz42-a';
    r := mog.unscanned_claim('zztest42a', t8);
    perform pg_temp.chk('feed: older than that, nothing is owed or claimed, and no row is written',
      mog.unscanned_feed_stale('zztest42a', t8) and not pg_temp.owed42('zztest42a', t8)
        and not (r ->> 'due')::boolean and r ->> 'reason' like 'MarginEdge%36 hours%'
        and not exists (select 1 from mog.unscanned_runs g where g.slug = 'zztest42a'), r);
    r := pg_temp.prob42('zztest42a', 'feed', t8);
    perform pg_temp.chk('alert: the feed is named, with its newest invoice''s time; another store''s isn''t',
      r ->> 'cycle' = '2026-12-06' and (r ->> 'newestAt')::timestamptz = t8 - interval '36 hours 1 second'
        and r ->> 'location' = 'Roll Play ZZ Smoke 42a BOH'
        and pg_temp.prob42('zztest42b', 'feed', t8) is null, r);
    perform pg_temp.chk('alert: not before 8:00 AM, not on Monday, not with the switch off',
      pg_temp.prob42('zztest42a', 'feed', t8 - interval '1 minute') is null
        and pg_temp.prob42('zztest42a', 'feed', t8 + interval '1 day') is null
        and mog.unscanned_feed_stale('zztest42o', t8) is false, null);
    update mog.stores set unscanned_on = false where slug = 'zztest42a';
    perform pg_temp.chk('alert: a store whose email is off is never named', pg_temp.prob42('zztest42a', 'feed', t8) is null, null);
    update mog.stores set unscanned_on = true where slug = 'zztest42a';
    update mog.me_invoices set updated_at = t8 + interval '10 hours' where me_order_id = 'zz42-a';
    r := mog.unscanned_claim('zztest42a', t8 + interval '11 hours');
    perform pg_temp.chk('feed: once the invoices arrive that Sunday, the email goes and the alert stops',
      (r ->> 'due')::boolean and (r ->> 'attempt')::int = 1 and jsonb_array_length(r -> 'missing') = 1
        and pg_temp.prob42('zztest42a', 'feed', t8 + interval '11 hours') is null, r);

    -- ---- #109: an email that gave up ----
    for i in 0..2 loop
      perform mog.unscanned_claim('zztest42b', t8 + i * interval '15 minutes');
      if i = 2 then
        perform pg_temp.chk('alert: not named while a try is still ahead or under way',
          pg_temp.prob42('zztest42b', 'unscanned', t8 + interval '30 minutes') is null, null);
      end if;
      perform mog.unscanned_done('zztest42b', sun, '[]'::jsonb, 1, '{"errors": ["relay: zz quota"]}'::jsonb);
    end loop;
    r := pg_temp.prob42('zztest42b', 'unscanned', now());
    perform pg_temp.chk('alert: nor on a day that isn''t that Sunday', r is null or extract(dow from now() at time zone 'America/New_York') = 0, r);
    r := pg_temp.prob42('zztest42b', 'unscanned', t8 + interval '45 minutes');
    perform pg_temp.chk('alert: three failed tries are named, with the count that failed',
      (r ->> 'tries')::int = 3 and (r ->> 'sent')::int = 0 and (r ->> 'failed')::int = 1 and r ->> 'cycle' = '2026-12-06'
        and pg_temp.prob42('zztest42b', 'feed', t8 + interval '45 minutes') is null, r);
    -- Three runs that died after the claim: no outcome was ever kept.
    for i in 0..2 loop
      perform mog.unscanned_claim('zztest42d', t8 + i * interval '15 minutes');
    end loop;
    perform pg_temp.chk('alert: three runs that died are named once the last one''s 15 minutes are up',
      pg_temp.prob42('zztest42d', 'unscanned', t8 + interval '44 minutes') is null
        and pg_temp.prob42('zztest42d', 'unscanned', t8 + interval '45 minutes') is not null
        and (select g.state is null and g.tries = 3 from mog.unscanned_runs g where g.slug = 'zztest42d'),
      pg_temp.prob42('zztest42d', 'unscanned', t8 + interval '45 minutes'));

    -- ---- The alert's claim takes both kinds ----
    update mog.me_invoices set updated_at = t8 - interval '3 days' where me_order_id = 'zz42-a';
    update mog.unscanned_runs set state = null, tries = 0, next_at = null where slug = 'zztest42a';
    update mog.backup_watch set alert_to = 'zz42@example.com' where id;
    r := mog.night_alert_claim(t8 + interval '45 minutes');
    perform pg_temp.chk('alert: the claim names and records both kinds',
      (r ->> 'due')::boolean
        and (select count(*) = 1 from mog.night_alerts a where a.slug = 'zztest42a' and a.kind = 'feed' and a.cycle_date = sun)
        and (select count(*) = 2 from mog.night_alerts a where a.slug in ('zztest42b', 'zztest42d') and a.kind = 'unscanned' and a.cycle_date = sun), null);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the new helper isn''t open to the public key',
      not has_function_privilege('anon', 'mog.unscanned_feed_stale(text, timestamptz)', 'execute')
        and not has_function_privilege('authenticated', 'mog.unscanned_feed_stale(text, timestamptz)', 'execute'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke42_rollback' using detail = current_setting('mog.smoke42');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke42_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke42', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing kept (stores, units, invoices, weeks, alerts)',
    not exists (select 1 from mog.stores where slug like 'zztest42%')
      and not exists (select 1 from mog.me_units where me_unit_id between 9000042 and 9000045)
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz42-%')
      and not exists (select 1 from mog.unscanned_runs where slug like 'zztest42%')
      and not exists (select 1 from mog.night_alerts where slug like 'zztest42%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke42')::jsonb) with ordinality as e(c, n)
 order by e.n;
