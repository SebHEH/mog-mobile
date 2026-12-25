'use strict';
// Midnight with the cursor in a count box. Yesterday's counts are saved. "structural": the vendor's order covers 2 days on the new day, 1 on the old one.
//   node _preview/r2_day/c_cursor.js rprfo .
const D = require('./day.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY, NEXT } = D;
const PC = { width: 1360, height: 900 };
const seed = T => T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 0 }, { id: CHOP, onHand: 0 }], 'Ana');
const looks = async (T, n) => { for (let i = 0; i < n; i++) { await sleep(3100); await T.tick(); await sleep(500); } };
const flow = (what, how, days) => async (open, say) => {
  const T = await D.watch(await open(how)); D.mult(T, ELPIS, NEXT, days); seed(T); await D.count(T); await sleep(400);
  await T.page.click('.item[data-id="' + RAM + '"] .step-val');
  D.close(T); await D.mark(T); await looks(T, 3);
  const f = await D.focused(T), r1 = await D.rows(T), t1 = await D.toasts(T), hero = await D.hero(T), c = await D.card(T);
  // on with the count: the box, the next box (the cursor never leaves the list)
  await D.type(T, RAM, 0); await D.type(T, RAM, 1); await sleep(4600); await looks(T, 1);
  const r2 = await D.rows(T), t2 = await D.toasts(T);
  await T.page.click('#review-btn').catch(() => {}); await sleep(900);
  const rev = (await D.view(T, 'review')).slice(0, 170);
  say(!/42 \[0\]/.test(r1), what, 'cursor in ' + f + ' | after 3 looks ' + r1 + ' {' + t1 + '} | Today beside or behind: ' + hero + ', ' + c + ' | counted on: ' + r2 + ' | Review "' + rev + '" | store ' + D.allCounts(T) + ' {' + t2 + '}');
};
run('c_cursor', [
  flow('a phone, the order covers 2 days on the new day: the list turns to the new day', { phone: true }, 2),
  flow('a computer, the same', PC, 2),
  flow('a phone, the vendor isn\'t ordered on the new day: the list turns to the new day', { phone: true }, 0),
  flow('a phone, the same pars both days', { phone: true }, 1),
  async (open, say) => {   // same pars: the box with the cursor keeps yesterday's number; then the cursor leaves it
    const T = await D.watch(await open({ phone: true })); T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 7 }, { id: CHOP, onHand: 0 }], 'Ana'); await D.count(T); await sleep(400);
    await T.page.click('.item[data-id="' + RAM + '"] .step-val');
    D.close(T); await D.mark(T); await looks(T, 1); const r1 = await D.rows(T);
    await D.blur(T); await sleep(200); const r2 = await D.rows(T); await looks(T, 1); const r3 = await D.rows(T);
    say(!/\[7\]/.test(r3), 'same pars: the box with the cursor, once the cursor has left', 'cursor in: ' + r1 + ' | left: ' + r2 + ' | a look later: ' + r3 + ' {' + (await D.toasts(T)) + '} | store ' + D.allCounts(T));
  }
]);
