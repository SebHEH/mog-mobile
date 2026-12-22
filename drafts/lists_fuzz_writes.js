'use strict';
// Part 1: every WRITES function, one call on a catalog that holds A, B, C.
// Part 2: random walks (each write on the last one's result), reset on a break.
const L = require('./lib.js');
const { CE, serverApply, clone, rng, R, violations, rulesOf, makeTables, G, shrink, show } = L;
const PER = Number(process.argv[2]) || 2500, SEED = Number(process.argv[3]) || 20261222, WALK = Number(process.argv[4]) || 20000;
const fns = CE.writes;
for (const f of fns) if (!G[f]) throw new Error('no arguments for ' + f);
const rnd = rng(SEED);
const stat = {}, first = {}, diverge = {}, side = {};
let steps = 0, badStart = 0;

function step(t, fn, gen) {
  const out = CE.call(t, fn, gen.args);
  if (!out.ops.length) return { noop: true, t: t, out };
  const next = serverApply(t, out.ops, null, null, null);
  if (t.ltos) next.ltos = t.ltos;
  return { t: next, out };
}
const canon = t => JSON.stringify({ v: t.vendors.map(v => v.name).sort(), a: t.areas.map(a => [a.name, a.ord]).sort(), i: t.items.map(i => [i.id, i.name, i.primaryVendor || null, i.pack, i.par, i.active, i.eligible, i.lto || null, i.whProduct || null, i.whPlace || null, i.whVendor || null]).sort(), p: t.pickRows.map(r => [r.vendor, r.id, r.area, r.shelfOrder]).sort() });

for (const fn of fns) {
  for (let k = 0; k < PER; k++) {
    const t = makeTables(rnd, k % 2 === 0);
    if (violations(t).length) { badStart++; continue; }
    const g = G[fn](t, rnd); if (!g) continue;
    steps++;
    const key = fn + (g.sig && fn !== 'commitUpsertItem' ? ' (' + g.sig + ')' : fn === 'commitUpsertItem' ? ' (' + (g.sig === 'add' ? 'add' : 'edit') + ')' : '');
    const s = stat[key] || (stat[key] = { n: 0, wrote: 0, refused: {}, bad: {} });
    s.n++;
    let r;
    try { r = step(t, fn, g); } catch (e) { const m = String(e.message).replace(/".*?"/g, '"x"').slice(0, 70); s.refused[m] = (s.refused[m] || 0) + 1; continue; }
    if (r.noop) continue;
    s.wrote++;
    const local = CE.applyOps(t, r.out.ops);
    if (canon(local) !== canon(r.t)) { diverge[key] = (diverge[key] || 0) + 1; }
    const v = violations(r.t);
    if (v.length) {
      const rr = rulesOf(v); s.bad[rr] = (s.bad[rr] || 0) + 1;
      const fk = key + ' ' + rr;
      if (!first[fk]) first[fk] = { t, fn, args: g.args, rr };
    }
    // Side effect: an item the call did not name losing or gaining a vendor on its card.
    if (fn === 'commitSetVendorItems' && g.sig === 'review') {
      const added = g.args[1][g.args[1].length - 1];
      const other = t.items.filter(i => i.id !== added).filter(i => JSON.stringify(i.eligible.slice().sort()) !== JSON.stringify((r.t.items.find(x => x.id === i.id).eligible || []).slice().sort()));
      if (other.length) { side.n = (side.n || 0) + 1; if (!side.first) side.first = { t, args: g.args, other: other.map(i => i.id) }; }
      side.tried = (side.tried || 0) + 1;
    }
  }
}
console.log('PART 1 single writes, steps ' + steps + ', bad starts ' + badStart + ', seed ' + SEED);
for (const k of Object.keys(stat)) { const s = stat[k]; console.log((Object.keys(s.bad).length ? 'BREAKS ' : 'holds  ') + k.padEnd(52) + ' tried ' + s.n + ' wrote ' + s.wrote + (Object.keys(s.bad).length ? ' broke ' + JSON.stringify(s.bad) : '') + (Object.keys(s.refused).length ? ' refused ' + JSON.stringify(s.refused) : '')); }
console.log('client copy differs from the server copy after a write: ' + JSON.stringify(diverge));
console.log('review apply touching other cards: ' + (side.n || 0) + ' of ' + (side.tried || 0));

for (const k of Object.keys(first)) {
  const f = first[k];
  const fails = (t, args) => { try { if (violations(t).length) return false; const r = step(t, f.fn, { args }); return !r.noop && rulesOf(violations(r.t)) === f.rr; } catch (e) { return false; } };
  const m = shrink(f.t, f.args, fails), r = step(m.t, f.fn, { args: m.args });
  console.log('\nMINIMAL ' + k + '\n before ' + JSON.stringify(show(m.t), null, 1) + '\n call   ' + f.fn + ' ' + JSON.stringify(m.args) + '\n ops    ' + JSON.stringify(r.out.ops) + '\n after  ' + JSON.stringify(show(r.t).rows) + ' cards ' + JSON.stringify(show(r.t).items) + '\n broken ' + JSON.stringify(violations(r.t)));
}
if (side.first) {
  const f = side.first;
  const fails = (t, args) => { try { if (violations(t).length) return false; const r = step(t, 'commitSetVendorItems', { args }); const added = args[1][args[1].length - 1];
    const v = args[0], on = t.pickRows.filter(p => p.vendor === v).map(p => p.id); if (JSON.stringify(on.concat(added)) !== JSON.stringify(args[1])) return false;
    return t.items.some(i => i.id !== added && i.eligible.length > r.t.items.find(x => x.id === i.id).eligible.length); } catch (e) { return false; } };
  // args follow the tables, so shrink the tables only and rebuild the list
  const added = f.args[1][f.args[1].length - 1], v = f.args[0];
  const re = t => [v, t.pickRows.filter(p => p.vendor === v).map(p => p.id).concat(added)];
  const m = shrink(f.t, [], (t) => fails(t, re(t)));
  const r = step(m.t, 'commitSetVendorItems', { args: re(m.t) });
  console.log('\nMINIMAL review apply\n before ' + JSON.stringify(show(m.t), null, 1) + '\n call ' + JSON.stringify(re(m.t)) + '\n ops ' + JSON.stringify(r.out.ops) + '\n after ' + JSON.stringify(show(r.t)));
}

// Part 2
const walk = {}; let w = 0, resets = 0, t = makeTables(rnd, false), kn = 0;
while (w < WALK) {
  const fn = fns[Math.floor(rnd() * fns.length)], g = G[fn](t, rnd);
  if (!g) { if (++kn > 50) { t = makeTables(rnd, false); kn = 0; } continue; }
  w++; kn = 0;
  let r; try { r = step(t, fn, g); } catch (e) { continue; }
  if (r.noop) continue;
  const v = violations(r.t);
  if (v.length || r.t.items.length > 40 || r.t.items.length < 2 || r.t.vendors.length > 14 || r.t.vendors.length < 2) {
    if (v.length) { const k = fn + (g.sig && fn !== 'commitUpsertItem' ? ' (' + g.sig + ')' : '') + ' ' + rulesOf(v); walk[k] = (walk[k] || 0) + 1; }
    resets++; t = makeTables(rnd, false); continue;
  }
  t = r.t;
}
console.log('\nPART 2 walk, steps ' + w + ', resets ' + resets + ', broke by: ' + JSON.stringify(walk, null, 1));
