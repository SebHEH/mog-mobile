#!/usr/bin/env bash
# Checks the PUBLIC side of the MOG schema: what anyone holding the
# publishable key can and can't do. Every request here is one that MUST be
# refused, so it needs no PIN, token, or sync key. Run after schema.sql (and
# again after any schema change).
#
# usage: bash supabase/tests/check_api.sh <project_url> <publishable_key>
set -u
URL="${1%/}"; KEY="$2"
pass=0; fail=0

# check <name> <expected HTTP status> <expected body substring> <curl args...>
check() {
  local name="$1" want_code="$2" want_body="$3"; shift 3
  local body code
  body=$(curl -s --max-time 30 -w $'\n%{http_code}' -H "apikey: $KEY" "$@")
  code="${body##*$'\n'}"; body="${body%$'\n'*}"
  if [ "$code" = "$want_code" ] && [[ "$body" == *"$want_body"* ]]; then
    echo "PASS  $name"; pass=$((pass+1))
  else
    echo "FAIL  $name  (got HTTP $code: ${body:0:200})"; fail=$((fail+1))
  fi
}

rpc() { echo "$URL/rest/v1/rpc/$1"; }
J=(-H 'Content-Type: application/json')

check "tables: not reachable in public"           404 ''   "$URL/rest/v1/stores"
check "tables: private schema not exposed"        406 ''   -H 'Accept-Profile: mog' "$URL/rest/v1/counts"
check "provision_store: not callable over API"    406 ''   -X POST "${J[@]}" -H 'Content-Profile: mog' -d '{"p_slug":"x"}' "$(rpc provision_store)"
check "helpers: not exposed"                      404 ''   -X POST "${J[@]}" -d '{"p":"x"}' "$(rpc sha256_hex)"
check "speedtest table: dropped"                  404 ''   "$URL/rest/v1/speedtest"
check "login: unknown store refused"              200 'Unknown store'   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_pin":"0"}' "$(rpc mog_login)"
check "snapshot: bad token refused"               200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_snapshot)"
check "save: bad token refused"                   200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_cycle_date":"2026-10-15","p_vendor":"V","p_items":[]}' "$(rpc mog_save_counts)"
check "sync: bad key refused"                     401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus"}' "$(rpc mog_sync_get_cycle)"
check "sync: bad key can't push a catalog"        401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_version":1,"p_payload":{}}' "$(rpc mog_sync_push_catalog)"
# schema v2
check "v2 order_log table: not reachable"         404 ''   "$URL/rest/v1/order_log"
check "v2 sync: bad key can't read a snapshot"    401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus"}' "$(rpc mog_sync_get_snapshot)"
check "v2 sync: bad key can't close a cycle"      401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_closing":"2026-10-15","p_new_cycle":"2026-10-16","p_new_dow":"Fri","p_rows":[],"p_todays_log":[]}' "$(rpc mog_sync_close_cycle)"
check "v2 sync: bad key can't read the order log" 401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_date":"2026-10-15"}' "$(rpc mog_sync_get_log)"
check "v2 sync: bad key can't set the override"   401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_on":true}' "$(rpc mog_sync_set_override)"

# schema v3
check "v3 sync: bad key can't set phone_direct"   401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_on":true}' "$(rpc mog_sync_set_phone_direct)"
check "v3 helper: phone_direct_on not exposed"    404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfo"}' "$(rpc phone_direct_on)"

# schema v4
check "v4 catalog tables: not reachable"          404 ''   "$URL/rest/v1/items"
check "v4 catalog tables: private schema"         406 ''   -H 'Accept-Profile: mog' "$URL/rest/v1/pick_rows"
check "v4 sync: bad key can't seed the catalog"   401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_tables":{}}' "$(rpc mog_sync_seed_catalog)"
check "v4 sync: bad key can't read the status"    401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus"}' "$(rpc mog_sync_get_status)"
check "v4 helper: catalog_from_tables not exposed" 404 ''  -X POST "${J[@]}" -d '{"p_slug":"rprfo"}' "$(rpc catalog_from_tables)"
check "v4 helper: copy_store_catalog not exposed" 404 ''   -X POST "${J[@]}" -d '{"p_from":"rprfo","p_to":"x"}' "$(rpc copy_store_catalog)"

# schema v5
check "v5 tables: presence not reachable"         404 ''   "$URL/rest/v1/presence"
check "v5 tables: names not reachable"            404 ''   "$URL/rest/v1/store_people"
check "v5 snapshot2: bad token refused"           200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_device":"deviceXXXX0000","p_name":"x","p_vendor":"y"}' "$(rpc mog_snapshot2)"
check "v5 save_counts2: bad token refused"        200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_cycle_date":"2026-10-18","p_vendor":"V","p_items":[],"p_by":"x"}' "$(rpc mog_save_counts2)"
check "v5 helper: touch_presence not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_device":"deviceXXXX0000","p_name":"x","p_vendor":"y"}' "$(rpc touch_presence)"
check "v5 helper: live_json not exposed"          404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_device":"x"}' "$(rpc live_json)"

