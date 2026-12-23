# Session Handoff — full audit, and the two data-loss fixes

**Session date:** 2026-12-22
**Four sessions the same day: start at "Night session" at the bottom, its opening prompt replaces the three above it.**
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

---

## Night session — app v0.48.0, and schema v44 with the HQ page ready to run

**Session focus:** the first night on `close` version 9, then the drafts in the evening block's order.
**Outcome:** app v0.48.0 (cache v95, hub cache v15) is at every store (live, CI green). Schema v44, the HQ page and the new gates are written, tested and waiting on the branch `next/v44-hq-gates`; nothing of them is live. The night check couldn't be done: this session ended before midnight.
**Next session focus:** the night check, then v44.

**STILL OUTSTANDING (since 2026-12-21):** TnY Rockville's pick sheet: 68 items on both sides, to settle before Rockville FOH's first count (not read again tonight).

### What shipped

- **App v0.48.0 / store cache v95 / hub cache v15** (canary rpr, rprfo and the hub's worker `ce8adf0`; every store `37d072b`; the drafts' app part ported with asserted anchors, then changed as below):
  - #128: a PIN changed in HQ. The phone sends the old PIN once, then shows the PIN screen with the decided line. A refused PIN is never kept.
  - #118, #120, #123, #132: Sign out forgets the name at both sides, Exit manager drops the Manage session, Enter twice sends one PIN (the app and Manage's own card).
  - #119 (phone half): a typed count over 100000 leaves the last number.
  - #121, #131, #122: a store update keeps the hub's and the other side's offline page; both workers keep an icon file only when it came down well.
- **What an independent review of the drafts found, fixed before the canary** (none was in the drafts):
  - a wrong PIN typed after the change was sent again each time the app was hidden, and locked the store;
  - counts typed just before the PIN screen could be saved into the next day's order. Now they go at the next sign-in if it's still their day; otherwise they stay that day's draft;
  - two calls at once each sent the old PIN; Manage asked for the PIN a second time; an update whose page didn't come down left the phone with none.
- **Verified:** `run_all: ALL PASS (61 gates)` on the full build; CI green on both pushes; 27 checks in Edge on the live canary with every Supabase call answered by the fake server (the PIN change mid-count, the old PIN typed again, the next day, Manage, both workers, no signal); `live_boot` clean at rprfo, rpr, the hub, rpt, tnyt, tnyrf and leidtysonsf. Not seen: Safari or a real phone. Rollback: `git revert 37d072b ce8adf0`, then a new cache version.

### Ready on the branch `next/v44-hq-gates` (four commits on top of the fan-out, not live)

**Shipped later the same night (about 10:40 PM ET): schema v44 and the HQ page are live and the branch is merged, so skip the steps below and the opening prompt's "Then ship the branch". Still open: Outstanding 1 to 7. Detail: `docs/MOG_CurrentState.md`.**

`run_all: ALL PASS (63 gates)`, `run_pglite: ALL PASS`, both other PGlite scripts pass, all on the branch as pushed.

1. **`supabase/schema_v44.sql`**, generated with `sqlgen.py` from the live definitions and compared with the drafts: #112, #113, #114, #119, #125, #129, #130; its header says what each does. `smoke_v44.sql` 33/33, 24 planted defects caught, the fake and the docs done.
   - Read live 12-22: no count-list row on the wrong vendor, no card naming a gone vendor or missing its main one, highest count 253, all five pairs as expected. So nothing live meets the new refusals.
   - The fuzz: 41,485 single saves, none refused by the new check; 30,000 Undo and two-people sequences, no item left on the wrong list.
   - `delete` is in two function bodies: Sebastian watches for the connector's question.
   - Once live, Undo of change 1335 is refused on purpose.
2. **The HQ page** (`template/hq/stores.js`): #113, #114, #116, with a gate for the pairing card, and the Change PIN card's wording. Only once v44 is live.
3. **Gates:** `build_output` (#81), `lists_fuzz`, `ui_pass` on a CRLF clone (#133), `tests/README.md` (#88, #126).

**To ship it, in this order:**
1. `git fetch`, then in the branch `git rebase origin/main`; run the gates again.
2. On Sebastian's go: run `schema_v44.sql`, `smoke_v44.sql` (33 PASS), `check_api.sh` (216 expected).
3. Merge the branch into `main` (fast-forward) and push: HQ goes live with it, there is no canary. Then open HQ → Stores → Edit store once.
4. Set the audit's rows and CurrentState to live; delete the branches `next/v44-hq-gates` and, after item 5 below, `drafts/audit-lows-2026-12-22`.

### Decided on a card tonight

- **Schema v44: yes**, in the next session, with Sebastian watching for the connector's confirmation.
- **#115:** look at it after Sunday 12-27, on Rosslyn FOH's first email.
- **HQ's Change PIN card** names both sides ("... at this store, and at its other side (BOH or FOH) if it has one."): on the branch.
- **The skill rule** in Process lessons: add it.

### Outstanding (carry forward)

1. **The first night on `close` version 9** (the 12-22 cycle, just after midnight on 12-23): `select * from mog.night_log order by id desc limit 30;` should show a `close` ok at all 11 stores and every owed recap ok. Read tonight before the close: the 12-21 cycle was clean.
2. **After Sunday 12-27, 8 AM:** read `mog.unscanned_runs` and `mog.night_log` (step `unscanned`) for `rprfo`, then ask Sebastian about the other nine linked stores. Never on without his yes.
3. **#111 on a real phone, once:** count at BOH in airplane mode, tap FOH, signal back on: "Offline counts from BOH synced".
4. **TnY Rockville's pick sheet** (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), and the items on no count list (the audit's table).
5. **#124** (a second Sunday test email within 6 hours isn't sent): still only in the drafts (`hq_fixes.py`, the `core.mjs` part, and `hq_gates.py`, the `unscanned_invoices` part). Ship it with the next deploy of `close`.
6. **Left of #126:** the Blueprint renderer's path in `mog-session-handoff`'s SKILL.md names a folder that isn't on this computer (a skill edit, its own commit).
7. **Noticed, not changed:** a restored draft on the count screen waits for the next edit or Save; the 4-second autosave doesn't pick it up by itself. As before this version.

