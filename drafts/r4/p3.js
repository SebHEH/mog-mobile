'use strict';
// Round 3, second set: older counts shown longer, a message swallowed, last night's draft with no signal.
const L = require('./lib.js');
const { sleep, DAY, NEXT, ELPIS, WEB, CHOP, NAPKINS, RAM } = L;
const A = 'Adams Produce', B = 'Baldor', a1 = L.own(A, 1), a2 = L.own(A, 2), b1 = L.own(B, 1);
const pars = T => { L.big(T, 3); T.theirs(t => t.items.forEach(i => { i.par = 10; })); };
const modalYes = async T => { if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm'); };
const marked = async T => { L.other(T).count(WEB, NAPKINS, 1); await sleep(3200); await L.tick(T);
  await T.page.evaluate(v => document.querySelector('.pill-mark[data-mark-vendor="' + v + '"]').click(), WEB); await sleep(250); await modalYes(T); await sleep(2600); };
const full = T => T.page.evaluate(() => { const b = document.getElementById('view-full-btn'); if (b) b.click(); return !!b; });
const tap = (T, v) => T.page.evaluate(n => document.querySelector('.vendor-card[data-vendor="' + n + '"]').click(), v);
const recap = async (T, n) => (await L.view(T)) + ': ' + (await L.text(T, '#view-recap')).slice(0, n || 230);
const has = (T, name) => T.page.evaluate(n => (new RegExp(n + '.{0,24}', 'i').exec(document.getElementById('view-recap').innerText.replace(/\s+/g, ' ')) || ['no ' + n])[0], name);
const timed = T => T.page.evaluate(() => { const l = (window.__toasts || []).filter(x => x.at >= (window.__from || 0)); return l.map((x, i) => '"' + x.text + '" for ' + (i + 1 < l.length ? ((l[i + 1].at - x.at) / 1000).toFixed(1) + ' s' : 'its time')).join(' ; ') || '-'; });
const looks = async (T, n) => { for (let i = 0; i < n; i++) { await sleep(3300); await L.tick(T); } };
const CASES = {};

CASES.kepttick = async (open, ck) => {   // counted with signal, two looks, then none
  const T = await L.begin(open, { phone: false, before: pars }); await marked(T);
  await L.openList(T, A); await L.type(T, a1, 3); await sleep(4800); await L.openList(T, B); await looks(T, 2); await sleep(1500);
  await L.signal(T, false); await sleep(300); await L.type(T, b1, 2); await full(T); await sleep(2500);
  ck(/Adams item 1.{0,30}3 on hand 7/i.test(await recap(T, 2000)), 'computer: counted with signal, two looks, then none: the full order list opens', await recap(T));
};
CASES.older = async (open, ck) => {   // Ana counts the same list while this phone's count waits
  const T = await L.begin(open, { before: pars }); await marked(T);
  await L.openList(T, A); await L.signal(T, false); await sleep(200); await L.type(T, a1, 3); await L.back(T); await sleep(600);
  L.other(T).count(A, a2, 6); await L.signal(T, true); await L.online(T); await looks(T, 2); await sleep(1500);
  await tap(T, A); await sleep(150); const at0 = await L.shows(T, a2).catch(() => '?'); await sleep(1500); const at1 = await L.shows(T, a2); await sleep(2000); await L.tick(T); const at2 = await L.shows(T, a2);
  ck(at0 === '6', 'phone: signal back, Today looked twice, the list opened: Ana\'s count is there at once', 'at once "' + at0 + '", 1.7 s "' + at1 + '", after the next look "' + at2 + '"');
};
CASES.olderdesk = async (open, ck, log) => {   // the same on a computer
  const T = await L.begin(open, { phone: false, before: pars }); await marked(T);
  await L.openList(T, A); await L.signal(T, false); await sleep(200); await L.type(T, a1, 3); await sleep(4800);
  L.other(T).count(A, a2, 6); await L.openList(T, B); await sleep(300);
  await L.signal(T, true); await L.online(T); await looks(T, 2); await sleep(1500);
  await full(T); await sleep(80); const r0 = await has(T, 'Adams item 2'); await sleep(2200); const r1 = await has(T, 'Adams item 2');
  log('computer: signal back, two looks, the full order list', 'at once "' + r0 + '", 2 s later "' + r1 + '"');
  await tap(T, A); await sleep(150); const at0 = await L.shows(T, a2).catch(() => '?'); await sleep(2000); await L.tick(T); const at2 = await L.shows(T, a2);
  ck(at0 === '6', 'computer: and the list opened again', 'at once "' + at0 + '", after the next look "' + at2 + '"');
};
CASES.olderfull = async (open, ck) => {   // on a phone: straight to the full order list, once the signal is back
  const T = await L.begin(open, { before: pars }); await marked(T);
  await L.openList(T, A); await L.signal(T, false); await sleep(200); await L.type(T, a1, 3); await L.back(T); await sleep(600);
  L.other(T).count(A, a2, 6); await L.signal(T, true); await L.online(T); await looks(T, 2); await sleep(1500);
  T.rule = fn => (fn === 'mog_snapshot2' ? { post: 6000 } : null);   // a slow line: how long is the older one on screen?
  await full(T); await sleep(300); const r0 = await has(T, 'Adams item 2'); await sleep(3000); const r1 = await has(T, 'Adams item 2'); await sleep(5500); const r2 = await has(T, 'Adams item 2');
  ck(/6 on hand 4/.test(r0), 'phone: signal back, two looks, the full order list on a slow line has Ana\'s count at once', 'at once "' + r0 + '", 3 s "' + r1 + '", 9 s "' + r2 + '"');
};
CASES.news1 = async (open, ck) => {   // refused, then no signal and pressed again
  const T = await L.begin(open, { before: pars }); await L.openList(T, A);
  T.rule = fn => (fn === 'mog_save_counts2' ? { how: 500 } : null); await L.type(T, a1, 3); await L.mark(T);
  await T.page.click('#save-continue-btn'); await sleep(1500); T.rule = null; await L.signal(T, false); await T.page.click('#save-continue-btn'); await sleep(3500);
  ck(/Saved offline/i.test(await timed(T)), 'phone: refused, then no signal and Save for later again: "Saved offline" is seen', await timed(T) + '; waits ' + await L.queue(T) + '; on ' + await L.view(T));
};
CASES.news4 = async (open, ck) => {   // a par that can't be saved with no signal, then a count
  const T = await L.begin(open, { before: pars }); await L.openList(T, A); await L.signal(T, false); await sleep(200);
  await L.sheet(T, a2); await T.page.fill('#qe-par', '5'); await L.mark(T); await T.page.click('#qe-today'); await sleep(250); await modalYes(T);
  await sleep(900); const one = await L.toast(T), open2 = await T.page.evaluate(() => { const w = document.getElementById('qe-backdrop'); if (w) w.remove(); return !!w; });
  await L.type(T, a1, 3); await T.page.click('#save-continue-btn'); await sleep(3500);
  ck(/Saved offline/i.test(await timed(T)), 'phone: a par not saved with no signal, then a count and Save for later: "Saved offline" is seen', 'first "' + one + '"' + (open2 ? ' (sheet open)' : '') + '; all: ' + await timed(T) + '; waits ' + await L.queue(T) + '; on ' + await L.view(T));
};
CASES.news5 = async (open, ck) => {   // "Couldn't save", the signal goes, Back with Save
  const T = await L.begin(open, { before: pars }); await L.openList(T, A);
  T.rule = (fn, b, n) => (fn === 'mog_save_counts2' ? (n === 1 ? { how: 500 } : { how: 'drop' }) : null); await L.type(T, a1, 3); await L.mark(T);
  await T.page.click('#review-btn'); await sleep(900); await T.page.click('#review-btn'); await sleep(3500);
  ck(/Saved offline/i.test(await timed(T)), 'phone: Review refused, pressed again on a line that drops it: "Saved offline" is seen', await timed(T) + '; waits ' + await L.queue(T) + '; on ' + await L.view(T));
};
const draft = async (open, before) => {   // last night's number refused all evening: only in the draft
  const T = await L.begin(open, { before: pars }); await L.openList(T, A);
  T.rule = fn => (fn === 'mog_save_counts2' ? { how: 500 } : null); await L.type(T, a1, 5); await sleep(4800); if (before) await before(T);
  return T;
};
CASES.draftoffline = async (open, ck, log) => {   // opened again last night; this morning one more typed with no signal
  const T = await draft(open); await T.page.reload(); await sleep(2500); await L.openList(T, A); const night = await L.shows(T, a1);
  await L.signal(T, false); L.close(T); await L.clock(T, NEXT + 'T09:00:00'); T.rule = null; await L.mark(T);
  await L.type(T, a2, 7); await sleep(4800); const waits = await L.queue(T); await L.signal(T, true); await L.online(T); await sleep(3500);
  log('a draft of last night on the open list, one more typed this morning with no signal, then the signal', 'it showed "' + night + '"; waited ' + waits + '; ' + L.db(T) + '; ' + await timed(T) + '; waits ' + await L.queue(T));
};
CASES.closedoff = async (open, ck, log) => {   // the app closed all night, opened this morning with no signal
  const T = await draft(open); L.close(T); await L.clock(T, NEXT + 'T09:00:00'); T.rule = null; await L.signal(T, false, true); await T.page.reload(); await sleep(3500); await T.ctx.setOffline(true); await L.mark(T);
  const v = await L.view(T); await L.openList(T, A); await sleep(700); const am = await L.shows(T, a1); await L.type(T, a2, 7); await sleep(4800); const waits = await L.queue(T);
  await L.signal(T, true); await L.online(T); await sleep(3500);
  log('a draft of last night, the app opened this morning with no signal, one more typed, then the signal', 'opened on ' + v + ', the list shows "' + am + '"; waited ' + waits + '; ' + L.db(T) + '; ' + await timed(T) + '; waits ' + await L.queue(T) + '; the list "' + await L.shows(T, a1) + '/' + await L.shows(T, a2) + '"');
};
CASES.closedagain = async (open, ck, log) => {   // the same, the item of last night typed again
  const T = await draft(open); L.close(T); await L.clock(T, NEXT + 'T09:00:00'); T.rule = null; await L.signal(T, false, true); await T.page.reload(); await sleep(3500); await T.ctx.setOffline(true); await L.mark(T);
  await L.openList(T, A); await sleep(700); await L.type(T, a1, 4); await sleep(4800); const waits = await L.queue(T);
  await L.signal(T, true); await L.online(T); await sleep(3500);
  log('the same, last night\'s item typed again', 'waited ' + waits + '; ' + L.db(T) + '; ' + await timed(T) + '; waits ' + await L.queue(T));
};
// A list whose vendor was removed closes by itself with a number still refused: is anything shut on Today?
CASES.gone = async (open, ck) => {
  const T = await L.begin(open, { before: pars }); await marked(T); await L.openList(T, A);
  T.rule = fn => (fn === 'mog_save_counts2' ? { how: 500 } : null); await L.type(T, a1, 5); await sleep(4800);
  T.theirs(t => { t.vendors = t.vendors.filter(v => v.name !== A); t.pickRows = t.pickRows.filter(p => p.vendor !== A); t.items = t.items.filter(i => i.primaryVendor !== A); });
  await L.tick(T, 2500); const v = await L.view(T), said = await L.toast(T); await L.mark(T);
  T.rule = (fn, b) => (fn === 'mog_save_counts2' && b.p_vendor === A ? { how: 500 } : null);
  const b = await full(T); await sleep(1800); const r = await L.view(T), s1 = await timed(T); await L.mark(T);
  await T.page.evaluate(() => { const x = Array.from(document.querySelectorAll('.tab[data-tab="settings"]')).find(e => e.offsetParent); x.click(); }); await sleep(1500);
  const set = await T.page.evaluate(() => { const e = document.getElementById('view-settings'); return !!(e && e.offsetParent); });
  ck(r === 'recap' && set, 'phone: the list closed because its vendor was removed, its number refused: the full order list and Settings still open', 'closed on ' + v + ' "' + said + '"; the button (' + b + ') opens ' + r + ' "' + s1 + '"; Settings ' + set + ' "' + await timed(T) + '"');
};
const names = process.env.CASES ? process.env.CASES.split(',') : Object.keys(CASES);
L.run('p3', names.map(n => (open, ck, log) => CASES[n](open, (ok, w, s) => ck(ok, n + ': ' + w, s), (w, s) => log(n + ': ' + w, s))), Number(process.env.WIDTH || 2));
