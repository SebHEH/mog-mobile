'use strict';
// Round 4, point 3: the second save after a late one has no day of its own: it reads first and must land on the new day.
const Q = require('./q_lib.js');
const { L, sleep, DAY, NEXT, A, a1, a2, waits, nums, lateSave, both } = Q;
const CASES = {};
const end = async (T, ck, log, wait) => {
  await sleep(wait || 2500); log('said', await L.says(T)); log('waits', await waits(T) + '; screen ' + await nums(T));
  log('calls', T.net.filter(e => /snapshot2|save_counts2/.test(e.fn)).slice(-9).map(e => e.fn.replace(/^mog_/, '').replace('_counts2', '').replace('snapshot2', 'look') + (e.body.p_cycle_date ? '[' + Q.dd(e.body.p_cycle_date) + ']' : '') + (e.how && e.how !== 'null' ? ' ' + e.how : '') + (e.ans && e.ans.data && e.ans.data.stale ? ' late' : '')).join(', '));
};
const good = (T, ck) => ck(/next day: Adams 01=7$/.test(both(T)), 'the number is on the new day', both(T));
const back = async T => { T.rule = null; T.after = null; T.off = false; await L.signal(T, true); await L.online(T); await sleep(1500); await L.tick(T, 1500); };
// #0 its look fails (no signal for that one call), the signal is back after
CASES.fails = async (open, ck, log) => { let gone = 0; const T = await lateSave(open, { rule: (fn, b, n, T) => (fn === 'mog_snapshot2' && T.closed && !gone++ ? { how: 'drop' } : null) }); await end(T, ck, log); log('before the next look', both(T)); T.rule = null; await L.tick(T, 1500); good(T, ck); log('then', await waits(T) + '; ' + await L.says(T)); };
// #1 its look never comes back (15 s), then the signal is back
CASES.hangs = async (open, ck, log) => { let gone = 0; const T = await lateSave(open, { rule: (fn, b, n, T) => (fn === 'mog_snapshot2' && T.closed && !gone++ ? { how: 'hang' } : null) }); await end(T, ck, log, 13500); await back(T); good(T, ck); log('then', await waits(T) + '; ' + await L.says(T)); };
// #2 a look that saw the old day is on its way back when the late answer comes
CASES.before = async (open, ck, log) => { let one = 0; const T = await lateSave(open, { rule: fn => (fn === 'mog_snapshot2' && !one++ ? { post: 4000 } : null), wait: 0, typed: async T => { await sleep(3300); T.look = L.tick(T, 0); } }); await end(T, ck, log, 7000); good(T, ck); };
// #3 the same, and it's lost on its way
CASES.beforelost = async (open, ck, log) => { let one = 0; const T = await lateSave(open, { rule: fn => (fn === 'mog_snapshot2' && !one++ ? { post: 3000, how: 'lost' } : null), wait: 0, typed: async T => { await sleep(3300); await L.tick(T, 0); } }); await end(T, ck, log, 7000); good(T, ck); };
// #4 the same, and it never comes back
CASES.beforehang = async (open, ck, log) => { let one = 0; const T = await lateSave(open, { rule: fn => (fn === 'mog_snapshot2' && !one++ ? { how: 'hang' } : null), wait: 0, typed: async T => { await sleep(3300); await L.tick(T, 0); } }); await end(T, ck, log, 19000); good(T, ck); };
// #5 a look that left before the late answer and sees the new day
CASES.away = async (open, ck, log) => { let one = 0; const T = await lateSave(open, { rule: fn => (fn === 'mog_snapshot2' && !one++ ? { pre: 3000 } : null), wait: 0, typed: async T => { await sleep(3300); await L.tick(T, 0); } }); await end(T, ck, log, 7000); good(T, ck); };
// #6 the second save's answer is lost; #7 it's refused; #8 it never gets there
CASES.lost2 = async (open, ck, log) => { const T = await lateSave(open, { rule: (fn, b, n) => (fn === 'mog_save_counts2' && n === 2 ? { how: 'lost' } : null) }); await end(T, ck, log); await L.tick(T, 1500); good(T, ck); log('then', await waits(T) + '; ' + await L.says(T)); };
CASES.refused2 = async (open, ck, log) => { const T = await lateSave(open, { rule: (fn, b, n) => (fn === 'mog_save_counts2' && n === 2 ? { how: 500 } : null) }); await end(T, ck, log, 6500); good(T, ck); };
CASES.drop2 = async (open, ck, log) => { const T = await lateSave(open, { rule: (fn, b, n) => (fn === 'mog_save_counts2' && n === 2 ? { how: 'drop' } : null) }); await end(T, ck, log); await L.tick(T, 1500); good(T, ck); log('then', await waits(T) + '; ' + await L.says(T)); };
// #9 Save for later pressed instead of the autosave, the same with a look on its way that saw the old day
CASES.button = async (open, ck, log) => { let one = 0; const T = await lateSave(open, { rule: fn => (fn === 'mog_snapshot2' && !one++ ? { post: 4000 } : null), wait: 0, typed: async T => { await sleep(600); await L.tick(T, 0); await L.clock(T, NEXT + 'T00:01:00'); await T.page.click('#save-continue-btn'); } }); await end(T, ck, log, 8000); good(T, ck); };
Q.go('q3', CASES, 3);
