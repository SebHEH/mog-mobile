# Draft schema_v44.sql for #112, #114, #119, #125, from each function's latest definition. Writes into src44/supabase only.
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'src44', '.claude', 'skills', 'mog-supabase-schema', 'scripts'))
from sqlgen import SUPA, read, fn, rep, lockdown, write  # noqa: E402

assert 'src44' in SUPA, SUPA

HEADER = """-- schema v44 DRAFT (probe only): audit #112, #114, #119, #125
do $$
begin
  if to_regprocedure('mog.store_sibling(text)') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'mog' and table_name = 'me_invoices' and column_name = 'missed_on') then
    raise exception 'Run schema_v43.sql (and everything before it) first.';
  end if;
end;
$$;

"""

# #112
pin = fn(read('schema_v26.sql'), 'mog.store_set_pin')
pin = rep(pin, "-- store is signed out, and its lockout is cleared.\n",
          "-- store is signed out, and its lockout is cleared. v44 (audit #112): so is\n"
          "-- everyone at its other side, where this PIN signs in too (v41).\n")
pin = rep(pin, "  delete from mog.sessions where slug = s.slug;\n",
          "  delete from mog.sessions where slug in (s.slug, mog.store_sibling(s.slug));\n")

# #114
edit = fn(read('schema_v42.sql'), 'mog.store_edit')
edit = rep(edit, "-- test-store can be deleted with everything it holds.\n" if False else "-- test store can be deleted with everything it holds.\n",
           "-- test store can be deleted with everything it holds.\n"
           "-- v44 (audit #114): when the save ends or makes a BOH | FOH pair\n"
           "-- (mog.store_sibling), pairWas and pair name the other side before and after.\n")
edit = rep(edit, "  v_changed text[] := '{}';\nbegin\n",
           "  v_changed text[] := '{}';\n  v_was     text := mog.store_sibling(v_slug);\n  v_pair    text;\nbegin\n")
edit = rep(edit, "  return jsonb_build_object('slug', v_slug,", "  v_pair := mog.store_sibling(v_slug);\n  return jsonb_build_object('slug', v_slug,")
edit = rep(edit, "'test' = any (v_changed));\nend;",
           "'test' = any (v_changed))\n"
           "    || case when v_pair is distinct from v_was then jsonb_build_object(\n"
           "         'pairWas', (select s.location from mog.stores s where s.slug = v_was),\n"
           "         'pair',    (select s.location from mog.stores s where s.slug = v_pair)) else '{}'::jsonb end;\nend;")

# #119
up = fn(read('schema_v32.sql'), 'mog.upsert_counts')
up = rep(up, "-- store's catalog is in the app (editor_direct), only items it has; on hand\n-- from 0 to 100000, anything else blank.\n",
         "-- store's catalog is in the app (editor_direct), only items it has; on hand\n-- from 0 to 100000. v44 (audit #119): any other number is skipped, so it\n"
         "-- never wipes the count saved before; text that isn't a number is blank.\n")
up = rep(up, "  select p_slug, p_cycle_date, d.vendor, d.item_id,\n         case when d.on_hand >= 0 and d.on_hand <= 100000 then d.on_hand end, now()\n",
         "  select p_slug, p_cycle_date, d.vendor, d.item_id, d.on_hand, now()\n")
up = rep(up, "    ) d\n  on conflict", "    ) d\n   where d.on_hand is null or (d.on_hand >= 0 and d.on_hand <= 100000)\n  on conflict")
save = fn(read('schema_v5.sql'), 'public.mog_save_counts2')
save = rep(save, "     and k.item_id in (select trim(coalesce(e ->> 'id', '')) from jsonb_array_elements(p_items) e);\n",
           "     and k.updated_at = now()   -- v44: only the rows this save wrote\n"
           "     and k.item_id in (select trim(coalesce(e ->> 'id', '')) from jsonb_array_elements(p_items) e);\n")

# #125
code = fn(read('schema_v38.sql'), 'public.mog_sr_signin_new')
code = rep(code, "one space, at most 60 characters (and\n", "one space, at most 40 characters, as\n  -- People takes (v44, audit #125; and\n")
code = rep(code, "'\\s+', ' ', 'g')), 60));", "'\\s+', ' ', 'g')), 40));")

write('schema_v44.sql', HEADER + pin + '\n' + edit + '\n' + up + '\n' + save + '\n' + code +
      lockdown(['public.mog_save_counts2(text, date, text, jsonb, text)', 'public.mog_sr_signin_new(text, text, text)']))
