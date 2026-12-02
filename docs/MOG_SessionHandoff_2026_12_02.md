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

## Opening prompt for next session

```
Read docs/MOG_CurrentState.md, docs/MOG_SessionHandoff_2026_12_02.md (both parts) and docs/MOG_Audit_2026_12_02.md first, and run git pull.
Live since 12-02: app v0.38.0 / cache v84 at every store (the backup box with Order here; Sign out keeps unsent counts and drops the manager PIN; Today takes a new day), schema v30 (the retired mog_sync_* functions closed to the public key), Edge Function close version 6 (the relay call gives up after 20 s).
Keep working through the audit: #38 (alert the maintainer when a close fails or a recap gives up), #45 and #46 (the offline save queue), #48 (the phone's UTC "today"), then #59 to #61. App fixes go to the canary rprfo first; a close change is deployed through a helper with a byte compare (mog-deploy-workflow). Ask #39 and #58 as decisions when we reach them; re-probe any PLAUSIBLE item before fixing it. Areas 4 to 8 of docs/MOG_AuditMap.md are still to sweep.
```
