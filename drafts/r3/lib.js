'use strict';
// Helpers of these cases. Cases run at most three at a time, each on its own page(s).
//   node <case file> rprfo <folder of the build>
const path = require('path');
const D = require('../../.claude/skills/mog-deploy-workflow/scripts/drive.js');
const { sleep, DAY } = D;
if (!process.argv[3] || /^https?:/.test(process.argv[3])) { console.error('give a folder, never an address'); process.exit(2); }
const BUILD = /[\\/]old$/i.test(path.resolve(process.argv[3])) ? 'OLD' : 'NEW';
const CHOP = 'ITEM-0042', NAPKINS = 'ITEM-0050', RAM = 'ITEM-0034', ELPIS = 'Elpis Wholesale', WEB = 'Webstaurant', TRA = 'Transfer';
const plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const NEXT = plus(DAY, 1), NEXT2 = plus(DAY, 2);
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], COL = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dowOf = d => DOW[new Date(d + 'T12:00:00Z').getUTCDay()];

// A network with its own rule per call: T.rule(fn, body, n) -> { pre, post, how } or null.
// pre: ms before the server looks; post: ms the answer is on its way back; how: 'drop' (never got
// there), 'lost' (done, its answer lost), 'hang' (never answered), a number (that status, not done).
// T.rule is asked twice: when the call leaves (pre) and again when the answer would leave (post, how2).
async function wire(T, shared) {
  if (shared) { T.sb = shared.sb; T.s = shared.s; }
  T.net = []; T.n = {}; T.rule = null; T.before = null; T.after = null;
  await T.ctx.addInitScript(() => {
    if (window.top !== window) return;
    const R = Date; let kept = 0;
    try { kept = Number(sessionStorage.getItem('__shift')) || 0; } catch (e) { /* none */ }
    window.__shift = kept;
    const D = function (...a) { if (!new.target) return new R(R.now() + window.__shift).toString(); return a.length ? new R(...a) : new R(R.now() + window.__shift); };
    D.prototype = R.prototype; D.now = () => R.now() + window.__shift; D.parse = R.parse; D.UTC = R.UTC; D.__real = R;
    window.Date = D;
    window.__toasts = [];
    const hook = () => {
      const el = document.getElementById('toast');
      if (!el) { setTimeout(hook, 20); return; }
      new MutationObserver(ms => { for (const m of ms) if (m.type === 'childList' && el.textContent) window.__toasts.push({ at: Math.round(performance.now()), text: el.textContent.trim() }); })
        .observe(el, { childList: true });
    };
    hook();
  });
  await T.ctx.route(/supabase\.co/, async route => {
    const rq = route.request(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers }).catch(() => {});
    const fn = (rq.url().split('/rpc/')[1] || ''), body = JSON.parse(rq.postData() || '{}');
    const n = T.n[fn] = (T.n[fn] || 0) + 1;
    const r = Object.assign({ pre: 0, post: 0, how: null }, T.rule ? T.rule(fn, body, n) : null);
    if (T.off) r.how = 'drop';
    const e = { fn, n, at: Date.now(), how: r.how, body };
    T.net.push(e);
    const gone = () => { e.done = Date.now(); return route.abort('internetdisconnected').catch(() => {}); };
    if (r.how === 'hang') return;
    // Held while the phone sleeps (T.asleep, a promise), then: 'gate-drop' failed, it never got there;
    // 'gate-lost' failed, the server had it; 'gate-late' answered, with what the server said back then.
    if (r.how === 'gate-drop') { await T.asleep; return gone(); }
    if (r.how === 'gate-lost' || r.how === 'gate-late') {
      const lost = r.how === 'gate-lost', o = JSON.stringify(e.ans = T.sb.handle(fn, body));
      e.looked = Date.now();
      await T.asleep;
      if (lost) return gone();
      e.done = Date.now();
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: o }).catch(() => {});
    }
    if (r.how === 'drop') { if (r.pre) await sleep(r.pre); return gone(); }
    if (r.pre) await sleep(r.pre);
    if (T.off && !r.through) { e.how = 'drop'; return gone(); }
    if (typeof r.how === 'number') { e.done = Date.now(); return route.fulfill({ status: r.how, contentType: 'text/plain', headers, body: 'down' }).catch(() => {}); }
    if (T.before) T.before(fn, body, n);
    const ans = T.sb.handle(fn, body), out = JSON.stringify(ans);
    e.ans = ans; e.looked = Date.now();
    if (T.after) T.after(fn, body, n, ans);
    if (r.post) await sleep(r.post);
    if (r.how === 'lost' || (T.off && !r.through)) { e.how = 'lost'; return gone(); }
    e.done = Date.now();
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: out }).catch(() => {});
  });
  return T;
}

