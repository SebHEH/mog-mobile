'use strict';
// The review screen over midnight, and Today beside the list on a computer after a quick edit.
//   node _preview/r2_day/h_review_today.js rprfo .
const D = require('./day.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY, NEXT } = D;
const PC = { width: 1360, height: 900 };
const seed = T => T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 0 }, { id: CHOP, onHand: 0 }], 'Ana');
const toReview = async T => { await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn'); await sleep(300); };
const flags = T => D.store(T, 'reviewed');
run('h_review_today', [
  async (open, say) => {   // Review opened before midnight, looks, approved after it
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(400); await toReview(T);
    D.close(T); await D.mark(T); for (let i = 0; i < 2; i++) { await sleep(3100); await T.tick(); await sleep(400); }
    const v = (await D.view(T, 'review')).slice(0, 90);
    await T.page.click('#markreview-btn'); await sleep(300); await T.page.click('#modal-confirm'); await sleep(3300);
    const c0 = await D.card(T), h0 = await D.hero(T); await T.tick(); await sleep(1200);
    const c1 = await D.card(T), h1 = await D.hero(T);
    say(!/Reviewed/.test(c1), 'Review opened before midnight, approved after it: the new day isn\'t marked Reviewed', '"' + v + '" | Today ' + h0 + ' "' + c0 + '" | after a look ' + h1 + ' "' + c1 + '" flags ' + (await flags(T)) + ' {' + (await D.toasts(T)) + '}');
  },
  async (open, say) => {   // Review opened before midnight, pulled down; then Back to count
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(400); await toReview(T);
    D.close(T); await sleep(3200); await D.mark(T);
    await D.pull(T); await sleep(1500);
    const v = (await D.view(T, 'review')).slice(0, 140), t1 = await D.toasts(T);
    await T.page.click('#back-count-btn'); await sleep(900); const r = await D.rows(T);
    await sleep(3000); await T.tick(); await sleep(700);
    say(/new day/.test(t1) && !/0 on hand/.test(v), 'Review opened before midnight, pulled down after it: the new day\'s, and it says so', '"' + v + '" {' + t1 + '} | Back to count ' + r + ' | after a look ' + (await D.rows(T)) + ' {' + (await D.toasts(T)) + '}');
  },
  async (open, say) => {   // Review opened before midnight, Back to count, a look
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(400); await toReview(T);
    D.close(T); await sleep(3200); await T.tick(); await sleep(400); await D.mark(T);
    await T.page.click('#back-count-btn'); await sleep(1200); const r0 = await D.rows(T), t0 = await D.toasts(T);
    await sleep(3000); await T.tick(); await sleep(700);
    say(!/\[0\]/.test(await D.rows(T)), 'Review over midnight, Back to count: the new day\'s after a look', 'at once ' + r0 + ' {' + t0 + '} | after a look ' + (await D.rows(T)) + ' {' + (await D.toasts(T)) + '}');
  },
  async (open, say) => {   // a computer: a quick edit, then another phone counts; then midnight; then the next vendor
    const T = await D.watch(await open(PC)); await D.count(T); await sleep(400);
    const beside = async () => (await D.hero(T)) + ' ' + (await D.card(T, 'Webstaurant'));
    const b0 = await beside();
    await D.sheet(T); await D.save(T, 5, '#qe-today');
    T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 7 }], 'Ana');
    for (let i = 0; i < 2; i++) { await sleep(3100); await T.tick(); await sleep(500); }
    const b1 = await beside();
    D.close(T); await D.mark(T);
    for (let i = 0; i < 2; i++) { await sleep(3100); await T.tick(); await sleep(500); }
    const b2 = await beside(), r2 = await D.rows(T), t2 = await D.toasts(T);
    await T.page.click('.vendor-card[data-vendor="Webstaurant"]'); await sleep(1500);
    const r3 = await D.rows(T);
    say(/1 \/ 1/.test(b1) && /December 26/.test(b2), 'a computer: after a quick edit Today beside the list still follows (another phone\'s count, the new day)', 'before ' + b0 + ' | after Ana\'s count ' + b1 + ' | after midnight ' + b2 + ' | the list ' + r2 + ' {' + t2 + '} | the next vendor ' + r3);
  },
  async (open, say) => {   // a computer without a quick edit: both follow
    const T = await D.watch(await open(PC)); seed(T); await D.count(T); await sleep(400);
    const beside = async () => (await D.hero(T)) + ' ' + (await D.card(T, 'Webstaurant'));
    T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 7 }], 'Ana');
    await sleep(3100); await T.tick(); await sleep(500); const b1 = await beside();
    D.close(T); await D.mark(T); await sleep(3100); await T.tick(); await sleep(900);
    const b2 = await beside(), r2 = await D.rows(T), t2 = await D.toasts(T);
    await T.page.click('.vendor-card[data-vendor="Webstaurant"]'); await sleep(900);
    say(/1 \/ 1/.test(b1) && /December 26/.test(b2) && !/\[7\]/.test(await D.rows(T)), 'a computer without a quick edit: Today beside follows, the list too', 'after Ana\'s count ' + b1 + ' | after midnight ' + b2 + ' | the list ' + r2 + ' {' + t2 + '} | the next vendor ' + (await D.rows(T)));
  }
]);
