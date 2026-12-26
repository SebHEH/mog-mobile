'use strict';
// A copy of a built store page with only its waiting times shortened (about 1/13), for s4_random.js.
//   node _preview/r3/mkfast.js <build folder>  -> _preview/r3/fast
const fs = require('fs'), path = require('path');
const swap = (s, re, to, what, n) => { const k = (s.match(re) || []).length; if (k !== (n || 1)) throw new Error(what + ': found ' + k + ' times'); return s.replace(re, to); };
for (const from of [path.resolve(process.argv[2])]) {
  const to = path.join(__dirname, 'fast');
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  for (const n of fs.readdirSync(from)) {
    const p = path.join(from, n);
    if (['rprfo', 'rpr', 'icons'].includes(n) || (fs.statSync(p).isFile() && /\.(html|js|json|png|ico|svg)$/.test(n))) fs.cpSync(p, path.join(to, n), { recursive: true });
  }
  for (const slug of ['rprfo', 'rpr']) {
    const f = path.join(to, slug, 'index.html');
    let s = fs.readFileSync(f, 'utf8');
    s = swap(s, /const AUTOSAVE_MS = 4000;/g, 'const AUTOSAVE_MS = 300;', 'autosave');
    s = swap(s, /const DIRECT_REUSE_MS( *)= 3000;/g, 'const DIRECT_REUSE_MS$1= 220;', 'reuse');
    s = swap(s, /const DIRECT_TIMEOUT_MS( *)= 15000;/g, 'const DIRECT_TIMEOUT_MS$1= 1200;', 'timeout');
    s = swap(s, /const DIRECT_LOGIN_TIMEOUT_MS = 8000;/g, 'const DIRECT_LOGIN_TIMEOUT_MS = 1000;', 'login timeout');
    s = swap(s, /setTimeout\(r, 700 \* attempt\)/g, 'setTimeout(r, 50 * attempt)', 'retry');
    s = swap(s, /const MIN_DURATION_MS = \d+;/g, 'const MIN_DURATION_MS = 30;', 'bar', 2);
    s = s.replace(/overlay\.classList\.add\('fade-out'\), \d+\)/g, "overlay.classList.add('fade-out'), 10)");
    fs.writeFileSync(f, s);
  }
  console.log('made ' + to);
}
