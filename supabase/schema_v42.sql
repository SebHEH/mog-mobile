-- =====================================================================
-- MOG on Supabase — schema v42   (run AFTER schema.sql and v2 to v41)
-- =====================================================================
-- Audit 2026-12-22 (docs/MOG_Audit_2026_12_22.md), #106, #108 and #109:
--
--   * #106: HQ's Edit store can't turn a store that has counts, orders, a
--     MarginEdge unit or a Store Reports link into a test store. Only a test
--     store can be deleted (v39), so a live store can't be, by any way
--     through HQ. A store made by mistake as live, never used, still can.
--   * #108: the Sunday unscanned-invoices email waits while MarginEdge's
--     invoices are over 36 hours old for the store (the feed runs every
--     evening about 6:15 PM), instead of telling its GMs everything is
--     missing. It goes out on the next run once they arrive that Sunday.
--   * #109: the maintainer's alert (v31) names a Sunday email that gave up
--     and a feed that stopped, that Sunday.
--   * The email has its own switch per store, mog.stores.unscanned_on, off
--     for every store until a maintainer turns it on (like close_direct), so
--     deploying the Edge Function `close` starts nothing by itself:
--       update mog.stores set unscanned_on = true where slug = 'rprfo';
--
-- Replaces (same signatures): mog.store_edit (from v40), mog.unscanned_claim
-- and mog.night_due (from v33), mog.night_problems (from v31).
-- Adds: mog.stores.unscanned_on, mog.unscanned_feed_stale.
-- The alert's two new kinds are drawn by supabase/functions/close/core.mjs of
-- the same change; before its deploy no store has the switch on, so neither
-- kind can come up.
--
-- Rollback: re-run each function from the version above (create or replace).
-- Nothing in this file removes a row. Re-running is safe.
-- =====================================================================

do $$
begin
  if to_regprocedure('mog.store_sibling(text)') is null
     or to_regprocedure('mog.store_edit(text, jsonb)') is null
     or to_regprocedure('mog.unscanned_claim(text, timestamptz)') is null then
    raise exception 'Run schema_v41.sql (and everything before it) first.';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- The Sunday email's switch, and the alert's two new kinds
-- ---------------------------------------------------------------------

alter table mog.stores add column if not exists unscanned_on boolean not null default false;

alter table mog.night_alerts drop constraint night_alerts_kind_check;
alter table mog.night_alerts add constraint night_alerts_kind_check
  check (kind in ('close', 'recap', 'unscanned', 'feed'));


-- ---------------------------------------------------------------------
-- #108  Is MarginEdge's feed behind for this store?
-- ---------------------------------------------------------------------

-- True when one of the store's MarginEdge units has had no invoice sent, or
-- sent again, in the 36 hours before p_at. The feed sends each unit's recent
-- invoices every evening, so on a Sunday morning the newest is 14 hours old,
-- and 38 when Saturday's run was missed.
create or replace function mog.unscanned_feed_stale(p_slug text, p_at timestamptz default now())
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from mog.me_units u
     where u.slug = p_slug
       and coalesce((select max(i.updated_at) from mog.me_invoices i where i.me_unit_id = u.me_unit_id),
                    '-infinity'::timestamptz) < p_at - interval '36 hours');
$$;


-- ---------------------------------------------------------------------
-- #106  Edit store: a store in use stays a real store
-- ---------------------------------------------------------------------

-- HQ → Stores → Edit store: the site, the store code, the delivery address
-- and the test tick. A key left out of p_row keeps what the store has (the
-- address, the test tick); the site and the code are always sent. Answers
-- what the store is now, what it was, and which of name, code, address and
-- test changed; web is true when stores.json needs updating too.
-- v42 (audit #106): a store in use never becomes a test store, since a
-- test store can be deleted with everything it holds.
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


-- ---------------------------------------------------------------------
-- #108  The Sunday email's claim: the switch, and the feed
-- ---------------------------------------------------------------------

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
  if not found or s.is_test then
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


-- ---------------------------------------------------------------------
-- #109  What is wrong tonight: the Sunday email too
-- ---------------------------------------------------------------------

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
       where mog.unscanned_open(p_at) and s.unscanned_on and not s.is_test
         and (g.state = 'gave_up'
              or (g.state is null and g.tries >= 3 and (g.next_at is null or g.next_at <= p_at)))
      union all
      select s.slug, 'feed', jsonb_build_object(
               'slug', s.slug, 'kind', 'feed', 'cycle', to_char(mog.unscanned_sunday(p_at), 'YYYY-MM-DD'),
               'location', coalesce(s.location, ''),
               'newestAt', (select max(i.updated_at) from mog.me_invoices i
                              join mog.me_units u on u.me_unit_id = i.me_unit_id where u.slug = s.slug))
        from mog.stores s
       where mog.unscanned_open(p_at) and s.unscanned_on and not s.is_test
         and exists (select 1 from mog.recipients r
                      where r.slug = s.slug and r.active and r.gm and coalesce(btrim(r.email), '') <> '')
         and not exists (select 1 from mog.unscanned_runs g
                          where g.slug = s.slug and g.sunday = mog.unscanned_sunday(p_at)
                            and (g.state is not null or g.tries >= 3))
         and mog.unscanned_feed_stale(s.slug, p_at)
    ) p;
$$;


-- ---------------------------------------------------------------------
-- The night's list: the switch, and the feed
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
      union all
      select s.slug, 'unscanned', 6
        from mog.stores s
       where mog.unscanned_open(p_at)
         and s.unscanned_on
         and not s.is_test
         and exists (select 1 from mog.me_units u where u.slug = s.slug)
         and exists (select 1 from mog.recipients r
                      where r.slug = s.slug and r.active and r.gm and coalesce(btrim(r.email), '') <> '')
         and not exists (select 1 from mog.unscanned_runs g
                          where g.slug = s.slug and g.sunday = mog.unscanned_sunday(p_at)
                            and (g.state is not null or g.tries >= 3 or g.next_at > p_at))
         and not mog.unscanned_feed_stale(s.slug, p_at)
    ) d;
$$;


-- ---------------------------------------------------------------------
-- Privileges: lock the internals. No new public entry point.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

notify pgrst, 'reload schema';
