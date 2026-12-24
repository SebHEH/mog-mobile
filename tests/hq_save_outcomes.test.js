'use strict';
// GATE: HQ and Happy Supply say what a save really did (audit 2026-12-02,
// #74 and #75). The real template/hq/warehouse.js and stores.js run in a VM
// with a stub DOM and host; HQ's save() is sliced from template/hq/index.html.
//   - #74: Happy Supply's item save whose count the server refuses says the
//     item saved and its count didn't, and keeps the typed count to save again;
//     one whose count lands says both saved.
//   - #75: a store PIN saved, then HQ's reload failing: no "Saving…" left on
//     screen, no unhandled rejection, the saved text kept with what to do;
//     HQ's save() over a failed reload says it saved, not "Not saved".
//   - #136: an order shipped or received by the time HQ reads everything again
//     after a store's save stays on screen, as in #80.
//   - #141: Start a library, its save's answer lost: the library is drawn once
//     HQ reads it back, whoever started it; the page calls it empty or not saved
//     yet only while HQ knows it, after Discard too.
// Each has a planted-defect control.
//
// Run bare: node tests/hq_save_outcomes.test.js. A passing run ends with "hq_save_outcomes: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const WH = 'template/hq/warehouse.js', STS = 'template/hq/stores.js', IDX = 'template/hq/index.html';
const tick = () => new Promise(r => setTimeout(r, 20));

// ---- #74 ----
async function itemSave(src, countAnswer) {
  const els = {}, handlers = {};
  const mk = id => ({ id, className: '', textContent: '', innerHTML: '', value: '', hidden: false, disabled: false,
    setAttribute() {}, removeAttribute() {}, focus() {}, scrollIntoView() {}, getAttribute() { return null; }, closest() { return null; } });
  const document = {
    getElementById: id => (els[id] = els[id] || mk(id)),
    querySelector: sel => (sel === '#main .wrap' ? { insertAdjacentHTML() {} } : null),
    querySelectorAll: () => [],
    addEventListener: (t, f) => { (handlers[t] = handlers[t] || []).push(f); }
  };
  const ctx = { document, console, Date, Intl, setTimeout, window: undefined, URL: {}, Blob: function () {} };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  const calls = [];
  const data = (stockNow) => ({
    settings: { markupPct: '10', deliveryFee: '0', version: 1 }, routes: [], stores: [], orders: [], pos: [], transfers: [], suppliers: [], deliveries: [],
    locations: [{ id: 1, name: 'Berliner', active: true, heldBy: null, heldStore: null, countHow: 'hq', ord: 1, lastCount: null }],
    products: [{ id: 7, name: 'Shrimp', pack: '10 LB', active: true, handlingFee: '6.50', version: 4, concept: '', avgCost: '10', lastReceipt: null,
      stock: { '1': stockNow }, inTransit: 0, places: [{ locationId: 1, lowPoint: 0 }] }]
  });
  const host = {
    token: () => 't', view: () => 'wh-items', go() {}, signedOut() {}, hq: () => null, CE: null, conceptName: k => k,
    storeBy: () => null, shortName: s => s.slug, save: async () => true,
    rpc: async (fn) => {
      calls.push(fn);
      if (countAnswer.lost && fn === 'mog_wh_count') throw new Error('Failed to fetch');
      if (countAnswer.lost && fn === 'mog_wh_data') return { ok: true, data: data(5) };
      if (fn === 'mog_wh_save') return { ok: true, data: Object.assign({ done: { id: 7, name: 'Shrimp' } }, data(2)) };
      if (fn === 'mog_wh_count') return (countAnswer.ok || countAnswer.again) ? { ok: true, data: Object.assign({ done: {} }, data(5)) } : { ok: false, error: countAnswer.error };
      return { ok: false, error: 'x' };
    }
  };
  const wh = ctx.HQWarehouse.create(host);
  const start = data(2); start.products[0].handlingFee = '6'; start.products[0].version = 3;
  wh.take(start);
  const box = attrs => ({ disabled: false, value: '', getAttribute: a => (a in attrs ? attrs[a] : null) });
  const fire = async (type, t) => {
    t.closest = s => (s === 'button' ? t : /v-wh-/.test(s) ? {} : null);
    for (const f of handlers[type] || []) await f({ target: t });
  };
  await fire('click', box({ 'data-whitsel': '7' }));
  const fee = box({ 'data-whitf': 'fee' }); fee.value = '6.50'; await fire('input', fee);
  const now = box({ 'data-whitn': '1' }); now.value = '5'; await fire('input', now);
  const why = box({ 'data-whitr': '1' }); why.value = 'recount'; await fire('input', why);
  await fire('click', box({ 'data-wh': 'item-save' }));
  const first = { calls: calls.slice(), status: Object.assign({}, els['whit-status'] || { className: '', textContent: '' }) };
  // Save again after a refusal: the typed count must still be there to send.
  countAnswer.again = true; calls.length = 0;
  await fire('click', box({ 'data-wh': 'item-save' }));
  return Object.assign(first, { again: calls.slice() });
}

