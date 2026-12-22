// node patch_fake.mjs <clone dir> : the guard in tests/fake_supabase.js, line endings kept.
import fs from 'fs';
const f = process.argv[2] + '/tests/fake_supabase.js';
let s = fs.readFileSync(f, 'utf8');
const nl = s.includes('\r\n') ? '\r\n' : '\n';
const rep = (o, n) => { o = o.replace(/\n/g, nl); n = n.replace(/\n/g, nl); if (s.split(o).length !== 2) throw new Error('not once: ' + o); s = s.replace(o, () => n); };
rep(`function editorApplyOps1(tables, ops, placeIds) {
  const t = clone(tables);
`, `function editorApplyOps1(tables, ops, placeIds) {
  const t = clone(tables);
  // v44 (mog.pick_rows_astray): rows on a vendor the item doesn't list, or of an inactive item.
  const astray = () => t.pickRows.filter(r => { const it = t.items.find(x => x.id === r.id);
    return it.active !== true || (it.primaryVendor !== r.vendor && (it.eligible || []).indexOf(r.vendor) < 0); });
  const old = new Set(astray().map(r => r.id));
`);
rep(`Object.assign({}, clone(a), op.t === 'items' || op.t === 'pickRows' ? { seq: keep } : {});
    }
  }
  return checkCatalogTables(t);
`, `Object.assign({}, clone(a), op.t === 'items' || op.t === 'pickRows' ? { seq: keep } : {});
    }
  }
  const bad = astray().find(r => !old.has(r.id));
  if (bad) throw new Error('CONFLICT: pickRows ' + editorIdent('pickRows', bad) + ' is not on the item any more');
  return checkCatalogTables(t);
`);
fs.writeFileSync(f, s);
console.log('patched ' + f);
