-- =====================================================================
-- MOG on Supabase — schema v33   (run AFTER schema.sql and v2 to v32)
-- =====================================================================
-- A weekly "Unscanned Invoices" email, and a tighter invoice match.
-- Donovan, 2026-12-03.
--
-- Match: an order takes a MarginEdge invoice only when the invoice date is
-- after the order date. MarginEdge dates the invoice the day it is delivered,
-- which is the day after the MOG order (a Tuesday order, a Wednesday invoice).
-- Counting an invoice on the order's own day let that invoice stand in for
-- the order and hide a real miss. public.mog_invoices (v29) is replaced with
-- that one change; everything else about the match is unchanged (the location's
-- orders together, oldest first, up to the next order from that vendor or 14
-- days, mog.vendor_key, mog.me_vendor_aliases, mog.vendors.me_name, no credit).
--
-- Email: every Sunday at 8:00 AM America/New_York, each MarginEdge-linked
-- store that is not a test store gets one email per active GM recipient
-- (mog.recipients: active, gm, a non-blank address), through the Edge Function
-- `close` and the mail relay. The orders are the 7 days ending the Friday
-- before that Sunday (8 days before the Sunday through 2 days before it), so
-- a Friday or Saturday delivery has had 48 hours to be scanned. No email when
-- nothing is missing, when the store has no active GM, when it is not linked
-- (not in mog.me_units) or when it is a test store.
--
-- It rides the night that already runs. mog.night_due gains
-- { slug, step: 'unscanned' } on that Sunday from 8:00 AM New York time, and
-- pg_cron's existing tick posts to `close`, which claims, sends and records.
-- mog.night_log's step check gains 'unscanned' and 'unscanned_test'.
-- A failed send is tried again 15 minutes later, 3 times at most. One recipient
-- the relay already accepted is not sent again (mog.unscanned_sent, and the
-- relay key mog-unscanned/<slug>/<sunday>/<email>).
--
-- No new public entry point. A maintainer's test email is mog.unscanned_test
-- in supabase/night_schedule.sql (re-run that file after this one); it posts
-- the function's 'unscanned_test' step and does not mark the week sent.
--
-- Re-running is safe: the tables are made only if missing, the functions are
-- replaced, no row is written.
-- Rollback: re-run public.mog_invoices from schema_v29.sql and mog.night_due
-- from schema_v31.sql. The week stops being named; these tables stay, unused.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.mog_invoices(text, date, date)') is null
     or to_regprocedure('mog.night_due(timestamptz)') is null
     or to_regprocedure('mog.vendor_key(text)') is null
     or to_regprocedure('mog.night_note(text, text, date, boolean, jsonb)') is null then
    raise exception 'schema_v33 runs after schema_v32 (mog_invoices, night_due, vendor_key or night_note is missing); nothing changed';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- One row per store per Sunday, and the addresses already accepted
-- ---------------------------------------------------------------------

create table if not exists mog.unscanned_runs (
  slug    text not null,
  sunday  date not null,
  tries   integer not null default 0 check (tries >= 0),
  next_at timestamptz,
  state   text check (state is null or state in ('sent', 'quiet', 'gave_up')),
  sent    integer not null default 0 check (sent >= 0),
  failed  integer not null default 0 check (failed >= 0),
  detail  jsonb not null default '{}'::jsonb,
  primary key (slug, sunday)
);
alter table mog.unscanned_runs enable row level security;

-- No foreign key, so a store being removed is never blocked by a sent week.
create table if not exists mog.unscanned_sent (
  slug   text not null,
  sunday date not null,
  email  text not null,
  primary key (slug, sunday, email)
);
alter table mog.unscanned_sent enable row level security;

-- The night log's step list gains the weekly email and its test. v23 allowed
-- close, recap, shadow and test.
alter table mog.night_log drop constraint night_log_step_check;
alter table mog.night_log add constraint night_log_step_check
  check (step in ('close', 'recap', 'shadow', 'test', 'unscanned', 'unscanned_test'));


-- ---------------------------------------------------------------------
-- Sunday 8:00 AM America/New_York, and the 7 order days that email covers
-- ---------------------------------------------------------------------