# schema v6. Never send a PIN to a real store: a wrong one counts against the
# lockout its phones share. (This probe sent PIN 0 to rprfo while its editor was
# in the Sheet; once every store moved, 2026-10-19, it became a real wrong PIN.
# smoke_v6.sql covers the EDITOR_NOT_DIRECT refusal on a throwaway store.)
check "v6 tables: change log not reachable"       404 ''   "$URL/rest/v1/change_log"
check "v6 editor_login: unknown store refused"    200 'Unknown store'     -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_pin":"0"}' "$(rpc mog_editor_login)"
check "v6 editor_get: bad token refused"          200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_editor_get)"
check "v6 editor_apply: bad token refused"        200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_label":"x","p_by":"x","p_ops":[]}' "$(rpc mog_editor_apply)"
check "v6 editor_undo: bad token refused"         200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_change_id":1,"p_by":"x"}' "$(rpc mog_editor_undo)"
check "v6 helper: editor_apply_ops not exposed"   404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_ops":[]}' "$(rpc editor_apply_ops)"
check "v6 helper: tables_json not exposed"        404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfo"}' "$(rpc tables_json)"

# schema v7
check "v7 tables: quick edits not reachable"      404 ''   "$URL/rest/v1/quick_edits"
check "v7 quick_edit: bad token refused"          200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_cycle_date":"2026-10-18","p_kind":"par_today","p_vendor":"V","p_item_id":"X","p_par":1}' "$(rpc mog_quick_edit)"
check "v7 set_par: bad token refused"             200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_item_id":"X","p_par_before":1,"p_par":2}' "$(rpc mog_set_par)"
check "v7 editor_review: bad token refused"       200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_id":1,"p_status":"dismissed"}' "$(rpc mog_editor_review)"
check "v7 helper: prepare_test_store not exposed" 404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfotest"}' "$(rpc prepare_test_store)"
check "v7 helper: today_edits_json not exposed"   404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_cycle":"2026-10-18"}' "$(rpc today_edits_json)"

# schema v8
check "v8 sync: bad key can't switch the editor"  401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_start_empty":true}' "$(rpc mog_sync_switch_editor)"

# schema v9
check "v9 tables: recipients not reachable"       404 ''   "$URL/rest/v1/recipients"
check "v9 history: bad token refused"             200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_from":null,"p_to":null}' "$(rpc mog_history)"
check "v9 recipients_get: bad token refused"      200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_recipients_get)"
check "v9 recipients_save: bad token refused"     200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_recipients":[],"p_gm_edit":true}' "$(rpc mog_recipients_save)"
check "v9 people_list: bad token refused"         200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_people_list)"
check "v9 people_rename: bad token refused"       200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_from":"a","p_to":"b"}' "$(rpc mog_people_rename)"
check "v9 people_remove: bad token refused"       200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_name":"a"}' "$(rpc mog_people_remove)"
check "v9 people_join: bad token refused"         200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_name":"a"}' "$(rpc mog_people_join)"
check "v9 editor_status: bad token refused"       200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_editor_status)"
check "v9 clear_lockout: bad token refused"       200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_editor_clear_lockout)"
check "v9 sync: bad key can't copy a log in"      401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_rows":[]}' "$(rpc mog_sync_backfill_log)"
check "v9 sync: bad key can't read recipients"    401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus"}' "$(rpc mog_sync_get_recipients)"
check "v9 sync: bad key can't seed recipients"    401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_recipients":[]}' "$(rpc mog_sync_seed_recipients)"
check "v9 helper: recipients_check not exposed"   404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_list":[],"p_gm_edit":true}' "$(rpc recipients_check)"
check "v9 helper: person_now not exposed"         404 ''   -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_name":"x"}' "$(rpc person_now)"

# schema v10
check "v10 helper: vendor_contact_clean not exposed" 404 '' -X POST "${J[@]}" -d '{"p":{}}' "$(rpc vendor_contact_clean)"

