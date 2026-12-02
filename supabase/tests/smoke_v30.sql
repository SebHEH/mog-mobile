-- =====================================================================
-- MOG schema v30 — smoke test (run AFTER schema_v30.sql)
-- =====================================================================
-- The retired Sheet sync functions are closed to the public key.
-- Checks:
--   * all 19 public mog_sync_* functions are still there;
--   * none of them can be run by anon or authenticated, nor through
--     public;
--   * the entry points the app, Manage, HQ and Grok Bot use stay open
--     (mog_login, mog_save_counts2, mog_editor_apply, mog_hq_login,
--     mog_invoices_put);
--   * the Edge Function's close (mog.night_close) is untouched and closed.
--
-- Reads only: no store, no write, nothing to roll back. Every row should
-- say PASS.
-- =====================================================================

select set_config('mog.smoke30', '[]', false);

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns void language sql as $$
  select set_config('mog.smoke30',
    (current_setting('mog.smoke30')::jsonb || jsonb_build_array(jsonb_build_object(
      'check_name', p_name, 'ok', coalesce(p_ok, false), 'detail', left(coalesce(p_detail::text, ''), 300))))::text,
    false);
$$;

do $$
declare
  v_all  integer;
  v_open jsonb;
begin
  select count(*) into v_all
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname like 'mog\_sync\_%';
  perform pg_temp.chk('sync: all 19 public mog_sync_* functions are still there', v_all = 19,
    jsonb_build_object('found', v_all));

  select coalesce(jsonb_agg(p.oid::regprocedure::text order by 1), '[]'::jsonb) into v_open
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname like 'mog\_sync\_%'
     and has_function_privilege('anon', p.oid, 'execute');
  perform pg_temp.chk('sync: anon can run none of them', jsonb_array_length(v_open) = 0, v_open);

  select coalesce(jsonb_agg(p.oid::regprocedure::text order by 1), '[]'::jsonb) into v_open
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname like 'mog\_sync\_%'
     and has_function_privilege('authenticated', p.oid, 'execute');
  perform pg_temp.chk('sync: authenticated can run none of them', jsonb_array_length(v_open) = 0, v_open);

  select coalesce(jsonb_agg(p.oid::regprocedure::text order by 1), '[]'::jsonb) into v_open
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname like 'mog\_sync\_%'
     and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where a.grantee = 0 and a.privilege_type = 'EXECUTE');
  perform pg_temp.chk('sync: none is open through public', jsonb_array_length(v_open) = 0, v_open);

  perform pg_temp.chk('the app, Manage, HQ and Grok Bot entry points stay open to anon',
    has_function_privilege('anon', 'public.mog_login(text, text)', 'execute')
      and has_function_privilege('anon', 'public.mog_save_counts2(text, date, text, jsonb, text)', 'execute')
      and has_function_privilege('anon', 'public.mog_editor_apply(text, text, text, jsonb)', 'execute')
      and has_function_privilege('anon', 'public.mog_hq_login(text, text)', 'execute')
      and has_function_privilege('anon', 'public.mog_invoices_put(text, bigint, text, jsonb)', 'execute'), null);

  perform pg_temp.chk('the nightly close is untouched and closed to anon',
    to_regprocedure('mog.night_close(text, date, date, text, jsonb, timestamptz, integer)') is not null
      and not has_function_privilege('anon', 'mog.night_close(text, date, date, text, jsonb, timestamptz, integer)', 'execute'), null);
end;
$$;

select e.n::int as n, case when (e.c ->> 'ok')::boolean then 'PASS' else 'FAIL' end as result,
       e.c ->> 'check_name' as check_name, e.c ->> 'detail' as detail
  from jsonb_array_elements(current_setting('mog.smoke30')::jsonb) with ordinality as e(c, n)
 order by e.n;
