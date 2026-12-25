'use strict';
// A count typed with no signal waits in the phone's queue; the signal is back; a quick edit at once on another item, or on the same one.
//   node _preview/r2_edits/e17_queue.js rprfo .
const H = require('./h.js');
const { run, sleep, ana, inForce, item, count, sheet, phone, calls, go, toasts, busyFor, BUILD } = H;
const now = T => 'normal ' + item(T).par + ', today ' + inForce(T).replace(/ on \S+/g, '');
const box = (T, id) => T.page.evaluate(i => (document.querySelector('.item[data-id="' + i + '"] .step-val') || {}).value, id);
const saved = T => Array.from(T.s.counts).map(([d, m]) => Array.from(m.values()).map(r => r.id + '=' + r.onHand).join(',')).join(' | ') || 'none';
const one = (id, title, pressFirst) => async (open, say) => {
  const T = await phone(open); await count(T); await sleep(3300);
  T.rule = () => ({ how: 'drop', pre: 50 });
  await T.page.fill('.item[data-id="' + id + '"] .step-val', '7'); await T.page.evaluate(() => document.activeElement.blur());
  await sleep(5000);
  const queued = await T.page.evaluate(() => Object.keys(localStorage).filter(k => /pending/i.test(k)).map(k => localStorage.getItem(k)).join().slice(0, 160));
  let first = '';
  if (pressFirst) { await sheet(T); const a0 = await go(T, '#qe-today', 3); first = 'no signal: "' + (await toasts(T, a0)).pop() + '"; '; await sleep(300); }
  T.rule = null; T.pre = T.post = 750;
  await sheet(T); const at = await go(T, '#qe-today', 3);
  const said = (await toasts(T, at)).join('" "'), b0 = await box(T, id);
  await sleep(2500); const b1 = await box(T, id);
  T.pre = T.post = 0; await sleep(1500); await T.tick(); await sleep(700); await T.tick(); await sleep(700);
  const b2 = await box(T, id);
  say(b0 === '7' && b1 === '7' && b2 === '7' && saved(T).indexOf(id + '=7') >= 0 && /me 3/.test(inForce(T)), BUILD + ' ' + title,
      first + (queued ? 'queued' : 'NOT queued') + '; "' + said + '" (' + (await busyFor(T, at)) + '), the count "' + b0 + '", 2.5 s later "' + b1 + '", after the looks "' + b2 + '"; the server ' + saved(T) + ', ' + now(T) + ' (' + calls(T, at) + ')');
};
run('e17_queue', [one(H.RAM, 'a queued count on another item'), one(H.CHOP, 'a queued count on the same item'), one(H.RAM, 'a queued count, first pressed with no signal', true)]);