# schema v11 (a made-up name only: a real person's name would count toward their lockout)
check "v11 tables: hq_users not reachable"        404 ''   "$URL/rest/v1/hq_users"
check "v11 tables: hq_sessions not reachable"     404 ''   "$URL/rest/v1/hq_sessions"
check "v11 tables: hq_vendor_links not reachable" 404 ''   "$URL/rest/v1/hq_vendor_links"
check "v11 helper: hq_invite not exposed"         404 ''   -X POST "${J[@]}" -d '{"p_name":"zz probe"}' "$(rpc hq_invite)"
check "v11 helper: hq_session not exposed"        404 ''   -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc hq_session)"
check "v11 hq_login: an unknown name is refused"  200 'Wrong name or passphrase' -X POST "${J[@]}" -d '{"p_name":"zz probe","p_passphrase":"bogus bogus bogus"}' "$(rpc mog_hq_login)"
check "v11 hq_claim: an unknown name is refused"  200 'invite'          -X POST "${J[@]}" -d '{"p_name":"zz probe","p_code":"0000","p_passphrase":"bogus bogus bogus"}' "$(rpc mog_hq_claim)"
check "v11 hq_data: bad token refused"            200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_hq_data)"
check "v11 hq_apply: bad token refused"           200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_changes":[],"p_links":[]}' "$(rpc mog_hq_apply)"

# schema v12
check "v12 tables: libraries not reachable"       404 ''   "$URL/rest/v1/libraries"
check "v12 tables: library_items not reachable"   404 ''   "$URL/rest/v1/library_items"
check "v12 tables: library_log not reachable"     404 ''   "$URL/rest/v1/library_log"
check "v12 helper: library_put not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_lib":{}}' "$(rpc library_put)"
check "v12 helper: side_from_location not exposed" 404 ''  -X POST "${J[@]}" -d '{"p":"Rosslyn BOH"}' "$(rpc side_from_location)"
check "v12 hq_apply with libraries: bad token refused" 200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_changes":[],"p_links":[],"p_libraries":[]}' "$(rpc mog_hq_apply)"

# schema v13 (the warehouse; a bogus token only)
check "v13 tables: wh_products not reachable"      404 ''   "$URL/rest/v1/wh_products"
check "v13 tables: wh_stock not reachable"         404 ''   "$URL/rest/v1/wh_stock"
check "v13 tables: wh_moves not reachable"         404 ''   "$URL/rest/v1/wh_moves"
check "v13 helper: wh_move not exposed"            404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_product":1,"p_location":1,"p_cases":1,"p_kind":"count","p_ref":null,"p_cost":null,"p_reason":"x"}' "$(rpc wh_move)"
check "v13 helper: hq_set_roles not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_name":"x","p_roles":["hq"]}' "$(rpc hq_set_roles)"
check "v13 wh_data: bad token refused"             200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_wh_data)"
check "v13 wh_history: bad token refused"          200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_product_id":null,"p_location_id":null,"p_before_id":null}' "$(rpc mog_wh_history)"
check "v13 wh_save: bad token refused"             200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_kind":"location","p_row":{}}' "$(rpc mog_wh_save)"
check "v13 wh_po_save: bad token refused"          200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_po":{}}' "$(rpc mog_wh_po_save)"
check "v13 wh_po_cancel: bad token refused"        200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_id":1,"p_version":1}' "$(rpc mog_wh_po_cancel)"
check "v13 wh_po_receive: bad token refused"       200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_receipt":{}}' "$(rpc mog_wh_po_receive)"
check "v13 wh_transfer_send: bad token refused"    200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_transfer":{}}' "$(rpc mog_wh_transfer_send)"
check "v13 wh_transfer_receive: bad token refused" 200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_id":1}' "$(rpc mog_wh_transfer_receive)"
check "v13 wh_count: bad token refused"            200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_count":{}}' "$(rpc mog_wh_count)"

# schema v14 (LTOs; a bogus token only)
check "v14 tables: ltos not reachable"              404 ''   "$URL/rest/v1/ltos"
check "v14 tables: lto_stores not reachable"        404 ''   "$URL/rest/v1/lto_stores"
check "v14 helper: lto_before not exposed"          404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_lto":{},"p_changes":[]}' "$(rpc lto_before)"
check "v14 helper: lto_after not exposed"           404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_lto":{},"p_out":[]}' "$(rpc lto_after)"
check "v14 hq_apply with an LTO: bad token refused" 200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_changes":[],"p_links":[],"p_libraries":[],"p_lto":{"action":"end","id":"lto_bogus000","version":1}}' "$(rpc mog_hq_apply)"
check "v14 hq_apply, the v12 call: bad token refused" 200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_changes":[],"p_links":[],"p_libraries":[]}' "$(rpc mog_hq_apply)"

# schema v15 (a vendor rename step; no new entry point, a bogus token only)
check "v15 editor_apply with a vendor rename: bad token refused" 200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_label":"x","p_by":"x","p_ops":[{"rename":"vendors","from":"a","to":"b"}]}' "$(rpc mog_editor_apply)"
check "v15 helper: editor_apply_ops still not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_ops":[]}' "$(rpc editor_apply_ops)"

