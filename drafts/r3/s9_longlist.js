'use strict';
// A long list on a phone, scrolled: what a change from elsewhere does to the place, the row under the finger, the cursor. And the pill beside an open list.
const X = require('./x.js');
const { sleep, ELPIS, WEB, CHOP, RAM, NAPKINS, DAY, NEXT } = X;
const id = k => 'ITEM-' + (3000 + k);
const lng = T => T.theirs(t => {
  const areas = ['Lobby Cabinets', 'Expo', 'Lobby Cabinets', 'Expo']; let seq = 2000;
  for (let k = 1; k <= 44; k++) {
    t.items.push({ id: id(k), name: 'Long item ' + String(k).padStart(2, '0'), primaryVendor: ELPIS, pack: 'CASE', par: 4, active: true, useMult: true, notes: '', sku: '', category: '', eligible: k % 6 === 0 ? [ELPIS, WEB] : [ELPIS], seq: ++seq });
    t.pickRows.push({ vendor: ELPIS, id: id(k), area: areas[k % 4], shelfOrder: k * 10, seq: ++seq });
    if (k % 6 === 0) t.pickRows.push({ vendor: WEB, id: id(k), area: areas[k % 4], shelfOrder: k * 10, seq: ++seq });
  }
});
// The row in the middle of the screen, and where its top is.
const mid = T => T.page.evaluate(() => { const r = Array.from(document.querySelectorAll('#view-count .item[data-id]')).map(e => [e.dataset.id.slice(-2), Math.round(e.getBoundingClientRect().top)]).find(x => x[1] > 380); return r ? r[0] + '@' + r[1] : 'none'; });
const cur = T => T.page.evaluate(() => { const a = document.activeElement; return a && a.classList.contains('step-val') ? a.closest('.item').dataset.id.slice(-2) : 'no cursor'; });
const look = async T => { await sleep(3100); await X.tick(T, 800); };
X.run('s9 a long list', [
  async (open, ck, log) => {   // 0: scrolled, no cursor: par, added, removed, renamed
    const T = await X.begin(open, { before: lng }); await X.openList(T);
    await X.scroll(T, 1500); const a = await mid(T);
    X.editItem(T, id(5), { par: 9 }); await look(T); const b = await mid(T);
    X.rename(T, 'Elpis Foods'); await look(T); const c = await mid(T);
    X.other(T, 'Ana').count(WEB, id(12), 2); await look(T); const d = await mid(T);
    ck(a === b && b === c, 'the row in the middle stays (par, rename)', 'before ' + a + ', a par changed ' + b + ', renamed ' + c + ', an item above counted at Webstaurant ' + d);
  },
  async (open, ck, log) => {   // 1: scrolled, the cursor in a box, the store closes
    const T = await X.begin(open, { before: T => { lng(T); X.other(T, 'Ana').count(ELPIS, id(3), 5); } }, DAY + 'T23:58:00'); await X.openList(T);
    await T.page.evaluate(i => { const e = document.querySelector('#view-count .item[data-id="' + i + '"] .step-val'); e.scrollIntoView({ block: 'center' }); e.focus(); }, id(30));
    await sleep(200); const a = await mid(T), ca = await cur(T);
    await X.clock(T, NEXT + 'T00:06:00'); X.close(T); await look(T);
    log('the store closes', 'before ' + a + ' cursor ' + ca + ', after ' + (await mid(T)) + ' cursor ' + (await cur(T)));
    await T.page.keyboard.type('7'); await sleep(300);
    const v = await X.shows(T, id(30));
    ck(v === '7', 'a 7 typed right after goes into the box they were in', 'the box shows "' + v + '"');
  },
  async (open, ck, log) => {   // 2: a computer: autosave, look, autosave, look: the card beside
    const T = await X.begin(open, { phone: false, width: 1280, height: 860 }); await X.openList(T);
    await X.type(T, CHOP, 3); await sleep(4800); await X.tick(T, 700); const a = await X.card(T);
    await X.type(T, RAM, 2); await sleep(4800); await X.tick(T, 700); const b = await X.card(T);
    await sleep(3100); await X.tick(T, 700); const c = await X.card(T);
    await X.minute(T); const d = await X.card(T);
    ck(/2 \/ 2/.test(b), 'both items counted: the card beside says 2 / 2 at the next look', 'one counted: ' + a + ' | two: ' + b + ' | next look: ' + c + ' | the minute: ' + d);
  },
  async (open, ck, log) => {   // 3: a computer: a cut in the signal, the counts go when it's back: the card
    const T = await X.begin(open, { phone: false, width: 1280, height: 860 }); await X.openList(T);
    await X.type(T, CHOP, 3); await sleep(4800); await X.tick(T, 700);
    await X.signal(T, false); await X.type(T, RAM, 2); await sleep(4800); await X.signal(T, true); await sleep(1500);
    log('queue ' + (await X.queue(T)), await X.card(T));
    await sleep(3100); await X.tick(T, 700);
    ck(/2 \/ 2/.test(await X.card(T)), 'signal back, one look later the card beside says 2 / 2', await X.card(T));
  },
  async (open, ck, log) => {   // 4: a slow finger: + pressed again and again on an item while an item above it leaves the list
    const T = await X.begin(open, { before: lng }); await X.openList(T);
    await T.page.evaluate(i => document.querySelector('#view-count .item[data-id="' + i + '"]').scrollIntoView({ block: 'center' }), id(30));
    const p = await T.page.evaluate(i => { const r = document.querySelector('#view-count .item[data-id="' + i + '"]').querySelectorAll('.step-btn')[1].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, id(30));
    await T.page.mouse.click(p[0], p[1]); await T.page.mouse.click(p[0], p[1]);
    X.other(T, 'Ana').count(WEB, id(6), 1); X.other(T, 'Ana').count(WEB, id(18), 1); await look(T);
    await T.page.mouse.click(p[0], p[1]); await sleep(200);
    const got = await T.page.evaluate(() => Array.from(document.querySelectorAll('#view-count .item[data-id]')).filter(e => e.querySelector('.step-val').value !== '').map(e => e.dataset.id.slice(-2) + '=' + e.querySelector('.step-val').value).join(' '));
    log('+ twice on item 30, two items above counted at Webstaurant meanwhile, + again at the same place', got);
  }
]);