-- The Sunday whose email this moment belongs to: that Sunday once it is
-- 8:00 AM New York or later, otherwise the coming Sunday (a Sunday before
-- 8:00 AM still names that Sunday, so a preview sees the same week).
create or replace function mog.unscanned_sunday(p_at timestamptz default now())
returns date
language sql stable
set search_path = ''
as $$
  select case
           when extract(dow from ny.t) = 0 and ny.t::time >= time '08:00' then ny.t::date
           else ny.t::date + ((7 - extract(dow from ny.t)::int) % 7)
         end
    from (select p_at at time zone 'America/New_York' as t) ny;
$$;

-- True from 8:00 AM New York on a Sunday until midnight. The 15-minute tick
-- lands on 8:00, 8:15, and so on; the first one claims the week.
create or replace function mog.unscanned_open(p_at timestamptz default now())
returns boolean
language sql stable
set search_path = ''
as $$
  select extract(dow from ny.t) = 0 and ny.t::time >= time '08:00'
    from (select p_at at time zone 'America/New_York' as t) ny;
$$;


-- ---------------------------------------------------------------------
-- The match, shared by Order history's Invoices and the weekly email
-- ---------------------------------------------------------------------

-- Every order at these MarginEdge locations in [p_from, p_to], oldest first,
-- each with the invoice it took or null. Orders from 14 days before the
-- window through 14 days after it are matched too, so an invoice is taken
-- once, the same way v28 and v29 did. v33: the invoice date has to be after
-- the order date. items is how many lines were ordered (qty above zero).
create or replace function mog.me_matched_orders(p_units bigint[], p_from date, p_to date)
returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  v_used text[] := '{}';
  v_list jsonb := '[]'::jsonb;
  v_hit  boolean;
  ord    record;
  inv    mog.me_invoices%rowtype;
begin
  if p_units is null or cardinality(p_units) = 0 or p_from is null or p_to is null or p_from > p_to then
    return '[]'::jsonb;
  end if;
  for ord in
    with orders as (
      select l.slug, l.cycle_date, min(l.vendor) as vendor, mog.vendor_key(l.vendor) as vkey,
             count(*)::int as items,
             max(nullif(mog.vendor_key(nullif(v.me_name, '')), '')) as mkey
        from mog.order_log l
        left join mog.vendors v on v.slug = l.slug and v.name = l.vendor
       where l.slug in (select u.slug from mog.me_units u where u.me_unit_id = any (p_units))
         and l.qty_ordered > 0 and l.vendor <> ''
         and l.cycle_date between p_from - 14 and p_to + 14
       group by l.slug, l.cycle_date, mog.vendor_key(l.vendor)
    )
    select o.slug, o.cycle_date, o.vendor, o.vkey, o.mkey, o.items,
           least(o.cycle_date + 14,
                 coalesce((select min(n.cycle_date) from orders n
                            where n.slug = o.slug and n.vkey = o.vkey and n.cycle_date > o.cycle_date),
                          o.cycle_date + 14)) as last_day
      from orders o
     order by o.cycle_date, o.slug, o.vkey
  loop
    select i.* into inv
      from mog.me_invoices i
     where i.me_unit_id = any (p_units)
       and i.invoice_date > ord.cycle_date and i.invoice_date <= ord.last_day
       and coalesce(i.total, 0) >= 0
       and not (i.me_order_id = any (v_used))
       and (i.vendor_key = ord.vkey or i.vendor_key = ord.mkey
            or i.vendor_key in (select mog.vendor_key(a.me_vendor) from mog.me_vendor_aliases a
                                 where mog.vendor_key(a.vendor) = ord.vkey))
     order by i.invoice_date, i.me_order_id
     limit 1;
    v_hit := found;
    if v_hit then
      v_used := v_used || inv.me_order_id;
    end if;
    if ord.cycle_date between p_from and p_to then
      v_list := v_list || jsonb_build_array(jsonb_build_object(
        'slug', ord.slug,
        'date', to_char(ord.cycle_date, 'YYYY-MM-DD'),
        'vendor', ord.vendor,
        'items', ord.items,
        'invoice', case when v_hit then jsonb_build_object(
            'number', inv.invoice_number, 'date', to_char(inv.invoice_date, 'YYYY-MM-DD'),
            'added', to_char(inv.added_date, 'YYYY-MM-DD'), 'status', inv.status,
            'total', inv.total, 'vendor', inv.vendor) end));
    end if;
  end loop;
  return v_list;
