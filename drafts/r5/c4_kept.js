'use strict';
// Today on screen while Transfer is renamed; Today has the new name. Then another list that has its items as backups is opened, from the copy the phone keeps.
const H = require('./h.js');
const { run, sleep, type, list, back, card, cards, said, saved, rename, ELPIS, RAM, CHOP } = H;
const TR = 'Transfer (Rosslyn)';
const one = (opts, tag) => async (open, say) => {
  const T = await open(opts);
  T.theirs(t => {   // Transfer is the main vendor of all three, Elpis Wholesale their backup
    t.items.forEach(i => { i.primaryVendor = 'Transfer'; i.eligible = ['Transfer', ELPIS]; i.par = 5; });
    t.pickRows = []; let q = 1;
    t.items.forEach((x, i) => x.eligible.forEach(v => t.pickRows.push({ vendor: v, id: x.id, area: 'Expo', shelfOrder: (i + 1) * 10, seq: ++q })));
  });
  await T.start(); await sleep(3500);
  const t0 = Date.now();
  rename(T, TR, 'Transfer'); await T.tick(); await sleep(1200);
  const today = await cards(T);
  await card(T, ELPIS); await sleep(1500); const first = await list(T);
  await sleep(2000); await T.tick(); await sleep(900); const later = await list(T);
  let twice = '';
  if (/42=_/.test(later)) {
    await type(T, CHOP, 1); await sleep(4900);
    if (opts.phone) { await back(T); await sleep(900); }
    await card(T, TR); await sleep(1800); twice = '\n        1 typed for Chopsticks there; the ' + TR + ' list then: ' + await list(T) + '\n        filed: ' + saved(T);
  } else {
    if (opts.phone) { await back(T); await sleep(900); }
    await card(T, TR); await sleep(1800); twice = '\n        the ' + TR + ' list then: ' + await list(T);
  }
  say(/no rows \| BACKUP BOX/.test(first) && first === later, tag + ': Elpis Wholesale opened after Transfer was renamed has its three backups in their box', '\n        Today: ' + today + '\n        opened: ' + first + '\n        a look later: ' + later + twice + '\n        said: ' + await said(T, t0));
};
run('c4_kept', [one({ phone: true }, 'phone'), one({ width: 1360, height: 900 }, 'computer')], 1);
