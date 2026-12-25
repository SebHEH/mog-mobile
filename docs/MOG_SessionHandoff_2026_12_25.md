# Session Handoff — app v0.49.0, and Roll Play Fairfax on the web

**Session date:** 2026-12-25
**Session focus:** publish Roll Play Fairfax, one kind of line ending in every copy, read the first night on schema v47, then #158, #159 and #163 (an older value saved over a newer one) with Teas'n You's gold.
**Outcome:** all of it is live at the 13 stores: app v0.49.0 / store cache v98 / hub cache v17. 67 gates, CI green, checked on the live pages. No schema file, no deploy of `close`.
**Next session focus:** #166, counts that miss the night's order after a vendor is renamed.

**STILL OUTSTANDING (since 2026-12-21):** TnY Rockville's pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE) has no answers (read 12-25, 1:52 PM ET): 68 items on both sides, to settle before Rockville FOH's first count.

---

## What shipped

- **Roll Play Fairfax** (`c29f9b1`): `rpfairfax` (BOH, 116 items) and `rpfairfaxf` (FOH, 64) are on the web and on the hub. What is Sebastian's to fill in, and what to look at: [docs/MOG_CurrentState.md](MOG_CurrentState.md), In flight, the first point.
- **LF line endings in every copy** (`df1b773`): `.gitattributes` says so whatever `core.autocrlf` is, and `build.py` writes LF on Windows too. Tried first in fresh copies, all gates each time. A copy made before that is converted once ([docs/MOG_ProjectNotes.md](MOG_ProjectNotes.md), CI and tests).
- **App v0.49.0** (canary `rprfo` and `tnytf` `45ca6b1`, the rest and the hub `f77a02e`). What people notice:
  - A par someone else changed meanwhile isn't overwritten from the item sheet, from Needs review or after an import from MarginEdge. From the item sheet the save is refused once, and the next try shows theirs. Needs review refuses it and asks for a reload. After an import the page loads again by itself (#158, #159, #163). What is left: a par for today that someone sets in the very second of another's save is still replaced (#159).
  - A list, the item sheet or "+ Add an item" left open over midnight says a new day has started, instead of filing on it in silence (#165).
  - Needs review says why an added item can't go on a list, and keeps the note (#164).
  - Teas'n You's gold is `#D1AA5D`, with dark text on it and on Roll Play's green buttons (#153). Back on the PIN screen opens the hub with no connection (#149). #145 is in too.
- **Read, nothing to do:** the first night on v47 (13 of 13 closes, the one owed recap sent). The off-site backup ran by itself again (12-25, 11:50 AM ET, 53 tables).

**How it was reviewed:** five helpers in three rounds, none of whom wrote the code, drove the built pages in a browser. What was new and mattered was fixed before the canary. One of them broke nine pieces of the release on purpose: seven went unnoticed by every gate and live check. Six of the seven have a check now, the seventh is in #167.

## Where to start: #166, a vendor renamed while a phone has its list

The entry is in [docs/MOG_Audit_2026_12_22.md](MOG_Audit_2026_12_22.md), "Found on the way, 2026-12-25". The cases (`e14_rename`, `e14b_rename_offline`, `e21_close`) are on the branch `drafts/audit-166-173`; its `drafts/README.md` has the commands.

- **What happens:** someone renames a vendor in Manage or HQ, if only its capitals. A phone with that list open never hears of it. Its counts go under the old name, the phone says nothing, and the night's order leaves them out. A count that waits on the phone after a weak signal stays there as long as that list is open and nothing else happens. The phone going from offline to online, the next count typed, or going back to Today sends it, under the old name, and the phone says "Offline changes synced".
- **Ask first, on two cards:**
  1. Where does a count typed on the old list go? **Under the new name, by itself (recommended):** it's in the night's order, on every app version, once it reaches the server. Or **refused, and typed again:** nothing is filed by guess, but a waiting count needs an answer of its own on every app version.
  2. What the server can't tell, since a save carries only a name: a vendor that was removed, not renamed (by the code its counts are lost without a word today; not tried), and an old name that a new vendor has by now.
- **The database,** a `schema_v48.sql` on his go (skill `mog-supabase-schema`; `tests/fake_supabase.js` copies the rule):
  - `mog_save_counts2` (newest in v44) files the count under the vendor's name of now. A name the store has, letter for letter, stays. For any other: the newest rename away from it in `mog.change_log`, then the first rename after that one, and so on. (A becomes B, B becomes C, a new B becomes D: a count for A belongs to C.) HQ's renames are logged there like Manage's. A name with no rename must stay accepted: `smoke_v5.sql` saves that way.
  - A rename moves the counts before it's committed, so a save in the same moment can still land under the old name: read the vendor's row `for key share` first (from reading the code, not run).
  - `mog_snapshot2` (newest in v9) gets the open vendor already and answers `nameNow` for a renamed person. The same for the vendor tells the phone its new name. (A save's answer names the `vendor` it was filed under already; the app ignores it.)
  - If a count is ever refused (the second way, or a removed vendor), the text has to start like one that `isSaveRefusal_` knows, such as "Vendor is required". With any other text the phone holds back every count behind it, other vendors' too (tried).
  - The old call `mog_save_counts` (v3), which the app uses only when the newer one is missing, has the same gap.
- **The app part isn't optional.** `directOnce_` throws on the old name before it sends the waiting counts, and `liveRefreshCount_` swallows it. (When only capitals changed it doesn't throw, and nothing shows at all.) The phone has to send what waits and what is typed, then open the list under its new name, or Today. On the old list "+ Add an item" is refused ("Vendor is not listed"); the other quick edits are saved but show a raw error.
- **In the same app release, nearly ready:** #169 with two of #170 (`9eaa308` on that branch, all 67 gates pass) and #168 with most of #167 (`9d76825`, on top of it; the README says what four gates still need, one of them a decision). Both change how counts are kept and sent, and nobody has reviewed them yet: the independent review applies.

**Then, in HQ (live on push, no canary): a new store copies the order cutoffs with the days** (Sebastian, 2026-12-25), in `template/hq/index.html`:

- `daysAt` reads the cutoff already; the `adds.push` in the setup's plan writes `cutoff: ''` where it needs `d.cutoff || ''`.
- The words change with it: the "Delivery days" tick names the cutoffs too, "Order cutoff not copied" goes from the last step, and so do the lines that say it in step 3 of `mog-add-store`, `docs/MOG_ProjectNotes.md` (Libraries), `docs/MOG_HQ_Audit_2026_12_24.md` (twice).
- To decide: when someone changes a day in step 3, `setupDays` returns only the days, so the cutoff would go without a word. Keep it, or name it in the last step.
- No gate looks at the stored cutoff: `hq_setup` passes with and without the change, so it gets a check. The independent review applies, as for every save in HQ. **Never run a setup to try it on a live store.**

## Rollback (newest first; commit each step before the next)

1. App v0.49.0: `git revert --no-commit -X theirs f77a02e 45ca6b1`, `python build.py`, `node tests/run_all.js`, commit, push.
2. The older ones, in this order: the HQ audit's three steps and then the two of the Manage saves and v0.48.2, as [docs/MOG_SessionHandoff_2026_12_24.md](MOG_SessionHandoff_2026_12_24.md) has them.

Tried in a clone, all six steps on top of each other: every gate passes after each. After step 1 the build is exactly `df1b773`; after each older one the stores' pages, HQ and the close function equal those of the release before it. Only the hub's two files differ, by Fairfax's tiles and the cache number.

Not worth a rollback by itself: Fairfax (a published address stays, and BOH began counting on 12-25).

## Decided on cards, 2026-12-25 (don't ask again)

- The same par changed by two people: refuse once and show theirs, for Just today, From now on and Back to normal.
- The new messages, EN and ES: as written.
- Button text: dark on the gold and on Roll Play's green.
- A new store set up from a library copies the vendors' order cutoffs too (not built; doesn't touch Fairfax).
- `tnytf` with the new gold: it looks right.

## Validation

```
run_all: ALL PASS (67 gates)          (the release, the canary copy, the fan-out copy; after each rollback step)
CI gates: success                     (c29f9b1, df1b773, 45ca6b1, f77a02e)
live_signed_in: OK (31 checks)        (rprfo, tnytf, rpr, tnyt, rpfairfaxf, live; on the build before 22 wrong)
live_manage: OK (80 checks)           (rprfo, tnytf, rpr, tnyt, leidtysonsf, live; on the build before 18 wrong)
live_boot: OK                         (the hub, HQ, 13 stores)
live_update: OK to v98 by itself      (rpr)
live_hq: OK
```

- An ordinary evening walked step by step gives the same lines on the old and the new build.
- **Not run:** Safari, a real phone, two people saving at once on the real database (the browser checks use the fake server).

## Outstanding (carry forward)

1. **#166**, then #167 and #169: above.
2. **After Sunday 12-27, 8 AM ET:** Rosslyn FOH's first unscanned-invoices email. How to read it, and what to ask Sebastian after it (the other nine linked stores, #115): [docs/MOG_CurrentState.md](MOG_CurrentState.md), In flight. Never turn a store on without his yes.
3. **TnY Rockville's pick sheet:** above.
4. **Roll Play Fairfax:** Sebastian fills in the pars, cutoffs, areas and recipients. BOH began counting on 12-25 (four items, 2:23 PM ET), before any par is set: without one no amount to order comes out. Once it orders, on his go, a row per side in `mog.me_units` and `mog.sr_stores`.
5. **The cutoffs at a new store:** decided, not built (above).
6. **#111 on a real phone, once** (Sebastian): count at BOH in airplane mode, tap FOH, signal back on: "Offline counts from BOH synced".
7. **With the next deploy of `close`:** #124 (the draft is on `drafts/audit-lows-2026-12-22`; then delete that branch) and the recap email's new gold. Best after Sunday's email has been read.
8. **Look for the save fault where nobody has yet:** HQ's pages first, then Emergency Override, the vendor day pick for two people, and Happy Supply's order and receive screens on the phone.
9. **Small bugs with an entry:** #146 to #148, #150 to #152, #160 to #162, #168, #170 to #173. #150 was left out of this release: its fix needs sign-in cases of its own.
10. **HQ audit P2** waits for Sebastian's go; its browser checks are on `drafts/hq-audit-checks`.
11. **#80's request id** with the next Happy Supply schema file; **#93 to #95** (the retired Apps Script) need a spec first.
12. **For the stores:** 22 active Roll Play items at six stores are on no count list (read 12-25; the names are in the 12-22 audit and the 12-24 handoff, Outstanding 9), and Fairfax's 16. 43 notes wait under Needs review (Manage, Overview; read 12-25), 34 of them at Rosslyn BOH: avocado oil was added there by hand 10 times since 11-11, so it probably belongs on Sysco's list for good.
13. **`main` has no branch protection** (read 12-25). Sebastian's setting: [docs/MOG_CurrentState.md](MOG_CurrentState.md), candidate 10.
14. **HQ → Stores on a phone** needs a sideways swipe for Edit, Change PIN and Archive: his call (#152).
15. **Pull requests SebHEH/mog-mobile#3 and #4** (from October) conflict with `main`. #3 isn't needed any more: it was about CRLF copies. #2 is an old draft, `claude/adoring-keller-70ndhq` a leftover test branch.
16. **The skill lint fails on `mog-add-store` and `mog-supabase-schema`** (a `: ` in the description; `mog-add-store`'s is over 1,024 characters). A description edit is Sebastian's to confirm.
17. **One command pair, once per old copy,** to get LF: the main checkout on Sebastian's computer, and Donny's copy ([docs/MOG_ProjectNotes.md](MOG_ProjectNotes.md), CI and tests).
18. **Noticed, not changed:** a restored draft on the count screen waits for the next edit or Save; Shelf to Sheet's boxes touch, and its bar counts an item that only slid up a place as moved.
19. Both scheduled tasks on Sebastian's computer stay off.

## Files touched this chat

- **Source, the store app:** `template/index.html`, `template/sw.js`.
- **Source, Manage:** `template/editor/host.js`, `template/editor/Overview.html`, `apps-script/EditorShell.html`, `apps-script/OrderHistory.html`.
- **Source, colours:** `apps-script/Concepts.gs`, `apps-script/Setup.html`, `apps-script/RecapEmail.gs` (a comment).
- **The hub:** `index.html`, `sw.js`, `stores.json`.
- **Build:** `.gitattributes`, `build.py`.
- **Generated by `build.py`:** the 13 store folders (two new), `supabase/functions/close/shared.mjs` (not deployed: the recap keeps the old gold).
- **Tests:** `audit_low_app`, `deploy_tools`, `editor_host`, `night_close`, `pwa_direct`, `ui_pass`, `unscanned_invoices`, `slice_js.js`, `tests/README.md`. No new gate (67).
- **Skills:** `mog-deploy-workflow` (`SKILL.md`, `drive.js`, `live_manage.js` 59 to 80 checks, `live_signed_in.js` 4 to 31, `route.py`: an HQ change has no canary), `mog-supabase-schema` and `mog-session-handoff` (a line each).
- **Docs:** this file, the 12-22 audit, `docs/MOG_CurrentState.md` and its archive, `docs/MOG_HQ_Audit_2026_12_24.md` (one line), `docs/MOG_LogicBlueprint.md` (R26) with its HTML, `docs/MOG_ProjectNotes.md`, one line of the 12-24 handoff, `CLAUDE.md`, `ONBOARDING.md`.
- **Branches on GitHub:** `drafts/audit-166-173` is new. `drafts/pars-158-159` (`b7c713b`) and `drafts/gold-153` (`27bae0b`) are deleted: everything in them is in the release or in its live checks.

## Process lessons

- **A green run proves nothing about a piece no check looks at.** Seven of nine pieces of this release could be taken out with every gate and both live checks still passing. Break each piece once before the canary. [→ mog-deploy-workflow]
- **A made-up midnight has to change everything a real one does.** The first midnight cases changed only the date; the weekday changes with it, and so do the pars. [→ .claude/skills/mog-deploy-workflow/scripts/live_signed_in.js]
- **A shared colour that changes its text reaches buttons with a ground of their own:** "Checked in" would have been dark on dark blue. A gate holds the pairs now. [→ tests/ui_pass.test.js]
- **A tried fix goes stale when its base ships:** the reviewers' two fix scripts no longer ran the same afternoon, and one of the fixes kept a list from opening with no signal, a case nobody had run with it. They're commits on the draft branch now, tried again on the live version (that line taken out), with what the gates still need written next to them. [→ docs/MOG_ProjectNotes.md]
- **A line number in a doc is wrong after the next release:** three in the current-state file were. Name the function or the call. [→ docs/MOG_CurrentState.md]
- **A fix recommended on a card is a guess until it has been tried.** This file's first draft said one rule on the server covers a count that waits on the phone too. The helper who played the next session put that rule into the fake server: the count stayed on the phone as long as the list was open. [→ mog-session-handoff]
- **The count of helpers and rounds comes from the transcript, not from memory:** two docs had it wrong. [→ one-off]

**Skill gate:** no card. Two rules went in under his standing rule (fold a lesson in straight away and show him): break each piece of a release once before the canary (`mog-deploy-workflow`), and the practice run of the next session tries the fix the handoff recommends (`mog-session-handoff`). Nothing else was new and recurring (checked: the lessons above, this repo's skills, the memory notes; no correction from him, no tool call he refused).

## Commits landed this session

```
400c12e Tools: route.py says an HQ change has no canary (it's live on push), and its gate holds that; the schema...
0596c07 Skills: before the canary, each piece of a release is broken once in a clone, to see that a gate or a live...
f77a02e App v0.49.0 at every store: the eleven after the canaries; the hub's gold is #D1AA5D too, and Back on the...
45ca6b1 App v0.49.0 at the canaries rprfo and tnytf: a par is no longer saved over a newer one from the count...
df1b773 Every text file has LF line endings in every copy: .gitattributes says so whatever core.autocrlf is, and...
e7e9aca docs: Roll Play Fairfax is live (13 stores), and the first night on schema v47 was clean: 13 of 13 closes...
c29f9b1 Stores: Roll Play Fairfax BOH (rpfairfax) and FOH (rpfairfaxf) are published and on the hub; hub cache v16
```

The docs commit that carries this file comes on top of these.

On the draft branch `drafts/audit-166-173`, none of it on `main`: `9eaa308` (#169, two of #170), `9d76825` (#168, most of #167), and the cases with their README.

## Opening prompt for next session

```
First run git pull origin main, then read docs/MOG_CurrentState.md and "Where to start" in docs/MOG_SessionHandoff_2026_12_25.md.
Done 12-25: Roll Play Fairfax is on the web, every copy has LF line endings, and app v0.49.0 is at all 13 stores (an older par is no longer saved over a newer one; Teas'n You's new gold). 67 gates, CI green. Nothing waits to ship.
Next: #166. When a vendor is renamed while a phone still has its old list, the counts typed after that miss the night's order, and nothing says so. Ask me the two cards in the handoff first. It takes a schema file (v48), on my go for that file, and an app release. #169, #168 and most of #167 are nearly ready on the branch drafts/audit-166-173 and can go with that release; its drafts/README.md says what is still missing.
Then the change I said yes to: a new store set up from a library copies the order cutoffs along with the days. Never run a setup yourself, and never make up a par or a delivery day.
If Sunday 12-27, 8 AM ET has passed: read how Rosslyn FOH's email went (CurrentState, In flight, says how), then ask me about the other nine linked stores and about #115; never turn a store on without my yes. After that, #124 and the recap email's gold can go with a deploy of close.
P2 of the HQ audit waits for my go. Both scheduled tasks on this computer stay off.
Still waiting on me: the TnY Rockville pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), the pars, cutoffs, areas and recipients at Roll Play Fairfax (BOH began counting on 12-25, and without a par no amount to order comes out), and #111 tried once on a real phone.
```
