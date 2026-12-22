# MOG — Current Project State

The running snapshot of where this codebase is *right now*. `CLAUDE.md` @-imports it, so every session starts with it. It stays short on purpose: the history lives in the dated handoffs (`docs/MOG_SessionHandoff_*.md`), and everything this file held before 2026-10-20 is unchanged in [docs/MOG_CurrentState_Archive.md](MOG_CurrentState_Archive.md), which is not auto-loaded.

If this doc and `CLAUDE.md` conflict on a fact, `CLAUDE.md` wins for structure and invariants; this doc wins for what's in flight.

---

## Pinned focus

**Every store runs on Supabase and one app (as of 2026-10-20).**

- **One guide per location, BOH | FOH inside it (2026-12-21; Blueprint R15d).** Sebastian's picks: keep each side a store of its own (Webstaurant BOH and FOH run on different days at all three Roll Play stores, read live), one PIN opens both, a recap per side, switch option A from the mockups (https://claude.ai/artifact/6CU5jzp6emC6Y2Q5sqVriC). Built:
  - [supabase/schema_v41.sql](../supabase/schema_v41.sql): `mog.store_sibling` (same concept, place and test tick, the other side, one match each way), `mog_login` and `mog_editor_login` take the other side's store PIN, `mog_login`'s answer carries `sibling: {slug, side, vendorsToday}`. PGlite: smoke_v41 15/15, 8 planted defects caught. **Live 2026-12-21** through the connector on Sebastian's go (the first send timed out on the connector's unanswered confirmation and ran nothing; the retry, approved, ran): smoke_v41 15/15 PASS live, `check_api.sh` 214/214. Read live: all five two-sided locations pair, Lei'd Poke Tysons FOH has none.
  - App v0.44.0 / store cache v90: the switch under the location on Today (in the sidebar on a computer), the PIN and the "Who's counting?" name carried to the other side's page. Gate `side_switch` (8 controls).
  - The hub (cache v14): a place with both sides opens the side this phone used last, else BOH. **Ships with the fan-out only**: before every store has the switch it would leave FOH unreachable from the hub.
  - Canary: the Rosslyn pair, rpr and rprfo (Sebastian's pick, so the switch works both ways). rpr also gets app v0.42 and v0.43, which only rprfo had; the fan-out ships them to the other eight stores too.
  - Canary checked by Sebastian (2026-12-21: the switch shows, BOH opens with no PIN). Fan-out: every store at v0.44.0 / cache v90 (the other eight also get v0.42 and v0.43), with the hub (cache v14, gate `hub_side`).
  - Fan-out live 2026-12-21 (`5397a65`): every store and the hub served it, CI green, boot checks clean (rpt, tnytf, leidtysonsf, the hub).
  - App v0.44.1 / cache v91 (Sebastian's pick): switching sides keeps the page you're on (a Manage page, Order history, Settings), from the address the app already reopens; anything else in the address stays behind. Gate `side_switch` +2 controls. Canary rpr and rprfo `c8ceb6f`, checked by Sebastian on a computer; then every store (`b34b8dd`, live, CI green).
- **UI pass from Grok Bot's notes (2026-12-21; app v0.45.0 / store cache v92; mockups on the same canvas, row 2).** Sebastian's picks: count bar A, check-ins A, the rest as drawn; the ORDER column keeps its dash (it means "not counted"; the KM brief's DO NOT SKIP rule relies on it). Built by two helpers, checked here (61 gates; a local-preview render at phone and computer size, no page errors):
  - store app: a sticky bar on the count screen ("n of total counted", Save for later, Review order); one summary line for open check-ins with Show; Exit manager asks first; Counting as with no name says "No name yet" with Pick your name; vendor cards carry a real button (keyboard, screen reader); the PIN screen's "Store PIN" label and a wrong PIN clears; cutoff chips at 4.5:1; a save pulse, sliding indicators, skeleton rows; gate `ui_pass` (21 controls);
  - Manage → Items: Delete item in its own section below Save; Clear filters on no results; pill counts that match the filters; a banner on Inactive. HQ: passphrase Show/Hide and "Forgot it? Ask an HQ admin." (HQ has no in-app re-invite). Gate `items_hq_ui` (16 controls).
  - Canary rpr, rprfo and HQ (`2ba8f37`), checked by Sebastian 2026-12-21; then every store (`64b6221`, live, CI green, five stores boot-checked).
  - Noticed, not changed: Rosslyn BOH has 6 open check-ins (EL-0023 to EL-0037, Transfer (Tysons), Dec 9 to 20) nobody checked in (69 cases of shrimp; the store checks in by batch, last on 12-07: left to them, Sebastian 2026-12-21); HQ's invite help names two people.

- **Sign-in page in the hub's look (2026-12-21; app v0.46.0 / store cache v93; mockups on the same canvas, row 3, Sebastian's pick B).** One page on phones and computers: the logo, the place alone ("ROSSLYN Order Guide", no BOH / FOH, since one PIN opens both), a white card with the PIN. Back replaces "Wrong store? Switch"; the refresh button at the top replaces "Reload the app". The computer's green brand panel is gone.
  - Fixed with it: after Sign out the Sign in button stayed disabled (a tap did nothing, only Enter worked). In every version before this one.
  - Gate `ui_pass` +2 controls (23); 61 gates; rendered at four stores' brands, phone and computer, English and Spanish.
  - Canary rpr and rprfo (`ec9ad00`), checked by Sebastian 2026-12-21; then every store.

- **TnY Rockville's 68 items on both sides: waiting for Sebastian's picks** (2026-12-21; pick sheet https://claude.ai/artifact/TeScSgERAirnivhYne6jEE, answers in its `answers` collection). Read live: FOH (`tnyrf`) has never been counted and BOH (`tnyr`) on 2 days only, so nothing has been ordered twice. TnY Tysons FOH carries 51 of them, Tysons BOH 4. The side not picked goes Inactive in Manage → Items. Fix before Rockville FOH's first count: seven FOH pars look like bags or bottles against a case pack (Tea Black, Golden Milk, Jasmine, Oolong and Creamer Non Dairy 40, Tea Thai 52, Monin White Peach 14; Tysons FOH has 1 to 3), and FOH has no order days for Fun Tea, Eco-Prima, Top Enterprise or Capital Seaboard.

- **Schemas v33 to v37 are live.** Donny pasted [schema_v35.sql](../supabase/schema_v35.sql), [schema_v36.sql](../supabase/schema_v36.sql) and [schema_v37.sql](../supabase/schema_v37.sql) in the SQL Editor on 2026-12-09, in that order, every smoke test row PASS, then `check_api.sh` 197/197. v34 was live before that: Store Reports has read `mog_orders_export` with its read key since 2026-12-08. v33's SQL is in too, since v34 refuses to run without its `mog.me_matched_orders`. Store Reports' Orders screen now shows each order's MarginEdge invoice (v37) and a removed one (v35). The contract is in [docs/MOG_ProjectNotes.md](MOG_ProjectNotes.md) (Store Reports order export).

- **The Edge Function `close` is version 9** (2026-12-22, on Sebastian's yes; byte-identical to the repo, 401 without the secret; its first night is the 12-22 cycle). v33's Sunday unscanned-invoices email is ready and has never gone out: every store has a switch for it (`mog.stores.unscanned_on`, schema v42), **on at Rosslyn FOH (`rprfo`) only since 2026-12-22, on Sebastian's yes**, off at the other ten. First email: Sunday 12-27, 8 AM ET. Read `mog.unscanned_runs` and `mog.night_log` (step `unscanned`) after it, then ask him about the other nine linked stores. Undo: `update mog.stores set unscanned_on = false where slug = 'rprfo';`. **Turning one on writes to the GMs: only on his yes** (audit #107). v35's app is at every store since the 2026-12-21 fan-outs.

- **Schema v43 is live** ([supabase/schema_v43.sql](../supabase/schema_v43.sql), 2026-12-22 through the connector on Sebastian's go; smoke_v43 11/11 live, `check_api.sh` 215/215, 6 planted defects caught): MarginEdge's daily invoice list (`mog_invoices_sweep`) counts an absence once a day and is refused when it misses over a tenth of the invoices, so one bad scrape sent twice no longer marks good invoices as removed (audit #110).

- **Counts saved offline at one side go from the other side's page too** (audit #111; app v0.47.0 / store cache v94; Blueprint R14): a phone that counted BOH with no signal and switched to FOH sends BOH's queue once the signal is back, signed in with the PIN it holds, under BOH's name for that phone; Sign out counts both sides. Gates `side_switch` (15 controls), `signout_newday`. Canary: the Rosslyn pair, rpr and rprfo (`eeffbf4`), since it needs both sides on the new version; checked in Edge on those live pages with every Supabase call answered by `fake_supabase.js`. Then every store the same day, on Sebastian's pick, not seen on a real phone. **Left:** see it once on a phone (count at BOH in airplane mode, switch to FOH, signal back: "Offline counts from BOH synced").

- **Schema v42 is live** ([supabase/schema_v42.sql](../supabase/schema_v42.sql), 2026-12-22 through the connector; smoke_v42 23/23 live, `check_api.sh` 215/215): Edit store can't make a store in use a test store, so HQ can't delete a live one (audit #106); the Sunday invoices email's switch, its wait for MarginEdge's feed, and its two alerts (#108, #109).

- **Schema v40 is live (read 2026-12-22: `mog.store_edit` is in the database; who ran it and its smoke not recorded; no store edited yet): HQ → Stores → Edit store** (Donny, 2026-12-10; numbered v40 after main's v39, HQ deletes a test store, went live first; branch `donny/hq-edit-store`; first use: Lei'd Poke Tyson BOH (TEST), `leidtyson`). Each store's row in HQ → Stores gets **Edit**: its site (the place in its name), store code, delivery address and test tick, in one save (`mog_hq_stores` 'edit', `mog.store_edit`); the web address, concept, side, time zone and PINs stay (Donny's picks). Supabase takes it at once, the phones' catalog included; the store's page and the hub follow when Claude updates its `stores.json` entry ("Update <slug>", `mog-add-store`'s `validate.py update`). HQ only (`hq/`), no store app change. PGlite: smoke_v40 16/16, 13 planted defects caught; gate `hq_edit_store` (13 controls). The maintainer's steps (v39 is live):
  1. paste [supabase/schema_v40.sql](../supabase/schema_v40.sql) in the SQL Editor (nothing in it removes a row, so the connector can run it too);
  2. paste [supabase/tests/smoke_v40.sql](../supabase/tests/smoke_v40.sql): every row PASS (it rolls itself back);
  3. `bash supabase/tests/check_api.sh <project_url> <publishable_key>` ([supabase/tests/check_api.sh](../supabase/tests/check_api.sh));
  4. merge the pull request; then edit the store in HQ → Stores and tell Claude "Update <slug>" when the card asks.

  Until step 1, a save says "Edit store needs schema v40 in Supabase": nothing changes.

- **Schema v38: Store Reports' sign-in; its tables and key are in the live database** (read 2026-12-10: `mog.sr_signins` and `mog.sr_signin` with one key row; `check_api.sh` 207/207 the same day; who ran it and its smoke not recorded) (Donny, 2026-12-09; branch `donny/sr-signin`; Logic Blueprint R15; the contract in [docs/MOG_ProjectNotes.md](MOG_ProjectNotes.md), Store Reports sign-in). Store Reports' server asks `mog_sr_signin_new` for a one-time code with its own key, its button opens `<slug>/#sr=<code>`, and the app trades the code (`mog_sr_signin`) for the store session a PIN gives, counting under the name Store Reports sent. PGlite: smoke_v38 24/24, 17 planted defects caught; gate `sr_signin` (26 controls). The app (v0.43.0, store cache v89) is in this change for the canary `rprfo` only; the other nine stores follow once it's checked there. The maintainer's steps, in order:
  1. paste [supabase/schema_v38.sql](../supabase/schema_v38.sql) in the SQL Editor (no `delete`, `truncate` or `drop` in it, so the connector can run it too);
  2. paste [supabase/tests/smoke_v38.sql](../supabase/tests/smoke_v38.sql): every row PASS (it rolls itself back, the key row included);
  3. `bash supabase/tests/check_api.sh <project_url> <publishable_key>` ([supabase/tests/check_api.sh](../supabase/tests/check_api.sh), both values from [apps-script/Sync.gs](../apps-script/Sync.gs));
  4. `select mog.sr_signin_new_key();` once, straight into Store Reports' editor tool `mogSetSignInKey()` in `Scripts/DataMog.gs`, never into a chat or the repo.

  Until step 1 both calls answer HTTP 404, and nothing at a store changes: no link carries a code yet.

- **Schema v39 is live: HQ deletes a test store** (run 2026-12-10 through the connector on Sebastian's go; smoke_v39 19/19 PASS live; `check_api.sh` 207/207; Sebastian's picks: delete for good, the web address retired for good, any `is_test` store; Blueprint R15c; `mog-add-store`, "Removing a test store"). HQ → Stores → Test stores → **Delete** shows what the store holds, takes its web address typed, and removes the store and every row that names it in one transaction (24 tables); a real store is refused in the SQL, and so is a store a Happy Supply place is held at. `mog.stores_retired` keeps each deleted store's name, maker, remover and counts, and New store refuses its address. PGlite: smoke_v39 19/19, 12 planted defects caught; gate `hq_stores` (+5 controls); `validate.py gone <slug>`. The HQ page is live (HQ only, no store canary). Live test stores today: `leidtyson` (made in HQ 11-16) and `rprfotest` (Sheet era: 71 items, 2 Elpis orders; no folder, not in `stores.json`). The steps, in order:
  1. ~~[supabase/schema_v39.sql](../supabase/schema_v39.sql)~~ done (the connector ran it, `delete` in its bodies and all);
  2. ~~[supabase/tests/smoke_v39.sql](../supabase/tests/smoke_v39.sql)~~ done, 19/19;
  3. ~~`check_api.sh`~~ done, 207/207;
  4. ~~HQ → Stores → Delete on `leidtyson` and `rprfotest`~~ done (read 2026-12-22: both in `mog.stores_retired`). `leidtyson`'s `stores.json` entry, folder and page removed the same day (audit #117).

- **Phones** count straight into Supabase (`phone_direct` on all 10 stores).
- **The catalog, order history, recipients and People** live in Supabase and are edited in the app on a computer (`editor_direct` on all 10).
- **The Sheets are retired** (Sheet retirement step 5, 2026-11-20): frozen in Drive, every store's web app and the template's archived, nothing deployed to them. Supabase closes every store just after midnight and sends the recap through the mail relay; the nightly off-site backup covers every table.
- **On a computer** the order guide and Manage share one sidebar; Manage pages run in a frame (`?embed=1`).
- **Versions (newest first):** app v0.43.0 / store cache v89 (Store Reports' sign-in with schema v38; on branch `donny/sr-signin` for the canary rprfo only, not live); app v0.42.0 / store cache v88 (a removed MarginEdge invoice, with schema v35; canary rprfo since pull request #17); app v0.41.0 / store cache v87, hub cache v12 (one EN/ES switch, a Manage page left behind Settings reloads in the new language; the worker caches the icon CSS and serves the cached app over a 404 or 500 mid-deploy; a snapshot read keeps counts this phone saved while it was out; Sign out forgets the Who's counting name, a PIN kept by another store is never tried; labels in Spanish; a favicon; audit #50 to #52, #54 to #56; canary rprfo `2b71e33`, the rest `76d9372`, 2026-12-02); Edge Function `close` version 8 (the backup alert's relay key by New York day, #41; the recap footer no longer mentions the reset, #42; `f1ec18d`, byte-identical, 401 without the secret); app v0.40.0 / store cache v86 (Recipients: a save over someone else's newer change answers CONFLICT and reloads; Remove takes off the row confirmed; audit #59, #49; canary rprfo `e2e3ae7`, the rest `8ac772e`, 2026-12-02); schema v32 (a recap that missed someone tried again (#39), `mog_recipients_save2` (#59), count saves bounded to the store's days, items and 0-100000 (#60), checks on `mog.items` (#61); live 2026-12-02 through the connector, smoke_v32 21/21, probe 181/181); app v0.39.0 / store cache v85 (the offline queue keeps counts in order and sets a refused list aside, #45, #46; the phone's own day, not UTC, #48; canary rprfo `73a2606`, the rest `e05294d`); schema v31 and Edge Function `close` version 7 (an email to the backup watch's address when a store's close is still due at 1 AM store time or a recap gave up after 3 tries, audit #38; `fd54825`, 2026-12-02; v31 through the connector, smoke_v31 22/22, probe 178/178; the close byte-identical to the commit, 401 without the secret); Edge Function `close` version 6 (the relay call gives up after 20 s, audit #40; `2e51662`, 2026-12-02); app v0.38.0 / store cache v84 (Sign out keeps unsent counts and drops the manager PIN and the Manage session; Today takes a new day; audit #43, #47, #44; canary rprfo `723e328`, the rest `2e9d626`, 2026-12-02); schema v30 (the 19 retired `mog_sync_*` functions closed to the public key, audit #57; live 2026-12-02 through the connector, smoke_v30 6/6, probe 173/173); app v0.37.0 / store cache v83 (backup items on the count screen with Order here, not in "+ Add an item"; canary rprfo `f055d64`, the rest `f65fb55`, 2026-12-02; below); schema v29 (a vendor's MarginEdge name on the Vendors page, for Invoices; live 2026-12-01, smoke_v29 20/20, probe 170/170; the field at canary rprfo `5ca54ad` (pull request #10, checked live), the rest `059edbd` (pull request #11); editor pages only, so no app version or cache change; below); schema v28 (live 2026-12-01, smoke_v28 31/31, probe 169/169) and app v0.36.0 / store cache v82 (Order history's Invoices: canary rprfo `c5be909`, pull request #8, checked live; the rest `bf6fb1b`, pull request #9; below); app v0.35.2 / store cache v81 (Today fetches fresh after a Manage page; canary rprfo `3a805d9`, the rest `d9665df`, 2026-11-20); app v0.35.1 / store cache v80 (no `/exec` address in any page: `__MOG_API_URL__` and `stores.json`'s `deployment` gone, the phones' storage keys frozen in `build.py`'s `LEGACY_NS`; step 5 items 3 to 6; canary rprfo `95eac35`, the rest `c020015`, 2026-11-20); app v0.35.0 / store cache v79 (no `/exec`: every call to Supabase, Supabase unreachable is offline, no PIN sent before sign-in; storage keys from `stores.json` `ns`, unchanged on every phone; Sheet retirement step 5 item 2; all 10 stores 2026-11-15 evening, `67232ca` canary, `f0c7882`); schema v27 (Apps Script's close and recap flag refused while `close_direct` is on, Sheet retirement step 5 item 1; live 2026-11-15 about 9:15 PM ET, smoke_v27 14/14, probe 160/160); schema v26 (HQ → Stores: New store, PINs in HQ, one manager PIN; live 2026-11-15 about 9 PM ET, smoke_v26 30/30); app v0.34.1 / store cache v78 (a store with no `/exec`: its own storage keys, no `/exec` fallback; no change for the 10 stores; all 10 on 2026-11-15); app v0.34.0 / store cache v77 (Sheet retirement step 3: no phone reset, no Daily summary; all 10 stores 2026-11-15); schema v25 (the nightly close from midnight, not 3:30 AM: live 2026-11-15 about 2:45 PM ET, smoke_v25 11/11, probe 149/149); schema v24 (the backup watchdog and the via/par/stores drop: live 2026-11-12, smoke_v24 28/28, probe 149/149, below); app v0.33.0 / store cache v76 (Manage finished, live on all 10 stores 2026-11-11, 41 gates since v24); schema v23 (live 2026-11-11, see Sheet retirement step 2 below); v22 (live 2026-11-06), v21 (routes, live 2026-11-05, store cache v74). Every older version with its smoke and probe counts: `docs/archive/MOG_CurrentState_history_2026_11_12.md`.
- **New stores** follow `mog-add-store`: four steps, no Sheet (HQ → Stores → New store, then "Publish <slug>"), once schema v26 runs. PINs are set in HQ → Stores; the manager PIN is one code for every store.
- **The three stores that moved empty:**
  - Rockville BOH (`tnyr`) and FOH (`tnyrf`): their KMs set them up themselves from the Overview checklist. Both import from the same Rockville MarginEdge file, each ticking only its own items; nothing stops an item landing in both.
  - Tysons BOH (`tnyt`): its KMs have been setting it up since 10-26 (208 items on 11-01). It seeds the Teas'n You BOH library.
- **The first all-Supabase night (10-19 → 10-20) was clean:**
  - all 10 stores closed between 3:23 and 3:38 AM;
  - rpr and rprfo had orders, and their recaps went to their Supabase recipients;
  - the other stores had nothing ordered, so no email (by design).

**2026-12-02 (evening): Order history gaps checked; nothing lost on the server** (Sebastian asked whether orders or items go missing).
- **Measured, cycles 11-16 to 12-01, every store:** every close ran ok; each day's Order history lines equal the lines its close logged, and every line came from a saved count (a counted item with no line was at par); no count was saved after its day closed (the one server-side way a count misses its order).
- **The gaps are days with no saved count at all:** Teas'n You Tysons BOH (`tnyt`) has no count in 45 days although its store PIN signed in at 12:34, 3:21 and 3:45 PM on 12-02 and Top Enterprise (11 items) is a Wednesday vendor; TnY Tysons FOH (`tnytf`) none since 11-15 (only manager sign-ins since); RP Tysons FOH (`rptfo`) and TnY Rockville FOH (`tnyrf`) none; Rockville BOH (`tnyr`) 1 on 11-17; Founders FOH (`rpfrf`) 1 day (12-01).
- **What the server can't see:** counts typed offline that never arrived (#43, Sign out wiping them, fixed in v0.38.0; #46 and #45, the offline queue, next).

**2026-12-02: backup items on the count screen, not in "+ Add an item"** (app v0.37.0 / store cache v83; Blueprint R35; KM brief).
- **Why:** a backup's items hid inside "+ Add an item" whenever their main vendor was ordered too. Rosslyn BOH's B&T list carries 36 Chef Center items and showed 1 row on Wed, Fri and Sun.
- **Decided (Sebastian, from mockups https://claude.ai/artifact/5ciHTQXgZDT6aK3YyZWa5G):** option A, a box per main vendor at the bottom of the list ("Usually from Chef Center · 36") with **Order here** on each row: the item moves up with a "Backup today" badge and is ordered from this vendor; one already counted on another list shows that count instead. Not count boxes (whichever list counted first would take the order) and not a banner. A main vendor's day off is left as it is (no badge). "+ Add an item" offers only items the vendor doesn't carry.
- **Built:** `listSplit_` returns the hidden backups and the badge rows, `backupSectionHtml_`, `bkSig_` (live redraw), the add sheet without backups; gate `count_lists` with 8 new controls (28). Checked in the preview (English and Spanish) and Edge.
- **Live:** canary rprfo `f055d64` (CI green, boots to the PIN screen with no calls), then the other nine stores and `leidtyson` `f65fb55`.
- **Left:** see it on a real phone. rprfo's Transfer list shows its 5 Elpis Wholesale backups in the section on Wednesdays and Fridays (both vendors ordered).

**2026-12-01 (later): a vendor's MarginEdge name live; each store fills in its own** (Donny's session; `docs/MOG_ProjectNotes.md`, "Invoices from MarginEdge").
- **What:** a "MarginEdge name" field under Name on the Vendors page's panel: the vendor's name on its MarginEdge invoices when it differs (Baldor → "Baldor Specialty Foods Inc."). Order history's Invoices matches an order on it as well as on the vendor's own name.
- **Decided (Donny):** on each store's own vendor, like its delivery days (saved with Save changes, logged in Changes, undoable); not shared across stores.
- **Built:** schema v29 (`mog.vendors.me_name`, `mog.vendor_me_name_clean`; `vendor_row_json`, `editor_fields_match`, `editor_apply_ops` and `mog_invoices` redefined), `template/editor/Vendors.html` and `catalogEdit.js`, gate `vendor_me_name` (14 controls), 45 gates. PGlite: smoke_v29 20/20, 10 planted defects caught.
- **Live (2026-12-01):** `schema_v29.sql` and `smoke_v29.sql` (20/20 PASS) pasted in the SQL Editor by Donny; `check_api.sh` 170/170.
- **Field live:** canary rprfo (`5ca54ad`, pull request #10; CI green; Donny signed in on a computer and saw it under Name), then the other nine stores and `leidtyson` (`059edbd`, pull request #11).
- **Left:** each store sets its vendors' MarginEdge names where MarginEdge spells them differently (Baldor → "Baldor Specialty Foods Inc."): Manage → Vendors → the vendor → MarginEdge name → Save changes.

**2026-12-01: Order history's Invoices live; it fills in once Grok Bot sends MarginEdge's invoices** (Donny's session; `docs/MOG_ProjectNotes.md`, "Invoices from MarginEdge").
- **What:** each vendor a store ordered from on a day is one expected invoice; it's scanned when MarginEdge has that vendor's invoice from the order day up to the next order from it. Shown as a 4th tab on Manage → Order history (computer) and as History → Invoices (phone).
- **Decided (Donny, all as recommended except the last):** matched per order; Grok Bot writes through a key-protected call; vendor names matched loosely plus an alias list; on the computer **and** the phone.
- **Built:** schema v28 (`mog.me_invoices`, `me_units`, `me_vendor_aliases`, `me_intake`; `mog_invoices_put`, `mog_invoices`), `supabase/me_units.sql`, app v0.36.0 / cache v82, gate `invoices` (12 controls). PGlite: smoke_v28 31/31, 13 planted defects caught. Checked in the preview at both widths and in Spanish.
- **Live (2026-12-01):** `schema_v28.sql`, `smoke_v28.sql` (31/31 PASS) and `me_units.sql` pasted in the SQL Editor by Donny; `check_api.sh` 169/169 (v28's two entry points answer; its tables and helpers stay closed).
- **App live:** v0.36.0 / cache v82 at the canary rprfo (`c5be909`, pull request #8; CI green; served with no errors before sign-in; Donny signed in and saw its orders on Invoices, none scanned yet), then the other nine stores and `leidtyson` (`bf6fb1b`, pull request #9).
- **Left, in order:** `select mog.me_intake_new_key();` in the SQL Editor, straight into Grok Bot's settings; Grok Bot's first scrape (the call in `docs/MOG_ProjectNotes.md`); then check a store's Invoices tab fills in. **By 2026-12-02 the key is set and 11,560 invoices from the 10 units are in** (read live); a store's Invoices tab not looked at yet.

**2026-11-20: Sheet retirement finished** (`docs/MOG_SheetRetirement_Spec.md`, "Step 5", items 3 to 6).
- **Checked first:** cycles 11-15 to 11-19 closed clean at all 10 stores and `leidtyson`, every recap that was due sent on the first try; the TEST trial (Step 4's item 2) done: `leidtyson` set up and counted by Grok Bot in a desktop browser, its first close logged 2 lines and sent the recap 1 of 1 (Sebastian saw it in his inbox, from `noreply@`: the relay's sender, seen at last), a PIN changed in HQ signed in, the manager PIN opened manager mode.
- **Archived (about 2:25 PM ET):** all 12 web-app deployments (the 10 stores', tnyt's older @81, the template's @72); every project lists only @HEAD and every old `/exec` address answers 404.
- **Retired in the repo:** `deploy.py`'s store targets (relay only), `.clasp-targets.json`, `editor_link.py`, `provision_stores.sql`, `__MOG_API_URL__` and `stores.json`'s `deployment`; seven obsolete skills; CLAUDE.md's layers, invariants and maintainer rules 4 to 6. App v0.35.1 / cache v80 at every store (`95eac35`, `c020015`). 42 gates.
- **Found in the trial, fixed the same day:** on a computer, a vendor or item added in Manage showed on Today only after a reload. Now opening a Manage page marks it, and the next Today load fetches the list again and drops the vendors' cached items (app v0.35.2 / cache v81, `3a805d9` canary, `d9665df`; gate `manage_today`). Checked live on `leidtyson` (Grok Bot, desktop browser): a new vendor showed on Today without a reload, and removing it worked. `run_all` now fails a gate that exits 0 without its "ALL PASS" line. 43 gates.

**2026-11-15 (evening): Sheet retirement step 5 decided; items 1 and 2 built** (`docs/MOG_SheetRetirement_Spec.md`, "Step 5").
- **Decided (all four as proposed):** v27 refuses Apps Script's close and recap flag; a fixed `ns` per store; archive all 10 store deployments once the nights and the TEST trial are clean; rollback is fix forward plus the nightly backup.
- **Live (about 9 to 9:20 PM ET):** schema v26 (pasted by Grok Bot; smoke_v26 30/30), schema v27 (`ea6d4d6`, connector; smoke_v27 14/14; probe 160/160), `ns` in `stores.json` (`4008355`), app v0.35.0 / cache v79 without `/exec` at all 10 stores (canary rprfo `67232ca`, signed in and a count saved in a desktop browser; fan-out `f0c7882`, CI green). Logic Blueprint R14, R15a (PINs in HQ, one manager PIN) and R15b (a store made in HQ).
- **2026-11-16 morning:** the manager PIN is set in HQ (one hash at every store). The TEST store `leidtyson` (Lei'd Poke Tyson BOH (TEST)) was made in HQ and published (`fd8b786`, no `/exec`, not on the hub); left: its items, a phone sign-in and count, its first close, and a PIN changed in HQ that works the next morning.
- **The first all-Supabase night (cycle 11-15) was clean** (read 8:46 AM ET on 11-16): all 10 stores closed just after midnight (`close` ok); rpr (70 lines) and rpfr (15) sent their recap on the first try, 2 of 2 recipients each, none failed; rpt (27) and tnytf (61) owed none (their Daily summaries had gone out at 1:43 and 1:47 PM); the other six ordered nothing. Each Sheet's 3:30 AM trigger retired itself between 3:23 and 3:37 AM (`sheet_trigger_off_at` at all 10). The recaps went through the mail relay, so they aren't in Sebastian's mailbox; the sender wasn't seen.

**2026-11-15 (later): Sheet retirement step 4 built; schema v26 waits to run** (`docs/MOG_SheetRetirement_Spec.md`, "Step 4").
- **Approved:** the walkthrough, then the mockups (https://claude.ai/artifact/665XFnU7VfRaKXntyXLtxu) with two changes: one manager PIN for every store and concept, locked; the New store form in the picked concept's colours and logo.
- **Live:** HQ → Stores and New store (`efcaf52`; the page says it needs v26 until it runs); app v0.34.1 / cache v78 at all 10 stores (`efcaf52` canary, `7535744`), no change for them; `build.py` takes a store with no `/exec` and `"test": true`; `mog-add-store` is four steps.
- **Not yet:** schema v26 (the connector hung on its `delete`s and ran nothing; pasted in the SQL Editor next), then smoke_v26 and the probe, then the TEST store trial.
- **The first all-Supabase night is still ahead:** the 11-15 cycle closes just after midnight on 11-16 (checked at 3:33 PM: all 10 due at 12:16 AM, nothing due before).

**2026-11-15: Supabase closes every store; the close at midnight; the phone stops closing; the Daily summary removed** (Sheet retirement steps 2 and 3, `docs/MOG_SheetRetirement_Spec.md`).
- **Checked first:** backups daily since 11-13; shadows matched at all 10 stores for cycles 11-11 to 11-13; rprfo's new Apps Script sent one recap per recipient.
- **Apps Script** to the other 10 targets (about 1:30 PM ET); **`close_direct` on** at rprfo (1:40 PM), then all nine others (1:55 PM, Sebastian's pick, no canary nights).
- **Schema v25** (2:45 PM): the close is due from midnight. **App v0.34.0** (rprfo `220d3d2`, then the other nine): no new-day reset, no Daily summary; the KM brief rewritten.
- **First all-Supabase night:** the 11-15 cycle, closed just after midnight on 11-16; a check is scheduled for 7:41 AM.
- **Rules changed:** cutovers run without a question (CLAUDE.md convention 2); smoke files roll themselves back (the connector's delete confirmation never shows, `mog-supabase-schema`).

**2026-11-10 → 11-12: the count screen's backups, Manage finished, Sheet retirement started** (`docs/MOG_SessionHandoff_2026_11_12.md`).
- **Count screen (app v0.32.0, `6d1c225`, all 10 stores):** an item whose main vendor isn't ordered today lists on its backups; once one list counts it, the others show it read-only at the bottom, "Counted on [vendor]'s list today" (Blueprint R35). Not seen on a real phone yet.
- **Manage finished (app v0.33.0, store cache v76, `ad95379` then `3e37d02`):** Storage areas and Shelf to Sheet are app pages; the Health check is the Overview's Needs attention rows, and its page is gone.
- **Daily inventory dropped:** counted on MarginEdge Spot sheets instead (Dropped, below).
- **Sheet retirement:** spec approved (`e322e65`); step 1 (backup) and step 2 (the close and recap in Supabase) below.

**2026-11-11 (later): Sheet retirement step 2 is built; v23, the function and the schedule are live, no store has switched** (the close and the recap email in Supabase; `docs/MOG_SheetRetirement_Spec.md`, "Step 2").
- **Live, on Sebastian's go:**
  - schema v23: smoke_v23 48/48, probe 142/142;
  - the Edge Function `close` (version 1, JWT check off): refuses a call without Vault's secret (401), and an authenticated run answered `{"ok":true,"ran":[]}`;
  - `night_schedule.sql`: `pg_cron` job `mog-night`, every 15 minutes.
- **Not yet:**
  - `close_direct` is on at all 10 stores (since 11-15); from the 11-15 cycle Supabase closes every store and sends every nightly recap, and each Sheet's 3:30 AM trigger retires itself that night;
  - the first shadows run at 3:00 AM on 11-12.
- **Approved in the walkthrough:** Apps Script shares the once-per-cycle flag through Supabase (the Daily summary stays in Apps Script until step 3); each store's 3:30 AM trigger retires itself the first night its `close_direct` is on; recaps from `noreply@hehfood.com`, no Reply-To; a nightly shadow (3:00 to 3:20 AM) of every store Apps Script still closes, compared each morning with `supabase/tests/night_shadow_check.sql`.
- **Built:**
  - `supabase/schema_v23.sql` (smoke_v23, 11 planted defects caught) and `supabase/night_schedule.sql` (`pg_cron`, `pg_net`, the Vault secret);
  - the Edge Function `supabase/functions/close/` (its `shared.mjs` generated by `build.py`);
  - `apps-script/Concepts.gs` and `RecapEmail.gs` (moved out of `Dashboard.gs` and `Recap.gs` unchanged); the shared flag in `Recap.gs`; the self-retiring trigger in `Sync.gs`;
  - gate `night_close` (13 controls).
- **Takes schema v23:** the drop of `via`, `par` and `stores` moves to v24.
- **Live order** (a deploy that changes nothing a store does runs and is reported; since 2026-11-15 a cutover does too, step 7 included):
  1. v23, then smoke_v23;
  2. the function's deploy;
  3. ~~Resend~~ the mail relay (decided 2026-11-12: no new account): **done 11-12**, the relay created and deployed, its secret in Edge Functions → Secrets, the function at version 4;
  4. `night_schedule.sql` (done 11-11), then a test email (**sent 11-12**, about 2.6 s end to end);
  5. the Apps Script deploy: rprfo **done 11-12** (@114), **the other 10 done 11-15** (about 1:30 PM ET, `--redeploy`, every store's `/exec` answers);
  6. shadow nights: **done**, cycles 11-11, 11-12 and 11-13 matched at all 10 stores (11-14: nothing ordered; rpt's cycle closed by the phone's new-day reset at 00:01, so no shadow);
  7. `close_direct` on: rprfo at 1:40 PM ET on 11-15, **then all nine others at about 1:55 PM the same day** (Sebastian's pick, no canary nights). First all-Supabase close: early on 11-16 (checked at 7:41 AM).

**2026-11-12 (afternoon): schema v24 live** (Sebastian's go at 12:15 PM; built by a headless Grok Bot run, run live by Grok Bot at 1:30 PM ET; `docs/MOG_SheetRetirement_Spec.md`, "The backup watchdog").
- **Built and gated:** the backup watchdog (a heartbeat from SebHEH/mog-backup after each good backup; an email through the mail relay when none is newer than 30 hours, once a day) and the drop of `mog.wh_products.via`, `par` and `stores` (copied first to `mog.wh_products_retired`; the drop stops if any function still names them). PGlite all pass, smoke_v24 28/28, 41 gates.
- **Defaults taken:** the watch starts when v24 runs; the address is `mog.backup_watch.alert_to`, set once in the SQL Editor (never in the repo).
- **Live 2026-11-12 (ET):**
  - backup gate first: SebHEH/mog-backup run #7 (id 43272520410, 12:43 PM) green, restore check matched (37 tables, 17,759 rows, artifact `mog-2026-11-12_1244`);
  - `schema_v24.sql` at 1:30 PM: `via`, `par` and `stores` gone from `mog.wh_products`, all 3 products copied to `mog.wh_products_retired`; the watch started 18:30:48 UTC; `mog_backup` can run `mog.backup_heartbeat`;
  - smoke_v24 28/28 (cleaned up), `check_api.sh` 149 passed, 0 failed; the warehouse and catalog readers ran clean in a read-only transaction;
  - `night_schedule.sql` re-run (its first four lines skipped, see [docs/MOG_SheetRetirement_Spec.md](MOG_SheetRetirement_Spec.md)); `mog-night` still every 15 minutes;
  - the Edge Function `close` redeployed from `6c91637`: version 5, JWT check off, 401 without the secret.
- **Armed 2026-11-12 1:45 PM ET:** `mog.backup_watch.alert_to` is set (Sebastian's pick; the address stays out of this repo) and `mog.backup_watch_test()` sent one test email (`last_test_ok` true, `{"sent": 1}`).
- **Heartbeats since:** one a day, 11-13 to 11-15 (the 11-15 run at 16:36 UTC: 40 tables, 18,233 rows); no alert sent. GitHub starts the scheduled run 3 to 7 hours after its 09:47 UTC slot, well inside the 30-hour window.

**Older pinned entries (2026-11-11 Manage finished, the nightly backup, and everything back to 2026-11-01):** `docs/archive/MOG_CurrentState_history_2026_11_12.md`.
### Next-session candidates

**First: the 2026-12-22 audit** ([docs/MOG_Audit_2026_12_22.md](MOG_Audit_2026_12_22.md)): #105 to #126. Done 2026-12-22: #105 (every store), #106, #108 and #109 (schema v42 and `close` version 9, live). #107 on at Rosslyn FOH only, #117 (`leidtyson` removed), #110 (schema v43, live) and #111 (every store) done later the same day. Next: the first night on version 9 (the 12-22 cycle), the Sunday email's first run (12-27), then the LOWs from #112.

**Then the 2026-12-02 audit** ([docs/MOG_Audit_2026_12_02.md](MOG_Audit_2026_12_02.md)): areas 1 to 3 swept, #38 to #65. Work through the findings, HIGH first:
   - done 2026-12-02: #57 (schema v30), #43, #44, #47 (app v0.38.0), #40 (the close, version 6), #38 (schema v31, the close version 7);
   - done later 2026-12-02: #45, #46 (re-probed, narrowed), #48 (app v0.39.0); #39 (decided: retry who it missed), #59, #60, #61 (schema v32), #49 (app v0.40.0); #58 decided: leave as is. `mog.night_alert_test()` live, one [TEST] alert sent (seen in the inbox: not confirmed yet);
   - done 2026-12-02 (night 2): the LOW items of areas 1 to 3: #41, #42 (the close version 8), #50 to #52, #54 to #56 (app v0.41.0; #55's toasts and old comments left); #53, #63, #64 closed with evidence (no change); #62 and #65 decided: leave as is (and #87's history stays); every area swept: #66 to #104 (none HIGH), #87 (phone numbers in a public doc) fixed at HEAD;
   - done later the same night: #66 (a Manage save retried after a CONFLICT keeps the other editor's change; `fcffde8`, `dfd7782`), #67 (Manage says just after midnight, a late close needs nothing at the store; Manage and HQ favicons; `cd6f5cc`, `afe6acb`);
   - then #74, #75 (HQ and Happy Supply say what a save really did; `c432cb4`) and #82 to #84 (build.py UTF-8, route.py's dot paths and generated folders, deploy.py ships only main; `fb7e099`); 53 gates;
   - next, by value: #81 (CI never checks the build; a `build_output` gate that keeps the canary flow), then the LOWs of areas 4 to 8; #94 (the retired Apps Script) is a multi-session cleanup, spec first;
   - later, close the old `mog_recipients_save` once no phone runs an app before v0.40.0.

0. **After the Sheet retirement (done 2026-11-20):**
   - tell the KMs the Daily summary is gone (Sebastian's message; Claude drafts);
   - see the app on a real phone once (the TEST trial and the v0.35 canaries ran in a desktop browser).
1. **Finish lining up after later session 4** (Sebastian's steps, live; checked 11-02 evening):
   - rename Elpis to "Elpis Wholesale" in Manage → Vendors at Rosslyn FOH, Founders FOH, RP Tysons FOH and TnY Tysons FOH (Rockville BOH and FOH have it already);
   - undo "Horse Pho" in Rosslyn FOH (TEST)'s Manage → Changes (change 237); that also takes away the TEST store's "B&T".
   - Done: B&T lined up, the Teas'n You BOH test library cleared, a real LTO sent (Fall Chicken Pho).

   Later, its own spec: line up each concept's stores with its library, and items a store can't remove.
2. **Use the concept library** (schema v12, HQ's Libraries page; `docs/MOG_Warehouse_Spec.md` §1). Checked live 11-02 evening: Roll Play BOH and Teas'n You BOH are empty (the test cleared); the FOH libraries aren't started. Sebastian's steps:
   - start and clean all four (Rosslyn BOH and FOH, Tysons BOH, Rockville FOH);
   - set up a store from one, or send ticked items with "Send N items to stores".
3. **Start the warehouse** (W1 live; `docs/MOG_Warehouse_Spec.md` §2):
   - Sebastian invites Chef Dan (done 2026-11-05, both roles);
   - Dan adds the locations, suppliers and products, then a first count per location.

   Then W2 (store orders). **Its spec is approved** (2026-11-02, `docs/MOG_Warehouse_Spec.md` §2 "W2 spec"):
   - no Approve step (sent, shipped, received);
   - cases available on the phone; an order larger than that is sent with a warning;
   - KMs keep ordering HEH's stock at Elpis from Elpis: Elpis is a location, and the store's receipt lowers it (Sebastian keeps it for now);
   - built in two parts, W2a Happy Supply first, then W2b Elpis.

   W2a's design is approved too (same section, "W2a design": schema v16, the link on the item's row, the Happy Supply vendor from HQ's remembered names, needed-by from its delivery days). **W2a is live** (schema v16, `37588dd`) and untried (checked 11-03). First use on the TEST store:
   1. a product and a first count in HQ → Happy Supply;
   2. Happy Supply added to Rosslyn FOH (TEST) on HQ → Vendors, with its delivery days;
   3. Send to stores, then set the item up at the store;
   4. a phone order, Ship, Mark received.

   **W2b (HEH's stock at Elpis) is live too** (schema v17, `42db1a9`); the TEST store's two Elpis deliveries (`supabase/tests/test_store_elpis.sql`) are still open. **W2c (HEH's stock at three places) is live** (schema v20, `8fda25e`): Sebastian's setup steps are in `docs/MOG_SessionHandoff_2026_11_04.md`, Outstanding 2. Before Happy Supply's real use: Dan's answer on pound ordering, and Dan invited. Happy Supply goes to the Roll Play stores with W2's first products. Then W3 (chargebacks).
4. **Finish Donny's onboarding** ([docs/MOG_SessionHandoff_2026_10_29.md](MOG_SessionHandoff_2026_10_29.md), Outstanding 1-2):
   - Sebastian's steps: GitHub collaborator on both repos, branch protection on `main`, the Supabase Developer invite, PINs (no Sheet access needed since step 5).
   - Then Donny runs ONBOARDING.md's setup prompt.
5. **Confirm the 2026-10-20 fixes held:** each store's recap goes out once, and nothing new shows up in the nightly run's log (not checked since 10-20).
6. **Check the phone's Contact sheet live** (checked by script only). The Items page's LTO banner, the Vendors rename and HQ's library tick boxes were used live on 11-02 and looked right. (The Overview's "Give each item a storage area and a par" step opens Items on Needs setup since 11-11.)
7. **Logic findings held back on 2026-10-20** (edge cases; decide before fixing):
   - A same-day manual close from the Sheet, followed by that night's close of the same day, replaces the day's order log with an empty one.
   - Turning Emergency Override off before 3:30 AM drops the vendors ordered under it from that night's log and email.
   - A per-vendor day pick can be saved while Override is off.
   - The blueprint is still out of date in places (R5, R12, R14 and the Import Vendor note were fixed 2026-10-20):
     - the count-flow steps;
     - R1 cites the wrong file;
     - the R10 pseudocode leaves out the per-vendor pick;
     - R27's wording;
     - R16's evidence.
8. **Redundancy items held back on 2026-10-20:**
   - `VENDOR_META` is empty, but the equivalence gate compiles an older revision against the same constant list.
   - The nightly recipients copy is a no-op on all 10 stores; the `recipients_people` gate is built around it.
   - The Sheet Health Check's catalog rows still run, and three of its fixes can write to frozen Sheets.
   - Admin Reset can wipe a moved store's LOG_ORDERS backup.
   - `host.js`'s standalone rail and Changes panel only show off-app, on a narrow non-phone screen.
   - The v1 Supabase fallback (`mog_snapshot` / `mog_save_counts`) can go once old app versions are gone.
   - `template/sw.js` `FORCE_CLIENT_RELOAD`: never change `FORCE_RELOAD_ID`.
9. **Small open items:**
   - **RP Tysons BOH's recap bounces for one recipient:** `rollplaytyson@hehfood.com` is "Address not found" (Gmail's bounce on 11-12 and 11-14, each night rpt ordered). Fix or remove it in rpt's Manage → Recipients.
   - Confirm this repo's origin in the desktop app (Help → Troubleshooting → Review Pinned Git Origins), so worktree sessions can merge `main` when it changed a skill.
   - No GitHub CLI on Sebastian's computer: pull requests are opened by hand and the app can't watch their CI (optional: install `gh`, then `gh auth login`).
   - GitHub Actions warns that `checkout@v4`, `setup-node@v4` and `setup-python@v5` target the deprecated Node 20, and that `ubuntu-latest` moves to Ubuntu 26. Bump the actions when newer majors exist, and watch the first run on Ubuntu 26.
   - Lei'd has no circular logo.
10. **Later:**
   - keep visited Manage pages alive;
   - the MarginEdge API for pack sizes.

> **Dropped (do not re-add):**
> - Parallelizing `deploy.py`. Repeatedly considered and abandoned: the serial push isn't hurting, and concurrent `clasp push` adds rate-limit risk.
> - **A daily inventory of the top items in the order guide** (Sebastian, 2026-11-10). It's counted in MarginEdge instead, on a Spot count sheet per BOH store (Spot Inventories: no effect on food cost, but they show in the Usage reports), Monday to Saturday. MarginEdge already holds the invoices (what arrived) and the company-wide recipes that turn prepped and cooked protein back into raw lb, which the order guide would have had to copy in every night. Nothing was built.

---

## Standing invariants

See `CLAUDE.md` → "Standing invariants" (10 rules). They aren't repeated here so the two copies can't drift.

---

## Deploys

No store has an Apps Script deploy target since Sheet retirement step 5 (2026-11-20): the store web apps are archived and `apps-script/` is a build source. `python .claude/skills/mog-deploy-workflow/scripts/route.py <changed paths>` lists what a change needs.

| Goal | Command |
|---|---|
| An app, HQ or `apps-script/` change | `python build.py`, commit, push (an app change: canary `rprfo` first), then `wait_live.py` |
| `OrderMath.gs`, `Concepts.gs`, `RecapEmail.gs` or `supabase/functions/close/` | the above, then the Edge Function `close` through the connector's `deploy_edge_function` |
| A schema change | the SQL first, on the maintainer's go (`mog-supabase-schema`) |
| The mail relay | `python deploy.py --relay` (`--dry-run` to preview) |

---

## Live stores (stores.json)

11 entries, all with `"editor": "supabase"`: the 10 stores from Sheets and Lei’d Poke Tysons FOH (`leidtysonsf`, made in HQ, on the hub). No test store is left; `leidtyson` and `rprfotest` are retired addresses. The template isn't published. Hub: `https://sebheh.github.io/mog-mobile/`.

| Slug | Concept | Location |
|---|---|---|
| `rpr` | Roll Play | Rosslyn BOH |
| `rprfo` | Roll Play | Rosslyn FOH |
| `rpt` | Roll Play | Tysons BOH |
| `rptfo` | Roll Play | Tysons FOH |
| `rpfr` | Roll Play | Founders BOH |
| `rpfrf` | Roll Play | Founders FOH |
| `tnyt` | Teas’n You | Tysons BOH |
| `tnytf` | Teas’n You | Tysons FOH |
| `tnyr` | Teas’n You | Rockville BOH |
| `tnyrf` | Teas’n You | Rockville FOH |
| `leidtysonsf` | Lei’d Poke | Tysons FOH: made in HQ 2026-12-10, published 2026-12-10, on the hub |

---

## Open issues / risks

- **CI runs the gates on GitHub's Linux runner** (`.github/workflows/gates.yml`), with LF files. Run `node tests/run_all.js` before every deploy anyway; the live URL is still the final check. Reproducing a CI-only failure: see [docs/MOG_ProjectNotes.md](MOG_ProjectNotes.md), CI and tests.
- **Two maintainers work from two computers.** Whoever continues pulls the latest first; app changes go live only from `main`, and `deploy.py --relay` refuses a copy that is behind `origin/main`.
- **`python3` on Windows** is the Microsoft Store stub; use `python` or `py`.
- **PowerShell PATH goes stale** after a `winget install` (see `CLAUDE.md` convention #7).

---

## Architecture notes worth remembering

- **Two `CACHE_VERSION` constants**, `sw.js` (hub) and `template/sw.js` (stores), move independently. Bump the one whose shell changed.
- **`build.py` is idempotent.** It injects five placeholders into each store's page, `OrderMath.gs` among them, so the phone runs the server's order math verbatim. `--dry-run` previews; `--preview <slug> --like <slug>` builds a test store into `_preview/`.
- **The phone's live order quantity** calls `computeSuggestedQty_` from that injected copy and has no rounding of its own; `tests/phone_rounding.test.js` holds it there.
- **`deploy.py`** deploys only the mail relay (`--relay`); it refuses the retired store flags with a pointer. It is stdlib-only.
- **All `apps-script/` files share one global scope.**
  - **17 `.gs`:** Admin, Concepts, Core, Dashboard, DbApi, Editor, Health, History, Items, MOGApi, OrderMath, PickPath, Recap, RecapEmail, ResetLog, Sync, Vendors.
  - **11 `.html`:** AdminReset, EditorHome, EditorShell, HealthCheck, ManageItems, ManageVendors, OrderHistory, ReorderPickPath, Setup, StorageAreas, Styles.
  - A `.gs` and an `.html` can't share a basename, which is why the server file is `Health.gs`.
- **Tests live in `tests/`,** never under `apps-script/`.
- **The `STORE_REGISTRY` marker** in root `index.html` is build-injected. Edit `stores.json`, never the line.
- **Every server function is private (`_`)** unless it's on the reviewed list in `tests/public_surface.test.js` (D18). Pages reach the server only through `webedit_call` and the auth layer.

---

## Recent significant changes

Most recent first. Keep about five; older rows move to the archive.

| Date | Session | Outcome |
|---|---|---|
| 2026-12-22 | Full audit; the two data-loss fixes | Every area since its last sweep, the open items and the live system: #105 to #126, daily ordering healthy. Fixed: #105 (a Manage save after an expired session overwrote someone else's change; `host.js`, gate `editor_host`), canary rprfo then every store; schema v42 live (smoke 23/23, probe 215/215): #106 (HQ could delete a live store by ticking Test first), #108 and #109 (the Sunday invoices email waits for the feed and tells the maintainer when it fails), and a switch per store, off everywhere; the Edge Function `close` version 9. Left: Sebastian's yes or no on that email. Detail: `docs/MOG_SessionHandoff_2026_12_22.md`. |
| 2026-12-21 | One guide per location; UI pass | Measured live: Webstaurant runs on different days per side at all three Roll Play stores, so each side stays a store and the app joins them. Schema v41 live (smoke 15/15, probe 214/214): `mog.store_sibling`, either side's PIN at both sign-ins, the answer names the other side with its vendors today. App v0.44.0 / v0.44.1 at every store: BOH | FOH on Today and the computer sidebar, the PIN, name and open page carried over; the hub opens the side used last (hub cache v14). Gates `side_switch`, `hub_side`. Then Grok Bot's UI notes, triaged and mocked up (canvas row 2): app v0.45.0 / cache v92 at the canary rpr + rprfo and HQ (`2ba8f37`): count bar, check-in summary, Exit manager asks, Pick your name, vendor-card buttons, Store PIN label, cutoff chips, polish; Items Delete moved, Clear filters, pill counts; HQ passphrase toggle. Gates `ui_pass`, `items_hq_ui`, 61 gates. Left: Sebastian checks v0.45.0, then the fan-out. Detail: `docs/MOG_SessionHandoff_2026_12_21.md`. |
| 2026-12-10 | HQ deletes a test store | Walkthrough approved as recommended (delete for good; the address retired for good; any `is_test` store). Mapped live: 18 tables cascade from `mog.stores`, 4 name a store with no link, 2 (`me_units`, `sr_stores`) would block the delete, `wh_locations.held_store` would go null. Schema v39 (live 2026-12-10 through the connector: smoke_v39 19/19, probe 207/207): `mog.store_rows`, `mog.store_retire`, `mog.stores_retired`, `mog_hq_stores` `retirePreview` / `retire`, `mog.store_create` refusing a retired address. smoke_v39 19/19 in PGlite, 12 plants caught, probe lines. HQ → Stores: Delete on test-store rows, a preview, the address typed, a "Remove <slug>" card; gate `hq_stores` +5 controls, 56 gates. `mog-add-store` "Removing a test store", `validate.py gone`. Left: Delete on `leidtyson` in HQ, then "Remove leidtyson" (Pinned focus). |
| 2026-12-09 | Store Reports' sign-in (Donny's session) | Store Reports gets a button that opens a store's Order Guide already signed in, by a one-time code. Schema v38, not run on the live database: `mog.sr_signin` (its own key, `mog.sr_signin_new_key`), `mog.sr_signins` (each code's hash, store, name, 60 seconds, when used), `mog_sr_signin_new` (Store Reports' server) and `mog_sr_signin` (the app: a store-PIN session plus `srName`; never touches the PIN lockout; `mog_login` not redefined). PGlite smoke_v38 24/24, 17 planted defects caught; probe lines in `check_api.sh`. App v0.43.0 / cache v89 at the canary rprfo: the code leaves the address first, a sign-in with no PIN kept in the tab for a reload, "Who's counting?" from Store Reports through `mog_people_join`, the PIN screen with a line in EN and ES when the link expired or the 12 hours end. Gate `sr_signin` (26 controls). Blueprint R15 amended. Left: the maintainer's four steps (Pinned focus), then Store Reports' side. |
| 2026-12-08 (later) | All-stores order export timed out | Store Reports' `{p_cycles:3}` with no slug did not come back as `{ok, data}`: the export matches every location in one span (27.7s on about 29,000 lines and 4,500 invoices; a dummy key still returns `BAD_READ_KEY`). Schema v36 matches each location on its own cycles and keeps v35's `meDeleted`. Not run on the live database. smoke_v36. |
| 2026-12-08 | A removed MarginEdge invoice | Schema v35, not run on the live database: `deleted_at`, `deleted_reason`, `deleted_source` and `missing_count` on `mog.me_invoices`; `mog_invoices_deleted` and `mog_invoices_sweep` (the intake key). A live invoice wins; a removed one is not scanned. Order History (computer and phone), the Sunday list and Store Reports each show it. App v0.42.0 / cache v88, canary rprfo. The close email labels the row once `close` is redeployed. Contract: `docs/MOG_ProjectNotes.md`, Invoices from MarginEdge. |
| 2026-12-08 | Store Reports reads MOG orders | Schema v34, not run on the live database: `mog_orders_export` (read-only, key-protected) returns closed order lines for the ten mapped stores, `mog.sr_read_new_key` mints the hash-only key, `mog.sr_stores` maps slug to Store Reports' store and dept. `qty` is the logged quantity; `scanned` is `mog.me_matched_orders`. PGlite smoke_v34 18/18, 8 planted defects caught. Gate `orders_export`. No app build, no Edge Function. Contract: `docs/MOG_ProjectNotes.md`, Store Reports order export. Left: a maintainer pastes schema_v34, smoke_v34 and the probe, then mints the key into Store Reports. smoke_v34 points the ten live map rows at zz34* test stores for the run, so a null slug does not walk every store's orders (that run did not finish). |
| 2026-12-02 (night 2) | Audit: LOW items of areas 1 to 3; areas 4 to 8 swept | The close version 8 (`f1ec18d`, a helper deployed it, byte-identical, re-checked): the backup alert's relay key by New York day (#41), the recap footer (#42). App v0.41.0 / cache v87, hub cache v12 (`2b71e33` canary, checked live in Edge: PIN screen, no errors, no request failed, no Supabase call before sign-in; `76d9372` the rest): #50, #51, #52, #54, #55 (mostly), #56; gate `audit_low_app` (9 controls), 51 gates. #53, #63, #64 closed with evidence (#64 measured live: 196 ms for a store's whole history). Areas 4 to 8 swept by four helpers at `51c5f94`: #66 to #104, none HIGH; the MED items re-read here. #87: a staff mobile, a work email and a vendor rep's number taken out of `docs/MOG_SessionHandoff_2026_11_01.md` (still in git history). The [TEST] night alert: not checked yet. Then #66 (`fcffde8`, `dfd7782`: a Manage save retried after a CONFLICT merges three ways instead of putting back the other editor's change; gate `editor_host` +4 controls) and #67 (`cd6f5cc`, `afe6acb`: Manage says just after midnight; a late close counted from 1 AM, nothing to do at the store; Manage and HQ favicons), each checked live in Edge. #62, #65, #87's history: leave as is (Sebastian). |
| 2026-12-02 (night) | Audit fixes continued | Schema v31 + the close version 7 (`fd54825`): an email to the maintainer when a close is still due at 1 AM store time or a recap gave up (#38; smoke_v31 22/22, probe 178/178, the close byte-identical; a [TEST] alert sent). Order history gaps checked: nothing lost on the server, the gaps are days with no saved count (TnY Tysons BOH none in 45 days with store sign-ins on 12-02). App v0.39.0 / cache v85 (`73a2606`, `e05294d`): the offline queue keeps counts in order (#45), sets a refused list aside (#46, re-probed: only content refusals), the phone's own day (#48); an end-to-end check in Edge on the preview. Schema v32 (`5c95126`; smoke_v32 21/21, 11 plants, probe 181/181): #39 retry who it missed, #59 save2 with CONFLICT, #60 count saves bounded, #61 item checks. App v0.40.0 / cache v86 (`e2e3ae7`, `8ac772e`): Recipients CONFLICT, #49. #58 left as is. 50 gates. Blueprint R12, R14. |
| 2026-12-02 (evening) | Audit fixes, HIGH first | Schema v30 live (connector, on Sebastian's go): the 19 retired `mog_sync_*` functions closed to the public key (#57; smoke_v30 6/6, probe 173/173). App v0.38.0 / cache v84 (`723e328` canary, `2e9d626`): Sign out keeps unsent counts and asks first (#43), drops the manager PIN and the Manage session (#47); a refresh bringing a new day loads Today (#44); gate `signout_newday`, 46 gates; Blueprint R14. The close's relay call gives up after 20 s (#40, `2e51662`), Edge Function `close` version 6, verified byte-identical. |
| 2026-12-02 (later) | Audit started | The audit map redrawn in eight areas for the Supabase-only system; baseline clean (45 gates, PGlite, the PWA scanner, a fresh build). The October items re-checked (#20, #22, #30 fixed; #21 confirmed open; the rest carried or moot). Areas 1 to 3 swept by one helper each with probes, HIGH items re-read in the main session: #38 to #65, HIGH #43 (sign-out deletes unsent counts), #44 (yesterday's Today after a night open), #57 (the retired `mog_sync_*` functions still granted). Detail: `docs/MOG_Audit_2026_12_02.md`, `docs/MOG_SessionHandoff_2026_12_02.md`. |
| 2026-12-02 | Backup items on the count screen | Backups hidden in "+ Add an item" while their main vendor was ordered too (rpr's B&T: 36 of 37 rows). Mockups (A section with Order here, B count boxes, C banner; off-day badge) at https://claude.ai/artifact/5ciHTQXgZDT6aK3YyZWa5G; Sebastian picked A and no change on off days. App v0.37.0 / cache v83: a box per main vendor at the bottom of each backup list, Order here moves the item up with a "Backup today" badge, a backup counted on another list shows that count; Add an item offers only items the vendor doesn't carry. Gate `count_lists` 28 controls, 45 gates. Canary rprfo `f055d64`, the rest `f65fb55`. Blueprint R35, KM brief. |
| 2026-12-01 | Order history's Invoices (Donny's session) | Schema v28: MarginEdge's invoices (`mog.me_invoices`, `me_units`, `me_vendor_aliases`, `me_intake`), Grok Bot's key-protected intake `mog_invoices_put`, and `mog_invoices`, which matches each vendor order to a scanned invoice (up to the store's next order from that vendor, 14 days at most); pasted by Donny, smoke_v28 31/31, probe 169/169. App v0.36.0 / cache v82: a 4th Order history tab and the phone's History → Invoices; canary rprfo `c5be909` (pull request #8, checked live), the rest `bf6fb1b` (pull request #9). Gate `invoices` (12 controls), 44 gates. Then a vendor's MarginEdge name (schema v29, pasted by Donny, smoke_v29 20/20, probe 170/170): a field under Name on the Vendors page, per store, that Invoices also matches on; canary rprfo `5ca54ad` (pull request #10, checked live), the rest `059edbd` (pull request #11); gate `vendor_me_name` (14 controls), 45 gates. Left: Grok Bot's key and first scrape; each store's MarginEdge names. |
| 2026-11-19 → 11-20 | Sheet retirement finished (step 5, items 3 to 6) | Nights 11-15 to 11-19 clean at every store; the TEST trial on `leidtyson` done (Grok Bot in a desktop browser; its first close 2 lines, recap 1 of 1; a PIN changed in HQ; manager mode). All 12 web-app deployments archived (10 stores, tnyt's older one, the template's), every old `/exec` 404. `deploy.py` relay only; `.clasp-targets.json`, `editor_link.py`, `provision_stores.sql`, `__MOG_API_URL__` and `stores.json`'s `deployment` gone (keys frozen in `LEGACY_NS`, gate `store_ns`); seven skills removed, `route.py` lists every action; CLAUDE.md layers, invariants, rules 4 to 6. App v0.35.1 / cache v80 (`95eac35` canary, `c020015`). Then the Today list after a Manage edit, found in the trial: app v0.35.2 / cache v81 (`3a805d9`, `d9665df`), gate `manage_today`; `run_all` requires each gate's "ALL PASS" line. 43 gates. |
| 2026-11-15 → 11-16 | Step 5 decided and items 1 and 2 live; v26 live; the first store made in HQ | Step 5's four decisions, all as proposed. Schema v27 live (`ea6d4d6`: Apps Script's close and recap flag refused while `close_direct` is on; smoke_v27 14/14). `ns` in `stores.json` (`4008355`, gate `store_ns`). App v0.35.0 / cache v79 with no `/exec` (`67232ca` canary, `f0c7882` fan-out; a drain before sign-in no longer sends an empty PIN). Schema v26 pasted by Grok Bot, smoke_v26 30/30, probe 160/160. The first all-Supabase night was clean. Manager PIN set in HQ; `leidtyson` (TEST) made in HQ and published (`fd8b786`); its trial has only a sign-in. Blueprint R14, R15a, R15b. 43 gates. Detail: `docs/MOG_SessionHandoff_2026_11_16.md`. |
| 2026-11-15 (later) | Step 4 built (HQ Stores), step 5 researched | Walkthrough and mockups approved with two changes (one manager PIN for every store, locked; the New store form in the concept's colours). Schema v26 (`mog_hq_stores`, `mog.manager_pin` and its lock trigger, `PINS_IN_HQ`), PGlite 30/30, 11 plants caught; **not run**: the connector hung on `delete` in function bodies, so it goes in through the SQL Editor. HQ → Stores and New store live (`efcaf52`); app v0.34.1 / cache v78 at all 10 stores (`7535744`); `build.py` takes a store with no `/exec` and test stores; `mog-add-store` four steps; gate `hq_stores` (42 gates). Step 5's checklist in the spec (old Apps Script close paths still open; the storage namespace is the deployment id). Detail: the "Later session" block of `docs/MOG_SessionHandoff_2026_11_15.md`. |
| 2026-11-15 | Sheet retirement steps 2 and 3 live | Backups daily and shadows matched (cycles 11-11 to 11-13); Apps Script to the other 10 targets; `close_direct` on at all 10 stores (`91c562e`, `9891870`). Schema v25: the close from midnight (`ec8c9ea`, smoke_v25 11/11 rolling itself back, probe 149/149). App v0.34.0 / cache v77: no phone reset, no Daily summary (`220d3d2` canary, `aeb165d` fan-out), KM brief and Blueprint rewritten (`3e3c743`). Cutovers no longer ask first. First all-Supabase night 11-15 → 11-16, checked 7:41 AM. Detail: `docs/MOG_SessionHandoff_2026_11_15.md`. |
| 2026-11-10 → 11-12 | Count screen backups, Sheet retirement steps 1 and 2 | A daily inventory spec was dropped for MarginEdge Spot sheets (lists in the RP KM Weekly repo). Count screen v0.32.0 (`6d1c225`): a main vendor off today puts its items on the backups, "Counted on [vendor]'s list today" (gate `count_lists` rewritten, 19 controls; Blueprint R35). Manage was finished in its own side session (next row). Sheet retirement spec (`e322e65`); step 1, the nightly off-site backup (`SebHEH/mog-backup`, run #5 green); step 2, schema v23, the Edge Function `close`, `pg_cron` every 15 minutes, the mail relay instead of Resend (`efc9ac2`, `2ef4a19`, `0697414`), shadow night 1 matched at all 10 stores, no store switched. Rules (`772492d`, `2aff545`): no one is told before a deploy or SQL, handoffs name no author, a deploy that changes nothing at a store needs no question. Detail: `docs/MOG_SessionHandoff_2026_11_12.md`. |
| 2026-11-11 | Finishing Manage (track B) | Mockups from live data (boards 7-10), approved as recommended (drag, the setup card takes its rows; spec U12). Storage areas and Shelf to Sheet as app-only pages (`getAreasPage`, `getShelfPage`, same saves); the Health check as the Overview's rows (`healthRows`) plus a Store checks line; its page and sidebar entry gone, `#healthcheck` to the Overview; links carry a filter to Items and Vendors. Gate `manage_pages` (38 total). Canary rprfo `ad95379`, checked by Sebastian, fan-out `3e37d02`, CI green; app v0.33.0, cache v76. The Sheet-retirement spec was started from here (`e322e65`). Detail: `docs/MOG_SessionHandoff_2026_11_12.md`. |
| 2026-11-05 → 11-06 | HQ routes (v21), inactive items stop them (v22), Claude runs schema files | Sebastian's shrimp link was refused (Send to stores still ran v16's rule; v20 kept retired fields as fallbacks), so: a routes spec, mockups and walkthrough, all approved; schema v21, a route on the store's item (HQ item, place, store vendor), every stock reader by route, HQ's Stores table (`commitHqRoutes`); live `5754aca` (smoke_v21 31/31, probe 129/129, cache v74). SHRIMP routed at Rosslyn and Founders BOH; the 11/5 hand count re-recorded as EL-0003/4. Schema v22: an inactive HQ item or a closed place stops its routes; run through the connector on Sebastian's go (smoke_v22 15/15, probe 133/133), `48c1b26`. The connector runs as postgres (measured); HQ invites for Donny and Dan (both roles). Mining run: `sqlgen.py`, `plant.py`, `wait_live.py` in the repo skills (`a609698`), global proposal filed. Gate `wh_routes` (37 total). Blueprint R34. Detail: `docs/MOG_SessionHandoff_2026_11_06.md`. |
