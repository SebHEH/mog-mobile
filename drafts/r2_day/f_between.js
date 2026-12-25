'use strict';
// The day changing between two steps: the next vendor and its approval, the look and the save, the read and "Just today", two days in a row.
//   node _preview/r2_day/f_between.js rprfo .
const D = require('./day.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY, NEXT } = D;
const seed = T => {
  T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 0 }, { id: CHOP, onHand: 0 }], 'Ana');
  T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 0 }], 'Ana');
};
const open2 = async (T, v) => { await T.page.click('.vendor-card[data-vendor="' + v + '"]'); await T.page.waitForSelector('#view-count .item .step-val'); };
const toToday = async T => { await D.back(T); await T.page.waitForSelector('.vendor-card[data-vendor="' + ELPIS + '"]', { state: 'visible' }); await sleep(1800); };
run('f_between', [
  async (open, say) => {   // counting over midnight on one vendor, back, the next vendor (counted before midnight): one count changed, Review, approved
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T, 'Webstaurant'); await sleep(400);
    D.close(T); await sleep(3100); await T.tick(); await sleep(800);
    await toToday(T); await D.mark(T);
    await open2(T, ELPIS); await sleep(300); const r0 = await D.rows(T);
    await D.type(T, RAM, 0.5); await D.blur(T);
    await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn'); await sleep(300);
    const rev = (await D.view(T, 'review')).slice(0, 130);
    await sleep(3000); await T.tick(); await sleep(600);
    await T.page.click('#markreview-btn'); await sleep(300); await T.page.click('#modal-confirm'); await sleep(3300);
    await T.tick(); await sleep(1500);
    const c = await D.card(T, ELPIS), f = await D.store(T, 'reviewed');
    say(!/Reviewed/.test(c), 'the next vendor right after midnight, one count typed, approved: Today doesn\'t say Reviewed with one of two counted', 'list ' + r0 + ' | review "' + rev + '" | Today ' + (await D.hero(T)) + ' card "' + c + '" flags ' + f + ' | store ' + D.allCounts(T) + ' {' + (await D.toasts(T)) + '}');
  },
  async (open, say) => {   // the same, on the review screen: looks, then a pull down, then the copied email
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T, 'Webstaurant'); await sleep(400);
    D.close(T); await sleep(3100); await T.tick(); await sleep(800);
    await toToday(T); await D.mark(T);
    await open2(T, ELPIS); await sleep(300);
    await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn'); await sleep(300);
    for (let i = 0; i < 2; i++) { await sleep(3100); await T.tick(); await sleep(500); }
    const v1 = (await D.view(T, 'review')).slice(0, 110);
    await D.pull(T); await sleep(1500);
    const v2 = (await D.view(T, 'review')).slice(0, 110);
    say(!/0 on hand/.test(v2), 'the next vendor right after midnight, on its review: a pull down shows the new day\'s', 'after 2 looks "' + v1 + '" | pulled "' + v2 + '" | store ' + D.allCounts(T) + ' {' + (await D.toasts(T)) + '}');
  },
  async (open, say) => {   // the close lands between the last look and the autosave (up to 3 s): where do the counts go, what is said
    const T = await D.watch(await open({ phone: true })); await D.count(T); await sleep(400);
    await D.mark(T);
    await D.type(T, RAM, 0); await D.type(T, CHOP, 0); await D.blur(T);
    await sleep(2700); await T.tick(); await sleep(400);
    D.close(T); await sleep(1800);
    const r1 = await D.rows(T), t1 = await D.toasts(T);
    await sleep(3100); await T.tick(); await sleep(900);
    const r2 = await D.rows(T), t2 = await D.toasts(T);
    say(/=0/.test(D.counts(T, NEXT)) || /ordered|order/.test(t2), 'the close lands between a look and the autosave: the counts are kept, or something is said', 'after the autosave ' + r1 + ' {' + t1 + '} | a look later ' + r2 + ' {' + t2 + '} | store ' + D.allCounts(T));
  },
  async (open, say) => {   // the close lands between the sheet's read and the save itself: the server refuses it
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(3300);
    await D.sheet(T); await D.press(T, 5, '#qe-today'); await D.mark(T);
    T.late = fn => (fn === 'mog_snapshot2' ? 900 : 0);
    const n0 = T.calls.length;
    await T.page.click('#modal-confirm'); await sleep(450); D.close(T); await sleep(300); await D.idle(T); await sleep(2600);
    T.late = null;
    const t1 = await D.toasts(T), r1 = await D.rows(T), calls = T.calls.slice(n0).join(',');
    await D.mark(T); const s = await D.sheet(T); await D.save(T, 5, '#qe-today');
    const t2 = await D.toasts(T);
    say(/new day/.test(t1) && /Saved/.test(t2) && !/12-25/.test(D.inForce(T)), 'the close lands between the sheet\'s read and the save: refused once, then in', '{' + t1 + '} ' + r1 + ' calls ' + calls + ' | again "' + s.all.slice(0, 40) + '" {' + t2 + '} in force ' + D.inForce(T));
  },
  async (open, say) => {   // two nights on one open list, with looks, then without
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(400);
    await D.mark(T);
    D.close(T); await sleep(3100); await T.tick(); await sleep(700); const a = await D.toasts(T);
    await D.sheet(T); await D.save(T, 5, '#qe-today'); const b = await D.toasts(T), f1 = D.inForce(T);
    await sleep(2600); await D.mark(T);
    D.close(T); await sleep(3100); await T.tick(); await sleep(700); const c = await D.toasts(T), r = await D.rows(T);
    await D.sheet(T); await D.save(T, 6, '#qe-today'); const f2 = D.inForce(T);
    await sleep(2600); await D.mark(T);
    D.close(T); D.close(T); await sleep(3100);                          // two more nights, the phone asleep
    await D.sheet(T); await D.save(T, 7, '#qe-today'); await sleep(900); const d = await D.toasts(T);
    await D.sheet(T); await D.save(T, 7, '#qe-today'); const f3 = D.inForce(T);
    say((a.match(/new day/g) || []).length === 1 && (c.match(/new day/g) || []).length === 1 && /5 on/.test(f1) && /6 on/.test(f2) && /7 on/.test(f3), 'two nights in a row: said once each, and each edit is on its own day', '1: {' + a + '} ' + f1 + ' {' + b + '} | 2: {' + c + '} ' + r + ' ' + f2 + ' | two more at once: {' + d + '} ' + f3);
  }
]);
