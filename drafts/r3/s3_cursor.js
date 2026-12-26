'use strict';
// Changes made elsewhere while the cursor stands in a box: does the list ever catch up, and what does Review say?
const X = require('./x.js');
const { sleep, ELPIS, WEB, CHOP, RAM, NAPKINS } = X;
const pars = T => { X.editItem(T, CHOP, { par: 10 }); X.editItem(T, RAM, { par: 10 }); X.editItem(T, NAPKINS, { par: 10 }); };
const cnt = T => X.text(T, '#view-count');
const rev = T => X.text(T, '#view-review');
const has = (T, sel) => T.page.evaluate(s => { const e = document.querySelector(s); return !!(e && e.offsetParent); }, sel);
X.run('s3 cursor in a box', [
  async (open, ck, log) => {   // 0: Emergency Override turned on elsewhere while the cursor is in a box; then the cursor leaves
    const T = await X.begin(open, { before: pars });
    await X.openList(T); await T.page.click(X.box(CHOP));
    log('list before', (await cnt(T)).slice(0, 160));
    X.other(T, 'Ana').override(true); await sleep(3100); await X.tick(T);
    log('Override on elsewhere, cursor in the box', (await cnt(T)).slice(0, 160));
    await T.page.evaluate(() => document.activeElement.blur()); await sleep(3100); await X.tick(T); await sleep(3100); await X.tick(T);
    const c = await cnt(T);
    ck(/emergency|override|last until|size/i.test(c), 'cursor gone, two looks later: the list knows of the Override', c.slice(0, 260));
  },
  async (open, ck, log) => {   // 1: a par changed elsewhere while the cursor is in a box, then Review at once
    const T = await X.begin(open, { before: pars });
    await X.openList(T); await X.typeKeep(T, CHOP, 4);
    X.editItem(T, CHOP, { par: 20 }); await sleep(3100); await X.tick(T); await sleep(3100); await X.tick(T);
    log('par 10 to 20 elsewhere, cursor in the box', (await cnt(T)).match(/Chopsticks.{0,80}/i));
    await X.review(T);
    const r = await rev(T); const m = /Chopsticks.{0,80}/i.exec(r);
    ck(/\b16\b/.test(m ? m[0] : ''), 'Review: 20 less 4 is 16', m ? m[0] : r.slice(0, 200));
    await sleep(3100); await X.tick(T); await sleep(400);
    const r2 = await rev(T), m2 = /Chopsticks.{0,80}/i.exec(r2);
    ck(/\b16\b/.test(m2 ? m2[0] : ''), 'Review one look later', m2 ? m2[0] : r2.slice(0, 200));
  },
  async (open, ck, log) => {   // 2: a day picked elsewhere (Override on) while the cursor is in a box, then Review
    const T = await X.begin(open, { before: T => { pars(T); X.other(T, 'Ana').override(true); } });
    await X.openList(T); await X.typeKeep(T, CHOP, 4);
    log('Override on', (await cnt(T)).slice(0, 260));
    X.other(T, 'Ana').pick(ELPIS, 2); await sleep(3100); await X.tick(T); await sleep(3100); await X.tick(T);
    log('Ana picked twice as many days, cursor in the box', (await cnt(T)).slice(0, 260));
    await X.review(T);
    const r = await rev(T), m = /Chopsticks.{0,80}/i.exec(r);
    ck(/\b16\b/.test(m ? m[0] : ''), 'Review: 2 x 10 less 4 is 16', (m ? m[0] : '') + ' || ' + r.slice(0, 200));
  },
  async (open, ck, log) => {   // 3: an item added to the list elsewhere while the cursor is in a box; then blur
    const T = await X.begin(open, { before: pars });
    await X.openList(T); await T.page.click(X.box(CHOP));
    X.editItem(T, NAPKINS, { eligible: [WEB, ELPIS], primaryVendor: ELPIS });
    X.apply(T, [{ t: 'pickRows', before: null, after: { vendor: ELPIS, id: NAPKINS, area: 'Expo', shelfOrder: 90, seq: 900 } }], 'Added');
    await sleep(3100); await X.tick(T);
    log('Napkins added to Elpis elsewhere, cursor in the box', await X.list(T));
    await T.page.evaluate(() => document.activeElement.blur()); await sleep(3100); await X.tick(T);
    ck(/50=/.test(await X.list(T)), 'cursor gone, one look later the list has it', await X.list(T));
  }
]);
