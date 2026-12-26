# HQ audit, 2026-12-24: the list, what was decided, and where it stands

Source: "MOG HQ Logic & UI/UX Audit" (a PDF of 2026-12-24, read from the browser and the code at `f92ebee`; no store or library was changed by it). Sebastian approved P0 and P1 the same day, P0 first and before Roll Play Fairfax is set up; P2 waits.

**Never, in any of this:** run "Set up stores from it" against a live store, or make up a par or a delivery day. Both are Sebastian's.

**Keep as it is:** a setup writes every picked store or none (`mog.editor_apply_ops` answers `CONFLICT` when a store changed); each store can undo its own share in Manage → Changes; a setup only adds, and an item a store has keeps its name, pack, notes, main vendor, par and area; a library save carries its version, and `mog.library_log` keeps the list from before it; "End this LTO" as it is.

Status: `open`, `built` (in the repo, gated), `live`.

## P0, before Roll Play Fairfax

Live 2026-12-24: schema v45 (smoke 18/18, public probe 218/218), HQ `14d5736`. An independent review in a browser found ten points, all fixed before the push, each with a check.

- **For Fairfax** (done 12-24, 5:38 PM ET; what is left is in [docs/MOG_CurrentState.md](MOG_CurrentState.md), In flight), read from the live data that day: for BOH, copy from Founders BOH (it has 113 of the library's 116 items, 106 of them on a count list, and days for all 12 vendors). For FOH, from Rosslyn FOH (60 of 64, 58 on a list, all 7 vendors); Founders FOH lacks 12 of the items and 3 of the vendors.
- **CHICKEN BREAST SKINLESS BONELESS is a standard item at Fairfax BOH.** It's the one item of the running LTO Fall Chicken Pho and came into the BOH library with Founders BOH's items. "End this LTO" won't touch it at Fairfax: make it inactive there by hand then, and take it out of the library. If it stays on the menu, use Make it standard.
- **Order cutoffs are copied along with the days** (Sebastian, 2026-12-25; live the same evening): step 3 shows each one, the last step names them all, and those on days changed by hand need a look. It changes nothing at a store that is already set up.
- **"Dropped on purpose" was a guess in the audit** for 9 items at Rosslyn BOH, 8 at Tysons BOH and RP Small Bags at Tysons FOH: no delete of them is in the log, which began in October. The setup names them as new items. Deleted by a store, and in the library: PHO NOODLES at Founders BOH and four at Rosslyn FOH.
- **Left as it is:** the save doesn't check that the store it copies from stayed the same since HQ loaded (its older areas, days, cutoffs or pars would be copied). New LTO, Send to more stores and Edit LTO don't have points 1 and 3: they offer a store its own transfer as a new vendor, with the days of the other side's "Transfer". Today that is "Transfer (Rosslyn)" at Rosslyn BOH and "Transfer (Tysons)" at Tysons BOH: pick another vendor there (P2, 11).

1. **Which stores "Set up stores from it" offers** (`live`).
   - *New stores*: real stores of the library's concept and side with no items at all. Listed and ticked.
   - *Stores that already have items*: one tick, "Also update stores that already have items (N)", off. Off: they aren't listed and can't be in the save. On: listed, none ticked.
   - *Test stores*: "Show test stores (N)", off, shown only when there are any; listed, never ticked by itself.
   - *The other side*: never listed, one line says so ("The 3 FOH stores aren't listed: this is the BOH library"). The plan and the server refuse it too, so a selection left from another library can't get through.
   - *What a store deleted*: `mog_hq_data` gives each store's deleted item names (schema v45, from `mog.change_log`: deleted and not there now; what HQ itself took off, as an LTO's Roll back does, isn't one). A setup leaves them out, says so by name, and has one tick per store to add them back.
   - *A transfer vendor that is the store itself* ("Transfer (Rosslyn)" at Rosslyn BOH): left out at that store by default, said so, and the person can choose otherwise. Every vendor's choice gets "Don't add it here". A new item whose main vendor is left out takes its next vendor; with none left it's skipped, by name, with the reason. An item that took its next vendor is named in the last step, with that vendor.
   - Before anything is written, a last step lists each store: what is added (by name), what is left out, what needs a look (a vendor matched only by a close name too). With something to look at, a tick is needed before the button works.
2. **A new store gets its storage areas** (`live`). In the setup, a new store asks "Copy from": a real store of the same concept and side that has areas, or "Nothing, except days this store's other side has". Nothing is preselected, and the setup can't be saved before it's answered. With a store chosen:
   - *Storage areas and the count order*: ticked. All its areas in their order; each library item it also has (same name, active) goes to the same area and place on the vendor's list. An item it doesn't have waits in Needs setup.
   - *Delivery days*: ticked (3, below).
   - *Pars*: never ticked by itself, and says whose numbers they are. The items left without one are named.
   - It's part of the same save, so one Undo at the store takes all of it back.
3. **Delivery days at a new store** (`live`). First the days the same place's other side has (as before), else the chosen store's, else none. Only from a vendor with the same or a remembered name: a close name's days are shown, not copied. Multipliers set by hand there come along as they are, and the last step names them. The vendor's order cutoff there comes with the days (since 2026-12-25), and stays when someone changes a day; with every day taken off none comes. Days are per store and per vendor, shown before the save, and can be changed there. A new vendor with no day is listed by name in the last step: "stays off Today until someone sets its days".
4. **LTO "Roll back"** (`live`). Away from "End this LTO", in its own danger area; the LTO's name has to be typed before the button works.
5. **Libraries, the bar with ticked items** (`live`). "Set up stores from these N items" on one end, "Remove N from the library" on the other, as a danger action. The same words as "Set up stores from it" everywhere.

## P1

**8 to 16 are live** (2026-12-24, afternoon): schema v46 (smoke 17/17, public probe 220/220; the 180 library items and the 29 earlier saves read the same before and after), HQ `a21863f`. An independent review in a browser found ten points, all fixed before the push, each with a check. The page works on v45 too, without History (there, an item loses its tick when it is renamed).

**6, 7, 17 and 18 are live** (2026-12-24, evening): schema v47 (smoke 66/66, public probe 225/225; the stores, the libraries, the running LTO and its three stores read the same before and after), HQ `b682efc`. Two independent reviews in a browser found 19 points, five of them serious; all fixed before the push, each with a check. The page works on v46 too, without what needs v47. What to watch:
- *Archive (17):* the nightly close, the recap, the Sunday email, sign-in, every picker and the hub have to leave an archived store out. The hub's tile comes from `stores.json`, so it needs a publish too. The new column (`archived_at`) is empty at every store there is; for such a store every function replaced answers as before (1,106 calls compared in PGlite, old against new).
- *Rename and merge (6, 7):* `mog_hq_apply` already takes store changes, `p_libraries` and `p_links` in one save.
- *Edit an LTO (18):* the action `edit` in `mog.lto_before` and `mog.lto_after`; what changes at a store is worked out by `catalogEdit.js` (`hqLtoEdit`), so the stores' pages carry the new file too.

6. **Vendors page** (`live`). A list of every vendor name of a concept: in which library, on how many items, at which stores. Rename and merge change the library items, the LTO items and the remembered names in one save; the stores are a separate tick each, off, and until a store is renamed too, HQ remembers what it calls the vendor there. Remove: refused while it's an item's main vendor (listed), else taken off the backups. "Add a vendor" stays, on the same page.
7. **A store renames a vendor** (`live`). The server keeps HQ's remembered name for that store in step, so the next setup finds the vendor. HQ's Vendors page shows "Rosslyn BOH calls it X now" with "Use that name in the library too". A store's rename never changes a library by itself.
8. **Library item panel** (`live`). Previous and Next with "Item 1 of 116"; Cancel drops what was typed; "Remove from the library" away from Save.
9. **Unsaved typing in a library** (`live`). "Save, discard, or keep editing?" before another item, another concept or side, another page, Sign out, and the browser's own question when the tab closes.
10. **Library history** (`live`). Who saved, when, what changed (`mog.library_log`), and Restore, which saves the old list as a new version.
11. **Library list** (`live`). Sort by name or vendor or the library's own order, a vendor filter, and "At one store only" hidden at 0.
12. **Bulk tools** (`live`). For ticked items: main vendor, add or drop a backup, pack. Reorder. CSV out, and CSV in with a preview (adds and changes; never removes).
13. **"Start from"** (`live`). Stores of the same concept and side first, the rest behind "Show other stores"; the count is active items with a vendor, which is what is loaded.
14. **A renamed library item stays the same item** (`live`). Items get an id and keep the names they had. In a setup, a store's item under an old name is the same item: said so, not added again.
15. **Setup's summary** (`live`). "Show all" for long lists; it says that items only a store has aren't touched and that vendor choices are remembered in Vendor names; the save carries the library's version, and an older copy is refused.
16. **Inactive, deleted, different** (`live`). An item the store made inactive is listed with a tick to make it active again, off. Deleted ones: 1, above. A different pack or main vendor is listed, never changed.
17. **Stores** (`live`). Time zone in Edit store, with what follows it (the nightly close, the recap, the dates), refused at an hour when it's another date there. Archive for a real store, its name typed: no sign-in, no close, no recap, in no picker, its data kept; refused while a Happy Supply order is open there, a delivery isn't checked in or a place is held; the place's other side opens only with its own PIN from then on, and the step says so; Bring it back makes it as it was, and the days in between aren't closed. The hub's tile goes with the next app update. A search; plain words in place of "tell Claude 'Update rpfr'".
18. **LTOs** (`live`). Edit the name, items and vendors, with what it does at each store before the save; what a store changed itself stays. A par is never touched; an item taken out becomes inactive and loses its storage area, as any item made inactive does. Archive a finished one, and bring it back (no delete: items at stores keep its id); a search by LTO and item; "Send to more stores" starts on the LTO's own side without test stores, nothing ticked; "Make it standard" says per library what is added and what is there already.

## P2, waiting (Sebastian, to save usage)

1. HEH Stock item page: two Save buttons, say what each saves.
2. HEH Stock: the "x" that takes an item off a place has no words and no question.
3. HEH Stock: no delete or duplicate for items and places; "Places" stands twice as a heading.
4. Recent changes: library saves and store changes are missing; no search or filter.
5. Vendor names: "Forget" asks nothing; no search.
6. "Lei'd Poke" is Lei'd Island Kitchen now (HQ's config, `stores.js`, `mog.concept_name`, the store's name): after Sebastian confirms the name.
7. Teas'n You BOH's library is empty at version 6: say so, with "Start from a store".
8. The docs said every library was empty: done, 2026-12-24.
9. HQ opens on New LTO; Libraries or an overview may be better. A reload or the browser's Back drops a setup or a New LTO being filled in, without a question.
10. "Start from" takes a running LTO's items into the library as standard ones, against Blueprint R29 (found 2026-12-24, the chicken breast above).
11. New LTO, Send to more stores and Edit LTO: P0's points 1 and 3 there too (`sure` in `daysFor`, `isItself` outside a setup).
