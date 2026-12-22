# Session Handoff — full audit, and the two data-loss fixes

**Session date:** 2026-12-22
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
