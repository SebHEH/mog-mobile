# Session Handoff: app v0.50.0 and schema v48, a renamed vendor's counts reach the night's order

**Session date:** 2026-12-26 (it began on the evening of 12-25)
**Session focus:** #166 (counts that missed the night's order after a vendor was renamed) with #168, #169, most of #167 and two of #170; then a new store that copies the order cutoffs.
**Outcome:** all of it is live at the 13 stores: schema v48, app v0.50.0 / store cache v99, and HQ. 68 gates, CI green, checked on the live pages. No deploy of `close`.
**Next session focus:** read the first night on schema v48 and Sunday's email (after 12-27, 8 AM ET), then #185, someone else's count replaced when a list is opened after it (a fix is drafted), then #174, whose schema file is drafted and reviewed and needs Sebastian's go.

**STILL OUTSTANDING (since 2026-12-21):** TnY Rockville's pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE) has no answers (read 12-26, 7:03 AM ET): 68 items on both sides, to settle before Rockville FOH's first count.

---

## What shipped

- **Schema v48** ([supabase/schema_v48.sql](../supabase/schema_v48.sql), run 12-26, 6:34 AM ET, on Sebastian's go for that file). `mog.vendor_now` answers what the store calls a vendor today, from the renames and removals in `mog.change_log`. `mog_save_counts2` files a count under that name, on every app version, and `mog_snapshot2` tells an open phone the new name or that the vendor is gone. Nothing was rewritten: no table, no row. The way back is those two functions from v44 and v9; no rollback of the app needs it.
- **App v0.50.0** (canary `rprfo` `111da44`, the other twelve `aa0f9b6`). What people notice:
  - A vendor renamed while a phone has its list open: the list moves to the new name within about 10 seconds and says so. A vendor removed: the list closes and says that its counts aren't ordered (#166).
  - A count keeps the day it was typed on, with no signal and over midnight (#167). One that the open list saves just after the close goes on the new day's list too; one that waited with no signal stays on its own day. Both times the phone says that it wasn't ordered.
  - A list left open over midnight turns to the new day with the cursor in a box too, as long as nothing typed is unsaved (#167).
  - Numbers typed with no signal stay on the screen (#169). Today beside the open list, the full order list and Retry on Today work again (#168). On a computer the last thing done wins while a save is still out.
- **HQ: a new store copies the order cutoffs with the days** (`83099ee`, `1c9ab2e`, live since the evening of 12-25). Step 3 of "Set up stores from it" shows them, the last step names them. A vendor with no delivery day left gets none; on days changed by hand the cutoff stays and is listed for a look. No setup was run.
- **Tools:** `live_signed_in.js` has 75 checks (it had 31), and a case that never ends stops after four minutes; `wait_live.py --rev` waits for a commit that isn't HEAD; `helper_reports.py` in the handoff skill writes out and counts the reviewers' reports; gate `vendor_now` is new (68).

**How it was reviewed:** seven helpers, ten reports: one on the SQL, one on HQ, five on the app, all but the first in a browser. What was new and mattered was fixed before the canary. Three rounds of fixes in a row brought new faults, so the last reviewer came back three more times. Afterwards another helper held all the reports against the audit, which is how #185 was found, and three read these documents cold. All 97 pieces of the release were broken one at a time: every one is noticed by a gate or a live check.

**Behaviour to know** (each has its entry in [docs/MOG_Audit_2026_12_22.md](MOG_Audit_2026_12_22.md), #166 to #185):

- A card's "Reviewed" mark doesn't move to the new name. A phone on an older app stays on the old list; its counts are filed right.
- "Weren't ordered" can be untrue in rare cases (#180). For one of them, a number typed in the morning when the phone last heard from the server between midnight and the close, a condition on the hour was tried and left out: a phone whose clock is hours ahead would file a late number under the next day without a word.

## Where to start

**1. The first night on schema v48** (the 12-26 cycle, closed just after midnight on 12-27). A read:

```sql
select n.step, n.ok, coalesce(n.detail ->> 'state', '') as state, count(*), string_agg(n.slug, ', ' order by n.slug) as stores
from mog.night_log n where n.cycle_date = '2026-12-26' group by 1, 2, 3 order by 1, 2, 3;
```

Good is `close` true 13, and `recap` true with the state `sent` for every store whose close logged an order (the night before: 13 and 4). A store with no recipients shows `recap` true with `nothing to send`: Roll Play Fairfax can, now that it has pars.

**2. Sunday 12-27, after 8 AM ET: Rosslyn FOH's first unscanned-invoices email.** What the states mean and what to ask Sebastian after it: [docs/MOG_CurrentState.md](MOG_CurrentState.md), In flight.

```sql
select slug, sunday, state, tries, sent, failed, detail from mog.unscanned_runs where sunday = '2026-12-27';
```

**3. #185, someone else's count is replaced when a list is opened after it** ([the audit](MOG_Audit_2026_12_22.md), last entry of the open ones). It's live at every store, and was before v0.50.0 too. Ana counts 6 and Today says so; the list opened here has that box empty for up to 10 seconds, and + makes it 1, which replaces her 6.

- **The fix is drafted, not reviewed:** `drafts/185.patch` on the branch `drafts/audit-166-173` ([its README](https://github.com/SebHEH/mog-mobile/blob/drafts/audit-166-173/drafts/README.md) has the commands). The counts this phone saw last, with what still waits on it on top, go into the list before it's drawn; the full order list starts from them too, which is #183. With it the six cases are right, `live_signed_in.js` is 75 of 75 at `rprfo` and `rpr`, and all 68 gates pass.
- **What is left:** an independent review (it changes what a list shows when it opens), then the release as always: version and cache, gates, canary, the live checks, the other twelve. The six cases belong in `live_signed_in.js`.

**4. #174, decided on a card on 12-26** (its entry is in the same file): a duplicate vendor is removed and the other one gets its name, on a day that is being counted. An item counted under both is ordered today by the removed one's number. Wanted: the number on the list that stays, the renamed vendor's.

- **Its schema file is drafted and reviewed, not run:** `drafts/v49.patch` on the branch `drafts/audit-166-173`. It holds `schema_v49.sql`, its smoke file (15 rows), ten planted defects (all caught), the stand-in `tests/fake_supabase.js`, the gate and the docs' lines. [The branch's README](https://github.com/SebHEH/mog-mobile/blob/drafts/audit-166-173/drafts/README.md) has the commands to take it and a table of the cases.
- **How it works:** right before `mog.editor_apply_ops` (newest in [supabase/schema_v47.sql](../supabase/schema_v47.sql)) moves the counts to the new name, the two numbers of an item counted under both names change places, with who counted and when. The removed one's then waits under the old name, and Undo changes them back. A number cleared again isn't one: it never takes the place of a number.
- **The review:** someone who didn't write it, against the live version side by side: 560 random evenings with 5,858 renames and 727 Undos, no count lost, no other store touched. Its three points are in the draft. With it every smoke file passes in PGlite, and all 68 gates.
- **What is left:** his go for the file (skill `mog-supabase-schema`). No app release, no deploy of `close`. The file holds `delete` (the function has it already), so tell him to watch the Claude app for the connector's confirmation.
- **For the card:** an item counted only on the removed list is ordered by that number, as today; so is one that was cleared again on the list that stays. When the rename is undone after that, such a number stays with the renamed vendor (for the cleared one that's new: today it goes back).
- **To tell him:** a count for the removed vendor that still waits on a phone arrives after both changes as the renamed vendor's and replaces its number. That follows from his pick on old names and from #178.

**After that:** #178 (the last save to arrive wins, whenever its number was typed) and #179 (a number can look saved and not be). Both change how counts are saved: ask first, then the independent review.

## Rollback (newest first; commit each step before the next)

The par table's step, in the last block of this file, comes before these.

**After every `git revert` below: `git checkout HEAD -- supabase ':!supabase/functions'`, `python build.py`, `node tests/run_all.js`, commit, push.** The first command keeps the schema files and lets the close's own code go back: the database keeps the files' functions, and every older app works on them. Without the files the next schema file would be made from an older version, `mog_save_counts2` from v44 for example, and take #166 back on the live database.

1. App v0.50.0: `git revert --no-commit -X theirs aa0f9b6 111da44`.
2. HQ's cutoffs: `git revert --no-commit -X theirs 1c9ab2e 83099ee`.
3. App v0.49.0: `git revert --no-commit -X theirs f77a02e 45ca6b1`.
4. The older five, as [docs/MOG_SessionHandoff_2026_12_24.md](MOG_SessionHandoff_2026_12_24.md) has them: first the three of the HQ audit (its last block), then the Manage pages' saves, then v0.48.2 (its first block). At the HQ audit's first step a gate needs the one-line `sed` given there. At its third step git stops on `docs/MOG_HQ_Audit_2026_12_24.md`: `git add` it as it is and go on.

Tried in a clone, all eight steps on top of each other: after each one every gate passes, the stores' pages, HQ and the close function equal those of the release before it, and all 48 schema files are still there.

## Decided on cards, 2026-12-25 and 12-26 (don't ask again)

- A count for a renamed vendor's old name goes under the new name by itself, on every app version.
- A vendor removed while its list is open: the phone says so and goes back to Today.
- When a new vendor has the old name by now, a count under that name is the new vendor's.
- The new words, EN and ES, as written: "These counts arrived after their day's order closed, so they weren't ordered. They're on today's list now."
- #174: the number on the list that stays.

**Mine, not asked:** with nothing typed and unsaved, a list turns to the new day even with the cursor in a box. A count typed before the close that arrives just after it goes on the new day's list too. Last night's number that waited with no signal stays on its own day. On a computer the last thing done wins while a save is still out.

## Validation

```
run_all: ALL PASS (68 gates)          (the canary's commit and the fan-out's; after each rollback step 67, 67, 67, 65, 64, 63, 63, 63)
CI gates: success                     (1c9ab2e with 83099ee, 111da44, aa0f9b6)
smoke_v48: 27/27 PASS                 (on the real database, rolled back)
check_api.sh: 226 passed, 0 failed
live_signed_in: OK (75 checks)        (rprfo, rpr, tnytf, tnyt, rpfairfax, rpfairfaxf, live; on the build before 35 wrong or not reached)
live_manage: OK (80 checks)           (rprfo, tnytf, leidtysonsf, live)
live_boot: OK                         (the hub, HQ, 13 stores)
live_update: OK to v99 by itself      (rpr)
```

- The live functions equal the repo's file (md5 of each body), and the 13 pages equal what was pushed.
- Random evenings on the final build (one person, two people, renames, a computer): the only wrong ones are the known limits of #178 and #180.
- **Not run:** Safari, a real phone, a rename in the same second as a save on the real database, the Copy order button, pull to refresh on the full order list.

## Outstanding (carry forward)

1. **The four of "Where to start",** then #178 and #179.
2. **Roll Play Fairfax:** the 180 pars that went in on 12-26 at 6:48 AM ET are Sebastian's (his answer that morning). He is setting the store up himself (areas, HEH's stock); still open there, read 9:24 AM ET: the cutoffs and the recipients ([docs/MOG_CurrentState.md](MOG_CurrentState.md), In flight).
3. **TnY Rockville's pick sheet:** above.
4. **#111 on a real phone, once** (Sebastian): count at BOH in airplane mode, tap FOH, signal back on: "Offline counts from BOH synced".
5. **With the next deploy of `close`:** #124 (the draft is on `drafts/audit-lows-2026-12-22`; then delete that branch) and the recap email's new gold. Best after Sunday's email has been read.
6. **Look for the save fault where nobody has yet:** HQ's pages first, then Emergency Override, the vendor day pick for two people, and Happy Supply's order and receive screens on the phone.
7. **Small bugs with an entry:** #146 to #148, #150 to #152, #160 to #162, #170 to #173, #175 to #177, #180 to #184 and the last point of #167. The cases for #170, #172, #178 to #183 and #185 are on `drafts/audit-166-173` ([its README](https://github.com/SebHEH/mog-mobile/blob/drafts/audit-166-173/drafts/README.md) has the commands).
8. **HQ audit P2** waits for Sebastian's go; its browser checks are on `drafts/hq-audit-checks`.
9. **#80's request id** with the next Happy Supply schema file; **#93 to #95** (the retired Apps Script) need a spec first.
10. **For the stores:** 22 active Roll Play items at six stores are on no count list; 43 notes wait under Needs review, 34 of them at Rosslyn BOH (all read 12-25).
11. **`main` has no branch protection** (read 12-25): Sebastian's setting, CurrentState candidate 10.
12. **HQ → Stores on a phone** needs a sideways swipe for Edit, Change PIN and Archive: his call (#152).
13. **Pull requests SebHEH/mog-mobile#3 and #4** (from October) conflict with `main`; #3 isn't needed any more. #2 is an old draft, `claude/adoring-keller-70ndhq` a leftover test branch.
14. **The skill lint fails on `mog-add-store` and `mog-supabase-schema`** (a `: ` in the description; `mog-add-store`'s is over 1,024 characters). A description edit is Sebastian's to confirm.
15. **One command pair, once per old copy,** to get LF line endings: the main checkout on Sebastian's computer, and Donny's copy ([docs/MOG_ProjectNotes.md](MOG_ProjectNotes.md), CI and tests).
16. Both scheduled tasks on Sebastian's computer stay off.

## Files touched this chat

- **Source, the store app:** `template/index.html`, `template/sw.js`.
- **Source, HQ:** `template/hq/index.html`.
- **Supabase:** `supabase/schema_v48.sql`, `supabase/tests/smoke_v48.sql`, `plants_v48.json`, `check_api.sh`.
- **Generated by `build.py`:** the 13 store folders, `hq/index.html`.
- **Tests:** `vendor_now` (new), `audit_low_app`, `offline_queue`, `count_lists`, `signout_newday`, `hq_setup`, `pwa_direct`, `side_switch`, `sr_signin`, `deploy_tools`, `fake_supabase.js`, `phone_harness.js`, `tests/README.md`.
- **Skills:** `mog-deploy-workflow` (`SKILL.md`, `live_signed_in.js`, `drive.js`, `wait_live.py`, `route.py`), `mog-session-handoff` (`SKILL.md`, `helper_reports.py` new), `mog-add-store` (the cutoffs in step 3), `mog-cheatsheet` (one line).
- **Docs:** this file, the 12-22 audit, `docs/MOG_CurrentState.md` and its archive, `docs/MOG_LogicBlueprint.md` with its HTML, `docs/MOG_SupabaseMigration.md`, `docs/MOG_ProjectNotes.md`, `docs/MOG_FileInventory.md`, `docs/MOG_HQ_Audit_2026_12_24.md`, `docs/MOG_AuditMap.md`, `CLAUDE.md`.
- **Branch on GitHub:** `drafts/audit-166-173` has three more commits: the cases for what v0.50.0 left open (`dbb8133`), the first draft of schema v49 (`bfc86a7`), then the reviewed one and the draft for #185 (`da984c0`).

## Process lessons

- **The fixes of a review need a review.** Three rounds in a row, what was fixed for one round had new faults in the next, and one of them stored a half-typed number without a word. [→ mog-deploy-workflow]
- **A number about our own work that comes from memory is wrong:** how many helpers and rounds, on 12-25 and again today. A script counts them now. [→ mog-session-handoff]
- **The change logs don't show what was written straight into the database.** All 180 pars at Fairfax came in while this release was being checked, and only reading the numbers again showed it. [→ mog-session-handoff]
- **A tool that needs a workaround gets the missing option:** the wait script only knew HEAD, and a live check on an older build could wait forever. [→ mog-deploy-workflow]
- **A revert takes a schema file out of the repo while the database keeps it.** The recipe written this morning did that, and the next schema file would have been made from the version before. The one who checked the claims found it, and the last reader that my first rule against it kept the close's new code as well. [→ mog-deploy-workflow]
- **"The older faults are logged" is only true once someone holds the reports against the log.** Ten reports, 149 points: 27 were in no document, and one of those is #185, a wrong count at every store. [→ mog-session-handoff]
- **`!x` isn't `x === null`:** the test clock's empty string passed for "that day is over". Gate `pwa_direct` found it; compare with the value the app sets. [→ one-off]

**Skill gate:** no card. Four rules went in under his standing rule (fold a lesson in straight away and show him): the fixes of a review get their own look, and a rollback keeps the schema files (`mog-deploy-workflow`), the helpers' numbers come from `helper_reports.py`, and every live number the docs state is read again before the last commit (`mog-session-handoff`). Nothing else was new and recurring (checked: the lessons above, this repo's skills, the memory notes; no correction from him, no tool call he refused).

## Commits landed this session

```
aa0f9b6 App v0.50.0 at every store: the twelve after the canary (audit #166 to #170)
111da44 App v0.50.0 at the canary rprfo, with schema v48: what is counted on a renamed vendor's old list goes...
1c9ab2e HQ: the review of the copied cutoffs: a vendor with no delivery day left gets none; on days changed by...
729d563 Tools: route.py says HQ has no canary for the page build.py wrote too, not only for its source
83099ee HQ: a store set up from a library copies the vendors' order cutoffs along with their days; step 3 shows...
```

The skills' commit and the docs commit that carries this file come on top of these.

## Opening prompt for next session

```
First run git pull origin main, then read docs/MOG_CurrentState.md and "Where to start" in docs/MOG_SessionHandoff_2026_12_26.md.
Done 12-26: app v0.50.0 and schema v48 are live at all 13 stores (what is counted on a renamed vendor's old list reaches the night's order; a count keeps the day it was typed on), and a new store set up from a library copies the order cutoffs. 68 gates, CI green. Manage, Items shows what a par is changing from, at every store. Nothing waits to ship.
First read the night of 12-26, the first on schema v48; the handoff has the query.
If Sunday 12-27, 8 AM ET has passed: read how Rosslyn FOH's email went (CurrentState, In flight, says how), then ask me about the other nine linked stores and about #115; never turn a store on without my yes. After that, #124 and the recap email's gold can go with a deploy of close.
Then #185, live at every store: when someone else has counted an item and I open that list, the box is empty for up to 10 seconds, and + replaces their number. A fix (185.patch) is drafted on the branch drafts/audit-166-173: have it reviewed, then ship it as an app release, canary first.
Then #174, which I decided: when a duplicate vendor is removed and the other one gets its name on a day that is being counted, the number on the list that stays is ordered. Its schema file (v49.patch, same branch) is drafted, tested and reviewed: ask me for my go for that file. No app release.
Then ask me about #178 and #179, a count replaced or lost on a weak signal.
Never run a setup yourself, and never make up a par or a delivery day. P2 of the HQ audit waits for my go. Both scheduled tasks on this computer stay off.
Still waiting on me: Roll Play Fairfax's cutoffs and recipients, the TnY Rockville pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), and #111 tried once on a real phone.
```

---

## Later session: a par's before and after in Manage, Items (12-26, 8:55 AM ET on)

**Asked for:** Sebastian, with a picture of an item's panel: to see what a par is changing from while he adjusts it. The opening prompt and the Outstanding list above are up to date with this block.

### What shipped

- **Manage, Items, under the Par box** (`template/editor/Items.html`; live at every store: canary `rprfo` `2f7b360`, the other twelve `3ed7479`). While the par, how it works (Per delivery day or Fixed amount) or the main vendor differs from the saved item, a small table shows the par and each order day's full amount, before and after, what differs marked in the store's colour. It goes with Save, with Cancel and when the old number is typed again.
- A par that changes no day's amount says so: "The amounts stay the same: orders round up to whole units." The old par stays in view while the box is empty. An item that never had a par, and a new one, keep the line as it was.
- **The switch next to the Par box is in one row again.** Its two round buttons had taken the box's width of 100 px.

### Decided on cards (don't ask again)

- The look: the table, out of three versions shown. He opened the canary, and it looked right: all stores.
- The 180 pars at Roll Play Fairfax are his.

### Rollback (before the list above)

`git revert --no-commit -X theirs 3ed7479 2f7b360`, `python build.py`, `node tests/run_all.js`, commit, push. There is no schema file in it. Tried in a clone: the pages, the app and the tests equal the release before (`1db3644`).

### Validation

```
run_all: ALL PASS (68 gates)      (the canary's commit, and the build for all thirteen)
CI gates: success                 (2f7b360)
live_manage: OK (87 checks)       (rprfo, tnytf, leidtysonsf, rpfairfax, live; on the build before, 4 of the 7 new ones wrong)
live_boot: OK                     (the Items page of all 13 stores, the hub, HQ)
```

Pictures of the panel in English and Spanish, green and gold, with seven order days and amounts of up to four digits. All 13 pages on the web equal what was pushed. Not run: Safari.

### Outstanding (this block)

Nothing.

### Process lessons

- **A picture shows what it shows, not what the script was told to do:** the first pictures meant to be Spanish were English, and the check for text wider than its cell passed on them. In Spanish it failed. [→ mog-deploy-workflow]

**Skill gate:** no card. The one rule went in under his standing rule (fold a lesson in straight away and show him): a changed screen is looked at in Spanish too, with the longest numbers and all seven days (`mog-deploy-workflow`).

### Commits (this block; the last one, with these docs, isn't listed)

```
3ed7479 Manage, Items at every store: the par's before and after while it's being changed (the twelve after the canary rprfo)
e51255c docs: the par's before and after in Manage, Items is at the canary, the other twelve wait for a look; the...
892ea15 Skills: a changed screen is looked at in Spanish too, with the longest numbers and all seven days
2f7b360 Manage, Items at the canary rprfo: while a par is being changed, a table shows it and each order day's...
```
