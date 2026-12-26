'use strict';
// The last number is typed and the phone goes into the pocket with a weak signal; its save hasn't come back yet. The
// system closes the app in the background (no page code runs any more). 0: opened the next morning. 1: an hour later.
const L = require('./lib.js');
const { run, sleep, DAY, NEXT, CHOP, RAM, ELPIS } = L;
const vis = (T, v) => T.page.evaluate(x => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const killed = (n, at, closed) => async (open, ck, log) => {
  const T = await L.begin(open, {}, DAY + 'T21:58:00');
  await L.openList(T, ELPIS); await L.type(T, RAM, 3); await sleep(4700);
  T.asleep = new Promise(() => {}); T.rule = () => ({ how: 'gate-drop' });
  await L.type(T, CHOP, 5); await vis(T, 'hidden'); await sleep(400);
  const kept = await L.queue(T), drafts = await T.page.evaluate(() => Object.keys(localStorage).filter(k => /draft_/.test(k)).map(k => k.replace(/^.*draft_/, '') + ' ' + localStorage.getItem(k)).join(' ; ') || 'none');
  const p = await T.ctx.newPage();                                  // the system starts it anew later on
  await T.page.close({ runBeforeUnload: false });
  T.page = p; p.setDefaultTimeout(9000);
  if (closed) L.close(T);
  T.rule = null;
  await T.ctx.addInitScript(l => { if (window.top === window) { const R = Date.__real; window.__shift = new R(l).getTime() - R.now(); } }, at);
  await p.goto(T.home, { waitUntil: 'load' });
  await p.waitForFunction(() => getComputedStyle(document.getElementById('screen-pin')).display !== 'none' || getComputedStyle(document.getElementById('screen-main')).display !== 'none');
  await sleep(500);
  if (await p.evaluate(() => getComputedStyle(document.getElementById('screen-pin')).display !== 'none')) { await p.fill('#pin-input', '2222'); await p.click('#pin-submit'); }
  await p.waitForFunction(() => getComputedStyle(document.getElementById('screen-main')).display !== 'none' && !document.getElementById('transition-overlay').classList.contains('open'));
  await sleep(1500);
  const card = await L.card(T), when = await p.evaluate(() => new Date().toString().slice(0, 21));
  await L.openList(T, ELPIS); await sleep(700);
  const box = await L.shows(T, CHOP); await sleep(4800);
  const said = await L.says(T), all = L.db(T);
  ck(/42=5/.test(all) || /weren.t ordered/.test(said), n + ': the last number is with the store, or the person hears it is not',
     'when the app was closed it kept: queue ' + kept + ', draft ' + drafts + ' | opened ' + when + ' | card: ' + card + ' | the box: "' + box + '" | ' + all + ' | says ' + said);
};
const home = f => async (open, ck, log) => f(async o => { const T = await open(o); const g = T.goto; T.goto = async (at, h) => { const r = await g(at, h); T.home = T.page.url().split('?')[0]; return r; }; return T; }, ck, log);
run('s8_killed', [home(killed('0 opened the next morning', NEXT + 'T10:00:00', true)), home(killed('1 opened an hour later', DAY + 'T23:00:00', false))], 2);
