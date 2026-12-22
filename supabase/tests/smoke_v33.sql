-- =====================================================================
-- MOG schema v33 — smoke test (run AFTER schema_v33.sql)
-- =====================================================================
-- The weekly unscanned-invoices email and the stricter invoice match, on
-- throwaway stores zztest33 (and 33f, 33q, 33g, 33t, 33n, 33x). Sunday
-- 2026-11-29 8:00 AM New York is 13:00 UTC (winter); 2026-07-05 is the
-- summer check. Checks:
--   * the week opens at 8:00 AM New York on Sunday, winter and summer, and
--     the order window is 8 days before that Sunday through 2 days before;
--   * an invoice on the order's own day does not match, a later one does,
--     and a credit does not; a MarginEdge name and an alias still do;
--   * the missing list is that window only, with the item count and the
--     days waiting, and the other store at the location does not take an
--     invoice this store already took;
--   * Sunday 8:00 names a linked store with an active GM, not a test store,
--     not an unlinked store, not a store with no GM, not at 7:59, not Monday;
--   * the claim mails only the active GMs (address trimmed), records a
--     partial send and retries the one it missed 15 minutes later, then
--     stops; nothing missing is quiet and stays quiet; three failures give up;
--   * the test data reads the week and writes nothing;
--   * nothing new is open to anon; Invoices still is.
--
-- Live rows stay out of it. Vendor names, the alias and the MarginEdge unit
-- ids are throwaways (ZZ33 …, units 9000033-37), and the night's list is read
-- only for zztest33. A company-wide alias already in mog.me_vendor_aliases
-- (B&T's row is one) cannot take an invoice this file inserted, and a real
-- store due that Sunday is not counted. The file refuses to start when a
-- throwaway row is already there.
--
-- Rolls itself back, like smoke_v25: every write happens inside one inner
-- block that ends by raising 'mog_smoke33_rollback', which undoes all of it;
-- the results ride out in that error's detail. Nothing is ever kept. Every
-- row should say PASS; the last row proves nothing was kept.
-- =====================================================================

select set_config('mog.smoke33', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke33',
    (current_setting('mog.smoke33')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 500))))::text,
    false);
$$;

-- A throwaway store a phone can sign in to, so mog_invoices can be read.
create or replace function pg_temp.store33(p_slug text)
returns text language plpgsql as $$
declare
  k text;
begin
  k := mog.provision_store(p_slug);
  perform public.mog_sync_set_pins(p_slug, k, '4321', null);
  perform mog.replace_catalog_tables(p_slug, jsonb_build_object(
    'profile', jsonb_build_object('timeZone', 'America/New_York', 'location', 'Roll Play - Rosslyn', 'abbr', 'RPR', 'concept', 'roll-play'),
    'vendors', '[{"name": "ZZ33 Sysco", "mults": [1,1,1,1,1,1,1], "cutoff": null},
                 {"name": "ZZ33 Baldor", "mults": [1,1,1,1,1,1,1], "cutoff": null}]'::jsonb,
    'areas', '[]'::jsonb, 'items', '[]'::jsonb, 'pickRows', '[]'::jsonb));
  perform public.mog_sync_push_catalog(p_slug, k, 1, mog.catalog_from_tables(p_slug));
  insert into mog.store_state (slug, cycle_date, day_of_week) values (p_slug, date '2026-11-29', 'Sun')
  on conflict (slug) do update set cycle_date = excluded.cycle_date;
  perform public.mog_sync_set_phone_direct(p_slug, k, true);
  perform public.mog_sync_switch_editor(p_slug, k, false);
  return public.mog_login(p_slug, '4321') -> 'data' ->> 'token';
end;
$$;

-- p_n lines ordered that day (each one an item).
create or replace function pg_temp.order33(p_slug text, p_day date, p_vendor text, p_n integer)
returns void language sql as $$
  insert into mog.order_log (slug, cycle_date, seq, vendor, item_id, item_name, qty_ordered)
  select p_slug, p_day, g, p_vendor, 'ITEM-' || g, 'Thing ' || g, 1
    from generate_series(1, p_n) g;
$$;