const clock = (T, local) => T.page.evaluate(l => {   // the phone's own local time from now on
  const R = Date.__real; window.__shift = new R(l).getTime() - R.now();
  try { sessionStorage.setItem('__shift', String(window.__shift)); } catch (e) { /* none */ }
}, local);
const presetClock = (T, local, tz) => T.ctx.addInitScript(l => {   // before the first page
  if (window.top !== window) return;
  try { if (sessionStorage.getItem('__shift') === null) { const R = Date.__real; sessionStorage.setItem('__shift', String(new R(l).getTime() - R.now())); window.__shift = Number(sessionStorage.getItem('__shift')); } } catch (e) { /* none */ }
}, local);
const mark = T => T.page.evaluate(() => { window.__from = Math.round(performance.now()); });
const says = async T => { const t = await T.page.evaluate(() => { const o = (window.__toasts || []).filter(x => x.at >= (window.__from || 0)).map(x => x.text); window.__from = Math.round(performance.now()) + 1; return o; }); return t.length ? t.map(x => '"' + x + '"').join(' ; ') : '-'; };
const toast = T => T.page.evaluate(() => { const e = document.querySelector('#toast'); return e && e.classList.contains('show') ? e.textContent.trim() : ''; });
const strip = T => T.page.evaluate(() => { const e = document.getElementById('offline-banner'); return e && e.classList.contains('show') ? e.innerText.replace(/\s+/g, ' ').trim() : 'no strip'; });
const box = id => '#view-count .item[data-id="' + id + '"] .step-val';
const type = async (T, id, n) => { await T.page.click(box(id)); await T.page.fill(box(id), n === null ? '' : String(n)); await T.page.evaluate(() => document.activeElement.blur()); };
const typeKeep = async (T, id, n) => { await T.page.click(box(id)); await T.page.fill(box(id), String(n)); };
const press = (T, id, up) => T.page.evaluate(([i, u]) => { const r = document.querySelector('#view-count .item[data-id="' + i + '"]'); const b = Array.from(r.querySelectorAll('button')).find(x => u ? /\+|plus/i.test(x.innerText + x.className + x.innerHTML) : /−|-|minus/i.test(x.innerText + x.innerHTML)); b.click(); }, [id, up !== false]);
const shows = (T, id) => T.page.evaluate(b => (document.querySelector(b) || { value: 'no row' }).value, box(id));
const rows = T => T.page.evaluate(() => Array.from(document.querySelectorAll('#view-count .item[data-id]')).map(e => {
  const v = e.querySelector('.step-val'), m = e.querySelector('.item-meta');
  return e.getAttribute('data-id').slice(-2) + '[' + (v ? v.value : '-') + '] ' + (m ? m.innerText.replace(/\s+/g, ' ').replace('CASE · ', '').trim() : '');
}).join(' ; ') || 'no rows');
const counts = (T, day) => Array.from(T.sb.countsIn(T.s, day).values()).map(c => c.vendor.split(' ')[0] + ' ' + c.id.slice(-2) + '=' + c.onHand + (c.countedBy ? ' (' + c.countedBy + ')' : '')).sort().join(', ') || 'none';
const db = T => Array.from(T.s.counts.keys()).sort().map(d => (d === DAY ? 'day' : d === NEXT ? 'next day' : d === NEXT2 ? 'day after' : d) + ': ' + counts(T, d)).join(' | ') || 'none';
const queue = T => T.page.evaluate(() => { const k = Object.keys(localStorage).find(x => /_save_queue$/.test(x)); return k ? JSON.parse(localStorage.getItem(k)).map(e => e.vendor.split(' ')[0] + ' ' + e.items.map(i => i.id.slice(-2) + '=' + i.onHand).join('+') + ' for ' + (e.cycleDate || 'no day') + (e.failed ? ' refused' : '')).join(', ') : 'empty'; });
const view = T => T.page.evaluate(() => ['today', 'count', 'review', 'recap'].filter(v => { const e = document.getElementById('view-' + v); return e && e.offsetParent; }).join('+'));
const text = (T, sel) => T.page.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const top = T => T.page.evaluate(() => { const e = document.getElementById('topbar-title'); return (e.querySelector('.lang-en') || e).textContent; });
const hero = T => T.page.evaluate(() => { const e = document.querySelector('.hero-day'); return e ? e.textContent.trim() : 'no day'; });
const card = (T, v) => T.page.evaluate(n => { const c = document.querySelector('.vendor-card[data-vendor="' + n + '"]'); return c ? c.innerText.replace(/\s+/g, ' ').trim() : 'no card'; }, v || ELPIS);
const tick = async (T, ms) => { await T.tick(); await sleep(ms === undefined ? 700 : ms); };
const openList = async (T, v) => { await T.page.click('.vendor-card[data-vendor="' + (v || ELPIS) + '"]'); await sleep(150);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm');
  await T.page.waitForFunction(() => document.querySelector('#view-count .item .step-val')); };
