'use strict';
// Round 4: a save that arrives after its day closed. Shared by q1 to q4.
const L = require('./lib.js');
const { sleep, DAY, NEXT, NEXT2, WEB, NAPKINS } = L;
const A = 'Adams Produce', B = 'Baldor', a1 = L.own(A, 1), a2 = L.own(A, 2), a3 = L.own(A, 3), b1 = L.own(B, 1), b2 = L.own(B, 2);
const pars = T => { L.big(T, 3); T.theirs(t => t.items.forEach(i => { i.par = 10; })); };
const modalYes = async T => { if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm'); };
const marked = async T => { L.other(T).count(WEB, NAPKINS, 1); await sleep(3200); await L.tick(T);
  await T.page.evaluate(v => document.querySelector('.pill-mark[data-mark-vendor="' + v + '"]').click(), WEB); await sleep(250); await modalYes(T); await sleep(2600); };
const full = T => T.page.evaluate(() => { const b = document.getElementById('view-full-btn'); if (b) b.click(); return !!b; });
const dd = d => (d === DAY ? 'day' : d === NEXT ? 'next day' : d === NEXT2 ? 'day after' : String(d));
// The lists this phone keeps for no signal: whose, of which day, with which number of a1 / b1.
const kept = async T => (await T.page.evaluate(([x, y]) => Object.keys(localStorage).map(k => { try { const e = JSON.parse(localStorage.getItem(k)); if (!e || !e.data || !Array.isArray(e.data.items)) return null;
  const i = e.data.items.find(o => o.id === x || o.id === y); return i ? [i.id.slice(-2), e.date, i.onHand] : null; } catch (z) { return null; } }).filter(Boolean).sort(), [a1, b1])).map(r => r[0] + ' ' + dd(r[1]) + ' ' + r[2]).join(', ') || 'none';
const drafts = async T => (await T.page.evaluate(() => Object.keys(localStorage).filter(k => /_draft_/.test(k)).map(k => [k.replace(/^.*_draft_/, ''), localStorage.getItem(k)]))).map(r => dd(r[0].slice(0, 10)) + ' ' + r[0].slice(11).split(' ')[0] + ' ' + r[1]).join(', ') || 'none';
const waits = async T => (await L.queue(T)).split(DAY).join('day').split(NEXT2).join('day after').split(NEXT).join('next day');
const nums = T => T.page.evaluate(() => Array.from(document.querySelectorAll('#view-count .item[data-id]')).map(e => e.getAttribute('data-id').slice(-2) + '=' + ((e.querySelector('.step-val') || {}).value || '')).join(' ') || 'no rows');
const nowOpen = async T => { const v = await L.view(T); return v + (/count/.test(v) ? ' (' + (await nums(T)) + ')' : /review|recap/.test(v) ? ' (' + (await L.text(T, /recap/.test(v) ? '#view-recap' : '#view-review')).slice(0, 170) + ')' : ' (' + (await L.hero(T)) + '; ' + (await L.card(T, A)).slice(0, 60) + ')'); };
// Everything that could show, keep or send on a wrong day, in one line each.
const look = async (T, log, what) => { log(what + ': on screen', await nowOpen(T)); log(what + ': waits', await waits(T)); log(what + ': kept', await kept(T) + ' | drafts ' + await drafts(T)); };
// 11:58 PM, list A open; a1=7 typed; the store closes while its save is on its way, so it comes too late.
// o.at: the phone's clock then (default 12:01 AM of the new day); o.after(T, n): run when the server has taken save n.
const lateSave = async (open, o) => {
  o = o || {};
  const T = await L.begin(open, { phone: !o.desk, before: T => { pars(T); if (o.before) o.before(T); } }, o.from || DAY + 'T23:58:00');
  L.other(T).count(A, a2, 4); L.other(T).count(B, b1, 5);
  if (o.marked) await marked(T); else { await sleep(3300); await L.tick(T); }
  await L.openList(T, A); await sleep(700); if (o.ready) await o.ready(T);
  let k = 0;
  T.rule = (fn, b, n) => { const own = o.rule && o.rule(fn, b, n, T); return own || (fn === 'mog_save_counts2' ? { through: true } : null); };
  T.before = fn => { if (fn === 'mog_save_counts2' && !T.closed) { T.closed = true; L.close(T); if (o.morning) o.morning(T); } };
  T.after = fn => { if (fn === 'mog_save_counts2') { k++; if (o.after) o.after(T, k); } };
  await L.mark(T);
  await L.type(T, a1, 7); if (o.typed) await o.typed(T);
  await L.clock(T, o.at || NEXT + 'T00:01:00');
  await sleep(o.wait === undefined ? 4800 : o.wait);
  return T;
};
const day = (T, d) => L.counts(T, d).replace(/ \((Ana|[^)]*)\)/g, '');
const both = T => 'day: ' + day(T, DAY) + ' | next day: ' + day(T, NEXT) + (T.s.counts.get && T.s.counts.get(NEXT2) ? ' | day after: ' + day(T, NEXT2) : '');
const go = (name, CASES, width) => { const names = (process.env.CASES ? process.env.CASES.split(',') : Object.keys(CASES)); if (process.env.LIST) return Object.keys(CASES).forEach((n, i) => console.log(i, n));
  return L.run(name, names.map(n => (open, ck, log) => CASES[n](open, (ok, w, s) => ck(ok, n + ': ' + w, s), (w, s) => log(n + ': ' + w, s))), Number(process.env.WIDTH || width || 2)); };
module.exports = Object.assign({}, L, { L, A, B, a1, a2, a3, b1, b2, pars, marked, modalYes, full, kept, drafts, waits, nums, nowOpen, look, lateSave, day, both, go, dd });
