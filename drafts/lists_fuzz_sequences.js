'use strict';
// Part 3: write 1, write 2, then Undo of write 1 (CE.inverseOps, applied by the
//         repo's fake of mog.editor_apply_ops, checked against CE.applyOps too).
// Part 4: two editors: both work from T0; the other one saves first; this one's
//         save then goes the way host.js callTool sends it (straight in, or
//         CONFLICT -> replay -> CE.mergeReplay).
const L = require('./lib.js');
const { CE, serverApply, clone, rng, violations, rulesOf, makeTables, G, shrink, show } = L;
const N = Number(process.argv[2]) || 40000, SEED = Number(process.argv[3]) || 20261222, MODE = process.argv[4] || 'both';
const fns = CE.writes, rnd = rng(SEED + 7);
const ids = t => new Set(violations(t).filter(v => v.rule !== 'E').map(v => v.id));
const srv = (t, ops) => {
  const n = serverApply(t, ops, null, null, null); if (t.ltos) n.ltos = t.ltos;
  if (process.env.CHECK) { const was = ids(t); for (const i of ids(n)) if (!was.has(i)) throw new Error('CONFLICT: items ' + i + ' and its count lists no longer match'); }
  return n;
};
const label = (fn, g) => fn.replace(/^commit/, '') + (g.sig && fn !== 'commitUpsertItem' ? '(' + g.sig + ')' : fn === 'commitUpsertItem' ? '(' + g.sig + ')' : '');

// What the last step did to the item or vendor a violation is about.
function mech(vs, ops) {
  const out = new Set();
  for (const v of vs) {
    const mine = ops.filter(o => !o.shift && !o.rename), did = [];
    if (mine.some(o => o.t === 'items' && o.key === v.id && o.before && o.after)) did.push('card changed');
    if (mine.some(o => o.t === 'items' && o.key === v.id && !o.before)) did.push('item put back');
    if (mine.some(o => o.t === 'pickRows' && (o.after || o.before).id === v.id && !o.before)) did.push('row added');
    if (mine.some(o => o.t === 'pickRows' && (o.after || o.before).id === v.id && !o.after)) did.push('row removed');
    if (mine.some(o => o.t === 'vendors' && !o.after && o.before.name.toLowerCase() === String(v.vendor).toLowerCase())) did.push('vendor deleted');
    if (mine.some(o => o.t === 'areas' && !o.after)) did.push('area deleted');
    if (ops.some(o => o.rename)) did.push('rename');
    out.add(v.rule + ' ' + (v.why === 'inactive item' ? '(inactive) ' : '') + '<- ' + (did.join(' + ') || 'nothing on it'));
  }
  return Array.from(out).sort().join(' ; ');
}

function undoRun(t0, fn1, a1, fn2, a2) {
  if (violations(t0).length) return null;
  const o1 = CE.call(t0, fn1, a1); if (!o1.ops.length) return null;
  const t1 = srv(t0, o1.ops), v1 = violations(t1);
  const o2 = CE.call(t1, fn2, a2); if (!o2.ops.length) return null;
  const t2 = srv(t1, o2.ops); if (violations(t2).length) return null;
  const inv = CE.inverseOps(o1.ops);
  let t3; try { t3 = srv(t2, inv); } catch (e) { return { refused: String(e.message).slice(0, 9) === 'CONFLICT:' ? 'CONFLICT' : 'REJECTED ' + String(e.message).replace(/".*?"/g, 'x').slice(0, 60) }; }
  return { t1, t2, t3, o1, o2, inv, v1, v: violations(t3) };
}
function twoRun(t0, fn1, a1, fn2, a2) {
  if (violations(t0).length) return null;
  const first = CE.call(t0, fn1, a1); if (!first.ops.length) return null;
  if (violations(srv(t0, first.ops)).length) return null;          // its own fault, part 1 has it
  const other = CE.call(t0, fn2, a2); if (!other.ops.length) return null;
  const t1 = srv(t0, other.ops); if (violations(t1).length) return null;
  try { const t2 = srv(t1, first.ops); return { path: 'direct', t1, t2, ops: first.ops, first, other, v: violations(t2) }; } catch (e) {
    if (String(e.message).indexOf('CONFLICT') !== 0) return { refused: 'REJECTED' };
  }
  if (/^commitHq/.test(fn1)) return { refused: 'HQ conflict' };    // mog_hq_apply: nothing saved
  let again; try { again = CE.call(t1, fn1, a1); } catch (e) { return { refused: 'replay throws' }; }
  if (!again.ops.length) return { refused: 'nothing left' };
  const ops = CE.mergeReplay(t0, t1, first.ops, again.ops);
  if (!ops) return { refused: 'both changed it' };
  if (!ops.length) return { refused: 'nothing left' };
  try { const t2 = srv(t1, ops); return { path: 'merge', t1, t2, ops, first, other, v: violations(t2) }; } catch (e) { return { refused: 'second ' + String(e.message).slice(0, 8) }; }
}

