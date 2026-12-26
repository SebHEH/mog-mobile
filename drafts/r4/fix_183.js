'use strict';
// Audit #183, tried and not reviewed: "View full order list" starts from the last look (with what waits
// on this phone on top), not from the lists this phone keeps. The same two swaps belong in template/index.html.
//   node fix_183.js <a copy of a build>     changes <copy>/rprfo/index.html
//   node l7.js rprfo <copy>                 #0 and #1 are then ok (they're WRONG on v0.50.0)
const fs = require('fs'), path = require('path');
const page = path.join(process.argv[2], 'rprfo', 'index.html');
let s = fs.readFileSync(page, 'utf8');
const swap = (a, b) => { if (s.split(a).length !== 2) throw new Error('not exactly once: ' + a); s = s.replace(a, () => b); };
swap('    const local = buildRecapLocally_();', '    const local = recapFromLook_() || buildRecapLocally_();');
swap('  async function openRecap() {', `  function recapFromLook_() {
    if (!direct.snap) return null;
    for (const e of pendingSaves_()) applySavedCounts_(sendDay_(e.cycleDate, direct.snap.state.cycleDate), e.items.map(i => ({ vendor: e.vendor, id: i.id, onHand: i.onHand })));
    return recapDataFromInputs_(orderInputsFromSnapshot_(direct.snap));
  }

  async function openRecap() {`);
fs.writeFileSync(page, s);
console.log('changed ' + page);
