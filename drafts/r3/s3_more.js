'use strict';
// a: the overtaken save, followed to the end: Review, Mark reviewed, Today, the next look.
// b: both sides of the location counted with no signal, sent after the close: is each one's message seen?
// c: this side's counts missed their order, the other side's queue is fine: does "synced" hide it?
const L = require('./lib.js');
const { run, sleep, DAY, NEXT, CHOP, RAM, ELPIS } = L;

// Every message with how long it stood (ms).
const watch = T => T.page.evaluate(() => {
  const el = document.getElementById('toast');
  window.__stood = [];
  let cur = null;
  const now = () => Math.round(performance.now());
  const note = () => {
    const on = el.classList.contains('show') ? el.textContent.trim() : '';
    if (cur && cur.text !== on) { cur.ms = now() - cur.at; cur = null; }
    if (on && !cur) { cur = { text: on, at: now(), ms: null }; window.__stood.push(cur); }
  };
  new MutationObserver(note).observe(el, { childList: true, attributes: true, characterData: true, subtree: true });
});
const stood = T => T.page.evaluate(() => window.__stood.map(x => '"' + x.text + '" ' + (x.ms === null ? 'still up' : (x.ms / 1000).toFixed(1) + 's')).join(' ; '));

run('s3_more', [
  async (open, ck, log) => {
    const T = await L.begin(open, {}, DAY + 'T20:00:00');
    await L.openList(T, ELPIS);
    let n = 0;
    T.rule = fn => (fn === 'mog_save_counts2' && ++n === 1 ? { how: 'drop', pre: 4000 } : null);
    await L.type(T, CHOP, 0); await sleep(4500);
    await L.type(T, CHOP, 5);
    await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn', { timeout: 12000 });
    log('a: Review shows', await L.text(T, '#view-review'));
    await sleep(4500);
    await T.page.click('#markreview-btn'); await sleep(300); await T.page.click('#modal-confirm'); await sleep(2600);
    await L.tick(T, 1200); await L.tick(T, 900);
    ck(L.counts(T, DAY) === 'Elpis 42=5', 'a: approved with 5 on hand, the store has 5', L.db(T) + ' | card: ' + (await L.card(T)) + ' | says ' + (await L.says(T)));
  },
  ...[['b', true], ['c', false]].map(([name, otherLate]) => async (open, ck, log) => {
    const T = await L.begin(open, {}, DAY + 'T22:00:00');
    const sib = T.sib;
    await L.openList(T, ELPIS);
    await L.signal(T, false);
    await L.type(T, CHOP, 4); await sleep(4500);
    // What the other side's page left on this phone the same evening.
    await T.page.evaluate(([s, day]) => {
      localStorage.setItem('mog_ns_' + s, 'otherside');
      localStorage.setItem('mog_otherside_save_queue', JSON.stringify([{ id: 'save_1', vendor: 'Transfer', items: [{ id: 'ITEM-0034', onHand: 2 }], cycleDate: day, queuedAt: Date.now() }]));
    }, [sib, DAY]);
    L.close(T);
    if (otherLate) { const s = T.sb.stores.get(sib); T.sb.closeCycleCore(sib, s, { p_slug: sib, p_closing: DAY, p_new_cycle: NEXT, p_new_dow: L.dowOf(NEXT), p_rows: [], p_todays_log: [], p_logged_at: new Date().toISOString() }); }
    await L.clock(T, NEXT + 'T00:30:00');
    await watch(T);
    await L.signal(T, true); await sleep(1500); await L.tick(T, 900); await sleep(9500);
    const s = await stood(T);
    log(name + ': messages, each with its time', s);
    const mine = /weren.t ordered: Elpis[^"]*" ([\d.]+)s/.exec(s);
    ck(mine && Number(mine[1]) >= 5, name + ': "weren\'t ordered: Elpis" stands long enough to read', mine ? mine[1] + 's' : 'not seen');
  })
], 3);
