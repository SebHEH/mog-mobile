-- =====================================================================
-- MOG on Supabase — schema v30   (run AFTER schema.sql and v2 to v29)
-- =====================================================================
-- Closes the retired Sheet sync functions to the public key (audit
-- 2026-12-02, item #57; the 2026-10-30 item #25 goes with it).
--
-- The stores' Sheets are retired (Sheet retirement step 5, 2026-11-20):
-- nothing calls a public.mog_sync_* function any more but the frozen
-- Apps Script in each Sheet. They were still executable by anon and
-- authenticated, so anyone holding a store's sync key (it sits in that
-- Sheet's script properties) could still move the store's cycle to any
-- date and clear its counts (mog_sync_set_state), or turn its phones off
-- (mog_sync_set_phone_direct false: mog_login then answers USE_EXEC, and
-- no store has /exec any more).
--
-- Changes: every public function named mog_sync_% (19 at v29) loses
-- execute for public, anon and authenticated. The functions themselves
-- stay, unchanged: the database owner (the SQL Editor, the connector, the
-- Edge Function's own connection) can still run them.
--   mog_sync_backfill_log, mog_sync_close_cycle, mog_sync_get_cycle,
--   mog_sync_get_log, mog_sync_get_recipients, mog_sync_get_snapshot,
--   mog_sync_get_status, mog_sync_night, mog_sync_push_catalog,
--   mog_sync_put_counts, mog_sync_seed_catalog, mog_sync_seed_recipients,
--   mog_sync_set_override, mog_sync_set_phone_direct, mog_sync_set_pins,
--   mog_sync_set_recap_sent, mog_sync_set_state, mog_sync_set_vendor_pick,
--   mog_sync_switch_editor
--
-- Rollback (if a Sheet ever has to sync again): grant execute on the one
-- function it needs back to anon, authenticated.
--
-- No function body here, so the connector can run this file. Re-running
-- is safe (a revoke that is already in place changes nothing).
-- =====================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'mog' and table_name = 'vendors' and column_name = 'me_name') then
    raise exception 'schema_v30 runs after schema_v29 (mog.vendors.me_name is missing); nothing changed';
  end if;
end;
$$;

do $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select p.oid::regprocedure as fn
      from pg_proc p
      join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname like 'mog\_sync\_%'
     order by 1
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.fn);
    n := n + 1;
  end loop;
  if n <> 19 then
    raise exception 'schema_v30 expected 19 public mog_sync_* functions and found %; nothing changed', n;
  end if;
end;
$$;

notify pgrst, 'reload schema';
