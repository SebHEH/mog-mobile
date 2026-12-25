'use strict';
// A normal evening, no midnight: the same steps on both builds, every message and every number printed, to be compared line by line.
//   node _preview/r2_day/j_walk.js rprfo . > new.txt ; ... <OLD folder> > old.txt ; diff
const D = require('./day.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY } = D;
const PC = { width: 1360, height: 900 };
const pc = T => T.page.evaluate(() => matchMedia('(min-width: 900px)').matches);
const walk = (what, how) => async (open, say) => {
  const T = await D.watch(await open(how)); const A = D.ana(T); const desk = how !== PC ? false : true;
  const log = []; let n = 0;
  const step = async (name, more) => {
    const t = (await D.texts(T)).join(' ; ') || '-';
    log.push('  ' + what + ' ' + String(++n).padStart(2) + ' ' + name + ' | says: ' + t + (more ? ' | ' + more : ''));
    await D.mark(T);
  };
  const looks = async () => { await sleep(3100); await T.tick(); await sleep(700); };
  const openList = async v => { await T.page.click('.vendor-card[data-vendor="' + v + '"]'); await sleep(400); if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) { log.push('  ' + what + '    (asks: ' + (await D.text(T.page.mainFrame(), '#modal')).slice(0, 110) + ')'); await T.page.click('#modal-confirm'); } await T.page.waitForSelector('#view-count .item .step-val'); await sleep(500); };
  const cards = async () => (await D.hero(T)) + ' / ' + (await D.card(T, ELPIS)) + ' / ' + (await D.card(T, 'Webstaurant'));
  const go = async () => {
  await T.start(); await sleep(600); await D.mark(T);
  await step('Today', await cards());
  await openList(ELPIS); await step('Elpis opened', await D.rows(T));
  await D.type(T, RAM, 0); await D.type(T, CHOP, 0.5); await sleep(4700); await D.blur(T); await step('two counts, saved by themselves', await D.rows(T) + ' | ' + D.allCounts(T));
  T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 3 }], 'Ana'); await looks(); await step('Ana counts Ramekin 3, a look', await D.rows(T));
  A.good(4, RAM); await looks(); await step('Ana sets Ramekin\'s par to 4 for good, a look', await D.rows(T));
  A.today(6, CHOP); await looks(); await step('Ana sets Chopsticks to 6 today, a look', await D.rows(T));
  await looks(); await step('a look with nothing new', await D.rows(T));
  if (!desk) { await D.pull(T); await sleep(1500); await step('pulled down', await D.rows(T)); }
  await D.sheet(T, RAM); await D.save(T, 5, '#qe-today'); await step('Ramekin 5, just today', await D.rows(T) + ' | ' + D.inForce(T, RAM));
  await looks(); await step('a look after it', desk ? await cards() : '');
  await D.sheet(T, RAM); await T.page.click('#qe-normal'); await sleep(300); await D.idle(T); await sleep(400); await step('Ramekin back to normal', await D.rows(T) + ' | ' + D.inForce(T, RAM));
  await D.type(T, RAM, 1); await sleep(300); await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn'); await sleep(400);
  await step('Ramekin 1, Review', (await D.view(T, 'review')).slice(0, 170) + ' | ' + D.allCounts(T));
  await looks(); await step('a look on Review', (await D.view(T, 'review')).slice(0, 60));
  await T.page.click('#markreview-btn'); await sleep(300); await T.page.click('#modal-confirm'); await sleep(3400); await step('approved', await cards() + ' | ' + (await D.store(T, 'reviewed')));
  await looks(); await step('a look on Today', await cards());
  await openList('Webstaurant'); await step('Webstaurant opened', await D.rows(T));
  await D.type(T, NAPKINS, 0); await sleep(200); await T.page.click('#save-continue-btn'); await sleep(3000); await step('one count, Save for later', await cards() + ' | ' + D.allCounts(T));
  await openList(ELPIS); await step('Elpis again', await D.rows(T));
  await D.offline(T, true); await sleep(200); await D.type(T, CHOP, 2); await sleep(4700); await D.blur(T); await step('no signal, a count', await D.rows(T));
  await D.offline(T, false); await sleep(1500); await step('signal back', D.allCounts(T));
  await looks(); await step('a look after it', await D.rows(T) + ' | drafts ' + (await D.store(T, 'draft_')) + ' | flags ' + (await D.store(T, 'reviewed')));
  T.s.state.emergencyOverride = true; await looks(); await step('Override on, a look', (await D.view(T, 'count')).slice(0, 110));
  await T.page.click('.ovr-chip[data-mult="3"]'); await sleep(300); await D.idle(T); await sleep(500); await step('a day picked', (await D.view(T, 'count')).slice(0, 40).replace(/until \w+/, 'until a day') + ' | ' + await D.rows(T));
  await looks(); await step('a look after it', '');
  await D.back(T); await sleep(2400); await step('back to Today', await cards());
  await T.page.reload({ waitUntil: 'load' }); await sleep(2600); await D.mark(T); await openList(ELPIS); await looks(); await step('the page loaded again, Elpis, a look', await D.rows(T));
  };
  let bad = '';
  try { await go(); } catch (e) { bad = String(e.message).split('\n')[0] + ' / on screen: ' + (await T.page.evaluate(() => ['today','count','review'].filter(v => { const e = document.getElementById('view-' + v); return e && e.offsetParent; }).map(v => v + ': ' + document.getElementById('view-' + v).innerText.slice(0, 160)).join(' || '))).replace(/\s+/g, ' '); }
  say(!bad, what + ': the whole evening', bad + '\n' + log.join('\n'));
};
run('j_walk', [walk('phone', { phone: true }), walk('computer', PC)]);
