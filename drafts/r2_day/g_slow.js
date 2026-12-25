'use strict';
// A slow signal around the refusal, the sheet opened while a look is out, a vendor not ordered on the new day, and Spanish.
//   node _preview/r2_day/g_slow.js rprfo .
const D = require('./day.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY, NEXT } = D;
const seed = T => T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 0 }, { id: CHOP, onHand: 0 }], 'Ana');
const where = T => T.page.evaluate(() => ['today', 'count', 'review'].filter(v => { const e = document.getElementById('view-' + v); return e && e.offsetParent; }).join('+'));
run('g_slow', [
  async (open, say) => {   // refused, and the person goes back to Today and into the next vendor before the list has been read again
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(400);
    D.close(T); await sleep(3200);
    await D.sheet(T); await D.press(T, 5, '#qe-today'); T.delay = 2500; await D.mark(T);
    await T.page.click('#modal-confirm'); await sleep(2700); await D.idle(T); await sleep(200);
    const t0 = await D.toasts(T);
    await D.back(T); await sleep(1200); const w = await where(T); await sleep(1600);
    const t1 = await D.toasts(T), w1 = await where(T);
    say((t1.match(/Try again/g) || []).length === 1, 'refused, then Back at once (a slow signal): the message isn\'t said again on Today', 'refused {' + t0 + '} | on ' + w + ', then ' + w1 + ' {' + t1 + '}');
  },
  async (open, say) => {   // refused, and pressed again before the list has been read again
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(400);
    D.close(T); await sleep(3200);
    T.delay = 2500;
    await D.sheet(T); await D.press(T, 5, '#qe-today'); await D.mark(T);
    await T.page.click('#modal-confirm'); await sleep(2700); await D.idle(T);
    await sleep(500); const s = await D.sheet(T); await D.press(T, 5, '#qe-today'); await T.page.click('#modal-confirm'); await sleep(300); await D.idle(T); await sleep(300);
    const t1 = await D.toasts(T), f1 = D.inForce(T);
    await sleep(3200); await D.sheet(T); await D.press(T, 5, '#qe-today'); await T.page.click('#modal-confirm'); await sleep(300); await D.idle(T); await sleep(300);
    say(/me 5/.test(f1), 'refused, then again half a second later (a slow signal, 2.5 s a read): the second try goes through', '{' + t1 + '} in force ' + f1 + ' | a third try {' + (await D.toasts(T)) + '} ' + D.inForce(T));
  },
  async (open, say) => {   // the phone wakes on a list, an item's name is tapped while the look is out
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(400);
    D.close(T); await D.shift(T, 8 * 36e5); T.delay = 1500; await D.mark(T);
    await D.wake(T); await sleep(300);
    const s = await D.sheet(T); await T.page.fill('#qe-par', '5'); await sleep(1600);
    const seen = await T.page.evaluate(() => { const e = document.getElementById('toast'), r = e.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { shown: e.classList.contains('show'), text: e.textContent, onTop: !!(top && (top === e || e.contains(top))), over: top ? (top.id || top.className) : '' }; });
    const t0 = await D.toasts(T), r = await D.rows(T);
    await T.page.click('#qe-today'); await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block'); await T.page.click('#modal-confirm'); await sleep(300); await D.idle(T); await sleep(400);
    say(seen.onTop || !seen.shown, 'the look lands while the sheet is open: its "a new day" can be read', 'message ' + JSON.stringify(seen) + ' {' + t0 + '} rows under the sheet ' + r + ' | "Just today" 5 {' + (await D.toasts(T)) + '} in force ' + D.inForce(T));
  },
  async (open, say) => {   // the vendor isn't ordered on the new day: refused, "Try again"
    const T = await D.watch(await open({ phone: true })); D.mult(T, ELPIS, NEXT, 0); seed(T); await D.count(T); await sleep(400);
    D.close(T); await sleep(3200); await D.mark(T);
    await D.sheet(T); await D.save(T, 5, '#qe-today'); await sleep(700);
    const t1 = await D.toasts(T), v = (await D.view(T, 'count')).slice(0, 170);
    let again = '';
    try { await D.sheet(T); await D.save(T, 5, '#qe-today'); again = (await D.toasts(T)) + ' in force ' + D.inForce(T) + ' | ' + (await D.view(T, 'count')).slice(0, 170); } catch (e) { again = 'no sheet: ' + String(e.message).split('\n')[0].slice(0, 90); }
    say(true, 'INFO a vendor not ordered on the new day: refused, then', '{' + t1 + '} "' + v + '" | again: ' + again);
  },
  async (open, say) => {   // Spanish
    const T = await D.watch(await open({ phone: true })); D.mult(T, ELPIS, D.plus(NEXT, 1), 2); seed(T); await T.start(); await sleep(400);
    await T.page.click('#lang-btn'); await sleep(500);
    await T.page.click('.vendor-card[data-vendor="' + ELPIS + '"]'); await T.page.waitForSelector('#view-count .item .step-val'); await sleep(400);
    await D.mark(T); D.close(T); await sleep(3100); await T.tick(); await sleep(700); const a = await D.toasts(T);
    await sleep(2600); await D.mark(T); D.close(T); await sleep(3100); await T.tick(); await sleep(700); const b = await D.toasts(T);
    await sleep(2600); await D.mark(T); D.close(T); await sleep(3200);
    await D.sheet(T); await D.save(T, 5, '#qe-today'); await sleep(500); const c = await D.toasts(T);
    await D.sheet(T); await D.save(T, 5, '#qe-today'); const d = await D.toasts(T);
    say(!/new day|Try again|Updated|Saved|pars/.test(a + b + c + d), 'Spanish: every message', 'look {' + a + '} | with other pars {' + b + '} | refused {' + c + '} | again {' + d + '}');
  }
]);
