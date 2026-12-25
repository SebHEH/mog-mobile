'use strict';
// Helpers for the "day" area, on top of the earlier reviewer's lib.js.
const L = require('../review/lib.js');
const { sleep, DAY, NEXT, ELPIS } = L;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const COL = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];   // the vendors' mults, in this order
const plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dowOf = d => DOW[new Date(d + 'T12:00:00Z').getUTCDay()];

// Every toast with its time (ms since the page opened), and when it went; and the phone's clock can be moved (window.__shift).
const watch = async T => {
  await T.ctx.addInitScript(() => {
    if (window.top !== window) return;
    const R = Date; window.__shift = 0;
    const D = function (...a) { if (!new.target) return new R(R.now() + window.__shift).toString(); return a.length ? new R(...a) : new R(R.now() + window.__shift); };
    D.prototype = R.prototype; D.now = () => R.now() + window.__shift; D.parse = R.parse; D.UTC = R.UTC;
    window.Date = D;
    window.__toasts = [];
    const hook = () => {
      const el = document.getElementById('toast');
      if (!el) { setTimeout(hook, 20); return; }
      let up = false;
      new MutationObserver(ms => {
        for (const m of ms) if (m.type === 'childList' && el.textContent) window.__toasts.push({ at: Math.round(performance.now()), text: el.textContent.trim(), cls: '' });
        const now = el.classList.contains('show');
        const last = window.__toasts[window.__toasts.length - 1];
        if (last && now) last.cls = el.className.replace('toast', '').replace('show', '').trim();
        if (up && !now && last && !last.gone && !ms.some(m => m.type === 'childList')) last.gone = Math.round(performance.now());
        up = now;
      }).observe(el, { childList: true, attributes: true, attributeFilter: ['class'] });
    };
    hook();
  });
  return T;
};
const mark = T => T.page.evaluate(() => { window.__from = Math.round(performance.now()); });
// The toasts since mark(): "+120 text (up 2400)".
const toasts = T => T.page.evaluate(() => (window.__toasts || []).filter(x => x.at >= (window.__from || 0))
  .map(x => '+' + (x.at - (window.__from || 0)) + ' "' + x.text + '"' + (x.gone ? ' (up ' + (x.gone - x.at) + ')' : '')).join(' ; ') || 'none');
const texts = T => T.page.evaluate(() => (window.__toasts || []).filter(x => x.at >= (window.__from || 0)).map(x => x.text));

// The night's close, by the stand-in's own function (Override and the day picks go, yesterday's order is logged).
const close = (T, day) => {
  const s = T.s, from = s.state.cycleDate, to = day || plus(from, 1);
  const r = T.sb.closeCycleCore(T.slug, s, { p_slug: T.slug, p_closing: from, p_new_cycle: to, p_new_dow: dowOf(to), p_rows: [], p_todays_log: [], p_logged_at: new Date().toISOString() });
  if (!r.ok || !r.data.closed) throw new Error('close: ' + JSON.stringify(r));
  return to;
};
// The day after `day` orders `n` days' worth from the vendor instead of 1 (0: not ordered that day).
const mult = (T, vendor, day, n) => T.theirs(t => { t.vendors.find(v => v.name === vendor).mults[COL.indexOf(dowOf(day))] = n; });
const counts = (T, day) => Array.from(T.sb.countsIn(T.s, day).values()).map(c => c.vendor.split(' ')[0] + ' ' + c.id.slice(-2) + '=' + c.onHand).join(', ') || 'none';
const allCounts = T => Array.from(T.s.counts.keys()).sort().map(d => d.slice(5) + ': ' + counts(T, d)).join(' | ') || 'none';
const store = (T, re) => T.page.evaluate(r => Object.keys(localStorage).filter(k => new RegExp(r).test(k)).map(k => k.replace(/^mog_.*?_go_|^mog_s_[a-z]+_|^mog_/, '') + '=' + localStorage.getItem(k)).join(' | ') || 'none', re);
const rows = T => T.page.evaluate(() => Array.from(document.querySelectorAll('#view-count .item[data-id]')).map(e => {
  const v = e.querySelector('.step-val'), m = e.querySelector('.item-meta');
  return e.getAttribute('data-id').slice(-2) + ' [' + (v ? v.value : '-') + '] ' + (m ? m.innerText.replace(/\s+/g, ' ').trim() : '');
}).join(' ; ') || 'no rows');
const type = async (T, id, n) => {
  const sel = '.item[data-id="' + id + '"] .step-val';
  await T.page.click(sel); await T.page.fill(sel, String(n));
};
const blur = T => T.page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
const focused = T => T.page.evaluate(() => { const a = document.activeElement; const r = a && a.closest && a.closest('.item'); return r ? r.getAttribute('data-id') : (a ? a.tagName : ''); });
const card = (T, vendor) => T.page.evaluate(v => { const c = document.querySelector('.vendor-card[data-vendor="' + v + '"]'); return c ? c.innerText : 'no card'; }, vendor || ELPIS).then(L.squash);
const view = (T, id) => L.text(T.page.mainFrame(), '#view-' + id);
const hero = T => T.page.evaluate(() => { const e = document.querySelector('.hero-day'); return e ? e.textContent.trim() : 'no day'; });
const back = async T => { await T.page.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find(x => /^(Back|Volver|Atrás)/.test(x.innerText.trim()) && x.offsetParent); if (!b) throw new Error('no Back'); b.click(); }); };
const wake = T => T.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
const shift = (T, ms) => T.page.evaluate(n => { window.__shift += n; }, ms);
const offline = async (T, on) => { T.fail = on ? () => 'drop' : null; await T.ctx.setOffline(!!on); };
const pull = async T => {   // a finger down the screen, from the top
  await T.page.evaluate(() => {
    const a = document.getElementById('scroll-area'); a.scrollTop = 0;
    const on = a.querySelector('.area-header, p, div') || a, fire = (k, y) => {
      const t = new Touch({ identifier: 1, target: on, clientX: 180, clientY: y });
      on.dispatchEvent(new TouchEvent(k, { bubbles: true, cancelable: true, touches: k === 'touchend' ? [] : [t], changedTouches: [t] }));
    };
    fire('touchstart', 120); fire('touchmove', 200); fire('touchmove', 420); fire('touchend', 420);
  });
};
module.exports = Object.assign({}, L, { plus, dowOf, watch, mark, toasts, texts, close, mult, counts, allCounts, store, rows, type, blur, focused, card, view, hero, back, wake, shift, offline, pull });
