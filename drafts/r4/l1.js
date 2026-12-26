'use strict';
// Reviewer's look 1: a typed number and the full order list; two saves that both fail; an older save of the same list still out; a look between midnight and the close.
const L = require('./lib.js');
const { sleep, DAY, NEXT, CHOP, RAM, NAPKINS, ELPIS, WEB, TRA } = L;
const oneReviewed = async T => {   // brings the "View full order list" button
  L.other(T).count(WEB, NAPKINS, 0); await sleep(3200); await L.tick(T);
  await T.page.evaluate(v => document.querySelector('.pill-mark[data-mark-vendor="' + v + '"]').click(), WEB); await sleep(250);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm');
  await sleep(500);
};
const full = T => T.page.evaluate(() => document.getElementById('view-full-btn').click());
L.run('look 1', [
  async (open, ck, log) => {   // 0: computer: typed, "View full order list" within the 4 s, then another vendor
    const T = await L.begin(open, { phone: false }); await oneReviewed(T);
    await L.openList(T, ELPIS); await L.type(T, CHOP, 0); await full(T); await sleep(60);
    const first = await L.text(T, '#view-recap'); await sleep(5500);
    log('full order list at once // 5 s later', first.slice(0, 220) + ' // ' + (await L.text(T, '#view-recap')).slice(0, 220));
    log('database and queue after 5 s', L.db(T) + ' | queue ' + await L.queue(T));
    await L.openList(T, TRA); await sleep(5000); await L.tick(T);
    ck(/Elpis 42=0/.test(L.db(T)), 'the count typed just before the full order list is saved', L.db(T) + ' | queue ' + await L.queue(T) + ' | Today ' + await L.card(T, ELPIS));
  },
  async (open, ck, log) => {   // 1: weak signal: the autosave is out, then "Save for later"; both fail in the order they left
    const T = await L.begin(open); await L.openList(T);
    T.rule = fn => fn === 'mog_save_counts2' ? { pre: 3000, how: 'drop' } : null;
    await L.type(T, CHOP, 0); await sleep(4300); await L.mark(T);
    await T.page.click('#save-continue-btn'); await sleep(5200);
    const s = await L.says(T);
    ck(/Saved offline/.test(s), 'Save for later with no way through says it is saved offline', s + ' | queue ' + await L.queue(T) + ' | strip ' + await L.strip(T) + ' | view ' + await L.view(T) + ' | db ' + L.db(T));
    log('calls', L.calls(T).slice(-300));
  },
  async (open, ck, log) => {   // 2: computer: 5 is on its way and hangs, the full order list, the same list again, 7 typed and saved, then the 5 fails
    const T = await L.begin(open, { phone: false }); await oneReviewed(T); await L.openList(T, ELPIS);
    let n = 0; T.rule = fn => fn === 'mog_save_counts2' && ++n <= 2 && n === 1 ? { pre: 9000, how: 'drop' } : null;
    await L.type(T, CHOP, 5); await sleep(4400);
    await full(T); await sleep(300); await L.openList(T, ELPIS); await sleep(200);
    log('opened again, the box shows', await L.shows(T, CHOP));
    await L.type(T, CHOP, 7); await sleep(4600);
    log('7 typed, 4.6 s later', L.db(T) + ' | queue ' + await L.queue(T));
    await sleep(3500); log('the 5 has failed', L.db(T) + ' | queue ' + await L.queue(T));
    await sleep(3000); await L.tick(T); await L.tick(T);
    ck(/42=7/.test(L.db(T)) && (await L.shows(T, CHOP)) === '7', 'the newer 7 stays', L.db(T) + ' | queue ' + await L.queue(T) + ' | box ' + await L.shows(T, CHOP) + ' | said ' + await L.says(T));
  },
  async (open, ck, log) => {   // 3: a look between midnight and the close; phone away; in the morning typed before the look's answer
    const T = await L.begin(open, {}, DAY + 'T23:58:00'); await L.openList(T);
    await L.clock(T, NEXT + 'T00:05:00'); await sleep(3200); await L.tick(T);
    L.close(T); await L.clock(T, NEXT + 'T08:00:00'); await sleep(3200);
    T.rule = fn => fn === 'mog_snapshot2' ? { post: 2500 } : null;
    await L.mark(T); T.tick(); await sleep(200); await L.type(T, CHOP, 0); await sleep(8500);
    const s = await L.says(T);
    ck(!/weren.t ordered|after their day/.test(s), 'typed this morning: no "too late" message', s);
    log('database', L.db(T) + ' | queue ' + await L.queue(T) + ' | box ' + await L.shows(T, CHOP));
  }
], 2);
