#!/usr/bin/env python3
"""MOG EN/ES parity check — thin wrapper over the canonical checker.

The old version of this file was a full fork of
~/.claude/skills/i18n-parity-checker/scripts/check_i18n_parity.py whose ONLY
intentional divergence was the `--all` glob target (MOG's pages live in
apps-script/ and template/, not the repo root). Per the checker-script-sync skill's
"push toward fewer copies" rule, the fork is now a wrapper: `--all` is expanded
HERE to MOG's pages and everything else — all parsing logic, modes,
output, exit codes — is the canonical script's. Parser fixes land in the
canonical copy, never here.

Usage (unchanged):
    python scripts/check_i18n_parity.py <modal.html> [<modal2.html> ...]
    python scripts/check_i18n_parity.py --all        # every apps-script/*.html and template/editor/*.html + template/index.html

On the Manage pages (template/editor/) it compares the en/es spans; their other
strings are T('English', 'Spanish') calls, which it doesn't read.
`--all` also checks the PWA's template/index.html (its per-entry `T` glossary,
compared entry by entry by the canonical checker since 2026-10-01). build.py
copies the template into every store folder, so the copies are not checked
separately, and the root hub page is not checked at all: its `<body class="en">`
is a language-mode class that the dual-span count would misread.

Exit codes (canonical's): 0 parity, 1 mismatch, 2 bad args / file not found.
"""

import glob
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
CANON = os.path.join(os.path.expanduser("~"), ".claude", "skills",
                     "i18n-parity-checker", "scripts", "check_i18n_parity.py")


def main(argv):
    if not os.path.exists(CANON):
        sys.exit("canonical checker not found: " + CANON +
                 "\nSync global skills first (Claude-SKills repo: sync-skills.ps1).")
    args = argv[1:]
    if "--all" in args:
        files = []
        for folder in ("apps-script", os.path.join("template", "editor")):
            found = sorted(glob.glob(os.path.join(ROOT, folder, "*.html")))
            if not found:
                print("--all matched no files under " + folder)
                return 2
            files += found
        pwa = os.path.join(ROOT, "template", "index.html")
        if not os.path.exists(pwa):
            print("--all: template/index.html not found, so the PWA glossary would go unchecked")
            return 2
        args = [a for a in args if a != "--all"] + files + [pwa]
    return subprocess.call([sys.executable, CANON] + args, cwd=ROOT)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
