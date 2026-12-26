'use strict';
// 0: the phone's save was cut off as it was put away and the system closed the app overnight: next morning.
// 1: the same, opened again the same evening.
// 2: a look at 12:05 AM, before the close; then no signal until the next day's counts are typed at 5 PM.
// 3: a look that left at 10 PM is answered when the phone wakes the next day, and there is no signal after it.
// 4: a look is on its way while the store closes, and a save comes in the same moment: "They're on today's list now"?
const L = require('./lib.js');
const { run, sleep, DAY, NEXT, CHOP, RAM, ELPIS } = L;
const vis = (T, v) => T.page.evaluate(x => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const again = async (T, at) => { await L.clock(T, at); await T.page.reload(); await sleep(1500);
  if (await T.page.evaluate(() => getComputedStyle(document.getElementById('screen-pin')).display !== 'none')) await T.signIn('2222'); await sleep(1500); };

const killed = (n, at, closed) => async (open, ck, log) => {
  const T = await L.begin(open, {}, DAY + 'T21:58:00');
  await L.openList(T, ELPIS); await L.type(T, RAM, 3); await sleep(4700);
  T.asleep = new Promise(() => {}); T.rule = () => ({ how: 'gate-drop' });
  await L.type(T, CHOP, 5); await vis(T, 'hidden'); await sleep(400);
  const kept = await L.queue(T);
  if (closed) L.close(T);
  T.rule = null; await again(T, at); await L.tick(T, 900); await L.openList(T, ELPIS); await sleep(5000);
  const said = await L.says(T), all = L.db(T), box = await L.shows(T, CHOP);
  ck(/42=5/.test(all) || box === '5' || /weren.t ordered/.test(said), n + ': the last number is somewhere, or the person hears it is not', 'waiting when the app was closed: ' + kept + ' | ' + all + ' | the box: "' + box + '" | says ' + said);
};

run('s7_edges', [
  killed('0 closed overnight', NEXT + 'T10:00:00', true),
  killed('1 closed, opened an hour later', DAY + 'T23:00:00', false),
  async (open, ck, log) => {
    const T = await L.begin(open, {}, DAY + 'T23:50:00');
    await L.openList(T, ELPIS); await L.clock(T, NEXT + 'T00:05:00'); await L.tick(T, 900);
    await L.signal(T, false); L.close(T); await L.clock(T, NEXT + 'T17:00:00');
    await L.type(T, CHOP, 6); await sleep(4700); const q = await L.queue(T);
    await L.signal(T, true); await sleep(1500); await L.tick(T, 900);
    ck(L.counts(T, NEXT) === 'Elpis 42=6', '2 typed at 5 PM the next day: on that day', 'waited ' + q + ' | ' + L.db(T) + ' | the box "' + (await L.shows(T, CHOP)) + '" | says ' + (await L.says(T)));
  },
  async (open, ck, log) => {
    const T = await L.begin(open, {}, DAY + 'T21:58:00');
    await L.openList(T, ELPIS); await sleep(3300);
    let go; T.asleep = new Promise(y => { go = y; }); T.rule = fn => fn === 'mog_snapshot2' ? { how: 'gate-late' } : null;
    await T.tick(); await sleep(300); await vis(T, 'hidden');
    L.close(T); await L.clock(T, NEXT + 'T17:00:00'); T.rule = () => ({ how: 'drop' }); go(); await sleep(300); await vis(T, 'visible'); await sleep(500);
    await L.signal(T, false); T.rule = null;
    await L.type(T, CHOP, 6); await sleep(4700); const q = await L.queue(T);
    await L.signal(T, true); await sleep(1500); await L.tick(T, 900);
    ck(L.counts(T, NEXT) === 'Elpis 42=6', '3 last night\'s look answered on waking, then 6 typed with no signal: on the new day', 'waited ' + q + ' | ' + L.db(T) + ' | the box "' + (await L.shows(T, CHOP)) + '" | says ' + (await L.says(T)));
  },
  async (open, ck, log) => {
    const T = await L.begin(open, {}, NEXT + 'T00:04:00');
    await L.openList(T, ELPIS); await sleep(3300);
    let k = 0; T.rule = fn => fn === 'mog_snapshot2' && ++k === 2 ? { post: 2500 } : null;
    await L.type(T, CHOP, 6);                                      // saved by itself 4 s later
    await sleep(2300); await L.tick(T, 700);                       // a look (the first), so the save finds a fresh one
    await sleep(500); await T.tick(); await sleep(150);            // the second look: it has left the store before the close
    L.close(T); await sleep(6000);
    const said = await L.says(T), day2 = L.counts(T, NEXT);
    ck(!/They.re on today/.test(said) || /42=6/.test(day2), '4 "They\'re on today\'s list now" is true', L.db(T) + ' | the box "' + (await L.shows(T, CHOP)) + '" | says ' + said + ' | ' + L.calls(T).split(', ').slice(-6).join(', '));
  }
], 2);
