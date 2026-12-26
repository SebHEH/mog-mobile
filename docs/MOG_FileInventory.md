# MOG - File inventory (moved out of CLAUDE.md 2026-11-12; not auto-loaded)

Not auto-loaded. Moved here unchanged on 2026-11-12 to keep session start small; nothing was deleted.


## Moved from `CLAUDE.md` on 2026-11-12

## File inventory

```
mog-mobile/
├── CLAUDE.md                    Loaded at every session start: layers, invariants, conventions.
├── ONBOARDING.md                A second maintainer's setup (Donny) and his session-start / wrap-up prompts.
├── README.md                    Human-facing docs (architecture, add-a-store walkthrough).
├── .github/workflows/gates.yml  CI: node tests/run_all.js, then the SQL in PGlite, on every push and pull request.
├── package.json                 Only for the SQL check: @electric-sql/pglite (pinned), for supabase/tests/run_pglite.mjs.
├── index.html                   Hub picker landing page.
├── sw.js                        Hub service worker.
├── manifest.json                PWA manifest for the hub.
├── stores.json                  Store registry: slug, concept, location, address, editor, ns (the phones' fixed storage key; gate store_ns). No deployment URL since step 5.
├── build.py                     Python templating: stores.json + template/ → <slug>/ dirs + STORE_REGISTRY injection.
├── deploy.py                    python deploy.py --relay: push and redeploy the mail relay. The store targets were retired in step 5 (2026-11-20).
├── icons/                       Branding (heh-180.png, rp-180.png, etc.).
├── template/                    PER-STORE PWA SOURCE.
│   ├── index.html               The store app.
│   ├── sw.js                    The store app's service worker.
│   ├── hq/index.html            HQ control (schema v11): add a vendor or a concept's LTO items to many stores at once. build.py
│   │                            publishes it at hq/ with catalogEdit.js beside it; sign-in is a person's own HQ passphrase.
│   │                            Libraries (schema v12): each concept's standard items per side, started from a store,
│   │                            edited item by item, and sent to stores like an LTO ("Set up stores from it"). The page is
│   │                            the order guide's computer look with the HEH brand; heh-logo.svg and the concept marks beside it come from the HEH brand kit.
│   │                            hq/ltos.js (schema v14): each concept's LTOs, where each stands at each store, and Send to
│   │                            more stores, Make it standard, End and Roll back (rules in catalogEdit.js commitHqLto); since
│   │                            v47 Edit (hqLtoEdit), Archive and a search. Gates: lto, hq_ltos.
│   │                            hq/vendors.js (schema v47): Vendors, each concept's HQ vendor names, where each one is and what each
│   │                            store calls it; Rename, Merge into another, Remove. Gate: hq_vendors.
│   │                            hq/stores.js (schema v26, Sheet retirement step 4): Stores (every store, its PIN, its nightly
│   │                            close; Change PIN; the one manager PIN for every store) and New store (one save, in the
│   │                            picked concept's colours and logo; an-mark.svg and leid-mark.svg beside it); Edit store (v40;
│   │                            v47 its time zone), Archive and Bring it back (v47). Gates: hq_stores, hq_edit_store.
│   │                            hq/warehouse.js (schema v13, pages rebuilt in v20): HEH STOCK: Stock (every item at each place, On the way),
│   │                            Items (and which stores order each, from which place: catalogEdit.js commitHqRoutes), Places,
│   │                            Incoming (vendor orders in, transfers), Orders (sent from the phones; Ship), Who took what,
│   │                            Stock history. Each person sees the sections their roles (hq, warehouse) open.
│   └── editor/                  The editor on Supabase (one-app Phases 2 and 4): catalogEdit.js (Manage Items, Manage Vendors,
│                                Storage Areas and Shelf to Sheet over the catalog tables, gated against Items.gs / Vendors.gs /
│                                PickPath.gs) + host.js (runs the pages and Editor Home as static pages) + meImport.js
│                                (Import from MarginEdge: vendors, then items, then one logged save). host.js also answers Order
│                                History, the Par Review flags (OrderMath.gs, copied in as orderMath.js) and the Health check
│                                (catalogEdit.js getStoreHealthReport, shown as the Overview's rows through healthRows) from
│                                Supabase. Items.html, Vendors.html, Areas.html, ShelfToSheet.html, Overview.html and Changes.html
│                                are pages only the app has (Manage Items since the 2026-10-20 redesign, with its bulk bar; Vendors
│                                since 2026-11-01, with each vendor's contact; Storage areas and Shelf to Sheet since 2026-11-11,
│                                Shelf to Sheet with drag; the Manage home, with the Health check in its Needs attention since
│                                2026-11-11; the change log). The Apps Script ManageItems, ManageVendors, StorageAreas,
│                                ReorderPickPath and HealthCheck pages run nowhere since step 5 (2026-11-20). On a computer every page runs
│                                inside the app, in a frame beside its sidebar (?embed=1, spec U2). build.py publishes it at
│                                <slug>/editor/ for a store marked "editor": "supabase" (every store), and --preview for a test store.
├── apps-script/                 THE RETIRED PER-SHEET BACKEND, a build source: build.py reads OrderMath, Concepts, RecapEmail, Sync and the editor pages.
│   ├── README.md                What the folder is still for.
│   ├── MOGApi.gs                Core API surface for PWA ↔ Sheet (doGet/doPost, api_* fns, page routing).
│   ├── Core.gs                  Global constants, generic helpers, menu/onOpen/onEdit/triggers, order-cycle date helpers.
│   ├── Vendors.gs               Vendor add/import/remove/recalibrate, cadence, templates, H2 formula.
│   ├── Items.gs                 Manage Items CRUD + active-vendor switch.
│   ├── PickPath.gs              Storage areas + reorder pick path (+ purge core).
│   ├── ResetLog.gs              Reset / order-log snapshot / daily recap.
│   ├── History.gs               Order history modal + par-review flags.
│   ├── Dashboard.gs             HOME dashboard builder (its theme from Concepts.gs).
│   ├── Concepts.gs              CONCEPT_THEMES and conceptTheme_ (moved out of Dashboard.gs 2026-11-11). Pure: Supabase's nightly close runs it too.
│   ├── Editor.gs                KM web editor: doGet page routing, PIN gate/token, webedit_call dispatch, per-tool web renderers.
│   ├── Health.gs                Store Health Check — read-only diagnostic (getStoreHealthReport) + web fixes (runHealthFix).
│   ├── Recap.gs                 Daily recap email (send + the once-per-cycle flag, shared with Supabase since v23) + recipients list in SETUP AB-AE.
│   ├── RecapEmail.gs            The recap email's subject, text and HTML (moved out of Recap.gs 2026-11-11). Pure: Supabase's nightly close runs it too.
│   ├── Admin.gs                 Run-once admin/config fns (setupMobileApi_ via the Sheet menu, PINs, concept) + editor-run test fns (split from MOGApi.gs 2026-07-24).
│   ├── OrderMath.gs             The order math + the PWA's two payload builders. Pure functions, run VERBATIM by the PWA too (gated by tests/).
│   ├── Sync.gs                  Supabase sync: catalog/PIN push, the Move this store to Supabase menu item, nightly 3:30 AM run (retires itself once the store's
│                                close_direct is on, v23), cycle close in Supabase, parity + timing tests.
│   ├── DbApi.gs                 /exec's count path for a store that counts in Supabase (same answers as the Sheet handlers, no Sheet I/O).
│   ├── AdminReset.html          Admin reset modal.
│   ├── ManageItems.html         Item editor modal (Sheet dialog + /exec web; the app uses template/editor/Items.html).
│   ├── ManageVendors.html       Vendor editor modal (dual-host).
│   ├── OrderHistory.html        Past orders modal (dual-host, read-only).
│   ├── ReorderPickPath.html     Shelf-to-Sheet / reorder pick-path modal (Sheet dialog + /exec; the app uses template/editor/ShelfToSheet.html).
│   ├── StorageAreas.html        Storage area config modal (Sheet dialog + /exec; the app uses template/editor/Areas.html).
│   ├── HealthCheck.html         Store Health Check modal (Sheet dialog + ?page=healthcheck; in the app it's the Overview's rows).
│   ├── Setup.html               First-run store-setup wizard (?page=setup).
│   ├── EditorShell.html         Shared web-editor chrome (band, breadcrumb, PIN gate, tour engine, mge* helpers).
│   ├── EditorHome.html          Web-editor home dashboard (tool tiles).
│   ├── Styles.html              Shared modal design tokens + universal chrome (via include()).
│   └── appsscript.json          Manifest (timezone, OAuth scopes, webapp config). The folder is a build source since step 5: nothing deploys it.
├── mail-relay/                  THE MAIL RELAY (one standalone Apps Script, bound to no Sheet, owned by Sebastian): sends Supabase's
│                                nightly recap with MailApp (Relay.gs doPost, checked by the secret MOG_RELAY_SECRET; setupRelay makes it).
│                                appsscript.json (send email only), relay-target.json (scriptId, deploymentId), .claspignore.
│                                Deployed with python deploy.py --relay, never with the stores. Gate: tests/mail_relay.test.js.
├── supabase/                    SUPABASE LAYER (every store runs on it — see docs/MOG_SupabaseMigration.md).
│   ├── schema.sql               Private `mog` schema + the public mog_* functions (the only way in).
│   ├── schema_v2.sql            Order log + one-transaction cycle close + sync-key snapshot/override calls (run after schema.sql).
│   ├── schema_v3.sql            The per-store phone_direct switch (step 5) on the five PWA functions (run after v2).
│   ├── schema_v4.sql            Step 6 part 1: catalog tables (vendors/areas/items/pick_rows), the SQL catalog builder, the seed, editor_direct (run after v3).
│   ├── schema_v5.sql            Live counting (one-app Phase 1): presence, the store's name list, who saved each count, mog_snapshot2 / mog_save_counts2 (run after v4).
│   ├── schema_v6.sql            The editor writes the catalog (one-app Phase 2): change log, mog_editor_login/_get/_apply/_undo, D23 (run after v5).
│   ├── schema_v7.sql            Phone quick edits (one-app Phase 3): "just today" par/add in mog.quick_edits + the snapshot, mog_set_par, review list (run after v6).
│   ├── schema_v8.sql            One-app Phase 4: the area rename step for the editor's saves and Undo, mog_sync_switch_editor (run after v7).
│   ├── schema_v9.sql            Phase 4's rest: the order log read (mog_history) + the switch's LOG_ORDERS copy, recipients, People (rename/remove), the Health status (run after v8).
│   ├── schema_v10.sql           Vendor contacts: mog.vendors.contact, saved through mog_editor_apply, phones get vendorContacts in the catalog (run after v9).
│   ├── schema_v11.sql           HQ control: HQ people (invite, own passphrase and lockout), remembered vendor names, mog_hq_data / mog_hq_apply (all stores or none) (run after v10).
│   ├── schema_v12.sql           Concept library: mog.stores.side (from the location), mog.libraries / library_items / library_log, mog_hq_apply with libraries (run after v11).
│   ├── schema_v13.sql           Happy Supply W1: HQ roles (hq, warehouse), the warehouse tables (stock never below 0, every move kept), mog_wh_* (run after v12).
│   ├── schema_v14.sql           LTOs: mog.ltos / lto_stores, an item's lto (part of its row), mog_hq_apply's fifth argument (send, more, end, rollback, standard) (run after v13).
│   ├── schema_v15.sql           A vendor renamed at a store: the editor's rename step takes vendors (items, lists, counts, today's edits, HQ's names follow) (run after v14).
│   ├── schema_v16.sql           Happy Supply W2a, store orders: mog.items.wh_product (an item's product link, in its row), mog.wh_orders / wh_order_lines (HS-0001), mog_wh_send / mog_wh_received (phone), mog_wh_ship / mog_wh_order_cancel (warehouse), happySupply in the 10-second read (run after v15).
│   ├── schema_v17.sql           Happy Supply W2b, HEH's stock held at Elpis: a location held by a vendor (held_by), a product's via, the 3:30 AM close recording each store's Elpis delivery (EL-0001, guarded), Mark received at the store or by HQ (mog_wh_held_receive) dropping the stock, a receipt beyond the records logged as a count (run after v16).
│   ├── schema_v18.sql           HQ remembers a device: mog_hq_remember (30 days from each open, the sign-in's "Remember this device" box) and mog_hq_signout (Sign out ends the sign-in on the server) (run after v17).
│   ├── schema_v19.sql           Elpis on one page: mog.wh_products.concept (the concept whose stores carry a held product), saved by mog_wh_save, read in mog_wh_data (run after v18).
│   ├── schema_v20.sql           HEH's stock at three places (W2c): a place's kind (held_store, count_how), mog.wh_product_places (an item's places and low points), a Happy Supply line into a place (to_location), the close and the phone by place, mog_wh_taken (run after v19).
│   ├── schema_v21.sql           Routes: mog.items.wh_place and wh_vendor (a store item's place and the vendor it's ordered under, on its row), every stock reader by route (the close, the phone, Send), routes in mog_wh_data; via, par and stores unread, dropped in v24 (run after v20).
│   ├── schema_v22.sql           An inactive HQ item or a closed place stops its routes: the close's step, the phone's read and Send skip them (no table change) (run after v21).
│   ├── schema_v23.sql           Sheet retirement step 2: mog.stores.close_direct, the once-per-cycle recap flag in mog.store_state, mog.night_log, mog.close_cycle
│                                (v17's close without the key), the nightly function's mog.night_* SQL, mog_sync_night / mog_sync_set_recap_sent (run after v22).
│   ├── schema_v24.sql           The backup watchdog (mog.backup_heartbeats, mog.backup_watch, mog.backup_*; night_due names its alert) and the drop of
│                                mog.wh_products.via, par and stores, copied first to mog.wh_products_retired (run after v23).
│   ├── schema_v25.sql           The nightly close is due from midnight, not 3:30 AM (mog.night_due; Sheet retirement step 3, run after v24).
│   ├── schema_v26.sql           HQ → Stores (Sheet retirement step 4): mog_hq_stores (a new store in one transaction, a store's PIN,
│                                the one manager PIN), mog.manager_pin and its lock trigger, mog_sync_set_pins refused once Supabase
│                                closes the store (PINS_IN_HQ), mog_hq_data's store fields (run after v25).
│   ├── schema_v27.sql           Apps Script's close and recap flag refused once Supabase closes the store: mog_sync_close_cycle and
│                                mog_sync_set_recap_sent answer CLOSE_DIRECT while close_direct is on (Sheet retirement step 5, item 1; run after v26).
│   ├── schema_v28.sql           MarginEdge invoices for Order history's Invoices: mog.me_invoices (Grok Bot's, by MarginEdge orderId),
│                                mog.me_units, mog.me_vendor_aliases, mog.me_intake (the key's hash); mog_invoices_put (Grok Bot, its key)
│                                and mog_invoices (each vendor order matched to a scanned invoice; the store's token). Run after v27.
│   ├── schema_v29.sql           A vendor's MarginEdge name (mog.vendors.me_name, meName in the editor's rows), set per store on the
│                                Vendors page; mog_invoices matches an order on it too. Run after v28.
│   ├── schema_v30.sql           The 19 retired mog_sync_* functions closed to the public key (audit #57); no new function.
│                                Run after v29 (connector-safe: no delete).
│   ├── schema_v31.sql           The maintainer's alert (audit #38): mog.night_alerts; mog.night_problems (a close still due an hour
│                                after the store's midnight, a recap that gave up), night_alert_status / _claim / _done; night_due's
│                                'alert' step. Mailed by the close to mog.backup_watch.alert_to. Run after v30 (connector-safe: no delete).
│   ├── schema_v32.sql           Audit #39, #59, #60, #61: a recap that missed someone tried again (night_recap_done); mog_recipients_save2
│                                (CONFLICT on a list changed elsewhere); count saves only the store's days, items and 0-100000 (upsert_counts);
│                                checks on mog.items' par and text lengths. Run after v31 (connector-safe: no delete).
│   ├── schema_v33.sql           Weekly unscanned-invoices email (Sunday 8:00 AM New York, active GMs) and the invoice match
│                                dated after the order (mog.me_matched_orders, mog.unscanned_claim / _done / _test_data; night_due's
│                                'unscanned' step). Run after v32 (connector-safe: no delete).
│   ├── schema_v34.sql           Store Reports reads closed order lines: mog.sr_stores (the ten stores to rp_ross / rp_tys / rp_fc /
│                                tny_tys / tny_rockville, boh or foh; leidtyson left out), mog.sr_read (the read key's hash),
│                                mog.sr_read_new_key, mog_orders_export (read-only; qty from the order log; scanned from
│                                mog.me_matched_orders). Run after v33 (connector-safe: no delete).
│   ├── schema_v35.sql           A removed MarginEdge invoice is a third state: deleted_at / deleted_reason / deleted_source /
│                                missing_count on mog.me_invoices; mog_invoices_deleted (a removal notice) and mog_invoices_sweep
│                                (absent from two syncs); me_matched_orders, mog_invoices, unscanned_missing and mog_orders_export
│                                count it apart from scanned. Run after v34 (connector-safe: no delete).
│   ├── schema_v36.sql           The all-stores read matches one MarginEdge location at a time, on that location's own
│                                picked cycles (mog.sr_picked_cycles; order_log_qty_cycles_idx). Keeps v35's meDeleted.
│                                Run after v35 (connector-safe: no delete).
│   ├── schema_v37.sql           mog_orders_export sends each line's MarginEdge invoice (meInvoice: number, date, status)
│                                and a linked store's meAsOf, each only where it has a value. Run after v36 (connector-safe:
│                                no delete).
│   ├── schema_v38.sql           Store Reports' sign-in: mog.sr_signin (its own key's hash; mog.sr_signin_new_key, SQL Editor
│                                only), mog.sr_signins (each one-time code's hash, store, name, 60 seconds, when used),
│                                mog_sr_signin_new (Store Reports' server: a code) and mog_sr_signin (the app: the code for a
│                                store-PIN session, plus srName). Run after v37 (connector-safe: no delete, truncate or drop).
│   ├── schema_v39.sql           HQ → Stores deletes a test store: mog.store_rows, mog.store_retire, mog.stores_retired (each
│                                deleted store's record; New store refuses its address for good), mog_hq_stores 'retirePreview' and
│                                'retire'. Run after v38.
│   ├── schema_v40.sql           HQ → Stores → Edit store: mog.store_edit (a store's site, code, delivery address and test
│                                tick; the name made as New store makes it) behind mog_hq_stores' 'edit' action;
│                                mog.stores.edited_at and edited_by, which mog_hq_data returns. Run after v39 (connector-safe: nothing in it removes a row).
│   ├── schema_v41.sql           One guide per location: mog.store_sibling (a place's BOH and FOH), mog.vendors_today,
│                                mog.sibling_json; mog_login and mog_editor_login take the other side's store PIN, and
│                                mog_login's answer names the other side. Run after v40 (no table or row changes).
│   ├── schema_v42.sql           Audit #106, #108, #109: Edit store can't make a store in use a test store; the Sunday
│                                invoices email's switch (mog.stores.unscanned_on), its wait for MarginEdge's feed
│                                (mog.unscanned_feed_stale) and its two alerts in mog.night_problems. Run after v41 (no row changes).
│   ├── schema_v43.sql           Audit #110: mog_invoices_sweep counts an invoice's absence once a day (mog.me_invoices.missed_on)
│                                and refuses a list missing over a tenth of the invoices. Run after v42 (no row changes).
│   ├── schema_v44.sql           Audit #112 to #114, #119, #125, #129, #130: no save or Undo leaves an item on the list of a vendor it
│                                doesn't have (mog.pick_rows_astray); a PIN change signs out both sides; Edit store keeps what's left out
│                                and names a pair that ended or started; an impossible count is skipped. Run after v43, once app v0.48.0 is at every store (no row changes).
│   ├── schema_v45.sql           HQ audit P0: setting up stores from a library refuses an older version of it and a store of another side or concept (mog_hq_apply, one function now, gains p_library), and HQ reads what each store deleted (mog_hq_data's dropped)
│   ├── schema_v46.sql           HQ audit P1: a renamed library item stays the same item (mog.library_items' id and was, worked out in mog.library_put), and HQ reads a library's saves (mog_hq_library_log)
│   ├── schema_v47.sql           HQ audit P1: an HQ vendor name is renamed, merged or removed in one save (mog_hq_apply's LTO action `vendor`), and a store's own vendor rename keeps HQ's remembered name in step (mog.hq_links_follow); a store is archived and brought back (mog.store_archive, mog.store_unarchive) and Edit store takes its time zone; an LTO is edited or archived (LTO actions `edit`, `archive`, `unarchive`)
│   ├── schema_v48.sql           Audit #166: a count for a vendor's old name goes under its name of now (mog.vendor_now, from the renames and removals in mog.change_log), and the 10-second read tells the phone when its open list's vendor was renamed or removed
│   ├── me_units.sql             Run once after v28: which stores each MarginEdge location covers (BOH and FOH share one).
│   ├── night_schedule.sql       Run once after v23 (again after v24, v31 and v33): pg_cron + pg_net, the Vault secret, mog.night_tick every 15 minutes,
│                                mog.night_test (a test email), mog.backup_watch_test (the watchdog's test email), mog.night_alert_test (v31's alert),
│                                mog.unscanned_test (v33: one store's weekly unscanned-invoices email to one address).
│   ├── functions/close/         The Edge Function `close` (index.ts: the secret, the database, the mail relay's address; core.mjs: the close, the recap, the shadow, relayMailer;
│                                shared.mjs: OrderMath.gs + Concepts.gs + RecapEmail.gs, GENERATED by build.py). Deployed through the connector (skill mog-deploy-workflow).
│   ├── phones_direct.sql        Turns phone_direct on for every moved store (Move does it itself since 2026-10-17; this is the fallback).
│   ├── backup_role.sql          The nightly backup's read-only login, mog_backup (pasted by a maintainer in the SQL Editor: it shows the
│                                new password once, for the private repo SebHEH/mog-backup's secret). Re-running rotates the password.
│   └── tests/                   smoke.sql and smoke_vN.sql (logic, run in the SQL Editor or the connector; v25 on rolls itself back) + check_api.sh (public-key lockout)
│                                + plants_vN.json (a version's planted defects, for the skill's plant.py)
│                                + test_store_elpis.sql (SQL Editor: two nights' held-place deliveries on a test store: make one in HQ first and put its slug in)
│                                + run_pglite.mjs (every schema and smoke file in PGlite; CI runs it)
│                                + backup_role_pglite.mjs (backup_role.sql as a non-superuser like Supabase's postgres; CI runs it)
│                                + night_schedule_pglite.mjs (night_schedule.sql with stand-ins for Vault, pg_net, pg_cron; CI runs it)
│                                + night_shadow_check.sql (reads only: the last three days' closes and recaps; its other half compares shadows, which ended 2026-11-15).
├── tests/                       Node gates that run the real .gs code: `node tests/run_all.js`. Tests live here, never under apps-script/.
│                                preview_server.js (not a gate): the built app, editor and HQ against the fake Supabase (preview_start "mog-preview").
│                                store_ns.test.js: each store's storage key (stores.json ns, build.py's LEGACY_NS) equals what app v0.34.1 took from its old /exec address.
├── docs/
│   ├── MOG_CurrentState.md      Running snapshot — what's in flight, invariants, recent changes.
│   ├── MOG_ProjectNotes.md      Project facts and gotchas (moved from Claude's per-computer memory, 2026-10-29).
│   ├── MOG_SupabaseMigration.md Design record for the count-path move to Supabase (decisions, ownership, rollout).
│   ├── MOG_OneApp_Spec.md       Agreed spec: the ordering app and the editor become one app per store (decisions A1-A7, P1-P4, phases).
│   ├── MOG_Warehouse_Spec.md    Agreed spec (2026-11-01): the warehouse (Happy Supply), the concept library, stores without a Sheet, and their build order.
│   ├── MOG_LTO_Spec.md          Agreed spec (2026-11-02): LTOs as records in HQ (End, Roll back, Make it standard; schema v14, HQ side built) and new LTO items at the top of a store's Items page (built 2026-11-02).
│   ├── MOG_SheetRetirement_Spec.md  Agreed spec: the stores' Sheets retired, in five steps (finished 2026-11-20).
│   ├── MOG_LogicBlueprint.md    The business rules the owner confirmed (answers: MOG_Blueprint_Questionnaire.md). The .html is GENERATED from it.
│   ├── MOG_OrderingApp_KM_Brief.md  What the app does for a KM, written from the code.
│   ├── MOG_AuditMap.md          When each area was last audited; the findings are in MOG_Audit_<date>.md.
│   ├── MOG_CurrentState_Archive.md and archive/   What CurrentState and CLAUDE.md no longer hold.
│   └── MOG_SessionHandoff_*.md  Per-session handoffs (CLAUDE.md @-imports the newest).
├── .claude/
│   └── skills/                  Repo-specific skills.
├── _preview/                    GENERATED, git-ignored: build.py --preview output (app + editor) for Supabase test stores (rprfotest).
└── hq/ and one folder per store GENERATED by build.py: do not edit.
```
