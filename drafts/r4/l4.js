'use strict';
// Reviewer's look 4: Review's new read against the close, a rename and a removal; a thrown-away number in the full order list; the unsaved number once the window is hidden.
const L = require('./lib.js');
const { sleep, DAY, NEXT, CHOP, RAM, NAPKINS, ELPIS, WEB } = L;
const vis = (T, v) => T.page.evaluate(x => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const pars = T => T.theirs(t => t.items.forEach(i => { i.par = 10; }));
const full = T => T.page.evaluate(() => { const b = document.getElementById('view-full-btn'); if (b) b.click(); return !!b; });
const ops = (T, list) => { const r = T.sb.handle('mog_editor_apply', { p_token: T.sb.handle('mog_editor_login', { p_slug: T.slug, p_pin: '2222' }).data.token, p_label: 'x', p_by: 'Sam', p_ops: list }); if (!r.ok) throw new Error('editor: ' + r.error); };
const oneReviewed = async T => {
  L.other(T).count(WEB, NAPKINS, 0); await sleep(3200); await L.tick(T);
  await T.page.evaluate(v => document.querySelector('.pill-mark[data-mark-vendor="' + v + '"]').click(), WEB); await sleep(250);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm');
  await sleep(2500);
};
const review = async T => { await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn', { timeout: 20000 }); };
const flags = T => T.page.evaluate(() => Object.keys(localStorage).filter(k => /review/i.test(k)).map(k => k.slice(-28) + ' ' + localStorage.getItem(k)).join(' ; '));
L.run('look 4', [
  async (open, ck, log) => {   // 0: counted and saved at 11:50 PM; the close; "Review order" and "Mark as reviewed" before the read is back
    const T = await L.begin(open, { before: pars }, DAY + 'T23:50:00'); await L.openList(T);
    await L.type(T, CHOP, 4); await sleep(4700);
    L.close(T); await L.clock(T, NEXT + 'T00:16:00'); await sleep(3200);
    T.rule = fn => fn === 'mog_snapshot2' ? { post: 1800 } : null; await L.mark(T);
    await review(T); await sleep(150); const first = (await L.text(T, '#view-review')).slice(0, 110);
    await T.page.click('#markreview-btn'); await sleep(2600);
    log('Review at once // under the dialog', first + ' // ' + (await L.text(T, '#view-review')).slice(0, 130) + ' | said ' + await L.says(T));
    T.rule = null; await T.page.click('#modal-confirm'); await sleep(3600); const c1 = await L.card(T), f = await flags(T);
    await L.tick(T, 900); await sleep(3200); await L.tick(T, 900); const c2 = await L.card(T);
    ck(!/Reviewed/i.test(c2), 'on the new day the uncounted vendor isn\'t "Reviewed"', c1 + ' then ' + c2 + ' | day ' + await L.hero(T) + ' | db ' + L.db(T) + ' | ' + f);
  },
  async (open, ck, log) => {   // 1: saved, renamed in the same moment, one look, Back, no signal: does the list open under the new name with its count
    const T = await L.begin(open, { before: pars }); await L.openList(T);
    await L.type(T, CHOP, 4); await sleep(4250); ops(T, [{ rename: 'vendors', from: ELPIS, to: 'Elpis Foods' }]); await sleep(3200); await L.tick(T, 1200);
    log('after the look', 'top ' + await L.top(T) + ' | ' + await L.rows(T) + ' | said ' + await L.says(T) + ' | db ' + L.db(T));
    await L.signal(T, false); await L.back(T); await sleep(300); log('Today', await L.card(T, 'Elpis Foods'));
    await L.openList(T, 'Elpis Foods'); await sleep(300); const r = await L.rows(T); ck(/42\[4\]/.test(r), 'no signal: the renamed list opens with its count', r);
  },
  async (open, ck, log) => {   // 2: the vendor is removed just as Review opens
    const T = await L.begin(open, { before: pars }); await L.openList(T);
    await L.type(T, CHOP, 4); await sleep(4600); await sleep(3200);
    ops(T, [{ delete: 'vendors', name: ELPIS }]); await L.mark(T);
    await T.page.click('#review-btn'); await sleep(2500);
    log('Review of a removed vendor', 'view ' + await L.view(T) + ' | said ' + await L.says(T) + ' | db ' + L.db(T) + ' | ' + (await L.text(T, '#view-review')).slice(0, 120));
    await L.tick(T, 1200); await sleep(3300); await L.tick(T, 1200);
    ck((await L.view(T)) === 'today', 'it ends on Today', 'view ' + await L.view(T) + ' | said ' + await L.says(T) + ' | ' + await L.card(T));
  },
  async (open, ck, log) => {   // 3: the list was drawn again (a par changed), 4 typed, "Don't save", no signal: the full order list and the list
    const T = await L.begin(open, { before: pars }); await oneReviewed(T); await L.openList(T);
    L.other(T).good(12, RAM); await sleep(3200); await L.tick(T, 900); log('drawn again', await L.rows(T) + ' | said ' + await L.says(T));
    await L.type(T, CHOP, 4); await sleep(100); await T.page.evaluate(() => document.getElementById('back-btn').click()); await sleep(400);
    await T.page.click('#modal-tertiary'); await sleep(700); log('not saved', 'view ' + await L.view(T) + ' | db ' + L.db(T) + ' | ' + await L.card(T));
    await L.signal(T, false); const had = await full(T); await sleep(900); const r = await L.text(T, '#view-recap');
    ck(had && !/hopsticks/i.test(r), 'the thrown-away 4 isn\'t in the full order list', r.slice(0, 260));
    await L.back(T); await L.openList(T); await sleep(300); log('the list opened again', await L.rows(T));
  },
  async (open, ck, log) => {   // 4: computer: typed, full order list, Back; then the window is hidden
    const T = await L.begin(open, { phone: false, before: pars }); await oneReviewed(T); await L.openList(T, ELPIS);
    await L.type(T, CHOP, 4); await full(T); await sleep(1200); await L.back(T); await sleep(6000);
    log('6 s after Back', L.db(T)); await vis(T, 'hidden'); await sleep(900);
    log('once the window is hidden', L.db(T) + ' | queue ' + await L.queue(T));
  }
], 2);