# schema v16 (Happy Supply store orders; a bogus token only)
check "v16 tables: wh_orders not reachable"         404 ''   "$URL/rest/v1/wh_orders"
check "v16 tables: wh_order_lines not reachable"    404 ''   "$URL/rest/v1/wh_order_lines"
check "v16 helper: wh_do_ship not exposed"          404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_s":{}}' "$(rpc wh_do_ship)"
check "v16 helper: wh_live_json not exposed"        404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore"}' "$(rpc wh_live_json)"
check "v16 helper: wh_available not exposed"        404 ''   -X POST "${J[@]}" -d '{"p_product":1,"p_slug":"nosuchstore","p_cycle":null}' "$(rpc wh_available)"
check "v16 wh_send: bad token refused"              200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_order":{}}' "$(rpc mog_wh_send)"
check "v16 wh_received: bad token refused"          200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_receipt":{}}' "$(rpc mog_wh_received)"
check "v16 wh_ship: bad token refused"              200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_ship":{}}' "$(rpc mog_wh_ship)"
check "v16 wh_order_cancel: bad token refused"      200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_id":1,"p_version":1}' "$(rpc mog_wh_order_cancel)"

# schema v17 (HEH's stock held at Elpis; a bogus token or key only)
check "v17 helper: wh_held_from_log not exposed"    404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_cycle":"2026-11-03"}' "$(rpc wh_held_from_log)"
check "v17 helper: wh_held_receive not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_id":1,"p_by":"x","p_received_by":"x","p_lines":[]}' "$(rpc wh_held_receive)"
check "v17 helper: wh_deliveries_json not exposed"  404 ''   -X POST "${J[@]}" -d '{}' "$(rpc wh_deliveries_json)"
check "v17 helper: wh_held_vendor not exposed"      404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_hq_name":"x"}' "$(rpc wh_held_vendor)"
check "v17 wh_held_receive: bad token refused"      200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_receipt":{}}' "$(rpc mog_wh_held_receive)"
check "v17 sync: bad key still can't close a cycle" 401 '42501'          -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_key":"bogus","p_closing":"2026-11-03","p_new_cycle":"2026-11-04","p_new_dow":"Wed","p_rows":[],"p_todays_log":[]}' "$(rpc mog_sync_close_cycle)"

# schema v18 (HQ remembers a device; a bogus token only)
check "v18 hq_remember: bad token refused"          200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_hq_remember)"
check "v18 hq_signout: bad token refused"           200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_hq_signout)"
check "v18 tables: hq_sessions still not reachable" 404 ''   "$URL/rest/v1/hq_sessions"

# schema v19 (a product's concept; no new entry point, a bogus token only)
check "v19 wh_save with a concept: bad token refused" 200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_kind":"product","p_row":{"name":"x","concept":"roll-play"}}' "$(rpc mog_wh_save)"
check "v19 helper: wh_do_save still not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_kind":"product","p_row":{}}' "$(rpc wh_do_save)"

# schema v20 (HEH's stock at three places; a bogus token only)
check "v20 wh_taken: bad token refused"             200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_from":"2026-10-04","p_to":"2026-11-01"}' "$(rpc mog_wh_taken)"
check "v20 wh_save with places: bad token refused"  200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_kind":"product","p_row":{"name":"x","places":[]}}' "$(rpc mog_wh_save)"
check "v20 tables: wh_product_places not reachable" 404 ''   "$URL/rest/v1/wh_product_places"
check "v20 helper: wh_item_place not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_vendor":"x","p_product":1}' "$(rpc wh_item_place)"
check "v20 helper: wh_available_at not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_product":1,"p_place":null,"p_slug":"nosuchstore","p_cycle":"2026-11-04"}' "$(rpc wh_available_at)"
check "v20 helper: wh_hs_receive not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_id":1,"p_by":"x","p_received_by":"x","p_lines":[]}' "$(rpc wh_hs_receive)"
check "v20 helper: wh_taken not exposed"            404 ''   -X POST "${J[@]}" -d '{"p_from":"2026-10-04","p_to":"2026-11-01"}' "$(rpc wh_taken)"

# schema v21 (routes on the store's item row; a bogus token only)
check "v21 wh_send by route: bad token refused"     200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_order":{"vendor":"x","lines":[]}}' "$(rpc mog_wh_send)"
check "v21 wh_data with routes: bad token refused"  200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus"}' "$(rpc mog_wh_data)"
check "v21 helper: wh_routes_json not exposed"      404 ''   -X POST "${J[@]}" -d '{}' "$(rpc wh_routes_json)"
check "v21 helper: wh_place_carries not exposed"    404 ''   -X POST "${J[@]}" -d '{"p_product":1,"p_location":1}' "$(rpc wh_place_carries)"
check "v21 gone: wh_store_vendor"                   404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore"}' "$(rpc wh_store_vendor)"
check "v21 gone: wh_held_vendor"                    404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_hq_name":"x"}' "$(rpc wh_held_vendor)"

