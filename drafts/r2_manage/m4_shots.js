'use strict';
// Every Manage page and box as a picture, in the app at 1280 and by itself at 390, with the texts under the contrast norm.
//   node _preview/r2_manage/m4_shots.js tnytf .      (or the OLD folder last)
const fs = require('fs'), path = require('path');
const L = require('../review/lib.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY, flag } = L;
const BUILD = /old/i.test(path.basename(path.resolve(process.argv[3] || '.'))) ? 'old' : 'new';
const DIR = path.join(__dirname, 'shots'); fs.mkdirSync(DIR, { recursive: true }); fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
const scan = f => f.evaluate(() => {
  const rgb = s => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(/[ ,\/]+/).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat([1]);
  const lum = c => { const v = c.slice(0, 3).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = e => { const st = []; for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n), b = rgb(c.backgroundColor); if (b && b[3] > 0) { st.push(b); if (b[3] === 1) break; } } let r = [255, 255, 255, 1]; for (const b of st.reverse()) r = over(b, r); return r; };
  const box = document.querySelector('.mge-dlg-overlay.open'), out = new Map();
  (box || document.body).querySelectorAll('*').forEach(e => {
    const own = Array.from(e.childNodes).some(n => n.nodeType === 3 && n.textContent.trim());
    const svg = e.namespaceURI === 'http://www.w3.org/2000/svg' && e.tagName !== 'svg' && e.tagName !== 'g';
    if (!own && !svg) return;
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
    const c = getComputedStyle(e); if (c.visibility === 'hidden' || c.display === 'none') return;
    let op = 1; for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); op *= Number(s.opacity); if (s.display === 'none' || s.visibility === 'hidden') return; }
    if (op < 0.15) return;
    const bg = bgOf(svg ? e.ownerSVGElement.parentElement : e);
    const fg = rgb(svg ? (c.stroke !== 'none' ? c.stroke : c.fill) : c.color); if (!fg || fg[3] === 0) return;
    fg[3] = fg[3] * op;
    const k = ratio(over(fg, bg), bg), size = parseFloat(c.fontSize), big = svg || size >= 24 || (size >= 18.6 && Number(c.fontWeight) >= 700);
    if (k >= (big ? 3 : 4.5) || e.disabled || e.closest('[disabled], [inert]')) return;
    const cls = (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.className.baseVal === undefined ? e.className : e.className.baseVal).trim().replace(/ +/g, '.'));
    const key = cls + '  ' + c.color + ' on rgb(' + bg.slice(0, 3).map(Math.round).join(',') + ')';
    if (!out.has(key)) out.set(key, k.toFixed(2) + ' "' + e.textContent.trim().replace(/\s+/g, ' ').slice(0, 34) + '"');
  });
  return Array.from(out).map(([k, v]) => v + '  ' + k);
}).catch(e => ['scan failed: ' + e.message.slice(0, 100)]);
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const found = {};
const shot = async (T, name, f) => {
  await T.page.screenshot({ path: path.join(DIR, T.slug + '_' + BUILD + '_' + name + '.png') });
  for (const x of await scan(f || T.page.mainFrame())) (found[x] = found[x] || []).push(name);
};
const seed = T => {
  if (T.slug.indexOf('tny') === 0) Object.assign(T.s.profile, { concept: 'teasnyou', location: 'Teas’n You Tysons FOH', abbr: 'TNYT' });
  const names = [[1, RAM, 'Ramekin Cups (2oz)'], [2, CHOP, 'Chopsticks']];
  for (let d = 1; d < 16; d += 2) for (const [i, id, name] of names) {
    const day = new Date(Date.parse(DAY + 'T12:00:00Z') - d * 864e5).toISOString().slice(0, 10);
    T.s.log.push({ cycleDate: day, seq: i, vendor: d % 4 === 1 ? ELPIS : 'Webstaurant', id, name, pack: 'CASE', area: 'Expo', onHandPrev: i === 1 ? 0 : 9, qty: 2 + (d % 3), loggedAt: day + 'T04:00:00Z' });
  }
  T.theirs(t => {
    t.items.push(Object.assign({}, t.items[2], { id: 'ITEM-0060', name: 'Old Cups', active: false, seq: 9 }),
                 Object.assign({}, t.items[2], { id: 'ITEM-0061', name: 'Straws', par: null, seq: 10 }));
    t.vendors[2].mults = [0, 0, 0, 0, 0, 0, 0];
  });
  flag(T, { qid: 900, parBefore: 1, parAfter: 3 }); flag(T, { qid: 901, kind: 'add_today', vendor: 'Transfer', id: 'ITEM-0060' });
};
const at = (T, file) => T.page.frames().find(x => x.url().indexOf('editor/' + file) >= 0);
const boxUp = f => f.waitForSelector('#mge-dlg-overlay.open', { timeout: 6000 });
const CSV = 'Vendor,Vendor Item Name,Product,Category,Item Code,Last Purch Date\nElpis Wholesale,STRAW PAPER BLK,Paper Straws,Paper Goods,PS-1,' + DAY + '\nCostco,LID 16OZ,Lids 16oz,Paper Goods,L-16,' + DAY + '\n';
const imported = async (T, f, w) => {
  await f.setInputFiles('input[data-act="file"]', { name: 'v.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await f.waitForFunction(() => !document.getElementById('mei-vendor-step').hidden); await sleep(200); await shot(T, w + '_import1', f);
  await f.click('[data-act="go"]'); await f.waitForFunction(() => !document.getElementById('mei-item-step').hidden); await sleep(200); await shot(T, w + '_import2', f);
  await f.click('[data-act="go"]'); await boxUp(f); await sleep(150); await shot(T, w + '_import_ask', f);
  await T.answer(f, 'Import'); await f.waitForFunction(() => document.getElementById('mge-dlg-title').textContent === 'Imported'); await sleep(200); await shot(T, w + '_imported', f);
};
const CASES = {
  app1: async (open, say) => {   // in the app: Overview, its question, its message; Changes with Undo
    const T = await open(); seed(T); await T.start(); await T.go('overview');
    const f = await T.frame('overview.html', () => !!document.querySelector('[data-apply]')); await sleep(900); await shot(T, '1280_overview', f);
    await f.click('[data-apply="900"]'); await boxUp(f); await shot(T, '1280_overview_ask', f); await T.answer(f, 'Cancel');
    await f.click('[data-apply="901"]'); await boxUp(f); await T.answer(f, 'Apply'); await sleep(700); await shot(T, '1280_overview_cant', f); await T.answer(f, 'OK');
    await f.click('#ov-head-import'); await sleep(400); await shot(T, '1280_import0', f); await imported(T, f, '1280'); await T.answer(f, 'OK'); await sleep(900);
    await T.go('changes'); const g = await T.frame('changes.html', () => !!document.querySelector('[data-undo]')); await sleep(300); await shot(T, '1280_changes', g);
    await g.click('[data-undo]'); await boxUp(g); await shot(T, '1280_changes_ask', g);
    say(true, 'app1');
  },
  app2: async (open, say) => {   // Items and Vendors, with their questions
    const T = await open(); seed(T); await T.start(); await T.go('items');
    const f = await T.frame('items.html', () => !!document.querySelector('#it-tbody tr[data-id]')); await sleep(700); await shot(T, '1280_items', f);
    await f.click('#it-tbody tr[data-id="' + CHOP + '"] .it-name'); await f.waitForSelector('#pn-pack'); await f.fill('#pn-pack', 'BOX'); await sleep(150); await shot(T, '1280_items_open', f);
    await f.click('#it-tbody tr[data-id="' + RAM + '"] .it-name'); await boxUp(f); await shot(T, '1280_items_leave', f); await T.answer(f, 'Cancel');
    await f.click('#pn-delete'); await boxUp(f); await shot(T, '1280_items_delete', f); await T.answer(f, 'Cancel');
    await f.click('#pn-save'); await sleep(600); await shot(T, '1280_items_saved', f);
    await f.evaluate(id => document.querySelector('input[data-chk="' + id + '"]').click(), RAM); await sleep(200); await shot(T, '1280_items_bulk', f);
    await T.go('vendors'); const g = await T.frame('vendors.html', () => !!document.querySelector('#vd-tbody tr[data-name]')); await sleep(400); await shot(T, '1280_vendors', g);
    await g.click('#vd-tbody tr[data-name="' + ELPIS + '"]'); await g.waitForSelector('#pn-mename'); await g.fill('#pn-mename', 'X'); await sleep(150); await shot(T, '1280_vendors_open', g);
    await g.click('#pn-remove'); await boxUp(g); await shot(T, '1280_vendors_remove', g);
    say(true, 'app2');
  },
  app3: async (open, say) => {   // Storage areas, Shelf to Sheet, Order history
    const T = await open(); seed(T); await T.start(); await T.go('areas');
    const f = await T.frame('areas.html', () => document.querySelectorAll('#ar-list li.ar-row').length > 1); await f.fill('#ar-new', 'Freezer'); await f.click('#ar-add-btn'); await sleep(300); await shot(T, '1280_areas', f);
    await T.go('pickpath'); await boxUp(f); await shot(T, '1280_areas_leave', f); await T.answer(f, "Don't save");
    const g = await T.frame('pickpath.html', () => !!document.querySelector('.sh-v[data-vendor]')); await sleep(500); await shot(T, '1280_pickpath', g);
    await T.page.click('.rail [data-tab="history"]'); let h = null; for (let i = 0; i < 60 && !(h = at(T, 'history.html')); i++) await sleep(100); await sleep(1800);
    for (let i = 0; i < 4; i++) { await h.evaluate(n => document.querySelectorAll('.top-tab')[n].click(), i); await sleep(900); await shot(T, '1280_history' + i, h); }
    say(true, 'app3');
  },
  alone1: async (open, say) => {   // by itself at 390: the PIN card, Items
    const T = await open({ width: 390, height: 844 }); seed(T);
    await T.goto(T.slug + '/editor/items.html'); await T.page.waitForSelector('#mge-pin'); await sleep(500); await shot(T, '390_pin');
    await T.cardIn('2222'); const f = T.page.mainFrame(); await f.waitForSelector('#it-tbody tr[data-id]'); await sleep(700); await shot(T, '390_items');
    await f.click('#it-tbody tr[data-id="' + CHOP + '"] .it-name', { timeout: 4000 }).catch(e => console.log('390 items row: ' + e.message.split('\n')[0]));
    await sleep(500); await shot(T, '390_items_open');
    const hit = await f.evaluate(() => ['pn-close', 'pn-save', 'pn-cancel', 'pn-delete', 'pn-name', 'pn-pack', 'pn-par'].map(id => { const e = document.getElementById(id); if (!e) return id + ' none'; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return id + (x === e || e.contains(x) ? ' ok' : ' covered by ' + (x ? (x.id || x.className || x.tagName) : 'nothing') + ' at ' + Math.round(r.left) + ',' + Math.round(r.top)); }).join('; '));
    console.log('       390 items panel (' + BUILD + '): ' + hit);
    await f.evaluate(() => { const e = document.getElementById('pn-pack'); e.value = 'BOX'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await f.evaluate(() => document.getElementById('pn-delete').click()); await boxUp(f); await shot(T, '390_items_delete'); await T.answer(f, 'Cancel');
    await f.evaluate(() => document.getElementById('pn-close').click()); await boxUp(f); await shot(T, '390_items_leave'); await T.answer(f, "Don't save"); await sleep(300);
    await f.evaluate(() => document.getElementById('mge-reviews-btn').click()); await sleep(200); await shot(T, '390_reviews');
    await f.evaluate(() => document.querySelector('#mge-reviews [data-apply="900"]').click()); await boxUp(f); await shot(T, '390_reviews_ask'); await T.answer(f, 'Cancel');
    await f.evaluate(() => document.getElementById('mge-reviews-btn').click());
    await f.evaluate(() => document.getElementById('mge-import-btn').click()); await sleep(300); await shot(T, '390_import0'); await imported(T, f, '390');
    say(true, 'alone1');
  },
  alone2: async (open, say) => {   // by itself at 390: the others
    const T = await open({ width: 390, height: 844 }); seed(T);
    const f = await T.alone('overview.html', () => !!document.querySelector('[data-apply]')); await sleep(800); await shot(T, '390_overview');
    for (const p of ['index', 'vendors', 'areas', 'pickpath', 'changes', 'history']) { await T.goto(T.slug + '/editor/' + p + '.html'); await sleep(1700); await shot(T, '390_' + p); }
    for (let i = 1; i < 4; i++) { await f.evaluate(n => { const t = document.querySelectorAll('.top-tab')[n]; if (t) t.click(); }, i); await sleep(800); await shot(T, '390_history' + i); }
    await T.goto(T.slug + '/editor/vendors.html'); await sleep(1500); await f.evaluate(() => document.querySelector('#vd-tbody tr[data-name]').click()); await sleep(400); await shot(T, '390_vendors_open');
    say(true, 'alone2');
  }
};
process.on('exit', () => { const out = Object.keys(found).sort().map(k => k + '   [' + found[k].join(' ') + ']').join('\n'); fs.writeFileSync(path.join(__dirname, 'out', 'contrast_' + process.argv[2] + '_' + BUILD + '.txt'), out + '\n'); });
run('m4_shots', Object.keys(CASES).filter(k => !only || only.indexOf(k) >= 0).map(k => CASES[k]));
