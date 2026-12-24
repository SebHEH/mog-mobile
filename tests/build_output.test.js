'use strict';
// GATE: what build.py writes is what's committed (audit #81). build.py runs on
// a copy of its inputs, and its output is compared with the repo's (line
// endings aside):
//   - hq/, supabase/functions/close/shared.mjs and the hub's registry line:
//     exactly the build's, always (none of them has a canary);
//   - the canary store (route.py's CANARY): exactly the build's, always, so a
//     template change nobody built fails;
//   - the other stores: all on the build, or, while a canary runs, most of
//     them still on the old one: only the canary's own other side (a change to
//     how BOH and FOH work together needs both) and a store published
//     meanwhile are ahead. Most built and one not is a store the fan-out
//     missed, or a generated page edited by hand: it fails;
//   - a store still on the old build carries its own stores.json: its address,
//     name, concept and storage key, its Supabase slug, its theme and icon;
//   - a folder per store in stores.json, and no other built store folder;
//   - a build that fails writes nothing, however late it fails (audit #85).
// Each has a planted-defect control, and each legal canary state passes.
//
// Run bare: node tests/build_output.test.js. A passing run ends with "build_output: ALL PASS".

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const F = require('./fake_apps_script.js');

const REPO = path.resolve(__dirname, '..');
const PY = process.env.PYTHON || 'python';
const INPUTS = ['build.py', 'stores.json', 'index.html', 'template', 'apps-script'];
const lf = s => s.replace(/\r\n/g, '\n');

// Every file under these folders and files, as { 'rpr/index.html': text }.
function read(root, names) {
  const out = {};
  const walk = rel => {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) return;
    if (fs.statSync(p).isDirectory()) for (const n of fs.readdirSync(p)) walk(rel + '/' + n);
    else out[rel] = lf(fs.readFileSync(p, 'utf8'));
  };
  names.forEach(walk);
  return out;
}
const storeFolders = root => fs.readdirSync(root).filter(n => n !== 'template' && fs.existsSync(path.join(root, n, 'sw.js')) && fs.existsSync(path.join(root, n, 'index.html')));

