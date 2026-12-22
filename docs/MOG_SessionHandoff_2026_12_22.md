# Session Handoff — full audit, and the two data-loss fixes

**Session date:** 2026-12-22
**There is a later session the same day: start at "Later session" at the bottom, its opening prompt replaces the one above it.**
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
