'use strict';
// The other store's offline page: a Node gate case for it, on today's worker,
// the hub line alone, and the two together (p121.js drives the same in Chrome).
const vm = require('vm'), fs = require('fs'), path = require('path');
const { plant } = require('./rig.js');
const sw = fs.readFileSync(path.join(__dirname, 'src', 'template', 'sw.js'), 'utf8');
const OLD = "      keys.filter(k => k.indexOf('mog-') === 0 && !allow.has(k))\n          .map(k => caches.delete(k))\n    ))";
const HUB = "      keys.filter(k => k.indexOf('mog-') === 0 && k.indexOf('mog-hub-') !== 0 && !allow.has(k))\n          .map(k => caches.delete(k))\n    ))";
const BOTH = "      keys.filter(k => k.indexOf('mog-') === 0 && k.indexOf('mog-hub-') !== 0 && !allow.has(k)).map(async k => {\n" +
  "        // Every store shares these names (one origin): another store's page stays\n        // until its own worker updates.\n" +
  "        const c = await caches.open(k);\n        if (k.indexOf('mog-shell-') === 0) await Promise.all(PRECACHE_URLS.map(u => c.delete(u)));\n" +
  "        if (k.indexOf('mog-shell-') !== 0 || !(await c.keys()).length) await caches.delete(k);\n      })\n    ))";
async function activate(code, start) {
  const base = 'https://x/rprfo/', on = {}, m = new Map(Object.entries(start).map(([k, v]) => [k, new Set(v)]));
  const abs = u => new URL(u, base).href;
  const open = async k => { if (!m.has(k)) m.set(k, new Set()); const c = m.get(k);
    return { match: async u => (c.has(abs(u)) ? {} : undefined), put: async u => { c.add(abs(u)); }, keys: async () => [...c], delete: async u => c.delete(abs(u)) }; };
  const ctx = { console, URL, setTimeout, Response: function () {}, caches: { keys: async () => [...m.keys()], delete: async k => m.delete(k), open },
    self: { registration: { scope: base }, addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {}, matchAll: async () => [] } } };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  let done; on.activate({ waitUntil: p => { done = p; } }); await done;
  return Object.fromEntries([...m].filter(([k]) => k !== 'mog-migrations').map(([k, v]) => [k, [...v]]));
}
(async () => {
  const start = { 'mog-hub-v14': ['https://x/'], 'mog-shell-v1': ['https://x/rprfo/', 'https://x/rprfo/index.html', 'https://x/rpr/', 'https://x/rpr/index.html'],
                  'mog-shell-v0': ['https://x/rprfo/', 'https://x/rprfo/index.html'], 'mog-runtime-v1': ['https://cdn/x.css'] };
  for (const [n, rep] of [['today', OLD], ['hub line', HUB], ['both', BOTH]]) console.log(n, JSON.stringify(await activate(plant(sw, OLD, rep), start)));
})();
