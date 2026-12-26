---
name: mog-add-store
disable-model-invocation: true
description: Runbook for opening a new MOG store, current from schema v26 (Sheet retirement step 4, 2026-11-15) - four steps, no Sheet, no Apps Script, no clasp. Sebastian makes the store in HQ → Stores → New store (one save in Supabase) → Claude publishes it (reads its row, validate.py entry prints the stores.json entry, build.py, push, wait_live) → its items from a library or the app's Overview checklist → a smoke test and the next morning's close. Trigger when Sebastian asks to "add a new store", "open a new location", "publish <slug>", "set up a new store", "onboard a city or concept", or any close variant; and for "update <slug>" after HQ's Edit store (schema v40: validate.py update puts the new name, address and test tick in stores.json). A test store follows the same steps ("Test store" ticked: built, never on the hub). Also takes a deleted test store off the web: "Remove <slug>" after HQ → Stores → Delete (schema v39). Skip for a store's PIN (HQ → Stores → Change PIN), the manager PIN (HQ → Stores → Manager PIN), a new concept (a code change: walk it through first), and removing a real store (not covered).
---

# mog-add-store

A new store ends in the same state as every other store:
- phones count in Supabase, the catalog is edited in the app on a computer, and Supabase closes its
  cycle each night from midnight and sends the recap;
- it has **no Sheet, no Apps Script project and no `/exec` address** (schema v26): its page makes
  every call to Supabase;
- its PIN is set in HQ, and the one manager PIN every store shares goes on it by itself.

Background: [docs/MOG_SheetRetirement_Spec.md](../../../docs/MOG_SheetRetirement_Spec.md), R5 and
R6 and "Step 4". **Needs schema v26 live** (`mog_hq_stores`); before it, HQ → Stores says so and
offers nothing.

**How to run it:** one step at a time. Say whose step it is, wait for the result, check it with the
script instead of by eye:

```
python .claude/skills/mog-add-store/scripts/validate.py {slug|concept|entry|update|wired|gone} <value>
```

`OK` (exit 0) means go on; `INVALID` (exit 1) prints why.

## Step 1 (Sebastian, HQ): New store

`https://sebheh.github.io/mog-mobile/hq/` → **Stores** → **New store**:

1. **Which concept:** Roll Play, Teas'n You, ĂN or Lei'd Poke. The form takes that concept's
   colours and logo.
