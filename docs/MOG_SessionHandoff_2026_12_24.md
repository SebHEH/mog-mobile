# Session Handoff — app v0.48.2, and the Manage pages' save fixes

**Session date:** 2026-12-24 (began 2026-12-23, 12:27 PM ET)
**Session focus:** the six bugs left from the 12-23 day session (#135 to #138, #140, #141), then the next one on the list, #144.
**Outcome:** both are live at all 11 stores: app v0.48.2 / store cache v97 with HQ (12-23, evening), and the Manage pages' saves (12-24, morning: #144, with #154 to #157 found on the way). 63 gates, CI green.
**Next session focus:** #158, #159 and #163, an older value saved over a newer one. The cases that fail today, and a fix for the first two, wait on a draft branch ("Where to start", below).

**STILL OUTSTANDING (since 2026-12-21):** TnY Rockville's pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE) has no answers (read 12-24, 9:23 AM ET): 68 items on both sides, to settle before Rockville FOH's first count.

---

## Section A: app v0.48.2 and HQ (12-23)

- **What people notice:**
  - no signal: a manager who opens a store keeps the PIN and reads that the server can't be reached, not that the code was wrong (#135);
  - a PIN changed in HQ: an unsaved Manage edit stays and saves after the new PIN (#138);
  - a first visit to a store is ready for offline use at once, and the first tap on a Manage page opens it (#137);
  - HQ: a save in Stores touches its own store only, the Stores page no longer runs past a phone's edge, a failed load offers Try again (#136, #141), and Who took what lists its months by New York's date (#140).
- **Found by the reviews, fixed before the canary:** a store PIN typed with still no signal came back in manager mode; in HQ, a Ship or Receive with no answer, pressed again after a Stores save, went to the next store's order. The second was live before this release. It could only reach Happy Supply orders, and none has ever been sent (read 12-24), so none was hit.
- **Live:** canary `rprfo` and HQ `718d9e8`, every store `0b2762a`. No schema file, no deploy of `close`.

## Section B: the Manage pages' saves (12-24)

- **#144 as logged was one case.** The same fault, an older value saved over a newer one, turned up four more times in Manage (#154 to #157, two of them HIGH), and three more are open: Needs review (#158), the count screen's item sheet (#159), Cancel after an import from MarginEdge (#163). HQ and three smaller screens haven't been looked at for it (Outstanding, 6).
- **Now, in Items and Vendors:**
  - the open item or vendor follows every fresh list while nothing is typed in it (except after that Cancel, #163);
  - the panel is locked while a save is out, and a click on another row waits for the answer;
  - a bulk change asks about unsaved typing first;
  - a rename saved with another change keeps what someone else saved meanwhile (`catalogEdit.js` `mergeReplay`).
- **The independent review, in a browser:** 16 points; ten fixed before the canary (four were new with the fix), six older ones logged. Four of the 16 were a change lost or put in the wrong place, and two of those are still open (#162). The reports in the chat that morning said "none of them a lost change": that was wrong.
- **No store was hit** by #154, #155 or #157 (the live change log, read 12-24).
- **Live:** canary `rprfo` with HQ's copy of `catalogEdit.js` `f09fe63`, the rest `b22741c`. Editor pages only: no app version, no cache bump.

## Section C: the scheduled tasks on Sebastian's computer (12-23, evening)

- `mog-mobile-claude-ready-2` (takes a GitHub issue labelled `claude-ready`, opens a pull request) is registered, every 30 minutes, in the right folder with Worktree on. **It is OFF, and so is the weekly Rosslyn Asana review, by Sebastian's choice. Don't switch either on, or connect the free check, unless he asks.**
- Its free check, `~/.claude/hooks/claude_ready_gate.py`, is built and not connected. How to connect it: Claude's memory note `project_claude_ready_task.md`.

## Section D: tools, rules and the open list (12-24)

- **Usage:** a session stops at 95% of the weekly limit, for good (his `~/.claude/CLAUDE.md`; it was 80%). The 5-hour line stays at 70%.
- **`node tests/run_all.js`** runs up to six gates at once on a computer: 189 s for the 63. On GitHub one at a time, as before.
- **One browser driver, `drive.js`,** under `live_manage.js` and `live_signed_in.js` (three copies of it are now two; `live_hq.js` keeps its own). `live_manage.js` grew from one scenario to 59 checks of what the Manage pages save, in about half a minute.
- **Two rules in `mog-deploy-workflow`:** a change to a save in Manage gets an independent review, like sign-in, counts and HQ; before a save bug is fixed, the same fault is looked for in every other way the app saves.
- `wait_live.py` says "PAGES LIVE" the moment it is, not when CI ends; `live_boot.js` no longer flags a request the page itself dropped.
- **The open list was read against the code and this session's notes** by three helpers:
  - #163 had been filed as a small one inside #161; #164 and #165 are new; twelve small points and eight wrong or incomplete statements went into the entries they belong to;
  - the gold's plan (#153) couldn't have shipped as written: it is one release now, with the hub's two files at the fan-out;
  - `docs/MOG_CurrentState.md` went from 60 KB to 23 KB: its old text is word for word in `docs/archive/MOG_CurrentState_history_2026_12_24.md`.
- **Then these docs were read cold** by four helpers who hadn't written them, and a fifth tried to refute what they found: 36 of 46 points stood (most of the others were doubles), and all 36 are in. The ones that mattered: the rollback of v0.48.2 broke the gate runner, #163 was described so that its test would have passed on the broken build, and two libraries the docs called empty had been filled that morning.

---

## Where to start: #158, #159 and #163

#158 and #159 were driven on today's build on 12-24, then on a copy with a fix: 11 of 15 checks wrong before, all 15 right after. The branch **`drafts/pars-158-159`** holds all of it, sources only:

- `fad12ba`: the fix for #158 and #159. `597c474`: two lines for #165, on top of it. `88aff59`: the gate `pwa_direct`, whose planted fault sits on a line `597c474` changes. All 63 gates pass with the three.
- The cases, each run on today's build and with both fixes: `drafts/pars.js` (#158, #159), `p163.js` (#163), `p159_more.js` ("Back to normal", "From now on") and `p164_165.js`. The commands, and what each one says before and after, are at the top of `pars.js`.

The places and the traps, one by one:

- **#158, Needs review on the Overview** (`template/editor/host.js`; editor page only, no app version):
  - The question shows the par of the day the phone changed it (`reviewLabel`, 692), while `reviewOps` (733) writes over the par of now. Normal par 1, "just today" 3, later 8 for good: Apply asks "1 → 3" and saves 3 over 8. The fix asks "8 → 3 (the par was 1 that day)".
  - On a page opened earlier, Apply still saves after someone dismissed it, or after the phone took its par back, an added item too (`doReview`, 768). The fix reads the open reviews again first; when this one is gone it saves nothing, says so and drops the row.
  - Trap: don't call `refresh()` there. It changes the tables under an open Items panel, and that is #144 again. Read into a variable.
  - With it, #164: Apply on an added item that can't go on a list (inactive, or active with no storage area) clears the note, puts it on no list and says nothing. Fix: when the item isn't on that vendor's list afterwards, save nothing, keep the note and say why (it's inactive, or give it a storage area first). Three such notes wait live: two at Rosslyn BOH for the chicken breast of Outstanding 9, one at Rockville BOH.
- **#159, a tap on an item in the count list** (`template/index.html` `openItemSheet_`, 6477; an app release):
  - The sheet draws the count row, which keeps its old par while the cursor is in a count box (`revalidateOrderItems_`, 5949). The save sends the catalog's par of now as the one expected, so the server's check passes: the sheet says 1, someone's 8 is written over.
  - Trap: sending the par read when the sheet opens isn't enough by itself. The sheet has to show that same number. The row's own par can't be sent either: it says 0 for an item with no par, and the server would refuse every try.
  - After "Try again" the sheet opens on the old par as well: a refusal has to read the list again.
  - "Just today" replaces someone else's par for today without a word. A fresh read before the save catches it, with no database change (the audit said it needed one).
  - "Back to normal" and "From now on" do the same: they end a par for today the sheet never showed. The draft doesn't cover those two: it sends `todayBefore` with "Just today" only.
  - With it, #165: a list, the item sheet or "+ Add an item" left open over midnight files on the new day and says Saved. It goes in with the draft, not after it: the draft's extra read removes the one case today's build refuses (a list read in the last 3 seconds). Fix, on the branch (`597c474`): the list's own day (`ctx.dateStr`, set when the list opens, 5892) goes with every quick edit, and the server answers `STALE_CYCLE`; all five midnight cases are refused, the 15 checks still right. Watch: `ctx.dateStr` is the phone's own date when Today isn't loaded (5891). Left: an item deleted meanwhile shows the server's "Unknown item", in English.
- **#163, Cancel after an import from MarginEdge** (`template/editor/host.js` `openImport`, 655; editor pages only, so it ships with #158):
  - It takes two things while the page is open: someone else's change to an item, and an import that had to read the list again (they also added an item, so its number was taken; or its first answer was lost and Import was pressed again). Then "Imported" closed with Cancel, or by a click beside it, skips the reload that OK does: the page shows the old values over the new list, and the next save of the open item, or of any item opened after it, writes them back: someone's par 9 went back to 1, "Saved." Their change alone loses nothing. Driven in Edge 12-24. No store was hit: three imports ever, none with another change in the 12 hours before.
  - No fix tried. In the case, the other person changes the par AND adds an item; with the par alone it passes on today's build.
  - The import is saved by then, so every way out of the message does what OK does. Two skip it today: the Cancel button (`mgeConfirm_`, `apps-script/EditorShell.html`, 1324) and the click beside, which is the overlay's own listener (1296, calling `mgeDlgClose_`, 1300). A hook on Cancel, or a message with OK only, leaves the second. Every message shares that overlay, so a hook must be cleared when the next one opens.
- **Ask Sebastian first (cards):**
  - When someone else set today's par for that item meanwhile, for all three buttons (Just today, Back to normal, From now on): refuse once and show theirs, so the second person decides knowingly (recommended; what every other save does; the draft has it for Just today); ask on the spot ("Today's par is 5 now. Use 2?"); or leave it, the last one wins, as for two counts of one item (Blueprint R25).
  - The new words, EN and ES: they're Claude's.
  - Dark text on Teas'n You's gold buttons, with the gold: white on either gold is 2.2:1, the norm is 4.5 (Sign in has dark text already). Ask for Roll Play on the same card: white on its `#53D3A5` is 1.87:1 in the same buttons, at six stores; dark text is 9.31.
- **Still to do:** gate checks (for #158 `tests/editor_host.test.js`, scenarios `review` and `expired`; for the sheet, which nothing covers yet, `tests/audit_low_app.test.js` and `forGoodSuite` in `tests/pwa_direct.test.js`; for #163 `tests/editor_host.test.js` too, which runs `host.js`: open the import through `__MOG_EDITOR_HOST__.overview.importItems()` (`host.js`, 852) with a stand-in for `MeImport`, and count the reloads. `me_import.test.js` never loads `host.js`, and no gate runs the message itself, so the click beside it stays a browser case); the independent review; the canary.
- **#159 is the next app release, so Teas'n You's gold goes with it** (#153, decided), all of it in one release: the app, the hub, `Concepts.gs` with `Setup.html`, the comment in `RecapEmail.gs`, two gates. The audit entry has the places and the shades.
  - It was built and gated in a copy, canary and fan-out state, 63 gates each: branch **`drafts/gold-153`**, `git cherry-pick -n origin/drafts/gold-153~1` for the canary, `git cherry-pick -n origin/drafts/gold-153` (the hub's two files) with the fan-out. Not in it: the sign-in page's `--pin-link`, the app version, the order of the colours in `RecapEmail.gs`'s comment, dark text. Not tried together with the #158 and #159 draft.
  - Canary `rprfo` **and** `tnytf`, built together: a gate refuses `tnytf` alone, and `rprfo` doesn't show the colour. The canary commit takes all of `tnytf/`, its 8 `editor/` pages included. Sebastian opens `tnytf` before the other stores get it.
  - The hub's two files (`index.html` and `sw.js` at the root: its gold, #149) stay out of the canary commit: the hub is live on push and no gate stops them. They go with the fan-out.
  - The recap email keeps the old gold until `close` is next deployed (Outstanding, 5).
  - Small ones with a tested fix that fit the same release: #145, #149 (the hub), #150.

---

## Rollback (newest first)

1. The Manage pages' saves: `git revert --no-commit -X theirs b22741c f09fe63`.
2. App v0.48.2 and HQ, only after step 1: `git revert --no-commit -X theirs ff8dfc1..0b2762a`. **Not by itself:** git lets it through without a conflict and the 63 gates pass, but then a Manage page signed in again on its own PIN card saves an old par over someone's newer one (`live_manage.js`: 2 of 59 wrong).
3. `python build.py`, `node tests/run_all.js`, commit, push.

Tried in a clone, both steps: every store's files and HQ equal those before v0.48.2, and the 63 gates pass. The range leaves `ff8dfc1` out on purpose: it changed only the gate runner and two SQL files, and taking it back breaks `tests/run_all.js` (`spawnSync is not defined`).

## Decided on cards (don't ask again)

- Teas'n You's gold is the brand kit's `#D1AA5D` everywhere (#153).
- The claude-ready task: a pull request carries every store's built pages; the task and the Asana review stay off.
- Usage to 95% for good; the gates side by side on a computer only, not on GitHub; the browser checks kept; both skill rules added.
- From his message of 12-24: "Pause only before destructive live-store data changes, PIN changes, or pricing decisions." Everything else on the audit runs without a question.

## Validation

```
run_all: ALL PASS (63 gates)      (before each canary; with the new runner, 189 s; on a copy with the draft fix)
CI gates: success                 (718d9e8, 0b2762a, f09fe63, b22741c, 2951ec9, 02c8fd0, f92ebee)
live_manage: OK (59 checks)       (rprfo, tnyr, live; on the build before the fixes 37 wrong)
live_signed_in: OK (4 checks)     (rprfo, rpr, live; on the build before #111 3 of 4 wrong)
live_hq: OK
live_boot: OK                     (11 stores, the hub, HQ)
```

- v0.48.2's own scenarios on the live pages: 12 store and 8 HQ hold; 9 of 11 and 7 of 8 failed on the version before.
- Night logs: the 12-22 and 12-23 cycles, 11 of 11 closes each, every owed recap sent on the first try.
- **Not run:** Safari, a real phone, a real sign-in, and two people saving at once on the real database (the browser checks use the fake server). One-person saves did go through there: 58 at the six Roll Play stores, 9:38 to 9:47 AM ET on 12-24, none undone.

## Outstanding (carry forward)

1. **#158, #159 and #163**, with #164, #165 and the gold: above.
2. **After Sunday 12-27, 8 AM ET:** Rosslyn FOH's first unscanned-invoices email: read `mog.unscanned_runs` and `mog.night_log` (step `unscanned`) for `rprfo`: `sent` = it went out; `quiet` = nothing was missing, so no email went and the first real one is still to come; `gave_up` = three failed tries; no row = MarginEdge's feed was over 36 hours old, or no active GM. (The `unscanned_test` row at `rpr` dated 12-27 is the test of 12-22.) Then ask Sebastian about the other nine linked stores, and about **#115** (BOH and FOH share one MarginEdge unit). Never turn a store on without his yes. Undo at Rosslyn FOH: `update mog.stores set unscanned_on = false where slug = 'rprfo';`.
3. **TnY Rockville's pick sheet**, above.
4. **#111 on a real phone, once** (Sebastian): count at BOH in airplane mode, tap FOH, signal back on: "Offline counts from BOH synced".
5. **#124, with the recap email's gold, on the next deploy of `close`:** the draft is on `drafts/audit-lows-2026-12-22` (`hq_fixes.py`, the `core.mjs` part, and `hq_gates.py`, the `unscanned_invoices` part). Best after Sunday's first email has been read, so that email runs on a version already seen working. Then delete that branch.
6. **Look for the same save fault where nobody has yet:** HQ's pages first (live on push, no canary), then Emergency Override, the vendor day pick and Happy Supply's order and receive screens on the phone.
7. **The older small bugs:** #145 to #152 and #160 to #162. Most have a tested fix in their entry.
8. **#80's request id** with the next Happy Supply schema file; **#93 to #95** (the retired Apps Script) need a spec first.
9. **For the stores:** 22 active Roll Play items are on no count list (read 12-24). It's the 12-22 audit's table, less RP Large Bowl Dividers at Rosslyn FOH (placed 12-23), plus Burn spray, Green tape, Hair nets and Xanthan gum at Founders BOH (made active again on 12-22 with no area). Rosslyn BOH's chicken breast (par 4) is still one of them.
10. **`main` has no branch protection on GitHub** (read 12-24), though `CLAUDE.md` said it had: corrected there. The setting is Sebastian's: GitHub → the repo → Settings → Branches, a pull request and the `gates` check required, "Do not allow bypassing" left unticked.
11. **HQ → Stores on a phone:** Edit and Change PIN need a sideways swipe. A stacked layout there changes how the screen looks: Sebastian's call (#152).
12. **Pull requests SebHEH/mog-mobile#3 and #4** (from October) conflict with `main`: update or close. #2 is an old draft, and `claude/adoring-keller-70ndhq` a leftover test branch.
13. **The skill lint fails on `mog-add-store` and `mog-supabase-schema`** (a `: ` in the description; `mog-add-store`'s is over 1,024 characters). A description edit is Sebastian's to confirm.
14. **Noticed, not changed:** a restored draft on the count screen waits for the next edit or Save; Shelf to Sheet's boxes touch, and its bar counts an item that only slid up a place as moved.

## Files touched this chat

- **Source, the store app:** `template/index.html`, `template/sw.js`.
- **Source, Manage:** `template/editor/` (`Areas.html`, `Items.html`, `ShelfToSheet.html`, `Vendors.html`, `catalogEdit.js`, `host.js`, `meImport.js`), `apps-script/EditorHome.html`, `apps-script/EditorShell.html`.
- **Source, HQ:** `template/hq/` (`index.html`, `stores.js`, `warehouse.js`).
- **Supabase, comments and a test file only (nothing was run on the database):** `supabase/me_units.sql`, `supabase/tests/test_store_elpis.sql`.
- **Generated by `build.py`:** the 11 store folders and `hq/`.
- **Tests:** eleven gates changed, no new one (63); `tests/run_all.js`, `tests/README.md`; the comment at the top of `.github/workflows/gates.yml`.
- **Skills:** `mog-deploy-workflow` (`SKILL.md`, `drive.js` new, `live_manage.js`, `live_signed_in.js`, `live_boot.js`, `live_update.js`, `wait_live.py`), `mog-session-handoff` and `mog-supabase-schema` (`SKILL.md`).
- **Docs:** both audits, `docs/MOG_CurrentState.md` and two archive files, `docs/MOG_ProjectNotes.md`, `docs/MOG_FileInventory.md`, one line each of the 12-23 handoff and `docs/MOG_SheetRetirement_Spec.md`, `CLAUDE.md`, this file.
- **Outside the repo, on Sebastian's computer:** `~/.claude/CLAUDE.md` (the usage number), `~/.claude/hooks/claude_ready_gate.py` (new, not connected), two of Claude's memory notes, the scheduled task.

## Process lessons

- **A save bug is rarely alone.** #144 was logged as one case; the same fault was in seven more places. Before fixing one, look in every other way the app saves, with one person and with two. [→ mog-deploy-workflow]
- **A change to a save in Manage needs a reviewer who didn't write it.** The fix had passed 63 gates; the review found 16 points, four of them new with it. [→ mog-deploy-workflow]
- **What a helper notes and nobody logs is lost with the chat.** One helper compared this session's helper reports with the audit before the handoff: twelve small points were missing, and one filed as small was the main fault again (#163). [→ mog-session-handoff]
- **One browser driver, not a copy per check.** [→ .claude/skills/mog-deploy-workflow/scripts/drive.js]
- **The gates don't depend on each other,** so a computer can run them side by side. [→ tests/run_all.js]
- **A script that waits has to print as it goes:** "PAGES LIVE" sat in a buffer until CI ended. [→ .claude/skills/mog-deploy-workflow/scripts/wait_live.py]
- **A check that cries wolf gets fixed, not explained away.** [→ .claude/skills/mog-deploy-workflow/scripts/live_boot.js]
- **A script with a backslash in it goes through the Write tool,** never a Bash heredoc (a hook blocks it). [→ C:/Users/RAD-SEB/.claude/projects/C--Users-RAD-SEB-Documents-GitHub-mog-mobile/memory/feedback_scripts_via_write_tool.md]
- **Usage may go to 95% of the week.** [→ C:/Users/RAD-SEB/.claude/CLAUDE.md]
- **A draft fix for a later session is a commit on a `drafts/` branch, not a patch file:** the patch didn't apply on Windows. [→ docs/MOG_ProjectNotes.md]
- **A rollback recipe goes stale when a later release sits on top:** v0.48.2's, by itself, still goes through and passes the gates, yet leaves an old par saved over a newer one; and its range took back a line of the gate runner rewritten since. Try a recipe with the gates and `live_manage.js`, not only by comparing files. [→ one-off]
- **A handoff its own writer checked still held 36 mistakes or gaps.** Helpers who hadn't written it, one of them playing the next session, found them in an hour. [→ mog-session-handoff]
- **A background run that ends in `tail` reports "exit 0" for a failed gate:** a draft branch went up on a run with one gate red (its planted fault sat on the line the fix changes; put right the same hour). The last line is the result. [→ docs/MOG_ProjectNotes.md]
- **A fix written into the audit is a guess until it's tried:** the gold's plan couldn't have shipped, and the first fix for #159 failed a gate. [→ one-off]

**Skill gate:** four cards, 12-24: the weekly usage line for good → 95%; the gates side by side in the repo's runner → on this computer only (`48905b7`); one shared browser driver → keep it (`02c8fd0`); both save lessons as rules in the deploy skill → add both (`02c8fd0`). Checked for more: the lessons above, this repo's skills, the memory notes, his other picks this session; no rejected tool uses. Four came after the cards, from the last helpers' reports, and went in under his standing rule (fold a lesson in straight away and show him): two paragraphs in `mog-session-handoff`, what a canary commit holds in `mog-deploy-workflow`, and a wrong sentence about the backup in `mog-supabase-schema`.

## Commits landed this session

```
33bd3f2 Skills: the handoff's docs get read cold by helpers who didn't write them; a canary commit takes...
f92ebee docs: session handoff 2026-12-24: app v0.48.2 and the Manage pages' save fixes; audit #163 to...
461e7a6 Skills: after a session that used helpers, one more compares their reports with the audit before the...
02c8fd0 Skills: one shared browser driver (drive.js) under the live checks; live_manage.js holds 59 checks of what...
48905b7 Tools: the gates run side by side on a computer, up to six at once (189 s for the 63), and one at a time...
2951ec9 Skills: live_boot.js no longer flags a request the page itself dropped (a Manage page opened by itself...
dbed046 docs: the Manage pages' save fixes at every store; audit #144 and #154 to #157 closed, #158 to #162...
b22741c Manage: a save no longer puts an older value back, at every store: the ten after the canary (audit #144...
f09fe63 Manage: a save no longer puts an older value back; canary rprfo, and HQ's copy (audit #144, #154 to #157)
3a77258 docs: Teas'n You's gold decided, the brand kit's #D1AA5D everywhere (audit #153)
4da85fb docs: app v0.48.2 at every store; audit #135 to #138, #140, #141 closed, #144 to #152 logged
0b2762a App v0.48.2 at every store: the ten after the canary
718d9e8 App v0.48.2 at the canary rprfo, and HQ (audit #135 to #138, #140, #141)
9cacbf3 App: another PIN typed on the PIN screen lets the hub's manager PIN go at once, answered or not: a store...
60b00e1 Gates: four pieces of the HQ fixes that no check held: New store's button waits for a save, Save the...
c125c7b HQ, Libraries: after a save that HQ couldn't read again, the page asks for a reload and calls the library...
5f9dd91 HQ, Stores: Delete's first step, reading what the store holds, no longer shuts every panel until it...
b383204 Happy Supply: the order on screen stays when HQ reads everything again after a store's save, so a Ship or...
5cd7cf4 Gates: a Manage page's own PIN card leaves its unsaved edits alone, in the app and by itself; all 63 gates...
a85250c Manage: the reason on the PIN card is there in both languages, so EN / ES on the card changes it like the...
c6c89b6 Manage: a call whose session the app had renewed by itself, and lost again, is renewed once more, and when...
f75ce83 App v0.48.2 (audit #135, #137, #138 and the app's part of #141); store cache v97
8a43d4e docs: the worker's forced reload is off (audit #137): the notes and the live checks no longer speak of a...
dbc5574 HQ: an answer lost as it opens says so, with Try again and the sign-in kept, instead of the sign-in form...
5bd39a4 Happy Supply, Who took what: the months offered go by New York's date, as the server counts the days; by...
41543e1 HQ, Stores: while a save is out no panel opens or closes, so its answer stays with its own store and...
0d8ee28 Manage, Items: Escape over the MarginEdge import no longer closes the item under it, which also stopped...
d02a827 Manage: a PIN changed in HQ keeps what was typed (the app's PIN screen no longer loads a page with unsaved...
a7f487c App: on a weak signal, half a PIN typed on the PIN screen stays in the box when the kept manager PIN's...
65692bd App: on a browser's first visit to a store the worker no longer waits for its own reload: it's active at...
42679f1 App: a manager who opens a store with no signal keeps the PIN from the hub and reads what happened, in...
ff8dfc1 Tools: the gate runner judges a gate's own last line, not a warning on stderr after it; the held-place...
```

On draft branches, none of it on `main`: `drafts/pars-158-159` (`d28cb03` and `c2f5fd8` the cases, `fad12ba` the fix for #158 and #159, `597c474` the two lines for #165, `88aff59` its gate) and `drafts/gold-153` (`065bb33` the canary part, `27bae0b` the hub's).

## Opening prompt for next session

```
First run git pull origin main, then read docs/MOG_CurrentState.md and docs/MOG_SessionHandoff_2026_12_24.md.
Done 12-23 and 12-24: app v0.48.2 (cache v97) at all 11 stores and HQ, and the Manage pages' save fixes (#144, #154 to #157); 63 gates, CI green. Nothing waits to ship.
Next: #158, #159 and #163, an older value saved over a newer one. The places, the traps and the cards to ask me first are in the handoff ("Where to start"). The cases that fail today are on drafts/pars-158-159, with a fix for #158, #159 and #165; #163 and #164 still need theirs.
#159 is an app release, so Teas'n You's gold (#153) goes with it (built and gated on drafts/gold-153): rprfo and tnytf are the canary, built together, and I open tnytf before the other stores get it.
If Sunday 12-27, 8 AM ET has passed: first read how Rosslyn FOH's email went (mog.unscanned_runs, and mog.night_log step unscanned), then ask me about the other nine linked stores and about #115; never turn a store on without my yes.
#124 ships with the next deploy of close (the draft is on drafts/audit-lows-2026-12-22). Both scheduled tasks on this computer stay off.
Still waiting on me: the TnY Rockville pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), and #111 tried once on a real phone.
```
