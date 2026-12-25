'use strict';
// As e18, but the browser itself knows it was offline and says so when it's back (airplane mode off): does the queue go before the look?
// And: what a second tap on "Just today" lands on.
//   node _preview/r2_edits/e20_online_event.js rprfo .
const H = require('./h.js');
const { run, sleep, count, sheet, phone, toasts, BUILD } = H;
const box = (T, id) => T.page.evaluate(i => (document.querySelector('.item[data-id="' + i + '"] .step-val') || {}).value, id);
const saved = T => Array.from(T.s.counts).map(([d, m]) => Array.from(m.values()).map(r => r.id + '=' + r.onHand).join(',')).join(' | ') || 'none';
const back = lead => async (open, say) => {
  const T = await phone(open); await count(T); await sleep(3300);
  await T.ctx.setOffline(true); T.rule = () => ({ how: 'drop', pre: 50 });
  await T.page.fill('.item[data-id="' + H.RAM + '"] .step-val', '7'); await T.page.evaluate(() => document.activeElement.blur());
  await sleep(5000);
  const knew = await T.page.evaluate(() => navigator.onLine);
  T.rule = null; T.pre = T.post = 750;
  const t0 = Date.now(), track = [];
  let last = await box(T, H.RAM), looked = false;
  track.push('"' + last + '"');
  await T.ctx.setOffline(false);
  while (Date.now() - t0 < 14000) {
    if (!looked && Date.now() - t0 >= lead) { looked = true; await T.tick(); }
    const b = await box(T, H.RAM); if (b !== last) { last = b; track.push(((Date.now() - t0) / 1000).toFixed(1) + ' s "' + b + '"'); }
    await sleep(100);
  }
  say(track.length === 1, BUILD + ' the browser knew (onLine ' + knew + '), the next look ' + lead / 1000 + ' s after it is back', 'the count box: ' + track.join(', ') + '; the server ' + saved(T) + '; said "' + (await toasts(T, t0)).join('" "') + '"');
};
run('e20_online_event', [
  back(300), back(5000),
  async (open, say) => {
    const T = await phone(open); await count(T); await sheet(T); await T.page.fill('#qe-par', '3');
    const r = await (await T.page.$('#qe-today')).boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    await T.page.touchscreen.tap(x, y); await sleep(90);
    const under = await T.page.evaluate(([a, b]) => { const e = document.elementFromPoint(a, b); return e ? (e.id || e.className || e.tagName) : 'nothing'; }, [x, y]);
    const open1 = await T.page.evaluate(() => document.getElementById('modal').style.display);
    await T.page.touchscreen.tap(x, y); await sleep(400);
    const open2 = await T.page.evaluate(() => document.getElementById('modal').style.display);
    say(open2 === 'block', BUILD + ' Just today tapped twice', 'after the first tap the question is ' + open1 + ', under the finger: ' + under + '; after the second the question is ' + open2 + ', said "' + (await toasts(T)).join('" "') + '"');
  }
]);