### Files touched

- **App:** `template/index.html`, `template/sw.js`, `sw.js`, `apps-script/EditorShell.html`; every store's folder (generated).
- **Gates:** `tests/audit_low_app.test.js`, `sr_signin.test.js`, `signout_newday.test.js`, `ui_pass.test.js`, `pwa_direct.test.js`.
- **Docs:** `MOG_LogicBlueprint.md` and `.html` (R15a), the KM brief, the audit, CurrentState, this handoff.
- **On the branch only:** `supabase/schema_v44.sql`, `smoke_v44.sql`, `plants_v44.json`, `smoke_v32.sql`, `smoke_v38.sql`, `check_api.sh`, `tests/fake_supabase.js`, `hq_edit_store.test.js`, `build_output.test.js`, `lists_fuzz.test.js`, `template/hq/stores.js`, `hq/stores.js`, docs.

### Process lessons

- **A change to sign-in or to saving counts gets an independent review that drives the app, before its canary.** The drafts passed every gate; the review found six problems in them. [→ mog-deploy-workflow]
- A gate can hold the bug in place: `pwa_direct` "typed" one wrong PIN and let the app send it five times. A gate that fails on a fix is read before it's changed. [→ one-off]
- Check the screen as well as the server: the unsent count had been saved, and the reopened list still showed the old number, because Today loaded first. [→ one-off]
- A planted-defect control whose text holds a newline fails on a CRLF checkout (a rebase in a worktree makes one). [→ one-off]
- A shell pipe hid a failing gate behind `tail` and the commit went through, locally; check the last line before committing. [→ one-off]

**Skill gate:** one question. "Add tonight's lesson to this repo's deploy skill?" → Add it. In its own commit. Checked: the lessons above; Sebastian's four answers (all as recommended); no rejected tool uses.

### Commits landed

```
f65e20e Skills: a change to sign-in or to saving counts gets an independent review that drives the app before its canary (mog-deploy-workflow)
37d072b Fan-out: a PIN changed in HQ asks for the new one, and the audit's app LOWs, at every store (audit #118 to #123, #128, #131, #132; app v0.48.0, cache v95)
ce8adf0 Canary rpr and rprfo, and the hub's worker: a PIN changed in HQ asks for the new one instead of locking the store out, with unsaved counts kept to their own day; Sign out and Exit manager forget both sides; Enter twice sends one PIN; a count over 100000 keeps the last number; a store update keeps the hub's and the other side's offline page, and a failed icon file isn't kept (audit #118 to #123, #128, #131, #132; app v0.48.0, cache v95, hub cache v15)
(branch next/v44-hq-gates, not on main)
0c65b3f HQ, Change PIN: the card says both sides are signed out (audit #112; needs schema v44 live first)
d07852c Gates: a page that isn't what build.py writes fails CI (audit #81); a fuzz over every catalog save, Undo and two people at once holds cards and count lists in step; ui_pass on a fresh Windows clone (#133); tests/README (#88, #126); HQ built
8d6f6a9 HQ, Edit store: an old form sends only what it changed, a save whose answer was lost says what to do, and the card says when a BOH | FOH pair ends or starts (audit #113, #114, #116; needs schema v44 live first)
947cd0a Schema v44: a save or an Undo never leaves an item on the wrong count list, or removes an area or vendor that still has items; a PIN change signs out both sides; Edit store keeps what's left out and names a pair that ended or started; an impossible count is skipped; Store Reports' name is cut at 40 (audit #112 to #114, #119, #125, #129, #130; not run live yet, and only once app v0.48.0 is at every store)
```

### Opening prompt for next session

```
Read docs/MOG_CurrentState.md and docs/MOG_SessionHandoff_2026_12_22.md (its "Night session" block) first, and run git pull.
Done 12-22 night: app v0.48.0 at all 11 stores (the audit's app LOWs; a PIN changed in HQ no longer locks a store out). Schema v44, the HQ page and the new gates are ready on the branch next/v44-hq-gates, nothing of them live.
First: read mog.night_log for the first night on close version 9 (the 12-22 cycle): a close ok at all 11 stores, every owed recap ok.
Then ship the branch in the block's order: I said yes to schema v44 (12-22, on a card); tell me before you send it, so I can approve the connector's question. Never the HQ page before v44 is live.
If Sunday 12-27 has passed: read how Rosslyn FOH's email went (mog.unscanned_runs), then ask me about the other nine linked stores and about #115 (one MarginEdge unit for BOH and FOH); never turn a store on without my yes.
Still waiting on me: the TnY Rockville pick sheet (https://claude.ai/artifact/TeScSgERAirnivhYne6jEE), and #111 tried once on a real phone.
```
