'use strict';
// Retry and what was typed; Review while someone else counts; the late message on the list, EN and ES; a rename and the app opened anew with no signal.
const X = require('./x.js');
const { sleep, ELPIS, WEB, CHOP, RAM, NAPKINS, DAY, NEXT } = X;
const pars = T => { X.editItem(T, CHOP, { par: 10 }); X.editItem(T, RAM, { par: 10 }); X.editItem(T, NAPKINS, { par: 10 }); };
const es = T => T.page.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.offsetParent && /lang/i.test(x.id + x.className)); if (b) b.click(); });
const covers = T => T.page.evaluate(() => { const t = document.getElementById('toast'), r = t.getBoundingClientRect(); const over = Array.from(document.querySelectorAll('button,input,.tab')).filter(e => e.offsetParent && !t.contains(e)).filter(e => { const q = e.getBoundingClientRect(); return q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).map(e => { const q = e.getBoundingClientRect(); return (e.innerText || e.id || e.className).replace(/\s+/g, ' ').trim().slice(0, 22) + ' ' + Math.round(Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top)) + ' of ' + Math.round(q.height) + ' px'; }); return Math.round(r.width) + 'x' + Math.round(r.height) + ' at ' + Math.round(r.top) + (over.length ? ' over ' + over.join(', ') : ' over nothing'); });
const late = spanish => async (open, ck, log) => {
  const T = await X.begin(open, { before: T => X.other(T, 'Ana').count(ELPIS, RAM, 5) }, DAY + 'T23:58:00');
  if (spanish) await es(T);
  await X.openList(T); const at = await X.now(T);
  await X.typeKeep(T, CHOP, 3); await X.clock(T, NEXT + 'T00:06:00'); X.close(T);
  await sleep(5200); log((spanish ? 'ES' : 'EN') + ' late save, no look yet', (await X.toast(T)) + ' | ' + (await covers(T)) + ' | ' + (await X.list(T)));
  await X.shot(T, 's12_late_' + (spanish ? 'es' : 'en'));
  await X.tick(T, 900); log('the next look', (await X.list(T)) + ' | ' + (await X.toast(T)));
  await sleep(9000); log('said', await X.said(T, at)); log('db', X.db(T));
};
X.run('s12 more', [
  async (open, ck, log) => {   // 0: typed, the app closed at once, opened anew, Today tapped again on a weak signal, Retry
    const T = await X.begin(open); await X.openList(T, WEB); await X.typeKeep(T, NAPKINS, 7); await sleep(300);
    await T.page.reload(); await sleep(2500);
    log('opened anew', (await X.view(T)) + ' | ' + (await X.store(T, 'draft')));
    await sleep(3100); await X.signal(T, false, true); await X.tab(T, 'today');
    await T.page.waitForSelector('#retry-btn', { timeout: 25000 }); await T.page.click('#retry-btn'); await sleep(800);
    log('Couldn\'t load, Retry', await X.store(T, 'draft'));
    await X.signal(T, true, true); await sleep(3100); await X.tick(T, 900); await X.openList(T, WEB); await sleep(500);
    ck((await X.shows(T, NAPKINS)) === '7', 'the 7 napkins typed are still there', 'the box shows "' + (await X.shows(T, NAPKINS)) + '", saved: ' + X.db(T));
  },
  async (open, ck, log) => {   // 1: on Review while Ana counts another item of the same list
    const T = await X.begin(open, { before: pars }); await X.openList(T); await X.type(T, CHOP, 4); await X.review(T);
    X.other(T, 'Ana').count(ELPIS, RAM, 2); await sleep(3100); await X.tick(T, 700); await sleep(3100); await X.tick(T, 700);
    const r = await X.text(T, '#view-review'); ck(/Ramekin/.test(r), 'two looks later Review has Ana\'s ramekins', r.slice(0, 200));
  },
  late(false), late(true),
  async (open, ck, log) => {   // 4: renamed while the list is open; the app closed, opened anew with no signal
    const T = await X.begin(open); await X.openList(T); X.rename(T, 'Elpis Foods'); await sleep(3100); await X.tick(T, 900); await sleep(3100); await X.tick(T, 900);
    await X.type(T, CHOP, 5); await sleep(4600); await sleep(3100); await X.tick(T, 700);
    log('the list', await X.list(T));
    T.off = true; await T.page.reload(); await sleep(6000);
    const c = await X.cards(T); ck(/Elpis Foods/.test(c) && !/Elpis Wholesale/.test(c), 'opened anew with no signal: the card has the new name', (await X.view(T)) + ' | ' + c + ' | ' + (await X.today(T)).slice(0, 80));
    const n = /Elpis Foods/.test(c) ? 'Elpis Foods' : ELPIS;
    try { await X.openList(T, n); await sleep(400); ck((await X.shows(T, CHOP)) === '5', 'its list has the 5 chopsticks', await X.list(T)); } catch (e) { ck(false, 'its list opens', String(e.message).split('\n')[0] + ' ' + (await X.text(T, '#view-count')).slice(0, 100)); }
  }
], 2);
