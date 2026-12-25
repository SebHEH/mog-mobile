'use strict';
// Real double taps on a phone (390 x 844), 90 ms apart, on every button of the sheet and of its question; and an app switch in a slow save.
//   node _preview/r2_edits/e12_taps.js rprfo .
const H = require('./h.js');
const { run, sleep, ana, inForce, item, count, sheet, phone, calls, go, toasts, shown, BUILD } = H;
const now = T => 'normal ' + item(T).par + ', today ' + inForce(T).replace(/ on \S+/g, '');
const row = async T => (await H.row(T)).replace('Chopsticks CASE · ', '').replace(' − + — []', '');
const start = async (open, today) => { const T = await phone(open); if (today) ana(T).today(5); await count(T); await sleep(3300); T.pre = T.post = 750; return T; };
const mid = async (T, sel) => { const b = await (await T.page.$(sel)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const twice = async (T, sel) => { const [x, y] = await mid(T, sel); await T.page.touchscreen.tap(x, y); await sleep(90); await T.page.touchscreen.tap(x, y); };
const up = T => T.page.evaluate(() => (document.getElementById('modal').style.display === 'block' ? 'question open' : 'no question') + (document.getElementById('qe-backdrop') ? ', sheet open' : '') + (document.getElementById('busy-overlay').classList.contains('open') ? ', saving' : ''));
const saves = (T, at) => T.net.filter(e => e.at >= at && /quick_edit|set_par/.test(e.fn)).length;
run('e12_taps', [
  ...[['#qe-today', 'Just today'], ['#qe-good', 'From now on']].map(([sel, name]) => async (open, say) => {
    const T = await start(open); await sheet(T); await T.page.fill('#qe-par', '3');
    const at = Date.now(); await twice(T, sel); await sleep(400);
    const u = await up(T), n = saves(T, at);
    let end = '';
    if (/question open/.test(u)) { const at2 = Date.now(); await twice(T, '#modal-confirm'); await sleep(80); await H.freeAgain(T); await sleep(200); end = '; the question tapped twice: ' + saves(T, at2) + ' save(s), "' + (await toasts(T, at2)).join('" "') + '" -> ' + now(T); }
    say(n === 0 && /question open/.test(u) && /1 save/.test(end), BUILD + ' ' + name + ' tapped twice', u + ', ' + n + ' save(s) sent unasked' + end);
  }),
  async (open, say) => {
    const T = await start(open, true); await sheet(T);
    const at = Date.now(); await twice(T, '#qe-normal'); await sleep(80); await H.freeAgain(T); await sleep(300);
    say(saves(T, at) === 1 && /today none/.test(now(T)), BUILD + ' Back to normal tapped twice', saves(T, at) + ' save(s), "' + (await toasts(T, at)).join('" "') + '" -> ' + now(T) + ', ' + (await up(T)));
  },
  async (open, say) => {   // the name tapped twice: the sheet opens under the second tap
    const T = await start(open);
    const [x, y] = await mid(T, '.item[data-id="' + H.CHOP + '"] .item-info'); const at = Date.now();
    await T.page.touchscreen.tap(x, y); await sleep(90); await T.page.touchscreen.tap(x, y); await sleep(500);
    say(saves(T, at) === 0, BUILD + ' the item\'s name tapped twice', (await up(T)) + ', ' + saves(T, at) + ' save(s), ' + (await T.page.evaluate(() => { const e = document.getElementById('qe-par'); return e ? 'the box ' + e.value : 'no sheet'; })));
  },
  async (open, say) => {   // a save out for over 3 s, the app put away and back meanwhile: that read is looked at before the save, and lands after "Saved"
    const T = await start(open); T.pre = T.post = 100;
    let from = Infinity;
    T.rule = (fn, b, n) => fn === 'quick_edit' ? { pre: 4300, post: 100 } : (fn === 'snapshot2' && n > from ? { pre: 50, post: 3000 } : null);
    await sheet(T); const at = await go(T, '#qe-today', 3, false);
    await sleep(3700); from = T.n.snapshot2;
    await T.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await H.freeAgain(T); await sleep(200);
    const said = (await toasts(T, at)).pop(), r0 = await row(T);
    await sleep(3000); T.rule = null;
    const r1 = await row(T), s = shown(await sheet(T)), at2 = await go(T, '#qe-today', 4), said2 = (await toasts(T, at2)).pop();
    await sleep(600);
    const s3 = shown(await sheet(T)), at3 = await go(T, '#qe-today', 4);
    say(/3 today/.test(s) && said2 === 'Saved', BUILD + ' an app switch in a 4 s save', '"' + said + '", the row "' + r0 + '", then "' + r1 + '", the sheet "' + s + '" (' + calls(T, at).replace(/, snapshot2, quick_edit.*$/, '') + ') | 4: "' + said2 + '" | the sheet "' + s3 + '", 4: "' + (await toasts(T, at3)).pop() + '" -> ' + now(T));
  }
]);
