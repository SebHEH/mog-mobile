'use strict';
// The main vendor of an item changed in Manage while a list that has it is open.
const X = require('./x.js');
const { sleep, ELPIS, WEB, CHOP, NAPKINS } = X;
const looks = async T => { for (let i = 0; i < 2; i++) { await sleep(3100); await X.tick(T, 700); } };
const row = T => T.page.evaluate(i => { const e = document.querySelector('#view-count .item[data-id="' + i + '"]'); return e ? e.innerText.replace(/\s+/g, ' ').trim() : 'not in the list'; }, CHOP);
X.run('s13 main vendor changed elsewhere', [
  async (open, ck, log) => {   // 0: counted here, then its main vendor becomes another one
    const T = await X.begin(open, { before: T => X.editItem(T, CHOP, { primaryVendor: WEB }) });
    await X.openList(T, WEB); await X.type(T, CHOP, 1); await sleep(4600);
    X.editItem(T, CHOP, { primaryVendor: ELPIS }); await looks(T);
    const a = await row(T); await X.back(T); await X.openList(T, WEB); await sleep(600); const b = await row(T);
    ck(a === b, 'counted here: the row says what it says when the list is opened again', 'open: ' + a + ' | opened again: ' + b);
  },
  async (open, ck, log) => {   // 1: not counted
    const T = await X.begin(open, { before: T => X.editItem(T, CHOP, { primaryVendor: WEB }) });
    await X.openList(T, WEB); X.editItem(T, CHOP, { primaryVendor: ELPIS }); await looks(T);
    const a = await X.list(T); await X.back(T); await X.openList(T, WEB); await sleep(600); const b = await X.list(T);
    ck(a === b, 'not counted: the list equals the one opened again', 'open: ' + a + ' | opened again: ' + b);
  }
], 2);
