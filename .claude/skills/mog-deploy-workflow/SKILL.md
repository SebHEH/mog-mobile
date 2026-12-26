---
name: mog-deploy-workflow
description: Route any MOG code change to the right layer and the right deploy mechanism. Use BEFORE writing any code edit in mog-mobile — it determines whether the change ships via build.py and a git push (template/, stores.json, apps-script/ sources), the Supabase connector (supabase/ SQL first, the Edge Function `close`), `deploy.py --relay` (mail-relay/), or just a git push (hub root, icons/, docs/). Trigger on phrases like "update the page", "fix the picker", "deploy the change", "ship this to the stores", "run the build", "push to all stores", or any change request where the deploy path isn't yet stated. Also trigger when Sebastian asks for a "small fix" or "quick change" — that's exactly when routing gets skipped and the wrong layer gets touched. Skip only for pure docs edits (`docs/*.md`, `*.md` at root that aren't user-facing) where the deploy is literally just `git push`.
---

# mog-deploy-workflow

The first decision before any code edit in mog-mobile: which layer owns this change, and what's the deploy path? Getting this wrong ships fixes to the wrong place (e.g., editing `rpr/index.html` instead of `template/index.html`, losing the change on the next build) or leaves them stranded (e.g., editing `apps-script/OrderMath.gs` and forgetting that the nightly close runs a copy of it in the Edge Function `close`).

Since Sheet retirement step 5 (2026-11-20) nothing deploys to the stores' Apps Script projects: their `/exec` deployments are archived and the Sheets stay in Drive, frozen. `apps-script/` is only a source for `build.py` (and the gates). The one Apps Script project still deployed is the mail relay.

## Deterministic router (run this first)

Don't eyeball the table — run the router. From repo root:

```
python .claude/skills/mog-deploy-workflow/scripts/route.py <changed-path> [<path> ...]
```

It prints the layer and every action the changed files need (a build, an Edge Function redeploy, the relay, SQL first), whether canary-first applies, and a VERIFY note for the ambiguous cases. The table below is the human-readable version of the same rules: use it to understand *why*; use the router to decide.

## The routing decision

Read the change request and answer: **which layer?**

| If the change is to... | Layer | Deploy mechanism | Verification |
|---|---|---|---|
| Per-store PWA UI (`template/index.html`, `template/sw.js`) | Per-store PWA | `python build.py` regenerates all `<slug>/` dirs → commit → push → GitHub Pages deploys (~1 min). Canary `rprfo` first (below). | Open `sebheh.github.io/mog-mobile/rprfo/` in incognito; verify the change. If the shell changed, bump `template/sw.js`'s `CACHE_VERSION` first. |
| `apps-script/OrderMath.gs`, `Concepts.gs` or `RecapEmail.gs` | Build source (pages and the nightly close) | `python build.py` (it injects `OrderMath.gs` into every store page and regenerates `supabase/functions/close/shared.mjs`) → commit → push; then redeploy the Edge Function `close` through the Supabase connector's `deploy_edge_function` (`index.ts`, `core.mjs`, `shared.mjs` as in the repo, `verify_jwt` false). | `node tests/run_all.js` (the order-math and `night_close` gates); the next morning's `close` rows in `mog.night_log`. |
| Any other `apps-script/` file (`Sync.gs`'s Supabase URL and key, the editor pages published under `<slug>/editor/`) | Build source | `python build.py` → commit → push. Nothing reaches a Sheet. | Open the changed page in the app on a computer (Manage). |
| `mail-relay/*` (the recap sender) | Mail relay | `python deploy.py --relay` (pushes and redeploys its one deployment; the address never changes). | A test email (`mog.backup_watch_test()` or the spec's test run), then the next recap's `recap` row. |
| `supabase/functions/*` | Supabase Edge Function | The connector's `deploy_edge_function` with the folder's files as committed (`index.ts`, `core.mjs`, `shared.mjs`), `verify_jwt` false. The three come to about 75 KB of text, so a helper agent deploys them, then reads them back with `get_edge_function` and compares each with `git show HEAD:supabase/functions/close/<file>` (line endings normalised, sha256), and checks a call without the secret answers 401; the main session re-runs the hash compare on the copies it saved (version 6, 2026-12-02: all three matched). Check first that nothing else changed in the folder since the last deploy: a deploy ships all of it. A deploy that changes what tonight's close does is a cutover: report what ran and the rollback (the previous commit's files, deployed the same way). | The hash compare; a call without Vault's secret answers 401 (`NOT_ALLOWED`); the next `close` rows. |
| `supabase/schema_vN.sql` (a new or changed `mog_*` function, table or column) | Supabase | **Runs FIRST, before any deploy below.** On the maintainer's go for that file, Claude runs it through the Supabase connector, or the maintainer pastes it in the SQL Editor; then `smoke_vN.sql`, then `check_api.sh`. The database ships before the code that relies on it. Then the calling code's own row in this table. Files and order: **`mog-supabase-schema`**. | Every smoke row PASS, `check_api.sh` all PASS, then a read-only `execute_sql` check on project `mnfwqmrstdeuczveyykv`. |
| Hub picker (`index.html`, `sw.js` at root, `manifest.json`) | Hub | Commit and push (no build needed unless `stores.json` also changed). | Open `sebheh.github.io/mog-mobile/` in incognito (or with `?force_picker=1`); verify picker behavior. |
| `stores.json` (a new store, its `ns`) | Hub registry | `python build.py` → commit → push. Build re-injects `STORE_REGISTRY` in root `index.html` AND regenerates all per-store dirs. A new store: **`mog-add-store`**. | Open the hub; verify the new/changed tile appears and routes to the right URL. |
| `build.py` or `deploy.py` itself | Deploy infrastructure | Commit and push. Test by running the changed tool against a no-op input. | Run with `--dry-run` first, confirm output is what's expected, then run for real. |
| `icons/*` or `docs/*` | Static assets / docs | Commit and push. | For icons: verify the PWA install prompt shows the new icon on a fresh device or after clearing site data. |
| `tests/*` | Gates | Nothing deploys. `node tests/run_all.js`, then commit with the code it gates. | All gates pass. |

**After any push to `main`, check it's live with [`scripts/wait_live.py`](scripts/wait_live.py)**, in the background, instead of writing a poll script (one was written by hand for every push from 10-29 on):

```bash
python .claude/skills/mog-deploy-workflow/scripts/wait_live.py --marker "hq/warehouse.js=routesStopped" --marker "{store}/sw.js=CACHE_VERSION = 'v75'"
```

Each `--marker` is `PATH=TEXT`; `{store}` expands to every store in `stores.json`. It refuses a marker the previous commit already has (`--base REV` to compare further back; `--rev REV` waits for a commit that isn't HEAD, such as a canary when the commit for the rest is already made), polls every file with a cache-busting query, then waits for the CI run named `gates` on that commit (`--ci-timeout`, default 30 minutes once Pages is live: GitHub has started a `gates` run 20 minutes after the push, 2026-12-02; a time-out says whether the run had started). Exit 0 live and green, 1 gates failed, 2 timed out or refused.

## Canary-first discipline (carry-forward from Sebastian's stated preference)

The canary store is **`rprfo`** (it moved from `rpr` on 2026-05-27 — rprfo is the least dangerous store, and rpr's pars may not be true 1-day pars). The authoritative value lives in `route.py`'s `CANARY` constant; this prose mirrors it. If the canary ever moves again, change the constant in `route.py` and re-run the router — don't hand-edit slugs into the skills.

**A change to how a location's two sides work together** (the BOH | FOH switch, a shared PIN or queue) needs both on the new version: the canary is `rpr` and `rprfo` (2026-12-21 and 2026-12-22; one side alone can't show it).

**A change to sign-in, to saving counts, or to a save in Manage or HQ (HQ is live on push, no canary) gets an independent review before it ships** (2026-12-22, app v0.48.0; HQ since 2026-12-23; Manage since 2026-12-24): a helper that didn't write it, given the diff and what each part is meant to do, not your conclusions, and told to drive the built pages against `tests/fake_supabase.js`. The drafts had passed every gate; the review found six problems, one of which saved yesterday's count into today's order. On 2026-12-23 it found that an HQ fix moved the page to the next order after a lost Receive, so a second press would have received that one. On 2026-12-24 four of its points on the Manage saves were new with the fix, all of them in the seconds a save is out. Each finding gets a gate or a browser check with its fix. **The fixes get a look of their own, by the same reviewer, until a round finds nothing new** (2026-12-26, app v0.50.0): three rounds of fixes in a row brought new faults (2, 3 and 2), and one of them stored a half-typed number without a word.

**Before the canary, break each piece of the release once and see that something notices** (2026-12-25, app v0.49.0): in a clone, plant one fault per piece in the source, `python build.py`, then the gates, `live_signed_in.js` and `live_manage.js`. A reviewer did it with nine pieces and seven went unnoticed: with all seven broken at once the 67 gates and both live checks still passed. A piece nothing notices gets its check in the same release, or the next change takes it out in silence.

**Before fixing a save bug, look for the same fault in every other way the app saves, with one person and with two** (2026-12-24). The audit had one case of an old value saved over a newer one (#144); a look at the other store pages that save found seven more like it (#154 to #159, #163), two of them HIGH: one item written over another, and a vendor's rename that wiped what someone else had just saved.

For an app change (`build.py` regenerating every store folder), do the canary first, then fan out:

1. **Canary one store.** `build.py` regenerates every store folder, so: run it, then `git checkout -- <every other store folder>`, and commit the source plus everything that changed in the canary's own folder (`git add <slug>`): `<slug>/index.html`, `<slug>/sw.js`, and `<slug>/editor/` when a Manage page, `host.js` or a colour changed; with `hq/` and `supabase/functions/close/shared.mjs` when the build changed them. `build_output` fails in CI when one of `rprfo`'s built files is left out, but it doesn't check a second canary store in full. The other stores keep serving their old page until the fan-out. Afterwards, check the canary's live `sw.js` shows the new `CACHE_VERSION` and another store's still shows the old one.
   Then the live boot check, once `wait_live.py` says it's served: `node .claude/skills/mog-deploy-workflow/scripts/live_boot.js https://sebheh.github.io/mog-mobile/rprfo/` (add `hq/` or a Manage page when those changed; `--phone` for a phone screen). It loads each address in the installed Edge with no sign-in: exit 0 means the store sits on its PIN screen with no console error, no failed request and no Supabase call before sign-in. It never types a PIN. (Written by hand for every canary until 2026-12-02.)
   **CI runs on the canary commit too, with the other stores still on the old build.** A gate that reads the built `<slug>/` folders checks each store against itself (its page and its published files agree), never the final state of every store. `manage_pages`' first version required that no store still had `editor/healthcheck.html` and would have gone red on the 2026-11-11 canary.
   **A hub change that relies on the new app code waits for the fan-out** (2026-12-21): the hub (`index.html`, `sw.js` at the root) is live the moment it's pushed, with no canary, so the BOH | FOH hub change would have sent FOH staff at the other stores to BOH pages with no switch yet. Keep the hub files out of the canary commit, and put the hub's checks in their own gate file that ships with them, so the canary commit stays green in CI.
2. **Run the changed behaviour in a real browser on the live canary.** Clean, with CI green: fan out without a question, then report (Sebastian, 2026-12-22). A change to how a screen looks, or one that couldn't be run: ask him to open the canary first. "No errors in tooling output" is still not verification.
   **Look at a changed screen in Spanish too, with the longest numbers and all seven days** (2026-12-26). The language is `localStorage.mog_lang = 'es'`, set before the page loads, for a Manage page as well (the app writes `mog_edit_lang` over). "Después" was wider than its column, which English never showed, and the first pictures meant to be Spanish were English: read a picture before trusting it.
   A change that shows only after sign-in is run past the PIN, in Edge, with every supabase.co call answered by `tests/fake_supabase.js`: no real PIN, no live data. [`scripts/drive.js`](scripts/drive.js) opens the store that way, and a check is a list of cases on it (a slow, lost or failed save, someone else's save, a PIN changed in HQ; its header shows how). Run `live_boot.js` once first: it installs playwright-core. Kept so far (the first two take `[slug] [an address, or a build's folder]`, and without them open the live canary):
   - **A Manage page:** `node .claude/skills/mog-deploy-workflow/scripts/live_manage.js`, after any change to one. 87 checks of what Items (a par before and after too), Vendors, Storage areas, Shelf to Sheet, the Overview's Needs review and the MarginEdge import save, the page opened from the app's sidebar as a KM does; a passing run ends `live_manage: OK (87 checks)` in about a minute.
   - **The app on a phone:** `scripts/live_signed_in.js`. 75 checks: counts saved offline, here and at the other side (audit #111, #169), a save that fails late (#167), Retry on Today, the full order list, the count list's item sheet (#159), a list left open over midnight (#165, #167), Today beside it on a computer (#168), a vendor renamed or removed while its list is open (#166); add the change's own.
   - **The HQ page:** `scripts/live_hq.js`, with a driver of its own, right after the push (HQ has no canary). Its scenario is Edit store's and Change PIN's of 2026-12-22; a passing run ends `live_hq: OK`.
   Before a push, `rprfo .` runs the first two on this checkout's own build. None of them sees Safari, the service worker or Postgres's own answers.
   **Prove the check can fail** (2026-12-23): while the canary runs, run the same cases on a store still on the old build, or before the push on that build's folder (`git archive <commit> rpr rprfo`, unpacked in a new folder); they must fail there. Give the fake server's answers a delay too (about 1.5 s, what a phone waits): with instant answers, the check for a count that reopened on its old number (audit #134) passed on the old build as well.
3. **Fan out:** `python build.py` again with all store folders committed. Check it with `wait_live.py --marker "{store}/sw.js=CACHE_VERSION = 'vN'" --skip rprfo`: the canary's old file already has the marker, so without `--skip` the check refuses (2026-11-15).
   **Watch the update itself, as a phone gets it:** `node .claude/skills/mog-deploy-workflow/scripts/live_update.js rpr before` while that store still serves the old build, then `... rpr after` once it serves the new one. A browser that holds the old version has to move to the new one by itself; a passing run ends `live_update: OK` (2026-12-23; needs Chrome).

**Two maintainers (since 2026-10-29):**
- Nobody is told before a deploy: whoever continues pulls the latest (CLAUDE.md, Two maintainers).
- `deploy.py --relay` fetches `origin/main` first and refuses unless this copy is exactly it (missing commits, commits not on main, or a fetch or compare that fails: audit #84), or when `mail-relay/` has uncommitted changes, because clasp pushes the local folder as-is. `--skip-git-check` is for emergencies.
- **Anything new that emails or messages people ships behind a per-store switch, off** (2026-12-22: schema v33's Sunday email to the GMs had none, so the next `close` deploy, for any reason, would have started it at 10 stores unasked; v42 added `mog.stores.unscanned_on`). The deploy then starts nothing by itself, a preview goes to the maintainer first, and turning a switch on is its own question.
- A deploy that changes nothing a live store does (code behind a switch that's off, a canary of it) runs without a question: run it, then report. Turning on a store's `close_direct`, or any other cutover, runs without a question too since 2026-11-15, one store first and the rest after its nights are clean; report what ran, the gate line and the rollback (CLAUDE.md, Working conventions 2).
- Rollback is fix forward plus the nightly backup (`SebHEH/mog-backup`): there is no Apps Script to switch back to. A `git revert` recipe is told only once it was tried in a clone: after `build.py`, every built page has to equal the commit before the release. One that stops on a conflict in a doc leaves the pages as they were, and the gates pass on that too (2026-12-24). A release that came with a schema file: `git checkout HEAD -- supabase ':!supabase/functions'` right after the `git revert`. The database keeps that file's functions, and without the file the next one is made from the version before it; the close's own code does go back (2026-12-26). Run every gate after each step as well: one recipe gave back the right pages and left a gate red. When a release goes on top of another, put its steps in front of the older recipe in CurrentState and try that one again: v0.48.2's, right in the morning, broke HQ's Libraries page by the evening.

The reason for the canary: store data and per-store state vary subtly. A change that works in the canary's data shape may surface a bug in tnyt's. Catching it on the canary means 1 store affected, not all of them.

**Staged-commit discipline (when a session is planned as N separate commits).** It's fine — often better — to bundle several logical changes onto *one* canary smoke test for efficiency. But **commit each logical change before you start editing the next one.** If you deploy change A to canary, then edit change B on top before committing A, you can no longer make two clean commits without reconstructing A from a scratchpad snapshot (the working tree now holds A+B intermingled). Commit A first → the second commit is then just B's diff. The canary bundling and the commit granularity are independent: deploy whenever it's efficient, but don't let an uncommitted stage pile onto the next.

## Removing or changing something KMs use: read the brief first

Before writing code that removes or changes a KM-facing feature (a button, an email, a screen, a
step in the daily routine), grep [docs/MOG_OrderingApp_KM_Brief.md](../../../docs/MOG_OrderingApp_KM_Brief.md)
and [docs/MOG_LogicBlueprint.md](../../../docs/MOG_LogicBlueprint.md) for it. A rule written there
("DO NOT SKIP", an owner-confirmed `R#`) is a decision Sebastian made; put it and the evidence in the
question **before** building, and rewrite the brief in the same change if the answer stands.
(2026-11-15: the Daily summary was removed on "nobody uses it"; the brief's 11-03 rule making it a
DO NOT SKIP step for placing orders surfaced only after the rprfo canary shipped, and the decision
had to be asked a second time.)

**When a page's words or steps change, look the old ones up in the same release** (2026-12-24): search
`.claude/skills/` (the runbooks, the live checks) and `docs/` for them, and change what still says it
the old way. `live_hq.js` still wanted the old wording, and `mog-add-store` described the setup from
before the HQ audit on the day a new store was set up with it.

## When the layer choice isn't obvious

Common ambiguities and the right resolution:

- **"Fix the way Manage saves items."** Is it the page (`template/editor/*.html`, `catalogEdit.js`) or the Supabase function it calls (`mog_*` in `supabase/`)? If the save FAILS or returns wrong data → the function (a schema version). If the save works but the page doesn't reflect it → the page. Read the actual symptom before picking.
- **"The picker isn't showing the new store."** Did `build.py` run after the `stores.json` edit? Check `git log --oneline -5` for a build artifact. If no — that's the bug, not anything in code. A test store (`"test": true`) is never on the hub, by design.
- **"Bump the cache version."** Two SW files: `sw.js` (hub) and `template/sw.js` (store). Bump only the one whose shell changed. Both at once is a "throw out everything" move — fine occasionally, but call it out.
- **"It works on my computer but not on the store's iPad."** Service worker caching. Either bump CACHE_VERSION or have the user pull-to-refresh / hard-reload to bust the SW.
- **"The recap or the close is wrong."** The close runs in Supabase (`mog.night_close`, the Edge Function `close`), its order math and email from `apps-script/OrderMath.gs`, `Concepts.gs` and `RecapEmail.gs` via `shared.mjs`; the email leaves through the relay. A change to any of them is a build plus an Edge Function redeploy, not a Sheet change.

## Read before edit (always)

The local file may have drifted since the last session — Sebastian may have edited it directly in his editor, or a previous Claude session may have made changes. Before any Edit, read the relevant file first. The `source-of-truth-verification` user-global skill is the canonical reference for this.

## Anti-patterns specific to MOG

- **Editing `<slug>/index.html` (generated dir) "just this once" because it's faster.** Lost on the next build. Always edit `template/`.
- **Editing `supabase/functions/close/shared.mjs` by hand.** `build.py` generates it from the three `.gs` files; edit those and rebuild.
- **Changing `OrderMath.gs` and pushing without redeploying `close`.** The phones get the new math on the next build; the nightly close keeps the old copy until the Edge Function is redeployed.
- **Skipping `build.py` after `stores.json` edits "because the PWA already exists."** The `STORE_REGISTRY` injection in root `index.html` is build-managed. Skip the build and the picker won't show the new store.
- **Expecting a Sheet or its Apps Script to change anything.** The Sheets are frozen and nothing deploys to them; no store calls a store `/exec`.

## Decision template (use this in your response)

When routing a change, state the decision explicitly before editing:

```
Layer: <which layer from the table>
Files to edit: <absolute paths>
Deploy mechanism: <build.py + push / Edge Function / deploy.py --relay / SQL first / git only>
Verification: <how Sebastian will know it worked>
Canary-first: <yes — start with rprfo / no — single-target change>
```

This makes the routing decision auditable and gives Sebastian a chance to redirect before any edit happens.
