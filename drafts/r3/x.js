'use strict';
// lib.js plus: the 60-second repaint by hand (minute), renames as Manage does them, toasts with how long they stood, and a full picture of the screen.
const L = require('./lib.js');
const { sleep, DAY, ELPIS } = L;
const run = (name, cases, width) => L.run(name, cases.map(c => async (open, ck, log) => c(async o => {
  const T = await open(o);
  await T.ctx.addInitScript(() => {
    if (window.top !== window) return;
    const real = window.setInterval; window.__minutes = []; window.__renders = [];
    window.setInterval = function (f, ms) { if (ms === 60000) { window.__minutes.push(f); return -2; } return real.apply(window, arguments); };
    window.__seen = [];
    document.addEventListener('DOMContentLoaded', () => {
      const toast = document.getElementById('toast'); if (!toast) return;
      let last = '';
      const note = () => { const on = toast.classList.contains('show'), k = on ? toast.textContent.trim() + '|' + (toast.classList.contains('error') ? 'red' : 'green') : ''; if (k !== last) { last = k; window.__seen.push([performance.now(), on ? 'toast' : 'gone', k]); } };
      new MutationObserver(note).observe(toast, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      const today = document.getElementById('view-today'); let n = 0;
      if (today) new MutationObserver(ms => { if (ms.some(m => m.target === today && m.addedNodes.length)) window.__drawn = ++n; }).observe(today, { childList: true });
      const cnt = document.getElementById('view-count'); let c = 0;
      if (cnt) new MutationObserver(ms => { if (ms.some(m => m.target === cnt && m.addedNodes.length)) window.__drawnCount = ++c; }).observe(cnt, { childList: true });
    });
  });
  return T;
}, ck, log)), width);
const minute = async (T, ms) => { await T.page.evaluate(() => { const f = window.__minutes[window.__minutes.length - 1]; if (f) f(); }); await sleep(ms === undefined ? 200 : ms); };
const now = T => T.page.evaluate(() => performance.now());
const said = async (T, from) => {
  const r = await T.page.evaluate(f => ({ all: window.__seen.filter(x => x[0] >= f), now: performance.now() }), from || 0), out = [];
  r.all.forEach((x, i) => { if (x[1] === 'toast') { const end = r.all[i + 1] ? r.all[i + 1][0] : r.now; out.push('"' + x[2].replace(/\|(red|green)$/, '') + '" ' + (/red$/.test(x[2]) ? 'red ' : '') + ((end - x[0]) / 1000).toFixed(1) + 's' + (r.all[i + 1] ? '' : '+')); } });
  return out.length ? out.join(', then ') : 'nothing';
};
const editor = T => T.sb.handle('mog_editor_login', { p_slug: T.slug, p_pin: '2222' }).data.token;
const apply = (T, ops, label) => { const r = T.sb.handle('mog_editor_apply', { p_token: editor(T), p_label: label || 'x', p_by: 'Sam', p_ops: ops }); if (!r.ok) throw new Error('not applied: ' + r.error + ' ' + (r.detail || '')); return r.data; };
const rename = (T, to, from) => apply(T, [{ rename: 'vendors', from: from || ELPIS, to }], 'Renamed');
const clone = x => JSON.parse(JSON.stringify(x));
const remove = (T, name) => {
  const t = T.s.tables, ops = [];
  t.pickRows.filter(r => r.vendor === name).forEach(r => ops.push({ t: 'pickRows', before: clone(r), after: null }));
  t.items.filter(i => (i.eligible || []).indexOf(name) >= 0 || i.primaryVendor === name).forEach(i => {
    const a = clone(i); a.eligible = a.eligible.filter(v => v !== name); if (a.primaryVendor === name) a.primaryVendor = a.eligible[0] || null;
    ops.push({ t: 'items', before: clone(i), after: a });
  });
  const v = t.vendors.find(x => x.name === name);
  ops.push({ t: 'vendors', before: clone(v), after: null });
  return apply(T, ops, 'Removed');
};
const editItem = (T, id, patch) => { const i = T.s.tables.items.find(x => x.id === id), a = Object.assign(clone(i), patch); return apply(T, [{ t: 'items', before: clone(i), after: a }], 'Edited'); };
const editVendor = (T, name, patch) => { const v = T.s.tables.vendors.find(x => x.name === name); return apply(T, [{ t: 'vendors', before: clone(v), after: Object.assign(clone(v), patch) }], 'Edited'); };
const list = T => T.page.evaluate(() => {
  const v = document.querySelector('#view-count'); if (!v || getComputedStyle(v).display === 'none') return 'count not on screen';
  const rows = Array.from(v.querySelectorAll('.item[data-id]')).map(e => { const i = e.querySelector('.step-val'); return e.dataset.id.slice(-2) + '=' + (i ? i.value || '_' : '?') + (e.querySelector('.vb-backup') ? '(Backup today)' : ''); });
  const els = Array.from(v.querySelectorAll('.item-else')).map(e => e.dataset.else.slice(-2) + ' counted elsewhere');
  const bk = Array.from(v.querySelectorAll('.bk-sec')).map(e => '[' + e.querySelector('.bk-sec-title').textContent.trim() + ': ' + Array.from(e.querySelectorAll('.bk-sec-row')).map(r => r.dataset.bk.slice(-2)).join(' ') + ']');
  return (rows.join(' ') || 'no rows') + (els.length ? ' | ' + els.join(', ') : '') + (bk.length ? ' | BACKUP BOX ' + bk.join(' ') : '');
});
const cards = T => T.page.evaluate(() => Array.from(document.querySelectorAll('#view-today .vendor-card')).map(c => c.innerText.replace(/\s+/g, ' ').trim()).join(' ; ') || 'no cards');
const tab = (T, name) => T.page.evaluate(n => { const e = Array.from(document.querySelectorAll('.tab')).find(x => x.getAttribute('data-tab') === n && x.offsetParent); if (!e) throw new Error('no tab ' + n); e.click(); }, name);
const today = T => T.page.evaluate(() => { const v = document.getElementById('view-today'); return v && v.offsetParent ? v.innerText.replace(/\s+/g, ' ').trim() : 'Today not on screen'; });
const store = (T, re) => T.page.evaluate(r => Object.keys(localStorage).filter(k => new RegExp(r).test(k)).sort().map(k => k.replace(/^mog_(v\d+_)?/, '') + ' = ' + String(localStorage.getItem(k)).slice(0, 200)).join(' | ') || 'none', re || '.');
const scroll = (T, n) => T.page.evaluate(v => { const e = document.getElementById('scroll-area'); const t = document.getElementById('view-today'); const s = t && getComputedStyle(t).overflowY === 'auto' ? t : e; if (v !== null) s.scrollTop = v; return Math.round(s.scrollTop); }, n === undefined ? null : n);
const shot = (T, name) => T.page.screenshot({ path: __dirname + '/' + name + '_' + L.BUILD + '.png' });
const review = async T => { await T.page.evaluate(() => document.getElementById('review-btn').click()); await sleep(300);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm');
  await T.page.waitForFunction(() => { const t = document.getElementById('transition-overlay'), v = document.getElementById('view-review'); return v && v.offsetParent && (!t || !t.classList.contains('open')); }, null, { timeout: 30000 }); };
module.exports = Object.assign({}, L, { run, minute, now, said, editor, apply, rename, remove, editItem, editVendor, list, cards, tab, today, store, scroll, shot, review, clone });