end;
$$;

-- The store's expected invoices (v29), now matched through mog.me_matched_orders
-- so the weekly email cannot drift from this tab. The answer's shape is v29's.
create or replace function public.mog_invoices(p_token text, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v       jsonb := mog.editor_session(p_token);
  v_slug  text;
  v_tz    text;
  v_today date;
  v_to    date;
  v_from  date;
  v_units bigint[];
  v_list  jsonb := '[]'::jsonb;
  v_exp   integer := 0;
  v_scan  integer := 0;
  one     jsonb;
begin
  if not (v ->> 'ok')::boolean then
    return v;
  end if;
  v_slug := v ->> 'slug';
  v_tz := mog.store_tz(v_slug);
  v_today := (now() at time zone v_tz)::date;
  v_to := coalesce(p_to, v_today);
  v_from := coalesce(p_from, v_to - 90);
  if v_from > v_to then
    return jsonb_build_object('ok', false, 'error', 'REJECTED: the start date is after the end date');
  end if;
  select coalesce(array_agg(distinct u.me_unit_id), '{}') into v_units
    from mog.me_units u where u.slug = v_slug;

  if cardinality(v_units) > 0 then
    for one in
      select e from jsonb_array_elements(mog.me_matched_orders(v_units, v_from, v_to)) e
       where e ->> 'slug' = v_slug
    loop
      v_exp := v_exp + 1;
      if one -> 'invoice' is not null and one -> 'invoice' <> 'null'::jsonb then
        v_scan := v_scan + 1;
      end if;
      v_list := v_list || jsonb_build_array(jsonb_build_object(
        'date', one ->> 'date', 'vendor', one ->> 'vendor', 'invoice', one -> 'invoice'));
    end loop;
  end if;

  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'linked', cardinality(v_units) > 0,
    'from', to_char(v_from, 'YYYY-MM-DD'), 'to', to_char(v_to, 'YYYY-MM-DD'),
    'today', to_char(v_today, 'YYYY-MM-DD'),
    'asOf', (select to_char(max(i.updated_at) at time zone v_tz, 'YYYY-MM-DD HH24:MI')
               from mog.me_invoices i where i.me_unit_id = any (v_units)),
    'expected', v_exp, 'scanned', v_scan,
    'orders', (select coalesce(jsonb_agg(e order by e ->> 'date' desc, e ->> 'vendor'), '[]'::jsonb)
                 from jsonb_array_elements(v_list) e)));
end;
$$;

-- The store's orders in that Sunday's window that no invoice took, oldest
-- first: date, vendor, items, days waiting (the Sunday minus the order date).
create or replace function mog.unscanned_missing(p_slug text, p_sunday date)
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
             'date', e ->> 'date',
             'vendor', e ->> 'vendor',
             'items', (e ->> 'items')::int,
             'days', (p_sunday - (e ->> 'date')::date))
           order by e ->> 'date', e ->> 'vendor')
      from jsonb_array_elements(mog.me_matched_orders(
             coalesce((select array_agg(distinct u.me_unit_id) from mog.me_units u where u.slug = p_slug), '{}'),
             p_sunday - 8, p_sunday - 2)) e
     where e ->> 'slug' = p_slug
       and coalesce(e -> 'invoice', 'null'::jsonb) = 'null'::jsonb
  ), '[]'::jsonb);
$$;


-- ---------------------------------------------------------------------
-- Claim, record, and the test email's data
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
  if not exists (select 1 from mog.me_units u where u.slug = p_slug) then
    return jsonb_build_object('due', false, 'reason', 'not linked to MarginEdge');
  end if;
  -- No active GM: nothing to send, and no row written, so a GM added later
  -- this Sunday is still mailed. The night does not name such a store either.
  if not exists (select 1 from mog.recipients r
                  where r.slug = p_slug and r.active and r.gm and coalesce(btrim(r.email), '') <> '') then
    return jsonb_build_object('due', false, 'reason', 'no active GM recipients');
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

