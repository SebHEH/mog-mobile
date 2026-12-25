# Cases and tried fixes for the audit's #166 to #172 (2026-12-25)

From the independent reviews of app v0.49.0; the entries are in `docs/MOG_Audit_2026_12_22.md`. Every script drives
the built pages in Edge against `tests/fake_supabase.js`: no real PIN, no live data. Nothing here ships.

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
