'use strict';
// GATE: the deploy tooling (audit 2026-12-02, #82 to #84, #89). Runs the real
// Python with `python -B` (no __pycache__ left behind):
//   - #82 build.py's utf8_output: with the console forced to cp1252 (as a
//     piped stdout is on Windows), "ĂN" prints instead of stopping the build;
//   - #83 route.py: .claude/ and .github/ paths route, generated folders (hq/,
//     a store's folder) say GENERATED, ./template/ still works;
//   - #84 deploy.py's check_not_behind refuses when the fetch or a compare
//     fails, when the copy is behind origin/main and when it holds commits not
//     on it; passes only when it's exactly main;
//   - #89 wait_live.py: when GitHub refuses the runs API it says so, never
//     "has not started", and it asks at most once a minute.
// Each has a planted-defect control (run on a scratch copy of the file).
//
// Run bare: node tests/deploy_tools.test.js. A passing run ends with "deploy_tools: ALL PASS".

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const F = require('./fake_apps_script.js');

const PY = process.env.PYTHON || 'python';   // as hq_stores and store_ns run it
const ROUTE = '.claude/skills/mog-deploy-workflow/scripts/route.py';
const WAIT = '.claude/skills/mog-deploy-workflow/scripts/wait_live.py';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mog-deploy-tools-'));

function py(args, env) {
  const r = spawnSync(PY, ['-B'].concat(args), { cwd: F.REPO, encoding: 'utf8', env: Object.assign({}, process.env, env || {}) });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

// A file's text, planted or not, as a module in its own folder (for build.py and
// deploy.py, imported by name), or as the script itself (route.py, which reads
// stores.json four folders up: the copy goes at the same depth under TMP).
let n = 0;
function placed(rel, text) {
  const dir = path.join(TMP, String(++n));
  const at = path.join(dir, rel);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, text);
  fs.copyFileSync(path.join(F.REPO, 'stores.json'), path.join(dir, 'stores.json'));
  return { dir, at };
}

function suite(src) {
  const fails = [];
  const bad = (what, got) => fails.push(what + (got === undefined ? '' : ' :: ' + String(got).slice(0, 300)));

  // #82
  const b = placed('build.py', src['build.py']);
  const r82 = py(['-c', "import sys; sys.path.insert(0, sys.argv[1]); import build; build.utf8_output(); print('Ăn ĂN — ok')", b.dir],
                 { PYTHONIOENCODING: 'cp1252', PYTHONUTF8: '0' });
  if (r82.code !== 0 || r82.out.indexOf('ok') < 0) bad('#82 build.py prints ĂN on a cp1252 console', r82.out);

  // #83
  const r = placed(ROUTE, src[ROUTE]);
  const r83 = spawnSync(PY, ['-B', r.at, '.claude/skills/x/SKILL.md', '.github/workflows/gates.yml', 'hq/index.html', 'rpr/index.html',
                              'leidtysonsf/sw.js', './template/sw.js', 'CLAUDE.md'], { cwd: F.REPO, encoding: 'utf8' });
  const out = r83.stdout || '';
  const want = [['.claude/skills/x/SKILL.md', '[Skills]'], ['.github/workflows/gates.yml', '[CI workflow]'], ['hq/index.html', '[GENERATED'],
                ['rpr/index.html', '[GENERATED'], ['leidtysonsf/sw.js', '[GENERATED'], ['./template/sw.js', '[Per-store PWA'], ['CLAUDE.md', '[Repo docs']];
  for (const [p, label] of want) {
    const line = out.split('\n').find(l => l.indexOf('- ' + p + '  ->') >= 0) || '';
    if (line.indexOf(label) < 0) bad('#83 route.py ' + p + ' should say ' + label, line || out);
  }
  if (out.indexOf('Canary-first: yes') < 0) bad('route.py: an app change goes to the canary first', out);
  const hq = spawnSync(PY, ['-B', r.at, 'template/hq/index.html', 'hq/index.html'], { cwd: F.REPO, encoding: 'utf8' }).stdout || '';
  if (hq.indexOf('Canary-first: no') < 0) bad('route.py: HQ alone has no canary, it is live on push', hq);

  // #84: deploy.py's git() replaced by a fake answering each case.
  const d = placed('deploy.py', src['deploy.py']);
  const cases = [
    ['the fetch fails', { fetch: 1 }, false],
    ['a compare fails', { behindCode: 1 }, false],
    ['behind origin/main', { behind: '2' }, false],
    ['commits not on main', { ahead: '1' }, false],
    ['exactly main', {}, true]
  ];
  for (const [name, c, pass] of cases) {
    const fake = 'def fake(*a):\n' +
      "    if a[0] == 'fetch': return (" + (c.fetch || 0) + ", '')\n" +
      "    if a[0] == 'rev-list' and a[2] == 'HEAD..origin/main': return (" + (c.behindCode || 0) + ", '" + (c.behind || '0') + "')\n" +
      "    if a[0] == 'rev-list' and a[2] == 'origin/main..HEAD': return (0, '" + (c.ahead || '0') + "')\n" +
      "    return (0, '')\n";
    const script = 'import sys\nsys.path.insert(0, sys.argv[1])\nimport deploy\n' + fake + 'deploy.git = fake\ndeploy.check_not_behind()\nprint("PASSED")\n';
    const res = py(['-c', script, d.dir]);
    const passed = res.code === 0 && res.out.indexOf('PASSED') >= 0;
    if (passed !== pass) bad('#84 deploy.py when ' + name + ': ' + (pass ? 'should pass' : 'should refuse'), res.out);
  }

  // #89: Pages is live, GitHub answers 403 to every look at the runs; git, the clock and the network are fakes.
  const w = placed(WAIT, src[WAIT]);
  const r89 = py(['-c', [
    'import io, sys, urllib.error, urllib.request',
    'sys.path.insert(0, sys.argv[1])',
    'import wait_live as w',
    'asked, now = [], [0]',
    'def urlopen(req, timeout):',
    '    if "api.github.com" not in req.full_url: return io.BytesIO(b"NEW")',
    '    asked.append(1)',
    '    raise urllib.error.HTTPError(req.full_url, 403, "rate limit exceeded", {}, None)',
    'urllib.request.urlopen = urlopen',
    'w.time = type("T", (), {"time": lambda: now[0], "sleep": lambda s: now.__setitem__(0, now[0] + s)})',
    'w.git = lambda *a: type("R", (), {"returncode": 0, "stdout": "NEW" if a[-1].startswith("HEAD:") else "old"})',
    'sys.argv = ["wait_live.py", "--marker", "hq/index.html=NEW"]',
    'try: w.main()',
    'finally: print("ASKED", len(asked))'
  ].join('\n'), path.dirname(w.at)]);
  if (r89.code !== 2 || r89.out.indexOf('rate limit exceeded') < 0 || r89.out.indexOf('has not started') >= 0) bad('#89 wait_live.py when GitHub refuses the runs API', r89.out);
  if (!(+(/ASKED (\d+)/.exec(r89.out) || [])[1] <= 30)) bad('#89 wait_live.py asks GitHub more than 30 times in 30 minutes', r89.out);
  return fails;
}

