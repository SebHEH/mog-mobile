'use strict';
// Counts typed with no signal, then the signal is back and the 10-second look is the first call through (no quick edit at all).
// The looks run by themselves here, every 10 s, as on a real phone; every answer 1.5 s.
//   node _preview/r2_edits/e18_back_online.js rprfo .
const H = require('./h.js');
const { run, sleep, item, count, sheet, phone, calls, go, toasts, BUILD } = H;
const box = (T, id) => T.page.evaluate(i => (document.querySelector('.item[data-id="' + i + '"] .step-val') || {}).value, id);
const saved = T => Array.from(T.s.counts).map(([d, m]) => Array.from(m.values()).map(r => r.id + '=' + r.onHand).join(',')).join(' | ') || 'none';
const one = edit => async (open, say) => {
  const T = await phone(open); await count(T); await sleep(3300);
  T.rule = () => ({ how: 'drop', pre: 50 });
  await T.page.fill('.item[data-id="' + H.RAM + '"] .step-val', '7'); await T.page.evaluate(() => document.activeElement.blur());
  await sleep(5000);
  T.rule = null; T.pre = T.post = 750;
  const t0 = Date.now(), track = [];
  let last = await box(T, H.RAM), stop = false;
  track.push('0.0 s "' + last + '"');
  const looks = (async () => { while (!stop) { await T.tick().catch(() => {}); for (let i = 0; i < 100 && !stop; i++) await sleep(100); } })();
  if (edit) { await sleep(300); await sheet(T); go(T, '#qe-today', 3).catch(() => {}); }
  while (Date.now() - t0 < 24000) { const b = await box(T, H.RAM); if (b !== last) { last = b; track.push(((Date.now() - t0) / 1000).toFixed(1) + ' s "' + b + '"'); } await sleep(100); }
  stop = true; await looks;
  say(track.length === 1, BUILD + (edit ? ' a quick edit right after the signal is back' : ' the signal is back, nobody presses anything'), 'the count box: ' + track.join(', ') + '; the server ' + saved(T) + '; said "' + (await toasts(T, t0)).join('" "') + '"');
};
run('e18_back_online', [one(false), one(true)]);
