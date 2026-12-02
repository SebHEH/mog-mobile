-- =====================================================================
-- MOG on Supabase — schema v32   (run AFTER schema.sql and v2 to v31)
-- =====================================================================
-- Four fixes from the 2026-12-02 audit (Sebastian, 2026-12-02: #39 retry
-- who it missed; v32 run when green):
--
-- #39  A recap that reached some recipients and failed for others counted
--      as sent and OK; the ones it missed were never tried again. Now a try
--      with any failure is "try again" until the third; the mail relay's
--      key per person (slug, cycle, address; 6 hours) makes a resend to the
--      ones already reached a no-op. After the third, a recap that reached
--      anyone is "partly sent" (the flag set, no more tries) and its log row
--      says not OK. mog.night_recap_done.
-- #59  Saving recipients replaced the whole list, so two people editing lost
--      one's change. New public.mog_recipients_save2(token, list, before,
--      gm_edit): `before` is the list as the device loaded it; when the
--      stored list differs (in who, name, on or off, GM) it answers CONFLICT
--      with the list as it is now, and saves nothing. The old
--      mog_recipients_save stays for app versions before v0.40.0 (close it
--      once those are gone).
-- #60  A count save took any cycle date, any item id and any number. Now
--      mog.upsert_counts (both phone saves) takes only the store's current
--      cycle and the 7 days before it (a queued save from yesterday still
--      lands, late), only items the store has once its catalog is in the
--      app (editor_direct), and on hand from 0 to 100000 (anything else is
--      blank, as junk text already was). Measured 2026-12-02: no phone has
--      sent an item the store doesn't have since 11-25 (the 484 older rows
--      are items taken out of the catalog after they were counted).
-- #61  Manage's item edits stored any par and unbounded text. mog.items now
--      checks par (blank, or 0 to 100000, as mog_set_par already did) and the
--      text lengths (pack 100, SKU 300, category 100, notes 2000; the name's
--      300 is v4's). Live maxima 2026-12-02: par 400, pack 19, SKU 106,
--      category 34, notes 69. Table checks cover every writer, Manage's
--      mog.editor_apply_ops included, without redefining it.
--
-- Rollback:
--   #39  re-run mog.night_recap_done from schema_v23.sql;
--   #59  the app falls back to mog_recipients_save when save2 is missing
--        (revoke it, or leave it: nothing else calls it);
--   #60  re-run mog.upsert_counts from schema.sql;
--   #61  alter table mog.items drop constraint items_par_0_to_100000,
--        drop constraint items_text_lengths;
-- Re-running is safe: the checks are added only when missing; the functions
-- are replaced; no row is written.
-- =====================================================================

do $$
begin
  if to_regclass('mog.night_alerts') is null then
    raise exception 'schema_v32 runs after schema_v31 (mog.night_alerts is missing); nothing changed';
  end if;
  if exists (select 1 from mog.items
              where (par is not null and (par < 0 or par > 100000))
                 or length(pack) > 100 or length(sku) > 300 or length(category) > 100 or length(notes) > 2000) then
    raise exception 'schema_v32: an item already breaks the new par or length rule; fix it first; nothing changed';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- #61  mog.items: par and text lengths
-- ---------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'mog.items'::regclass and conname = 'items_par_0_to_100000') then
    alter table mog.items add constraint items_par_0_to_100000 check (par is null or (par >= 0 and par <= 100000));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'mog.items'::regclass and conname = 'items_text_lengths') then
    alter table mog.items add constraint items_text_lengths
      check (length(pack) <= 100 and length(sku) <= 300 and length(category) <= 100 and length(notes) <= 2000);
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- #60  A count save: the store's days, its items, a real number
-- ---------------------------------------------------------------------

