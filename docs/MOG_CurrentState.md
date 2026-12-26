# MOG — Current Project State

The running snapshot of where this codebase is *right now*. `CLAUDE.md` @-imports it, so every session starts with it. It stays short on purpose: the history lives in the dated handoffs (`docs/MOG_SessionHandoff_*.md`), and everything this file held before 2026-10-20 is unchanged in [docs/MOG_CurrentState_Archive.md](MOG_CurrentState_Archive.md), which is not auto-loaded; what moved out later is in `docs/archive/`.

If this doc and `CLAUDE.md` conflict on a fact, `CLAUDE.md` wins for structure and invariants; this doc wins for what's in flight.

---

## Pinned focus

**Every store runs on Supabase and one app (as of 2026-10-20).** What stood here before, back to 2026-11-10, is word for word in [docs/archive/MOG_CurrentState_history_2026_12_24.md](archive/MOG_CurrentState_history_2026_12_24.md).

### In flight

- **Roll Play Fairfax is on the web and on the hub** (2026-12-25, `c29f9b1`): `rpfairfax` (BOH, 116 items) and `rpfairfaxf` (FOH, 64), made in HQ and set up from the libraries by Sebastian on 12-24. Count order and days came out as at Founders BOH and Rosslyn FOH. It closes every night since 12-24. BOH began counting on 12-25 (four items, 2:23 PM ET). Without recipients no recap goes out.
  - **Sebastian is setting it up himself** (2026-12-26, from 8:18 AM ET; read 8:40 AM ET): every item at both sides stands in one area, "TEMP Storage Area", and ten FOH items (from Elpis Wholesale) and BOH's SHRIMP (from Transfer (Tysons)) are linked to HEH's stock. Bottles (10oz) at FOH isn't, though it is at the other three Roll Play FOH stores: ask him.
  - **All 180 pars are in since 2026-12-26, 6:48 AM ET,** written straight into the database in one statement that filled only empty ones. No MOG session did it, `mog.change_log` has no row and Manage no Undo; the phones have them. 62 of BOH's equal Founders BOH's, 20 are half of it. Ask Sebastian whether they are his before building on them.
  - **Sebastian, in Manage** (still open, read 2026-12-26, 8:40 AM ET): the order cutoffs (none at the 19 vendors; of those, 11 have one at Founders BOH and 3 at Rosslyn FOH); the recap's recipients (none).
  - **To look at, FOH:** Webstaurant has BOH's days (Wednesday, Sunday), not Rosslyn FOH's (Tuesday, Thursday, Sunday). Elpis Wholesale (2, 2, 2.5) and Transfer (1, 1, 1.3) have the multipliers someone set by hand at Rosslyn FOH, and the new pars go with those.
  - **To look at, BOH:** CHICKEN BREAST SKINLESS BONELESS is a standard item there. It's the one item of the running LTO Fall Chicken Pho and came into the library with Founders BOH's items. "End this LTO" won't touch it at Fairfax: make it inactive there by hand then, and take it out of the library.
  - **Once it orders,** on Sebastian's go: a row per side in `mog.me_units` (invoices, the Sunday email) and `mog.sr_stores` (Store Reports).
