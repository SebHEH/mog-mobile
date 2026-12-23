# MOG Mobile — Multi-Store Hub

The Master Ordering Guide mobile PWA for HEH fast-casual locations. One GitHub Pages origin serves all stores; a concept-first picker routes to the right one.

## What this repo is

A single static site hosted at `https://sebheh.github.io/mog-mobile/` that:

1. **Lands users on a concept → location picker** when they visit the root URL.
2. **Routes them to the per-store PWA** at `/<slug>/` after picking. From there it's the familiar single-store experience: PIN gate, dashboard, vendor cards, history.
3. **Remembers their last store** so the next visit auto-redirects past the picker.
4. **Supports manager mode** for multi-unit operators: one manager PIN opens every store.

## Architecture

```
mog-mobile/
├── index.html              Hub landing page (concept→location picker, manager-mode entry)
├── sw.js                   Hub service worker (lets the picker load offline)
├── stores.json             Registry: which stores exist (slug, concept, location, address, ns)
├── build.py                Build script: generates per-store dirs from template/
├── template/               Single source of truth for the per-store PWA
│   ├── index.html          The store PWA — DO NOT edit copies in store dirs
│   ├── sw.js               The store SW
│   ├── editor/             The Manage pages (on a computer)
│   └── hq/                 HQ
├── rpr/ rprfo/ …           GENERATED: one folder per store
├── hq/                     GENERATED from template/hq/
├── apps-script/            The retired per-Sheet backend, kept as a build source (OrderMath.gs, editor pages, the close's shared code)
├── supabase/               The database (schema files and their tests) and the nightly close (functions/close/)
├── tests/                  The gates: node tests/run_all.js
├── docs/                   State, specs, audits; MOG_FileInventory.md says what each file is
├── mail-relay/             The mail relay: the one Apps Script project still deployed (the nightly recap emails)
├── deploy.py               python deploy.py --relay: push and redeploy the mail relay (nothing else)
└── README.md               This file
```

The store directories and `hq/` are **generated** by `build.py`. Never edit them directly — your changes will be overwritten on the next build. Edit `template/` instead, then run `build.py`.

## Backend

Every store runs on Supabase: the phones, the Manage pages and HQ call it directly, and it closes each store just after midnight and sends the recap email through the mail relay (`mail-relay/`, deployed with `python deploy.py --relay`). The stores' Google Sheets and their Apps Script are retired (Sheet retirement step 5, 2026-11-20): frozen in Drive, their web apps archived. `apps-script/` stays as a source that `build.py` reads. See `CLAUDE.md` for the layers and `docs/MOG_SheetRetirement_Spec.md` for how the move went.

## Day-to-day workflow

After editing **anything inside `template/`** (the store PWA source):

```bash
python build.py
node tests/run_all.js
git add -A
git commit -m "..."
git push
```

A store app change goes to one store first (the canary, `rprfo`), then to the rest: see `.claude/skills/mog-deploy-workflow/SKILL.md`. `python build.py --dry-run` previews without writing.

If you only edited the hub (`index.html` or `sw.js` at root), you don't strictly need to run `build.py` — but running it costs nothing and keeps things consistent.

## Adding a new store

HQ → Stores → **New store** makes it in Supabase in one step (no Sheet); then it is published with `stores.json` and `build.py`. The steps are in `.claude/skills/mog-add-store/SKILL.md`. Each entry in `stores.json` holds `slug`, `concept`, `location`, an optional `address`, `"editor": "supabase"` and `ns` (the phones' storage key, `s_<slug>` for a new store); `build.py` refuses anything else it can't use.

## Store PINs and the manager PIN

Both are set in HQ → Stores: **Change PIN** per store (every phone at the location, BOH and FOH, is signed out), and one **Manager PIN** for every store, which must differ from each store's PIN.

## Manager-mode flow (from a user's perspective)

1. Visit hub URL.
2. Tap **Multi-Unit Manager** at the bottom of the concept picker.
3. Enter the master PIN (4–8 digits).
4. Pick a concept, then a location.
5. Lands inside that store's PWA with a teal **Manager mode — \<store name\>** banner at the top.
6. Use the app normally; counts, saves, history all work.
7. Tap **Exit manager** on the banner and confirm: back to the hub, the master PIN forgotten.

The master PIN is stored in `sessionStorage`, which dies when the browser tab closes. So manager mode automatically expires; the manager re-enters the code next time they open the app.

## URL flags

| URL | Effect |
|---|---|
| `/` | Normal flow: auto-redirect if remembered, otherwise picker |
| `/?force_picker=1` | Skip auto-redirect this once. Useful for KMs switching stores from their phone. The flag is consumed (removed from URL) on load. |
| `/?master_failed=1` | Set automatically when a `/<slug>/` rejects a master PIN. The picker says the code wasn't accepted at that location. |
| `/<slug>/` | The store PWA directly. Works the same as before the hub existed. |
| `/<slug>/#sr=<code>` | Store Reports' button (schema v38): a one-time code, good for 60 seconds, that signs in as the store PIN does. The app takes it out of the address at once; an expired or used one shows the PIN screen with a line saying so. Contract: `docs/MOG_ProjectNotes.md`, Store Reports sign-in. |

## What NOT to edit

- **Generated store directories** (`rpr/`, `rpt/`, etc.) — overwritten by `build.py`.
- **The `__STORE_REGISTRY__` marker line** in `index.html` — `build.py` rewrites it on every build.
- **The build placeholders** in `template/index.html` (CLAUDE.md invariant 5): substituted by `build.py` per store.

## What IS safe to edit

- **`template/index.html`** — single source of truth for the store PWA. Run `build.py` after edits.
- **`template/sw.js`** — store service worker source. Bump `CACHE_VERSION` (e.g. `v2` → `v3`) when shipping HTML structure changes so old caches evict cleanly.
- **`index.html`** at root — hub picker. Only the `STORE_REGISTRY` line is build-managed; everything else is hand-edited.
- **`sw.js`** at root — hub service worker. Independent of the per-store SW versioning.
- **`stores.json`** — the registry.

## Troubleshooting

**Hub auto-redirects me but I want to switch stores.**
Sign out, then tap **Back** on the sign-in page: the picker opens and the last store is forgotten. Or visit `/?force_picker=1` once.

**A KM types their PIN and it's rejected.**
PINs live in Supabase: check HQ → Stores (was it changed there?). Five misses lock the store for 5 minutes; a signed-in computer can clear it from Manage → Overview's "PIN lockout" fix.

**The manager banner doesn't show even though I entered the manager code.**
The manager PIN is one code for every store, set in HQ → Stores → Manager PIN. Check it was set there and that the code typed matches.

**A store is missing from the picker.**
Check `stores.json` — is the entry there? Run `python build.py` and check the output. The registry is injected on every build.


## Versioning

Three independent version numbers live in this system:

- `template/index.html` — `versionStr`, the app version Settings shows. Bump when that page changes.
- `template/sw.js` — `CACHE_VERSION` constant. Bump on store-PWA shell changes that should evict old caches.
- `sw.js` (hub) — `CACHE_VERSION` constant. Bump on hub shell changes.

These don't need to move together. The store SW version is the most user-visible (it controls when stale shells evict from KMs' phones).