2. **The store:** BOH or FOH, the time zone, the site (the place only, like "Ballston"), the
   delivery address (optional: it goes on each vendor's Copy order for email), and **Test store**
   for a trial. A place with both sides is two stores: spell the site the same both times, or they
   don't pair (Blueprint R15d).
3. **Its address and code:** the web address (`/<slug>/`, permanent once published: phones bookmark
   it) and the store code are filled in from the concept, site and side; either can be typed over.
4. **Store PIN** twice (4 to 8 digits, not the manager PIN).
5. **GM email** (optional): the first person on the nightly recap.

**Create store** makes everything in one save, or nothing. The page then shows what was made, and that
its page and the hub follow with the next app update: that is **Publish \<slug\>**. A refusal says what to fix (a taken web address, a name already
used, a PIN that is the manager PIN...).

To check a web address before typing it: `validate.py slug <slug>`.

## Step 2 (Claude): publish it

1. **Read its row** (Supabase connector, read-only, project `mnfwqmrstdeuczveyykv`):

   ```sql
   select slug, location, concept, side, address, is_test, phone_direct, editor_direct, close_direct,
          pin_hash is not null as has_pin, master_pin_hash is not null as has_manager_pin, created_by
     from mog.stores where slug = '<slug>';
   ```

   Expect `phone_direct`, `editor_direct`, `close_direct` and `has_pin` true and `created_by` set
   (made in HQ). `has_manager_pin` is false only until the manager PIN is first set in HQ.
2. **The stores.json entry:** `validate.py entry '<the row as JSON>'` prints it (the concept's
   stores.json spelling, the location without the concept and "(TEST)", `"editor": "supabase"`,
   `"ns": "s_<slug>"` (the phones' storage key, fixed for good; `build.py` refuses the store
   without it), no `deployment`, `"test": true` for a test store) and checks the slug is free. Paste it into
   `stores.json`: a store next to its concept's stores, a test store at the end.
3. **Hub cache:** a real store changes the hub's list, so bump `CACHE_VERSION` in the root `sw.js`
   (invariant #7). A test store isn't listed: no bump.
4. **Build and check:**

   ```
   python build.py
   python .claude/skills/mog-add-store/scripts/validate.py wired <slug> --published
   node tests/run_all.js
   ```

   `build.py` writes `<slug>/index.html`, `<slug>/sw.js` and `<slug>/editor/`, and the hub's list
   (a test store left out). `wired --published` says `OK`; `run_all` passes every gate.
   If `build.py` rewrote store folders held at the canary (`git status`), put them back with
   `git checkout -- <folders>` before committing.
5. **Commit and push** (CLAUDE.md convention 6; no question), then
   `python .claude/skills/mog-deploy-workflow/scripts/wait_live.py --marker "<slug>/sw.js=CACHE_VERSION"`
   in the background. GitHub Pages takes about a minute.
6. Tell Sebastian the address: `https://sebheh.github.io/mog-mobile/<slug>/`.

## Step 3 (Sebastian, a computer): its items

Either:
- **From a library:** HQ → Libraries → the concept and side → **Set up stores from it** (the owner
  runs it, never Claude). The new store is ticked already. **Copy from** has to be answered: a store
  of the same concept and side gives its storage areas, count order, delivery days and order
  cutoffs, and its pars only when ticked; with "Nothing" the items arrive with no par and no storage
  area. The side set up second takes a shared vendor's days, with their cutoff, from the first and not
  from the store it copies, "Nothing" or not.
- **From MarginEdge:** open `https://sebheh.github.io/mog-mobile/<slug>/` on a computer, sign in with
  the store PIN, **Manage → Overview** and its checklist: Import from MarginEdge (vendors, then
  items), each vendor's delivery days, storage areas, each item's area and par, shelf order.

Then **Settings → Recipients** for more recap recipients, and **Settings → People** if wanted.

## Step 4 (Sebastian on a phone, then Claude the next morning): smoke test

1. A real store: the hub in a private tab → concept → site → BOH/FOH → the store. A test store: its
   address directly (it isn't on the hub).
2. Sign in with the store PIN. **Settings** shows `Server: Supabase · N ms`.
3. Today lists the vendors delivering today. Enter a count, leave the vendor and come back: the
   count is still there.
4. The manager PIN signs in too (manager mode), once it has been set in HQ.

**The next morning (Claude, read-only):** a `close` row for the store in `mog.night_log` just after
midnight its time; if anything was ordered, a `recap` row and the email at its recipients.

**Once a real store orders, on the owner's go:** a row in `mog.me_units` (its invoices, the Sunday
email) and one in `mog.sr_stores` (Store Reports). Neither is made by itself
([docs/MOG_ProjectNotes.md](../../../docs/MOG_ProjectNotes.md), Invoices from MarginEdge and Store Reports).

## After HQ's Edit store: "Update <slug>" (schema v40)

HQ → Stores → **Edit** changes a store's site (its name), store code, delivery address and test tick
in Supabase, at once for HQ, Manage, the recap and the phones' catalog. Its page and the hub read
`stores.json`, so when HQ's card says *Put it on the web* (a new name, address or test
tick; a code alone needs nothing):

1. **Read its row** with the same query as Step 2 (add `edited_at, edited_by`), or take the values
   from the maintainer when the connector isn't signed in.
2. **The entry:** `validate.py update '<the row as JSON>'` prints the store's entry with the new name,
   address and test tick. Its `slug`, `ns` and every other key stay as they are (invariant 8:
   bookmarks, and every phone's drafts). Replace the entry in place; a store that went live moves
   next to its concept's stores, one that became a test store to the end.
3. **Hub cache:** the script says when the hub's list changes (a live store renamed, or a store
   going live or back to test): bump `CACHE_VERSION` in the root `sw.js` then.
4. **Build, check, ship:** `python build.py`, `validate.py wired <slug> --published`,
   `node tests/run_all.js`, then commit and push (Donny: a pull request) and `wait_live.py`, as Step 2.

## Troubleshooting

- **`/<slug>/` 404:** Pages hasn't rebuilt yet, or step 2's build wasn't committed.
- **PIN rejected:** a wrong PIN; five misses lock the store for 5 minutes (wait, or on a signed-in
  computer Manage → Overview's "PIN lockout" fix). A forgotten PIN: HQ → Stores → Change PIN.
- **"Taking longer than usual · Refresh" in the morning:** the close hasn't run yet; it retries every
  15 minutes (`mog.night_log`).
- **No Manage in the sidebar on a computer:** the window is under 900px wide.
- **The hub tile shows a generic icon:** the hub has no `CONCEPT_VISUALS` entry for that exact
  concept string (`validate.py concept` warns).
- **Sign-in says offline or the setup is wrong when Supabase is down:** no store has an `/exec` to
  fall back to; it signs in once Supabase answers again.

## A real store that closes: Archive (schema v47)

HQ → **Stores** → the store's **Archive** (its name typed) takes it out of sign-in, the nightly close,
the recap and every HQ list, and keeps all it holds; **Show archived stores** → **Bring it back** makes
it as it was. Its tile on the hub is `stores.json`'s: `"test": true` on its entry leaves it off the hub
and keeps its page and its `ns`; take that out again after Bring it back. Never take the entry out.
Bump the root `sw.js` both times.

## Removing a test store (schema v39)

Decided with Sebastian, 2026-12-10: only a test store (`mog.stores.is_test`) can be deleted, for
good, and its web address is retired for good. A real store has no Delete, in HQ or in the SQL.
**Needs schema v39 live** (`mog.store_retire`); before it, Delete answers "HQ can create a store,
set a PIN...". Undo means restoring that store's rows by hand from the nightly off-site backup
(`SebHEH/mog-backup`); a test store made and deleted the same day is in no backup.

### Step 1 (Sebastian, HQ): Delete

`https://sebheh.github.io/mog-mobile/hq/` → **Stores** → **Test stores** → the store's **Delete**:

1. The panel reads what the store holds (items, vendors, counts, order lines, night-log rows,
   recipients, Happy Supply orders...). A Happy Supply place held at the store is refused here:
   move it to another store first (HQ → Happy Supply → Places).
2. Type the store's web address (`leidtyson`), then **Delete store**.

The store's row and every row that names it go in one transaction (the 18 tables that cascade
from `mog.stores`, plus `night_alerts`, `unscanned_runs`, `unscanned_sent`, `sr_signins`,
`me_units` and `sr_stores`); `mog.stores_retired` keeps its name, who made it, who deleted it and
the counts. Every phone signed in there is signed out. The warehouse's stock and move history,
MarginEdge's invoices, LTOs and libraries are not touched. The page then says
its web page goes with the next app update: that is **Remove \<slug\>**.

### Step 2 (Claude): take it off the web

1. **Check it's gone** (Supabase connector, read-only):

   ```sql
   select (select count(*) from mog.stores where slug = '<slug>') as still_there,
          (select to_jsonb(r) from mog.stores_retired r where r.slug = '<slug>') as retired;
   ```

   Expect `still_there` 0 and a `retired` row. A store still there: stop, it wasn't deleted.
2. **Its entry and folder:** take its object out of `stores.json`, then `git rm -r <slug>`.
3. **Build and check:**

   ```
   python build.py
   python .claude/skills/mog-add-store/scripts/validate.py gone <slug>
   node tests/run_all.js
   ```

   `gone` says `OK` (no entry, no folder, not on the hub, no gate or script naming `<slug>/`). A
   test store was never on the hub: no hub cache bump. If `build.py` rewrote store folders held at
   the canary (`git status`), put them back with `git checkout -- <folders>` before committing.
4. **Commit and push** (no question). GitHub Pages serves 404 at `/<slug>/` within about a minute.

### The address stays retired

`mog.store_create` refuses a deleted store's web address for good: phones keep a store's drafts
and unsent counts under `s_<slug>`, and old home-screen icons point there, so a new store at the
same address would pick up the deleted one's leftovers. Invariant 8 holds for test stores too.

## A new concept

Not this runbook: it's a code change, walked through first. The same name, spelled alike, in:
- `build.py` `CONCEPT_TO_THEME`, the hub's `CONCEPT_VISUALS`, a `[data-theme]` block and
  `CONCEPT_NAMES_` in `template/index.html`;
- `apps-script/Concepts.gs` `CONCEPT_THEMES` (the recap's colours; the close function bundles it);
- a new schema version's `mog.concept_name` (what HQ's New store accepts and the name it gives);
- `template/hq/stores.js` `NAMES`, `BRAND`, `LOGO`, `PREFIX` and `ORDER`, and its logo in
  `template/hq/`.

`tests/concepts.test.js` and `tests/hq_stores.test.js` fail until they agree.

## State to update afterward

- `docs/MOG_CurrentState.md`: add the store to the "Live stores" table (a test store: say so).
- The session handoff runs only when Sebastian asks to wrap up (`mog-session-handoff`).

## Anti-patterns

- **Publishing before the store exists in Supabase.** The page would sign in to nothing
  ("Unknown store"). HQ first, always.
- **A `deployment` field.** No store has one since Sheet retirement step 5 (the stores' `/exec`
  addresses are archived); `build.py` refuses it.
- **Any `ns` but `s_<slug>` for a new store.** The 10 stores from Sheets keep their old keys,
  pinned in `build.py`'s `LEGACY_NS`; every other store's is `s_<slug>`, fixed for good.
- **Reusing a retired web address.** Old home-screen icons still point at it.
- **Copying a Sheet to make a store.** The 11-step Sheet runbook (in git history before 2026-11-15)
  is retired with the Sheets.

## When this skill should NOT run

- **A store's PIN:** HQ → Stores → Change PIN (every phone there is signed out).
- **The manager PIN:** HQ → Stores → Manager PIN, for every store at once.
- **Deleting a real store:** not possible, in HQ or in the SQL. One that closes is archived; only a
  test store can be deleted. Both are above.