# schema v22 (an inactive item or a closed place stops its routes; no new entry point)
check "v22 wh_send: bad token refused"              200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_order":{"vendor":"x","lines":[]}}' "$(rpc mog_wh_send)"
check "v22 helper: wh_held_from_log not exposed"    404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_cycle":"2026-01-01"}' "$(rpc wh_held_from_log)"
check "v22 helper: wh_live_json not exposed"        404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore"}' "$(rpc wh_live_json)"
check "v22 helper: wh_available_at not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_product":1,"p_place":1,"p_slug":"nosuchstore","p_cycle":"2026-01-01"}' "$(rpc wh_available_at)"

# schema v23 (the nightly close in Supabase; a bogus sync key only)
check "v23 night_log table: not reachable"          404 ''   "$URL/rest/v1/night_log"
check "v23 sync_night: bad key refused"             401 '42501'       -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus"}' "$(rpc mog_sync_night)"
check "v23 sync_night: bad key can't stamp"         401 '42501'       -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_trigger_off":true}' "$(rpc mog_sync_night)"
check "v23 set_recap_sent: bad key refused"         401 '42501'       -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_cycle":"2026-01-01"}' "$(rpc mog_sync_set_recap_sent)"
check "v23 close_cycle wrapper: bad key refused"    401 '42501'       -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_closing":"2026-01-01","p_new_cycle":"2026-01-02","p_new_dow":"Fri","p_rows":[],"p_todays_log":[]}' "$(rpc mog_sync_close_cycle)"
check "v23 helper: close_cycle not exposed"         404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_closing":"2026-01-01","p_new_cycle":"2026-01-02","p_new_dow":"Fri","p_rows":[],"p_todays_log":[]}' "$(rpc close_cycle)"
check "v23 helper: night_due not exposed"           404 ''   -X POST "${J[@]}" -d '{}' "$(rpc night_due)"
check "v23 helper: night_close not exposed"         404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_closing":"2026-01-01","p_new_cycle":"2026-01-02","p_new_dow":"Fri","p_rows":[]}' "$(rpc night_close)"
check "v23 helper: night_recap_claim not exposed"   404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore"}' "$(rpc night_recap_claim)"

# schema v24 (the backup watchdog; the retired warehouse columns' copy). Nothing new is public.
check "v24 backup_watch table: not reachable"       404 ''   "$URL/rest/v1/backup_watch"
check "v24 backup_heartbeats table: not reachable"  404 ''   "$URL/rest/v1/backup_heartbeats"
check "v24 wh_products_retired: not reachable"      404 ''   "$URL/rest/v1/wh_products_retired"
check "v24 helper: backup_heartbeat not exposed"    404 ''   -X POST "${J[@]}" -d '{"p_run":"zz","p_tables":1,"p_rows":1,"p_bytes":1}' "$(rpc backup_heartbeat)"
check "v24 helper: backup_status not exposed"       404 ''   -X POST "${J[@]}" -d '{}' "$(rpc backup_status)"
check "v24 helper: backup_alert_claim not exposed"  404 ''   -X POST "${J[@]}" -d '{}' "$(rpc backup_alert_claim)"
check "v24 helper: backup_test_data not exposed"    404 ''   -X POST "${J[@]}" -d '{}' "$(rpc backup_test_data)"

# schema v26 (HQ → Stores: a new store, PINs, the one manager PIN; a bogus token or key only)
check "v26 manager_pin table: not reachable"        404 ''   "$URL/rest/v1/manager_pin"
check "v26 hq_stores create: bad token refused"     200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_action":"create","p_row":{"slug":"nosuchstore"}}' "$(rpc mog_hq_stores)"
check "v26 hq_stores pin: bad token refused"        200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_action":"pin","p_row":{"slug":"nosuchstore","pin":"0000"}}' "$(rpc mog_hq_stores)"
check "v26 hq_stores managerPin: bad token refused" 200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_action":"managerPin","p_row":{"pin":"0000"}}' "$(rpc mog_hq_stores)"
check "v26 sync_set_pins: bad key still refused"    401 '42501'       -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_pin":"0000","p_master_pin":null}' "$(rpc mog_sync_set_pins)"
check "v26 helper: store_create not exposed"        404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_row":{}}' "$(rpc store_create)"
check "v26 helper: store_set_pin not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_slug":"nosuchstore","p_pin":"0000"}' "$(rpc store_set_pin)"
check "v26 helper: manager_pin_set not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_pin":"0000"}' "$(rpc manager_pin_set)"
check "v26 helper: is_manager_pin not exposed"      404 ''   -X POST "${J[@]}" -d '{"p_pin":"0000"}' "$(rpc is_manager_pin)"

