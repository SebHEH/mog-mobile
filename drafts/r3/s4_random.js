'use strict';
// One person's evenings at random: typing, signal on and off, slow, lost and hanging answers, the phone asleep in a
// pocket, midnight, the close some minutes after it, the next day. Every number is typed once (1, 2, 3, ...), so each
// one found in the database can be traced to the moment it was typed. Then the store's days are compared with that.
//   node s4_random.js rprfo _preview/r3/fast <first seed> <how many> [seconds each]
const L = require('./lib.js');
const { run, sleep, DAY, plus } = L;
const A = 'Adams Produce', B = 'Baldor';
const rng = seed => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const vis = (T, v) => T.page.evaluate(x => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const iso = m => { const d = new Date(Date.parse(DAY + 'T00:00:00Z') + m * 60000); return d.toISOString().slice(0, 19); };   // minutes since DAY 0:00, as the phone's local time

const one = (seed, secs) => async (open, ck, log) => {
  const r = rng(seed), pick = l => l[Math.floor(r() * l.length)], steps = [], t0 = Date.now();
  const note = x => steps.push(((Date.now() - t0) / 1000).toFixed(1) + ' ' + x);
  let min = 22 * 60 + 30;                                       // 10:30 PM
  const T = await L.begin(open, { before: T => L.big(T, 2) }, iso(min));
  T.page.setDefaultTimeout(2500);
  const events = [], arrivals = [];                             // typed; saves the server took in
  const storeDay = () => T.s.state.cycleDate, phoneDay = () => iso(min).slice(0, 10);
  const real = T.sb.handle.bind(T.sb);
  T.sb.handle = (fn, p) => {
    if (fn !== 'mog_save_counts2') return real(fn, p);
    const had = {}; const m = T.sb.countsIn(T.s, p.p_cycle_date); p.p_items.forEach(i => { const c = Array.from(m.values()).find(x => x.vendor === p.p_vendor && x.id === i.id); had[i.id] = c ? c.onHand : null; });
    const a = real(fn, p);
    arrivals.push({ at: Date.now(), day: p.p_cycle_date, store: storeDay(), vendor: p.p_vendor, items: p.p_items, late: !!(a.ok && a.data.stale), news: p.p_items.filter(i => had[i.id] !== i.onHand).map(i => i.onHand) });
    note('   server: ' + p.p_vendor.split(' ')[0] + ' ' + p.p_items.map(i => i.id.slice(-2) + '=' + i.onHand).join('+') + ' for ' + p.p_cycle_date.slice(5) + (a.ok && a.data.stale ? ' LATE' : ''));
    return a;
  };
  let n = 0, off = false, closeAt = null;
  const said = [];
  const collect = async () => { const x = await T.page.evaluate(() => { const o = (window.__toasts || []).map(t => ({ at: Math.round(performance.timeOrigin + t.at), text: t.text })); window.__toasts = []; return o; }).catch(() => []); x.forEach(t => said.push(t)); };
  const move = async m => {                                      // the phone's clock goes on, and the store's close comes in its time
    min += m; const day = phoneDay();
    while (storeDay() < day) {
      const midnight = (Date.parse(storeDay() + 'T00:00:00Z') - Date.parse(DAY + 'T00:00:00Z')) / 60000 + 1440;
      if (closeAt === null) closeAt = midnight + 1 + Math.floor(r() * 14);
      if (min < closeAt) break;
      L.close(T); closeAt = null; note('CLOSED, the store is on ' + storeDay().slice(5));
    }
    await L.clock(T, iso(min)); note('it is ' + iso(min).slice(5, 16).replace('T', ' '));
  };
  const on = sel => T.page.evaluate(s => { const v = document.querySelector(s); return !!v && getComputedStyle(v).display !== 'none'; }, sel);
  const settle = () => T.page.waitForFunction(() => { const a = document.getElementById('transition-overlay'), b = document.getElementById('busy-overlay'); return (!a || !a.classList.contains('open')) && (!b || !b.classList.contains('open')); }, null, { timeout: 5000 }).catch(() => {});
  const yes = async () => { if (await T.page.evaluate(() => { const m = document.getElementById('modal'); if (m && m.style.display === 'block') { document.getElementById('modal-confirm').click(); return true; } return false; })) { await sleep(60); await settle(); } };
  const flushed = () => sleep(420);                              // the save by itself has gone out (it may still hang)
  const ops = {
    async type() {
      if (!(await on('#view-count'))) return ops.open();
      const got = await T.page.evaluate(([x]) => {
        const all = Array.from(document.querySelectorAll('#view-count .item[data-id] .step-val')); if (!all.length) return null;
        const e = all[Math.floor(x * all.length)], id = e.closest('.item').getAttribute('data-id'); return { id, vendor: (document.querySelector('#topbar-title .lang-en') || document.querySelector('#topbar-title')).textContent.trim() };
      }, [r()]);
      if (!got) return;
      const v = ++n;
      const ok = await T.page.evaluate(([q, x]) => { const e = document.querySelector(q); if (!e) return false; e.focus(); e.value = String(x); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.blur(); return true; }, [L.box(got.id), v]);
      if (!ok) return;
      events.push({ v, vendor: got.vendor, id: got.id, store: storeDay(), phone: phoneDay(), min }); note('TYPED ' + got.vendor.split(' ')[0] + ' ' + got.id.slice(-2) + '=' + v);
    },
    async open() { if (await on('#view-count')) return; const v = pick([A, B]); await T.page.evaluate(x => { const c = document.querySelector('.vendor-card[data-vendor="' + x + '"]'); if (c) c.click(); }, v); await sleep(120); await yes(); note('opened ' + v.split(' ')[0]); },
    async back() { if (!(await on('#view-count')) && !(await on('#view-review'))) return ops.open(); await T.page.evaluate(() => document.getElementById('back-btn').click()); await sleep(80); await yes(); await settle(); note('back'); },
    async review() { if (!(await on('#view-count'))) return; await T.page.evaluate(() => { const b = document.getElementById('review-btn'); if (b) b.click(); }); note('Review'); await sleep(200); await settle(); await T.page.evaluate(() => { const b = document.getElementById('back-count-btn'); if (b) b.click(); }); await sleep(100); },
    async later() { if (!(await on('#view-count'))) return; await T.page.evaluate(() => { const b = document.getElementById('save-continue-btn'); if (b) b.click(); }); note('Save for later'); await sleep(200); await settle(); },
    async signal() { off = !off; const q = r() < 0.3; await L.signal(T, !off, off && q); note(off ? 'NO SIGNAL' : 'signal back'); },
    async weak() { const how = pick(['drop', 'lost', 'slow', 'hang', 'none', 'none']);
      T.rule = how === 'none' ? null : fn => (/save_counts/.test(fn) && r() < 0.7 ? (how === 'drop' ? { how: 'drop', pre: 300 } : how === 'lost' ? { how: 'lost', post: 200 } : how === 'slow' ? { pre: 250, post: 350 } : { how: 'hang' }) : null);
      note('saves: ' + (how === 'none' ? 'fine' : how)); },
    async tick() { await T.tick(); note('look'); await sleep(Math.floor(r() * 250)); },
    async wait() { await sleep(200 + Math.floor(r() * 500)); },
    async minutes() { await flushed(); await move(pick([1, 5, 20, 45])); if (r() < 0.7) await T.tick(); },
    async sleep() {                                              // into the pocket, with whatever is on its way
      const how = pick(['gate-drop', 'gate-lost', 'gate-late']), old = T.rule; let wake; T.asleep = new Promise(y => { wake = y; });
      T.rule = () => ({ how }); note('PHONE PUT AWAY (what is on its way: ' + how + ')'); await vis(T, 'hidden'); await sleep(120);
      await move(pick([3, 30, 90, 8 * 60, 15 * 60])); T.rule = old; wake(); await vis(T, 'visible'); note('awake'); await sleep(150);
    },
    async other() { const v = pick([A, B]), id = L.own(v, 1 + Math.floor(r() * 3)), x = 5000 + ++n; L.other(T).count(v, id, x); events.push({ v: x, vendor: v, id, store: storeDay(), phone: storeDay(), min, other: true }); note('Ana counts ' + v.split(' ')[0] + ' ' + id.slice(-2) + '=' + x); }
  };
  const bag = ['type', 'type', 'type', 'type', 'type', 'type', 'open', 'back', 'review', 'later', 'signal', 'weak', 'weak', 'tick', 'tick', 'tick', 'wait', 'wait', 'minutes', 'minutes', 'sleep'].concat(process.env.ANA ? ['other'] : []);
  while (Date.now() - t0 < secs * 1000) { const k = pick(bag); try { await ops[k](); } catch (e) { note(k + ' stopped: ' + String(e.message).split('\n')[0].slice(0, 90)); await yes().catch(() => {}); } await sleep(Math.floor(r() * 90)); if (n % 10 === 9) await collect(); }
  // The end: the signal is there, everything is sent.
  await flushed(); await sleep(1300); T.rule = null; if (off) { off = false; await L.signal(T, true); } note('END: all well again');
  await T.page.evaluate(() => window.dispatchEvent(new Event('online')));
  for (let i = 0; i < 4; i++) { await sleep(500); await T.tick(); await sleep(400); await yes(); }
  await collect();
  const waits = await L.queue(T), bad = [];
  const at = (day, e) => { const c = Array.from(T.sb.countsIn(T.s, day).values()).find(x => x.vendor === e.vendor && x.id === e.id); return c ? c.onHand : null; };
  const missed = t => said.filter(s => s.at >= t - 50 && s.at <= t + 6000 && /weren.t ordered/.test(s.text));
  const savedLate = said.filter(s => /They.re on today/.test(s.text)).length;
  // 1. what stands on each day was typed for it
  Array.from(T.s.counts.keys()).sort().forEach(day => T.sb.countsIn(T.s, day).forEach(c => {
    const e = events.find(x => x.v === c.onHand); if (!e) { bad.push(day.slice(5) + ' has ' + c.onHand + ', never typed'); return; }
    if (e.vendor !== c.vendor || e.id !== c.id) bad.push(c.vendor + ' ' + c.id + ' has ' + c.onHand + ', typed at ' + e.vendor + ' ' + e.id);
    if (day === e.store) return;
    if (day > e.store && e.phone > e.store) return;                                     // after midnight, before the close, came after it
    const told = arrivals.some(a => a.late && a.day === e.store && a.items.some(i => i.onHand === e.v) && missed(a.at).length);
    if (day > e.store && told && savedLate) return;                                       // "They're on today's list now"
    bad.push('WRONG DAY: ' + c.vendor.split(' ')[0] + ' ' + c.id.slice(-2) + '=' + c.onHand + ' typed ' + iso(e.min).slice(5, 16).replace('T', ' ') + ' (store on ' + e.store.slice(5) + ') stands on ' + day.slice(5) + (at(e.store, e) === e.v ? ' as well' : ' only'));
  }));
  // 2. the last number typed for an item on a day is the one that stands there
  const last = {}; events.forEach(e => { last[e.store + '|' + e.vendor + '|' + e.id] = e; });
  Object.keys(last).forEach(k => { const e = last[k], has = at(e.store, e); if (has === e.v) return;
    const next = at(plus(e.store, 1), e), moved = e.phone > e.store && (next === e.v || events.some(x => x.v === next && x.store > e.store));
    if (moved) return;
    bad.push((has === null ? 'MISSING: ' : 'OLDER VALUE: ') + e.vendor.split(' ')[0] + ' ' + e.id.slice(-2) + ' typed ' + e.v + ' ' + iso(e.min).slice(5, 16).replace('T', ' ') + ', ' + e.store.slice(5) + ' has ' + has + (next !== null ? ', the next day ' + next : '')); });
  // 3. what came after its close and wasn't there before was told
  arrivals.filter(a => a.late && a.news.length).forEach(a => { if (!missed(a.at).length) bad.push('NOT TOLD: ' + a.vendor.split(' ')[0] + ' ' + a.news.join('+') + ' for ' + a.day.slice(5) + ' came after its close'); });
  const alarm = arrivals.filter(a => a.late && !a.news.length && missed(a.at).length).length;
  if (waits !== 'empty') bad.push('still waiting: ' + waits);
  // 4. the open list shows what the store has
  if (await on('#view-count')) {
    const r2 = await T.page.evaluate(() => ({ vendor: (document.querySelector('#topbar-title .lang-en') || document.querySelector('#topbar-title')).textContent.trim(), rows: Array.from(document.querySelectorAll('#view-count .item[data-id]')).map(e => [e.getAttribute('data-id'), (e.querySelector('.step-val') || { value: '' }).value]) }));
    r2.rows.forEach(([id, v]) => { const has = at(storeDay(), { vendor: r2.vendor, id }); if (String(has === null ? '' : has) !== String(v)) bad.push('SCREEN: ' + r2.vendor.split(' ')[0] + ' ' + id.slice(-2) + ' shows "' + v + '", the store has ' + has); });
  }
  ck(!bad.length, 'seed ' + seed + ': ' + n + ' numbers, ' + arrivals.length + ' saves, up to ' + iso(min).slice(5, 16).replace('T', ' ') + (alarm ? ', ' + alarm + ' said "not ordered" of counts that were' : ''),
     bad.length ? '\n        ' + bad.join('\n        ') + (process.env.STEPS ? '\n          ' + steps.join('\n          ') + '\n          said: ' + said.map(s => ((s.at - t0) / 1000).toFixed(1) + ' "' + s.text + '"').join('\n                ') : '') : '');
};
const first = Number(process.argv[4] || 1), many = Number(process.argv[5] || 4), secs = Number(process.argv[6] || 14);
run('s4_random', Array.from({ length: many }, (x, i) => one(first + i, secs)), 2);
