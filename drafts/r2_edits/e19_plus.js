'use strict';
// As e18, and in the seconds the box is empty the person taps + once (the count was 7, one more case found): what is on the server at the end?
//   node _preview/r2_edits/e19_plus.js rprfo .
const H = require('./h.js');
const { run, sleep, count, phone, toasts, BUILD } = H;
const box = (T, id) => T.page.evaluate(i => (document.querySelector('.item[data-id="' + i + '"] .step-val') || {}).value, id);
const saved = T => Array.from(T.s.counts).map(([d, m]) => Array.from(m.values()).map(r => r.id + '=' + r.onHand).join(',')).join(' | ') || 'none';
run('e19_plus', [async (open, say) => {
  const T = await phone(open); await count(T); await sleep(3300);
  T.rule = () => ({ how: 'drop', pre: 50 });
  await T.page.fill('.item[data-id="' + H.RAM + '"] .step-val', '7'); await T.page.evaluate(() => document.activeElement.blur());
  await sleep(5000);
  T.rule = null; T.pre = T.post = 750;
  const t0 = Date.now();
  await T.tick();
  await T.page.waitForFunction(i => (document.querySelector('.item[data-id="' + i + '"] .step-val') || {}).value === '', H.RAM, { timeout: 8000 });
  const at = ((Date.now() - t0) / 1000).toFixed(1);
  await sleep(1500);
  const b = await T.page.$('.item[data-id="' + H.RAM + '"] .step-btn[data-step="1"]'), r = await b.boundingBox();
  await T.page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
  await sleep(200); const after = await box(T, H.RAM);
  await sleep(8000); await T.tick(); await sleep(2500);
  say(/=8/.test(saved(T)), BUILD + ' + tapped while the box is empty', 'empty ' + at + ' s after the signal was back; + made it "' + after + '"; at the end the box "' + (await box(T, H.RAM)) + '", the server ' + saved(T) + '; said "' + (await toasts(T, t0)).join('" "') + '"');
}]);