# schema v27 (Apps Script's close and recap flag refused once close_direct is on). rprfo has
# close_direct on: a bogus key must still answer BAD_SYNC_KEY, never CLOSE_DIRECT (the key first).
check "v27 close_cycle: bad key before close_direct" 401 '42501'       -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_closing":"2026-01-01","p_new_cycle":"2026-01-02","p_new_dow":"Fri","p_rows":[],"p_todays_log":[]}' "$(rpc mog_sync_close_cycle)"
check "v27 set_recap_sent: bad key before close_direct" 401 '42501'       -X POST "${J[@]}" -d '{"p_slug":"rprfo","p_key":"bogus","p_cycle":"2026-01-01"}' "$(rpc mog_sync_set_recap_sent)"

# schema v28 (MarginEdge invoices: Grok Bot's intake and the matched read; a bogus key or token only)
check "v28 me_invoices table: not reachable"        404 ''   "$URL/rest/v1/me_invoices"
check "v28 me_units table: not reachable"           404 ''   "$URL/rest/v1/me_units"
check "v28 me_vendor_aliases table: not reachable"  404 ''   "$URL/rest/v1/me_vendor_aliases"
check "v28 me_intake table: not reachable"          404 ''   "$URL/rest/v1/me_intake"
check "v28 invoices_put: bad key refused"           200 'BAD_INTAKE_KEY' -X POST "${J[@]}" -d '{"p_key":"bogus","p_unit":1,"p_unit_name":"x","p_invoices":[]}' "$(rpc mog_invoices_put)"
check "v28 invoices: bad token refused"             200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_from":null,"p_to":null}' "$(rpc mog_invoices)"
check "v28 helper: me_intake_new_key not exposed"   404 ''   -X POST "${J[@]}" -d '{}' "$(rpc me_intake_new_key)"
check "v28 helper: vendor_key not exposed"          404 ''   -X POST "${J[@]}" -d '{"p_name":"x"}' "$(rpc vendor_key)"
check "v28 helper: me_date not exposed"             404 ''   -X POST "${J[@]}" -d '{"p":"2026-01-01"}' "$(rpc me_date)"

# schema v29 (a vendor's MarginEdge name: no new entry point; its clean rule stays closed)
check "v29 helper: vendor_me_name_clean not exposed" 404 ''  -X POST "${J[@]}" -d '{"p":"x"}' "$(rpc vendor_me_name_clean)"


# schema v30 (the retired mog_sync_* functions closed to the public key, audit #57):
# every sync probe above now expects PostgREST's permission refusal (42501), not BAD_SYNC_KEY.
check "v30 sync: set_state closed to the public key"        401 '42501' -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_key":"bogus","p_cycle_date":"2026-01-01","p_day_of_week":"Thu","p_emergency_override":false,"p_vendor_picks":{},"p_todays_log":[],"p_clear_cycle_counts":false}' "$(rpc mog_sync_set_state)"
check "v30 sync: put_counts closed to the public key"       401 '42501' -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_key":"bogus","p_cycle_date":"2026-01-01","p_rows":[]}' "$(rpc mog_sync_put_counts)"
check "v30 sync: set_vendor_pick closed to the public key"  401 '42501' -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_key":"bogus","p_vendor":"V","p_mult":1,"p_have_version":1}' "$(rpc mog_sync_set_vendor_pick)"

# schema v31 (the maintainer's alert for a stuck close or a recap that gave up, audit #38). Nothing new is public.
check "v31 night_alerts table: not reachable"       404 ''   "$URL/rest/v1/night_alerts"
check "v31 helper: night_problems not exposed"      404 ''   -X POST "${J[@]}" -d '{}' "$(rpc night_problems)"
check "v31 helper: night_alert_status not exposed"  404 ''   -X POST "${J[@]}" -d '{}' "$(rpc night_alert_status)"
check "v31 helper: night_alert_claim not exposed"   404 ''   -X POST "${J[@]}" -d '{}' "$(rpc night_alert_claim)"
check "v31 helper: night_alert_done not exposed"    404 ''   -X POST "${J[@]}" -d '{"p_claimed_at":"2026-01-01T00:00:00Z","p_ok":true}' "$(rpc night_alert_done)"

# schema v32 (audit #39, #59, #60, #61): one new entry point, refused without a real token; its helper closed.
check "v32 recipients_save2: bogus token refused"   200 'SESSION' -X POST "${J[@]}" -d '{"p_token":"bogus","p_recipients":[],"p_before":[],"p_gm_edit":false}' "$(rpc mog_recipients_save2)"
check "v32 helper: recipients_sig not exposed"      404 ''   -X POST "${J[@]}" -d '{"p_list":[]}' "$(rpc recipients_sig)"
check "v32 helper: upsert_counts not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_cycle_date":"2026-01-01","p_default_vendor":"V","p_rows":[]}' "$(rpc upsert_counts)"

