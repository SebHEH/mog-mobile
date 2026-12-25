'use strict';
// The last ones: Undo while an Apply is out, "Imported" replaced by a late message, the session over in the middle of an import,
// several Dismiss one after another, and History on paper.
//   ONLY=a,b node _preview/r2_manage/m8_last.js rprfo .      (or the OLD folder last)
const L = require('../review/lib.js');
const { run, sleep, CHOP, RAM, NAPKINS, DAY, item, flag } = L;
const ROWS = () => !!document.querySelector('#it-tbody tr[data-id]');
const box = f => f.evaluate(() => {
  const o = document.getElementById('mge-dlg-overlay');
  return !o || !o.classList.contains('open') ? 'no box' : document.getElementById('mge-dlg-title').textContent + ': ' + document.getElementById('mge-dlg-msg').textContent + ' [' + Array.from(document.querySelectorAll('#mge-dlg-btns button')).map(b => b.textContent).join(' / ') + ']';
}).catch(() => 'page loading');
const notes = T => (T.s.quickEdits || []).map(q => q.qid + ' ' + q.review).join(', ');
const made = (T, n) => T.calls.slice(n).filter(c => /apply|undo|review/.test(c)).join(', ') || 'none';
const CSV = 'Vendor,Vendor Item Name,Product,Category,Item Code,Last Purch Date\nElpis Wholesale,STRAW PAPER BLK,Paper Straws,Paper Goods,PS-1,' + DAY + '\n';
const toImport = async f => {
  await f.evaluate(() => (document.getElementById('mge-import-btn') || document.getElementById('ov-head-import')).click());
  await f.setInputFiles('input[data-act="file"]', { name: 'v.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await f.waitForFunction(() => !document.getElementById('mei-vendor-step').hidden); await f.click('[data-act="go"]');
  await f.waitForFunction(() => !document.getElementById('mei-item-step').hidden); await f.click('[data-act="go"]'); await sleep(200);
};
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const CASES = {
  undoDuringApply: async (open, say) => {   // Undo pressed for an older change 0.3 s after Apply, 1.5 s answers
    const T = await open(); flag(T, { qid: 900, id: RAM, parBefore: 1, parAfter: 3 }); await T.start(); await T.go('items'); let f = await T.frame('items.html', ROWS);
    await f.click('#it-tbody tr[data-id="' + CHOP + '"] .it-name'); await f.waitForSelector('#pn-pack'); await f.fill('#pn-pack', 'BOX'); await f.click('#pn-save'); await sleep(700);
    await T.go('overview'); f = await T.frame('overview.html', () => !!document.querySelector('[data-apply]') && !!document.querySelector('[data-undo]')); await sleep(500);
    T.delay = 1500; const n = T.calls.length; await f.click('[data-apply]'); await sleep(200); await T.answer(f, 'Apply'); await sleep(300); await f.click('[data-undo]'); await sleep(200); const b = await box(f); if (b !== 'no box') await T.answer(f, 'Undo').catch(() => {}); await sleep(6500);
    const g = await T.frame('overview.html', () => !!document.getElementById('ov-attn-h')); T.delay = 0;
    say(item(T, RAM).par === 3 && item(T).pack === 'CASE' && /applied/.test(notes(T)), 'Apply, then Undo of another change 0.3 s later: both done', b + '; par ' + item(T, RAM).par + ', pack ' + item(T).pack + '; ' + notes(T) + '; ' + made(T, n) + '; box ' + (await box(g)));
  },
  importedReplaced: async (open, say) => {   // Dismiss hangs, the import goes through meanwhile, then Dismiss fails over "Imported"
    const T = await open(); flag(T, { qid: 900, parBefore: 1, parAfter: 3 }); await T.start(); await T.go('overview'); const f = await T.frame('overview.html', () => !!document.querySelector('[data-dismiss]')); let loads = 0; T.page.on('framenavigated', x => { if (x !== T.page.mainFrame()) loads++; });
    T.late = fn => (fn === 'mog_editor_review' ? 4500 : 0); T.fail = fn => (fn === 'mog_editor_review' ? 'lost' : null);
    await f.click('[data-dismiss]'); await sleep(100); await toImport(f); await T.answer(f, 'Import'); await sleep(900); const b1 = await box(f); await sleep(4500); const b2 = await box(f); if (b2 !== 'no box') await T.answer(f, 'OK').catch(() => {}); await sleep(1300);
    const c = await (await T.frame('overview.html', () => !!document.getElementById('ov-attn-h'))).evaluate(() => (document.querySelector('.ov-card') ? Array.from(document.querySelectorAll('.ov-card')).map(e => e.textContent.replace(/\s+/g, ' ').trim()).join(' | ') : ''));
    say(loads === 1, 'Dismiss fails late, over "Imported": the page still loads again', b1 + ' || ' + b2 + ' || loads ' + loads + '; cards ' + c.slice(0, 160) + '; items on the server ' + T.s.tables.items.length);
  },
  importSessionApp: async (open, say) => {
    const T = await open(); await T.start(); await T.go('items'); const f = await T.frame('items.html', ROWS); await toImport(f); T.s.sessions && T.s.sessions.clear && T.s.sessions.clear(); await T.answer(f, 'Import'); await sleep(1600);
    say(/^Imported/.test(await box(f)) && T.s.tables.items.length === 4, 'in the app, the session over at Import: renewed, imported once', (await box(f)) + '; items ' + T.s.tables.items.length + '; msg "' + (await f.evaluate(() => (document.getElementById('mei-msg') || {}).textContent)) + '"');
  },
  importSessionAlone: async (open, say) => {
    const T = await open({ width: 860 }); const f = await T.alone('items.html', ROWS); await toImport(f); T.s.sessions && T.s.sessions.clear && T.s.sessions.clear(); await T.answer(f, 'Import'); await sleep(1200);
    const m = await f.evaluate(() => (document.getElementById('mei-msg') || {}).textContent), card = await f.evaluate(() => { const g = document.getElementById('mge-gate') || document.querySelector('[id*="gate"]'); return g ? g.id + ' ' + getComputedStyle(g).display : 'no gate'; });
    say(!/SESSION_EXPIRED/.test(m), 'by itself, the session over at Import: the PIN card, or words a person can read', 'msg "' + m + '"; ' + card + '; box ' + (await box(f)) + '; items ' + T.s.tables.items.length);
  },
  dismissThree: async (open, say) => {   // 0.6 s answers: three notes, Dismiss pressed on each as soon as it can be
    const T = await open(); flag(T, { qid: 900, parBefore: 1, parAfter: 3 }); flag(T, { qid: 901, id: RAM, parBefore: 1, parAfter: 3 }); flag(T, { qid: 902, id: NAPKINS, parBefore: 1, parAfter: 3 }); await T.start(); await T.go('overview'); const f = await T.frame('overview.html', () => document.querySelectorAll('[data-dismiss]').length === 3);
    T.delay = 600; const t0 = Date.now(); for (const q of [900, 901, 902]) await f.click('[data-dismiss="' + q + '"]'); await sleep(900);
    say((notes(T).match(/dismissed/g) || []).length === 3, 'three notes dismissed one after another', notes(T) + '; ' + (Date.now() - t0) + ' ms; rows left ' + (await f.evaluate(() => document.querySelectorAll('[data-dismiss]').length)));
  }
};
run('m8_last', Object.keys(CASES).filter(k => !only || only.indexOf(k) >= 0).map(k => (open, say) => CASES[k](require('./patch.js').wrap(open), say)));
