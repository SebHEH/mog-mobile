'use strict';
// Helpers of the "edits" review: a network with its own clock per call, two phones on one store,
// and every toast and every "Saving..." the page shows, with its time.
const L = require('../review/lib.js');
const { sleep, squash } = L;
if (!process.argv[3] || /^https?:/.test(process.argv[3])) { console.error('give a folder ("." or the old build), never the live address'); process.exit(2); }
const BUILD = /old/.test(process.argv[3]) ? 'OLD' : 'NEW';

// T.pre: ms before the server looks at a call. T.post: ms its answer is on the way back.
// T.rule(fn, body, n) -> { pre, post, how } for one call, or null. how: 'hang' (never answered; h
// 'hangdone': worked out, never answered), 'drop' (lost before the server), 'lost' (done, answer
// lost), 500 (failed before the server did it), 'saved500' (done, then a 500).
// T.before(fn, body) runs just before the server looks: someone else's change at that very moment.
async function wire(T, shared) {
  if (shared) { T.sb = shared.sb; T.s = shared.s; }
  T.net = []; T.n = {}; T.pre = 0; T.post = 0; T.rule = null; T.before = null;
  await T.ctx.addInitScript(() => {
    if (window.top !== window) return;
    window.__seen = [];
    document.addEventListener('DOMContentLoaded', () => {
      const toast = document.getElementById('toast'), busy = document.getElementById('busy-overlay');
      new MutationObserver(() => window.__seen.push([Date.now(), 'toast', toast.textContent.trim()])).observe(toast, { childList: true, characterData: true, subtree: true });
      let was = false;
      new MutationObserver(() => { const on = busy.classList.contains('open'); if (on !== was) { was = on; window.__seen.push([Date.now(), on ? 'busy' : 'free', '']); } }).observe(busy, { attributes: true, attributeFilter: ['class'] });
    });
  });
  await T.ctx.route(/supabase\.co/, async route => {
    const rq = route.request(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const fn = (rq.url().split('/rpc/')[1] || '').replace(/^mog_/, ''), body = JSON.parse(rq.postData() || '{}');
    const n = T.n[fn] = (T.n[fn] || 0) + 1;
    const r = Object.assign({ pre: T.pre, post: T.post, how: null }, T.rule ? T.rule(fn, body, n) : null);
    const e = { fn, n, at: Date.now(), done: null, how: r.how, body };
    T.net.push(e);
    const gone = () => route.abort('internetdisconnected').catch(() => {});
    if (r.how === 'hang') return;   // the app's own 15 s guard ends it
    if (r.pre) await sleep(r.pre);
    if (r.how === 'drop') { e.done = Date.now(); return gone(); }
    if (typeof r.how === 'number') { e.done = Date.now(); return route.fulfill({ status: r.how, contentType: 'text/plain', headers, body: 'down' }).catch(() => {}); }
    if (T.before) T.before(fn, body);
    const ans = T.sb.handle('mog_' + fn, body), out = JSON.stringify(ans);
    e.ok = ans.ok ? 'ok' : ans.error;
    e.looked = Date.now();
    if (r.how === 'hangdone') return;
    if (r.post) await sleep(r.post);
    e.done = Date.now();
    if (r.how === 'lost') return gone();
    if (r.how === 'saved500') return route.fulfill({ status: 500, contentType: 'text/plain', headers, body: 'down' }).catch(() => {});
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: out }).catch(() => {});
  });
  return T;
}
const phone = async (open, shared, opts) => wire(await open(Object.assign({ phone: true }, opts)), shared);
const seen = (T, from) => T.page.evaluate(f => window.__seen.filter(x => x[0] >= f), from || 0);
const toasts = async (T, from) => (await seen(T, from)).filter(x => x[1] === 'toast').map(x => x[2]);
// The overlay: how long it stood after `from`, in seconds; "still up" when it never closed.
const busyFor = async (T, from) => {
  const all = (await seen(T, from)).filter(x => x[1] !== 'toast'), on = all.find(x => x[1] === 'busy'), off = all.filter(x => x[1] === 'free').pop();
  if (!on) return 'no overlay';
  return off && off[0] >= on[0] ? ((off[0] - on[0]) / 1000).toFixed(1) + ' s' : 'still up';
};
const calls = (T, from) => T.net.filter(e => e.at >= (from || 0)).map(e => e.fn + (e.how ? '(' + e.how + ')' : '') + (e.ok && e.ok !== 'ok' ? '[' + e.ok + ']' : '')).join(', ') || 'none';
const freeAgain = (T, ms) => T.page.waitForFunction(() => !document.getElementById('busy-overlay').classList.contains('open'), null, { timeout: ms || 60000 });
// Press a button of the open sheet (n: the number typed first, null for none), through its question; answers when it was pressed.
const go = async (T, button, n, waitFree) => {
  if (n !== null && n !== undefined) await T.page.fill('#qe-par', String(n));
  await T.page.click(button);
  if (button !== '#qe-normal' && button !== '#qe-takeoff') {
    await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block');
    await T.page.waitForTimeout(30);
    const at = Date.now();
    await T.page.click('#modal-confirm');
    if (waitFree !== false) { await sleep(60); await freeAgain(T); await sleep(120); }
    return at;
  }
  const at = Date.now() - 40;
  if (waitFree !== false) { await sleep(60); await freeAgain(T); await sleep(120); }
  return at;
};
const cancel = T => T.page.click('#qe-cancel');
const shown = s => s.all.replace(/ New par.*$/, '').replace(/^.*?CASE · /, '');
module.exports = Object.assign({}, L, { BUILD, wire, phone, seen, toasts, busyFor, calls, freeAgain, go, cancel, shown, squash });
