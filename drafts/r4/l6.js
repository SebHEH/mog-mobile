'use strict';
// Reviewer's look 6: what others counted, in the full order list with no signal; the place in a complete list; "Save for later" when the day has closed and the look hangs.
const L = require('./lib.js');
const { sleep, DAY, NEXT, CHOP, RAM, NAPKINS, ELPIS, WEB } = L;
const pars = T => T.theirs(t => t.items.forEach(i => { i.par = 10; }));
const markWeb = async T => {
  await T.page.evaluate(v => document.querySelector('.pill-mark[data-mark-vendor="' + v + '"]').click(), WEB); await sleep(250);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm');
  await sleep(2600);
};
const full = T => T.page.evaluate(() => document.getElementById('view-full-btn').click());
L.run('look 6', [
  async (open, ck, log) => {   // 0: Ana's count is on Today, then the signal goes, then the full order list
    const T = await L.begin(open, { before: pars }); L.other(T).count(WEB, NAPKINS, 1); await sleep(3200); await L.tick(T); await markWeb(T);
    L.other(T).count(ELPIS, CHOP, 4); await sleep(3200); await L.tick(T, 900); const c = await L.card(T);
    await L.signal(T, false); await full(T); await sleep(1500);
    const r = await L.text(T, '#view-recap'), s = await L.strip(T);
    ck(/hopsticks 4 on hand 6/i.test(r), 'no signal: Ana\'s 4 chopsticks, on Today already, are in the full order list', 'Today: ' + c + ' | list: ' + r.slice(0, 200) + ' | strip ' + s);
  },
  async (open, ck, log) => {   // 1: a complete list opened again, scrolled down, its slow answer
    const T = await L.begin(open, { before: t => { L.big(t, 20); } });
    L.NAMES.forEach(n => [1, 2, 3].forEach(k => L.other(T).count(n, L.own(n, k), 0))); L.other(T).count(WEB, NAPKINS, 0);
    await sleep(3200); await L.tick(T, 900); await markWeb(T); await full(T); await sleep(1500); await L.back(T); await sleep(3300);
    T.rule = fn => fn === 'mog_snapshot2' ? { post: 2500 } : null; await full(T); await sleep(400);
    const at = () => T.page.evaluate(() => { const e = document.getElementById('scroll-area'); return Math.round(e.scrollTop) + ' of ' + e.scrollHeight; });
    log('at once', (await L.text(T, '#view-recap')).slice(0, 60) + ' | ' + await at());
    await T.page.evaluate(() => { document.getElementById('scroll-area').scrollTop = 1500; }); await sleep(200); const a = await at(); await sleep(4000); const b = await at();
    ck(a === b, 'the place in the full order list stays when its answer comes', a + ' then ' + b);
  },
  async (open, ck, log) => {   // 2: typed at 11:59:58 PM, the day closes, "Save for later" while every look hangs
    const T = await L.begin(open, { before: pars }, DAY + 'T23:59:55'); await L.openList(T); await sleep(1500);
    T.rule = fn => fn === 'mog_snapshot2' ? { how: 'hang' } : null;
    await L.type(T, CHOP, 4); L.close(T); await L.clock(T, NEXT + 'T00:15:30'); await L.mark(T); const from = Date.now();
    await T.page.click('#save-continue-btn'); let ms = 0, told = '';
    for (; ms < 50000 && (await L.view(T)) !== 'today'; ms = Date.now() - from) { await sleep(300); const t = await L.toast(T); if (t && told.indexOf(t) < 0) told += Math.round((Date.now() - from) / 100) / 10 + ' s "' + t + '" ; '; }
    log('Save for later took', ms + ' ms | ' + told + ' | ' + L.db(T) + ' | queue ' + await L.queue(T) + ' | ' + L.calls(T, from));
  }
], 2);
