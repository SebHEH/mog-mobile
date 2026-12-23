# Session Handoff — schema v44 and the HQ page live, the first night on `close` version 9 clean

**Session date:** 2026-12-23 (began 2026-12-22 at 10:30 PM ET)
**Two sessions the same day: start at "Day session" at the bottom, its opening prompt replaces the one above it.**
**Session focus:** read the first night on `close` version 9, then ship the branch `next/v44-hq-gates`.
**Outcome:** both done. The 12-22 cycle closed clean at all 11 stores and both owed recaps went out. Schema v44, the HQ page and the two new gates are live; the branch is merged and deleted. App unchanged at v0.48.0 / store cache v95.
**Next session focus:** after Sunday 12-27, 8 AM ET: Rosslyn FOH's first unscanned-invoices email, then Sebastian's answers on the other nine stores and #115.

**STILL OUTSTANDING (since 2026-12-21):** TnY Rockville's pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE): 68 items on both sides, to settle before Rockville FOH's first count. Its answers were not read this session.

---

## What shipped

- **The first night on `close` version 9** (read 12-23, 8:07 AM): `mog.night_log` rows 584 to 596. A `close` ok at 11 of 11 between 12:00:05 and 12:00:14 AM. Rosslyn BOH logged 25 lines, its recap 2 of 2; Rosslyn FOH 1 line, 4 of 4; both on the first try. The other nine had nothing ordered, so they owed none.
- **Schema v44, live** ([supabase/schema_v44.sql](../supabase/schema_v44.sql), about 10:40 PM on 12-22, one call through the connector): #112, #113, #114, #119, #125, #129, #130. What each does is in the file's header and in CurrentState.
  - It went out before the night was read, on Sebastian's pick: the close calls none of the seven functions it replaces (read live), and no store had saved a count since 6:23 PM.
  - Read before sending: the seven live functions equal the repo (four differ only in line endings); no count-list row on the wrong vendor; highest count 253.