// ---- #78, #80: Happy Supply with answers that come late, or never ----
async function whPage(src, rpc) {
  const els = {}, handlers = {}, view = { v: 'wh-taken' };
  const mk = id => ({ id, className: '', textContent: '', innerHTML: '', value: '', hidden: false, disabled: false, setAttribute() {}, removeAttribute() {}, focus() {}, getAttribute() { return null; }, closest() { return null; } });
  const document = { getElementById: id => (els[id] = els[id] || mk(id)), querySelector: sel => (sel === '#main .wrap' ? { insertAdjacentHTML() {} } : null),
    querySelectorAll: () => [], addEventListener: (t, f) => { (handlers[t] = handlers[t] || []).push(f); } };
  const ctx = { document, console, Date, Intl, setTimeout, window: undefined, URL: {}, Blob: function () {} };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  const place = (id, name) => ({ id, name, active: true, heldBy: null, heldStore: null, countHow: 'hq', ord: id, lastCount: null });
  const data = { settings: { markupPct: '10', deliveryFee: '0', version: 1 }, routes: [], stores: [], orders: [], pos: [], transfers: [], suppliers: [], deliveries: [],
    locations: [place(1, 'Berliner'), place(2, 'Tysons freezer')],
    products: [{ id: 7, name: 'Shrimp', pack: '10 LB', active: true, handlingFee: '6', version: 3, concept: '', avgCost: '10', lastReceipt: null, stock: { '1': 9 }, inTransit: 0, places: [{ locationId: 1, lowPoint: 0 }] }] };
  const wh = ctx.HQWarehouse.create({ token: () => 't', view: () => view.v, go: v => { view.v = v; wh.render(v); }, signedOut() {}, hq: () => null, CE: null, conceptName: k => k,
    storeBy: () => null, shortName: s => s.slug, save: async () => true, rpc: (fn, p) => rpc(fn, p, data) });
  wh.take(data);
  const box = (attrs, value) => ({ disabled: false, value: value || '', getAttribute: a => (a in attrs ? attrs[a] : null) });
  const fire = (type, t) => { t.closest = s => (s === 'button' ? t : /v-wh-/.test(s) ? {} : null); return Promise.all((handlers[type] || []).map(f => f({ target: t }))); };
  return { els, view, wh, box, fire, data };
}
// #80: the answer to Receive, or to Ship, is lost. The page stays on that
// order, done or still to do, so a second press can't take the next one.
// hqReads: it's done by the time HQ reads everything again after a store's
// save (its load() calls take, #136).
async function orderLost(src, ship, landed, hqReads) {
  const p = await whPage(src, async (fn, q, data) => {
    if (fn === 'mog_wh_data') return { ok: true, data };
    if (landed) (ship ? data.orders : data.pos).find(x => x.id === (q.p_ship || q.p_receipt).id).status = ship ? 'shipped' : 'received';
    throw new Error('Failed to fetch');
  });
  for (const id of [2, 4]) {
    const o = { id, number: 'NO-' + id, version: 1, note: '', createdAt: '2026-12-0' + id + 'T12:00:00Z', sentAt: '2026-12-0' + id + 'T12:00:00Z', createdBy: 'x', sentBy: 'x',
      supplier: 'Berg', location: 'Berliner', locationId: 1, slug: 'rpr', store: 'RPR', status: ship ? 'sent' : 'ordered',
      lines: [{ ord: 1, productId: 7, product: 'Shrimp', name: 'Shrimp', pack: '10 LB', cases: 1, cost: 10 }] };
    (ship ? p.data.orders : p.data.pos).push(o);
  }
  p.view.v = ship ? 'wh-orders' : 'wh-incoming';
  p.wh.render(p.view.v);
  await p.fire('click', p.box(ship ? { 'data-whosel': '2' } : { 'data-whsel': 'po:2' }));
  if (hqReads) { (ship ? p.data.orders : p.data.pos)[0].status = ship ? 'shipped' : 'received'; p.wh.take(p.data); p.wh.render(p.view.v); }
  else { await p.fire('click', p.box({ 'data-wh': ship ? 'ord-ship' : 'po-receive' })); await tick(); }
  const body = p.els[ship ? 'who-body' : 'whn-body'].innerHTML, panel = body.slice(body.indexOf('<h2>'), body.indexOf('<table>'));
  return [/NO-2 |NO-2</.test(panel), /data-wh="(po-receive|ord-ship)"/.test(body)].join();
}
async function takenLate(src) {
  const go = {};
  const p = await whPage(src, (fn, q) => new Promise(r => { go[q.p_to.slice(0, 7)] = () => r({ ok: true, data: { taken: [{ slug: 'rpr', store: 'From ' + q.p_to.slice(0, 7), place: 'x', product: 'Shrimp', cases: 1, deliveries: 1 }], used: [], moved: [] } }); }));
  p.wh.render('wh-taken');
  const months = (p.els['wht-body'].innerHTML.match(/value="\d{4}-\d\d"/g) || []).map(x => x.slice(7, 14));
  p.fire('change', p.box({ 'data-whtm': '1' }, months[2])); p.fire('change', p.box({ 'data-whtm': '1' }, months[3]));
  go[months[3]](); await tick(); go[months[2]](); await tick();
  return { want: months[3], body: p.els['wht-body'].innerHTML };
}
async function historyLate(src) {
  const go = [];
  const move = (id, product) => ({ id, at: '2026-12-01T12:00:00Z', by: 'x', product, location: 'Berliner', kind: 'count', cases: 1, casesAfter: 1, unitCost: null, ref: null, reason: 'm' + id });
  const p = await whPage(src, (fn, q) => new Promise(r => { go.push(() => r({ ok: true, data: { moves: Array.from({ length: 200 }, (x, i) => move((q.p_before_id || 900) - 1 - i, q.p_product_id ? 'P' + q.p_product_id : 'All')) } })); }));
  p.view.v = 'wh-history';
  const pick = v => p.fire('change', p.box({ 'data-whh': 'product' }, v));
  p.wh.render('wh-history'); go.shift()(); await tick();
  p.fire('click', p.box({ 'data-wh': 'hist-more' })); p.fire('click', p.box({ 'data-wh': 'hist-more' }));
  go.shift()(); await tick(); go.shift()(); await tick();
  const twice = (p.els['whh-body'].innerHTML.match(/<tr>/g) || []).length - 1;
  pick('7'); pick('8');
  const first = go.shift(); go.shift()(); await tick(); first(); await tick();
  return { twice, body: p.els['whh-body'].innerHTML };
}
async function transferLost(src) {
  const calls = [];
  const p = await whPage(src, async (fn, q, data) => { calls.push(fn); if (fn === 'mog_wh_data') return { ok: true, data }; throw new Error('Failed to fetch'); });
  p.view.v = 'wh-incoming';
  await p.fire('click', p.box({ 'data-whgo': 'newtr' }));
  await p.fire('change', p.box({ 'data-whtr': 'fromId' }, '1')); await p.fire('change', p.box({ 'data-whtr': 'toId' }, '2'));
  await p.fire('change', p.box({ 'data-whtrl': '0', 'data-k': 'productId' }, '7')); await p.fire('input', p.box({ 'data-whtrl': '0', 'data-k': 'cases' }, '2'));
  await p.fire('click', p.box({ 'data-wh': 'tr-send' })); await tick();
  return { calls, status: p.els['whn-status'] || {} };
}

