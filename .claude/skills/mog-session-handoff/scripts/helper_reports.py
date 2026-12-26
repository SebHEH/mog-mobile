#!/usr/bin/env python
"""Every helper's report of a session, one file each, and how many there were.

The handoff's numbers ("six reviewers, ten reports") come from here, not from
memory: they were wrong on 2026-12-25 and again on 2026-12-26. The folder is
also what the helper gets who checks the reports against the audit.

    python .claude/skills/mog-session-handoff/scripts/helper_reports.py <folder> [record.jsonl]
    python .claude/skills/mog-session-handoff/scripts/helper_reports.py --selftest

Without a record it reads this checkout's newest one in ~/.claude/projects/.
A report that came in while Claude was working sits in another kind of row
(api-request-blob) than one that started a turn (user); one report can be in
both, so each text counts once. Read-only except for <folder>. Pure stdlib.
"""
import glob
import io
import json
import os
import re
import sys

MARK = '[Subagent hand-back]'


def reports(record):
    seen = set()
    for line in io.open(record, encoding='utf-8', errors='replace'):
        if MARK not in line:
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if row.get('type') not in ('user', 'api-request-blob'):
            continue
        content = (row.get('message') or {}).get('content')
        blocks = [content] if isinstance(content, str) else [b.get('text') or '' for b in content or [] if isinstance(b, dict)]
        for text in blocks:
            # a summary of the chat so far can quote the mark further down
            if MARK not in text[:900] or text.startswith('This session is being continued'):
                continue
            who = re.search(r'from="([^"]+)"', text)
            body = text.split('The report follows:', 1)[-1].split('</agent-message>')[0]
            body = re.sub(r'(?m)^  ', '', body).strip()
            if body not in seen:
                seen.add(body)
                yield (who.group(1) if who else 'unknown'), body


def newest_record():
    folder = os.path.join(os.path.expanduser('~'), '.claude', 'projects', re.sub(r'[^A-Za-z0-9]', '-', os.getcwd()))
    found = sorted(glob.glob(os.path.join(folder, '*.jsonl')), key=os.path.getmtime)
    if not found:
        sys.exit('no session record in ' + folder)
    return found[-1]


def main(out, record):
    os.makedirs(out, exist_ok=True)
    helpers = []
    for n, (who, body) in enumerate(reports(record), 1):
        helpers.append(who)
        name = '%02d_%s.md' % (n, who[:7])
        with io.open(os.path.join(out, name), 'w', encoding='utf-8', newline='\n') as f:
            f.write(body)
        print(name, '|', body.split('\n')[0][:120])
    print('%d reports from %d helpers' % (len(helpers), len(set(helpers))))
    return helpers


def selftest():
    import tempfile
    say = lambda kind, who, body: json.dumps({'type': kind, 'message': {'content': [{'type': 'text', 'text':
        '<agent-message from="%s">\n%s ... The report follows:\n\n  %s\n</agent-message>' % (who, MARK, body)}]}})
    with tempfile.TemporaryDirectory() as t:
        record = os.path.join(t, 'r.jsonl')
        io.open(record, 'w', encoding='utf-8').write('\n'.join([
            say('user', 'aaaaaaaaa', 'one'), say('api-request-blob', 'aaaaaaaaa', 'one'),   # the same report, in both kinds of row
            say('api-request-blob', 'bbbbbbbbb', 'two'), say('user', 'bbbbbbbbb', 'three'),
            json.dumps({'type': 'user', 'message': {'content': 'This session is being continued ... ' + MARK}}),
            json.dumps({'type': 'assistant', 'message': {'content': [{'type': 'text', 'text': MARK}]}})]))
        got = main(os.path.join(t, 'out'), record)
        assert got == ['aaaaaaaaa', 'bbbbbbbbb', 'bbbbbbbbb'], got
        assert io.open(os.path.join(t, 'out', '03_bbbbbbb.md'), encoding='utf-8').read() == 'three'
    print('selftest: OK')


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if sys.argv[1:2] == ['--selftest']:
        selftest()
    elif len(sys.argv) > 1 and not sys.argv[1].startswith('-'):   # --help isn't a folder
        main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else newest_record())
    else:
        sys.exit(__doc__)
