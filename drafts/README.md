# Cases, tried fixes and two drafts for the audit's #166 to #185 (2026-12-25 and 12-26)

From the independent reviews of app v0.49.0; the entries are in `docs/MOG_Audit_2026_12_22.md`. Every script drives
the built pages in Edge against `tests/fake_supabase.js`: no real PIN, no live data. Nothing here ships
as it is. **The two drafts to go on with are at the end: `185.patch`, then `v49.patch`.**

## Running one

From the root of a checkout, in Git Bash. `_preview/` is ignored by git, so nothing here can end up in a commit:

```
git fetch -q origin && mkdir -p _preview && git archive origin/drafts/audit-166-173 drafts | tar -x -C _preview --strip-components=1
node .claude/skills/mog-deploy-workflow/scripts/live_boot.js https://sebheh.github.io/mog-mobile/rprfo/
node _preview/r2_edits/e14_rename.js rprfo .
```

The second line is needed once: it installs playwright-core. The dot is this checkout's build; a folder with
another build works too, never the live address. `ok` is as wanted, `WRONG` is the fault.

## Which script shows what, and how many of its cases are wrong on v0.49.0 (`f77a02e`)

| Audit | Scripts in `r2_edits/` | in `r2_day/` |
|---|---|---|
| #166, a vendor renamed under an open list | `e14_rename` 1 of 1 (also with `NEWNAME='ELPIS WHOLESALE'` in front: only the capitals change); `e14b_rename_offline` 2 of 2 (the count waits on the phone); `e9_gone` 1 of 6 ("the vendor renamed"); `e21_close`, the night's own code: with the rename in between, the second count is missing from the order | |
| #167, the day changes under an open phone | | no signal since yesterday `e_signal` 2 of 4; the close between a look and the autosave `f_between` 2 of 5 (*); the cursor in a box `c_cursor` 3 of 5, `n_cursor2` 2 of 2; a day pick `d_writes` 1 of 6; a message under the sheet, "Try again" over an empty list `g_slow` 1 of 5; a save the server refused before midnight `review/failed_save` 1 of 2 |
| #168, Today beside the list on a computer | | `k_more` 2 of 4 (*), `h_review_today` 1 of 5 |
| #169, a count typed offline goes blank | `e18_back_online` 2 of 2, `e19_plus` 1 of 1, `e17_queue` 3 of 3 | |
| #170, small ones | a count saved during a quick edit `e11_looks` 1 of 11; "normally" `e22_appswitch` 1 of 4; a double tap `e12_taps` 2 of 5, `e20_online_event` 1 of 3; the sheet over the PIN screen `e5_session` 1 of 7; the same number twice `e8_values` 2 of 8 | |
| #172, Manage | `r2_manage/m8_last` 3 of 5: "Imported" replaced; the raw SESSION_EXPIRED is #151's; "Apply, then Undo" is no fault (Undo waits for the Apply now, and the first Undo on the list is then the Apply's own); `r2_manage/m4_shots`: pictures at 1280 and 390 px, into `_preview/r2_manage/shots/` | |

(*) One of them, "Reviewed" on Today with an item not counted, is no fault: the app allows it.

`r2_day/j_walk.js` prints a normal evening step by step, to compare two builds line by line.

## Fixes that were tried: two commits on this branch, on top of `f77a02e`

Sources only; take one with `git cherry-pick -n <commit>`, then `python build.py`.