// ---- #75 ----
async function pinSave(src, loadFails, lost) {
  const ctx = { console, Date, Intl, setImmediate }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const els = {};
  const el = id => (els[id] = els[id] || { id, value: '', textContent: '', className: '', innerHTML: '', hidden: false, focus() {}, setAttribute() {} });
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const hq = {
    $: id => el(id), esc, plural: (n, w) => n + ' ' + w + (n === 1 ? '' : 's'), CHEV: '', markHtml: () => '', conceptName: k => k,
    shortName: s => s.slug, storeName: s => s.slug,
    storeBy: slug => hq.S.data.stores.find(s => s.slug === slug), go: v => { hq.S.view = v; },
    S: { token: 't', view: 'stores', data: { managerPin: { everyStore: true, setAt: '2026-01-01', setBy: 'x' },
         stores: [{ slug: 'rpr', concept: 'roll-play', isTest: false, tables: { items: [] } }] } },
    rpc: async () => { if (lost) throw new Error('Failed to fetch'); return { ok: true, data: { signedOut: 3, stores: 11 } }; },
    load: async () => { if (loadFails) throw new Error('Supabase answered 503'); },
    signedOut: () => {}
  };
  const st = ctx.HQStores.create(hq);
  let unhandled = null;
  const onRej = e => { unhandled = String(e && e.message); };
  process.on('unhandledRejection', onRej);
  st.K.pinFor = 'rpr';
  el('st-pin1').value = '1234'; el('st-pin2').value = '1234';
  st.click({ hasAttribute: a => a === 'data-st-pin-save', getAttribute() { return ''; } });
  await tick(); await tick();
  process.removeListener('unhandledRejection', onRej);
  return { unhandled, K: st.K, pinStatus: el('st-pin-status').textContent };
}

