'use strict';
// A look at the server at each moment of a quick edit, with Ana's change in it; the app put away and back; a count that saves itself meanwhile.
//   node _preview/r2_edits/e11_looks.js rprfo .
const H = require('./h.js');
const { run, sleep, ana, inForce, item, count, sheet, phone, calls, go, toasts, shown, BUILD } = H;
const now = T => 'normal ' + item(T).par + ', today ' + inForce(T).replace(/ on \S+/g, '');
const row = async (T, id) => (await H.row(T, id)).replace(/^.*?CASE · /, '').replace(' − + —', '');
const start = async open => { const T = await phone(open); await count(T); await sleep(3300); return T; };
const ask = async (T, n) => { await T.page.fill('#qe-par', String(n)); await T.page.click('#qe-today'); await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block'); };
const yes = async T => { const at = Date.now(); await T.page.click('#modal-confirm'); return at; };
const settle = async T => { await sleep(80); await H.freeAgain(T); await sleep(150); };
const back = T => T.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const saved = T => T.sb.stores && Array.from(T.s.counts || []).map(([d, m]) => Array.from(m.entries()).map(([k, v]) => String(k).split('\u0001').pop() + '=' + v.onHand).join(',')).join('; ') || 'none';
// where: at which moment Ana sets 7 and a look goes out
const look = where => async (open, say) => {
  const T = await start(open); T.pre = T.post = 500;
  const hers = async () => { ana(T).today(7); await T.tick(); };
  if (where === 'before the sheet opens') { await hers(); await sleep(100); }
  if (where === 'before the sheet opens, back before it') { await hers(); await sleep(1300); }
  const s = await sheet(T);
  if (where === 'sheet open') await hers();
  await sleep(1300);
  await T.page.fill('#qe-par', '3'); await T.page.click('#qe-today');
  await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block');
  if (where === 'question open') await hers();
  await sleep(300);
  const at = await yes(T);
  if (where === 'read on its way') { await sleep(200); await hers(); }
  if (where === 'save on its way') { await sleep(1300); await hers(); }
  await settle(T);
  if (where === 'after the answer') await hers();
  const said = (await toasts(T, at)).pop(), after = now(T);
  await sleep(1300); T.pre = T.post = 0; await sleep(3000); await T.tick(); await sleep(400);
  const r = await row(T), s2 = shown(await sheet(T));
  const same = r.replace(' []', '') === s2;
  const over = said === 'Saved' && /me 3/.test(after) && shown(s) === 'Par 1' && !/save on its way|after the answer/.test(where) && T.net.length > 0;
  say(same && !over, BUILD + ' Ana 7 and a look, ' + where, 'the sheet "' + shown(s) + '", "' + said + '" -> ' + after + '; later the row "' + r + '", the sheet "' + s2 + '"');
};
run('e11_looks', [
  look('before the sheet opens'), look('before the sheet opens, back before it'), look('sheet open'), look('question open'), look('read on its way'), look('save on its way'), look('after the answer'),
  async (open, say) => {   // the cursor stands in a count box: the row keeps its par, the sheet has the new one
    const T = await start(open);
    ana(T).today(7);
    await T.page.focus('.item[data-id="' + H.RAM + '"] .step-val');
    await T.tick(); await sleep(500); await T.tick(); await sleep(500);
    const r = await row(T), s = await sheet(T), at = await go(T, '#qe-today', 3);
    say(/Par 7/.test(shown(s)) && /me 3/.test(inForce(T)), BUILD + ' the cursor in a count box', 'the row "' + r + '", the sheet "' + shown(s) + '", "' + (await toasts(T, at)).pop() + '" -> ' + now(T) + ', the row "' + (await row(T)) + '"');
  },
  async (open, say) => {   // the app put away and back while the save is out: its read is looked at before the save, and lands after it
    const T = await start(open); T.pre = T.post = 200;
    await sheet(T); await ask(T, 3);
    let n0 = null;
    T.rule = (fn, b, n) => fn === 'quick_edit' ? { pre: 900, post: 100 } : (fn === 'snapshot2' && n0 !== null && n > n0 ? { pre: 50, post: 2600 } : null);
    const at = await yes(T); await sleep(600);
    n0 = T.n.snapshot2; await back(T); await settle(T);
    const said = (await toasts(T, at)).pop(), r0 = await row(T);
    await sleep(2300);
    const r1 = await row(T), s = shown(await sheet(T));
    const at2 = await go(T, '#qe-today', 4), said2 = (await toasts(T, at2)).pop();
    say(r0 === r1 && /3 today/.test(s), BUILD + ' the app put away and back during the save', '"' + said + '", the row "' + r0 + '", 2 s later "' + r1 + '", the sheet "' + s + '" (' + calls(T, at) + ') | then 4: "' + said2 + '" -> ' + now(T));
  },
  ...[['the count saves itself first', { pre: 100, post: 100 }], ['its answer comes back first', { pre: 100, post: 3000 }]].map(([title, slow]) => async (open, say) => {   // a count typed, then a quick edit on another item: the count saves itself meanwhile (4 s after typing)
    const T = await start(open);
    T.pre = T.post = 750;
    await T.page.fill('.item[data-id="' + H.RAM + '"] .step-val', '7');
    const t0 = Date.now();
    T.rule = fn => (fn === 'quick_edit' ? (slow.post > 1000 ? { pre: 100, post: 3000 } : null) : fn === 'save_counts2' && slow.post > 1000 ? { pre: 50, post: 50 } : null);
    await sheet(T); await ask(T, 3);
    await sleep(Math.max(0, 2000 - (Date.now() - t0)));
    const at = await yes(T); await settle(T);
    const typed = await row(T, H.RAM);
    await sleep(1500);
    const typed2 = await row(T, H.RAM);
    T.rule = null; T.pre = T.post = 0; await sleep(2500); await T.tick(); await sleep(500);
    say(/\[7\]/.test(typed) && /\[7\]/.test(typed2), BUILD + ' a count typed 2 s before the press, ' + title, '"' + (await toasts(T, at)).join('" "') + '", the count "' + typed + '", then "' + typed2 + '", after the next look "' + (await row(T, H.RAM)) + '"; the server ' + saved(T) + ' (' + calls(T, t0) + ')');
  })
]);
