-- =====================================================================
-- MOG on Supabase — schema v31   (run AFTER schema.sql and v2 to v30)
-- =====================================================================
-- An email to the maintainer when a store's nightly close is stuck or its
-- recap gave up (audit 2026-12-02, item #38; Sebastian, 2026-12-02: a
-- stuck close counts from 1 AM store time).
--
-- Why: a failed close or recap was a mog.night_log row and nothing else. A
-- close that kept failing was tried every 15 minutes in silence (the
-- store's phones stay on the old cycle), and a recap that failed 3 times
-- was "gave up" and never sent: the next night's close moved recap_due on,
-- so nobody ever learned of it.
--
-- What it adds (no public function: nothing here is reachable with a key):
--   * mog.night_alerts: one row per problem alerted (store, kind 'close' or
--     'recap', the cycle), with its last send and how it went. The record of
--     every alert. No foreign key, so it never stops a store being removed.
--   * mog.night_problems(at): what is wrong now, each with its last try
--     from mog.night_log:
--       close  a store Supabase closes (close_direct) whose cycle is still
--              behind its own today an hour after its midnight (the four
--              tries from 12:00 to 12:45 failed, or none ran);
--       recap  a recap a close owes that gave up after 3 tries (its last
--              try's 15 minutes up).
--   * mog.night_alert_status(at): the problems an alert is due for: each
--     once a day while it lasts, again an hour after a send that failed or
--     never finished; none while mog.backup_watch.alert_to is empty (the
--     backup watchdog's address, the one the alert goes to).
--   * mog.night_alert_claim(at) / mog.night_alert_done(claimed_at, ok,
--     detail): the Edge Function `close` claims every due problem at once
--     (so a second run can't send them too), sends one email through the
--     mail relay, and records how it went (core.mjs, runAlert). The claim's
--     relay key is the day and the problems, so a run that died after the
--     relay sent doesn't send the same email again an hour later.
--   * mog.night_due names { slug: null, step: 'alert' } when anything is
--     due (v25's, one branch more).
--
-- Limit: the alert rides the same pg_cron tick, Edge Function and relay as
-- the close, so it can't report that whole chain being down.
--
-- Rollback: re-run mog.night_due from schema_v25.sql (create or replace):
-- the night stops naming alerts; the table and functions stay, unused.
-- Re-running is safe: the table is made only if missing, the functions are
-- replaced, no row is written.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.backup_status(timestamptz)') is null
     or to_regprocedure('mog.night_recap_claim(text, timestamptz)') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'mog' and table_name = 'vendors' and column_name = 'me_name') then
    raise exception 'schema_v31 runs after schema_v30 (mog.backup_status, mog.night_recap_claim or mog.vendors.me_name is missing); nothing changed';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- The record of alerts
-- ---------------------------------------------------------------------

create table if not exists mog.night_alerts (
  slug       text not null,
  kind       text not null check (kind in ('close', 'recap')),
  cycle_date date not null,
  first_at   timestamptz not null,
  last_at    timestamptz not null,
  last_ok    boolean,              -- null while a send is under way (or died): due again after an hour
  sends      integer not null default 1 check (sends >= 1),
  detail     jsonb not null default '{}'::jsonb,
  primary key (slug, kind, cycle_date)
);
alter table mog.night_alerts enable row level security;


-- ---------------------------------------------------------------------
-- What is wrong, and what an alert is due for
-- ---------------------------------------------------------------------

-- What is wrong at p_at, as [{ slug, kind, cycle, location, ... }], by store:
--   close  close_direct on and the cycle still behind the store's own today
--          an hour after its midnight: { failedTries, lastTry } from the
--          last 24 hours of mog.night_log (lastTry null: no close was even
--          tried);
--   recap  recap_due gave up (3 tries, the last one's 15 minutes up, not
--          sent): { tries, lastTry } from that cycle's last recap row.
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
       where s.close_direct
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
       where st.recap_due is not null and st.recap_tries >= 3
         and st.recap_sent_for is distinct from st.recap_due
         and (st.recap_next_at is null or st.recap_next_at <= p_at)
    ) p;
$$;

-- The problems an alert is due for at p_at (mog.night_problems' rows, with
-- firstAlertAt and sends when one went before): none without an address;
-- else each one never alerted, alerted and sent a day ago or more, or
-- alerted an hour ago or more with a send that failed or never finished.
create or replace function mog.night_alert_status(p_at timestamptz default now())
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(p.e || case when a.slug is null then '{}'::jsonb
                                        else jsonb_build_object('firstAlertAt', a.first_at, 'sends', a.sends) end
                            order by p.ord), '[]'::jsonb)
    from mog.backup_watch w
    cross join lateral jsonb_array_elements(mog.night_problems(p_at)) with ordinality as p(e, ord)
    left join mog.night_alerts a
      on a.slug = p.e ->> 'slug' and a.kind = p.e ->> 'kind' and a.cycle_date = (p.e ->> 'cycle')::date
   where w.id and w.alert_to is not null
     and (a.slug is null
          or (a.last_ok is true and a.last_at <= p_at - interval '24 hours')
          or (a.last_ok is not true and a.last_at <= p_at - interval '1 hour'));
$$;

-- Claim every problem an alert is due for, before anything is sent (the
-- watch row is locked, so two runs can't both claim): each gets last_at =
-- p_at and an unknown outcome until mog.night_alert_done. Answers { due:
-- false } or { due: true, to, claimedAt, problems, key }; key is the relay's
-- idempotency key, from New York's date and the problems.
create or replace function mog.night_alert_claim(p_at timestamptz default now())
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  v_watch mog.backup_watch%rowtype;
  v_due   jsonb;
  v_one   jsonb;
begin
  select * into v_watch from mog.backup_watch where id for update;
  if not found or v_watch.alert_to is null then
    return jsonb_build_object('due', false);
  end if;
  v_due := mog.night_alert_status(p_at);
  if jsonb_array_length(v_due) = 0 then
    return jsonb_build_object('due', false);
  end if;
  for v_one in select x.e from jsonb_array_elements(v_due) as x(e) loop
    insert into mog.night_alerts as na (slug, kind, cycle_date, first_at, last_at, last_ok, sends, detail)
    values (v_one ->> 'slug', v_one ->> 'kind', (v_one ->> 'cycle')::date, p_at, p_at, null, 1, '{}'::jsonb)
    on conflict (slug, kind, cycle_date) do update
       set last_at = p_at, last_ok = null, sends = na.sends + 1, detail = '{}'::jsonb;
  end loop;
  return jsonb_build_object('due', true, 'to', v_watch.alert_to, 'claimedAt', p_at, 'problems', v_due,
    'key', 'mog-night-alert/' || md5(to_char(p_at at time zone 'America/New_York', 'YYYY-MM-DD') || ':' ||
      (select string_agg((x.e ->> 'slug') || '/' || (x.e ->> 'kind') || '/' || (x.e ->> 'cycle'), ',' order by x.e ->> 'slug', x.e ->> 'kind')
         from jsonb_array_elements(v_due) as x(e))));
end;
$$;

-- How the claimed alert's send went: every row that claim took (last_at =
-- p_claimed_at, outcome still unknown) gets it. Answers { ok, rows }.
create or replace function mog.night_alert_done(p_claimed_at timestamptz, p_ok boolean, p_detail jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  v_n integer;
begin
  update mog.night_alerts
     set last_ok = coalesce(p_ok, false), detail = coalesce(p_detail, '{}'::jsonb)
   where last_at = p_claimed_at and last_ok is null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'rows', v_n);
end;
$$;


-- ---------------------------------------------------------------------
-- The night's list gains the alert (v25's night_due, one branch more)
-- ---------------------------------------------------------------------

-- What the night owes, as [{ slug, step }], closes first:
--   close   a store Supabase closes (close_direct) whose cycle is behind its
--           own today, from midnight its time (v25; v23 and v24 waited
--           for 3:30 AM). A failed close is due again on the next run,
--           15 minutes later.
--   recap   a recap a close of ours owes, under 3 tries, its 15 minutes up.
--   shadow  a store Apps Script still closes, between 3:00 and 3:20 AM its
--           time, once per cycle: the close Supabase would make, worked out
--           and kept, written nowhere else (the live proof before a store
--           switches; supabase/tests/night_shadow_check.sql compares it with
--           what Apps Script logs at 3:30). Unchanged since v23.
--   backup  (v24, slug null) the backup watchdog's alert, when
--           mog.backup_status says it's due.
--   alert   (v31, slug null) the maintainer's alert, when
--           mog.night_alert_status names a stuck close or a recap that
--           gave up.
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
       where s.close_direct
         and st.cycle_date < mog.night_local(s.slug, p_at)::date
      union all
      select st.slug, 'recap', 2
        from mog.store_state st
       where st.recap_due is not null and st.recap_tries < 3
         and (st.recap_next_at is null or st.recap_next_at <= p_at)
      union all
      select s.slug, 'shadow', 3
        from mog.stores s
        join mog.store_state st on st.slug = s.slug
        join mog.catalog c on c.slug = s.slug
       where not s.close_direct and not s.is_test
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
    ) d;
$$;

-- ---------------------------------------------------------------------
-- Privileges: lock the internals. No new public entry point.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

notify pgrst, 'reload schema';
