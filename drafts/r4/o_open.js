'use strict';
// Audit #185: someone else counted an item, this phone's Today says so ("Last count by Ana 1 / 3"), and the list is
// opened: is her number in the box, and does + add to it or replace it?
//   node o_open.js rprfo <a build>
const L = require('./lib.js');
const { sleep, DAY } = L;
const A = 'Adams Produce', B = 'Baldor', a1 = L.own(A, 1), a2 = L.own(A, 2);
const pars = T => { L.big(T, 3); T.theirs(t => t.items.forEach(i => { i.par = 10; })); };
const vis = (T, v) => T.page.evaluate(x => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const looks = async T => { await L.tick(T, 900); await sleep(3200); await L.tick(T, 900); await sleep(300); };
const plus = async (T, ck, what) => {
  const card = await L.card(T, A);
  await L.openList(T, A); await sleep(600);
  const box = await L.shows(T, a2);
  await L.press(T, a2, true); await sleep(300);
  const after = await L.shows(T, a2);
  if (T.back) await T.back();
  await sleep(9000);
  ck(/02=7/.test(L.db(T)), what + ': + on the item Ana counted (6) makes 7', 'its card: ' + card + ' | the box "' + box + '", after + "' + after + '" | the store: ' + L.db(T));
};
const own = async (T, phone) => {   // this phone counted another item of the list before
  await L.openList(T, A); await L.type(T, a1, 3); await sleep(4600);
  if (phone) { await T.page.click('#back-btn'); await sleep(600); } else await L.openList(T, B);
};
const start = (open, phone) => L.begin(open, { phone, before: pars }, DAY + 'T15:00:00');
L.run('a list opened after someone else counted', [
  async (open, ck) => { const T = await start(open, true); await own(T, true); await sleep(3200); L.other(T).count(A, a2, 6); await looks(T); await plus(T, ck, 'phone, the list opened before'); },
  async (open, ck) => { const T = await start(open, false); await own(T, false); await sleep(3200); L.other(T).count(A, a2, 6); await looks(T); await plus(T, ck, 'computer, the list opened before'); },
  async (open, ck) => { const T = await start(open, true); await sleep(3200); L.other(T).count(A, a2, 6); await looks(T); await plus(T, ck, 'phone, never opened before'); },
  async (open, ck) => {
    const T = await start(open, true); await sleep(3000); await vis(T, 'hidden'); await sleep(400); await L.clock(T, DAY + 'T17:00:00');
    L.other(T).count(A, a2, 6); await vis(T, 'visible'); await sleep(1500); await plus(T, ck, 'phone locked for two hours, opened 1.5 s after it woke');
  },
  async (open, ck) => {
    const T = await start(open, true); await sleep(3200); L.other(T).count(A, a2, 6); await looks(T);
    T.rule = fn => fn === 'mog_snapshot2' ? { post: 4000 } : null; await plus(T, ck, 'slow signal, an answer takes 4 s');
  },
  async (open, ck) => {
    const T = await start(open, true); await sleep(3200); L.other(T).count(A, a2, 6); await looks(T);
    await L.signal(T, false); T.back = async () => { await sleep(1500); await L.signal(T, true); }; await plus(T, ck, 'no signal');
  }
], 3);
