'use strict';
// Evenings at a computer at random: Today beside the open list, vendor cards and "View full order list" clicked while saves
// are slow, lost, dropped, hanging or refused, typing going on meanwhile. Every number is typed once. At the end each item's last
// number has to stand in the store's day without opening a list again, and the screen may only go where the person clicked last.
//   node r_desk.js rprfo <folder of a short-wait build> <first seed> <how many> [seconds each]      STEPS=1 shows the evening
const L = require('./lib.js');
const { sleep, DAY, NAPKINS, WEB } = L;
const A = 'Adams Produce', B = 'Baldor', C = 'Capital Seaboard';
const rng = seed => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const one = (seed, secs) => async (open, ck) => {
  const r = rng(seed), pick = l => l[Math.floor(r() * l.length)], steps = [], bad = []; let t0 = Date.now();
  const note = x => steps.push(((Date.now() - t0) / 1000).toFixed(1) + ' ' + x);
  const T = await L.begin(open, { phone: false, before: t => { L.big(t, 3); t.theirs(x => x.items.forEach(i => { i.par = 5000; })); } });
  T.page.setDefaultTimeout(2500);
  L.other(T).count(WEB, NAPKINS, 1); await sleep(400); await T.tick(); await sleep(400);
  await T.page.evaluate(v => document.querySelector('.pill-mark[data-mark-vendor="' + v + '"]').click(), WEB); await sleep(200);
  const yes = () => T.page.evaluate(() => { const m = document.getElementById('modal'); if (m && m.style.display === 'block') { document.getElementById('modal-confirm').click(); return true; } return false; });
  await yes(); await sleep(2000); t0 = Date.now();
  const here = () => T.page.evaluate(() => { const on = i => { const e = document.getElementById(i); return !!(e && e.offsetParent); }; return on('view-recap') ? 'recap' : on('view-count') ? ((document.querySelector('#topbar-title .lang-en') || document.querySelector('#topbar-title')).textContent.trim()) : 'today'; });
  let n = 100, nav = null, reached = false, off = false; const typed = {};
  const look = async () => { const h = await here(); if (!nav) return h; if (h === nav) reached = true; else if (reached) { bad.push('JUMP at ' + ((Date.now() - t0) / 1000).toFixed(1) + ': from ' + nav + ' to ' + h); note('*** JUMP to ' + h); nav = h; } return h; };
  const ops = {
    async type() {
      const h = await look(); if (h === 'today' || h === 'recap') return ops.open();
      const v = ++n, got = await T.page.evaluate(([x, val]) => { const all = Array.from(document.querySelectorAll('#view-count .item[data-id] .step-val')); if (!all.length) return null; const e = all[Math.floor(x * all.length)], id = e.closest('.item').getAttribute('data-id');
        const who = (document.querySelector('#topbar-title .lang-en') || document.querySelector('#topbar-title')).textContent.trim(); e.focus(); e.value = String(val); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.blur(); return { id, who }; }, [r(), v]);
      if (got) { typed[got.who + '|' + got.id] = v; note('TYPED ' + got.who.split(' ')[0] + ' ' + got.id.slice(-2) + '=' + v); }
    },
    async open() { const h = await look(), v = pick([A, B, C].filter(x => x !== h)); nav = v; reached = false; await T.page.evaluate(x => { const c = document.querySelector('.vendor-card[data-vendor="' + x + '"]'); if (c) c.click(); }, v); note('clicked ' + v.split(' ')[0]); await sleep(60 + Math.floor(r() * 200)); await look(); },
    async full() { await look(); const b = await T.page.evaluate(() => { const x = document.getElementById('view-full-btn'); if (x) x.click(); return !!x; }); if (!b) return note('no button'); nav = 'recap'; reached = false; note('clicked the full list'); await sleep(40 + Math.floor(r() * 200)); await look(); },
    async weak() { const how = pick(['drop', 'lost', 'slow', 'hang', 'refused', 'none', 'none']); T.rule = how === 'none' ? null : fn => (/save_counts/.test(fn) && r() < 0.6 ? (how === 'drop' ? { how: 'drop', pre: 600 } : how === 'lost' ? { how: 'lost', post: 300 } : how === 'slow' ? { post: 700 } : how === 'refused' ? { how: 500 } : { how: 'hang' }) : null); note('saves: ' + how); },
    async signal() { off = !off; await L.signal(T, !off, r() < 0.3); note(off ? 'NO SIGNAL' : 'signal back'); },
    async tick() { await T.tick(); await sleep(Math.floor(r() * 200)); await look(); },
    async wait() { for (let i = 0; i < 3; i++) { await sleep(60 + Math.floor(r() * 220)); await look(); } }
  };
  const bag = ['type', 'type', 'type', 'type', 'type', 'open', 'open', 'full', 'weak', 'weak', 'tick', 'wait', 'wait'].concat(process.env.NOSIGNAL ? ['signal'] : []);
  while (Date.now() - t0 < secs * 1000) { const k = pick(bag); try { await ops[k](); } catch (e) { note(k + ' stopped: ' + String(e.message).split('\n')[0].slice(0, 90)); } if (await yes().catch(() => false)) note('dialog: yes'); }
  T.rule = null; if (off) { off = false; await L.signal(T, true); } note('END: all well again');
  await T.page.evaluate(() => window.dispatchEvent(new Event('online')));
  for (let i = 0; i < 5; i++) { await sleep(600); await T.tick(); await sleep(150); await look(); }
  const m = Array.from(T.sb.countsIn(T.s, DAY).values()), at = k => { const [v, id] = k.split('|'), c = m.find(x => x.vendor === v && x.id === id); return c ? c.onHand : null; };
  Object.keys(typed).forEach(k => { const has = at(k); if (has !== typed[k]) bad.push((has === null ? 'NOT SAVED: ' : 'OLDER: ') + k.split(' ')[0] + ' ' + k.slice(-2) + ' typed ' + typed[k] + ', the store has ' + has); });
  m.forEach(c => { if (c.vendor !== WEB && !(c.vendor + '|' + c.id in typed)) bad.push('WRONG LIST: ' + c.vendor + ' ' + c.id + '=' + c.onHand); });
  const q = await L.queue(T); if (q !== 'empty') bad.push('still waiting: ' + q);
  ck(!bad.length, 'seed ' + seed + ': ' + (n - 100) + ' numbers, ' + T.net.filter(e => /save_counts/.test(e.fn)).length + ' saves', bad.length ? '\n        ' + bad.join('\n        ') + (process.env.STEPS ? '\n          ' + steps.join('\n          ') : '') : '');
};
const first = Number(process.argv[4] || 1), many = Number(process.argv[5] || 4), secs = Number(process.argv[6] || 10);
L.run('desk evenings', Array.from({ length: many }, (x, i) => one(first + i, secs)), 2);