# schema v33 (the weekly unscanned-invoices email, and the stricter invoice match). Nothing new is public.
check "v33 unscanned_runs table: not reachable"     404 ''   "$URL/rest/v1/unscanned_runs"
check "v33 unscanned_sent table: not reachable"     404 ''   "$URL/rest/v1/unscanned_sent"
check "v33 helper: unscanned_claim not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore"}' "$(rpc unscanned_claim)"
check "v33 helper: unscanned_done not exposed"      404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_sunday":"2026-11-29","p_sent":[],"p_failed":0}' "$(rpc unscanned_done)"
check "v33 helper: unscanned_test_data not exposed" 404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore"}' "$(rpc unscanned_test_data)"
check "v33 helper: unscanned_missing not exposed"   404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_sunday":"2026-11-29"}' "$(rpc unscanned_missing)"
check "v33 helper: me_matched_orders not exposed"   404 ''   -X POST "${J[@]}" -d '{"p_units":[1],"p_from":"2026-11-21","p_to":"2026-11-27"}' "$(rpc me_matched_orders)"

# schema v34 (Store Reports reads closed order lines; a bogus key only, no store PIN)
check "v34 sr_stores table: not reachable"         404 ''   "$URL/rest/v1/sr_stores"
check "v34 sr_read table: not reachable"           404 ''   "$URL/rest/v1/sr_read"
check "v34 orders_export: bad key refused"         200 'BAD_READ_KEY' -X POST "${J[@]}" -d '{"p_key":"bogus"}' "$(rpc mog_orders_export)"
check "v34 helper: sr_read_new_key not exposed"    404 ''   -X POST "${J[@]}" -d '{}' "$(rpc sr_read_new_key)"

# schema v35 (a removed MarginEdge invoice: a notice and a sweep, both the intake key)
check "v35 invoices_deleted: bad key refused"      200 'BAD_INTAKE_KEY' -X POST "${J[@]}" -d '{"p_key":"bogus","p_unit":1,"p_deleted":[]}' "$(rpc mog_invoices_deleted)"
check "v35 invoices_sweep: bad key refused"        200 'BAD_INTAKE_KEY' -X POST "${J[@]}" -d '{"p_key":"bogus","p_unit":1,"p_from":"2026-11-01","p_to":"2026-11-21","p_order_ids":[]}' "$(rpc mog_invoices_sweep)"
check "v35 helper: me_deleted_json not exposed"    404 ''   -X POST "${J[@]}" -d '{}' "$(rpc me_deleted_json)"

# schema v36 (the all-stores read matches one location at a time). No new public entry point.
check "v36 helper: sr_picked_cycles not exposed"   404 ''   -X POST "${J[@]}" -d '{"p_slugs":["nosuchstore"],"p_cycle":null,"p_n":3}' "$(rpc sr_picked_cycles)"

# schema v37 (each line's MarginEdge invoice, meInvoice, and a store's meAsOf). No new entry point:
# mog_orders_export is replaced with the same signature, and its bad-key refusal is v34's check above.
check "v37 orders_export: still refuses a bad key"  200 'BAD_READ_KEY' -X POST "${J[@]}" -d '{"p_key":"bogus","p_cycles":14}' "$(rpc mog_orders_export)"

# schema v38 (Store Reports' sign-in: a one-time code for a store session). A bogus key or
# code only, at a store that doesn't exist; a code never touches a PIN lockout anyway.
check "v38 sr_signin table: not reachable"          404 ''   "$URL/rest/v1/sr_signin"
check "v38 sr_signins table: not reachable"         404 ''   "$URL/rest/v1/sr_signins"
check "v38 sr_signin_new: bad key refused"          200 'BAD_SIGNIN_KEY' -X POST "${J[@]}" -d '{"p_key":"bogus","p_slug":"nosuchstore","p_name":"x"}' "$(rpc mog_sr_signin_new)"
check "v38 sr_signin: bogus code refused"           200 'SIGNIN_EXPIRED' -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_code":"bogus"}' "$(rpc mog_sr_signin)"
check "v38 helper: sr_signin_new_key not exposed"   404 ''   -X POST "${J[@]}" -d '{}' "$(rpc sr_signin_new_key)"

