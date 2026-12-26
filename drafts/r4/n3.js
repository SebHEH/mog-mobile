'use strict';
// Reviewer's third look, 3, in real time: how long "weren't ordered" can be read when the second save fails; Review after it, marked and ordered; the list after it.
const L = require('./lib.js');
const { sleep, DAY, NEXT } = L;
const A = 'Adams Produce', a1 = L.own(A, 1), a2 = L.own(A, 2);
const vis = (T, v) => T.page.evaluate(x => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const pars = T => { L.big(T, 3); T.theirs(t => t.items.forEach(i => { i.par = 10; })); };
const saves = T => L.calls(T).split(', ').filter(x => /save_counts/.test(x)).join(', ') || 'no save';
const timed = T => T.page.evaluate(() => { const l = (window.__toasts || []).filter(x => x.at >= (window.__from || 0)); return l.map((x, i) => '"' + x.text.replace(/arrived after their day.s order closed, so they/, '...') + '" for ' + (i + 1 < l.length ? ((l[i + 1].at - x.at) / 1000).toFixed(1) + ' s' : 'its time')).join(' ; ') || '-'; });
// 5 typed at 9:58 PM, the phone locked with its save on its way; 10 AM: woken, 3 typed at once, while the old save is still stuck
const wake = async (open, rule, dead) => {
  const T = await L.begin(open, { before: pars }, DAY + 'T21:58:00'); await L.openList(T, A); let go = null, n = 0; T.asleep = new Promise(y => { go = y; });
  T.rule = fn => fn === 'mog_save_counts2' && ++n === 1 ? { how: 'gate-drop' } : rule && T.up && fn === 'mog_save_counts2' ? rule(++T.k) : null; T.k = 0;
  await L.type(T, a1, 5); await vis(T, 'hidden'); await sleep(300); L.close(T); await L.clock(T, NEXT + 'T10:00:00'); T.up = true; if (dead) { T.off = true; await T.ctx.setOffline(true); } await vis(T, 'visible'); await sleep(1300); await L.mark(T); await L.type(T, a2, 3); T.go = go; return T;
};
L.run('third look 3', [
  async (open, ck, log) => {   // 0: PHONE: "Save for later" at once; last night's goes through (late), the signal is gone for this morning's
    const T = await wake(open, k => k <= 2 ? null : { how: 'drop' }); await T.page.click('#save-continue-btn'); await sleep(3500); T.go(); await sleep(1500); const s = await timed(T); T.rule = null;
    const m = /weren.t ordered[^"]*" for ([\d.]+) s/.exec(s) || /(weren.t ordered[^"]*" for its time)/.exec(s);
    ck(!!m && (/its time/.test(m[1]) || Number(m[1]) >= 3), '"weren\'t ordered" can be read (3 s or more)', s + ' | ' + L.db(T) + ' | queue ' + await L.queue(T) + ' | ' + saves(T));
  },
  async (open, ck, log) => {   // 1: PHONE: the same with nothing pressed (the autosave)
    const T = await wake(open, k => k <= 2 ? null : k === 3 ? { how: 'drop' } : null); await sleep(4600); T.go(); await sleep(6000); await L.tick(T, 1500); await sleep(3000); await L.tick(T, 900); const s = await timed(T);
    ck(/02=3/.test(L.counts(T, NEXT)) && /weren.t ordered/.test(s) && await L.queue(T) === 'empty', 'autosave: the 3 is today\'s, last night\'s is told', s + ' | ' + L.db(T) + ' | ' + await L.rows(T) + ' | ' + saves(T));
  },
  async (open, ck, log) => {   // 2: PHONE: all well, nothing pressed: two saves, both seen on the list
    const T = await wake(open, null); await sleep(4600); T.go(); await sleep(3000); await L.tick(T, 900); await sleep(3200); await L.tick(T, 900); const s = await timed(T);
    ck(/01=5, Adams 02=3/.test(L.counts(T, NEXT)) && /They.re on today/.test(s), 'all well: both on today\'s list, last night\'s is told', s + ' | ' + L.db(T) + ' | ' + await L.rows(T) + ' | ' + saves(T));
  },
  async (open, ck, log) => {   // 3: PHONE: no signal since the wake; 3 typed, Review; the signal comes back while Review is open
    const T = await wake(open, null); T.off = true; await T.ctx.setOffline(true); T.go(); await sleep(600); await T.page.click('#review-btn'); await sleep(1800); const r1 = await L.text(T, '#view-review');
    await L.signal(T, true); await L.online(T); await sleep(3500); await L.tick(T, 1500); await sleep(3200); await L.tick(T, 1500); const r2 = await L.text(T, '#view-review'), s = await timed(T);
    ck(/01=5/.test(L.counts(T, NEXT)) === /item 1 5 on hand/.test(r2), 'Review shows what today\u0027s list has once the signal is back', 'with no signal: ' + r1.slice(0, 120) + ' | then: ' + r2.slice(0, 140) + ' | ' + L.db(T) + ' | said ' + s + ' | ' + saves(T));
  },
  async (open, ck, log) => {   // 4: PHONE: no signal from before the wake on; 3 typed, Review; the signal comes back while Review is open
    const T = await wake(open, null, true); T.go(); await sleep(600); await T.page.click('#review-btn'); await sleep(1800); const r1 = await L.text(T, '#view-review');
    await L.signal(T, true); await L.online(T); await sleep(3500); await L.tick(T, 1500); await sleep(3200); await L.tick(T, 1500); const r2 = await L.text(T, '#view-review'), s = await timed(T);
    ck(/01=5/.test(L.counts(T, NEXT)) === /item 1 5 on hand/.test(r2), 'Review shows what today\u0027s list has once the signal is back', 'with no signal: ' + r1.slice(0, 120) + ' | then: ' + r2.slice(0, 140) + ' | ' + L.db(T) + ' | said ' + s + ' | ' + saves(T));
  }
], 2);
