'use strict';
// Midnight with the cursor in a count box, two more: the vendor isn't ordered on the new day (what the list says then), and a count half typed in the box when the list is drawn again.
//   node _preview/r2_day/n_cursor2.js rprfo .
const D = require('./day.js');
const { run, sleep, CHOP, RAM, ELPIS, DAY, NEXT } = D;
const seed = T => T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 0 }, { id: CHOP, onHand: 0 }], 'Ana');
const looks = async (T, n) => { for (let i = 0; i < n; i++) { await sleep(3100); await T.tick(); await sleep(500); } };
run('n_cursor2', [
  async (open, say) => {
    const T = await D.watch(await open({ phone: true })); D.mult(T, ELPIS, NEXT, 0); seed(T); await D.count(T); await sleep(400);
    await T.page.click('.item[data-id="' + RAM + '"] .step-val'); D.close(T); await D.mark(T); await looks(T, 3);
    const v = (await D.view(T, 'count')).slice(0, 200);
    say(!/42 \[0\]/.test(await D.rows(T)), 'not ordered on the new day, the cursor in a box, three looks', 'rows "' + (await D.rows(T)) + '" | "' + v + '" {' + (await D.toasts(T)) + '}');
  },
  async (open, say) => {   // typed after midnight in one box, the cursor in it, when the look comes
    const T = await D.watch(await open({ phone: true })); D.mult(T, ELPIS, NEXT, 2); seed(T); await D.count(T); await sleep(400);
    D.close(T); await D.mark(T); await sleep(3100);
    await T.page.click('.item[data-id="' + RAM + '"] .step-val'); await T.page.keyboard.press('Control+A'); await T.page.keyboard.type('4'); await sleep(200);
    await T.tick(); await sleep(700);
    const r1 = await D.rows(T), f1 = await D.focused(T);
    await T.page.keyboard.type('5'); await sleep(200); const r2 = await D.rows(T); await sleep(4600); await D.blur(T); await looks(T, 1);
    say(/42 \[\]/.test(r1), 'a count half typed ("4", then "5") when the look brings the new day', 'after the look ' + r1 + ', cursor in ' + f1 + ' | after the next key ' + r2 + ' | at last ' + (await D.rows(T)) + ' | store ' + D.allCounts(T) + ' {' + (await D.toasts(T)) + '}');
  }
]);