- **The HQ page, live** (`995bbce`): Edit store sends only what the form changed, says when a save may have gone through, and says when a BOH | FOH pair ends or starts; the Change PIN card names both sides (#112, #113, #114, #116).
- **Gates:** `build_output` (#81), `lists_fuzz`, `ui_pass` on a CRLF clone (#133), `tests/README.md` (#88): 63 gates.
- **Skills** (`4904358`, two picks): see Process lessons.

**What people notice:** a PIN changed in HQ signs out both sides of the location. An Undo that would put an item back on the wrong count list is refused and names the change to undo first; change 1335 at Founders BOH is one, on purpose.

**Rollback:** re-run each of the seven functions from the version the file's header names; for the page, `git revert a3fc28f ffd963c`, then `python build.py`.

## Validation

```
run_all: ALL PASS (63 gates)
run_pglite: ALL PASS            (smoke_v44.sql: 33/33 PASS, twice)
test_backup_role: ALL PASS
night_schedule: ALL PASS
smoke_v44.sql live: 33 of 33 rows PASS, nothing kept
check_api.sh live: 216 passed, 0 failed
live_hq: OK                     (the live page; against the page before it, 6 of 7 checks fail)
CI gates: success               (995bbce and d45b0e7)
```

Not run: a sign-in to the real HQ (the page was driven on the fake server), Safari, a real phone.

## Outstanding (carry forward)

1. **After Sunday 12-27, 8 AM ET:** read `mog.unscanned_runs` and `mog.night_log` (step `unscanned`) for `rprfo`. Then ask Sebastian about the other nine linked stores, and about **#115** (BOH and FOH share one MarginEdge unit, so an invoice goes to the older order of either side; at Rosslyn that can touch Webstaurant and Amazon). Never turn a store on without his yes. Undo at Rosslyn FOH: `update mog.stores set unscanned_on = false where slug = 'rprfo';`.
2. **TnY Rockville's pick sheet**, above.
3. **#111 on a real phone, once** (Sebastian): count at BOH in airplane mode, tap FOH, signal back on: "Offline counts from BOH synced".
4. **#124** (a second Sunday test email within 6 hours isn't sent): only in the drafts (`drafts/audit-lows-2026-12-22`: `hq_fixes.py`, the `core.mjs` part, and `hq_gates.py`, the `unscanned_invoices` part). Ship it with the next deploy of `close`, then delete that branch.
5. **For the stores:** Rosslyn BOH's chicken breast (par 4) and 18 more active Roll Play items are on no count list (the 12-22 audit's table).
6. **Left of #126:** the Blueprint renderer's path in **`.claude/skills/mog-session-handoff/SKILL.md`** names a folder that isn't on this computer.
7. **The skill lint fails on `mog-add-store` and `mog-supabase-schema`** (a `: ` in the description; `mog-add-store`'s is over 1,024 characters). A description edit is Sebastian's to confirm.
8. **Noticed, not changed:** a restored draft on the count screen waits for the next edit or Save; Shelf to Sheet's boxes touch, and its bar counts an item that only slid up a place as moved.
9. **When nothing above is due:** the LOWs of areas 4 to 8 in [MOG_Audit_2026_12_02.md](MOG_Audit_2026_12_02.md).

## Files touched this chat

- **Merged from the branch (written 12-22):** `supabase/schema_v44.sql`, its smoke and plants, `check_api.sh`, `template/hq/stores.js`, `hq/stores.js`, `tests/build_output.test.js`, `lists_fuzz.test.js`, `fake_supabase.js`, docs.
- **Docs:** CurrentState and its archive, both audits, the 12-22 handoff (one line: shipped), `CLAUDE.md` (import), this handoff.
- **Skills:** `mog-deploy-workflow` (SKILL.md, `scripts/live_hq.js`), `mog-supabase-schema`.
- **Outside the repo:** the live database (schema v44); the branch `next/v44-hq-gates` deleted.

## Process lessons

- **Before a schema file replaces a function, compare the live one with the repo's,** line endings removed: a raw hash differs on anything pasted from Windows, and a real live edit would be overwritten unseen. [→ mog-supabase-schema]
- **HQ has no canary, so its live page gets a browser test right after the push,** on the fake server. [→ .claude/skills/mog-deploy-workflow/scripts/live_hq.js]
- A background timer set for 12:20 AM died overnight with no output, and the check ran only the next morning: a night check belongs first in the next session, not in a timer. [→ C:/Users/RAD-SEB/.claude/projects/C--Users-RAD-SEB/memory/reminders-dont-wake-this-session.md]
- When the first step can't happen yet, check whether the next one depends on it and ask: v44 went out the same night because the close calls nothing it replaces. [→ one-off]
- A doc line said `tests/README.md` lists every gate; a quick loop showed 32 it doesn't. Check a doc claim like any other. [→ one-off]

**Skill gate:** two questions. "Keep the browser test of the live HQ page as a script?" → Keep it. "Compare live functions with the repo before sending a schema file?" → Add it. Both in `4904358`. Checked: the lessons above; Sebastian's picks (v44 that night, both edits, all as recommended); no rejected tool uses.

## Commits landed this session

```
4904358 Skills: live_hq.js tests the live HQ page on the fake server, right after a push since HQ has no canary (mog-deploy-workflow); before a schema file is sent, the live functions it replaces are compared with the repo's (mog-supabase-schema)
d45b0e7 docs: schema v44 and its HQ page live (2026-12-22; smoke_v44 33/33, probe 216/216; audit #81, #88, #112 to #114, #116, #119, #125, #129, #130, #133)
995bbce docs: the Blueprint page rendered with schema v44's rules
a3fc28f HQ, Change PIN: the card says both sides are signed out (audit #112; needs schema v44 live first)
f56da27 Gates: a page that isn't what build.py writes fails CI (audit #81); a fuzz over every catalog save, Undo and two people at once holds cards and count lists in step; ui_pass on a fresh Windows clone (#133); tests/README (#88, #126); HQ built
ffd963c HQ, Edit store: an old form sends only what it changed, a save whose answer was lost says what to do, and the card says when a BOH | FOH pair ends or starts (audit #113, #114, #116; needs schema v44 live first)
4443a70 Schema v44: a save or an Undo never leaves an item on the wrong count list, or removes an area or vendor that still has items; a PIN change signs out both sides; Edit store keeps what's left out and names a pair that ended or started; an impossible count is skipped; Store Reports' name is cut at 40 (audit #112 to #114, #119, #125, #129, #130; not run live yet, and only once app v0.48.0 is at every store)
```

## Opening prompt for next session

```
Read docs/MOG_CurrentState.md and docs/MOG_SessionHandoff_2026_12_23.md first, and run git pull.
Done 12-23: schema v44, the HQ page and two new gates live (63 gates); the first night on close version 9 clean (11 of 11 closes, both owed recaps sent). App v0.48.0 at all 11 stores. No branch is waiting to ship.
If Sunday 12-27, 8 AM ET has passed: read how Rosslyn FOH's email went (mog.unscanned_runs, and mog.night_log step unscanned), then ask me about the other nine linked stores and about #115 (one MarginEdge unit for BOH and FOH); never turn a store on without my yes.
If it hasn't: read last night's mog.night_log, then the LOWs of areas 4 to 8 in docs/MOG_Audit_2026_12_02.md.
#124 ships with the next deploy of close (the draft is on drafts/audit-lows-2026-12-22).
Still waiting on me: the TnY Rockville pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), and #111 tried once on a real phone.
```

---

## Day session — app v0.48.1, the LOWs of areas 4 to 8

**Session focus:** last night's log, then the LOWs of areas 4 to 8 in [MOG_Audit_2026_12_02.md](MOG_Audit_2026_12_02.md).
**Outcome:** both done. 26 LOWs closed (#80 in part), app v0.48.1 / store cache v96 at all 11 stores, HQ live with it. Ten more bugs turned up on the way: four fixed (#134, #139, #142, #143), six logged. 63 gates, CI green.
**Next session focus:** Rosslyn FOH's first unscanned-invoices email (Sunday 12-27, 8 AM ET); before it, the six logged bugs as one small release.

**STILL OUTSTANDING (since 2026-12-21):** TnY Rockville's pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE) had no answers this morning: 68 items on both sides, to settle before Rockville FOH's first count.

### What shipped

- **Manage** (`040a6dc`, `4fd53ed`): a session that ran out is renewed once under every call (#68); a save whose answer was lost, sent again, lands once (#69); errors in the person's language (#70); one set of danger reds (#71); no session token in an address (#72); F5, Back, a closed tab and the update pill ask over unsaved edits or recipients (#73).
- **App v0.48.1 / store cache v96** (`8aa20fe`): a vendor just counted reopened on its old number, and + stepped from it (#134).
- **HQ** (`2ad94d5`, live on push): #76 to #79, and #80 in part: a lost answer says it may have saved and the list is read again.
- **Review fixes** (`cbee58e`): a lost Receive or Ship in HQ keeps its order open; BOH | FOH, EN / ES and Exit manager over unsaved Manage edits no longer land on a 404 (#142); Vendors' Save reachable on a window 900 to 1147 px wide, off the screen since 11-01 (#143), and alive again after the PIN card (#139).
- **Tools and CI** (`6ed0824`, `5efc1b1`): #85, #86, #89 to #92. CI's time limit is 30 minutes, since a run takes up to 12.5.
- **Docs** (`30b1eae`, `545971a`): #96 to #104, #126. The working rules say the owner and the collaborator; Blueprint R7 and R15 reworded, no rule changed.
- **Live:** canary rprfo with HQ `06e94a0`, the other ten stores `50d3c02`. No schema file, no deploy of `close`, nothing written to the live database.
- **Skills** (`e82a5d7`, `f188af2`): see Process lessons.

**Rollback** (rehearsed in a clone: no conflict, the pages equal to those before): `git revert cbee58e 2ad94d5 8aa20fe 4fd53ed 040a6dc`, then `python build.py`, commit, push.

### Decided on cards (don't ask again)

- #104: the process text goes by role, names stay in the access table.
- Blueprint R15: "no other way into a store's app".
- A save in HQ gets an independent review; the update test stays in the deploy skill.

### Validation

```
run_all: ALL PASS (63 gates)
CI gates: success               (06e94a0, 50d3c02, 21f4d7e)
this release's scenarios, live: rprfo 10 of 10; rpr 10 of 10 (7 failed on it before the fan-out); HQ 5 of 5
live_boot: OK                   (11 stores, the hub, HQ)
live_manage: OK                 (rprfo, tnyr, leidtysonsf); live_signed_in, live_hq: OK
the update itself, rpr live:    v95 to v96 in 3.4 s
```

Not run: Safari, a real phone; the new save paths on the real database (the fake server only); the MarginEdge import with a conflict, and Needs review's Apply and Dismiss, in a browser. Three reviewers ran, not the four planned (usage); the tools and docs part was checked here.

### Outstanding (carry forward; replaces the morning's list)

1. **After Sunday 12-27, 8 AM ET:** read `mog.unscanned_runs` and `mog.night_log` (step `unscanned`) for `rprfo`. Then ask Sebastian about the other nine linked stores, and about **#115** (BOH and FOH share one MarginEdge unit). Never turn a store on without his yes. Undo at Rosslyn FOH: `update mog.stores set unscanned_on = false where slug = 'rprfo';`.
2. **TnY Rockville's pick sheet**, above.
3. **#111 on a real phone, once** (Sebastian): count at BOH in airplane mode, tap FOH, signal back on: "Offline counts from BOH synced".
4. **DONE later the same day (app v0.48.2, `718d9e8`, `0b2762a`; see CurrentState).** The six logged bugs, one small release (canary `rprfo` first; the HQ ones, #136, #140 and part of #141, are live on push, and #136 touches a save). Each has its fix in [MOG_Audit_2026_12_22.md](MOG_Audit_2026_12_22.md): #135 first (a manager with no signal is told the code was wrong), #137 (`FORCE_CLIENT_RELOAD` to false; never change `FORCE_RELOAD_ID`), #136, #138, #140, #141.
5. **#124** with the next deploy of `close`: the draft is on `drafts/audit-lows-2026-12-22` (`hq_fixes.py`, the `core.mjs` part, and `hq_gates.py`, the `unscanned_invoices` part). Then delete that branch.
6. **#80's request id** with the next Happy Supply schema file; **#93 to #95** (the retired Apps Script) need a spec first.
7. **For the stores:** Rosslyn BOH's chicken breast (par 4) and 18 more active Roll Play items are on no count list (the 12-22 audit's table).
8. **The skill lint fails on `mog-add-store` and `mog-supabase-schema`** (a `: ` in the description; `mog-add-store`'s is over 1,024 characters). A description edit is Sebastian's to confirm.
9. **Noticed, not changed:** a restored draft on the count screen waits for the next edit or Save; Shelf to Sheet's boxes touch, and its bar counts an item that only slid up a place as moved.

### Files touched

- **Source:** `template/index.html`, `template/sw.js`, `template/editor/` (nine files), `template/hq/` (four), `apps-script/` (EditorHome, EditorShell, OrderHistory), `build.py`, `.github/workflows/gates.yml`.
- **Generated:** the 11 store folders and `hq/`.
- **Tests:** checks added to existing gates, no new gate.
- **Docs and skills:** both audits, the audit map, CurrentState and its archive, the Blueprint, Project notes, file inventory, README, ONBOARDING, `CLAUDE.md`; five `mog-*` skills' text or scripts, and `mog-deploy-workflow` with `scripts/live_update.js`.
- **Outside the repo:** five of Claude's memory notes for this repo still described the Sheets; corrected.

### Process lessons

- **A live check that passes on the old version too proves nothing.** Run it on a store still on the old build while the canary runs, with answers as slow as a phone's. [→ mog-deploy-workflow]
- **A save in HQ needs a reviewer who didn't write it:** every gate passed on a fix that moved the page to the next order after a lost Receive. [→ mog-deploy-workflow]
- **Watch the update itself,** from a browser that still holds the old version; it also showed why a first visit isn't ready for offline (#137). [→ .claude/skills/mog-deploy-workflow/scripts/live_update.js]
- **A fix in the shared shell is driven on every page that uses it:** after the PIN card, Save came back by itself on Items and stayed grey on Vendors. [→ tests/manage_pages.test.js]
- **A relative address set by a click inside a frame resolves against the frame's page,** not the app's (#142). [→ tests/side_switch.test.js]
- A system change makes Claude's own memory notes wrong too: these still sent sessions to the Sheets a month after they went. [→ C:/Users/RAD-SEB/.claude/projects/C--Users-RAD-SEB-Documents-GitHub-mog-mobile/memory/mog_architecture.md]

**Skill gate:** two questions. "Extend the review rule to saves in HQ?" → Extend it. "Keep the update test in the deploy skill?" → Keep it. Both in `f188af2`; the first lesson had gone in earlier (`e82a5d7`). Checked: the lessons above, this repo's skills, the memory index; Sebastian's picks (nine helpers, names by role, R15 narrowed: all as recommended); no rejected tool uses.

### Commits landed

```
f188af2 Skills: a save in HQ gets an independent review; live_update.js
21f4d7e docs: audit #104 closed
545971a docs: the working rules by role (#104); Blueprint R15
e82a5d7 Skills: a live check has to fail on a store still on the old build
c64f7b1 docs: v0.48.1 at every store; #134 to #143 logged
50d3c02 App v0.48.1 at every store: the ten after the canary
06e94a0 App v0.48.1 at the canary rprfo, and HQ
5efc1b1 Tools and docs: the page scan counts what a page's includes define
cbee58e Review of this release (#139, #142, #143, HQ's lost Receive and Ship)
30b1eae docs: the Blueprint, README, Project notes and inventory match the system of today (#96 to #103, #126)
6ed0824 Tools: build.py, wait_live.py, the two scans, CI (#85, #86, #89 to #92)
2ad94d5 HQ (#76 to #80)
8aa20fe App v0.48.1 (#134); store cache v96
4fd53ed Manage (#71, #72, #73)
040a6dc Manage (#68, #69, #70)
```

### Opening prompt for next session

```
Read docs/MOG_CurrentState.md and the "Day session" block of docs/MOG_SessionHandoff_2026_12_23.md first, and run git pull.
Done 12-23: app v0.48.1 (cache v96) at all 11 stores and HQ, the LOWs of areas 4 to 8 closed; 63 gates, CI green. No branch is waiting to ship.
If Sunday 12-27, 8 AM ET has passed: read how Rosslyn FOH's email went (mog.unscanned_runs, and mog.night_log step unscanned), then ask me about the other nine linked stores and about #115 (one MarginEdge unit for BOH and FOH); never turn a store on without my yes.
If it hasn't: read last night's mog.night_log, then fix #135 to #138, #140 and #141 (docs/MOG_Audit_2026_12_22.md) as one small release, canary rprfo first.
#124 ships with the next deploy of close (the draft is on drafts/audit-lows-2026-12-22).
Still waiting on me: the TnY Rockville pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), and #111 tried once on a real phone.
```