async function hqSave(html, loadFails, lost) {
  const els = {};
  let loads = 0;
  const ctx = {
    console,
    S: { busy: false, token: 't' },
    $: id => (els[id] = els[id] || { className: '', textContent: '' }),
    rpc: async () => { if (lost) throw new Error('Failed to fetch'); return { ok: true, data: { changes: [{ slug: 'rpr' }], libraries: [], by: 'HQ' } }; },
    load: async () => { loads++; if (loadFails) throw new Error('Supabase answered 503'); return true; },
    plural: (n, w) => n + ' ' + w + (n === 1 ? '' : 's'), libName: k => k, libKey: (c, s) => c + s,
    keepToken() {}, showSignin() {}
  };
  vm.createContext(ctx);
  vm.runInContext(slices(html, ['save']), ctx);
  let reset = 0;
  const ok = await ctx.save([{ st: { slug: 'rpr' }, out: { ops: [{}], label: 'x' } }], 'st', () => { reset++; });
  return { ok, reset, loads, status: els.st || {} };
}

// ---- #141 ----
// Save as the library, pressed on the card, then Discard. `back`: what HQ's own
// reading after the save finds there (a number of items), or null when that's
// lost too. says(): which of the page's words for it are on screen.
async function seedSave(html, lost, back) {
  const els = {}, key = 'roll-play|BOH';
  const c = {
    console, S: { busy: false, token: 't', lib: key, unsure: {}, data: { stores: [], libraries: [] },
      seed: { key, from: 'Founders BOH', note: '', items: [1, 2, 3].map(n => ({ name: 'Item ' + n, pack: '', vendor: 'Berg', backups: [] })) } },
    $: id => (els[id] = els[id] || { className: '', textContent: '', innerHTML: '', disabled: false, hidden: false }),
    esc: String, plural: (n, w) => n + ' ' + w + (n === 1 ? '' : 's'), CHEV: '', SEARCH: '', SIDES: ['BOH', 'FOH'], NEW: '__new__', CE: { cleanLibrary: x => x, librarySeed: t => ({ items: t.items }) },
    conceptKeys: () => ['roll-play'], conceptName: () => 'Roll Play', markHtml: () => '',
    renderLibList: () => { c.$('lib-list').innerHTML = 'LIST'; }, renderPanel() {}, resetLibView() {}, syncPanel() {}, libItems: () => [], storeName: String, keepToken() {}, showSignin() {},
    rpc: async () => { if (lost) throw new Error('Failed to fetch'); return { ok: true, data: { changes: [], libraries: [{ concept: 'roll-play', side: 'BOH' }], by: 'HQ' } }; },
    load: async () => {
      if (back === null) throw new Error('Failed to fetch');
      c.S.data = { stores: [], libraries: back ? [{ concept: 'roll-play', side: 'BOH', version: 1, updatedAt: '2026-12-23T12:00:00Z', updatedBy: 'HQ', items: Array(back).fill({}) }] : [] };
      c.renderLibraries();
      return true;
    }
  };
  vm.createContext(c);
  const at = html.indexOf("if (t.id === 'seed-discard'"), end = html.indexOf('\n      }', html.indexOf("if (t.id === 'seed-save'", at)) + 8;
  if (at < 0 || end < 8) throw new Error('the card\'s buttons not found');
  vm.runInContext(slices(html, ['libraryOf', 'libUnsure', 'libName', 'libStatus', 'btn', 'hasLog', 'renderLibraries', 'renderStart', 'renderSeed', 'libPayload', 'saveHeld', 'saveLibrary', 'save']) +
    "\nconst libKey = (concept, side) => concept + '|' + side;\nasync function press(t) { " + html.slice(at, end) + ' }', c, { filename: IDX });
  const says = () => ['not saved yet', 'Nothing saved yet', 'BOH · empty', 'library is empty', 'reload the page to see it'].filter(w => (els['lib-bar'].innerHTML + els['lib-body'].innerHTML).indexOf(w) >= 0).join(', ');
  const r = {};
  c.renderLibraries(); r.first = says();
  await c.press({ id: 'seed-save' });
  r.shows = /seed-save/.test(els['lib-body'].innerHTML) ? 'card' : /start-h/.test(els['lib-body'].innerHTML) ? 'start' : 'list';
  r.said = els['lib-status'].textContent; r.after = says();
  await c.press({ id: 'seed-discard' }); r.discard = says();
  c.S.data = { stores: [], libraries: [] }; c.renderLibraries(); r.known = says();   // read again: nothing there
  return r;
}