create or replace function pg_temp.inv33(p_id text, p_unit bigint, p_vendor text, p_day date, p_number text, p_total numeric)
returns void language sql as $$
  insert into mog.me_invoices (me_order_id, me_unit_id, vendor, vendor_key, invoice_number, invoice_date, status, total)
  values (p_id, p_unit, p_vendor, mog.vendor_key(p_vendor), p_number, p_day, 'CLOSED', p_total);
$$;

-- The invoice number an order was matched to (null: none).
create or replace function pg_temp.matched33(r jsonb, p_day text, p_vendor text)
returns text language sql as $$
  select o -> 'invoice' ->> 'number'
    from jsonb_array_elements(r -> 'data' -> 'orders') o
   where o ->> 'date' = p_day and o ->> 'vendor' = p_vendor;
$$;

-- Slugs this file's stores the night names for the weekly email at this moment.
-- night_due also names every live linked store with an active GM; those are
-- not this file's stores, so they are left out of the answer.
create or replace function pg_temp.due33(p_at timestamptz)
returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'slug' order by e ->> 'slug'), '{}')
    from jsonb_array_elements(mog.night_due(p_at)) e
   where e ->> 'step' = 'unscanned'
     and e ->> 'slug' like 'zztest33%';
$$;

do $$
declare
  t33   text;
  r     jsonb;
  v_out text;
  t8    timestamptz := timestamptz '2026-11-29 13:00:00+00';   -- Sunday 8:00 AM EST
  sun   date := date '2026-11-29';