const CONTROLS = [
  { name: '#82 build.py keeps the console\'s code page', file: 'build.py', find: "            stream.reconfigure(encoding='utf-8', errors='replace')", replace: '            pass' },
  { name: '#83 route.py strips the dot of .claude/', file: ROUTE, find: '    p = posixpath.normpath(path.replace("\\\\", "/"))', replace: '    p = path.replace("\\\\", "/").lstrip("./")' },
  { name: '#83 generated folders not named', file: ROUTE, find: '    if top in GENERATED_DIRS and "/" in p:', replace: '    if False:' },
  { name: 'route.py sends an HQ change to the canary', file: ROUTE, find: '    if p.startswith("template/hq/"):', replace: '    if False:' },
  { name: 'or the HQ page that build.py wrote', file: ROUTE, find: ' and not path.startswith("hq/")', replace: '' },
  { name: '#84 a failed fetch lets the deploy through', file: 'deploy.py',
    find: "        die('could not reach GitHub (git fetch origin main failed), so this copy can\\'t be compared with main.\\n'\n            '  Try again online, or use --skip-git-check in an emergency.')",
    replace: "        print('WARNING: could not reach GitHub')" },
  { name: '#84 commits not on main pass', file: 'deploy.py', find: "    if ahead not in ('', '0'):", replace: '    if False:' },
  { name: '#89 a refusal reads as "has not started"', file: WAIT, find: '    if why:', replace: '    if False:' },
  { name: '#89 GitHub is asked every 20 seconds', file: WAIT, find: '        time.sleep(60)', replace: '        time.sleep(20)' }
];

try {
  const plain = { 'build.py': F.source(null, 'build.py'), [ROUTE]: F.source(null, ROUTE), 'deploy.py': F.source(null, 'deploy.py'), [WAIT]: F.source(null, WAIT) };
  const fails = suite(plain);
  if (fails.length) {
    console.log('FAIL  ' + fails.length + ' problem(s):');
    for (const f of fails) console.log('  ' + f);
    process.exitCode = 1;
  } else {
    console.log('PASS  #82 build.py prints UTF-8 on any console; #83 route.py routes dot paths and names generated folders; #84 deploy.py ships only main; #89 wait_live.py names a refusal');
    let missed = 0;
    for (const c of CONTROLS) {
      let caught;
      try { caught = suite(Object.assign({}, plain, { [c.file]: F.plant(plain[c.file], c.find, c.replace) })).length > 0; } catch (e) { caught = 'crashed: ' + e.message; }
      if (caught !== true) { missed++; console.log('FAIL  control not caught: ' + c.name + (caught ? ' (' + caught + ')' : '')); }
    }
    if (missed) process.exitCode = 1;
    else {
      console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
      console.log('deploy_tools: ALL PASS');
    }
  }
} catch (e) {
  console.log('FAIL  threw: ' + (e.stack || e));
  process.exitCode = 1;
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* temp */ }
}