- **`9eaa308`** (#169, and #170's first two): `e17`, `e18`, `e11` and `e22` are then all ok, and `e19` stops because the
  box never goes blank any more. All 67 gates pass, with one line more in the sandbox of `audit_low_app`. Not covered
  yet: "From now on" (`setPar`) needs the same `savedSince_` line as the other quick edits.
- **`9d76825`** (#168, and #167 but for its last two lines), on top of the first: `e_signal`, `d_writes` and
  `h_review_today` are then all ok, `live_signed_in.js` is 31 of 31; `f_between` and `k_more` but for the (*). In
  `c_cursor` one case stops, because the list is gone, as it should be; `n_cursor2` ends right, and its check wants
  the new list at once. Still to do in the gates: `offline_queue` and `pwa_direct` need `queueDay_` in their sandbox,
  `signout_newday` needs `isDesk_`, and `audit_low_app` holds on purpose that a list with the cursor in a box stays on
  its old day (`['pull', 6, true, ...]`): decide that one first.
- Neither has been reviewed. Both change how counts are kept and sent, so the independent review applies.
- #166: only the server's half was tried, in the fake server. The rule and its traps are in
  `docs/MOG_SessionHandoff_2026_12_25.md` on `main`, "Where to start". #173: nothing tried yet.

## Added 2026-12-26: `r3/` to `r5/`, for what app v0.50.0 left open (#178 to #185)

From the reviews of v0.50.0 (`docs/MOG_Audit_2026_12_22.md`). #166, #168, #169, most of #167 and two of #170 are
fixed since v0.50.0, so their scripts above are all right there, and the two commits above are in it in another form.
Run them like the others: `node _preview/r3/s2_overtake.js rprfo .` (`ONLY=1` in front picks one case).

| Audit | Script | wrong on v0.50.0 |
|---|---|---|
| #178, a slow save lands after the corrected number | `r3/s2_overtake` | #1 |
| #179, the phone closes the app with the last save on its way; a number refused all evening, nothing pressed | `r3/s8_killed`; `r4/p2` (`CASES=closedon`) | #0, #1; printed only: the list is empty and nothing is said |
| #180, "weren't ordered": of both sides at once; when it isn't so; before the answer; covered by the next error; 30 seconds | `r3/s3_more`; `r4/l1`; `r4/l6`; `r4/r_two`; `r4/n2`; `r4/q3` | #1; #3; #2 (printed only; its #1 compares the height of a list that starts empty, which is #183); every "covered after"; #6; #9 (printed only: said twice) |
| #181, Review while someone else counts; opened with no signal over last night's number | `r3/s12_more`; `r4/n2`, `r4/n3` | #1 (its #4, the app opened anew with no signal, is as it's meant: it asks for the PIN); #5; #3, #4 |
| #182, small ones | `r3/s3_cursor`, `r3/s9_longlist`, `r3/s8_scroll_names`, `r3/s13_mainvendor`, `r4/l4`, `r4/p3` (`CASES=gone`), `r5/g6_removed` (`b` as third argument) | #0; #2, #3, #4; #5; #0; #3 (printed only: the 4 is back); #0; its last case (printed only: "said: nothing") |
| #183, the full order list on a slow or no signal | `r4/l7` | #0, #1; `185.patch` has the fix (it replaces `r4/fix_183.js`), both are ok with it |
| #185, someone else counted an item and the list is opened after it: + replaces the number | `r4/o_open` | all six |

`r5/c4_kept` is right on v0.50.0 and shows what it was before: after a rename another list took the vendor's items as its own.
`s7_edges` #2 is a known limit (a look between midnight and the close). `s4_random` (counts, needs `mkfast.js` first:
`node _preview/r3/mkfast.js .`, then `node _preview/r3/s4_random.js rprfo _preview/r3/fast 1 8`) and `r1_random`
(the screen against a fresh sign-in, `SEEDS=1,2,3`) play random evenings; use them again after any change to how counts
are kept or sent. In `r1_random` seed 1 is #182's day picker. `r4/r_two` (last night's number and this morning's on one list, every pair of what
happens to their two saves) and `r4/r_desk` (random evenings at a computer) want the same `mkfast.js` copy:
`node _preview/r4/r_two.js rprfo _preview/r3/fast auto,later,back,review,card` and `node _preview/r4/r_desk.js rprfo _preview/r3/fast 1 8`.

## `185.patch`, a draft for #185 and #183 (an app release)