begin
  if exists (select 1 from mog.stores where slug like 'zztest33%')
     or exists (select 1 from mog.me_invoices
                 where me_order_id like 'zz33-%' or me_unit_id between 9000033 and 9000037)
     or exists (select 1 from mog.me_units where me_unit_id between 9000033 and 9000037)
     or exists (select 1 from mog.unscanned_runs where slug like 'zztest33%')
     or exists (select 1 from mog.unscanned_sent where slug like 'zztest33%')
     or exists (select 1 from mog.me_vendor_aliases a
                 where a.me_vendor = 'ZZ33 Alias Distributors LLC' or a.vendor = 'ZZ33 Alias'
                    or mog.vendor_key(a.me_vendor) like 'zz33 %'
                    or mog.vendor_key(a.vendor) like 'zz33 %') then
    raise exception 'smoke_v33: a zztest33 store, a zz33 invoice, unit 9000033-37, a ZZ33 alias or a week row already exists; this file never keeps one, so look before running';
  end if;

  begin
    -- ---- The clock, before any store ----
    perform pg_temp.chk('clock: Sunday 8:00 AM New York opens the week in winter and in summer; a minute earlier, and a Monday, do not',
      extract(dow from date '2026-11-29') = 0 and extract(dow from date '2026-07-05') = 0
        and mog.unscanned_open(t8) and not mog.unscanned_open(t8 - interval '1 minute')
        and not mog.unscanned_open(t8 + interval '1 day')
        and mog.unscanned_open(timestamptz '2026-07-05 12:00:00+00')
        and not mog.unscanned_open(timestamptz '2026-07-05 11:59:00+00'), null);
    perform pg_temp.chk('window: the Sunday is the 29th from Thursday on, and the orders run Nov 21 through Nov 27',
      mog.unscanned_sunday(timestamptz '2026-11-26 16:00:00+00') = sun
        and mog.unscanned_sunday(t8 - interval '1 minute') = sun
        and mog.unscanned_sunday(t8) = sun
        and (sun - 8) = date '2026-11-21' and (sun - 2) = date '2026-11-27', null);

    -- ---- The stores ----
    t33 := pg_temp.store33('zztest33');
    perform mog.provision_store('zztest33f');
    perform mog.provision_store('zztest33q');
    perform mog.provision_store('zztest33g');
    perform mog.provision_store('zztest33t');
    perform mog.provision_store('zztest33n');
    perform mog.provision_store('zztest33x');
    update mog.stores set location = 'Roll Play - Rosslyn', concept = 'roll-play' where slug = 'zztest33';
    update mog.stores set is_test = true, location = 'Lei Test', concept = 'leid' where slug = 'zztest33t';
    insert into mog.vendors (slug, name, mults, me_name)
    values ('zztest33', 'ZZ33 Baldor', '{1,1,1,1,1,1,1}', 'ZZ33 Baldor Specialty Foods Inc.')
    on conflict (slug, name) do update set me_name = excluded.me_name;
    perform pg_temp.chk('setup: the store signed in', t33 is not null and length(t33) > 20, null);

    insert into mog.me_units (me_unit_id, slug) values
      (9000033, 'zztest33'), (9000033, 'zztest33f'),
      (9000034, 'zztest33q'), (9000035, 'zztest33t'),
      (9000036, 'zztest33g'), (9000037, 'zztest33n');
    -- Since v42 the email has a switch per store and waits for the feed, so each
    -- store's is on here and each unit has an invoice (smoke_v42 checks both rules).
    update mog.stores set unscanned_on = true where slug like 'zztest33%';
    perform pg_temp.inv33('zz33-g', 9000036, 'ZZ33 Other', date '2026-11-20', 'G-0', 5);
    perform pg_temp.inv33('zz33-n', 9000037, 'ZZ33 Other', date '2026-11-20', 'N-0', 5);
    -- A throwaway alias, not the live B&T row. The invoice spelling adds a comma;
    -- mog.vendor_key still makes it the same vendor as the alias.
    insert into mog.me_vendor_aliases (me_vendor, vendor) values ('ZZ33 Alias Distributors LLC', 'ZZ33 Alias');

    -- The week, plus the Saturday after it (outside the email) and a line the
    -- other store at the same location ordered. Names are ZZ33 so a live alias
    -- cannot move one of these invoices onto another order.
    perform pg_temp.order33('zztest33', date '2026-11-21', 'ZZ33 Sysco', 2);             -- invoice the next day
    perform pg_temp.order33('zztest33', date '2026-11-22', 'ZZ33 IGF', 6);               -- missing
    perform pg_temp.order33('zztest33', date '2026-11-22', 'ZZ33 Sysco', 1);             -- takes the next-day invoice
    perform pg_temp.order33('zztest33', date '2026-11-23', 'ZZ33 Chef Center', 1);       -- invoice the same day: missing
    perform pg_temp.order33('zztest33', date '2026-11-24', 'ZZ33 Organic Butcher', 4);   -- missing
    perform pg_temp.order33('zztest33', date '2026-11-25', 'ZZ33 Baldor', 1);            -- MarginEdge name
    perform pg_temp.order33('zztest33', date '2026-11-26', 'ZZ33 Chef Warehouse', 9);    -- missing; a credit does not clear it
    perform pg_temp.order33('zztest33', date '2026-11-27', 'ZZ33 Alias', 1);             -- alias, invoice the next day
    perform pg_temp.order33('zztest33', date '2026-11-28', 'ZZ33 Organic Butcher', 2);   -- Saturday: outside the email
    perform pg_temp.order33('zztest33f', date '2026-11-22', 'ZZ33 Sysco', 1);            -- the invoice was taken by zztest33
    perform pg_temp.order33('zztest33q', date '2026-11-24', 'ZZ33 Sysco', 1);            -- scanned: stay quiet
    perform pg_temp.order33('zztest33g', date '2026-11-24', 'ZZ33 Gave Up', 1);
    perform pg_temp.order33('zztest33t', date '2026-11-24', 'ZZ33 Test Vendor', 1);
    perform pg_temp.order33('zztest33n', date '2026-11-24', 'ZZ33 No GM', 1);
    perform pg_temp.order33('zztest33x', date '2026-11-24', 'ZZ33 Unlinked', 1);

    perform pg_temp.inv33('zz33-s21', 9000033, 'ZZ33 Sysco', date '2026-11-22', 'S-21', 10);
    perform pg_temp.inv33('zz33-s22', 9000033, 'ZZ33 Sysco', date '2026-11-23', 'S-22', 20);
    perform pg_temp.inv33('zz33-cc', 9000033, 'ZZ33 Chef Center', date '2026-11-23', 'CC-SAME', 12);
    perform pg_temp.inv33('zz33-cr', 9000033, 'ZZ33 IGF', date '2026-11-23', 'CR', -5);
    perform pg_temp.inv33('zz33-cw', 9000033, 'ZZ33 Chef Warehouse', date '2026-11-28', 'CW-CR', -9);
    perform pg_temp.inv33('zz33-b', 9000033, 'ZZ33 Baldor Specialty Foods Inc.', date '2026-11-26', 'B-1', 30);
    perform pg_temp.inv33('zz33-bt', 9000033, 'ZZ33 Alias Distributors, LLC', date '2026-11-28', 'BT-1', 40);
    perform pg_temp.inv33('zz33-q', 9000034, 'ZZ33 Sysco', date '2026-11-25', 'Q-1', 15);

    insert into mog.recipients (slug, pos, name, email, active, gm) values
      ('zztest33', 1, 'Fionah', 'gm@example.com', true, true),
      ('zztest33', 2, 'KM', 'km@example.com', true, false),
      ('zztest33', 3, 'Old', 'old@example.com', false, true),
      ('zztest33', 4, 'Blank', '   ', true, true),
      ('zztest33', 5, 'Second', ' gm2@example.com ', true, true),
      ('zztest33q', 1, 'GM', 'q@example.com', true, true),
      ('zztest33g', 1, 'GM', 'g@example.com', true, true),
      ('zztest33t', 1, 'GM', 't@example.com', true, true),
      ('zztest33x', 1, 'GM', 'x@example.com', true, true);

    -- ---- The match Order history shows ----
    r := public.mog_invoices(t33, '2026-11-21', '2026-11-28');
    perform pg_temp.chk('match: 9 orders in the wider window, 4 scanned; the same-day invoice and the credit match nothing',
      (r ->> 'ok')::boolean and (r -> 'data' ->> 'expected')::int = 9 and (r -> 'data' ->> 'scanned')::int = 4
        and pg_temp.matched33(r, '2026-11-21', 'ZZ33 Sysco') = 'S-21'
        and pg_temp.matched33(r, '2026-11-22', 'ZZ33 Sysco') = 'S-22'
        and pg_temp.matched33(r, '2026-11-22', 'ZZ33 IGF') is null
        and pg_temp.matched33(r, '2026-11-23', 'ZZ33 Chef Center') is null
        and pg_temp.matched33(r, '2026-11-24', 'ZZ33 Organic Butcher') is null
        and pg_temp.matched33(r, '2026-11-25', 'ZZ33 Baldor') = 'B-1'
        and pg_temp.matched33(r, '2026-11-26', 'ZZ33 Chef Warehouse') is null
        and pg_temp.matched33(r, '2026-11-27', 'ZZ33 Alias') = 'BT-1'
        and pg_temp.matched33(r, '2026-11-28', 'ZZ33 Organic Butcher') is null, r);

    -- ---- Who is missing that Sunday ----
    perform pg_temp.chk('missing: the four inside the window, oldest first, with the item count and the days waiting; Saturday is not there',
      mog.unscanned_missing('zztest33', sun) = '[
        {"date":"2026-11-22","vendor":"ZZ33 IGF","items":6,"days":7},
        {"date":"2026-11-23","vendor":"ZZ33 Chef Center","items":1,"days":6},
        {"date":"2026-11-24","vendor":"ZZ33 Organic Butcher","items":4,"days":5},
        {"date":"2026-11-26","vendor":"ZZ33 Chef Warehouse","items":9,"days":3}]'::jsonb, mog.unscanned_missing('zztest33', sun));
    perform pg_temp.chk('missing: the other store at the location does not get the invoice this store took',
      mog.unscanned_missing('zztest33f', sun) = '[{"date":"2026-11-22","vendor":"ZZ33 Sysco","items":1,"days":7}]'::jsonb,
      mog.unscanned_missing('zztest33f', sun));

    -- ---- The test read writes nothing ----
    r := mog.unscanned_test_data('zztest33', t8);
    perform pg_temp.chk('test data: the same missing list, and no week row written',
      (r ->> 'ok')::boolean and r ->> 'sunday' = '2026-11-29' and r ->> 'from' = '2026-11-21' and r ->> 'to' = '2026-11-27'
        and r ->> 'location' = 'Roll Play - Rosslyn' and r ->> 'concept' = 'roll-play'
        and r -> 'missing' = mog.unscanned_missing('zztest33', sun)
        and not exists (select 1 from mog.unscanned_runs where slug like 'zztest33%'), r);
    r := mog.unscanned_test_data('zztest33q', t8);
    perform pg_temp.chk('test data: nothing missing answers nothing missing', r ->> 'error' = 'nothing missing', r);
    r := mog.unscanned_test_data('zztest33x', t8);
    perform pg_temp.chk('test data: a store with no MarginEdge location is NOT_LINKED', r ->> 'error' = 'NOT_LINKED', r);
    r := mog.unscanned_test_data('nosuchstore', t8);
    perform pg_temp.chk('test data: an unknown store is UNKNOWN_STORE', r ->> 'error' = 'UNKNOWN_STORE', r);

    -- ---- Who the night names ----
    r := mog.unscanned_claim('zztest33', t8 - interval '1 minute');
    perform pg_temp.chk('claim: before 8:00 AM nothing is due and no week row is written',
      not (r ->> 'due')::boolean and r ->> 'reason' = 'not Sunday 8:00 AM New York'
        and not exists (select 1 from mog.unscanned_runs where slug like 'zztest33%'), r);
    perform pg_temp.chk('night: 7:59 names nobody; 8:00 names the linked stores that have a GM (the quiet one too, until it is checked)',
      pg_temp.due33(t8 - interval '1 minute') = '{}'
        and pg_temp.due33(t8) = array['zztest33', 'zztest33g', 'zztest33q']
        and not ('zztest33t' = any (pg_temp.due33(t8)))
        and not ('zztest33x' = any (pg_temp.due33(t8)))
        and not ('zztest33n' = any (pg_temp.due33(t8)))
        and not ('zztest33f' = any (pg_temp.due33(t8))), to_jsonb(pg_temp.due33(t8)));

    -- ---- Nothing missing stays quiet ----
    r := mog.unscanned_claim('zztest33q', t8);
    perform pg_temp.chk('claim: nothing missing is quiet, recorded, and the night stops naming it',
      not (r ->> 'due')::boolean and (r ->> 'quiet')::boolean
        and (select state = 'quiet' from mog.unscanned_runs where slug = 'zztest33q' and sunday = sun)
        and not ('zztest33q' = any (pg_temp.due33(t8 + interval '2 hours'))), r);

    -- ---- The send, then the one it missed ----
    r := mog.unscanned_claim('zztest33', t8);
    perform pg_temp.chk('claim: the two active GMs, trimmed, in order; not the KM, the inactive one or the blank address',
      (r ->> 'due')::boolean and (r ->> 'attempt')::int = 1
        and r ->> 'location' = 'Roll Play - Rosslyn' and r ->> 'concept' = 'roll-play'
        and r ->> 'from' = '2026-11-21' and r ->> 'to' = '2026-11-27' and r ->> 'slug' = 'zztest33'
        and r -> 'missing' = mog.unscanned_missing('zztest33', sun)
        and (select array_agg(x ->> 'email' order by n) from jsonb_array_elements(r -> 'recipients') with ordinality t(x, n))
              = array['gm@example.com', 'gm2@example.com'], r);
    r := mog.unscanned_done('zztest33', sun, '["gm@example.com"]'::jsonb, 1, '{"errors":["relay down"]}'::jsonb);
    perform pg_temp.chk('done: one accepted and one failed is try again, and that address is kept',
      r ->> 'state' = 'try again'
        and (select email = 'gm@example.com' from mog.unscanned_sent where slug = 'zztest33')
        and (select state is null and tries = 1 from mog.unscanned_runs where slug = 'zztest33'), r);
    r := mog.unscanned_claim('zztest33', t8 + interval '14 minutes');
    perform pg_temp.chk('claim: inside the 15 minutes it is not taken again',
      not (r ->> 'due')::boolean and r ->> 'reason' = 'next try later', r);
    perform pg_temp.chk('night: waiting out the 15 minutes, the store is not named',
      not ('zztest33' = any (pg_temp.due33(t8 + interval '14 minutes'))), to_jsonb(pg_temp.due33(t8 + interval '14 minutes')));
    r := mog.unscanned_claim('zztest33', t8 + interval '15 minutes');
    perform pg_temp.chk('claim: the retry is only the GM the first send missed',
      (r ->> 'due')::boolean and (r ->> 'attempt')::int = 2
        and (select array_agg(x ->> 'email') from jsonb_array_elements(r -> 'recipients') x) = array['gm2@example.com'], r);
    r := mog.unscanned_done('zztest33', sun, '["GM2@example.com"]'::jsonb, 0, '{}'::jsonb);
    perform pg_temp.chk('done: both accepted is sent, the address kept in lower case, and the night stops naming it',
      r ->> 'state' = 'sent'
        and (select count(*) = 2 and bool_and(email in ('gm@example.com', 'gm2@example.com')) from mog.unscanned_sent where slug = 'zztest33')
        and (select state = 'sent' and sent = 2 from mog.unscanned_runs where slug = 'zztest33')
        and not ('zztest33' = any (pg_temp.due33(t8 + interval '3 hours'))), r);

    -- ---- Three failures give up ----
    r := mog.unscanned_claim('zztest33g', t8);
    r := mog.unscanned_done('zztest33g', sun, '[]'::jsonb, 1, '{}'::jsonb);
    r := mog.unscanned_claim('zztest33g', t8 + interval '15 minutes');
    r := mog.unscanned_done('zztest33g', sun, '[]'::jsonb, 1, '{}'::jsonb);
    r := mog.unscanned_claim('zztest33g', t8 + interval '30 minutes');
    perform pg_temp.chk('claim: the third try is still due', (r ->> 'due')::boolean and (r ->> 'attempt')::int = 3, r);
    r := mog.unscanned_done('zztest33g', sun, '[]'::jsonb, 1, '{}'::jsonb);
    perform pg_temp.chk('done: the third failure gives up, and a later Sunday hour does not name it',
      r ->> 'state' = 'gave_up'
        and (select state = 'gave_up' and tries = 3 from mog.unscanned_runs where slug = 'zztest33g')
        and not ('zztest33g' = any (pg_temp.due33(t8 + interval '6 hours'))), r);
    r := mog.unscanned_claim('zztest33g', t8 + interval '6 hours');
    perform pg_temp.chk('claim: a week that gave up is not taken again', not (r ->> 'due')::boolean and r ->> 'reason' = 'gave_up', r);

    -- A test store, an unlinked store and a store with no GM are refused by the claim too.
    perform pg_temp.chk('claim: a test store, an unlinked store and a store with no GM are not sent',
      (mog.unscanned_claim('zztest33t', t8) ->> 'reason') = 'not a store this email covers'
        and (mog.unscanned_claim('zztest33x', t8) ->> 'reason') = 'not linked to MarginEdge'
        and (mog.unscanned_claim('zztest33n', t8) ->> 'reason') = 'no active GM recipients'
        and not exists (select 1 from mog.unscanned_runs where slug in ('zztest33t', 'zztest33x', 'zztest33n')), null);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the weekly email is closed; Invoices stays open; the tables are not readable',
      not has_function_privilege('anon', 'mog.unscanned_claim(text, timestamptz)', 'execute')
        and not has_function_privilege('anon', 'mog.unscanned_done(text, date, jsonb, integer, jsonb)', 'execute')
        and not has_function_privilege('anon', 'mog.unscanned_test_data(text, timestamptz)', 'execute')
        and not has_function_privilege('anon', 'mog.unscanned_missing(text, date)', 'execute')
        and not has_function_privilege('anon', 'mog.me_matched_orders(bigint[], date, date)', 'execute')
        and not has_function_privilege('anon', 'mog.unscanned_sunday(timestamptz)', 'execute')
        and not has_function_privilege('anon', 'mog.unscanned_open(timestamptz)', 'execute')
        and has_function_privilege('anon', 'public.mog_invoices(text, date, date)', 'execute')
        and not has_table_privilege('anon', 'mog.unscanned_runs', 'select')
        and not has_table_privilege('anon', 'mog.unscanned_sent', 'select'), null);

    raise exception 'mog_smoke33_rollback' using detail = current_setting('mog.smoke33');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke33_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke33', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept',
    not exists (select 1 from mog.stores where slug like 'zztest33%')
      and not exists (select 1 from mog.order_log where slug like 'zztest33%')
      and not exists (select 1 from mog.me_invoices where me_order_id like 'zz33-%')
      and not exists (select 1 from mog.me_units where me_unit_id between 9000033 and 9000037)
      and not exists (select 1 from mog.me_vendor_aliases where me_vendor = 'ZZ33 Alias Distributors LLC' and vendor = 'ZZ33 Alias')
      and not exists (select 1 from mog.unscanned_runs where slug like 'zztest33%')
      and not exists (select 1 from mog.unscanned_sent where slug like 'zztest33%')
      and not exists (select 1 from mog.recipients where slug like 'zztest33%'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke33')::jsonb) with ordinality as e(c, n)
 order by e.n;