-- How the claimed send went. p_sent is the addresses the relay accepted
-- (kept, lower-cased, so the next try skips them). failed = 0 records the
-- week sent; a miss waits 15 minutes (the claim already set that) until the
-- third try, which is gave_up. One unscanned row in mog.night_log.
create or replace function mog.unscanned_done(p_slug text, p_sunday date, p_sent jsonb, p_failed integer,
                                              p_detail jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  g       mog.unscanned_runs%rowtype;
  v_state text;
  v_email text;
begin
  select * into g from mog.unscanned_runs where slug = p_slug and sunday = p_sunday for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no claim');
  end if;
  for v_email in
    select lower(btrim(x.e)) from jsonb_array_elements_text(coalesce(p_sent, '[]'::jsonb)) as x(e)
  loop
    if v_email <> '' then
      insert into mog.unscanned_sent (slug, sunday, email) values (p_slug, p_sunday, v_email)
      on conflict (slug, sunday, email) do nothing;
    end if;
  end loop;
  if coalesce(p_failed, 0) = 0 then
    v_state := 'sent';
  elsif g.tries >= 3 then
    v_state := 'gave_up';
  else
    v_state := 'try again';
  end if;
  update mog.unscanned_runs
     set state = case when v_state = 'try again' then null else v_state end,
         sent = (select count(*)::int from mog.unscanned_sent x where x.slug = p_slug and x.sunday = p_sunday),
         failed = coalesce(p_failed, 0),
         detail = coalesce(p_detail, '{}'::jsonb) || jsonb_build_object('state', v_state)
   where slug = p_slug and sunday = p_sunday;
  perform mog.night_note(p_slug, 'unscanned', p_sunday, v_state = 'sent',
    coalesce(p_detail, '{}'::jsonb) || jsonb_build_object(
      'state', v_state, 'sent', coalesce(jsonb_array_length(p_sent), 0), 'failed', coalesce(p_failed, 0), 'attempt', g.tries));
  return jsonb_build_object('state', v_state);
end;
$$;

-- What a test email would say, for the Sunday this moment belongs to. Writes
-- nothing: the week's real send still happens on Sunday. { ok: false } when
-- the store is unknown, not linked, or has nothing missing.
create or replace function mog.unscanned_test_data(p_slug text, p_at timestamptz default now())
returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  s         mog.stores%rowtype;
  v_sunday  date := mog.unscanned_sunday(p_at);
  v_missing jsonb;
begin
  select * into s from mog.stores where slug = p_slug;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'UNKNOWN_STORE');
  end if;
  if not exists (select 1 from mog.me_units u where u.slug = p_slug) then
    return jsonb_build_object('ok', false, 'error', 'NOT_LINKED');
  end if;
  v_missing := mog.unscanned_missing(p_slug, v_sunday);
  if jsonb_array_length(v_missing) = 0 then
    return jsonb_build_object('ok', false, 'error', 'nothing missing');
  end if;
  return jsonb_build_object(
    'ok', true, 'slug', p_slug,
    'sunday', to_char(v_sunday, 'YYYY-MM-DD'),
    'from', to_char(v_sunday - 8, 'YYYY-MM-DD'), 'to', to_char(v_sunday - 2, 'YYYY-MM-DD'),
    'location', coalesce(s.location, ''), 'concept', coalesce(s.concept, ''),
    'missing', v_missing);
end;
$$;


-- ---------------------------------------------------------------------
-- The night's list gains the weekly email (v31's night_due, one branch more)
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
--             store, with an active GM, and this Sunday not yet sent, quiet
--             or given up, and not waiting out its 15 minutes.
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
         and not s.is_test
         and exists (select 1 from mog.me_units u where u.slug = s.slug)
         and exists (select 1 from mog.recipients r
                      where r.slug = s.slug and r.active and r.gm and coalesce(btrim(r.email), '') <> '')
         and not exists (select 1 from mog.unscanned_runs g
                          where g.slug = s.slug and g.sunday = mog.unscanned_sunday(p_at)
                            and (g.state is not null or g.tries >= 3 or g.next_at > p_at))
    ) d;
$$;


-- ---------------------------------------------------------------------
-- Privileges: lock the internals. No new public entry point.
-- mog_invoices keeps the grant v28 gave it (replacing a function keeps it).
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

notify pgrst, 'reload schema';