// build.py on a copy of its inputs; edit(dir) changes one of them first.
function build(edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mog-build-'));
  try {
    for (const n of INPUTS) fs.cpSync(path.join(REPO, n), path.join(dir, n), { recursive: true });
    if (edit) edit(dir);
    const r = spawnSync(PY, ['-B', path.join(dir, 'build.py')], { encoding: 'utf8' });
    if (r.status !== 0) throw Object.assign(new Error('build.py: ' + (r.stderr || r.stdout || String(r.error)).slice(-400)), { left: storeFolders(dir) });
    return read(dir, storeFolders(dir).concat('hq', 'supabase', 'index.html'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// What build.py puts in a store's page from stores.json and the config.
function ownParts(page) {
  const one = re => (re.exec(page || '') || [''])[0];
  return [one(/<html [^>]*data-theme="[^"]*"/), one(/<link rel="apple-touch-icon"[^>]*>/),
          one(/window\.MOG_SUPABASE = .*;/), one(/window\.MOG_STORE = .*;/)].join('\n');
}

// built: the build's files; repo: the committed ones. Answers what's wrong.
function check(built, repo, stores, canary) {
  const bad = [], slugs = stores.map(s => s.slug);
  const under = (files, dir) => Object.keys(files).filter(f => f.indexOf(dir + '/') === 0);
  const differ = dir => Array.from(new Set(under(built, dir).concat(under(repo, dir)))).filter(f => built[f] !== repo[f]).sort();
  const few = a => a.slice(0, 3).join(', ') + (a.length > 3 ? ' and ' + (a.length - 3) + ' more' : '');

  for (const f of ['index.html', 'supabase/functions/close/shared.mjs']) if (built[f] !== repo[f]) bad.push(f + ' is not what build.py writes');
  const hq = differ('hq');
  if (hq.length) bad.push('hq/ is not what build.py writes: ' + few(hq));

  const place = s => s.concept + '|' + s.location.replace(/\s+(BOH|FOH)$/, '');
  const me = stores.find(s => s.slug === canary);
  if (!me) return bad.concat('route.py\'s CANARY ' + canary + ' is not in stores.json');
  const pair = stores.filter(s => place(s) === place(me)).map(s => s.slug);
  const old = slugs.filter(s => differ(s).length);
  if (old.indexOf(canary) >= 0) bad.push('the canary ' + canary + ' is not what build.py writes (run python build.py): ' + few(differ(canary)));
  const rest = slugs.filter(s => pair.indexOf(s) < 0), restOld = rest.filter(s => old.indexOf(s) >= 0);
  if (old.some(s => s !== canary) && restOld.length * 2 <= rest.length) bad.push('most stores are on the build, but not ' + old.join(', ') + ': a store left out of a fan-out, or a generated page edited by hand');
  for (const s of old) if (ownParts(built[s + '/index.html']) !== ownParts(repo[s + '/index.html'])) bad.push(s + '/index.html doesn\'t carry its stores.json entry or the Supabase config');
  for (const f of Array.from(new Set(Object.keys(repo).map(k => k.split('/')[0])))) {
    if (slugs.indexOf(f) < 0 && ['hq', 'supabase', 'index.html'].indexOf(f) < 0) bad.push(f + '/ is a store\'s page, but not in stores.json');
  }
  return bad;
}

let failed = 0;
const say = (ok, what, got) => { if (!ok) failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (ok || !got ? '' : '\n      ' + got.join('\n      '))); };
try {
  const stores = JSON.parse(fs.readFileSync(path.join(REPO, 'stores.json'), 'utf8'));
  const canary = (/^CANARY = "([a-z0-9]+)"/m.exec(fs.readFileSync(path.join(REPO, '.claude/skills/mog-deploy-workflow/scripts/route.py'), 'utf8')) || [])[1];
  const now = build();
  const repo = read(REPO, storeFolders(REPO).concat('hq', 'supabase/functions/close/shared.mjs', 'index.html'));
  const fails = check(now, repo, stores, canary);
  say(!fails.length, 'every generated file is what build.py writes, a canary ahead of the others aside', fails);

  // The states around the next change, made from two builds: today's (what
  // every store has) and one after a line is added to the template.
  const next = build(d => fs.appendFileSync(path.join(d, 'template/index.html'), '\n<!-- next -->\n'));
  const at = (base, over, dirs) => Object.assign({}, base, Object.fromEntries(Object.entries(over).filter(([f]) => dirs.indexOf(f.split('/')[0]) >= 0)));
  const others = stores.map(s => s.slug).filter(s => s !== canary);
  const side = others.find(s => /Rosslyn BOH/.test(stores.find(x => x.slug === s).location)) || others[0];
  const far = others.filter(s => s !== side && !stores.find(x => x.slug === s).test);
  const swap = (files, f, a, b) => { if (files[f].split(a).length < 2) throw new Error('control text not found in ' + f); return Object.assign({}, files, { [f]: files[f].replace(a, b) }); };
  const cases = [
    [true, 'nothing pending', next, next],
    [true, 'a canary: ' + canary + ' ahead, the others on the old build', next, at(now, next, [canary])],
    [true, 'a two-sided canary: ' + canary + ' and ' + side + ' ahead', next, at(now, next, [canary, side])],
    [false, 'a template change nobody built', next, now],
    [false, 'built at the canary\'s other side only', next, at(now, next, [side])],
    [true, 'a store published while a canary runs', next, at(now, next, [canary, far[0]])],
    [false, 'one store left out of a fan-out', next, at(next, now, [far[0]])],
    [false, 'the canary\'s other side left out of a fan-out', next, at(next, now, [side])],
    [false, 'a store\'s page edited by hand', now, swap(now, far[0] + '/index.html', '</body>', '<!-- hand --></body>')],
    [false, 'hq/ edited by hand', now, swap(now, 'hq/stores.js', 'HQ', 'Hq')],
    [false, 'shared.mjs edited by hand', now, swap(now, 'supabase/functions/close/shared.mjs', 'GENERATED', 'EDITED')],
    [false, 'the hub\'s registry behind stores.json', now, swap(now, 'index.html', '"slug": "' + far[0] + '"', '"slug": "zz"')],
    [false, 'a new address in stores.json, not built at its store, while a canary runs', next,
      swap(at(now, next, [canary]), far[0] + '/index.html', '"address": "', '"address": "9 ')],
    [false, 'a deleted store\'s folder left behind', now, Object.assign({ 'zzgone/index.html': 'x', 'zzgone/sw.js': 'x' }, now)],
    [false, 'a page build.py stopped writing left at the canary', now, Object.assign({ [canary + '/editor/healthcheck.html']: 'x' }, now)],
    [false, 'a store with no folder', now, Object.fromEntries(Object.entries(now).filter(([f]) => f.indexOf(far[0] + '/') !== 0))]
  ];
  for (const [ok, what, built, files] of cases) {
    const f = check(built, files, stores, canary);
    say(ok ? !f.length : f.length > 0, (ok ? 'allowed: ' : 'control caught: ') + what + (ok || !f.length ? '' : ' (' + f[0].slice(0, 90) + ')'), f);
  }

  // HQ's page is built after the stores: with it broken, no store folder may be there.
  const leftBy = planted => {
    try {
      build(d => {
        const edit = (f, a, b) => fs.writeFileSync(path.join(d, f), F.plant(fs.readFileSync(path.join(d, f), 'utf8'), a, b));
        edit('template/hq/index.html', '/*__MOG_HQ__*/null', 'null');
        if (planted) edit('build.py', '            build_all(True)', '            pass');
      });
    } catch (e) { if (!e.left) throw e; return e.left; }
    throw new Error('build.py took an HQ page with no placeholder');
  };
  const left = leftBy(false);
  say(!left.length, 'a build that fails writes nothing', left);
  say(leftBy(true).length > 0, 'control caught: build.py writes before everything is rendered');
} catch (e) { say(false, 'threw: ' + (e.stack || e)); }
console.log(failed ? 'build_output: ' + failed + ' FAILED' : 'build_output: ALL PASS');
process.exit(failed ? 1 : 0);
