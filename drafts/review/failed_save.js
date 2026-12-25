'use strict';
// A count typed yesterday whose save the server refused, nobody presses anything after midnight:
// what does the new day hold once the server answers again?
//   node _preview/review/failed_save.js rprfo .
const L = require('./lib.js');
const { run, sleep, NEXT, RAM, count, midnight, toast, row } = L;
const counts = T => Array.from(T.s.counts || []).map(([day, m]) => day + ': ' + (Array.from(m.values()).map(c => c.itemId + '=' + c.onHand + (c.id ? ' ' + c.id : '')).join(',') || 'none')).join(' / ') || 'none';
const filed = (T, day) => { const m = (T.s.counts || new Map()).get ? T.s.counts.get(day) : null; return m ? Array.from(m.values()).map(c => (c.itemId || c.id) + '=' + c.onHand).join(',') : ''; };
const one = (how, name) => async (open, say) => {
  const T = await open({ phone: true }); await count(T);
  T.fail = fn => (/save_counts/.test(fn) ? how : null);
  await T.page.fill('.item[data-id="' + RAM + '"] .step-val', '7');
  await T.page.evaluate(() => document.activeElement.blur());
  await sleep(5200);
  const said = await toast(T);
  midnight(T);
  T.s.state.dayOfWeek = new Date(NEXT + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  await sleep(3300); await T.tick(); await sleep(1200);          // the 10-second look, on the new day
  const seen = await row(T, RAM), told = await toast(T);
  T.fail = null; await sleep(6500); await T.tick(); await sleep(900);
  say(!/=7/.test(filed(T, NEXT)), name + ': yesterday\'s count stays out of the new day',
      'said at the failed save "' + said + '" | the look on the new day: row "' + seen + '", said "' + told + '" | the server in the end: ' + counts(T) + ' | said "' + (await toast(T)) + '"');
};
run('failed_save', [one(500, 'the save got a 500'), one('drop', 'no signal (for comparison: queued with its day)')]);
