'use strict';
// Shared by the review's scripts.
const D = require('../../.claude/skills/mog-deploy-workflow/scripts/drive.js');
const { sleep, DAY } = D;
const CHOP = 'ITEM-0042', NAPKINS = 'ITEM-0050', RAM = 'ITEM-0034', LIDS = 'ITEM-0051', ELPIS = 'Elpis Wholesale';
const NEXT = new Date(Date.parse(DAY + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
const item = (T, id) => T.s.tables.items.find(i => i.id === (id || CHOP));
// Another phone, through the same functions the app calls.
const ana = T => {
  const tok = T.sb.handle('mog_login', { p_slug: T.slug, p_pin: '2222' }).data.token;
  const h = (fn, p) => { const r = T.sb.handle(fn, Object.assign({ p_token: tok, p_by: 'Ana' }, p)); if (!r.ok) throw new Error('ana: ' + r.error); return r; };
  return {
    today: (n, id) => h('mog_quick_edit', { p_cycle_date: T.s.state.cycleDate, p_kind: 'par_today', p_vendor: ELPIS, p_item_id: id || CHOP, p_par: n }),
    clear: id => h('mog_quick_edit', { p_cycle_date: T.s.state.cycleDate, p_kind: 'par_today_clear', p_vendor: ELPIS, p_item_id: id || CHOP }),
    good: (n, id) => h('mog_set_par', { p_item_id: id || CHOP, p_par_before: item(T, id).par, p_par: n })
  };
};
const inForce = (T, id) => (T.s.quickEdits || []).filter(x => x.active && x.kind === 'par_today' && x.id === (id || CHOP)).map(x => (x.by || 'me') + ' ' + x.parAfter + ' on ' + x.cycle).join(', ') || 'none';
const edits = T => (T.s.quickEdits || []).map(q => (q.by || 'me') + ' ' + q.kind + ' ' + (q.parAfter === null ? q.id : q.parAfter) + ' on ' + q.cycle + (q.active ? '' : ' off') + ' (' + q.review + ')').join(', ') || 'none';
const toast = T => T.page.evaluate(() => { const e = document.querySelector('.toast.show, #toast.show, #toast'); return e ? e.textContent.trim() : ''; });
const squash = s => String(s || '').replace(/\s+/g, ' ').trim();
const row = (T, id) => T.page.evaluate(i => { const e = document.querySelector('.item[data-id="' + i + '"]'); return e ? e.innerText + ' [' + (e.querySelector('.step-val') || {}).value + ']' : 'no row'; }, id || CHOP).then(squash);
const count = async (T, vendor) => {
  await T.start();
  await T.page.click('.vendor-card[data-vendor="' + (vendor || ELPIS) + '"]');
  await T.page.waitForSelector('.item .step-val');
};
const sheet = async (T, id) => {
  await T.page.evaluate(i => document.querySelector('.item[data-id="' + i + '"] .item-info.qe-tap').click(), id || CHOP);
  await T.page.waitForSelector('#qe-par');
  const s = await T.page.evaluate(() => ({ par: document.getElementById('qe-par').value, all: document.getElementById('qe-par').parentElement.innerText }));
  s.all = squash(s.all).slice(0, 140);
  return s;
};
const press = async (T, n, button) => {   // up to the question on screen
  if (n !== null) await T.page.fill('#qe-par', String(n));
  await T.page.click(button);
  await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block');
};
const idle = T => T.page.waitForFunction(() => !document.getElementById('busy-overlay').classList.contains('open'), null, { timeout: 40000 });
const save = async (T, n, button) => { await press(T, n, button); await T.page.click('#modal-confirm'); await sleep(150); await idle(T); await sleep(250); };
const text = (f, sel) => f.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel).then(squash);
const dialog = f => text(f, '#mge-dlg-overlay.open');
// Answers of fn worked out at once, delivered ms later (a slow way back): the driver's own delay is before the server sees the call.
const slowBack = async (T, want, ms) => {
  let left = want.times || 1;
  await T.ctx.route(/supabase\.co/, async route => {
    const rq = route.request(), fn = (rq.url().split('/rpc/')[1] || '');
    if (rq.method() !== 'POST' || fn !== want.fn || left <= 0) return route.fallback();
    left--;
    const out = JSON.stringify(T.sb.handle(fn, JSON.parse(rq.postData() || '{}')));
    T.calls.push(fn + ' (slow back)');
    await sleep(ms);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: out }).catch(() => {});
  });
};
const flag = (T, more) => { T.s.quickEdits = (T.s.quickEdits || []).concat([Object.assign({ qid: 900 + (T.s.quickEdits || []).length, at: new Date().toISOString(), cycle: '2026-12-20', by: 'Maria', active: false, review: 'open', kind: 'par_today', vendor: ELPIS, id: CHOP, parBefore: null, parAfter: null }, more)]); };
const midnight = T => { T.s.state.cycleDate = NEXT; (T.s.quickEdits || []).forEach(q => { q.active = false; }); };
module.exports = Object.assign({ CHOP, NAPKINS, RAM, LIDS, ELPIS, NEXT, item, ana, inForce, edits, toast, row, count, sheet, press, save, idle, text, dialog, slowBack, flag, midnight, squash }, D);