async function suite(src) {
  const fails = [];
  const bad = (what, got) => fails.push(what + (got === undefined ? '' : ' :: ' + JSON.stringify(got).slice(0, 240)));
  try {
    const refused = await itemSave(src[WH], { ok: false, error: 'REJECTED: that place is closed' });
    if (refused.calls.join('>') !== 'mog_wh_save>mog_wh_count') bad('#74 the calls', refused.calls);
    if (!/bad/.test(refused.status.className) || !/its count didn't/.test(refused.status.textContent) || !/that place is closed/i.test(refused.status.textContent)) {
      bad('#74 a refused count says the item saved and its count didn\'t, and why', [refused.status.className, refused.status.textContent]);
    }
    if (refused.again.indexOf('mog_wh_count') < 0) bad('#74 the refused count is kept to save again', refused.again);
    const landed = await itemSave(src[WH], { ok: true });
    if (!/good/.test(landed.status.className) || !/its count/.test(landed.status.textContent)) bad('#74 a count that lands says both saved', [landed.status.className, landed.status.textContent]);
    const noAnswer = (await itemSave(src[WH], { lost: true })).status.textContent;
    if (noAnswer !== 'The item saved. Its count: Failed to fetch. It may have saved: check the list before you send it again.') bad('#80 a count with no answer', noAnswer);
  } catch (e) { bad('#74 threw: ' + (e.stack || e)); }
  try {
    const p = await pinSave(src[STS], true);
    if (p.unhandled) bad('#75 a failed reload after a PIN save is an unhandled rejection', p.unhandled);
    const msg = (p.K.msg && p.K.msg.list) || {};
    if (!/New PIN saved/.test(msg.text || '') || !/couldn't reload/.test(msg.text || '') || msg.bad !== true) bad('#75 the PIN save keeps its saved text, with what to do', msg);
    const ok = await pinSave(src[STS], false);
    if (ok.unhandled || /couldn't reload/.test(((ok.K.msg || {}).list || {}).text || '')) bad('#75 a good reload says nothing extra', ok.K.msg);
    const gone = ((await pinSave(src[STS], false, true)).K.msg.pin || {}).text;
    if (gone !== 'Failed to fetch. The PIN may have changed: save it again to be sure.') bad('#80 a PIN with no answer', gone);
  } catch (e) { bad('#75 stores threw: ' + (e.stack || e)); }
  try {
    const s1 = await hqSave(src[IDX], true);
    if (s1.ok !== true || s1.reset !== 1) bad('#75 save() over a failed reload still answers saved', s1);
    if (/Not saved/.test(s1.status.textContent) || !/Saved at 1 store/.test(s1.status.textContent) || !/couldn't reload/.test(s1.status.textContent)) bad('#75 save() says it saved, and the reload failed', s1.status.textContent);
    const s2 = await hqSave(src[IDX], false);
    if (s2.status.className !== 'status good' || !/^Saved at 1 store/.test(s2.status.textContent)) bad('#75 save() with a good reload', s2.status);
    const s3 = await hqSave(src[IDX], false, true);
    if (s3.ok !== false || s3.reset || s3.loads !== 1 || s3.status.textContent !== 'Failed to fetch. It may have saved: check before you save it again.') bad('#80 save() with no answer', s3);
    const s4 = await hqSave(src[IDX], true, true);
    if (s4.status.textContent !== 'Failed to fetch. It may have saved: reload the page and check before you save it again.') bad('#80 save() and the reload with no answer', s4);
  } catch (e) { bad('#75 save() threw: ' + (e.stack || e)); }
  try {
    const t = await takenLate(src[WH]);
    if (t.body.indexOf('From ' + t.want) < 0) bad('#78 Who took what shows another month\'s answer', [t.want, (/From \d{4}-\d\d/.exec(t.body) || [])[0]]);
    const h = await historyLate(src[WH]);
    if (h.twice !== 400) bad('#78 Show older pressed twice doubles its rows', h.twice);
    if (!/<b>P8<\/b>/.test(h.body) || /<b>P7<\/b>/.test(h.body)) bad('#78 Stock history shows another filter\'s answer', h.body.slice(-200));
    const l = await transferLost(src[WH]);
    if (l.calls.join('>') !== 'mog_wh_transfer_send>mog_wh_data' || l.status.textContent !== 'Failed to fetch. It may have saved: check the list before you send it again.') bad('#80 a transfer with no answer', [l.calls, l.status.textContent]);
    for (const ship of [false, true]) {
      const done = await orderLost(src[WH], ship, true), not = await orderLost(src[WH], ship, false);
      if (done !== 'true,false' || not !== 'true,true') bad('#80 ' + (ship ? 'Ship' : 'Receive') + ' with no answer: that order stays on screen', [done, not]);
      const read = await orderLost(src[WH], ship, true, true);
      if (read !== 'true,false') bad('#136 ' + (ship ? 'shipped' : 'received') + ' by the time HQ reads again: that order stays on screen', read);
    }
  } catch (e) { bad('#78, #80 threw: ' + (e.stack || e)); }
  try {
    const NO = 'not saved yet, Nothing saved yet, BOH · empty', EMPTY = 'Nothing saved yet, BOH · empty, library is empty', ASK = 'reload the page to see it';
    for (const [what, lost, back, shows, after, discard, said] of [
      ['saved', false, 3, 'list', '', '', /^Saved the Roll Play BOH library\.$/],
      ['its answer lost, saved', true, 3, 'list', '', '', /^Failed to fetch\. It may have saved: check/],
      ['its answer lost, not saved', true, 0, 'card', NO, EMPTY, /^Failed to fetch\. It may have saved: check/],
      ['both answers lost', true, null, 'card', ASK, ASK, /^Failed to fetch\. It may have saved: reload the page/],
      ['saved, the reading after it lost', false, null, 'card', ASK, ASK, /^Saved the Roll Play BOH library\. HQ couldn't reload/]]) {
      const r = await seedSave(src[IDX], lost, back);
      if (r.first !== NO || r.shows !== shows || r.after !== after || r.discard !== discard || r.known !== EMPTY || !said.test(r.said)) bad('#141 Start a library, ' + what, r);
    }
  } catch (e) { bad('#141 threw: ' + (e.stack || e)); }
  return fails;
}

const CONTROLS = [
  { name: '#74 a refused count is reported as saved', file: WH, find: '          if (countRefused) {', replace: '          if (false) {' },
  { name: '#74 the typed count is dropped', file: WH, find: '            W.items.sel = done.id; W.items.draft = keep;', replace: '            W.items.sel = done.id; W.items.draft = null;' },
  { name: '#75 the PIN save awaits a reload that can throw', file: STS, find: '      try { await hq.load(); }\n      catch (err) {\n        const was', replace: '      { await hq.load(); }\n      if (false) {\n        const was' },
  { name: '#75 save() reports a failed reload as not saved', file: IDX,
    find: "        try { await load(); }\n        catch (err) { say('bad', done + ' HQ couldn\\'t reload (' + err.message + '): reload the page to see it.'); return true; }",
    replace: '        await load();' },
  { name: '#78 a month\'s answer filed under the one picked since', file: WH, find: '        if (t.month !== key) return;', replace: '' },
  { name: '#78 a filter\'s answer filed under the one picked since', file: WH, find: '      if (late()) return false;', replace: '' },
  { name: '#80 no answer read as not saved', file: WH, find: 'It may have saved: ', replace: 'Not saved: ' },
  { name: '#80 no answer to Receive: the next order takes its place', file: WH, find: "      if (x) W.inc.filter = x.status === 'ordered' || x.status === 'in_transit' ? 'open' : x.status;\n", replace: '' },
  { name: '#80 no answer to Ship: the next order takes its place', file: WH, find: '      if (o) W.ord.filter = o.status;\n', replace: '' },
  { name: '#136 HQ reads again: the next order takes its place', file: WH, find: 'take: d => { take(d); stayOn(); }', replace: 'take' },
  { name: '#80 a count with no answer reads as not saved', file: WH, find: "(lost ? '. Its count: ' : saved.length", replace: '(saved.length' },
  { name: '#80 a PIN with no answer says nothing', file: STS, find: "      pin: () => ' The PIN may have changed: save it again to be sure.',\n", replace: '' },
  { name: '#80 HQ\'s save() with no answer reads as not saved', file: IDX, find: 'It may have saved: ', replace: 'Not saved: ' },
  { name: '#141 the card stays over a library that\'s there', file: IDX, find: '      if (S.seed && S.seed.key === S.lib && lib.items.length) S.seed = null;\n', replace: '' },
  { name: '#141 a save forgets that HQ couldn\'t read the library again', file: IDX, find: 'if (S.data === had) for (const l of libraries || [])', replace: 'if (false) for (const l of libraries || [])' },
  { name: '#141 that outlives HQ\'s next reading', file: IDX, find: 'return S.unsure[key] === S.data;', replace: 'return key in S.unsure;' },
  { name: '#141 a library saved but not read again loses its card', file: IDX, find: 'if (libUnsure(sd.key)) { if (S.lib === sd.key) renderLibraries(); }\n        else if (done)', replace: 'if (done)' },
  { name: '#141 the card always says not saved yet', file: IDX, find: "(libUnsure(sd.key) ? '' : ', not saved yet')", replace: "', not saved yet'" },
  { name: '#141 the bar always says nothing saved yet', file: IDX, find: "!n && libUnsure(S.lib) ? 'HQ couldn\\'t reload it after the last save: reload the page to see it.' : lib.version", replace: 'lib.version' },
  { name: '#141 the side always says empty', file: IDX, find: "libUnsure(k) ? '' : ' · empty'", replace: "' · empty'" },
  { name: '#141 Discard always calls the library empty', file: IDX, find: "(libUnsure(S.lib) ? '' : ' is empty')", replace: "' is empty'" }
];

(async () => {
  try {
    const plain = { [WH]: F.source(null, WH), [STS]: F.source(null, STS), [IDX]: F.source(null, IDX) };
    const fails = await suite(plain);
    if (fails.length) {
      console.log('FAIL  ' + fails.length + ' problem(s):');
      for (const f of fails) console.log('  ' + f);
      process.exitCode = 1;
      return;
    }
    console.log('PASS  #74 Happy Supply\'s item save says when its count was refused, and keeps it; #75 HQ saves over a failed reload say they saved; #141 Start a library says what it knows');
    let missed = 0;
    for (const c of CONTROLS) {
      const planted = Object.assign({}, plain, { [c.file]: F.plant(plain[c.file], c.find, c.replace) });
      let caught;
      try { caught = (await suite(planted)).length > 0; } catch (e) { caught = true; }
      if (!caught) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) { process.exitCode = 1; return; }
    console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
    console.log('hq_save_outcomes: ALL PASS');
  } catch (e) {
    console.log('FAIL  threw: ' + (e.stack || e));
    process.exitCode = 1;
  }
})();