function go(title, run, dependent) {
  const seen = {}, refused = {}, firstBy = {}, pairs = {}; let n = 0, ok = 0, bad = 0;
  let guard = 0;
  while (n < N && guard++ < N * 40) {
    const t0 = makeTables(rnd, rnd() < 0.7);
    const f1 = fns[Math.floor(rnd() * fns.length)], g1 = G[f1](t0, rnd); if (!g1) continue;
    let base = t0;
    if (dependent) { try { const o = CE.call(t0, f1, g1.args); if (!o.ops.length) continue; base = srv(t0, o.ops); } catch (e) { continue; } }
    const f2 = fns[Math.floor(rnd() * fns.length)]; let g2; try { g2 = G[f2](base, rnd); } catch (e) { continue; } if (!g2) continue;
    let r; try { r = run(t0, f1, g1.args, f2, g2.args); } catch (e) { continue; }
    if (!r) continue;
    n++;
    if (r.refused) { refused[r.refused] = (refused[r.refused] || 0) + 1; continue; }
    if (!r.v.length) { ok++; continue; }
    bad++;
    const m = (r.path ? r.path + ': ' : '') + (r.v1 && r.v1.length ? '[write 1 had already broken it] ' : '') + mech(r.v, r.inv || r.ops);
    seen[m] = (seen[m] || 0) + 1;
    pairs[m] = pairs[m] || {}; const p = label(f1, g1) + ' | ' + label(f2, g2); pairs[m][p] = (pairs[m][p] || 0) + 1;
    if (!firstBy[m] || (firstBy[m].small === false)) firstBy[m] = { t0, f1, a1: g1.args, f2, a2: g2.args, small: t0.items.length < 5 };
  }
  console.log('\n===== ' + title + ': ' + n + ' sequences, fine ' + ok + ', broken ' + bad + ', refused ' + JSON.stringify(refused));
  for (const m of Object.keys(seen).sort((a, b) => seen[b] - seen[a])) {
    console.log('\n' + seen[m] + ' x ' + m);
    console.log('   ' + Object.entries(pairs[m]).sort((a, b) => b[1] - a[1]).slice(0, 7).map(x => x[0] + ' ' + x[1]).join('\n   '));
    if (m.indexOf(';') >= 0) continue;   // a mix of the single ones
    const f = firstBy[m];
    const same = (t, args) => { try { const r = run(t, f.f1, args[0], f.f2, args[1]); return !!(r && r.v && r.v.length && ((r.path ? r.path + ': ' : '') + (r.v1 && r.v1.length ? '[write 1 had already broken it] ' : '') + mech(r.v, r.inv || r.ops)) === m); } catch (e) { return false; } };
    // shrink works on the tables; the two argument lists are nested, so shrink each in turn
    let s = shrink(f.t0, [], t => same(t, [f.a1, f.a2])), a1 = f.a1, a2 = f.a2;
    for (let k = 0; k < 2; k++) {
      let x = shrink(s.t, a1, (t, a) => same(t, [a, a2])); a1 = x.args; s = x;
      x = shrink(s.t, a2, (t, a) => same(t, [a1, a])); a2 = x.args; s = x;
    }
    const r = run(s.t, f.f1, a1, f.f2, a2), ops = r.inv || r.ops;
    const short = o => o.shift || o.rename ? JSON.stringify(o) : o.t + ' ' + o.key.replace('\u0001', '/') + ' ' + (!o.before ? 'INSERT' : !o.after ? 'DELETE' : 'UPDATE ' + Object.keys(o.after).filter(k => JSON.stringify(o.after[k]) !== JSON.stringify(o.before[k])).map(k => k + ' ' + JSON.stringify(o.before[k]) + '->' + JSON.stringify(o.after[k])).join(', '));
    console.log('   MINIMAL start ' + JSON.stringify(show(s.t)) + '\n     write 1 ' + f.f1 + ' ' + JSON.stringify(a1) + '\n     write 2 ' + f.f2 + ' ' + JSON.stringify(a2) +
      '\n     then ' + (r.inv ? 'undo write 1: ' : 'write 1 lands after write 2 (' + r.path + '): ') + ops.map(short).join(' ; ') +
      '\n     end ' + JSON.stringify({ items: show(r.t3 || r.t2).items, rows: show(r.t3 || r.t2).rows }) + '\n     broken ' + JSON.stringify(r.v));
  }
}
if (MODE !== 'two') go('PART 3 undo the first of two', undoRun, true);
if (MODE !== 'undo') go('PART 4 two editors at once (write 1 is the later save)', twoRun, false);
