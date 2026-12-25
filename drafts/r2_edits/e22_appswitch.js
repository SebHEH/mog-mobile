'use strict';
// The app put away and back during a slow save, every call listed (e12 cuts its list), for each button; and the row under a par for today (e10's third case).
//   node _preview/r2_edits/e22_appswitch.js rprfo .
const H = require('./h.js');
const { run, sleep, ana, inForce, item, count, sheet, phone, calls, go, toasts, shown, BUILD } = H;
const now = T => 'normal ' + item(T).par + ', today ' + inForce(T).replace(/ on \S+/g, '');
const row = async T => (await H.row(T)).replace('Chopsticks CASE · ', '').replace(/ − \+ .*$/, '');
const slow = (button, name, n, today, want) => async (open, say) => {
  const T = await phone(open); if (today) ana(T).today(5);
  await count(T); await sleep(3300); T.pre = T.post = 100;
  let from = Infinity;
  T.rule = (fn, b, k) => /quick_edit|set_par/.test(fn) ? { pre: 4300, post: 100 } : (fn === 'snapshot2' && k > from ? { pre: 50, post: 3000 } : null);
  await sheet(T); const at = await go(T, button, n, false);
  await sleep(3700); from = T.n.snapshot2;
  await T.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await H.freeAgain(T); await sleep(200);
  const said = (await toasts(T, at)).pop();
  await sleep(3000); T.rule = null;
  const during = calls(T, at), r1 = await row(T), s = shown(await sheet(T)), at2 = await go(T, '#qe-today', 4), said2 = (await toasts(T, at2)).pop();
  say(s === want && said2 === 'Saved', BUILD + ' ' + name + ', the app put away and back', '"' + said + '" (' + during + '); the row "' + r1 + '", the sheet "' + s + '"; then Just today 4: "' + said2 + '" -> ' + now(T));
};
run('e22_appswitch', [
  slow('#qe-today', 'Just today 3', 3, false, 'Par 3 today · normally 1'),
  slow('#qe-normal', 'Back to normal', null, true, 'Par 1'),
  slow('#qe-good', 'From now on 3', 3, false, 'Par 3'),
  async (open, say) => {
    const T = await phone(open); ana(T).today(5); await count(T); await sleep(3200);
    const r0 = await row(T);
    T.theirs(t => { t.items.find(i => i.id === H.CHOP).par = 8; });
    await T.tick(); await sleep(600); await T.tick(); await sleep(600);
    const r1 = await row(T), s = await sheet(T); await H.cancel(T);
    say(/normally 8/.test(r1), BUILD + ' the normal par changed under a par for today: the row after two looks', '"' + r0 + '" -> "' + r1 + '"; the sheet "' + shown(s) + '"');
  }
]);
