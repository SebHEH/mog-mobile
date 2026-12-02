-- =====================================================================
-- MOG schema v31 — smoke test (run AFTER schema_v31.sql)
-- =====================================================================
-- The maintainer's alert for a stuck close or a recap that gave up, on the
-- throwaway store 'zztest31' (New York time). Checks:
--   * mog.night_alerts: keyed by store, kind and cycle; row level security;
--   * mog.night_problems: a close still behind an hour after the store's
--     midnight (winter and summer time), not at 12:55 AM, not with
--     close_direct off, not when the cycle is today's; its failed tries and
--     last error from the last 24 hours of mog.night_log; a recap that gave
--     up (3 tries, its 15 minutes up, not sent), with its last error;
--   * mog.night_alert_status / night_due: nothing without an address; the
--     night names { step: 'alert' } exactly when the status has anything;
--   * the claim: once (a second run 15 minutes on doesn't take it again);
--     the outcome recorded only on the claim that took it; a failed send
--     due again after an hour (the same relay key), a sent one after a day;
--   * nothing new is open to anon.
--
-- Rolls itself back, like smoke_v25: every write happens inside one inner
-- block that ends by raising 'mog_smoke31_rollback', which undoes all of it
-- (the store, its night log rows, the alert rows, the watch address it sets
-- for the test); the results ride out in that error's detail. Nothing is
-- ever kept. Every row should say PASS; the last row proves nothing was
-- kept.
-- =====================================================================

select set_config('mog.smoke31', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke31',
    (current_setting('mog.smoke31')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

-- zztest31's entry of one kind in a list of problems (null when none).
create or replace function pg_temp.one31(p_list jsonb, p_kind text)
returns jsonb language sql as $$
  select e from jsonb_array_elements(coalesce(p_list, '[]'::jsonb)) e
   where e ->> 'slug' = 'zztest31' and e ->> 'kind' = p_kind limit 1;
$$;

create or replace function pg_temp.alert_named31(p_at timestamptz)
returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(mog.night_due(p_at)) e where e ->> 'step' = 'alert');
$$;

create or replace function pg_temp.state31(p_cycle date)
returns void language sql as $$
  update mog.store_state set cycle_date = p_cycle, recap_due = null, recap_tries = 0, recap_next_at = null,
         recap_sent_for = null where slug = 'zztest31';
$$;

do $$
declare
  k      text;
  r      jsonb;
  r2     jsonb;
  p      jsonb;
  a      mog.night_alerts%rowtype;
  v_to0  text;
  v_out  text;
  v_pk   text[];
  v_rls  boolean;
  -- New York, winter (EST, UTC-5), the night after cycle 11-11.
  w_0005 timestamptz := timestamptz '2026-11-12 05:05:00+00';
  w_0035 timestamptz := timestamptz '2026-11-12 05:35:00+00';
  w_0055 timestamptz := timestamptz '2026-11-12 05:55:00+00';
  w_0105 timestamptz := timestamptz '2026-11-12 06:05:00+00';
  w_0120 timestamptz := timestamptz '2026-11-12 06:20:00+00';
  w_0210 timestamptz := timestamptz '2026-11-12 07:10:00+00';
  -- Summer (EDT, UTC-4), the night after cycle 07-01.
  s_0055 timestamptz := timestamptz '2026-07-02 04:55:00+00';
  s_0105 timestamptz := timestamptz '2026-07-02 05:05:00+00';
begin
  if exists (select 1 from mog.stores where slug = 'zztest31') then
    raise exception 'smoke_v31: a store zztest31 already exists; this file never keeps one, so look before running';
  end if;
  select alert_to into v_to0 from mog.backup_watch where id;

  select array_agg(att.attname::text order by kk.ord) into v_pk
    from pg_index i
    cross join unnest(i.indkey) with ordinality as kk(attnum, ord)
    join pg_attribute att on att.attrelid = i.indrelid and att.attnum = kk.attnum
   where i.indrelid = 'mog.night_alerts'::regclass and i.indisprimary;
  select c.relrowsecurity into v_rls from pg_class c where c.oid = 'mog.night_alerts'::regclass;
  perform pg_temp.chk('table: mog.night_alerts keyed by store, kind and cycle, row level security on',
    v_pk = array['slug', 'kind', 'cycle_date'] and v_rls, to_jsonb(v_pk));

  begin
    k := mog.provision_store('zztest31');
    perform public.mog_sync_set_pins('zztest31', k, '4321', null);
    perform mog.replace_catalog_tables('zztest31', jsonb_build_object(
      'profile', jsonb_build_object('timeZone', 'America/New_York', 'location', 'ZZ Smoke 31', 'abbr', 'ZZ31', 'concept', 'roll-play'),
      'vendors', '[{"name": "Alpha Foods", "mults": [1,1,1,1,1,1,1], "cutoff": null}]'::jsonb,
      'areas', '[{"name": "Freezer", "ord": 10}]'::jsonb, 'items', '[]'::jsonb, 'pickRows', '[]'::jsonb));
    perform public.mog_sync_switch_editor('zztest31', k, false);
    insert into mog.store_state (slug, cycle_date, day_of_week) values ('zztest31', date '2026-11-11', 'Wed')
    on conflict (slug) do update set cycle_date = excluded.cycle_date;
    update mog.stores set location = 'ZZ Smoke 31', close_direct = true where slug = 'zztest31';
    update mog.backup_watch set alert_to = 'smoke31@example.com' where id;

    -- ---- A stuck close ----
    perform pg_temp.state31(date '2026-11-11');
    perform pg_temp.chk('close: not a problem at 12:55 AM, inside the hour after midnight (winter)',
      pg_temp.one31(mog.night_problems(w_0055), 'close') is null, null);
    p := pg_temp.one31(mog.night_problems(w_0105), 'close');
    perform pg_temp.chk('close: a problem at 1:05 AM store time, cycle 11-11, its name, no try logged',
      p ->> 'cycle' = '2026-11-11' and p ->> 'location' = 'ZZ Smoke 31'
        and (p ->> 'failedTries')::int = 0 and jsonb_typeof(p -> 'lastTry') = 'null', p);
    perform pg_temp.state31(date '2026-07-01');
    perform pg_temp.chk('close: summer time, a problem at 1:05 AM (05:05 UTC) and not at 12:55 AM',
      pg_temp.one31(mog.night_problems(s_0105), 'close') is not null
        and pg_temp.one31(mog.night_problems(s_0055), 'close') is null, null);
    perform pg_temp.state31(date '2026-11-12');
    perform pg_temp.chk('close: a cycle that is already today''s is not a problem',
      pg_temp.one31(mog.night_problems(w_0105), 'close') is null, null);
    perform pg_temp.state31(date '2026-11-11');
    update mog.stores set close_direct = false where slug = 'zztest31';
    perform pg_temp.chk('close: close_direct off is never a problem',
      pg_temp.one31(mog.night_problems(w_0105), 'close') is null, null);
    update mog.stores set close_direct = true where slug = 'zztest31';

    insert into mog.night_log (slug, at, step, cycle_date, ok, detail) values
      ('zztest31', w_0105 - interval '25 hours', 'close', date '2026-11-10', false, '{"error": "old boom"}'),
      ('zztest31', w_0005, 'close', date '2026-11-11', false, '{"error": "boom 1"}'),
      ('zztest31', w_0035, 'close', null, false, '{"error": "boom 2"}');
    p := pg_temp.one31(mog.night_problems(w_0105), 'close');
    perform pg_temp.chk('close: the failed tries of the last 24 hours and the last error are named',
      (p ->> 'failedTries')::int = 2 and p -> 'lastTry' ->> 'error' = 'boom 2' and (p -> 'lastTry' ->> 'ok')::boolean = false, p);

    -- ---- No address, no alert ----
    update mog.backup_watch set alert_to = null where id;
    r := mog.night_alert_claim(w_0105);
    perform pg_temp.chk('status: nothing without an address (status, night_due and claim)',
      jsonb_array_length(mog.night_alert_status(w_0105)) = 0 and not pg_temp.alert_named31(w_0105)
        and r = '{"due": false}'::jsonb, r);
    update mog.backup_watch set alert_to = 'smoke31@example.com' where id;

    perform pg_temp.chk('night_due: names the alert exactly when the status has any (12:55 AM and 1:05 AM)',
      pg_temp.alert_named31(w_0055) = (jsonb_array_length(mog.night_alert_status(w_0055)) > 0)
        and pg_temp.alert_named31(w_0105)
        and pg_temp.one31(mog.night_alert_status(w_0105), 'close') is not null, null);

    -- ---- The claim ----
    r := mog.night_alert_claim(w_0105);
    perform pg_temp.chk('claim: due at 1:05 AM, to the watch''s address, with the store''s close and a key',
      (r ->> 'due')::boolean and r ->> 'to' = 'smoke31@example.com'
        and pg_temp.one31(r -> 'problems', 'close') ->> 'cycle' = '2026-11-11'
        and r ->> 'key' like 'mog-night-alert/%' and length(r ->> 'key') = 48
        and (r ->> 'claimedAt')::timestamptz = w_0105, r - 'problems');
    select * into a from mog.night_alerts where slug = 'zztest31' and kind = 'close' and cycle_date = date '2026-11-11';
    perform pg_temp.chk('claim: the alert row is kept, outcome unknown, one send',
      found and a.last_ok is null and a.sends = 1 and a.first_at = w_0105 and a.last_at = w_0105, to_jsonb(a));
    r2 := mog.night_alert_claim(w_0120);
    perform pg_temp.chk('claim: a second run 15 minutes on does not take it again',
      pg_temp.one31(r2 -> 'problems', 'close') is null, r2 - 'problems');

    r2 := mog.night_alert_done(w_0120, true, '{"sent": 1}');
    select * into a from mog.night_alerts where slug = 'zztest31' and kind = 'close' and cycle_date = date '2026-11-11';
    perform pg_temp.chk('done: another claim''s time leaves the row alone', a.last_ok is null, to_jsonb(a));
    r2 := mog.night_alert_done(w_0105, false, '{"error": "relay down"}');
    select * into a from mog.night_alerts where slug = 'zztest31' and kind = 'close' and cycle_date = date '2026-11-11';
    perform pg_temp.chk('done: the claim''s own time records the outcome',
      a.last_ok is false and a.detail ->> 'error' = 'relay down' and (r2 ->> 'rows')::int >= 1, to_jsonb(a));

    p := pg_temp.one31(mog.night_alert_status(w_0105 + interval '65 minutes'), 'close');
    perform pg_temp.chk('failed send: not due 55 minutes on, due after an hour, naming the first alert',
      pg_temp.one31(mog.night_alert_status(w_0105 + interval '55 minutes'), 'close') is null
        and p is not null and (p ->> 'sends')::int = 1 and (p ->> 'firstAlertAt')::timestamptz = w_0105, p);
    r2 := mog.night_alert_claim(w_0210);
    select * into a from mog.night_alerts where slug = 'zztest31' and kind = 'close' and cycle_date = date '2026-11-11';
    perform pg_temp.chk('retry: the same day and problems give the same relay key; a second send counted',
      r2 ->> 'key' = r ->> 'key' and a.sends = 2 and a.first_at = w_0105 and a.last_at = w_0210, r2 - 'problems');

    r2 := mog.night_alert_done(w_0210, true, '{"sent": 1}');
    p := pg_temp.one31(mog.night_alert_status(w_0210 + interval '24 hours 5 minutes'), 'close');
    perform pg_temp.chk('sent: not due again within a day; still stuck a day later, due again',
      pg_temp.one31(mog.night_alert_status(w_0210 + interval '23 hours'), 'close') is null
        and p ->> 'cycle' = '2026-11-11', p);

    -- ---- A recap that gave up ----
    perform pg_temp.state31(date '2026-11-12');
    update mog.store_state set recap_due = date '2026-11-11', recap_tries = 3, recap_next_at = w_0105 + interval '5 minutes'
     where slug = 'zztest31';
    insert into mog.night_log (slug, at, step, cycle_date, ok, detail) values
      ('zztest31', w_0105 - interval '10 minutes', 'recap', date '2026-11-11', false,
       '{"errors": ["relay: QUOTA"], "sent": 0, "failed": 2, "state": "gave up"}');
    p := pg_temp.one31(mog.night_problems(w_0120), 'recap');
    perform pg_temp.chk('recap: gave up (3 tries, its 15 minutes up) is a problem, with its last error',
      pg_temp.one31(mog.night_problems(w_0105), 'recap') is null
        and p ->> 'cycle' = '2026-11-11' and (p ->> 'tries')::int = 3
        and p -> 'lastTry' ->> 'error' = 'relay: QUOTA' and (p -> 'lastTry' ->> 'failed')::int = 2, p);
    update mog.store_state set recap_tries = 2 where slug = 'zztest31';
    perform pg_temp.chk('recap: under 3 tries is not a problem', pg_temp.one31(mog.night_problems(w_0120), 'recap') is null, null);
    update mog.store_state set recap_tries = 3, recap_sent_for = date '2026-11-11' where slug = 'zztest31';
    perform pg_temp.chk('recap: one already sent is not a problem', pg_temp.one31(mog.night_problems(w_0120), 'recap') is null, null);

    -- ---- Privileges ----
    perform pg_temp.chk('anon: the alert table and its four functions are closed, and night_due',
      not has_table_privilege('anon', 'mog.night_alerts', 'select')
        and not has_function_privilege('anon', 'mog.night_problems(timestamptz)', 'execute')
        and not has_function_privilege('anon', 'mog.night_alert_status(timestamptz)', 'execute')
        and not has_function_privilege('anon', 'mog.night_alert_claim(timestamptz)', 'execute')
        and not has_function_privilege('anon', 'mog.night_alert_done(timestamptz, boolean, jsonb)', 'execute')
        and not has_function_privilege('anon', 'mog.night_due(timestamptz)', 'execute'), null);

    -- Undo every write above; the results leave in the error's detail.
    raise exception 'mog_smoke31_rollback' using detail = current_setting('mog.smoke31');
  exception when raise_exception then
    if sqlerrm <> 'mog_smoke31_rollback' then raise; end if;
    get stacked diagnostics v_out = pg_exception_detail;
    perform set_config('mog.smoke31', v_out, false);
  end;

  perform pg_temp.chk('rollback: nothing of the smoke was kept (store, state, catalog, night log, alerts, the watch address)',
    not exists (select 1 from mog.stores where slug = 'zztest31')
      and not exists (select 1 from mog.store_state where slug = 'zztest31')
      and not exists (select 1 from mog.catalog where slug = 'zztest31')
      and not exists (select 1 from mog.night_log where slug = 'zztest31')
      and not exists (select 1 from mog.night_alerts where slug = 'zztest31')
      and (select alert_to from mog.backup_watch where id) is not distinct from v_to0, null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke31')::jsonb) with ordinality as e(c, n)
 order by e.n;
