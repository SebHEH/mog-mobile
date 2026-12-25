'use strict';
// The "weren't ordered" message on a phone that wakes, this computer's own counts after a quick edit, and the next vendor after midnight at a person's pace.
//   node _preview/r2_day/k_more.js rprfo .
const D = require('./day.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY, NEXT } = D;
const PC = { width: 1360, height: 900 };
const lateFor = async T => T.page.evaluate(() => {
  const a = window.__toasts, i = a.findIndex(x => /weren.t ordered/.test(x.text));
  if (i < 0) return 'never shown';
  const n = a[i + 1], up = ((a[i].gone && !(n && n.at < a[i].gone) ? a[i].gone : null) || (n && n.at) || performance.now()) - a[i].at;
  return Math.round(up / 100) / 10 + ' s of 9' + (n && n.at < a[i].at + 8900 ? ', then "' + n.text + '"' : '');
});
const asleep = (what, unreachable) => async (open, say) => {
  const T = await D.watch(await open({ phone: true })); await D.count(T); await sleep(400);
  if (unreachable) T.fail = () => 'drop'; else await D.offline(T, true);
  await sleep(200); await D.type(T, RAM, 0); await D.type(T, CHOP, 0); await sleep(4700); await D.blur(T);
  D.close(T); await D.shift(T, 8 * 36e5); T.delay = 400; await D.mark(T);
  if (unreachable) T.fail = null; else await D.offline(T, false);
  await D.wake(T); await sleep(9000); await T.tick(); await sleep(2500);
  const l = await lateFor(T);
  say(/^(8|9)/.test(l), what, '"weren\'t ordered" up ' + l + ' | all {' + (await D.toasts(T)) + '} | store ' + D.allCounts(T));
};
run('k_more', [
  asleep('counted with no signal before midnight, the phone asleep, wakes with signal: "weren\'t ordered" can be read', false),
  asleep('   the same, the phone never knew it was offline', true),
  async (open, say) => {   // a computer: this computer's own counts on the card beside, after a quick edit
    const T = await D.watch(await open(PC)); await D.count(T); await sleep(400);
    await D.sheet(T); await D.save(T, 5, '#qe-today'); await sleep(300);
    await D.type(T, RAM, 0); await D.type(T, CHOP, 0); await sleep(4700); await D.blur(T);
    for (let i = 0; i < 2; i++) { await sleep(3100); await T.tick(); await sleep(400); }
    const c = await D.card(T, ELPIS);
    await T.page.click('.vendor-card[data-vendor="Webstaurant"]'); await sleep(900); await sleep(3100); await T.tick(); await sleep(700);
    const c2 = await D.card(T, ELPIS);
    say(/2 \/ 2/.test(c), 'a computer: after a quick edit, two counts of its own show on the card beside', 'card "' + c + '" | the next vendor opened, a look: "' + c2 + '" | store ' + D.allCounts(T));
  },
  async (open, say) => {   // counting over midnight, back, a vendor counted before midnight to put one number right, the cursor from box to box, two looks, Review, approved
    const T = await D.watch(await open({ phone: true })); D.mult(T, ELPIS, NEXT, 2);
    T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 0 }, { id: CHOP, onHand: 0 }], 'Ana');
    await D.count(T, 'Webstaurant'); await sleep(400);
    D.close(T); await sleep(3100); await T.tick(); await sleep(800);
    await D.back(T); await T.page.waitForSelector('.vendor-card[data-vendor="' + ELPIS + '"]', { state: 'visible' }); await sleep(1500); await D.mark(T);
    await T.page.click('.vendor-card[data-vendor="' + ELPIS + '"]'); await T.page.waitForSelector('#view-count .item .step-val'); await sleep(2000);
    await D.type(T, RAM, 0.5); await sleep(4000); await T.tick(); await sleep(4000); await T.page.click('.item[data-id="' + CHOP + '"] .step-val'); await sleep(2000); await T.tick(); await sleep(1500);
    const r = await D.rows(T);
    await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn'); await sleep(400);
    const rev = (await D.view(T, 'review')).slice(0, 130);
    await T.page.click('#markreview-btn'); await sleep(300); await T.page.click('#modal-confirm'); await sleep(3300);
    await T.tick(); await sleep(1200); await sleep(3000); await T.tick(); await sleep(800);
    const c = await D.card(T, ELPIS);
    say(!/Reviewed/.test(c), 'a vendor counted before midnight put right just after it, at a person\'s pace, approved: Today says 1 / 2, not Reviewed', 'after 14 s ' + r + ' | review "' + rev + '" | Today ' + (await D.hero(T)) + ' "' + c + '" | flags ' + (await D.store(T, 'reviewed')) + ' | store ' + D.allCounts(T) + ' {' + (await D.toasts(T)) + '}');
  }
]);
