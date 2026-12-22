# Session Handoff — full audit, and the two data-loss fixes

**Session date:** 2026-12-22
**Three sessions the same day: start at "Evening session" at the bottom, its opening prompt replaces the two above it.**
**Session focus:** a full audit of the code, its logic and the live system, then the fixes Sebastian picked.
**Outcome:** 22 new findings (#105 to #126); daily ordering is healthy (read live). Fixed: a Manage save after an expired session no longer overwrites someone else's change (#105), and HQ can't delete a live store (#106, schema v42 live). The Sunday invoices email is safe to turn on (#108, #109; `close` version 9); it's off at every store until Sebastian says yes, and a sample went to him.
**Next session focus:** Sebastian's answer on the Sunday email, the first night on `close` version 9, then #110 and #111.

---

## What shipped

- **The audit** ([MOG_Audit_2026_12_22.md](MOG_Audit_2026_12_22.md), `4f8c154`): what changed in every area since its last sweep, the 12-02 open items, and the live database (read only). The audit map is stamped at `f6e451b`. CurrentState corrected from the live read: v40 is live, `close` is still version 8, both test stores are deleted.
- **#105** (`239f081` canary rprfo, then every store: see Commits): `template/editor/host.js`. A session that renews by itself used to load fresh tables and send the page's old draft over them. Now the save goes again from the tables the page was drawn from, so it meets the CONFLICT and #66's merge. Gate `editor_host` (three scenarios, 2 controls). Editor pages only, no app version.
- **Schema v42, live** (`4618576`; run through the connector on Sebastian's pick; smoke_v42 23/23 live, 13 planted defects caught, `check_api.sh` 215/215, the five functions' bodies equal to the file by hash):
  - #106: Edit store refuses to make a store in use a test store, and only a test store can be deleted.
  - #108: the Sunday email waits while a store's newest MarginEdge invoice came in over 36 hours ago.
  - #109: the maintainer's alert names a Sunday email that gave up and a feed that is behind.
  - A switch per store, `mog.stores.unscanned_on`, off at all 11. Without it the next `close` deploy would have started emails to the GMs unasked.
- **The Edge Function `close` is version 9** (12:21 PM ET, on Sebastian's yes): v33's Sunday email and v42's alerts. Read back and byte-identical to the repo, 401 without the secret, verify_jwt off. The deploy tool turned two escapes in `core.mjs` into the characters themselves, so the repo now has the characters (same text, gates pass). Rollback: version 8's files are `f1ec18d`'s.
- **`mog.unscanned_test`** is live (the one function of `night_schedule.sql` that was missing); a sample for Rosslyn BOH went to Sebastian only.
- Why `store_retire` didn't change: a real test store has counts and orders of its own, so the guard belongs on the tick.

## Outstanding (carry forward)

1. **Check the first night on `close` version 9** (the 12-22 cycle, just after midnight on 12-23): `select * from mog.night_log order by id desc limit 30;` should show a `close` ok at all 11 stores and every owed recap ok.
2. **#107, Sebastian's answer:** he has the sample (Rosslyn BOH). Ask whether to turn the email on. The next Sunday is 12-27, 8 AM. On a yes: one store first (`update mog.stores set unscanned_on = true where slug = 'rprfo';`), the rest after a good Sunday.
3. **"Remove leidtyson"** (#117): deleted in HQ; its `stores.json` entry, folder and page are still here.
4. **For the stores:** Rosslyn BOH's chicken breast (par 4) is on no count list, and 18 more active items at the Roll Play stores aren't either (the audit's table). Sebastian's or the stores' to set.
5. TnY Rockville's pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), as in CurrentState.
6. The audit's next items: #110 (a bad invoice scrape sent twice), #111 (offline counts left behind on a BOH | FOH switch), then the LOWs. App changes go to the canary rprfo first.

## Files touched this chat

- **App:** `template/editor/host.js`; every store's `editor/host.js` (generated).
- **Supabase:** `supabase/schema_v42.sql`, `supabase/tests/smoke_v42.sql`, `plants_v42.json`, `smoke_v33.sql` (its stores' switch on, an invoice per unit), `check_api.sh`, `supabase/functions/close/core.mjs`.
- **Gates:** `tests/editor_host.test.js`, `night_alert.test.js`, `hq_edit_store.test.js`, `fake_supabase.js`.
- **Docs:** the audit, `MOG_AuditMap.md`, `MOG_CurrentState.md`, `MOG_LogicBlueprint.md` and `.html` (R15c), `MOG_ProjectNotes.md`, `MOG_SupabaseMigration.md`, `MOG_FileInventory.md`, `CLAUDE.md` (import), this handoff.
- **Skills:** `mog-pwa-audit`, `mog-deploy-workflow`.
- **Outside the repo:** the live database (schema v42, `mog.unscanned_test`), the Edge Function `close` version 9.

## Process lessons

- **After fixing how a save merges, list every other road to the same save.** #66 fixed a refused save; a renewed session took another road around it (#105). Lens 12. [→ mog-pwa-audit]
- **Anything new that writes to people ships behind a per-store switch, off.** v33 had none, so any `close` deploy would have mailed the GMs. [→ mog-deploy-workflow]
- A deploy the permission check refused in a helper ran in the main session once Sebastian said yes on a card; ask there first next time. [→ one-off]
- The deploy tool turns a backslash-u escape into its character (already in this computer's memory): compare after every deploy, as the skill says. [→ one-off]
- An audit reads the live system too: three facts in CurrentState were wrong. The global working rules already say so. [→ one-off]

**Skill gate:** one question. "Add today's two lessons to this repo's skills?" → Add both (Sebastian), in their own commit (`2947dda`). Checked: the lessons above; Sebastian's picks this session (fix both data-loss problems, fix the Sunday email then ask, deploy `close`; all as recommended).

## Commits landed this session

```
e65d36c Fan-out: a Manage save after the session ran out keeps what someone else changed, at every store (audit #105)
2947dda Skills: an audit lens for data swapped under an open draft (mog-pwa-audit); anything that writes to people ships behind a switch that's off (mog-deploy-workflow)
4618576 Schema v42: a store in use can't become a test store; the Sunday invoices email has a switch, waits for the feed, and tells the maintainer when it fails (audit #106, #108, #109; not run live yet)
239f081 Canary rprfo: a Manage save after the session ran out, or saved again after a second conflict, keeps what someone else changed (audit #105)
4f8c154 docs: audit 2026-12-22 -- every area since its last sweep and the live system: #105 to #126; CurrentState corrected from the live read (v40 live, close still version 8, the test stores deleted)
```
## Opening prompt for next session

```
Read docs/MOG_CurrentState.md and docs/MOG_SessionHandoff_2026_12_22.md first, and run git pull.
Done 12-22: a full audit (docs/MOG_Audit_2026_12_22.md, #105 to #126); #105 at every store; schema v42 and the Edge Function close version 9 live (#106, #108, #109).
First: read mog.night_log for the first night on version 9 (the 12-22 cycle): a close ok at all 11 stores, every owed recap ok.
Then ask me whether to turn on the Sunday invoices email to the GMs (I have the sample); it's off at every store, never turn it on without my yes.
After that: "Remove leidtyson", then audit #110 and #111 (app changes: canary rprfo first).
```

---

## Later session — the Sunday email, "Remove leidtyson", #110 and #111

**Session focus:** the night check, Sebastian's answer on the Sunday email, "Remove leidtyson", then audit #110 and #111.
**Outcome:** all done except the night check, which couldn't be: the 12-22 cycle closes just after midnight on 12-23. The Sunday email is on at Rosslyn FOH only; `leidtyson` is off the web; schema v43 is live; app v0.47.0 is at every store.
**Next session focus:** the first night on `close` version 9, then the audit's LOWs from #112.

**STILL OUTSTANDING (since 2026-12-21):** TnY Rockville's pick sheet has no answers (read 12-22): 68 items on both sides, to settle before Rockville FOH's first count.

### What shipped

- **#107, the Sunday invoices email:** `mog.stores.unscanned_on` true at `rprfo` only (Sebastian's pick: one GM sees it first if the matching is off). First email Sunday 12-27, 8 AM ET, if anything is missing; last week it would have listed 5 orders there, 12 at six stores. Undo: `update mog.stores set unscanned_on = false where slug = 'rprfo';`.
- **#117, "Remove leidtyson"** (`bbf2778`): its `stores.json` entry and folder gone, `validate.py gone` OK, the page answers 404. No test store is left.
- **#110, schema v43, live** (`1a858c0`; through the connector on Sebastian's go, no confirmation asked; `smoke_v43` 11/11 PASS live, `check_api.sh`: `215 passed, 0 failed`, 6 planted defects caught, the live body equal to the file by hash): `mog_invoices_sweep` counts an invoice's absence once a New York day (`mog.me_invoices.missed_on`) and refuses a list missing over a tenth of the invoices, and over 2. The 2 keep short windows usable; live, a unit has 68 to 178 invoices in 21 days. Rollback: the function from `schema_v35.sql`.
- **#111, app v0.47.0 / cache v94** (canary rpr and rprfo `eeffbf4`, every store `9511e7a`; CI green on both; Tysons BOH, TnY Tysons BOH, Rockville FOH and Lei'd Tysons FOH boot-checked): `drainOtherSide_` in `template/index.html` runs the same drain over the other side's queue, signed in there with the PIN the page holds. Sending both queues, not a "counts waiting at BOH" banner, because a banner leaves the KM a step.
  - Each page leaves its storage key under `mog_ns_<slug>` at start; the other side finds the queue by it.
  - A refused PIN is tried once and never again (it counts toward that store's lockout); any other failure waits a minute.
  - Sign out counts both sides' waiting counts.
  - Limit: with no signal, or nobody signed in at either side before midnight, the counts still miss the day's order.
- **Skills** (`6af1c7a`, three picks): see Process lessons.
- `docs/MOG_CurrentState.md`: 16 table rows from 12-08 and older moved to `docs/archive/MOG_CurrentState_history_2026_12_22.md`; the Versions line brought up to v0.47.0 (part of #126).

### Outstanding (carry forward)

1. **The first night on `close` version 9** (the 12-22 cycle, just after midnight on 12-23): `select * from mog.night_log order by id desc limit 30;` should show a `close` ok at all 11 stores and every owed recap ok. No reminder is set: one can't wake a session here.
2. **After Sunday 12-27, 8 AM:** read `mog.unscanned_runs` and `mog.night_log` (step `unscanned`) for `rprfo`, then ask Sebastian about the other nine linked stores. Never on without his yes.
3. **#111 on a real phone, once:** count at BOH in airplane mode, tap FOH, signal back on: "Offline counts from BOH synced". Sebastian sent it to every store without trying it.
4. **TnY Rockville's pick sheet** (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), as above and in CurrentState.
5. **For the stores:** Rosslyn BOH's chicken breast (par 4) is on no count list, and 18 more active items at the Roll Play stores aren't either (the audit's table).
6. **The audit's LOWs**, from #112 (a PIN change leaves the other side's sessions open).
7. **Noticed, not changed:** the skill lint fails on `mog-add-store` and `mog-supabase-schema`: their descriptions hold a `: ` that a strict YAML parser rejects (`mog-add-store`'s is also 1,118 characters, over the 1,024 cap). A description edit is Sebastian's to confirm.
   The lessons check looks for `memory` notes only in the repo's own project folder, so a session started in the home folder tags them by full path (global `session-handoff`; no proposal filed).

### Files touched

- **App:** `template/index.html`, `template/sw.js`; every store's `index.html` and `sw.js` (generated); `stores.json`; `leidtyson/` removed.
- **Supabase:** `supabase/schema_v43.sql`, `supabase/tests/smoke_v43.sql`, `plants_v43.json`, `smoke_v35.sql` (its second absence is another day's), `check_api.sh` (a comment).
- **Gates:** `tests/side_switch.test.js`, `signout_newday.test.js`, `offline_queue.test.js`, `invoices.test.js`, `fake_supabase.js`.
- **Docs:** the audit, CurrentState and its archive, `MOG_LogicBlueprint.md` and `.html` (R14), `MOG_ProjectNotes.md`, `MOG_SupabaseMigration.md`, `MOG_FileInventory.md`, `CLAUDE.md`, this handoff.
- **Skills:** `mog-deploy-workflow` (SKILL.md, `scripts/live_signed_in.js`).
- **Outside the repo:** the live database (schema v43, `unscanned_on` at `rprfo`).

### Process lessons

- **A canary whose changed behaviour ran clean in a real browser doesn't need Sebastian's look;** a change to how a screen looks does. CLAUDE.md and the skill disagreed. [→ mog-deploy-workflow]
- **A change to how BOH and FOH work together needs both on the new version,** so its canary is rpr and rprfo. [→ mog-deploy-workflow]
- **What sits behind the sign-in can be tested on the live page** with `tests/fake_supabase.js` answering every call: no PIN, no live data. [→ .claude/skills/mog-deploy-workflow/scripts/live_signed_in.js]
- A reminder set from this session is saved but never runs, so a next-morning check goes in the handoff as a step. [→ C:/Users/RAD-SEB/.claude/projects/C--Users-RAD-SEB/memory/reminders-dont-wake-this-session.md]
- Git Bash's `sed` also hides a file's CRLF when reading it (`sed | cat -A` showed LF for a CRLF `stores.json`). [→ C:/Users/RAD-SEB/.claude/projects/C--Users-RAD-SEB/memory/git-bash-sed-strips-crlf.md]
- A Python heredoc holding a backslash was refused twice before the script went through Write; the rule was already known. [→ C:/Users/RAD-SEB/.claude/projects/C--Users-RAD-SEB/memory/bash-heredoc-backslash-hook.md]
- `run_all.js` takes about 5 minutes here, so a check that needs the commit runs after it, not beside it: the first live wait looked for a commit that didn't exist yet. [→ one-off]

**Skill gate:** three questions. "Change when a canary goes to the other stores?" → No card if I tested it. "Both Rosslyn stores as the canary for a two-sided change?" → Apply. "Keep the browser test as a script?" → Apply. All in `6af1c7a`. Checked: the lessons above; Sebastian's picks (the email at one store first, v43 run, v0.47.0 sent without trying it); no rejected tool uses.

### Commits landed

```
6af1c7a Skills: a canary that ran clean in a real browser fans out without a question, a two-sided change uses rpr and rprfo, and live_signed_in.js tests the live pages past the PIN on the fake server (mog-deploy-workflow)
9511e7a Fan-out: counts saved offline at one side go from the other side's page too, at every store (audit #111; app v0.47.0, cache v94); docs: schema v43 live
eeffbf4 Canary rpr and rprfo: counts saved offline at one side go from the other side's page too (audit #111; app v0.47.0, cache v94)
1a858c0 Schema v43: one bad MarginEdge list, sent twice, no longer marks good invoices as removed; an absence counts once a day, a list missing over a tenth is refused (audit #110; not run live yet)
bbf2778 Remove leidtyson: the deleted test store's entry, folder and page (audit #117); the Sunday invoices email on at Rosslyn FOH only
```

### Opening prompt for next session

```
Read docs/MOG_CurrentState.md and docs/MOG_SessionHandoff_2026_12_22.md (its "Later session" block) first, and run git pull.
Done 12-22: audit #105 to #111 and #117; schema v43 live; app v0.47.0 at all 11 stores; the Sunday invoices email on at Rosslyn FOH only.
First: read mog.night_log for the first night on close version 9 (the 12-22 cycle): a close ok at all 11 stores, every owed recap ok.
If Sunday 12-27 has passed: read how Rosslyn FOH's email went (mog.unscanned_runs), then ask me about the other nine linked stores; never turn one on without my yes.
Still waiting on me: the TnY Rockville pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), and #111 tried once on a real phone.
Then the audit's LOWs from #112. A canary you ran clean in a real browser fans out without asking; a change to how a screen looks waits for me.
```

---

## Evening session — the vendor list sync bug, and the audit's LOWs re-probed

**Session focus:** Sebastian's report "MOG Vendor List Sync Bug" (a PDF, 12-22), then the audit's LOWs from #112.
**Outcome:** the bug is fixed at every store (`3c70776`, `60532d9`; editor pages only, no app version) and its 5 bad records are corrected live. Every LOW from #112 was re-probed: all still happen except half of #126. Their fixes are written and tested as drafts, not shipped.
**Next session focus:** the first night on `close` version 9, then the drafts in the order below.

**STILL OUTSTANDING (since 2026-12-21):** TnY Rockville's pick sheet has no answers (read 12-22, 2 PM): 68 items on both sides, to settle before Rockville FOH's first count.

### What shipped

- **The cause:** Shelf to Sheet's save (`reorderPickPath` in `template/editor/catalogEdit.js`) changed the vendor's count list and left the item's card, and the item's next edit rebuilt the list from the card. Rosslyn FOH, 12-16: Chopsticks taken off Webstaurant's list at 2:24 PM, back at 2:41 PM when its pack text changed. The 3 extra rows at Founders BOH came with the May import.
- **Live data, on Sebastian's yes** (through `mog.editor_apply_ops`, logged, rehearsed with a rollback first): change 1334, Webstaurant off both Ramekin cards at Rosslyn FOH; change 1335, Scanned Stamp and Creamer off IGF's list and Windex off Chef Center's at Founders BOH. Read after: no item on the wrong list and none missing from one, at all 11 stores.
- **The fix** (canary rprfo and HQ `3c70776`, every store `60532d9`):
  - Off a backup's list, the vendor comes off the item too, in the same change (one Undo), unless it's the item's only vendor. The page says so before Save and after.
  - An item's first storage area, and a deleted area another of its lists doesn't use, are followed on all its vendors' lists (`syncRowsOf`).
  - A route set in HQ on an item with no main vendor puts the item on that vendor's list (`hqRoutes`).
  - Needs review → Apply changes only that item; it used to take the vendor off every card with no row on that list. Never used live (0 in the log).
  - `host.js`: whatever a save fails on, the page goes back to the tables its draft came from, so saving again can't take a vendor off someone else's item. `mergeReplay` refuses a replay that would change something this save never did.
- **Verified:** `run_all: ALL PASS (61 gates)` before each push; CI green on the canary; `live_manage: OK` on the live pages of rprfo, tnyrf and rpfr (the 12-16 case: off, a pack edit, both Undos). A fuzz over every write function (41,485 saves) breaks the rule in one case only, the next bullet's.
- **Left as it is, Sebastian's pick:** off its *main* vendor's list, the item keeps its vendors; while a backup's list still has it, its next edit puts it back (Blueprint R7, the KM brief).
- **Not closed yet:** an Undo, or two people editing at once, can still leave an item on the wrong list. Only the database can refuse that: the check is in the v44 draft.

### Decided on cards (don't ask again)

- PIN screen, on a phone still holding an old PIN: "The store PIN was changed. Enter the new one." / "El PIN de la tienda cambió. Escribe el nuevo."
- #114: HQ says it on the saved card (`No longer paired with …` / `Now paired with …`); no renaming of both sides.
- #116: the three sentences after a lost answer (edit, new store, delete), as in `hq_fixes.py`.

### The drafts, in this order

Branch `drafts/audit-lows-2026-12-22`, folder `drafts/`: written and run by helper agents against `bb9ae01`, not reviewed line by line. `findings.txt` has every repro, fix and gate. Each file asserts its anchors, so one that moved stops it. Delete the branch once ported.

1. **App v0.48.0 / store cache v95 / hub cache v15** (canary rpr and rprfo):
   - `app_fixes.js` (#118, #120 to #123) with `app_gates.js`; `app_other_store_page.js` replaces #121's line and also keeps the other side's offline page;
   - `patch44.py`, part `app`, then `adj.py`: a PIN changed in HQ is tried once, not at every tick; a count over 100000 keeps the last number;
   - Manage's own PIN card sends twice on a double Enter (`apps-script/EditorShell.html`; `editor-pin-enter-twice` in `findings.txt`).
   - For #122 don't use the audit's fix: `crossorigin` on the link leaves every phone without icons on the first load. The hub's `sw.js` is live on push, with no canary.
2. **Schema v44, only once 1 is at every store** (before that, #112's SQL would let phones holding an old PIN lock out the other side too). Sebastian's go for the file; `delete` is in two bodies, so he watches for the connector's question.
   - `v44_guard_and_undo.sql`: refuses a save or an Undo that leaves an item on the list of a vendor it doesn't have, an inactive item on any list, or a deleted area or vendor with items still on it (today that Undo wipes their rows for good). Undo then names the change to undo first.
   - `gen44.py` (#112, #114, #119, #125) and `v44_store_edit.sql` (#113's lines; the same function as #114's, so join them).
   - The fake: `fake_guard_check.mjs`, `fake_guard_deletes.mjs` (its host.js part is shipped), `patch44.py` part `fake`, `hq_fixes.py`'s fake part. `smokefix.py`: the rows of smoke_v32 and v38 that pin the old behaviour.
   - Still to write: the header, `smoke_v44.sql`, `plants_v44.json`, the `check_api.sh` lines, the fake's later-change lookup, the docs.
   - Once live, Undo of change 1335 is refused on purpose: it would put the 3 rows back.
3. **The HQ page, only once v44 is live** (on the old SQL it refuses most Edit store saves, and HQ has no canary): `hq_fixes.py`, `hq_gates.py`, `patch44.py` part `page` (#113, #114, #116).
4. **Gates and docs:** `build_output.test.js` (#81: CI fails when a page isn't what `build.py` writes); `lib.js` and `lists_fuzz_*.js` as a gate; `ui_pass` on a CRLF clone (one `.replace`); the rest of #126 and #88's one line.
5. **#124** (a second Sunday test email within 6 hours isn't sent): the edit is in `hq_fixes.py`. Ship it with the next deploy of `close`, after the first nights on version 9 are read.

### Outstanding (carry forward)

1. **The first night on `close` version 9** (the 12-22 cycle, just after midnight on 12-23): `select * from mog.night_log order by id desc limit 30;` should show a `close` ok at all 11 stores and every owed recap ok. The 12-21 cycle, the last on version 8, was clean.
2. **After Sunday 12-27, 8 AM:** read `mog.unscanned_runs` and `mog.night_log` (step `unscanned`) for `rprfo`, then ask Sebastian about the other nine linked stores. Never on without his yes.
3. **#115 is his to decide:** BOH and FOH share one MarginEdge unit, so an invoice goes to the older order of either side. At Rosslyn it can touch Webstaurant and Amazon orders, so Rosslyn FOH's Sunday email can name the wrong side's order.
4. **#111 on a real phone, once:** count at BOH in airplane mode, tap FOH, signal back on: "Offline counts from BOH synced".
5. **TnY Rockville's pick sheet** (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), and **the items on no count list** (the audit's table), as above.
6. **Noticed, not changed:** Shelf to Sheet's boxes touch each other (no gap), and its bar counts an item that only slid up a place as moved.

### Files touched

- **App:** `template/editor/catalogEdit.js`, `host.js`, `ShelfToSheet.html`; every store's `editor/` copies and `hq/catalogEdit.js` (generated).
- **Gates:** `tests/catalog_edit.test.js`, `editor_host.test.js`, `manage_pages.test.js`, `wh_routes.test.js`.
- **Docs:** the audit, CurrentState and its archive, `MOG_LogicBlueprint.md` and `.html` (R7), the KM brief, `MOG_ProjectNotes.md`, this handoff.
- **Skills:** `mog-supabase-schema`, `mog-pwa-audit`, `mog-deploy-workflow` (`scripts/live_manage.js`).
- **Outside the repo:** the live database (changes 1334 and 1335).

### Process lessons

- **A one-off data fix goes through the app's own save path**, logged with Undo, after a live rehearsal that raises at the end and rolls back. [→ mog-supabase-schema]
- **One fact kept in two places:** write the rule down and run every write function against it. Reading found one cause; the run found three more, and a helper told to break the fix found six holes in it, one of which would have dropped a counted item from that night's order. [→ mog-pwa-audit]
- **A Manage page can be tested live on a computer screen** with no PIN and no live data. [→ .claude/skills/mog-deploy-workflow/scripts/live_manage.js]
- A hook refuses a Workflow until Sebastian says yes, ultracode or not: ask on the first card. [→ C:/Users/RAD-SEB/.claude/projects/C--Users-RAD-SEB/memory/subagent-budget-three.md]
- An audit's suggested fix is a guess until it's run: #122's would have taken the icons off every phone for one load. The audit already says to re-probe its LOWs. [→ one-off]

**Skill gate:** three questions. "Make the app's own path the rule for one-off data fixes?" → Apply. "Add the audit lens for one fact in two places?" → Apply. "Keep the computer-size browser test as a script?" → Apply. All in `898a220`. Checked: the lessons above; Sebastian's answers (the list rule, both data fixes, the 6 helpers, the new wording, the three texts above, all as recommended); no rejected tool uses.

### Commits landed

```
898a220 Skills: a one-off fix to a store's items or lists goes through the app's own path, logged and undoable (mog-supabase-schema); an audit lens for one fact kept in two places (mog-pwa-audit); live_manage.js tests a live Manage page on a computer screen, on the fake server (mog-deploy-workflow)
60532d9 Fan-out: count lists and item cards stay in step at every store (the vendor list sync bug of 2026-12-22; editor pages only, no app version)
3c70776 Canary rprfo and HQ: count lists and item cards stay in step -- off a backup's list the vendor comes off the item too, an item's first area and a deleted area are followed on all its lists, a phone's one-day add applied for good changes that item alone, and a failed save can't take a vendor off someone else's item
```

### Opening prompt for next session

```
Read docs/MOG_CurrentState.md and docs/MOG_SessionHandoff_2026_12_22.md (its "Evening session" block) first, and run git pull.
Done 12-22 evening: the vendor list sync bug fixed at every store and its 5 records corrected; the audit's LOWs re-probed, their fixes drafted on the branch drafts/audit-lows-2026-12-22.
First: read mog.night_log for the first night on close version 9 (the 12-22 cycle): a close ok at all 11 stores, every owed recap ok.
If Sunday 12-27 has passed: read how Rosslyn FOH's email went (mog.unscanned_runs), then ask me about the other nine linked stores; never turn one on without my yes.
Then port the drafts in the block's order: app v0.48.0 (canary rpr and rprfo), then schema v44 on my go, then the HQ page, then the gates. Never v44 before the app is at every store, never the HQ page before v44 is live. The wording is decided in the block.
Still waiting on me: the TnY Rockville pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), #111 tried once on a real phone, and #115 (one MarginEdge unit for BOH and FOH).
```
