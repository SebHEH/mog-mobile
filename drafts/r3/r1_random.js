'use strict';
// Random evenings. The rule: with the signal there, everything saved and two looks passed, the screen shows what a phone that signs in fresh shows.
//   SEEDS=1,2,3 node r1_random.js rprfo <folder>
const X = require('./x.js');
const { sleep, ELPIS, WEB, TRA, CHOP, RAM, NAPKINS, DAY, NEXT } = X;
const seeds = (process.env.SEEDS || '1,2,3,4,5,6,7,8').split(',').map(Number);
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const jump = (T, ms) => T.page.evaluate(m => { window.__shift += m; }, ms);
const look = async T => { await jump(T, 10000); await T.tick(); await sleep(350); };
const pic = T => T.page.evaluate(() => {
  const on = id => { const e = document.getElementById(id); return e && e.offsetParent; }, tidy = s => s.replace(/\s+/g, ' ').trim();
  const out = { today: '', list: '', review: '' };
  if (on('view-today')) out.today = tidy((document.querySelector('.hero-day') || { innerText: '' }).innerText) + ' ' + (document.querySelector('.override-banner.on') ? 'OVERRIDE ' : '') + Array.from(document.querySelectorAll('#view-today .vendor-card')).map(c => tidy(c.innerText).replace(/ (Someone|Ana)( and \d+ others?)? counting/, '').replace(/ (Last count by|Counting now:?) .*?(?= Not started| \d+ \/ \d+| Reviewed|$)/, '')).sort().join(' ; ');
  if (on('view-count')) out.list = (document.querySelector('#topbar-title .lang-en') || document.getElementById('topbar-title')).textContent.trim() + ': ' + tidy(Array.from(document.querySelectorAll('#view-count .item[data-id], #view-count .item-else, #view-count .bk-sec, #view-count [class*=ovr]')).map(e => (e.dataset.id ? e.dataset.id.slice(-2) + '=' + ((e.querySelector('.step-val') || {}).value || '_') + ' ' : '') + e.innerText).join(' ~ ')).replace(/by [A-Z]\w+/g, '');
  return out;
});
const one = seed => async (open, ck, log) => {
  const r = rng(seed * 7919), pick = a => a[Math.floor(r() * a.length)], steps = [];
  const desk = r() < 0.4, late = process.env.HEAVY ? true : r() < 0.3;
  const o = { phone: !desk, width: 1280, height: 860, before: T => { X.editItem(T, CHOP, { par: 10 }); X.editItem(T, RAM, { par: 6 }); } };
  const T = await X.begin(open, o, late ? DAY + 'T23:50:00' : DAY + 'T20:00:00');
  let closed = false, off = false, extra = 0;
  const names = () => T.s.tables.vendors.map(v => v.name), ana = X.other(T, 'Ana');
  const where = () => X.view(T);
  const D = {
    async open() { const v = await where(); if (!/today/.test(v)) return 'x'; const c = await T.page.evaluate(() => Array.from(document.querySelectorAll('#view-today .vendor-card')).map(e => e.dataset.vendor)); if (!c.length) return 'x'; const n = pick(c); await T.page.evaluate(q => { const e = Array.from(document.querySelectorAll('.vendor-card')).find(x => x.dataset.vendor === q); e.click(); }, n); await sleep(350); return n; },
    async type() { if (!/count/.test(await where())) return 'x'; const ids = await T.page.evaluate(() => Array.from(document.querySelectorAll('#view-count .item[data-id]')).map(e => e.dataset.id)); if (!ids.length) return 'x'; const i = pick(ids), n = Math.floor(r() * 9); if (r() < 0.6) { await X.type(T, i, n); return i.slice(-2) + '=' + n; } await X.typeKeep(T, i, n); return i.slice(-2) + '=' + n + ' (cursor stays)'; },
    async back() { if (!/count|review/.test(await where()) || desk) return 'x'; await X.back(T); return ''; },
    async look() { await look(T); return ''; },
    async minute() { await X.minute(T, 100); return ''; },
    async autosave() { await sleep(4300); return ''; },
    async ana() { const it = pick(T.s.tables.items.filter(i => (i.eligible || []).length)); const v = pick(it.eligible), n = Math.floor(r() * 9); ana.count(v, it.id, n); return v.split(' ')[0] + ' ' + it.id.slice(-2) + '=' + n; },
    async anaPar() { const n = 1 + Math.floor(r() * 20); X.editItem(T, pick([CHOP, RAM, NAPKINS]), { par: n }); return n; },
    async anaToday() { const v = names()[0]; const it = T.s.tables.items.find(i => i.id === CHOP); const n = 1 + Math.floor(r() * 20); T.sb.handle('mog_quick_edit', { p_token: T.sb.handle('mog_login', { p_slug: T.slug, p_pin: '2222' }).data.token, p_by: 'Ana', p_cycle_date: T.s.state.cycleDate, p_kind: 'par_today', p_vendor: it.primaryVendor || v, p_item_id: CHOP, p_par: n }); return n; },
    async override() { const on = r() < 0.6; ana.override(on); return on; },
    async pickDay() { const v = pick(names()), m = 1 + Math.floor(r() * 4); try { ana.pick(v, m); } catch (e) { return 'refused'; } return v + ' x' + m; },
    async rename() { if (extra > 1) return 'x'; const v = pick(names()), to = pick(['Elpis Foods', 'Webstaurant Store', 'Transfer Room', 'Zeta']) + ' ' + (++extra); X.rename(T, to, v); return v + ' > ' + to; },
    async addItem() { const it = pick(T.s.tables.items), v = pick(names().filter(n => (it.eligible || []).indexOf(n) < 0)); if (!v) return 'x'; X.editItem(T, it.id, { eligible: it.eligible.concat(v), primaryVendor: r() < 0.5 ? v : it.primaryVendor }); X.apply(T, [{ t: 'pickRows', before: null, after: { vendor: v, id: it.id, area: 'Expo', shelfOrder: 90, seq: 900 + (++extra) } }], 'Added'); return it.id.slice(-2) + ' at ' + v; },
    async mainVendor() { const it = pick(T.s.tables.items.filter(i => i.eligible.length > 1)); if (!it) return 'x'; const v = pick(it.eligible); X.editItem(T, it.id, { primaryVendor: v }); return it.id.slice(-2) + ' main ' + v; },
    async signal() { off = !off; await X.signal(T, !off, r() < 0.5); return off ? 'off' : 'on'; },
    async close() { if (closed || !late) return 'x'; closed = true; await X.clock(T, NEXT + 'T00:06:00'); X.close(T); return ''; }
  };
  const bag = ['open', 'open', 'type', 'type', 'type', 'back', 'look', 'look', 'look', 'minute', 'autosave', 'ana', 'ana', 'anaPar', 'anaToday', 'override', 'pickDay', 'rename', 'addItem', 'mainVendor', 'signal', 'signal', 'close', 'close'];
  if (process.env.HEAVY) bag.push('rename', 'rename', 'signal', 'signal', 'signal', 'close', 'mainVendor', 'override');
  for (let i = 0; i < 22; i++) { const k = pick(bag); try { const w = await D[k](); if (w !== 'x') steps.push(k + (w === '' ? '' : ' ' + w)); } catch (e) { steps.push(k + ' !! ' + String(e.message).split('\n')[0].slice(0, 90)); } }
  if (off) { await X.signal(T, true); await X.online(T); }
  await T.page.evaluate(() => document.activeElement && document.activeElement.blur()); await sleep(4500);
  await look(T); await sleep(200); await look(T); await sleep(200); await look(T);
  const a = await pic(T);
  const at = await T.page.evaluate(() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); });
  const F = await X.begin(open, { phone: !desk, width: 1280, height: 860 }, at, T); await sleep(400);
  if (a.list) { const v = a.list.split(': ')[0]; await F.page.evaluate(q => { const e = Array.from(document.querySelectorAll('.vendor-card')).find(x => x.dataset.vendor === q); if (e) e.click(); }, v); await sleep(700); }
  if (!a.today && a.list) { /* a phone: only the list */ }
  await look(F);
  const b = await pic(F); if (!a.today) b.today = ''; if (!a.list) b.list = '';
  const bare = s => s.replace(/When is this vendor.*?Auto ~ ~ /, 'PICKER ');
  a.list = bare(a.list); b.list = bare(b.list);
  const same = a.today === b.today && a.list === b.list, q = await X.queue(T);
  ck(same && q === 'empty', 'seed ' + seed + (desk ? ' computer' : ' phone') + ': the same as a fresh sign-in', same && q === 'empty' ? steps.length + ' steps, on ' + (await X.view(T)) :
    (a.today !== b.today ? '\n     TODAY ' + a.today + '\n     FRESH ' + b.today : '') + (a.list !== b.list ? '\n     LIST  ' + a.list + '\n     FRESH ' + b.list : '') + (q === 'empty' ? '' : '\n     QUEUE ' + q) + '\n     STEPS ' + steps.join(' > '));
};
X.run('r1 random', seeds.map(one), 2);