-- Upsert count rows for one cycle. p_default_vendor (KM saves) wins over a
-- per-row "vendor" (Apps Script imports). Duplicate ids inside one payload
-- collapse to the LAST one, so a single save can never hit the
-- "ON CONFLICT cannot affect row a second time" error.
-- v32 (audit #60): only the store's current cycle and the 7 days before it
-- (none at all for a day outside them, never a future one); once the
-- store's catalog is in the app (editor_direct), only items it has; on hand
-- from 0 to 100000, anything else blank.
create or replace function mog.upsert_counts(p_slug text, p_cycle_date date, p_default_vendor text, p_rows jsonb)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_n      integer;
  v_cycle  date;
  v_editor boolean;
begin
  select st.cycle_date into v_cycle from mog.store_state st where st.slug = p_slug;
  if v_cycle is not null and (p_cycle_date > v_cycle or p_cycle_date < v_cycle - 7) then
    return 0;
  end if;
  select coalesce(s.editor_direct, false) into v_editor from mog.stores s where s.slug = p_slug;
  insert into mog.counts as k (slug, cycle_date, vendor, item_id, on_hand, updated_at)
  select p_slug, p_cycle_date, d.vendor, d.item_id,
         case when d.on_hand >= 0 and d.on_hand <= 100000 then d.on_hand end, now()
    from (
      select distinct on (x.vendor, x.item_id) x.vendor, x.item_id, x.on_hand
        from (
          select trim(coalesce(p_default_vendor, t.e ->> 'vendor', '')) as vendor,
                 trim(coalesce(t.e ->> 'id', ''))                       as item_id,
                 mog.to_onhand(t.e -> 'onHand')                         as on_hand,
                 t.ord
            from jsonb_array_elements(p_rows) with ordinality as t(e, ord)
        ) x
       where x.vendor <> '' and x.item_id <> ''
         and length(x.vendor) <= 100 and length(x.item_id) <= 100   -- real names are short; caps abuse
         and (not coalesce(v_editor, false)
              or exists (select 1 from mog.items i where i.slug = p_slug and i.item_id = x.item_id))
       order by x.vendor, x.item_id, x.ord desc
    ) d
  on conflict (slug, cycle_date, vendor, item_id)
  do update set on_hand = excluded.on_hand, updated_at = excluded.updated_at;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;


-- ---------------------------------------------------------------------
-- #39  A recap that missed someone is tried again
-- ---------------------------------------------------------------------

-- A try's outcome (v32, audit #39): every recipient reached sets the flag;
-- a try where anyone failed waits for the next (the relay's key per person
-- makes a resend to the ones already reached a no-op), up to the third;
-- after it, a recap that reached anyone is "partly sent" (the flag set) and
-- one that reached nobody "gave up" (owed in recap_due with recap_tries 3,
-- which the night no longer picks; v31's alert names it). Nothing to send
-- (no recipients, nothing in the log) ends it. One 'recap' row in
-- mog.night_log either way, OK only when nobody was missed.
create or replace function mog.night_recap_done(
  p_slug text, p_cycle date, p_sent integer, p_failed integer,
  p_detail jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  st        mog.store_state%rowtype;
  v_nothing boolean := coalesce((p_detail ->> 'nothing')::boolean, false);
  v_state   text;
begin
  select * into st from mog.store_state where slug = p_slug for update;
  if coalesce(p_failed, 0) > 0 and not v_nothing and coalesce(st.recap_tries, 0) < 3 then
    v_state := 'try again';
  elsif coalesce(p_sent, 0) > 0 then
    update mog.store_state
       set recap_sent_for = p_cycle,
           recap_due      = case when recap_due = p_cycle then null else recap_due end,
           recap_next_at  = case when recap_due = p_cycle then null else recap_next_at end
     where slug = p_slug;
    v_state := case when coalesce(p_failed, 0) > 0 then 'partly sent' else 'sent' end;
  elsif v_nothing then
    update mog.store_state set recap_due = null, recap_next_at = null
     where slug = p_slug and recap_due = p_cycle;
    v_state := 'nothing to send';
  elsif st.recap_tries >= 3 then
    v_state := 'gave up';
  else
    v_state := 'try again';
  end if;
  perform mog.night_note(p_slug, 'recap', p_cycle, (coalesce(p_sent, 0) > 0 and coalesce(p_failed, 0) = 0) or v_nothing,
    coalesce(p_detail, '{}'::jsonb) || jsonb_build_object('sent', coalesce(p_sent, 0), 'failed', coalesce(p_failed, 0), 'state', v_state));
  return jsonb_build_object('state', v_state);
end;
$$;


-- ---------------------------------------------------------------------
-- #59  Recipients saved over each other: CONFLICT
-- ---------------------------------------------------------------------

-- A recipients list as a comparable value: who (the address, any case), the
-- name, on or off and GM, in address order, so a device's re-sorted copy
-- compares equal to the stored one.
create or replace function mog.recipients_sig(p_list jsonb)
returns jsonb
language sql immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_array(lower(btrim(coalesce(e ->> 'email', ''))), btrim(coalesce(e ->> 'name', '')),
                                              coalesce((e ->> 'active')::boolean, true), coalesce((e ->> 'gm')::boolean, false))
                            order by lower(btrim(coalesce(e ->> 'email', ''))), btrim(coalesce(e ->> 'name', ''))), '[]'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p_list) = 'array' then p_list else '[]'::jsonb end) e
   where btrim(coalesce(e ->> 'email', '')) <> '' or btrim(coalesce(e ->> 'name', '')) <> '';
$$;

-- mog_recipients_save with the list as this device loaded it (p_before):
-- when the stored list differs, { ok: false, error: 'CONFLICT: ...',
-- recipients: the list now } and nothing is saved; else the same save and
-- answer as mog_recipients_save.
create or replace function public.mog_recipients_save2(p_token text, p_recipients jsonb, p_before jsonb, p_gm_edit boolean default false)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v   jsonb := mog.editor_session(p_token);
  chk jsonb;
  cur jsonb;
begin
  if not (v ->> 'ok')::boolean then
    return v;
  end if;
  if p_before is null or jsonb_typeof(p_before) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'the list as loaded is required');
  end if;
  perform 1 from mog.stores s where s.slug = v ->> 'slug' for update;   -- one save at a time
  cur := mog.recipients_json(v ->> 'slug');
  if mog.recipients_sig(cur) is distinct from mog.recipients_sig(p_before) then
    return jsonb_build_object('ok', false, 'error', 'CONFLICT: the list was changed on another device', 'recipients', cur);
  end if;
  chk := mog.recipients_check(v ->> 'slug', p_recipients, p_gm_edit);
  if not (chk ->> 'ok')::boolean then
    return chk;
  end if;
  perform mog.recipients_write(v ->> 'slug', chk -> 'list');
  return jsonb_build_object('ok', true, 'data', jsonb_build_object('recipients', chk -> 'list'));
end;
$$;

-- ---------------------------------------------------------------------
-- Privileges: lock the internals; open exactly the entry points below.
-- ---------------------------------------------------------------------

revoke all on all tables    in schema mog from public, anon, authenticated;
revoke all on all functions in schema mog from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.mog_recipients_save2(text, jsonb, jsonb, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
