'use strict';
// Odd numbers and odd pairs, one person after another on one item: what the sheet offers, what is said, what is saved, what the row shows.
//   node _preview/r2_edits/e8_values.js rprfo .
const H = require('./h.js');
const { run, sleep, ana, inForce, item, count, sheet, phone, calls, go, toasts, shown, BUILD } = H;
const now = T => 'normal ' + item(T).par + ', today ' + inForce(T).replace(/ on \S+/g, '');
const row = async T => (await H.row(T)).replace('Chopsticks CASE · ', '').replace(' − + — []', '');
const NAME = { '#qe-today': 'Just today', '#qe-good': 'From now on', '#qe-normal': 'Back to normal' };
// steps: [button, number typed (undefined: left as it is), the state expected, what happens before the sheet opens, what happens while it is open]
const chain = (title, setup, steps) => async (open, say) => {
  const T = await phone(open);
  if (setup) setup(T);
  await count(T);
  const out = []; let ok = true;
  for (const [button, n, want, before, meanwhile] of steps) {
    if (before) { before(T); await sleep(3100); await T.tick(); await sleep(400); }
    const s = await sheet(T), box = s.par;
    if (meanwhile) meanwhile(T);
    const at = await go(T, button, n === undefined ? null : n), said = (await toasts(T, at)).pop() || await T.page.evaluate(() => (document.getElementById('qe-err') || {}).textContent || 'nothing');
    const got = now(T), good = said === 'Saved' && got === want;
    if (!good) ok = false;
    out.push((good ? '' : '** ') + 'sheet "' + shown(s) + '" box ' + box + ' | ' + NAME[button] + ' ' + (n === undefined ? '(as it is)' : n) + ': "' + said + '" -> ' + got + ', the row "' + (await row(T)) + '"' + (good ? '' : ' (wanted ' + want + ')'));
    if (await T.page.$('#qe-cancel')) await H.cancel(T);
  }
  say(ok, BUILD + ' ' + title, '\n         ' + out.join('\n         '));
};
const noPar = T => T.theirs(t => { t.items.find(i => i.id === H.CHOP).par = null; });
const T0 = '#qe-today', G = '#qe-good', B = '#qe-normal';
run('e8_values', [
  chain('decimals', null, [[T0, 2.5, 'normal 1, today me 2.5'], [T0, 0.1, 'normal 1, today me 0.1'], [G, 0.1, 'normal 0.1, today none'], [T0, 1.3333, 'normal 0.1, today me 1.3333'], [T0, 1.4, 'normal 0.1, today me 1.4'], [B, undefined, 'normal 0.1, today none']]),
  chain('0', null, [[T0, 0, 'normal 1, today me 0'], [T0, 2, 'normal 1, today me 2'], [T0, 0, 'normal 1, today me 0'], [G, 0, 'normal 0, today none'], [T0, 0, 'normal 0, today none'], [G, 4, 'normal 4, today none']]),
  chain('no par', noPar, [[T0, 2, 'normal null, today me 2'], [B, undefined, 'normal null, today none'], [G, 0, 'normal 0, today none'], [G, 3, 'normal 3, today none', noPar]]),
  chain('the number it has', null, [[T0, undefined, 'normal 1, today none'], [G, undefined, 'normal 1, today none'], [T0, 3, 'normal 1, today me 3'], [T0, undefined, 'normal 1, today me 3'], [T0, 1, 'normal 1, today none']]),
  chain('from now on while a par for today is on', null, [[T0, 5, 'normal 1, today me 5'], [G, 1, 'normal 1, today none'], [T0, 5, 'normal 1, today me 5'], [G, 5, 'normal 5, today none'], [T0, 7, 'normal 5, today me 7'], [G, 9, 'normal 9, today none']]),
  chain('both the same number', null, [[T0, 3, 'normal 1, today me 3', null, T => ana(T).today(3)], [T0, 4, 'normal 4, today none', null, T => ana(T).good(4)], [G, 6, 'normal 6, today none', null, T => ana(T).today(6)]]),
  chain('both the same number, for good', null, [[G, 3, 'normal 3, today none', null, T => ana(T).good(3)]]),
  chain('someone else already went back to normal', T => ana(T).today(5), [[B, undefined, 'normal 1, today none', null, T => ana(T).clear()]])
]);