# schema v39 (HQ takes a test store away: mog_hq_stores 'retirePreview' and 'retire'). No new
# entry point; a bogus token only, at a store that doesn't exist.
check "v39 stores_retired table: not reachable"     404 ''   "$URL/rest/v1/stores_retired"
check "v39 hq_stores retirePreview: bad token"      200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_action":"retirePreview","p_row":{"slug":"nosuchstore"}}' "$(rpc mog_hq_stores)"
check "v39 hq_stores retire: bad token refused"     200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_action":"retire","p_row":{"slug":"nosuchstore","confirm":"nosuchstore"}}' "$(rpc mog_hq_stores)"
check "v39 helper: store_retire not exposed"        404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_slug":"nosuchstore","p_confirm":null}' "$(rpc store_retire)"
check "v39 helper: store_rows not exposed"          404 ''   -X POST "${J[@]}" -d '{"p_slug":"nosuchstore"}' "$(rpc store_rows)"

# schema v40 (HQ → Stores → Edit store; a bogus token only)
check "v40 hq_stores edit: bad token refused"       200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_action":"edit","p_row":{"slug":"nosuchstore","site":"Nowhere","abbr":"NO"}}' "$(rpc mog_hq_stores)"
check "v40 helper: store_edit not exposed"          404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_row":{}}' "$(rpc store_edit)"

# schema v41 (one PIN opens both sides of a location). mog_login and mog_editor_login keep their
# signatures; only nosuchstore is probed, never a real store's PIN (its lockout counter).
check "v41 login: unknown store refused"            200 'Unknown store' -X POST "${J[@]}" -d '{"p_slug":"nosuchstore","p_pin":"0"}' "$(rpc mog_login)"
check "v41 helper: store_sibling not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_slug":"rpr"}' "$(rpc store_sibling)"
check "v41 helper: sibling_pin_ok not exposed"      404 ''   -X POST "${J[@]}" -d '{"p_slug":"rpr","p_pin":"0"}' "$(rpc sibling_pin_ok)"
check "v41 helper: sibling_json not exposed"        404 ''   -X POST "${J[@]}" -d '{"p_slug":"rpr"}' "$(rpc sibling_json)"
check "v41 helper: vendors_today not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_slug":"rpr"}' "$(rpc vendors_today)"

# schema v42 (no new entry point: Edit store's rule, the Sunday email's switch and its alerts)
check "v42 helper: unscanned_feed_stale not exposed" 404 ''  -X POST "${J[@]}" -d '{"p_slug":"rpr"}' "$(rpc unscanned_feed_stale)"

# schema v43: no new entry point (mog_invoices_sweep replaced, same signature: its v35 probe holds)

# schema v44 (no new entry point: the count-list check on every catalog save and Undo, and five smaller rules)
check "v44 helper: pick_rows_astray not exposed"    404 ''   -X POST "${J[@]}" -d '{"p_slug":"rpr"}' "$(rpc pick_rows_astray)"

# schema v45 (HQ's setup from a library: mog_hq_apply gains p_library, and is one function with
# defaults now, so the three- to five-argument probes above hold). A bogus token only.
check "v45 hq_apply with a library: bad token"      200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_changes":[],"p_links":[],"p_library":{"concept":"x","side":"BOH","version":0}}' "$(rpc mog_hq_apply)"
check "v45 helper: dropped_items not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_slug":"rpr"}' "$(rpc dropped_items)"

# schema v46 (a library's History; the save's item ids are inside mog.library_put). A bogus token only.
check "v46 hq_library_log: bad token refused"       200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_concept":"x","p_side":"BOH"}' "$(rpc mog_hq_library_log)"
check "v46 helper: library_put not exposed"         404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_lib":{}}' "$(rpc library_put)"

# schema v47 (no new entry point: mog_hq_apply's p_lto takes `vendor` and an LTO's `edit`,
# mog_hq_stores archives a store and brings it back). A bogus token only.
check "v47 hq_apply on a vendor name: bad token"    200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_changes":[],"p_links":[],"p_lto":{"action":"vendor","how":"rename","concept":"x","from":"a","to":"b","ltos":[]}}' "$(rpc mog_hq_apply)"
check "v47 helper: hq_links_follow not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_slug":"rpr","p_from":"a","p_to":"b"}' "$(rpc hq_links_follow)"
check "v47 hq_stores archive: bad token refused"    200 'SESSION_EXPIRED' -X POST "${J[@]}" -d '{"p_token":"bogus","p_action":"archive","p_row":{"slug":"nosuchstore","confirm":"x"}}' "$(rpc mog_hq_stores)"
check "v47 helper: store_archive not exposed"       404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_slug":"nosuchstore","p_confirm":"x"}' "$(rpc store_archive)"
check "v47 helper: store_unarchive not exposed"     404 ''   -X POST "${J[@]}" -d '{"p_by":"x","p_slug":"nosuchstore"}' "$(rpc store_unarchive)"

# schema v48 (no new entry point: a vendor's old name in a count save and in the 10-second read)
check "v48 helper: vendor_now not exposed"          404 ''   -X POST "${J[@]}" -d '{"p_slug":"rpr","p_name":"x"}' "$(rpc vendor_now)"

echo "---"
echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