- **The HQ audit of 2026-12-24 is done: P0 and P1, all 18 points, live** ([docs/MOG_HQ_Audit_2026_12_24.md](MOG_HQ_Audit_2026_12_24.md)). P2, the small ones at the end of that file, waits for Sebastian's go. "Set up stores from it" has been used for real once (Fairfax, above): only new stores of the library's side are ticked, a new store copies its areas, count order, days and (since the evening of 2026-12-25) the vendors' order cutoffs from a store you pick (pars only when ticked), what a store deleted stays out, and a last step names everything before it's saved. The Libraries page has a history with Restore, a question before typing is lost, a form for ticked items, a new order and CSV out and in. HQ → Vendors renames, merges and removes a concept's vendor names; Edit store takes the time zone; a real store can be archived and brought back; a running LTO can be edited, a finished one archived. **Never run a setup against a live store, or make up a par or a delivery day: both are Sebastian's.**
- **Sunday 12-27, 8 AM ET: Rosslyn FOH's first unscanned-invoices email** (schema v33's; each store has a switch, `mog.stores.unscanned_on`, schema v42). On at `rprfo` only since 2026-12-22, on Sebastian's yes; off everywhere else. After it, read `mog.unscanned_runs` and `mog.night_log` (step `unscanned`): `sent` = it went out; `quiet` = nothing was missing, so no email went and the first real one is still to come; `gave_up` = three failed tries; empty = a try failed and the next comes 15 minutes later; no row = MarginEdge's feed was over 36 hours old, or no active GM. (The `unscanned_test` row at `rpr` dated 12-27 is the test of 12-22.) Then ask him about the other nine linked stores and about #115 (BOH and FOH share one MarginEdge unit). **Turning one on writes to the GMs: only on his yes** (audit #107). Undo: `update mog.stores set unscanned_on = false where slug = 'rprfo';`.
- **TnY Rockville's 68 items on both sides: waiting for Sebastian's picks** (2026-12-21; pick sheet https://claude.ai/artifact/TeScSgERAirnivhYne6jEE, answers in its `answers` collection, none yet on 2026-12-26). FOH (`tnyrf`) has never been counted and BOH (`tnyr`) hardly, so nothing has been ordered twice. TnY Tysons FOH carries 51 of them, Tysons BOH 4. The side not picked goes Inactive in Manage → Items. Fix before Rockville FOH's first count: eight FOH pars look like bags or bottles against a case pack (Tea Black, Golden Milk, Jasmine, Oolong and Creamer Non Dairy 40, Tea Thai and Green Tea ChaTraMue Milk 52, Monin White Peach 14; Tysons FOH has 1 to 3), and FOH has no order days for Fun Tea, Eco-Prima, Top Enterprise or Capital Seaboard. The pick sheet holds exact names only: eight more products look the same on both sides under different names, each with a par on both (2-cup and 4-cup carriers, 16 oz and 20 oz hot cups, gloves, Green Tea ChaTraMue, large and small straws), and need the same pick.

### Live at every store

- **Versions:** app v0.50.0 / store cache v99, hub cache v17, the Manage pages of 2026-12-25, schema v48 (every file from v1 on is in; its first night, the 12-26 cycle, is still to come), the Edge Function `close` version 9.
- **App v0.50.0 and schema v48** (2026-12-26; canary rprfo `111da44`, the rest `aa0f9b6`): #166, #168, #169, most of #167, two of #170. A vendor renamed while a phone has its list open: what is counted there goes under the new name, in that night's order, on phones with an older app too; with this app the open list moves to the new name within about 10 seconds and says so. A vendor removed: the list closes and says that its counts aren't ordered. Counts typed with no signal stay on the screen, and every count keeps the day it was typed on. One that the open list saves just after the close goes on the new day's list too; one that waited with no signal stays on its own day. Both times the phone says that it wasn't ordered. A list open over midnight turns to the new day with the cursor in a box too, as long as nothing typed is unsaved. Today beside the open list, the full order list and Retry on Today work again, and on a computer what was just typed is saved before the full order list or another list opens, and the last thing done wins while that save is out. The known limits: [docs/MOG_Audit_2026_12_22.md](MOG_Audit_2026_12_22.md), #166 and #167. Rollback, before any older one: `git revert --no-commit -X theirs aa0f9b6 111da44`, `git checkout HEAD -- supabase ':!supabase/functions'` (schema v48 stays live and every older app works on it, so its files stay in the repo: without them the next schema file would be made from v44 and take #166 back on the live database), `python build.py`, `node tests/run_all.js` (tried in a clone, with the seven older steps after it and the same second command at each: every gate green, and the pages, HQ and the close equal to the release before after each). **That second command goes with every older step below too.**
- **HQ: a new store copies the order cutoffs with the days** (2026-12-25, evening; `83099ee`, `1c9ab2e`). Rollback, after v0.50.0's: `git revert --no-commit -X theirs 1c9ab2e 83099ee`, `python build.py`, the gates.
- **App v0.49.0** (2026-12-25; canary rprfo and tnytf `45ca6b1`, the rest and the hub `f77a02e`): #158, #159, #163 to #165, #145, #149, and Teas'n You's gold (#153). A par is no longer saved over a newer one from the item sheet, Needs review or after an import from MarginEdge: when someone else changed it meanwhile, the item sheet refuses the save once and the next try shows theirs, Needs review asks for a reload, and after an import the page loads again by itself. A list left open over midnight becomes the new day's. The gold is `#D1AA5D`, with dark text on the gold and on Roll Play's green buttons; the recap email keeps the old gold until `close` is next deployed. Rollback, after the two above: `git revert --no-commit -X theirs f77a02e 45ca6b1`, `python build.py`, `node tests/run_all.js` (tried in a clone: the build of `df1b773` exactly; the five older steps, the HQ audit's three, the Manage commits and v0.48.2's, still work after it, every gate green and the pages, HQ and the close equal after each).
- **Manage: a save no longer puts an older value back** (2026-12-24; editor pages only, no app version; canary rprfo with HQ `f09fe63`, the rest `b22741c`): #144, and #154 to #157 found with it. While a save is out the panel is locked, and a bulk change asks about unsaved typing first. No store was hit by #154, #155 or #157 (read live; #144 and #156 leave no trace). Not looked at for the same fault yet: HQ, Emergency Override, the vendor day pick, Happy Supply's order and receive screens on the phone. Rollback, after v0.49.0's and the HQ audit's: `git revert --no-commit -X theirs b22741c f09fe63`, then `python build.py`.
- **App v0.48.2** (2026-12-23, evening; canary rprfo with HQ `718d9e8`, the rest `0b2762a`): #135 to #138, #140, #141. A manager who opens a store with no signal keeps the PIN and reads what happened; a PIN changed in HQ no longer drops an unsaved Manage edit; the store worker's first-visit reload is off; in HQ a store save's answer stays with its own store, a lost Ship or Receive pressed again can't go to another store's order. Rollback, tried in a clone, in this order: v0.50.0's, HQ's cutoffs and v0.49.0's (above), the HQ audit's three steps ([docs/MOG_SessionHandoff_2026_12_24.md](MOG_SessionHandoff_2026_12_24.md), last block, Rollback; at the third one git stops on `docs/MOG_HQ_Audit_2026_12_24.md`, which has changed since: `git add` it as it is and go on), the Manage commits (above), then `git revert --no-commit -X theirs ff8dfc1..0b2762a`, `python build.py` and `node tests/run_all.js`. Without the HQ steps HQ's Libraries page breaks and five HQ gates fail. Never this one by itself: git and the gates let it through, and an old par can then be saved over a newer one.
- **Earlier in December:** the audits' small bugs (v0.48.0, v0.48.1); count lists and item cards stay in step (Blueprint R7); counts saved offline at one side go from the other side's page too (R14, #111); one guide per location, BOH | FOH inside it, one PIN for both sides (R15d); the sign-in page in the hub's look; HQ edits a store (schema v40) and deletes a test store (v39, R15c); Store Reports' sign-in link (v38, R15) and order export (v34 to v37), both contracts in [docs/MOG_ProjectNotes.md](MOG_ProjectNotes.md).
- **Switches:** `phone_direct`, `editor_direct` and `close_direct` are on at all 13 stores (read 2026-12-25).
- **Phones** count straight into Supabase. **The catalog, order history, recipients and People** live there too and are edited in the app on a computer, where the order guide and Manage share one sidebar (Manage pages run in a frame, `?embed=1`).
- **The nightly close** runs just after midnight, and the recap goes out through the mail relay. A nightly off-site backup covers every table, with a watchdog that emails when none is newer than 30 hours. GitHub starts the 09:47 UTC run 2 to 21 hours late (5 to 10 last week; on 12-25 at 11:50 AM ET, by itself again after the billing stop of 12-24), so the newest backup can be over a day old, and that email can come with nothing wrong (12-04). Before a risky data change read it: `select max(at) from mog.backup_heartbeats;`.
- **The Sheets are retired** (2026-11-20): frozen in Drive, every web app archived, nothing deployed to them.
- **New stores** follow `mog-add-store`: four steps, no Sheet (HQ → Stores → New store, then "Publish <slug>"). PINs are set in HQ → Stores; the manager PIN is one code for every store.
- **HEH's stock at Elpis and the Transfer room is in use** (schemas v17, v20; read 2026-12-24): 37 deliveries at four Roll Play stores since 11-04, 28 checked in, 9 open from 12-09 on (the stores check in by batch: left to them, Sebastian 2026-12-21). No Happy Supply order, supplier order or transfer has been made yet.

### Next-session candidates

1. **What v0.50.0 left open** ([docs/MOG_Audit_2026_12_22.md](MOG_Audit_2026_12_22.md)): **#185 first:** someone else's count is replaced when a list is opened after it (live, and in the versions before too; an app release, a fix is drafted). Then #174, decided 2026-12-26 (a duplicate vendor removed and the other one given its name, on a day that is being counted: the night is to order by the number on the list that stays; its schema file is drafted and reviewed, and needs his go). Both drafts are on the branch `drafts/audit-166-173` ([its README](https://github.com/SebHEH/mog-mobile/blob/drafts/audit-166-173/drafts/README.md)). Then #178 and #179, a count replaced or lost on a weak signal; the rest there is LOW.
2. **After Sunday's email:** the other nine linked stores, and #115 (In flight).
3. **The rest of the 2026-12-22 audit** ([docs/MOG_Audit_2026_12_22.md](MOG_Audit_2026_12_22.md)):
   - look for the save fault where nobody has yet (the list above), HQ first: it's live on push, with no canary;
   - #146 to #148, #150 to #152, #160 to #162, #170 to #173, #175 to #177, #180 to #184 and the last point of #167, small ones; #147, #148, #150, #161, #162, #175 and #181 to #183 have a tried fix in their entry, for the whole or a part;
   - #124, and the recap email's new gold, with the next deploy of `close`.
4. **Of the 2026-12-02 audit** ([docs/MOG_Audit_2026_12_02.md](MOG_Audit_2026_12_02.md)):
   - #80's request id, with the next Happy Supply schema file;
   - #93 to #95, the retired Apps Script: a multi-session cleanup, its spec first. It also takes what was held back on 10-20 about the Sheets (`VENDOR_META`, the nightly recipients copy, the Sheet Health Check, Admin Reset);
   - what #55 left: six toasts in the app, and two of Happy Supply's, show the server's raw text;
   - later: take the old calls out of the app first (in `template/index.html` `mog_snapshot`, `mog_save_counts` and `mog_recipients_save`: it falls back to them when the newer function answers 404; gate `pwa_direct`, `check_api.sh` 34, 35 and 92), then, once no phone runs an older app, close the three on the server.
5. **Not seen on a real phone yet** (Sebastian, once): counts from both sides (#111: count at BOH in airplane mode, tap FOH, signal back on, "Offline counts from BOH synced"); backup items at the bottom of a count list with Order here (since v0.37.0); a vendor's Contact sheet.
6. **Tell the KMs the Daily summary is gone** (since 11-15; Sebastian's message, Claude drafts), if that hasn't happened.
7. **The concept libraries** (HQ → Libraries; `docs/MOG_Warehouse_Spec.md` §1). Roll Play's two were started 2026-12-24 from Founders: BOH 116 items, FOH 64, last edited 10:19 AM ET, and Fairfax was set up from both that evening; Teas'n You's two are empty (read 11:05 AM: read `mog.libraries` and `mog.library_log` again before relying on this).
   - Lining the Roll Play stores up has begun too: 58 changes the same morning, 9:38 to 9:47 (`mog.change_log` 1359 to 1416, no name on them): names and packs, and COARSE SEA SALT (55 LB) deleted at the three BOH stores.
   - Left: finish Roll Play's (25 of Rosslyn BOH's active items and 3 of Tysons BOH's aren't in it by name), start and clean Teas'n You's (from Tysons BOH and Rockville FOH), then set up a store from one, or send ticked items with "Set up stores from these N items". Later, its own spec: line up each concept's stores with its library, and items a store can't remove.
8. **Happy Supply, HEH's warehouse** (`docs/MOG_Warehouse_Spec.md` §2): 16 products are in, 15 of them HEH's stock at Elpis Wholesale; Happy Supply itself holds only the shrimp, 0 cases (read 2026-12-24). No supplier yet, no store has a Happy Supply vendor, and a store order (W2a) has never been tried.
   - The first one, with today's screens: HQ → Stock → Count a place (Happy Supply); HQ → Items → SHRIMP → Stores → + Add a store: RP Tysons BOH (its SHRIMP comes from Capital today, par 6), its item, From Happy Supply, Ordered as + Add a vendor (Happy Supply, with its delivery days), Save; on the phone Send to Happy Supply; HQ → Orders → Ship; on the phone To check in → Check in. (Of the 11-04 handoff's Outstanding 2 only step 4 is left, this route; it still names the old Send to stores.)
   - Before its real use: Dan's answer on ordering by the pound, and a new HQ invite for Dan, on Sebastian's go: the one of 11-05 ran out unused on 11-06 (`select mog.hq_invite('<name>');`, one use, 24 hours, keeps the roles). It goes to the Roll Play stores first. Then W3 (chargebacks).
9. **Each store's MarginEdge names** (Manage → Vendors → the vendor → MarginEdge name, where MarginEdge spells it differently): 22 set at 7 stores (read 2026-12-24). No record that anyone has looked at a store's Invoices tab since the invoices came in (12-02).
10. **Branch protection on `main` isn't on** (read 2026-12-25: GitHub has none, and no ruleset). Sebastian's setting: a pull request and the `gates` check required, "Do not allow bypassing" left unticked so his own pushes still go through ([docs/MOG_SessionHandoff_2026_10_29.md](MOG_SessionHandoff_2026_10_29.md), Outstanding 1). The rest of Donny's onboarding is done.
11. **Logic findings held back on 2026-10-20** (edge cases; decide before fixing; both still true, checked 2026-12-24: the server takes a day pick whatever the flag says, the app offers it only while Override is on): Emergency Override turned off before the night's close drops the vendors ordered under it from that day's log and email; a per-vendor day pick can be saved while Override is off.
12. **Small open items:**
   - Every copy has LF line endings since 2026-12-25. One made before that is converted once: the two commands are in [docs/MOG_ProjectNotes.md](MOG_ProjectNotes.md), CI and tests. Not converted yet: the main checkout on Sebastian's computer, and Donny's copy.
   - Store Reports' sign-in link hasn't been seen working at a store: 3 codes were made, 12-13 to 12-15, before those stores had the app for it (12-21), and none since.
   - HQ → Stores on a phone: Edit, Change PIN and Archive need a sideways swipe. A stacked layout there is Sebastian's call (#152).
   - HQ's invite help names two people.
   - Confirm this repo's origin in the desktop app (Help → Troubleshooting → Review Pinned Git Origins), so worktree sessions can merge `main` when it changed a skill.
   - The GitHub CLI (`gh` 2.92.0) is installed and signed in as SebHEH on Sebastian's computer (measured 2026-12-24): `gh pr list`, `gh pr checks` and `gh run list` work from a session there, and its token can open pull requests.
   - GitHub Actions warns that `checkout@v4`, `setup-node@v4` and `setup-python@v5` target the deprecated Node 20 (it runs them on Node 24 already): bump all three to v7, which are out. CI has run on Ubuntu 26.04 since at least 12-01, green.
   - The night alert (a close still due at 1 AM, a recap that gave up) has never been seen in an inbox: its test email of 12-02, about 6:17 PM ET, "[TEST] MOG night: ...", was never confirmed. `select mog.night_alert_test();` sends another to the backup watch's address.
   - `host.js`'s standalone rail and Changes panel only show off-app, on a narrow non-phone screen.
   - `template/sw.js`'s forced reload is off since 2026-12-23 (#137). Never change `FORCE_RELOAD_ID`; using it again needs a new one, as the comment there says.
   - Lei'd has no circular logo.
13. **Later:** keep visited Manage pages alive; the MarginEdge API for pack sizes.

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

13 entries, all with `"editor": "supabase"` and on the hub: the 10 stores from Sheets, and three made in HQ (Lei’d Poke Tysons FOH and the two sides of Roll Play Fairfax). No test store is left; `leidtyson` and `rprfotest` are retired addresses. The template isn't published. Hub: `https://sebheh.github.io/mog-mobile/`.

| Slug | Concept | Location |
|---|---|---|
| `rpr` | Roll Play | Rosslyn BOH |
| `rprfo` | Roll Play | Rosslyn FOH |
| `rpt` | Roll Play | Tysons BOH |
| `rptfo` | Roll Play | Tysons FOH |
| `rpfr` | Roll Play | Founders BOH |
| `rpfrf` | Roll Play | Founders FOH |
| `rpfairfax` | Roll Play | Fairfax BOH: made in HQ 2026-12-24, published 2026-12-25 |
| `rpfairfaxf` | Roll Play | Fairfax FOH: made in HQ 2026-12-24, published 2026-12-25 |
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
- **Every function in `apps-script/` is private (`_`)** unless it's on the reviewed list in `tests/public_surface.test.js` (D18; nothing deploys that code). The Manage pages still call `webedit_call`: `template/editor/host.js` answers it in the browser and goes to Supabase.

---

## Recent significant changes

Most recent first. Keep about five; older rows move to the archive.

| Date | Session | Outcome |
|---|---|---|
| 2026-12-26 (from the evening of 12-25) | #166 to #170; app v0.50.0, schema v48; the cutoffs at a new store | Asked on cards on the evening of 12-25, built overnight, live on 12-26 between 6:34 and 7:00 AM ET: schema v48 (smoke 27/27, public probe 226/226), canary rprfo `111da44`, the other twelve `aa0f9b6`; 68 gates, CI green. What is counted on a renamed vendor's old list goes under its new name, in that night's order, on every app version, and the open list moves with it and says so; a removed vendor's list closes and says so; what is typed with no signal or over midnight keeps the day it was typed on. Seven independent reviewers (the SQL, HQ, five for the app), all but the first in a browser, the last one back three more times: what was new and mattered was fixed before the canary, what is open is #174 to #185. On the live pages: 75 phone checks at six stores and 80 of Manage at three, all right; of the 75, 35 are wrong or can't be reached on the build before. The rollback steps tried in a clone, all eight on top of each other, every gate green after each. HQ: a new store copies the order cutoffs with the days, live since the evening of 12-25. His picks: under the new name by itself; a removed vendor's list closes; a name a new vendor has by now is that vendor's; the new words as written; #174, the number on the list that stays. Not run: Safari, a real phone, a rename in the same second as a save on the real database. |
| 2026-12-25 | Roll Play Fairfax live; one kind of line ending; app v0.49.0 | First night on schema v47 clean (13 of 13 closes, the one owed recap sent); the backup ran by itself again. Fairfax's two sides published (`c29f9b1`). LF in every copy (`df1b773`). v0.49.0: #158, #159 and #163 (an older value saved over a newer one), #164, #165, #145, #149 and Teas'n You's gold (#153). Five helpers in three rounds reviewed it in a browser; what was new and mattered was fixed before the canary, the older faults are #166 to #173. Live: canary rprfo and tnytf `45ca6b1` (Sebastian opened tnytf), the rest and the hub `f77a02e`; 67 gates, CI green; 31 phone checks and 80 of Manage on the live pages, 22 and 18 of them failing on the build before. His picks: refuse once and show theirs; dark text on the gold and on the green; the new words as written; a new store copies the cutoffs too (live the same evening). Not run: Safari, a real phone. |
| 2026-12-24 (afternoon, evening) | The HQ audit's last four: 6, 7, 17 and 18 | Live: schema v47 (smoke 66/66, public probe 225/225), HQ and rprfo `b682efc`, the other ten `8b19377`; 67 gates, CI green. HQ → Vendors renames, merges and removes a vendor name in the libraries, the running LTOs and what HQ remembers of each store, in one save, and follows a store that renames one itself. Edit store takes the time zone; a real store can be archived (no sign-in, close, recap or list) and brought back. A running LTO can be edited, with what it does at each store shown first; a finished one archived. Two reviews in a browser: 19 points, five serious, all fixed before the push. The step before "End this LTO" said the storage area is kept; it goes, and the step says so now. Old against new in PGlite: 1,106 calls and 4,800 random store saves, the same answers. Auto mode stopped the helper that was to run the SQL, and Sebastian's yes on a card settled it. No store, library or LTO row changed with the release; at 5:38 PM Sebastian set up Roll Play Fairfax with it. Read cold by four helpers: 20 points, all in. Detail: the last block of `docs/MOG_SessionHandoff_2026_12_24.md`. |
| 2026-12-24 (midday, afternoon) | The HQ audit: P0, and P1's Libraries part (8 to 16) | Live: schemas v45 and v46, HQ `14d5736` then `a21863f`, and every store's copy of `catalogEdit.js`; 65 gates, CI green. Two rounds of three helpers (build, review in a browser, fix): ten points found in each, all fixed before the push. "Set up stores from it" offers new stores only, copies areas, count order and days from a store you pick, and names everything in a last step; LTO Roll back needs the LTO's name typed; the Libraries page got a history, a guard on typing, bulk tools and CSV; a renamed library item stays the same item. No setup was run, no par or day made up, no store's data changed. 6, 7, 17 and 18 followed the same day (the row above). GitHub didn't start the nightly backup (billing). Detail: the last block of `docs/MOG_SessionHandoff_2026_12_24.md`. |
| 2026-12-24 (morning) | #144 and what came with it (#154 to #157); the Manage pages | Last night clean (the 12-23 cycle: 11 of 11 closes, three owed recaps sent). Fixing #144, the same fault turned up in more places: with one person alone, a bulk change undone, one item written over another, typing lost under a save; with two, a rename over someone else's change. Live: canary rprfo `f09fe63`, every store `b22741c`; 63 gates, CI green; 55 checks in Edge on the live canary, 37 of which fail on a store still on the build before. An independent review in a browser: 16 points, ten fixed before the canary (four were new with the fix), six older ones logged; four of the 16 were a change lost or misplaced, two of those still open (#162). No store was hit by #154, #155 or #157 (read live; the others leave no trace). At the close, three helpers read the open list against the code and this session's notes: #163 to #165 added, #153's plan corrected, this file's old text moved to the archive; then five read the new docs cold, and 36 points were put right. Tools: the gates side by side on a computer (189 s for the 63), one browser driver with 59 checks of the Manage pages' saves, two rules on save bugs in `mog-deploy-workflow`; usage may go to 95% of the week (his picks). Both scheduled tasks stay off (Sebastian). Detail: `docs/MOG_SessionHandoff_2026_12_24.md`. |

Older rows (2026-12-23, app v0.48.2, back to 2026-11-05): [docs/archive/MOG_CurrentState_history_2026_12_22.md](archive/MOG_CurrentState_history_2026_12_22.md).