Someone else has counted an item, Today's card says so, and the list is opened: that box is empty for up to 10
seconds, and + replaces their number. Live at every store, and before v0.50.0 too. The patch changes
`template/index.html` and gate `audit_low_app`: `lookInputs_()` gives the last look with what still waits on this
phone on top. `openCount` puts its counts into the kept list before it's drawn, then reads again with
`liveRefreshCount_` (the call it had drops an answer when only counts differ). The full order list starts from the
last look too, which is #183.

With it `r4/o_open` is right in all six cases and `r4/l7` in all three, `live_signed_in.js` 75 of 75 at `rprfo` and
`rpr`, and all 68 gates pass. Tried before, and wrong: only a fresh read when the list opens (a slow signal, no
signal), and the last look without what waits on the phone (a number counted with no signal was gone from its box).

The third and fourth line want the cases in `_preview/` ("Running one", at the top):

```
git fetch -q origin && git show origin/drafts/audit-166-173:drafts/185.patch | git apply
python build.py && node tests/run_all.js
node _preview/r4/o_open.js rprfo . && node _preview/r4/l7.js rprfo .
node .claude/skills/mog-deploy-workflow/scripts/live_signed_in.js rprfo .
```

**Not reviewed.** Still to do: the independent review, the six cases in `live_signed_in.js`, the version and the cache.

## `v49.patch`, a draft of schema v49 for #174 (a schema file, no app release)

A duplicate vendor removed and the other one given its name, on a day that is being counted: the number on the list
that stays is ordered (decided 2026-12-26). **Reviewed 2026-12-26 (its three points are in), not run on the real
database:** it needs the maintainer's go. In the patch: `supabase/schema_v49.sql`, `smoke_v49.sql` (15 rows),
`plants_v49.json` (10 planted defects, all caught), one row of `smoke_v15.sql`, `run_pglite.mjs` (smoke v15's rows
aren't skipped any more), the stand-in `tests/fake_supabase.js`, gate `vendor_rename`, and the lines in `check_api.sh`,
the Blueprint, the file inventory and the migration doc. With it every smoke file passes in PGlite, and all 68 gates.
Take it in Git Bash, with nothing uncommitted (git refuses otherwise):

```
git fetch -q origin && git show origin/drafts/audit-166-173:drafts/v49.patch | git apply --3way
python "$HOME/.claude/skills/project-logic-blueprint/scripts/render_blueprint_html.py" docs/MOG_LogicBlueprint.md
npm ci && node supabase/tests/run_pglite.mjs && node tests/run_all.js
```

Git may say "repository lacks the necessary blob to perform 3-way merge" and "Falling back to direct application": that's fine.

How it works: right before the rename moves the counts, the two numbers of an item counted under both names change
places, with who counted and when. The removed one's waits under the old name, and Undo changes them back.

A is the removed duplicate, typed 3. B is the one that stays, typed 7, then renamed to A.

| Case | schema v48 (live) | the draft |
|---|---|---|
| Counted under both | ordered by the 3 | by the 7; the 3 waits under B's old name; Undo exact |
| Only under the removed one | by the 3; Undo leaves it with B | the same |
| Only under the renamed one | by the 7, Undo exact | the same |
| Cleared again on A, 7 on B | not ordered at all | by the 7, Undo exact |
| 3 on A, cleared again on B | by the 3, Undo exact | by the 3; Undo leaves it with B (the one thing that gets worse) |
| A to B to C on the same day | by a removed one's number | by B's wherever it has one, and there every Undo is exact |
| Only the capitals changed; the days before | right; the removed one's number | right; B's number, and none crosses days |
| Counted under the old name after it | filed right, on the wrong list after Undo | right, also after Undo |
| A new vendor under the old name the same day, or another one renamed to it | its list opens with the 7 and the night orders it | with the 3: #184, not part of this |

A mark that makes Undo exact in every case was tried too (about 7 lines of SQL more) and left out.

The review ran 560 random evenings with 5,858 renames and 727 Undos on v48 and the draft side by side: every rename as
the rule says, no count lost, no other store touched. 6,900 counts under both names take 133 ms. Wrong in both: an
item cleared on the list after the rename, then Undo, gets a number back.
