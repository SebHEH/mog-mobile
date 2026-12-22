// node patch_plus.mjs <clone dir> : after patch_fake.mjs; the fake's delete checks and host.js reviewOps
import fs from 'fs';
function patch(f, pairs) {
  let s = fs.readFileSync(f, 'utf8');
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  for (let [o, n] of pairs) { o = o.replace(/\n/g, nl); n = n.replace(/\n/g, nl); if (s.split(o).length !== 2) throw new Error('not once: ' + o); s = s.replace(o, () => n); }
  fs.writeFileSync(f, s); console.log('patched ' + f);
}
const D = process.argv[2];
patch(D + '/tests/fake_supabase.js', [[`    if (!a) {
      list.splice(i, 1);
`, `    if (!a) {
      // v44: what's left on a vendor or in an area came from someone else.
      if (op.t === 'vendors' && (t.pickRows.some(r => r.vendor === b.name) || t.items.some(it => (it.eligible || []).indexOf(b.name) >= 0))) throw new Error('CONFLICT: vendors ' + b.name + ' has items on it');
      if (op.t === 'areas' && t.pickRows.some(r => r.area === b.name)) throw new Error('CONFLICT: areas ' + b.name + ' has items in it');
      list.splice(i, 1);
`]]);
patch(D + '/template/editor/host.js', [[`    return { ops: out.ops, label: 'Applied a phone change: added "'`,
  `    // Only this item's: the save would also take the vendor off every card with no row on its list.
    return { ops: out.ops.filter(o => (o.after || o.before).id === r.itemId), label: 'Applied a phone change: added "'`]]);
