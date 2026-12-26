'use strict';
// Reviewer's third look, 2: two saves for one list. The vendor renamed or removed between them, another list opened, a draft
// from last night, the same item on both days, no signal around midnight, Review with no signal, how long the screen is covered.
const L = require('./lib.js');
const { sleep, DAY, NEXT } = L;
const A = 'Adams Produce', NEWA = 'Adams Fresh', B = 'Baldor', a1 = L.own(A, 1), a2 = L.own(A, 2), a3 = L.own(A, 3), b1 = L.own(B, 1);
const vis = (T, v) => T.page.evaluate(x => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const pars = T => { L.big(T, 3); T.theirs(t => t.items.forEach(i => { i.par = 10; })); };
const saves = T => L.calls(T).split(', ').filter(x => /save_counts/.test(x)).join(', ') || 'no save';
const rename = (T, from, to) => { const tok = T.sb.handle('mog_editor_login', { p_slug: T.slug, p_pin: '2222' }).data.token, r = T.sb.handle('mog_editor_apply', { p_token: tok, p_label: 'x', p_by: 'Sam', p_ops: [{ rename: 'vendors', from, to }] }); if (!r.ok) throw new Error('rename: ' + r.error); };
const remove = (T, who) => T.theirs(t => { t.vendors = t.vendors.filter(v => v.name !== who); t.pickRows = t.pickRows.filter(p => p.vendor !== who); t.items.forEach(i => { i.eligible = i.eligible.filter(v => v !== who); if (i.primaryVendor === who) i.primaryVendor = i.eligible[0] || null; }); });
// 5 typed last night, refused all night; 10 AM, the list has turned, 3 typed: both unsaved
const both = async (open, opts, rule) => {
  const T = await L.begin(open, Object.assign({ before: pars }, opts), DAY + 'T21:58:00'); await L.openList(T, A); T.rule = fn => fn === 'mog_save_counts2' ? { how: 500 } : null;
  await L.type(T, a1, 5); await sleep(300); await vis(T, 'hidden'); await sleep(200); L.close(T); await L.clock(T, NEXT + 'T10:00:00'); await vis(T, 'visible'); await sleep(3100); await L.tick(T, 900); await L.mark(T); T.from = T.net.length;
  await L.type(T, a2, 3); T.rule = rule || null; return T;
};
const box = (T, id) => T.page.evaluate(q => (document.querySelector(q) || { value: 'no box' }).value, L.box(id));
L.run('third look 2', [
  async (open, ck, log) => {   // 0: PHONE: renamed while the first part is on its way
    let n = 0; const T = await both(open, {}, fn => fn === 'mog_save_counts2' && ++n === 1 ? { post: 2500 } : null); T.after = (fn, b, k) => { if (fn === 'mog_save_counts2' && n === 1 && !T.did) { T.did = true; rename(T, A, NEWA); } };
    await sleep(5000); await L.tick(T, 900); await sleep(3200); await L.tick(T, 900); await sleep(3000);
    ck(/Adams 01=5, Adams 02=3/.test(L.counts(T, NEXT)) && Array.from(T.sb.countsIn(T.s, NEXT).values()).every(c => c.vendor === NEWA), 'renamed between the two: both are on today\'s list under the new name', Array.from(T.sb.countsIn(T.s, NEXT).values()).map(c => c.vendor + ' ' + c.id.slice(-2) + '=' + c.onHand).join(', ') + ' | ' + saves(T) + ' | ' + await L.top(T) + ' ' + await L.rows(T) + ' | said ' + await L.says(T) + ' | queue ' + await L.queue(T));
  },
  async (open, ck, log) => {   // 1: PHONE: removed while the first part is on its way
    let n = 0; const T = await both(open, {}, fn => fn === 'mog_save_counts2' && ++n === 1 ? { post: 2500 } : null); T.after = fn => { if (fn === 'mog_save_counts2' && n === 1 && !T.did) { T.did = true; remove(T, A); } };
    await sleep(5000); await L.tick(T, 900); await sleep(3200); await L.tick(T, 900); await sleep(5500); const s = await L.says(T);
    ck(await L.view(T) === 'today' && /was removed/.test(s) && !/Couldn.t save/.test(s), 'removed between the two: Today, and it says so', await L.view(T) + ' | ' + L.db(T) + ' | ' + saves(T) + ' | said ' + s + ' | queue ' + await L.queue(T));
  },
  async (open, ck, log) => {   // 2: PHONE: 5 typed at 9:50 PM and refused, the app started again: it's back in its box, unsaved. Locked. 10 AM: 3 typed
    const T = await L.begin(open, { before: pars }, DAY + 'T21:50:00'); await L.openList(T, A); T.rule = fn => fn === 'mog_save_counts2' ? { how: 500 } : null; await L.type(T, a1, 5); await sleep(600);
    await T.page.reload(); await T.page.waitForSelector('.vendor-card', { timeout: 15000 }).catch(() => {}); await sleep(1500); if (await T.page.evaluate(() => !document.querySelector('.vendor-card'))) { log('asked for the PIN', await L.view(T)); await T.start(); }
    await sleep(500); await L.openList(T, A); await sleep(600); const back = await box(T, a1); await vis(T, 'hidden'); await sleep(200); L.close(T); await L.clock(T, NEXT + 'T10:00:00'); await vis(T, 'visible'); await sleep(3100); await L.tick(T, 900); T.rule = null; await L.mark(T); await L.type(T, a2, 3); await sleep(6500); await L.tick(T, 900);
    const s = await L.says(T); ck(!/01=5/.test(L.counts(T, NEXT)) || /weren.t ordered/.test(s), 'last night\'s number from the draft isn\'t today\'s without a word', 'back in its box: ' + back + ' | ' + L.db(T) + ' | said ' + s + ' | ' + saves(T));
  },
  async (open, ck, log) => {   // 3: PHONE: 5 saved at 11:59 PM, still on its way when the phone was locked; 10 AM: 4 typed over it, "Save for later"; then the old one arrives, late
    const T = await L.begin(open, { before: pars }, DAY + 'T23:59:20'); await L.openList(T, A); let n = 0, go = null; const wait = new Promise(y => { go = y; }); T.rule = fn => fn === 'mog_save_counts2' && ++n === 1 ? { pre: 1 } : null;
    const real = T.sb.handle.bind(T.sb); let held = false; await T.ctx.route(/mog_save_counts2/, async r => { if (!held && r.request().method() === 'POST') { held = true; await wait; } return r.fallback(); });
    await L.type(T, a1, 5); await sleep(4300); L.close(T); await L.clock(T, NEXT + 'T10:00:00'); await vis(T, 'visible'); await sleep(900); await L.tick(T, 900); await L.mark(T); await L.type(T, a1, 4); await T.page.click('#save-continue-btn'); await sleep(2600);
    const before = L.db(T); go(); await sleep(3000); await L.tick(T, 900); ck(/01=4/.test(L.counts(T, NEXT)), 'the 4 typed this morning stays today\'s when last night\'s save arrives after it', 'before: ' + before + ' | after: ' + L.db(T) + ' | ' + saves(T) + ' | said ' + await L.says(T));
  },
  async (open, ck, log) => {   // 4: PHONE: no signal around midnight: 5 at 11:59:57 PM, 3 at 12:00:03 AM, the signal back at 12:02, the store still on last night's day
    const T = await L.begin(open, { before: pars }, DAY + 'T23:59:40'); await L.openList(T, A); await L.signal(T, false); await L.mark(T); await L.clock(T, DAY + 'T23:59:57'); await L.type(T, a1, 5); await L.clock(T, NEXT + 'T00:00:03'); await L.type(T, a2, 3); await sleep(5200);
    const q = await L.queue(T); await L.clock(T, NEXT + 'T00:02:00'); await L.signal(T, true); await L.online(T); await sleep(2500); await L.tick(T, 1500); const s = await L.says(T);
    ck(/Adams 01=5, Adams 02=3/.test(L.counts(T, DAY)) && !/02=3|01=5/.test(L.counts(T, NEXT)) && !/weren.t ordered/.test(s), 'both are in the order still open, and nobody hears otherwise', 'waited: ' + q + ' | ' + L.db(T) + ' | said ' + s + ' | ' + saves(T));
  },
  async (open, ck, log) => {   // 5: PHONE: both unsaved, no signal at 10 AM, Review; then the signal is back while Review is open
    const T = await both(open, {}, null); await L.signal(T, false); await T.page.click('#review-btn'); await sleep(1500); const r1 = await L.text(T, '#view-review'); await L.signal(T, true); await L.online(T); await sleep(3500); await L.tick(T, 1500); await sleep(3200); await L.tick(T, 1500);
    const r2 = await L.text(T, '#view-review'), five = /item 1 .{0,40}5/.test(r2); log('Review with no signal', r1.slice(0, 330)); ck(/01=5/.test(L.counts(T, NEXT)) === /\b5 on hand|on hand 5|\b5 →/i.test(r2), 'Review shows what today\'s list has', r2.slice(0, 330) + ' | ' + L.db(T) + ' | said ' + await L.says(T) + ' | ' + saves(T));
  },
  async (open, ck, log) => {   // 6: PHONE: both unsaved, a dead signal the browser takes for good: how long "Save for later" covers the screen
    const T = await both(open, {}, fn => ({ how: 'hang' })); const t0 = Date.now(); await T.page.click('#save-continue-btn'); await sleep(500);
    await T.page.waitForFunction(() => { const t = document.getElementById('transition-overlay'), b = document.getElementById('save-continue-btn'); return (!t || !t.classList.contains('open')); }, null, { timeout: 70000 }).catch(() => {}); const sec = Math.round((Date.now() - t0) / 100) / 10;
    ck(sec < 20, 'the screen is covered no longer than for one save (15 s)', sec + ' s | said ' + await L.says(T) + ' | queue ' + await L.queue(T) + ' | ' + await L.view(T));
  }
], 2);
