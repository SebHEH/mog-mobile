# Session Handoff — schema v44 and the HQ page live, the first night on `close` version 9 clean

**Session date:** 2026-12-23 (began 2026-12-22 at 10:30 PM ET)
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
