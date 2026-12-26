'use strict';
// Weak signal: the save that went out by itself is still on its way when the person corrects the number and
// presses a button (or puts the phone away). Two saves are out; which value stays?
const L = require('./lib.js');
const { run, sleep, DAY, CHOP, RAM, ELPIS } = L;
const vis = (T, v) => T.page.evaluate(x => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x });
  document.dispatchEvent(new Event('visibilitychange'));
}, v);

// first: what becomes of the first save. then: what the person does after correcting 3 to 5.
const over = (name, first, then) => async (open, ck, log) => {
  const T = await L.begin(open, {}, DAY + 'T20:00:00');
  await L.openList(T, ELPIS);
  let n = 0;
  T.rule = fn => (fn === 'mog_save_counts2' && ++n === 1 ? first : null);
  T.rule.once = true;
  await L.type(T, CHOP, 3);
  await sleep(4500);                                   // the save by itself is out, and hangs
  const out = L.calls(T).split(', ').filter(x => /save/.test(x)).join(', ');
  await L.type(T, CHOP, 5);                            // corrected
  await then(T);
  await sleep(5500);
  await L.tick(T, 900);
  const said = await L.says(T);
  log(name, 'first out: ' + out + ' | all saves: ' + L.calls(T).split(', ').filter(x => /save/.test(x)).join(', '));
  ck(L.counts(T, DAY) === 'Elpis 42=5', name + ': the corrected 5 is what the store has', L.db(T) + ' | waits ' + (await L.queue(T)) + ' | says ' + said);
};
const review = async T => { await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn', { timeout: 12000 }); };
const save = async T => { await T.page.click('#save-continue-btn'); };
const pocket = async T => { await vis(T, 'hidden'); };

run('s2_overtake', [
  over('lost on the way, Review pressed', { how: 'drop', pre: 4000 }, review),
  over('only slow, Review pressed', { pre: 4000 }, review),
  over('lost on the way, Save for later', { how: 'drop', pre: 4000 }, save),
  over('lost on the way, phone put away', { how: 'drop', pre: 4000 }, pocket)
], 2);
