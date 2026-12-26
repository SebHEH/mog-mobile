'use strict';
// Round 3: the lists kept in memory, 'news' that should be seen, a refused number, last night's draft.
const L = require('./lib.js');
const { sleep, DAY, NEXT, ELPIS, WEB, CHOP, NAPKINS, RAM } = L;
const A = 'Adams Produce', B = 'Baldor', a1 = L.own(A, 1), a2 = L.own(A, 2), b1 = L.own(B, 1);
const pars = T => { L.big(T, 3); T.theirs(t => t.items.forEach(i => { i.par = 10; })); };
const marked = async T => { L.other(T).count(WEB, NAPKINS, 1); await sleep(3200); await L.tick(T);
  await T.page.evaluate(v => document.querySelector('.pill-mark[data-mark-vendor="' + v + '"]').click(), WEB); await sleep(250);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm'); await sleep(2600); };
const full = T => T.page.evaluate(() => { const b = document.getElementById('view-full-btn'); if (b) b.click(); return !!b; });
const tap = (T, v) => T.page.evaluate(n => document.querySelector('.vendor-card[data-vendor="' + n + '"]').click(), v);
const recap = async (T, n) => (await L.view(T)) + ': ' + (await L.text(T, '#view-recap')).slice(0, n || 230);
const has = async (T, name) => T.page.evaluate(n => (new RegExp(n + '.{0,40}', 'i').exec(document.getElementById('view-recap').innerText.replace(/\s+/g, ' ')) || ['no ' + n])[0], name);
const timed = T => T.page.evaluate(() => { const l = (window.__toasts || []).filter(x => x.at >= (window.__from || 0)); return l.map((x, i) => '"' + x.text + '" for ' + (i + 1 < l.length ? ((l[i + 1].at - x.at) / 1000).toFixed(1) + ' s' : 'its time')).join(' ; ') || '-'; });
const CASES = {};

// The full order list on a computer with no signal, when one list was counted and saved before it went.
CASES.kept = async (open, ck, log) => {
  const T = await L.begin(open, { phone: false, before: pars }); await marked(T);
  await L.openList(T, A); await L.type(T, a1, 3); await sleep(4800);          // saved by itself, with signal
  await L.openList(T, B); await sleep(500);
  await L.signal(T, false); await sleep(300); await L.type(T, b1, 2);
  await full(T); await sleep(2500);
  ck(/Adams item 1.{0,30}3 on hand 7/i.test(await recap(T, 2000)) && /Baldor item 1.{0,30}2 on hand 8/i.test(await recap(T, 2000)), 'computer: one list counted with signal, another with none: the full order list opens with both', await recap(T));
};
// The same, nothing typed since the signal went.
CASES.keptnone = async (open, ck, log) => {
  const T = await L.begin(open, { phone: false, before: pars }); await marked(T);
  await L.openList(T, A); await L.type(T, a1, 3); await sleep(4800);
  await L.signal(T, false); await sleep(300);
  await full(T); await sleep(2500);
  ck(/Adams item 1.{0,30}3 on hand 7/i.test(await recap(T, 2000)), 'computer: counted with signal, then none: the full order list opens', await recap(T));
};
// The same on a phone: counted with signal, Back to Today, the signal goes, the button.
CASES.keptphone = async (open, ck, log) => {
  const T = await L.begin(open, { before: pars }); await marked(T);
  await L.openList(T, A); await L.type(T, a1, 3); await L.back(T); await sleep(1500);
  await L.signal(T, false); await sleep(300);
  await L.openList(T, B); await L.type(T, b1, 2); await L.back(T); await sleep(900);
  const b = await full(T); await sleep(2500);
  ck(/Adams item 1.{0,30}3 on hand 7/i.test(await recap(T, 2000)) && /Baldor item 1.{0,30}2 on hand 8/i.test(await recap(T, 2000)), 'phone: one list counted with signal, another with none: the full order list opens with both', b + ' ' + await recap(T));
};
// Someone else counts the same list while this phone's count waits; the signal is back.
CASES.older = async (open, ck, log) => {
  const T = await L.begin(open, { before: pars }); await marked(T);
  await L.openList(T, A); await L.signal(T, false); await sleep(200); await L.type(T, a1, 3); await L.back(T); await sleep(600);
  L.other(T).count(A, a2, 6);                                                  // Ana, on her phone
  await L.openList(T, A); log('no signal, opened again', await L.shows(T, a1) + '/' + await L.shows(T, a2)); await L.back(T); await sleep(300);
  await L.signal(T, true); await L.online(T); await sleep(2600);
  const q = await L.queue(T);
  await tap(T, A); await sleep(120); const at0 = await L.shows(T, a2).catch(() => '?'); await sleep(1500); const at1 = await L.shows(T, a2);
  ck(at1 === '6', 'signal back, the list opened again shows what Ana counted', 'queue ' + q + '; at once "' + at0 + '", 1.5 s later "' + at1 + '"');
  await L.back(T); await sleep(700);
  L.other(T).count(A, a2, 8); await sleep(3400);
  const b = await full(T); await sleep(60); const r0 = await has(T, 'Adams item 2'); await sleep(2200); const r1 = await has(T, 'Adams item 2');
  ck(/8 on hand 2/.test(r1), 'and the full order list', b + ' at once "' + r0 + '", 2 s later "' + r1 + '"');
};
// Counts wait from last night, the phone put away; this morning with no signal: whose numbers does an opened list show?
for (const back of [false, true]) CASES['night' + (back ? 'on' : 'off')] = async (open, ck, log) => {
  const T = await L.begin(open, { before: pars }); await marked(T);
  await L.openList(T, A); await L.type(T, a2, 6); await sleep(4800); await L.signal(T, false); await sleep(200); await L.type(T, a1, 3); await L.back(T); await sleep(600);
  L.close(T); await L.clock(T, NEXT + 'T09:00:00'); await L.mark(T);
  if (back) { await L.signal(T, true); await L.online(T); await sleep(300); }
  await L.tick(T, back ? 2600 : 900);
  await L.openList(T, A); await sleep(back ? 1500 : 500);
  const a = await L.shows(T, a1), b = await L.shows(T, a2);
  (back ? ck : (x, w, s) => log(w, s))(a === '' && b === '', 'a count waits since last night, opened this morning ' + (back ? 'with the signal back' : 'with no signal') + ': the list shows', '"' + a + '" and "' + b + '"; said ' + await L.says(T) + '; ' + L.db(T));
  if (!back) { await L.back(T); await sleep(300); const f = await full(T); await sleep(900); log('and the full order list', f + ' ' + await recap(T)); }
};
// "Couldn't save. Try again.", then the signal goes and it's pressed again: "Saved offline" is what is true.
CASES.news1 = async (open, ck, log) => {
  const T = await L.begin(open, { before: pars }); await L.openList(T, A);
  T.rule = (fn, b, n) => (fn === 'mog_save_counts2' ? { how: 500 } : null); await L.type(T, a1, 3); await L.mark(T);
  await T.page.click('#save-continue-btn'); await sleep(1500); const one = await L.toast(T);
  T.rule = null; await L.signal(T, false); await T.page.click('#save-continue-btn'); await sleep(900); const two = await L.toast(T); await sleep(2600); const three = await L.toast(T);
  ck(/offline/i.test(await timed(T)), 'phone: refused, then no signal and Save for later pressed again: "Saved offline" is seen', 'first "' + one + '", after the second press "' + two + '", 2.6 s later "' + three + '"; all: ' + await timed(T) + '; waits ' + await L.queue(T) + '; on ' + await L.view(T));
};
// The refusal is on screen when the signal comes back and what waited is sent.
CASES.news2 = async (open, ck, log) => {
  const T = await L.begin(open, { before: pars }); await L.openList(T, A); await L.signal(T, false); await L.type(T, a1, 3); await L.back(T); await sleep(500);
  L.close(T); await L.clock(T, NEXT + 'T09:00:00'); await L.openList(T, B); await L.type(T, b1, 2); await T.page.click('#save-continue-btn'); await sleep(2500); await L.mark(T);
  await L.signal(T, true); await L.online(T); await sleep(3500);
  log('last night\'s and this morning\'s waited, the signal is back', await timed(T) + '; waits ' + await L.queue(T) + '; ' + L.db(T));
};
// Nine seconds of "weren't ordered", and a count typed and saved with no signal under it: is it said at all?
CASES.news3 = async (open, ck, log) => {
  const T = await L.begin(open, { before: pars }); await L.openList(T, A);
  T.rule = (fn, b, n) => (fn === 'mog_save_counts2' && n === 1 ? { pre: 1500 } : null);
  await L.type(T, a1, 3); await L.mark(T); const go = T.page.click('#save-continue-btn'); await sleep(600); L.close(T); await L.clock(T, NEXT + 'T00:01:00'); await go; await sleep(2600);
  const one = await L.toast(T); await L.signal(T, false); await L.openList(T, B); await L.type(T, b1, 2); await T.page.click('#save-continue-btn'); await sleep(1500); const two = await L.toast(T), st = await L.strip(T);
  log('"weren\'t ordered" on screen, another list saved with no signal', 'first "' + one + '", then "' + two + '", strip "' + st + '"; waits ' + await L.queue(T) + '; ' + await timed(T));
};
// Last night's draft, opened this morning.
for (const how of ['alone', 'with', 'again', 'offline']) CASES['draft' + how] = async (open, ck, log) => {
  const T = await L.begin(open, { before: pars }); await L.openList(T, A);
  T.rule = fn => (fn === 'mog_save_counts2' ? { how: 500 } : null); await L.type(T, a1, 5); await sleep(4800);   // refused: it stays unsaved, in the draft
  if (how === 'offline') await L.signal(T, false);
  await T.page.reload(); await sleep(2500);                                                                        // the app closed and opened, still last night
  await L.openList(T, A); const night = await L.shows(T, a1);
  L.close(T); await L.clock(T, NEXT + 'T09:00:00'); T.rule = null; await L.mark(T);
  if (how === 'with') await L.type(T, a2, 7);
  if (how === 'again') await L.type(T, a1, 4);
  if (how === 'offline') { await L.type(T, a2, 7); await sleep(4800); await L.signal(T, true); await L.online(T); await sleep(3000); }
  else { await T.page.click('#save-continue-btn'); await sleep(3500); }
  log('a draft of last night on the open list, the morning after, ' + how, 'it showed "' + night + '"; ' + L.db(T) + '; ' + await timed(T) + '; waits ' + await L.queue(T));
};
// The same draft, the list closed all night and opened this morning.
for (const off of [false, true]) CASES['closed' + (off ? 'off' : 'on')] = async (open, ck, log) => {
  const T = await L.begin(open, { before: pars }); await L.openList(T, A);
  T.rule = fn => (fn === 'mog_save_counts2' ? { how: 500 } : null); await L.type(T, a1, 5); await sleep(4800);
  if (off) await L.signal(T, false);
  L.close(T); await L.clock(T, NEXT + 'T09:00:00'); T.rule = null; await T.page.reload(); await sleep(2500); await L.mark(T);
  await L.openList(T, A); await sleep(1200); const am = await L.shows(T, a1); await L.type(T, a2, 7); await sleep(4800);
  if (off) { await L.signal(T, true); await L.online(T); await sleep(3000); }
  log('a draft of last night, the app opened again this morning ' + (off ? 'with no signal' : 'with signal'), 'the list shows "' + am + '"; ' + L.db(T) + '; ' + await timed(T) + '; waits ' + await L.queue(T));
};
const names = process.env.CASES ? process.env.CASES.split(',') : Object.keys(CASES);
L.run('p2', names.map(n => (open, ck, log) => CASES[n](open, (ok, w, s) => ck(ok, n + ': ' + w, s), (w, s) => log(n + ': ' + w, s))), Number(process.env.WIDTH || 2));
