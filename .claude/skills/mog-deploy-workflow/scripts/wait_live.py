#!/usr/bin/env python
"""Wait until GitHub Pages serves a push, then until CI's `gates` run on it finishes.

Every push from 10-29 on wrote this by hand (live_vN.sh). The rules it holds
(docs/MOG_ProjectNotes.md, "Checking a Pages push is live"):
  * a marker must exist only in the new build: it must be in the file at --rev
    (default HEAD) and NOT in it at --base (default the commit before), or it refuses,
    because a marker the old file also has reports "live" early (10-20:
    `it-panel` matched the old page's `edit-panel`);
  * every URL is fetched with a cache-busting query, every store at once;
  * CI is read from the runs API without a token, matching the run named
    `gates` (the Pages deploy run is in the same list).

Usage (from the repo root, after `git push`):
    python .claude/skills/mog-deploy-workflow/scripts/wait_live.py \\
        --marker "hq/warehouse.js=routesStopped" \\
        --marker "{store}/sw.js=CACHE_VERSION = 'v75'"

A path with {store} expands to every store in stores.json; --skip SLUG leaves one
out (the fan-out after a canary: the canary's old file already has the marker, so
without it the check refuses; 2026-11-15). --rev REV waits for that commit
instead of HEAD: a canary, when the commit for the rest is already made
(2026-12-26). --base REV checks
"not in the old file" against REV instead of the commit before (use it when the marker
landed a few commits back). --timeout is in minutes for Pages (default 10);
--ci-timeout is in minutes for the CI run once Pages is live (default 30:
GitHub has queued a gates run 20 minutes after the push, 2026-12-02). Exit 0 =
live everywhere and gates passed; 1 = gates failed; 2 = timed out or refused
(a CI time-out says whether the run had started, or that GitHub didn't answer).

Pure stdlib, Python 3.
"""
import argparse
import json
import os
import random
import subprocess
import sys
import time
import urllib.request

REPO = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..'))
SITE = 'https://sebheh.github.io/mog-mobile/'
RUNS = 'https://api.github.com/repos/SebHEH/mog-mobile/actions/runs?head_sha='


def git(*args):
    return subprocess.run(['git', '-C', REPO] + list(args), capture_output=True, text=True, encoding='utf-8', errors='replace')


def fetch(url):
    """(the text, '') or ('', why there is none)."""
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'mog-wait-live', 'Cache-Control': 'no-cache'})
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.read().decode('utf-8', 'replace'), ''
    except Exception as e:
        return '', str(e)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--marker', action='append', required=True, help='PATH=TEXT (PATH may contain {store})')
    ap.add_argument('--rev', default='HEAD', help='the pushed commit to wait for (default HEAD)')
    ap.add_argument('--base', help='the old build to check the marker is NOT in (default: the commit before --rev)')
    ap.add_argument('--timeout', type=float, default=10, help='minutes for Pages to serve the build (default 10)')
    ap.add_argument('--ci-timeout', type=float, default=30,
                    help='minutes for the CI gates run once Pages is live (default 30; GitHub can queue it late)')
    ap.add_argument('--skip', action='append', default=[],
                    help='a store {store} leaves out: the canary on a fan-out, whose old file already has the marker')
    a = ap.parse_args()
    a.base = a.base or a.rev + '~1'

    with open(os.path.join(REPO, 'stores.json'), encoding='utf-8') as f:
        stores = [s['slug'] for s in json.load(f)]
    unknown = [s for s in a.skip if s not in stores]
    if unknown:
        sys.exit('--skip names no store in stores.json: ' + ', '.join(unknown))
    stores = [s for s in stores if s not in a.skip]
    checks = []   # (path, text)
    for m in a.marker:
        if '=' not in m:
            sys.exit('A marker is PATH=TEXT: ' + m)
        path, text = m.split('=', 1)
        for p in ([path.replace('{store}', s) for s in stores] if '{store}' in path else [path]):
            checks.append((p, text))

    # The marker has to be new: in --rev, not in --base.
    refused = []
    for p, text in checks:
        now, old = git('show', a.rev + ':' + p), git('show', a.base + ':' + p)
        if now.returncode != 0 or text not in now.stdout:
            refused.append('%s: not in the committed file at %s' % (p, a.rev))
        elif old.returncode == 0 and text in old.stdout:
            refused.append('%s: already in %s, so it would read as live before the push lands' % (p, a.base))
    if refused:
        print('REFUSED, pick a marker only the new build has:\n  ' + '\n  '.join(refused))
        sys.exit(2)

    sha = git('rev-parse', a.rev).stdout.strip()
    deadline = time.time() + a.timeout * 60
    waiting = list(checks)
    tries = 0
    while waiting and time.time() < deadline:
        tries += 1
        waiting = [(p, t) for p, t in waiting if t not in fetch(SITE + p + '?x=%d' % random.randrange(10 ** 9))[0]]
        if waiting:
            print('try %d: %d of %d not live yet (%s)' % (tries, len(waiting), len(checks), ', '.join(sorted({p.split('/')[0] for p, _ in waiting}))))
            sys.stdout.flush()
            time.sleep(15)
    if waiting:
        print('TIMED OUT: still old: ' + ', '.join(p for p, _ in waiting))
        sys.exit(2)
    print('PAGES LIVE: %d files serve the new build (try %d)' % (len(checks), tries), flush=True)

    ci_deadline = time.time() + a.ci_timeout * 60
    last, why = None, ''   # the run's status at the last look (None = no run yet); why GitHub didn't answer it
    while time.time() < ci_deadline:
        text, why = fetch(RUNS + sha)
        runs = json.loads(text or '{}').get('workflow_runs', [])
        gates = [r for r in runs if r.get('name') == 'gates']
        if gates:
            last = gates[0].get('status')
            if last == 'completed':
                ok = gates[0].get('conclusion') == 'success'
                print('CI gates: %s  %s' % (gates[0].get('conclusion'), gates[0].get('html_url', '')))
                sys.exit(0 if ok else 1)
        time.sleep(60)   # GitHub answers 60 calls an hour without a token
    if why:
        print('TIMED OUT: GitHub did not answer the last look for the gates run on %s (%s), so its result is not known; '
              'Pages is live. Read https://github.com/SebHEH/mog-mobile/actions' % (sha[:7], why))
    elif last is None:
        print('TIMED OUT: the gates run on %s has not started after %g minutes (GitHub queues it late '
              'sometimes); Pages is live. Rerun with a longer --ci-timeout, or read %s%s' % (sha[:7], a.ci_timeout, RUNS, sha))
    else:
        print('TIMED OUT: the gates run on %s is still %s after %g minutes; Pages is live.' % (sha[:7], last, a.ci_timeout))
    sys.exit(2)


if __name__ == '__main__':
    main()
