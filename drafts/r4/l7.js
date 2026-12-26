'use strict';
// Reviewer's look 7: two people count, one of them opens "View full order list": what it says until its answer comes, and with no signal.
const L = require('./lib.js');
const { sleep, DAY, NEXT, CHOP, RAM, NAPKINS, ELPIS, WEB } = L;
const pars = T => T.theirs(t => t.items.forEach(i => { i.par = 10; }));
const markWeb = async T => {
  await T.page.evaluate(v => document.querySelector('.pill-mark[data-mark-vendor="' + v + '"]').click(), WEB); await sleep(250);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm');
  await sleep(2600);
};
const full = T => T.page.evaluate(() => document.getElementById('view-full-btn').click());
const recap = async T => (await L.text(T, '#view-recap')).slice(0, 190);
const pill = T => T.page.evaluate(() => { const p = document.getElementById('recap-refresh-pill'); return p ? (p.classList.contains('show') ? 'refreshing shown' : 'pill hidden') : 'no pill'; });
L.run('look 7', [
  async (open, ck, log) => {   // 0: Ana counts both vendors in the evening; this phone only looked; an answer that takes 4 s
    const T = await L.begin(open, { before: pars }); L.other(T).count(WEB, NAPKINS, 1); L.other(T).count(ELPIS, CHOP, 4); await sleep(3200); await L.tick(T, 900);
    const c = await L.card(T) + ' + ' + await L.card(T, WEB); await markWeb(T); await sleep(3300);
    T.rule = fn => fn === 'mog_snapshot2' ? { post: 4000 } : null; await full(T); await sleep(300);
    const a = await recap(T), p = await pill(T); await sleep(3000); const m = await recap(T); await sleep(1800); const b = await recap(T);
    ck(!/Nothing to order/.test(a), 'slow signal: it doesn\'t say "Nothing to order yet" while Today has two counted vendors', 'Today: ' + c + ' | at once: ' + a + ' (' + p + ') | 3.3 s: ' + m.slice(0, 60) + ' | then: ' + b);
  },
  async (open, ck, log) => {   // 1: the same with no signal
    const T = await L.begin(open, { before: pars }); L.other(T).count(WEB, NAPKINS, 1); L.other(T).count(ELPIS, CHOP, 4); await sleep(3200); await L.tick(T, 900);
    const c = await L.card(T) + ' + ' + await L.card(T, WEB); await markWeb(T); await L.signal(T, false); await full(T); await sleep(2500);
    const a = await recap(T); ck(!/Nothing to order/.test(a), 'no signal: the full order list isn\'t empty while Today has two counted vendors', 'Today: ' + c + ' | list: ' + a + ' | ' + await L.strip(T) + ' | said ' + await L.says(T));
  },
  async (open, ck, log) => {   // 2: opened once with signal (complete), Back, then again with no signal
    const T = await L.begin(open, { before: pars }); L.other(T).count(WEB, NAPKINS, 1); L.other(T).count(ELPIS, CHOP, 4); await sleep(3200); await L.tick(T, 900); await markWeb(T);
    await full(T); await sleep(1500); const a = await recap(T); await L.back(T); await sleep(500); await L.signal(T, false); await full(T); await sleep(2500);
    const b = await recap(T); ck(!/Nothing to order/.test(b), 'the list seen a moment ago is still there with no signal', 'first: ' + a + ' | then: ' + b);
  }
], 3);
