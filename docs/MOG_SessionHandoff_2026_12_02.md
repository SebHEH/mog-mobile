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

## Opening prompt for next session

```
Read docs/MOG_CurrentState.md, docs/MOG_SessionHandoff_2026_12_02.md and docs/MOG_Audit_2026_12_02.md first, and run git pull.
Live since 12-02: app v0.37.0 / cache v83 at every store (backup items in a box at the bottom of the backup vendor's list, Order here; Add an item only for items the vendor doesn't carry). The audit has areas 1 to 3 swept (#38 to #65); areas 4 to 8 are "not yet" in docs/MOG_AuditMap.md.
Work through the findings, HIGH first: #57 (revoke the retired mog_sync_* functions: a schema v30 on my go, then smoke and check_api), #43 (sign-out must not delete unsent counts), #44 (an app left open overnight must take the new day). App fixes go to the canary rprfo first. Ask #39 and #58 as decisions when we reach them. Re-probe any PLAUSIBLE item before fixing it.
```
