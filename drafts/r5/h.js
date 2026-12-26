'use strict';
// Helpers of these cases.  node <case>.js rprfo <folder of a build>
if (!process.argv[3] || /^https?:/.test(process.argv[3])) { console.error('give a folder, never an address'); process.exit(2); }
const D = require('../../.claude/skills/mog-deploy-workflow/scripts/drive.js');
const { sleep, DAY } = D;
const BUILD = /[\\/]old$/.test(process.argv[3]) ? 'OLD' : /fix/.test(process.argv[3]) ? 'FIX' : 'NEW';
const ELPIS = 'Elpis Wholesale';
// Lanes: at most two pages at once from me unless a case opens more itself.
const run = (name, cases, lanes) => {
  const n = lanes || 2, out = Array.from({ length: n }, () => []);
  cases.forEach((c, i) => out[i % n].push(c));
  return D.run(name + ' ' + BUILD, out.filter(l => l.length).map(l => async (open, say) => {
    for (const c of l) {
      const mine = [];
      try { await c(async o => { const T = await watch(await open(o)); mine.push(T); return T; }, say); }
      catch (e) { say(false, 'a case stopped', String(e.message || e).split('\n')[0] + ' ' + ((/[\w-]+\.js:\d+(?=:\d+\)?\s*$)/m.exec((e.stack || '').split('\n').filter(x => /r5/.test(x) && !/h\.js/.test(x))[0] || '') || [''])[0])); }
      for (const T of mine) { await T.page.close().catch(() => {}); }
    }
  }));
};
// Every toast with its time and kind, every busy cover, every view.
async function watch(T) {
  await T.ctx.addInitScript(() => {
    if (window.top !== window) return;
    window.__seen = [];
    document.addEventListener('DOMContentLoaded', () => {
      const toast = document.getElementById('toast'), busy = document.getElementById('busy-overlay');
      let last = '';
      const note = () => { const on = toast.classList.contains('show'), k = on ? toast.textContent.trim() + '|' + (toast.classList.contains('error') ? 'red' : 'green') : ''; if (k !== last) { last = k; window.__seen.push([Date.now(), on ? 'toast' : 'gone', on ? k : '']); } };
      new MutationObserver(note).observe(toast, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      let was = false;
      if (busy) new MutationObserver(() => { const on = busy.classList.contains('open'); if (on !== was) { was = on; window.__seen.push([Date.now(), on ? 'busy' : 'free', '']); } }).observe(busy, { attributes: true, attributeFilter: ['class'] });
    });
  });
  T.errorsSeen = T.errors;
  return T;
}
// What was said since `from`: text, colour, and how long each stood (s).
const said = async (T, from) => {
  const all = (await T.page.evaluate(f => window.__seen.filter(x => x[0] >= f), from || 0)), now = Date.now(), out = [];
  const t = all.filter(x => x[1] === 'toast' || x[1] === 'gone');
  t.forEach((x, i) => { if (x[1] === 'toast') { const end = t[i + 1] ? t[i + 1][0] : now; out.push('"' + x[2].replace(/\|(red|green)$/, '') + '" ' + (/red$/.test(x[2]) ? 'red ' : '') + ((end - x[0]) / 1000).toFixed(1) + 's' + (t[i + 1] ? '' : '+')); } });
  return out.length ? out.join(', then ') : 'nothing';
};
const box = id => '#view-count .item[data-id="' + id + '"] .step-val';
const RAM = 'ITEM-0034', CHOP = 'ITEM-0042', NAP = 'ITEM-0050';
const blur = T => T.page.evaluate(() => document.activeElement && document.activeElement.blur());
const type = async (T, id, n) => { await T.page.fill(box(id), String(n)); await blur(T); };
const val = (T, id) => T.page.evaluate(q => { const e = document.querySelector(q); return e ? e.value : 'no row'; }, box(id));
const saved = (T, day) => Array.from(T.sb.countsIn(T.s, day || DAY).values()).map(c => c.vendor + ' ' + c.id.slice(-2) + '=' + c.onHand).sort().join(', ') || 'none';
const signal = async (T, on) => { T.fail = on ? null : () => 'drop'; await T.ctx.setOffline(!on); };
const toast = T => T.page.evaluate(() => { const e = document.querySelector('#toast'); return e && e.classList.contains('show') ? e.textContent.trim() : ''; });
const editor = T => T.sb.handle('mog_editor_login', { p_slug: T.slug, p_pin: '2222' }).data.token;
const apply = (T, ops, label) => { const r = T.sb.handle('mog_editor_apply', { p_token: editor(T), p_label: label || 'x', p_by: 'Sam', p_ops: ops }); if (!r.ok) throw new Error('not applied: ' + r.error + ' ' + (r.detail || '')); return r.data; };
const rename = (T, to, from) => apply(T, [{ rename: 'vendors', from: from || ELPIS, to }], 'Renamed');
const clone = x => JSON.parse(JSON.stringify(x));
// Removed as Manage does it: the pick rows, the items' lists, then the vendor.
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
const makeVendor = (T, name) => apply(T, [{ t: 'vendors', before: null, after: { name, mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null } }], 'Added');
const top = T => T.page.evaluate(() => { const e = document.querySelector('#topbar-title .lang-en') || document.querySelector('#topbar-title'); return e ? e.textContent.trim() : ''; });
const cards = T => T.page.evaluate(() => Array.from(document.querySelectorAll('.vendor-card')).map(c => c.getAttribute('data-vendor') + ' [' + c.innerText.replace(/\s+/g, ' ').trim() + ']').join(' ; ') || 'no cards');
const card = (T, v) => T.page.locator('.vendor-card').filter({ has: T.page.locator('xpath=self::*') }).evaluateAll((els, name) => { const e = els.find(x => x.getAttribute('data-vendor') === name); if (!e) throw new Error('no card ' + name + ': ' + els.map(x => x.getAttribute('data-vendor')).join(', ')); e.click(); }, v);
const openList = async (T, v) => { await card(T, v || ELPIS); await T.page.waitForSelector('#view-count .item', { state: 'visible' }); };
const list = T => T.page.evaluate(() => {
  const v = document.querySelector('#view-count'); if (!v || getComputedStyle(v).display === 'none') return 'count not on screen';
  const rows = Array.from(v.querySelectorAll('.item[data-id]')).map(e => { const i = e.querySelector('.step-val'); return e.dataset.id.slice(-2) + '=' + (i ? i.value || '_' : '?') + (e.querySelector('.vb-backup') ? '(Backup today)' : ''); });
  const els = Array.from(v.querySelectorAll('.item-else')).map(e => e.dataset.else.slice(-2) + ' counted elsewhere');
  const bk = Array.from(v.querySelectorAll('.bk-sec')).map(e => '[' + e.querySelector('.bk-sec-title').textContent.trim() + ': ' + Array.from(e.querySelectorAll('.bk-sec-row')).map(r => r.dataset.bk.slice(-2)).join(' ') + ']');
  return (rows.join(' ') || 'no rows') + (els.length ? ' | ' + els.join(', ') : '') + (bk.length ? ' | BACKUP BOX ' + bk.join(' ') : '');
});
const text = (T, sel) => T.page.evaluate(q => { const e = document.querySelector(q || '#view-count'); return e ? e.innerText.replace(/\s+/g, ' ').trim() : 'none'; }, sel);
const back = T => T.page.evaluate(() => document.getElementById('back-btn').click());
const store = T => T.page.evaluate(() => Object.keys(localStorage).sort().map(k => k + ' = ' + String(localStorage.getItem(k)).slice(0, 160)));
const drafts = async T => (await store(T)).filter(l => /draft_/.test(l));
const queue = T => T.page.evaluate(() => { const k = Object.keys(localStorage).find(x => /save_queue$/.test(x)); return k ? JSON.parse(localStorage.getItem(k)).map(e => e.vendor + ' ' + e.items.map(i => i.id.slice(-2) + '=' + i.onHand).join('+')).join(', ') || 'empty' : 'empty'; });
module.exports = { run, sleep, DAY, BUILD, ELPIS, RAM, CHOP, NAP, box, blur, type, val, saved, signal, toast, said, rename, remove, makeVendor, apply, editor, clone, top, cards, card, openList, list, text, back, store, drafts, queue };
// A tap on what is visible: a tab of the bar, the other side of the location.
module.exports.tab = (T, name) => T.page.evaluate(n => { const e = Array.from(document.querySelectorAll('.tab')).find(x => x.getAttribute('data-tab') === n && x.offsetParent); if (!e) throw new Error('no tab ' + n); e.click(); }, name);
module.exports.otherSide = T => T.page.evaluate(() => { const e = Array.from(document.querySelectorAll('.side-switch button')).find(x => x.offsetParent && !x.classList.contains('on')); if (!e) throw new Error('no side switch'); e.click(); });
module.exports.manageRail = (T, name) => T.page.evaluate(n => { const e = Array.from(document.querySelectorAll('[data-manage]')).find(x => x.getAttribute('data-manage') === n && x.offsetParent); if (!e) throw new Error('no ' + n + ' in the sidebar'); e.click(); }, name);
