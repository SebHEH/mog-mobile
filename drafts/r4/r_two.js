'use strict';
// Last night's 5 (refused all night) and this morning's 3 on one list, unsaved together: every pair of what happens to the
// two saves, for each way to save. In the end the 3 is today's, and of the 5 the person has been told the truth.
//   node r_two.js rprfo <folder of a short-wait build> auto,later,back,review,card [first] [every]
const L = require('./lib.js');
const { sleep, DAY, NEXT } = L;
const A = 'Adams Produce', B = 'Baldor', a1 = L.own(A, 1), a2 = L.own(A, 2);
const vis = (T, v) => T.page.evaluate(x => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const RULE = { ok: null, drop: { how: 'drop', pre: 60 }, lost: { how: 'lost', post: 60 }, refused: { how: 500 }, hang: { how: 'hang' }, slow: { post: 500 } };
const one = (how, g1, g2) => async (open, ck) => {
  const T = await L.begin(open, { phone: how !== 'card', before: t => { L.big(t, 2); t.theirs(x => x.items.forEach(i => { i.par = 10; })); } }, DAY + 'T21:58:00');
  T.page.setDefaultTimeout(4000); await L.openList(T, A);
  T.rule = fn => fn === 'mog_save_counts2' ? { how: 500 } : null;
  await L.type(T, a1, 5); await sleep(450); await vis(T, 'hidden'); await sleep(120); L.close(T); await L.clock(T, NEXT + 'T10:00:00'); await vis(T, 'visible'); await T.tick(); await sleep(500);
  const at0 = T.net.length; let n1 = 0, n2 = 0; await L.mark(T);
  await L.type(T, a2, 3);
  T.rule = (fn, b) => { if (fn !== 'mog_save_counts2') return null; const second = b.p_items.some(i => i.id === a2); return second ? (++n2 === 1 ? RULE[g2] : null) : (++n1 === 1 ? RULE[g1] : null); };
  const click = q => T.page.evaluate(s => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, q);
  if (how === 'later') await click('#save-continue-btn'); if (how === 'review') await click('#review-btn');
  if (how === 'back') { await click('#back-btn'); await sleep(120); await T.page.evaluate(() => { const m = document.getElementById('modal'); if (m && m.style.display === 'block') document.getElementById('modal-confirm').click(); }); }
  if (how === 'card') await click('.vendor-card[data-vendor="' + B + '"]');
  await sleep(4200); const mid = await L.view(T); T.rule = null; await T.page.evaluate(() => window.dispatchEvent(new Event('online')));
  for (let i = 0; i < 4; i++) { await sleep(450); await T.tick(); } await sleep(500);
  const toasts = await T.page.evaluate(() => (window.__toasts || []).filter(x => x.at >= (window.__from || 0)).map(x => ({ at: x.at, text: x.text })));
  const saves = T.net.slice(at0).filter(e => e.fn === 'mog_save_counts2').map(e => (e.body.p_cycle_date === DAY ? 'last night' : e.body.p_cycle_date === NEXT ? 'today' : e.body.p_cycle_date) + ' ' + e.body.p_items.map(i => i.id.slice(-2) + '=' + i.onHand).join('+') + (e.how ? '(' + e.how + ')' : '')).join(', ');
  const today = L.counts(T, NEXT), night = L.counts(T, DAY), q = await L.queue(T), bad = [], text = toasts.map(x => x.text).join(' ; ');
  const onToday = /01=5/.test(today), told = /weren.t ordered/.test(text), moved = /They.re on today/.test(text);
  if (!/02=3/.test(today)) bad.push('this morning\'s 3 isn\'t on today\'s list'); if (/02=3/.test(night)) bad.push('this morning\'s 3 went to the closed day');
  if (!/01=5/.test(night) && !onToday) bad.push('last night\'s 5 is nowhere'); if (onToday && !moved) bad.push('last night\'s 5 is today\'s without a word'); if (!onToday && !told) bad.push('last night\'s 5 isn\'t ordered and nobody was told');
  if (q !== 'empty') bad.push('still waiting: ' + q);
  const failed = [g1, g2].some(g => /drop|lost|hang/.test(g)); if (/Saved offline/.test(text) && !failed) bad.push('"Saved offline" though nothing failed');
  toasts.forEach((x, i) => { const y = toasts[i + 1]; if (/weren.t ordered/.test(x.text) && y && y.at - x.at < 1200 && !/weren.t ordered/.test(y.text)) bad.push('"weren\'t ordered" covered after ' + (y.at - x.at) + ' ms by "' + y.text + '"'); });
  const many = toasts.filter(x => /weren.t ordered/.test(x.text)).length; if (many > 1) bad.push('"weren\'t ordered" said ' + many + ' times');
  ck(!bad.length, how + ', the first ' + g1 + ', the second ' + g2, (bad.length ? bad.join(' | ') + ' || ' : '') + (bad.length || process.env.ALL ? 'last night: ' + night + ' | today: ' + today + ' | ' + saves + ' | said ' + toasts.map(x => (x.at - toasts[0].at) + ' "' + x.text.slice(0, 60) + '"').join(' ; ') + ' | on ' + mid : ''));
};
const ways = (process.argv[4] || 'auto').split(','), G = ['ok', 'drop', 'lost', 'refused', 'hang'], all = [];
ways.forEach(w => G.forEach(x => G.forEach(y => all.push(one(w, x, y)))));
L.run('two saves', all.slice(Number(process.argv[5] || 0)), 2);
