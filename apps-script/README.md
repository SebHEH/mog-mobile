# apps-script/

The Apps Script that ran inside each store's Google Sheet, kept as a **source**, not deployed. The stores' Sheets were retired in Sheet retirement step 5 (2026-11-20): their web apps (`/exec`) are archived, the Sheets stay in Drive frozen, and nothing pushes to their projects any more (`deploy.py` deploys only the mail relay, `mail-relay/`).

What still reads this folder:

- `build.py`: `OrderMath.gs` is injected verbatim into every store page; `OrderMath.gs`, `Concepts.gs` and `RecapEmail.gs` become the close function's `supabase/functions/close/shared.mjs` (redeploy `close` after a change); `Sync.gs` holds the Supabase URL and publishable key; `EditorHome.html`, `OrderHistory.html` and their includes `EditorShell.html` and `Styles.html` are published in each store's `editor/`.
- The gates in `tests/`, which run this code under Node.

A change here ships with `python build.py` and a git push; `.claude/skills/mog-deploy-workflow/scripts/route.py` lists what else it needs.

## Files

What each file does: [docs/MOG_FileInventory.md](../docs/MOG_FileInventory.md), under `apps-script/`.

## What's gitignored

- `.clasp.json`: never useful to commit (nothing deploys from this folder now).
- `.clasprc.json` — clasp login credentials, never commit.