const back = async T => { await T.page.evaluate(() => { const b = document.getElementById('back-btn'); if (!b) throw new Error('no Back'); b.click(); }); await sleep(250);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm');
  await T.page.waitForFunction(() => { const t = document.getElementById('transition-overlay'); return !t || !t.classList.contains('open'); }, null, { timeout: 30000 }); };
// Signal: off = every call dropped and the browser says offline; quiet = dropped, but the browser thinks it's online.
const signal = async (T, on, quiet) => { T.off = !on; if (!quiet) await T.ctx.setOffline(!on); };
const online = T => T.page.evaluate(() => window.dispatchEvent(new Event('online')));
// The night's close as the server makes it: Override and the picks go, the old day's counts stay in their day.
const close = (T, day) => {
  const from = T.s.state.cycleDate, to = day || plus(from, 1);
  const r = T.sb.closeCycleCore(T.slug, T.s, { p_slug: T.slug, p_closing: from, p_new_cycle: to, p_new_dow: dowOf(to), p_rows: [], p_todays_log: [], p_logged_at: new Date().toISOString() });
  if (!r.ok || !r.data.closed) throw new Error('close: ' + JSON.stringify(r));
  (T.s.quickEdits || []).forEach(q => { q.active = false; });
  return to;
};
// Someone else's phone: through the functions the app calls.
const other = (T, name) => {
  const tok = T.sb.handle('mog_login', { p_slug: T.slug, p_pin: '2222' }).data.token;
  const h = (fn, p) => { const r = T.sb.handle(fn, Object.assign({ p_token: tok, p_by: name || 'Ana' }, p)); if (!r.ok) throw new Error('other: ' + r.error); return r.data; };
  return {
    count: (vendor, id, n, day) => h('mog_save_counts2', { p_cycle_date: day || T.s.state.cycleDate, p_vendor: vendor, p_items: [{ id, onHand: n }] }),
    today: (n, id) => h('mog_quick_edit', { p_cycle_date: T.s.state.cycleDate, p_kind: 'par_today', p_vendor: ELPIS, p_item_id: id || CHOP, p_par: n }),
    good: (n, id) => h('mog_set_par', { p_item_id: id || CHOP, p_par_before: T.s.tables.items.find(i => i.id === (id || CHOP)).par, p_par: n }),
    override: on => h('mog_set_override', { p_on: on }), pick: (v, m) => h('mog_set_vendor_pick', { p_vendor: v, p_mult: m })
  };
};
const idle = T => T.page.waitForFunction(() => !document.getElementById('busy-overlay').classList.contains('open'), null, { timeout: 40000 });
const sheet = async (T, id) => { await T.page.evaluate(i => document.querySelector('.item[data-id="' + i + '"] .item-info.qe-tap').click(), id || CHOP); await T.page.waitForSelector('#qe-par'); };
const par = async (T, id, n, button) => { await sheet(T, id); if (n !== null) await T.page.fill('#qe-par', String(n)); await T.page.click(button);
  if (button !== '#qe-normal') { await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block'); await T.page.click('#modal-confirm'); } await sleep(200); await idle(T); await sleep(250); };
const calls = (T, from) => T.net.filter(e => e.at >= (from || 0)).map(e => e.fn.replace(/^mog_/, '') + (e.fn === 'mog_save_counts2' ? '[' + (e.body.p_cycle_date === DAY ? 'day' : e.body.p_cycle_date === NEXT ? 'next day' : e.body.p_cycle_date) + ' ' + e.body.p_vendor.split(' ')[0] + ' ' + e.body.p_items.map(i => i.id.slice(-2) + '=' + i.onHand).join('+') + ']' : '') + (e.how ? '(' + e.how + ')' : '')).join(', ') || 'none';

// A phone, signed in, at eight in the evening of the store's day (its own clock too).
const begin = async (open, opts, at, shared) => {
  const T = await open(Object.assign({ phone: true }, opts)); if (shared) { T.sb = shared.sb; T.s = shared.s; }
  if (opts && opts.before) opts.before(T);
  await presetClock(T, at || DAY + 'T20:00:00');
  await T.start(); await sleep(500); await mark(T);
  return T;
};

// A store with more vendors, each with its own three items (ITEM-1001, 1002, 1003, ...), par 2. Before start().
const NAMES = ['Adams Produce', 'Baldor', 'Capital Seaboard', 'Dairy Maid', 'Eco-Prima', 'Fun Tea', 'Gordon', 'Hana', 'Imperial', 'JFC', 'Keany', 'Lyon', 'Metro', 'Nishimoto', 'Optima', 'Pepsi', 'Quirch', 'Restaurant Depot', 'Sysco', 'Top Enterprise'];
const big = (T, n) => T.theirs(t => {
  let seq = 100;
  NAMES.slice(0, n).forEach((name, v) => {
    t.vendors.push({ name, mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null });
    for (let k = 1; k <= 3; k++) {
      const id = 'ITEM-' + (1000 + v * 10 + k);
      t.items.push({ id, name: name.split(' ')[0] + ' item ' + k, primaryVendor: name, pack: 'CASE', par: 2, active: true, useMult: true, notes: '', sku: '', category: '', eligible: [name], seq: ++seq });
      t.pickRows.push({ vendor: name, id, area: 'Lobby Cabinets', shelfOrder: k * 10, seq: ++seq });
    }
  });
});
const own = (v, k) => 'ITEM-' + (1000 + NAMES.indexOf(v) * 10 + k);

function run(name, cases, width) {
  const only = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null;
  const q = cases.map((c, i) => [i, c]).filter(x => !only || only.includes(x[0]));
  const lane = async (open, say) => {
    while (q.length) {
      const [i, c] = q.shift(), mine = [], out = [];
      const log = (what, seen) => out.push([true, what, seen]);
      const ck = (ok, what, seen) => out.push([ok, what, seen]);
      try { await c(async o => { const T = await open(o); mine.push(T); await wire(T); return T; }, ck, log); }
      catch (e) { out.push([false, 'case ' + i + ' stopped', String(e.message || e).split('\n')[0] + ' ' + ((/\w+\.js:\d+/.exec(String(e.stack || '').split('\n').filter(l => /r3/.test(l) && !/lib\.js/.test(l)).join(' ')) || [''])[0])]); }
      for (const T of mine) await T.ctx.close().catch(() => {});
      out.forEach(o => say(o[0], '#' + i + ' ' + o[1], o[2]));
    }
  };
  return D.run(name + ' ' + BUILD, Array.from({ length: Math.min(width || 3, q.length) }, () => lane));
}
module.exports = { run, sleep, DAY, NEXT, NEXT2, plus, dowOf, COL, BUILD, CHOP, NAPKINS, RAM, ELPIS, WEB, TRA, wire, clock, presetClock, mark, says, toast, strip, box, type, typeKeep, press, shows, rows, counts, db,
  queue, view, text, top, hero, card, tick, openList, back, signal, online, close, other, idle, sheet, par, calls, begin, big, own, NAMES };
