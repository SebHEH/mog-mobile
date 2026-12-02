# Session Handoff — backup items on the count screen; audit started

**Session date:** 2026-12-02
**Session focus:** pull the latest, make a backup vendor's items hard to miss (they hid in "+ Add an item"), then start a whole-repo audit.
**Outcome:**
- App v0.37.0 / store cache v83 is live at every store: each backup vendor's list now ends with a box of the items it backs up, with **Order here**.
- The audit is under way: the map is redrawn in eight areas, three areas are swept, and there are 28 findings (#38 to #65), three of them HIGH.
**Next session focus:** work through the audit's HIGH and MED findings (#43, #44, #57 first), then sweep areas 4 to 8.

---

## Section A: backup items on the count screen (app v0.37.0)

### What shipped
- **The problem, measured:** with its main vendor ordered too, a backup's items showed only inside "+ Add an item". Rosslyn BOH's B&T list carries 37 items, 36 of them Chef Center's, and showed 1 row on Wed, Fri and Sun. On a main vendor's day off the items already listed on the backup, unmarked.
- **Decided (Sebastian, from three mockups side by side,** https://claude.ai/artifact/5ciHTQXgZDT6aK3YyZWa5G): option A, a box per main vendor at the bottom of the list ("Usually from Chef Center · 36") with **Order here** on each row. Not count boxes (whichever list counted first would take the order, against R35) and not a top banner (still a tap away). On a main vendor's day off: leave as is (no badge), against the recommendation.
- **Built** (`template/index.html`):
  - `listSplit_` also returns the hidden backups (`backups`: item, home, the count it has on another list today) and the badge rows (`away`).
  - `backupSectionHtml_` draws one box per main vendor (grouped case-insensitively); `bkSig_` redraws it on the 10-second refresh.
  - Order here reuses `showBackupHere_` (kept on that phone for the day); the moved row gets a "Backup today" badge and "usually from Chef Center".
  - A backup already counted on another list shows that count instead of the button, so it's ordered once.
  - "+ Add an item" lists only items the vendor doesn't carry. New EN/ES strings.
- **Gate `count_lists`:** the section, the badge, the add sheet; 8 new planted defects, 28 controls. 45 gates.
- **Checked:** the preview server in Edge (English and Spanish; Order here moves the row up; counted-elsewhere rows show the count); live rprfo boots to the PIN screen with no calls before sign-in.
- **Live:** canary rprfo `f055d64`, then the other nine and `leidtyson` `f65fb55`; CI green on both. Blueprint R35 and the KM brief updated.

### Outstanding (carry forward)
1. **Not seen on a real phone yet.** rprfo's Transfer list shows its 5 Elpis Wholesale backups in the box on Wednesdays and Fridays (both vendors ordered).

## Section B: the audit (`docs/MOG_Audit_2026_12_02.md`)

### What shipped
- **The map** ([docs/MOG_AuditMap.md](MOG_AuditMap.md)) redrawn for the Supabase-only system in eight areas; the July manifest is superseded and the October audit's rows never landed.
- **Baseline at `b99607e`:** 45 gates, every PGlite suite, the PWA scanner and a fresh build all clean.
- **The October items (#20 to #37) re-checked:** #20, #22, #30 fixed; #23 closed by the new map; #27, #33, #35, #37 moot. #21 is CONFIRMED still open (an unbuilt template change passed all 45 gates in a scratch worktree). The rest are carried under new numbers.
- **Areas 1 to 3 swept** at `fcd01d9`, each by one helper on a cheaper model, with probes running the real code. The main session re-read the code for every HIGH item and for all of area 3.
  - Area 1, store app: #43 to #56.
  - Area 2, Supabase functions: #57 to #65.
  - Area 3, nightly close and recap: #38 to #42.
- **HIGH:**
  - **#43** Sign out deletes the offline save queue with no warning.
  - **#44** An app open overnight keeps yesterday's Today list (the refresh drops a new date).
  - **#57** The retired `mog_sync_*` functions are still granted to the public key. With a Sheet's sync key they move a store's cycle to 2099 and delete counts, or lock its phones out.
- **DECISION items:** #39 (a recap that reached some recipients counts as sent) and #58 (anyone can keep a store locked out; one manager PIN shared by 11 stores).

### Outstanding (carry forward)
1. **Areas 4 to 8 not swept:** Manage pages, HQ and Happy Supply, build/deploy/CI/gates (#21, #34 go there), the retired Apps Script, docs. Each row in the map says "not yet".
2. **Fixes not started.** #57 needs a schema file (v30) run on the maintainer's go; #43 and #44 are app changes (canary rprfo first).
3. The audit's probes were scratch and are gone: re-probe a PLAUSIBLE item before fixing it.

## Files touched this chat

- **App:** `template/index.html`, `template/sw.js` (v83); every store's `index.html` and `sw.js` and `leidtyson/` are generated.
- **Gate:** `tests/count_lists.test.js`.
- **Docs:** `docs/MOG_AuditMap.md`, `docs/MOG_Audit_2026_12_02.md` (new), `docs/MOG_LogicBlueprint.md` and `.html` (R35), `docs/MOG_OrderingApp_KM_Brief.md`, `docs/MOG_CurrentState.md`, `docs/MOG_ProjectNotes.md` (two preview facts), `CLAUDE.md` (the handoff import), this handoff.
- **Outside the repo:** the mockup canvas (claude.ai artifact above).

## Process lessons

- **A `wait_live.py` run timed out (exit 2) although everything was fine:** GitHub queued the fan-out's `gates` run about 20 minutes after the push, past the script's 10-minute CI wait. The runs API showed it in progress, and it passed. [→ mog-deploy-workflow, .claude/skills/mog-deploy-workflow/scripts/wait_live.py]
- **The area-1 audit found two kinds of bug `mog-pwa-audit` doesn't list:** what sign-out wipes or keeps (it deletes the unsent save queue; it keeps the manager PIN and the editor token), and a background refresh that silently drops a new day's answer. [→ mog-pwa-audit]
- **A background command piped through `| tail` leaves its output file empty until it exits;** run it with `python -u` and no pipe when you need progress. [→ one-off]
- **The store app scrolls inside its own container, so a full-page Playwright screenshot shows only the first screen;** scroll the target into view first. The "Who's counting?" sheet also blocks scripted clicks until `#name-skip` is clicked. [→ docs/MOG_ProjectNotes.md]
- **To test whether CI catches something, plant it in a scratch `git worktree`, not the working copy,** so helpers reading the files see no change; a `node_modules` junction in it must be removed with `rmdir` before `git worktree remove --force`. [→ one-off]
- The heredoc-backslash hook blocked one Python patch again; it went through a script file (the rule is already in this computer's home-folder memory). [→ one-off]

**Skill gate:** two questions. "wait_live.py timed out on a late CI run: change the script?" → Apply (`--ci-timeout`, default 30 minutes, a time-out says whether the run had started; tested live, exit 0). "Add lenses 10 and 11 to mog-pwa-audit?" → Apply. Both in `a37ac4c`. Checked: the lessons above; Sebastian's picks this session (option A as recommended; "Leave as is" on off days against the recommended badge, a design call recorded in Blueprint R35, not a skill lesson); the tool calls refused by the heredoc hook (one-off, already in memory).

## Commits landed this session

```
a1aeeeb docs: audit 2026-12-02, areas 1 (store app) and 2 (Supabase) swept: #43 to #65
3889ce6 docs: audit 2026-12-02, area 3 (nightly close and recap) swept: #38 to #42; #21 confirmed open
fcd01d9 docs: audit 2026-12-02 started: the map redrawn in eight areas, baseline, the October items re-checked
b99607e docs: backup items on the count screen live (app v0.37.0 at every store)
f65fb55 Fan-out: backup items on the count screen at the other nine stores and leidtyson (app v0.37.0, cache v83)
f055d64 Backup items on the count screen, not in Add an item (canary rprfo; app v0.37.0, cache v83)
```

## Later session — audit fixes, HIGH first

### What shipped
- **#57, schema v30 live** (connector, on Sebastian's go): execute revoked from public, anon and authenticated on all 19 public `mog_sync_*` functions (the audit had counted 16); the functions stay, rollback is a re-grant. smoke_v30 6/6 live; `check_api.sh` 173/173 (each sync probe now expects HTTP 401 / `42501`); PGlite all pass, the older rows that checked a sync function was open skipped in `run_pglite.mjs` with the reason; 2 planted defects caught (`f8428d7`).
- **#43, #47, #44, app v0.38.0 / cache v84** (canary rprfo `723e328`, CI green, boots clean; the rest `2e9d626`, live, CI green):
  - Sign out keeps the save queue (counts saved offline, not sent yet) and asks first when any are waiting; they send at the next sign-in on that phone (Blueprint R14).
  - Sign out drops the manager PIN, manager mode and the Manage session token.
  - A Today refresh bringing a new date loads Today with it instead of dropping it.
  - New gate `signout_newday` (6 controls), 46 gates.
- **#40, the close's relay call gives up after 20 s** (`2e51662`): `relayMailer` races each call against `RELAY_TIMEOUT_MS` and aborts it; a hung call isn't retried at once. Gate `mail_relay` 23 controls. The Edge Function `close` redeployed as version 6 by a helper agent; its three files re-read and byte-identical to the commit (checked again here), 401 without the secret.

### Outstanding (carry forward)
1. **Next findings** (docs/MOG_Audit_2026_12_02.md): #38 (an alert when a close fails or a recap gives up), #45 and #46 (the offline queue: an older save overwriting a newer one; a refused head blocking the rest), #48 (the phone's UTC "today"), #59 to #61 (recipients saved over each other; count and editor input bounds).
2. **Decisions:** #39 (a recap that reached some recipients counts as sent) and #58 (the PIN lockout; one manager PIN for 11 stores).
3. **Areas 4 to 8 not swept** (docs/MOG_AuditMap.md).
4. **Not seen on a real phone:** the backup box (app v0.37.0) and the Sign out question (v0.38.0).

### Process lessons
- **Revoking a function breaks older smoke rows that assert it's open,** because PGlite runs every smoke file against the newest schema; they were skipped with the reason, as the schema skill already says for a retired rule. [→ one-off]
- **PostgREST answers the publishable key on a revoked function with HTTP 401 and `42501`,** not 404. [→ docs/MOG_SupabaseMigration.md]
- **`plant.py --work` with forward slashes crashed `mklink /J`.** [→ .claude/skills/mog-supabase-schema/scripts/plant.py]
- **Deploying the close means passing 75 KB of text;** a helper agent did it and a hash compare of the read-back proved it. [→ mog-deploy-workflow]
- **A plant that trips the schema file's own guard** (v30 refuses to run unless it finds 19 functions) shows as "MISSED: broken plant"; that is the guard working, not a gap. [→ one-off]

**Skill gate:** two questions. "Fix plant.py for forward-slash paths?" → Apply (tested with today's plants). "Deploy the close through a helper with a byte compare, in mog-deploy-workflow?" → Apply. Both in `829b2ce`. Checked: the lessons above; Sebastian's answers this stretch (v30's go, both lessons as recommended); no rejected tool calls.

### Commits landed in the later session
```
829b2ce Skills: plant.py takes a --work path with forward slashes; mog-deploy-workflow deploys the close through a helper with a byte compare
2e51662 The nightly close gives up on a relay call after 20 seconds (audit #40)
2e9d626 Fan-out: Sign out keeps unsent counts, drops the manager PIN; Today takes a new day, at the other nine stores and leidtyson (app v0.38.0, cache v84)
723e328 Sign out keeps unsent counts and drops the manager PIN; Today takes a new day (audit #43, #47, #44; canary rprfo; app v0.38.0, cache v84)
f8428d7 Schema v30: the 19 retired mog_sync_* functions closed to the public key (audit #57; live)
2b44b9c docs: session handoff 2026-12-02 — backup items on the count screen; audit started
a37ac4c Skills: wait_live waits 30 minutes for a late CI run and says why it timed out; mog-pwa-audit lenses 10 and 11 (what sign-out wipes and keeps; a refresh that drops a new day)
```

## Later session (night) — audit fixes continued: #38, #45, #46, #48, #39, #59 to #61

### What shipped
- **#38, schema v31 + the close version 7** (`fd54825`; v31 through the connector on Sebastian's go: smoke_v31 22/22, `check_api.sh` 178/178; PGlite all pass, 11 planted defects caught). `mog.night_problems` names a `close_direct` store whose cycle is still behind an hour after its midnight (Sebastian picked 1 AM store time) and a recap that gave up after 3 tries; `night_due`'s `alert` step makes the close claim them and send one email to `mog.backup_watch.alert_to` with the last error and what to do (once a day while it lasts, an hour after a failed send; the relay key is the day and the problems). `mog.night_alerts` is the record. The close deployed as version 7 by a helper, byte-identical to the commit (re-checked here), 401 without the secret. `mog.night_alert_test()` created through the connector (only that function, on Sebastian's go) and one [TEST] alert sent: the relay answered OK; whether it reached the inbox is not confirmed.
- **Sebastian's question, Order history gaps:** measured cycles 11-16 to 12-01: every close ok, each day's lines equal what the close logged, every line from a saved count, no count saved after its day closed. The gaps are days with no saved count: TnY Tysons BOH none in 45 days although its store PIN signed in three times on 12-02 (Top Enterprise, 11 items, is a Wednesday vendor); TnY Tysons FOH none since 11-15; RP Tysons FOH and TnY Rockville FOH none; Rockville BOH 1; Founders FOH 1 day. Recorded in CurrentState.
- **#45, #46, #48, app v0.39.0 / cache v85** (template `d48761d`, `89dc05c`; canary rprfo `73a2606`, the rest `e05294d`; CI green):
  - #45: while counts saved offline are queued or being sent, a live save goes into the queue behind them (`saveBehindQueue_`); counts merged into an entry on its way bump its `rev` and go again. Checked end to end in Edge on the preview: the slow queued 5 landed first, the 6 typed during it last, the server held 6.
  - #46, re-probed first: the live save never answers "Unknown vendor" (that was `/exec`). Narrowed to the server's content refusals (`isSaveRefusal_`): such an entry is set aside, named on the offline strip, retried at the next app start or reconnect; a direct save drops its older values.
  - #48: `todayStr_` is the phone's own day (`localYmd_`), `daysAgoStr_` counts calendar days; the cutoff warning, History's Today / Yesterday, the count screen's fallback date and the 30-day windows use them.
  - Gates `offline_queue` (9 controls), `local_today` (4); `phone_harness.js` and `pwa_direct` slice the two new helpers.
- **Decisions (Sebastian):** #39 retry who it missed; #58 leave as is.
- **#39, #59, #60, #61, schema v32** (`5c95126`; run by a helper through the connector on Sebastian's go: smoke_v32 21/21; `check_api.sh` 181/181; PGlite all pass, 11 planted defects caught; two smoke_v23 rows that pinned the old partial-send rule skipped in `run_pglite.mjs` with the reason):
  - #39 `night_recap_done`: a try that missed anyone is "try again" until the third, then "partly sent"; the log row is OK only when nobody was missed.
  - #59 `mog_recipients_save2(token, list, before, gm_edit)`: CONFLICT with the list now when the stored list differs (`mog.recipients_sig`). The old `mog_recipients_save` stays for older app versions.
  - #60 `mog.upsert_counts`: the current cycle and the 7 days before it, the store's items once `editor_direct`, on hand 0 to 100000. Measured first: no unknown item since 11-25 (484 older rows are items taken out of the catalog after they were counted).
  - #61 table checks on `mog.items` (par 0 to 100000; pack 100, SKU 300, category 100, notes 2000), so `editor_apply_ops` (whose body has `delete`) wasn't redefined.
- **#59, #49, app v0.40.0 / cache v86** (canary rprfo `e2e3ae7`, boots clean; the rest `8ac772e`; CI green): Recipients keeps the list as loaded (`adoptRecipients_`) and sends it; on CONFLICT it reloads and asks for the change again; Remove takes off the row confirmed. Gate `recipients_conflict` (5 controls); `night_close` gained a partial-send scenario. 50 gates.
- **Blueprint** R12 (partial sends, the alert) and R14 (order, set-aside lists, the server's day window), stamp `8ac772e`.

### Outstanding (carry forward)
1. **Look for the [TEST] alert** in the backup watch's inbox: "[TEST] MOG night: close not run at Test store; recap not sent for Test store" (sent about 6:17 PM ET).
2. **Teas'n You Tysons BOH:** no count saved in 45 days though its store PIN signs in; worth asking its KM what they see (Sebastian's call; drafts only).
3. **Audit, next:** the LOW items of areas 1 to 3 (#41, #42, #50 to #56, #62 to #65); then sweep areas 4 to 8 ([docs/MOG_AuditMap.md](MOG_AuditMap.md)). Later: close the old `mog_recipients_save` once no phone runs an app before v0.40.0.
4. **Not seen on a real phone:** the backup box (v0.37.0), the Sign out question (v0.38.0), the offline strip naming a refused list (v0.39.0), the Recipients CONFLICT notice (v0.40.0).
5. `night_schedule.sql` in the repo holds `mog.night_alert_test()`; live has it already (created alone), so a later full paste of the file changes nothing.

### Files touched (this block)
- **Supabase:** `supabase/schema_v31.sql`, `schema_v32.sql` (new), `supabase/tests/smoke_v31.sql`, `smoke_v32.sql` (new), `check_api.sh`, `run_pglite.mjs`, `night_schedule_pglite.mjs`, `supabase/night_schedule.sql`, `supabase/functions/close/core.mjs`, `index.ts`.
- **App:** `template/index.html`, `template/sw.js` (v85, v86); every store folder generated.
- **Gates:** `tests/night_alert.test.js`, `offline_queue.test.js`, `local_today.test.js`, `recipients_conflict.test.js` (new); `fake_supabase.js`, `phone_harness.js`, `pwa_direct.test.js`, `backup_watch.test.js`, `recipients_people.test.js`, `night_close.test.js`.
- **Docs:** `docs/MOG_Audit_2026_12_02.md`, `MOG_CurrentState.md`, `MOG_FileInventory.md`, `MOG_SupabaseMigration.md`, `MOG_LogicBlueprint.md` and `.html`, `MOG_ProjectNotes.md`, this handoff.

### Process lessons
- **A schema file run through the connector can't redefine a function whose body says `delete`** (`editor_apply_ops`); table checks reached the same rule for every writer without it. [→ mog-supabase-schema]
- **Before a version refuses or skips values the server used to take, query the live rows it would touch:** #60's "skip unknown items" looked risky at 484 rows until they turned out to be items deleted after counting. [→ mog-supabase-schema]
- **A new server refusal of a count save must be one the app's queue knows (`isSaveRefusal_`), or a queued save that meets it blocks every save behind it on phones still on the old app;** v32 skips such rows instead of refusing them. [→ mog-supabase-schema]
- **A helper the sliced `api()` calls must be in every harness that slices it** (`tests/phone_harness.js` and `pwa_direct.test.js`'s `PHONE_FNS`): `pendingSaves_` broke four gates until added. [→ docs/MOG_ProjectNotes.md]
- A planted-defect anchor in `backup_watch` stopped being unique when `runAlert` repeated its line; re-anchored. [→ one-off]
- The heredoc-backslash hook blocked two Python patches; they went through script files. [→ one-off]

**Skill gate:** one question. "Fold the three schema lessons into mog-supabase-schema?" → Apply all three (Rules learned here: the `delete` word and table checks; query the live rows before refusing or skipping; a new count-save refusal must be in `isSaveRefusal_`, else skip). The harness fact went to docs/MOG_ProjectNotes.md (CI and tests). Checked: the lessons above; Sebastian's picks this block (#38 at 1 AM, v31 and v32 go, #39 retry, #58 leave as is, the test alert); no rejected tool calls (two heredoc-hook blocks, one-off).

### Commits landed (this block)
```
8ac772e Fan-out: recipients saved over each other answer CONFLICT; Remove takes off the row confirmed, at the other nine stores and leidtyson (app v0.40.0, cache v86)
e2e3ae7 Canary rprfo: recipients saved over each other answer CONFLICT; Remove takes off the row confirmed (audit #59, #49; app v0.40.0, cache v86)
5c95126 Schema v32: a recap that missed someone is tried again; recipients saved over each other answer CONFLICT; count saves and item edits bounded (audit #39, #59, #60, #61, #49; template only, built with the canary)
e05294d Fan-out: the offline queue keeps counts in order and sets a refused list aside; today is the phone's own day, at the other nine stores and leidtyson (app v0.39.0, cache v85)
73a2606 Canary rprfo: the offline queue keeps counts in order and sets a refused list aside; today is the phone's own day (audit #45, #46, #48; app v0.39.0, cache v85)
89dc05c The phone's "today" is its own day, not the UTC date (audit #48; template only, built with the canary)
d48761d The offline save queue: a live save waits behind queued counts; a refused list is set aside (audit #45, #46; template only, built with the canary)
f314300 docs: v31 and the close version 7 live (audit #38); Order history gaps checked
fd54825 Schema v31 and the close: an email to the maintainer when a close is stuck or a recap gives up (audit #38; v31 live)
```

## Opening prompt for next session

```
Read docs/MOG_CurrentState.md, docs/MOG_SessionHandoff_2026_12_02.md (all three parts) and docs/MOG_Audit_2026_12_02.md first, and run git pull.
Live since 12-02 (night): schema v32 (a recap that missed someone tried again; mog_recipients_save2 with CONFLICT; count saves bounded; checks on mog.items), app v0.40.0 / cache v86 at every store (the offline queue keeps counts in order and sets a refused list aside; the phone's own day; Recipients CONFLICT), schema v31 + Edge Function close version 7 (an email to the maintainer when a close is still due at 1 AM or a recap gave up).
Ask me first whether the [TEST] night alert reached my inbox. Then keep working through the audit: the LOW items of areas 1 to 3 (#41, #42, #50 to #56, #62 to #65), then sweep areas 4 to 8 of docs/MOG_AuditMap.md. App fixes go to the canary rprfo first; a close change is deployed through a helper with a byte compare; a schema file runs on my go (no `delete` in it, or I paste it).
```
