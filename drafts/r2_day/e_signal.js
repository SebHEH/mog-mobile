'use strict';
// No signal at midnight, signal back later; and no signal in the morning on a phone left open.
//   node _preview/r2_day/e_signal.js rprfo .
const D = require('./day.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY, NEXT } = D;
const toMorning = () => { const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(8, 0, 0, 0); return t - Date.now(); };   // the phone's own clock: 8 AM the next day
const queue = T => D.store(T, 'save_queue').then(q => { const m = q.match(/"cycleDate":"?[0-9a-z-]+"?/g); const v = q.match(/"onHand":[0-9a-z]+/g); return (m || ['empty']).join(',') + ' ' + (v || []).join(','); });
const lateFor = async T => T.page.evaluate(() => {   // how long the "weren't ordered" message was up before something replaced it
  const a = window.__toasts, i = a.findIndex(x => /weren.t ordered/.test(x.text));
  if (i < 0) return 'never shown';
  const n = a[i + 1], up = (a[i].gone || (n && n.at) || performance.now()) - a[i].at;
  return Math.round(up / 100) / 10 + ' s of 9' + (n && !a[i].gone ? ', then "' + n.text + '"' : '');
});
const offlineAtMidnight = (what, days) => async (open, say) => {
  const T = await D.watch(await open({ phone: true })); D.mult(T, ELPIS, NEXT, days); await D.count(T); await sleep(400);
  await D.offline(T, true); await sleep(200);
  await D.type(T, RAM, 0); await D.type(T, CHOP, 0); await sleep(4700); await D.blur(T);
  const q = await queue(T);
  D.close(T); await sleep(500); await D.mark(T);
  await D.offline(T, false); await sleep(2000); await T.tick(); await sleep(9500);
  const l = await lateFor(T);
  say(!/a new day|pars updated/.test(l), what, 'queued ' + q + ' | "weren\'t ordered" up ' + l + ' | all {' + (await D.toasts(T)) + '} | ' + (await D.rows(T)) + ' | store ' + D.allCounts(T));
};
run('e_signal', [
  offlineAtMidnight('counted with no signal before midnight, signal back after, a look 2 s later: "weren\'t ordered" can be read', 1),
  offlineAtMidnight('   the same, the order covers 2 days on the new day', 2),
  async (open, say) => {   // a list left open, the phone asleep; in the morning no signal where it's counted
    const T = await D.watch(await open({ phone: true })); T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 7 }], 'Ana'); await D.count(T); await sleep(400);
    D.close(T); await D.offline(T, true); await D.shift(T, toMorning()); await D.wake(T); await sleep(400);
    await D.type(T, RAM, 0); await D.type(T, CHOP, 0); await sleep(4700); await D.blur(T);
    const q = await queue(T), r0 = await D.rows(T);
    await D.mark(T); await D.offline(T, false); await sleep(2000); await T.tick(); await sleep(1500);
    say(/12-26|=0/.test(D.counts(T, NEXT)), 'a list left open overnight, counted in the morning with no signal: the counts are on the morning\'s day', 'typed ' + r0 + ' | queued ' + q + ' | {' + (await D.toasts(T)) + '} | the list ' + (await D.rows(T)) + ' | store ' + D.allCounts(T));
  },
  async (open, say) => {   // Today left open, the same
    const T = await D.watch(await open({ phone: true })); await T.start(); await sleep(600);
    D.close(T); await D.offline(T, true); await D.shift(T, toMorning()); await D.wake(T); await sleep(400);
    const hero = await D.hero(T);
    await T.page.click('.vendor-card[data-vendor="' + ELPIS + '"]'); await T.page.waitForSelector('#view-count .item .step-val');
    await D.type(T, RAM, 0); await D.type(T, CHOP, 0); await sleep(4700); await D.blur(T);
    const q = await queue(T);
    await D.mark(T); await D.offline(T, false); await sleep(2000); await T.tick(); await sleep(1500);
    say(/=0/.test(D.counts(T, NEXT)), 'Today left open overnight, a list counted in the morning with no signal', 'Today says ' + hero + ' | queued ' + q + ' | {' + (await D.toasts(T)) + '} | the list ' + (await D.rows(T)) + ' | store ' + D.allCounts(T));
  }
]);
