'use strict';
// The open list's vendor is removed: what is saved, what is said, what comes back.
const H = require('./h.js');
const { run, sleep, box, blur, openList, type, val, list, text, back, card, cards, said, saved, rename, remove, signal, top, queue, drafts, ELPIS, RAM, CHOP, NAP, DAY } = H;
const NEW = 'Elpis Foods', WEB = 'Webstaurant';
const screen = T => T.page.evaluate(() => { const v = Array.from(document.querySelectorAll('.screen')).filter(x => getComputedStyle(x).display !== 'none' && x.id !== 'screen-main' && x.id !== 'screen-pin').map(x => x.id).join('+'), m = document.querySelector('#modal'); return v + (m && m.style.display === 'block' ? ' + a question "' + m.innerText.replace(/\s+/g, ' ').trim().slice(0, 60) + '"' : ''); });
const end = async (T, t0) => '\n        filed: ' + saved(T) + '; waiting: ' + await queue(T) + '; drafts: ' + ((await drafts(T)).join(' ; ') || 'none') +
  '\n        on screen: ' + await screen(T) + ': ' + await list(T) + '; on top: "' + await top(T) + '"; Today: ' + await cards(T) + '\n        said: ' + await said(T, t0);
const start = async (open, opts) => { const T = await open(opts || { phone: true }); await T.start(); await openList(T); await sleep(3500); return T; };
const undo = T => { const r = T.sb.handle('mog_editor_undo', { p_token: H.editor(T), p_change_id: T.s.changeLog[T.s.changeLog.length - 1].id, p_by: 'Sam' }); if (!r.ok) throw new Error('not undone: ' + r.error + ' ' + (r.detail || '')); };

const renamedThenRemoved = look => async (open, say) => {
  const T = await start(open); await type(T, RAM, 7); await sleep(4700); await type(T, CHOP, 4);
  const t0 = Date.now(); rename(T, NEW); if (look) { await T.tick(); await sleep(800); } remove(T, NEW); await T.tick(); await sleep(1500);
  await sleep(6500); await T.tick(); await sleep(5000);
  say(/was removed/.test(await said(T, t0)) && await top(T) === "Today's orders", 'renamed and then removed, ' + (look ? 'with' : 'without') + ' a look in between', await end(T, t0));
};
const madeAgain = how => async (open, say) => {
  const T = await start(open); await type(T, CHOP, 4); await sleep(4700); await type(T, RAM, 7); await sleep(300);
  const t0 = Date.now(); remove(T, ELPIS); await T.tick(); await sleep(2500);
  const mid = await end(T, t0);
  undo(T); await sleep(3100); await T.tick(); await sleep(1500);
  const c = await cards(T); await openList(T); await sleep(1500); const l = await list(T);
  const t1 = Date.now(); await sleep(6000); await T.tick(); await sleep(900);
  say(saved(T) === ELPIS + ' 34=7, ' + ELPIS + ' 42=4', 'removed with a number typed and not saved (7), then the removal undone, the list opened again: ' + l, mid + '\n        then Today: ' + c + '\n        6 s later' + await end(T, t1));
};
const removedWaiting = online => async (open, say) => {
  const T = await start(open);
  if (online) T.fail = () => 'drop'; else await signal(T, false);
  await type(T, RAM, 7); await sleep(5000);
  const t0 = Date.now(), w = await queue(T); remove(T, ELPIS);
  if (online) T.fail = null; else await signal(T, true);
  await T.tick(); await sleep(3000); await T.tick(); await sleep(4000);
  say(/was removed/.test(await said(T, t0)), 'removed while a count waits (' + w + '), ' + (online ? 'the phone thinking it is online' : 'no signal, then back'), await end(T, t0));
};
const moment = what => async (open, say) => {      // the list of another vendor opened in the very moment
  const T = await start(open, { width: 1360, height: 900 }); await type(T, RAM, 7); await sleep(300);
  const t0 = Date.now(); if (what === 'removed') remove(T, ELPIS); else rename(T, NEW);
  T.late = fn => (/snapshot/.test(fn) ? 800 : 0);
  await T.tick(); await sleep(400);
  await card(T, WEB); await sleep(500);
  const asked = await screen(T); await T.page.evaluate(() => { const m = document.querySelector('#modal'); if (m && m.style.display === 'block') document.querySelector('#modal-confirm').click(); });
  await sleep(2500); T.late = null; await T.tick(); await sleep(1500); await T.tick(); await sleep(1500);
  say(await top(T) === WEB && /50/.test(await list(T)) && (what === 'removed' || saved(T) === NEW + ' 34=7'), 'computer: another list opened at the very moment it is found ' + what + ' (' + asked + ')', await end(T, t0));
};
const onReview = async (open, say) => {
  const T = await start(open); await type(T, RAM, 0); await T.page.click('#review-btn'); await sleep(1500);
  const t0 = Date.now(); remove(T, ELPIS); await T.tick(); await sleep(1500); await sleep(3000);
  say(/was removed/.test(await said(T, t0)) && await top(T) === "Today's orders", 'removed while on Review', await end(T, t0));
};
const question = async (open, say) => {
  const T = await start(open); await type(T, RAM, 7); await sleep(100);
  const t0 = Date.now(); remove(T, ELPIS); T.late = fn => (/snapshot/.test(fn) ? 600 : 0);
  await T.tick(); await sleep(100); await back(T); await sleep(1500); T.late = null;      // "Save your changes?" is there when the answer comes
  const q = await screen(T);
  await T.page.evaluate(() => document.querySelector('#modal-confirm').click()); await sleep(3500);
  await T.tick(); await sleep(1500);
  say(true, 'removed, the answer comes while "' + q + '" is there, then Save', await end(T, t0));
};
const CASES = { a: [renamedThenRemoved(true), renamedThenRemoved(false), madeAgain(), removedWaiting(true), removedWaiting(false)],
  b: [moment('removed'), moment('renamed'), onReview, question] };
run('g6_removed_' + process.argv[4], CASES[process.argv[4]], 3);
