'use strict';
// GATE: the offline save queue (audit 2026-12-02, items #45 and #46). The
// app's own code (enqueueSave_, the drain, saveBehindQueue_,
// flushDirtyToServer, retryRefusedSaves_, dropRefusedItems_, refreshBanner_),
// sliced from template/index.html and run against a fake server that applies
// saves in the order they ARRIVE, with a slow first call, an outage and the
// server's own refusals. Checks:
//   - #45: a count typed while an older queued count is still on its way
//     lands after it (the server keeps the newer one); counts merged into an
//     entry while it's being sent go again; a live save waits behind another
//     vendor's queued save; with no signal it's "saved offline";
//   - #46: an entry the server refuses for its content is set aside (the
//     ones behind it still go, one notice, the strip names it, no more
//     "Syncing" for it), tried again at the next app start or reconnect;
//     any other failure (an expired session, no signal) stops and keeps the
//     entry in order; a direct save that went through drops a refused
//     entry's older values for the same items;
//   - a count that went through is in the phone's copy of the list too, which
//     the count screen opens from (2026-12-23: it opened on the old number, and
//     a tap on + saved from that);
//   - #167: counts typed with no signal on a morning when the phone still holds
//     yesterday carry no day (they go to the current one), apart from last
//     night's, and a live save finds its own entry among them;
//   - a save that fails late: its counts keep the day they were typed on, and a
//     number corrected or saved again meanwhile isn't put back.
// Each has a planted-defect control.
//
// Run bare: node tests/offline_queue.test.js. A passing run ends with "offline_queue: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const T = 'template/index.html';
const SRC = file => F.source(null, file);
const CYCLE = '2026-12-02';
const QKEY = 'mog_abc123_save_queue';

function store() {
  const m = new Map();
  return {
    m,
    get length() { return m.size; },
    key: i => Array.from(m.keys())[i] === undefined ? null : Array.from(m.keys())[i],
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); }
  };
}

// The fake server: values per vendor and item, written in arrival order.
// latency(n) is the n-th call's delay in ms; down (or lost(n)) throws a network error;
// refuse(vendor) answers that vendor with the server's own refusal; fail
// answers every save with another error.
function server() {
  const s = { values: {}, arrivals: [], calls: 0, down: false, lost: () => false, refuse: () => false, fail: null, latency: () => 1 };
  s.save = (vendor, items) => {
    const n = ++s.calls;
    return new Promise((resolve, reject) => setTimeout(() => {
      if (s.down || s.lost(n)) { reject(new TypeError('Failed to fetch')); return; }
      if (s.fail) { reject(new Error(s.fail)); return; }
      if (s.refuse(vendor)) { reject(new Error('Vendor is required.')); return; }
      for (const it of items) {
        (s.values[vendor] || (s.values[vendor] = {}))[it.id] = it.onHand;
        s.arrivals.push(vendor + ':' + it.id + '=' + it.onHand);
      }
      resolve({ saved: items.length, vendor, late: false });
    }, s.latency(n)));
  };
  return s;
}

function el() { return { textContent: '', cls: new Set(), classList: null }; }
function app(template, srv) {
  const elements = { 'offline-banner': el(), 'offline-banner-text-en': el(), 'offline-banner-text-es': el() };
  for (const k of Object.keys(elements)) {
    const e = elements[k];
    e.classList = { add: (...c) => c.forEach(x => e.cls.add(x)), remove: (...c) => c.forEach(x => e.cls.delete(x)),
                    toggle: (c, on) => (on ? e.cls.add(c) : e.cls.delete(c)), contains: c => e.cls.has(c) };
  }
  const toasts = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {} }, setTimeout, Promise, JSON, Date, Object, Math, String,
    toasts, srv, elements,
    window: { MOG_STORE: { ns: 'abc123' } },
    document: { getElementById: id => elements[id] || null },
    localStorage: store(),
    state: { lang: 'en', countContext: null, cache: { dashboard: null, vendorItems: {}, recap: null } },
    direct: { mode: 'direct', snap: { state: { cycleDate: CYCLE } }, readOn: CYCLE },
    offlineState: false, todayStr_: () => ctx.today || CYCLE,
    t: k => k,
    showToast: (msg, kind) => toasts.push({ msg, kind }),
    api: async (action, payload) => {
      if (action !== 'saveOnHand') throw new Error('unexpected call ' + action);
      const late = srv.late; srv.late = false;   // the day closed since this phone's last look
      if (late && ctx.direct.snap.state.cycleDate === CYCLE) ctx.direct.readOn = null;   // as directOnce_ says it
      ctx.sentDays.push(String(payload.cycleDate));
      await srv.save(payload.vendor, payload.items);
      return { late };
    },
    sentDays: [], bkKept_: () => new Set(), paintItem_() {}, paintProgress_() {}, scheduleAutosave_() {},
    readAgain: [], setDashboardFetchedAt_(at) { ctx.readAgain.push(String(at)); }, saveDraft() {}, clearDraft() {}, getReviewedSet: () => ({}), setReviewed() {},
    writeOfflineCache_() {}, cacheTargetPars() {},
    kept: {}, readVendorOfflineCache_: v => (ctx.kept[v] ? JSON.parse(ctx.kept[v]) : null), writeVendorOfflineCache_: (v, d) => { ctx.kept[v] = JSON.stringify(d); },
    fetchVendorItems_: async () => ({ items: [] }),
    pulseSaved_() {}   // the saved-count flash (gate ui_pass)
  };
  vm.createContext(ctx);
  const grab = (re, what) => { const m = re.exec(template); if (!m) throw new Error(what + ' not found'); return m[0]; };
  const code = [
    grab(/\n {2}const OFFLINE_SLOTS = \{[\s\S]*?\n {2}\};/, 'OFFLINE_SLOTS'),
    grab(/\n {4}msg: \{[\s\S]*?\n {4}\}\n/, 'T.msg').replace(/^\n {4}msg: /, 'var T = { msg: ').replace(/\n$/, ' };'),
    'let drainPromise_ = null;',
    slices(template, ['storeNs_', 'nsKey_', 'isNetworkError_', 'directCycleDate_', 'readSaveQueue_', 'writeSaveQueue_',
                      'refreshBanner_', 'queueDay_', 'enqueueSave_', 'pendingSaves_', 'isSaveRefusal_', 'retryRefusedSaves_', 'dropRefusedItems_',
                      'drainSaveQueue_', 'drainSaveQueueRun_', 'saveBehindQueue_', 'clearSentDirty_', 'updateItem', 'flushDirtyToServer'])
  ].join('\n');
  vm.runInContext(code, ctx);
  return ctx;
}
const queueOf = ctx => JSON.parse(ctx.localStorage.getItem(QKEY) || '[]');
const count = (vendor, dirty) => ({ vendor, dirty: Object.assign({}, dirty), typedOn: {}, items: Object.keys(dirty).map(id => ({ id, onHand: null })), dateStr: CYCLE });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function problems(template) {
  const out = [];
  const bad = s => { if (out.length < 8) out.push(s); };
  let ctx, srv;
  const fresh = () => { srv = server(); ctx = app(template, srv); };
  try { fresh(); } catch (e) { return ['the code did not load: ' + e.message]; }

  // ---- #45: a newer count typed while the older queued one is on its way ----
  fresh();
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }]);
  srv.latency = n => (n === 1 ? 80 : 5);            // the queued send is slow, a direct one would be quick
  const drain = ctx.drainSaveQueue_();
  await wait(10);
  ctx.state.countContext = count('Sysco', { A: 6 });
  const r1 = await ctx.flushDirtyToServer({ quiet: true });
  await drain;
  if (!r1.ok) bad('the live save during a drain failed: ' + String(r1.error));
  if ((srv.values.Sysco || {}).A !== 6) bad('an older queued count landed after the newer one: the server kept ' + (srv.values.Sysco || {}).A + ' (#45), arrivals ' + srv.arrivals.join(' '));
  if (queueOf(ctx).length) bad('the queue was not emptied after the drain and the live save: ' + JSON.stringify(queueOf(ctx)));

  // Counts merged into an entry while it's being sent go again.
  fresh();
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }, { id: 'B', onHand: 1 }]);
  srv.latency = n => (n === 1 ? 40 : 5);
  const d2 = ctx.drainSaveQueue_();
  await wait(10);
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 7 }]);
  await d2;
  if ((srv.values.Sysco || {}).A !== 7 || (srv.values.Sysco || {}).B !== 1 || queueOf(ctx).length) bad('counts merged into an entry on its way were dropped: server ' + JSON.stringify(srv.values.Sysco) + ', queue ' + queueOf(ctx).length);

  // A live save waits behind another vendor's queued save; it went through, so no "saved offline".
  fresh();
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  ctx.state.countContext = count('Sysco', { A: 3 });
  const r3 = await ctx.flushDirtyToServer({});
  if (!r3.ok || srv.arrivals.join(' ') !== 'Baldor:X=2 Sysco:A=3') bad('a live save did not wait behind the queued one: ' + srv.arrivals.join(' '));
  if (ctx.toasts.some(x => x.msg === 'savedOffline')) bad('a save that went through said "saved offline"');

  // No signal: still queued, "saved offline".
  fresh();
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  srv.down = true;
  ctx.state.countContext = count('Sysco', { A: 4 });
  const r4 = await ctx.flushDirtyToServer({});
  const q4 = queueOf(ctx);
  if (!r4.ok || q4.length !== 2 || !ctx.toasts.some(x => x.msg === 'savedOffline')) bad('no signal behind the queue: ok ' + r4.ok + ', queue ' + q4.length + ', toasts ' + ctx.toasts.map(x => x.msg).join('|'));
  srv.down = false;
  ctx.state.cache.dashboard = 'its cards'; ctx.readAgain = [];
  await ctx.drainSaveQueue_();
  if (ctx.state.cache.dashboard !== 'its cards' || ctx.readAgain.join() !== 'null') bad('waiting counts sent: Today keeps its cards until it is read again, and is read again (#168): ' + ctx.state.cache.dashboard + ', ' + ctx.readAgain.length);
  if (srv.arrivals.join(' ') !== 'Baldor:X=2 Sysco:A=4') bad('after the signal came back the queue was not sent in order: ' + srv.arrivals.join(' '));
  const news = ctx.toasts.map(x => x.kind + ' ' + x.msg).join();
  if (news !== 'news syncing,success savedOffline,news syncing,news synced') bad('what is said of waiting counts can cover an error ("weren\'t ordered"): ' + news);
  // "Saved offline" answers a press: said over "Couldn't save", not over an error with more to read.
  const over = [];
  for (const left of [2300, 8000]) { fresh(); srv.down = true; ctx.showToast.errorUntil_ = Date.now() + left; ctx.state.countContext = count('Sysco', { A: 4 }); await ctx.flushDirtyToServer({}); over.push(ctx.toasts.map(x => x.kind).join()); }
  if (over.join() !== 'success,news') bad('"Saved offline" while an error is on screen, a short one, then a long one: ' + over.join());

  // ---- #46: a refused entry is set aside; the rest still go ----
  fresh();
  srv.refuse = v => v === 'Sysco';
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }]);
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  const res = await ctx.drainSaveQueue_();
  const q = queueOf(ctx);
  if ((srv.values.Baldor || {}).X !== 2) bad('a refused entry blocked the one behind it (#46)');
  if (q.length !== 1 || !q[0].failed || q[0].vendor !== 'Sysco') bad('the refused entry was not kept aside: ' + JSON.stringify(q));
  if (!ctx.toasts.some(x => x.msg.indexOf('syncRefused') === 0 && x.msg.indexOf('Sysco') > 0)) bad('no notice naming the refused list');
  if (res.stopped) bad('a refusal stopped the drain: ' + res.stopped);
  const banner = ctx.elements['offline-banner'];
  if (!banner.cls.has('show') || ctx.elements['offline-banner-text-en'].textContent.indexOf('refused') < 0 || ctx.elements['offline-banner-text-en'].textContent.indexOf('Sysco') < 0) bad('the strip does not name the refused list: "' + ctx.elements['offline-banner-text-en'].textContent + '"');
  const callsBefore = srv.calls, toastsBefore = ctx.toasts.length;
  await ctx.drainSaveQueue_();
  if (srv.calls !== callsBefore || ctx.toasts.length !== toastsBefore) bad('a refused entry is sent again and toasts "Syncing" on every drain');
  if (ctx.pendingSaves_().length) bad('a refused entry still counts as pending');
  // Tried again at the next app start / reconnect.
  srv.refuse = () => false;
  ctx.retryRefusedSaves_();
  await ctx.drainSaveQueue_();
  if ((srv.values.Sysco || {}).A !== 5 || queueOf(ctx).length) bad('a refused entry was not tried again after retryRefusedSaves_');

  // Another failure (an expired session) stops and keeps the order; nothing is set aside.
  fresh();
  srv.fail = 'SESSION_EXPIRED';
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }]);
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  const r5 = await ctx.drainSaveQueue_();
  const q5 = queueOf(ctx);
  if (r5.stopped !== 'error' || q5.length !== 2 || q5.some(e => e.failed) || srv.calls !== 1) bad('an expired session was treated as a refusal or skipped ahead: ' + JSON.stringify({ stopped: r5.stopped, q: q5.map(e => e.vendor + (e.failed ? '!' : '')), calls: srv.calls }));
  srv.fail = null;
  srv.down = true;
  const r6 = await ctx.drainSaveQueue_();
  if (r6.stopped !== 'network' || queueOf(ctx).some(e => e.failed)) bad('no signal was treated as a refusal');

  // A direct save that went through drops a refused entry's older values for the same items.
  fresh();
  srv.refuse = v => v === 'Sysco';
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }, { id: 'B', onHand: 3 }]);
  await ctx.drainSaveQueue_();
  srv.refuse = () => false;
  ctx.state.countContext = count('Sysco', { A: 8 });
  const r7 = await ctx.flushDirtyToServer({ quiet: true });
  ctx.retryRefusedSaves_();
  await ctx.drainSaveQueue_();
  if (!r7.ok || (srv.values.Sysco || {}).A !== 8 || (srv.values.Sysco || {}).B !== 3) bad('a refused entry sent its older value over a newer direct save: ' + JSON.stringify(srv.values.Sysco));

  // ---- The phone's own copy of the list takes a count that went through ----
  fresh();
  ctx.writeVendorOfflineCache_('Sysco', { items: [{ id: 'A', onHand: 12 }, { id: 'B', onHand: 2 }] });
  ctx.state.countContext = count('Sysco', { A: 30 });
  await ctx.flushDirtyToServer({ quiet: true });
  const kept = ctx.readVendorOfflineCache_('Sysco').items.map(i => i.id + '=' + i.onHand).join(' ');
  if (kept !== 'A=30 B=2') bad('the phone\'s copy of the list kept the old count after a save: ' + kept);
  // The one in memory goes, so Today reads the list again: an answer to that also sends what waits.
  srv.down = true; ctx.state.countContext = count('Sysco', { A: 31 }); await ctx.flushDirtyToServer({ quiet: true });
  if (Object.keys(ctx.state.cache.vendorItems).length) bad('a count that waits keeps its list in memory: Today doesn\'t read it again, so nothing sends the count until the next look');

  // ---- #167: the day closed just before the count got there ----
  fresh();
  srv.late = true;
  ctx.state.countContext = count('Sysco', { A: 4 });
  await ctx.flushDirtyToServer({ quiet: true });
  if (srv.calls !== 2 || ctx.toasts.map(x => x.kind + ' ' + x.msg).join() !== 'error savedLate') bad('a count too late for its order: sent ' + srv.calls + ' times (the closed day, then the new one), said: ' + ctx.toasts.map(x => x.msg).join('|'));

  // ---- #167: no signal since yesterday ----
  fresh();
  srv.down = true;
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 5 }]);   // last night
  ctx.today = '2026-12-03';                              // this morning, the phone still on last night's day
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 1 }]);
  const q8 = queueOf(ctx).map(e => e.cycleDate + ' ' + e.items.map(i => i.id + '=' + i.onHand).join('+')).join(', ');
  if (q8 !== CYCLE + ' A=5, 2026-12-03 A=1') bad('counts typed with no signal the morning after are not that day\'s own (#167): ' + q8);
  // The phone's own date, the date it had at its last look, and the day the count is for.
  for (const [what, today, readOn, held, want] of [['its clock a day ahead of the store', '2026-12-03', '2026-12-03', CYCLE, CYCLE], ['its clock behind', '2026-12-01', '2026-12-01', CYCLE, CYCLE],
                                                   ['after midnight, before the close, a look since', '2026-12-03', '2026-12-03', CYCLE, CYCLE], ['two days with no signal', '2026-12-04', CYCLE, CYCLE, '2026-12-04'],
                                                   ['no look yet', '2026-12-03', null, null, '2026-12-03']]) {
    fresh();
    ctx.today = today; ctx.direct.readOn = readOn; ctx.direct.snap = held && { state: { cycleDate: held } };
    ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 1 }]);
    if (queueOf(ctx)[0].cycleDate !== want) bad('a count that waits, ' + what + ', is kept for ' + queueOf(ctx)[0].cycleDate + ', not ' + want + ' (#167)');
  }
  fresh();
  srv.down = true; ctx.today = '2026-12-03';
  ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
  ctx.state.countContext = count('Sysco', { A: 4 });
  await ctx.flushDirtyToServer({});
  if (queueOf(ctx).length !== 2 || !ctx.toasts.some(x => x.msg === 'savedOffline')) bad('a live save behind the queue did not find its own entry (#167): ' + JSON.stringify(queueOf(ctx)) + ', ' + ctx.toasts.map(x => x.msg).join('|'));

  // ---- A save that fails late: the day its counts are for, and what is newer ----
  const waits = () => queueOf(ctx).map(e => e.cycleDate + ' ' + e.items.map(i => i.id + '=' + i.onHand).join('+')).join(', ');
  // Typed last night on a phone put away at once: the save is reported as failed, or leaves, this morning.
  for (const how of ['fails', 'leaves', 'leaves behind another']) {
    fresh();
    srv.down = true; srv.latency = () => 15;
    if (how === 'leaves behind another') ctx.enqueueSave_('Baldor', [{ id: 'X', onHand: 2 }]);
    ctx.state.countContext = count('Sysco', { A: null });
    ctx.updateItem('A', 4);
    if (how !== 'fails') ctx.today = '2026-12-03';
    const night = ctx.flushDirtyToServer({ quiet: true });
    ctx.today = '2026-12-03';
    await night;
    const at = queueOf(ctx).filter(e => e.vendor === 'Sysco').map(e => e.cycleDate).join();
    if (at !== CYCLE || ctx.sentDays.join() !== CYCLE) bad('a count typed last night whose save ' + how + ' this morning is not last night\'s: waits for ' + at + ', sent for ' + ctx.sentDays.join());
  }
  // The autosave hangs; the number is corrected and saved with Review; then the autosave fails.
  fresh();
  srv.latency = n => (n === 1 ? 40 : 1); srv.lost = n => n === 1;
  ctx.writeVendorOfflineCache_('Sysco', { items: [{ id: 'A', onHand: 1 }] });
  const list = ctx.state.countContext = count('Sysco', { A: 3, B: 2 });
  const hangs = ctx.flushDirtyToServer({ quiet: true });
  list.dirty.A = 5;
  await ctx.flushDirtyToServer({}); await hangs; await ctx.drainSaveQueue_();
  const has = (srv.values.Sysco || {}).A + ' ' + ctx.readVendorOfflineCache_('Sysco').items[0].onHand + ' ' + queueOf(ctx).length;
  if (has !== '5 5 0') bad('a save that failed after a newer one put its older number back: the server, the phone\'s copy, the queue: ' + has);
  // Corrected and not saved yet: only the other number waits, the new one stays unsaved.
  fresh();
  srv.down = true; srv.latency = () => 15;
  const open = ctx.state.countContext = count('Sysco', { A: 3, B: 2 });
  const fails = ctx.flushDirtyToServer({ quiet: true });
  open.dirty.A = 5; await fails;
  if (waits() !== CYCLE + ' B=2' || JSON.stringify(open.dirty) !== '{"A":5}') bad('a number corrected while its save was failing: waits ' + waits() + ', unsaved ' + JSON.stringify(open.dirty));
  // One waits for the new day already; the next is typed after a look that says the old one is still open.
  fresh();
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 1 }], '2026-12-03');
  ctx.enqueueSave_('Sysco', [{ id: 'A', onHand: 2 }]);
  if (waits() !== '2026-12-03 A=2') bad('a newer count waits for an earlier day than an older one: ' + waits());
  // Too late for its order, and the signal goes before it is on the new day's list.
  fresh();
  srv.late = true; srv.lost = n => n === 2; ctx.today = ctx.direct.readOn = '2026-12-03';
  ctx.state.countContext = count('Sysco', { A: 4 });
  await ctx.flushDirtyToServer({ quiet: true });
  if (waits() !== '2026-12-03 A=4') bad('a late count that waits for the new day\'s list waits for ' + waits());
  // The same on a phone whose own clock is still on the closed day.
  fresh();
  srv.late = true; srv.lost = n => n === 2;
  ctx.state.countContext = count('Sysco', { A: 4 });
  await ctx.flushDirtyToServer({ quiet: true });
  if (waits() !== '2026-12-03 A=4') bad('a late count that waits for the new day\'s list, the phone\'s clock behind, waits for ' + waits());
  // On the new day's list it's refused: the next try is for the new day, and "not ordered" isn't said again.
  fresh();
  srv.late = true; srv.refuse = () => srv.calls === 2; ctx.today = ctx.direct.readOn = '2026-12-03';
  ctx.state.countContext = count('Sysco', { A: 4 }); ctx.state.countContext.typedOn.A = CYCLE;
  await ctx.flushDirtyToServer({ quiet: true }); await ctx.flushDirtyToServer({ quiet: true });
  const lates = ctx.toasts.filter(x => x.msg === 'savedLate').length;
  if (ctx.sentDays.join() !== CYCLE + ',undefined,2026-12-03' || lates !== 1) bad('a late count refused on the new day\'s list: sent for ' + ctx.sentDays.join() + ', said ' + lates + ' times');
  // One typed last night isn't saved yet when another is typed this morning: each goes to its own day, and the person hears of last night's.
  const typed = () => { const c = ctx.state.countContext = count('Sysco', { A: null, B: null }); c.dirty = {}; };
  const night = () => { fresh(); typed(); ctx.updateItem('A', 5); ctx.today = '2026-12-03'; ctx.updateItem('B', 3); };
  night(); srv.late = true; await ctx.flushDirtyToServer({ quiet: true });
  if (ctx.sentDays.join() !== CYCLE + ',undefined,2026-12-03' || srv.arrivals.join() !== 'Sysco:A=5,Sysco:A=5,Sysco:B=3' || ctx.toasts.map(x => x.msg).join() !== 'savedLate') bad('last night\'s number and one of this morning: sent for ' + ctx.sentDays.join() + ', saved ' + srv.arrivals.join() + ', said ' + ctx.toasts.map(x => x.msg).join());
  night(); srv.down = true; await ctx.flushDirtyToServer({ quiet: true });
  if (waits() !== CYCLE + ' A=5, 2026-12-03 B=3') bad('the same with no signal: waits ' + waits());
  night(); const going = ctx.flushDirtyToServer({ quiet: true }); ctx.state.countContext = count('Baldor', { X: 1 }); await going;
  if (srv.arrivals.join() !== 'Sysco:A=5,Sysco:B=3') bad('the same, another list opened meanwhile: saved ' + srv.arrivals.join());
  fresh(); typed(); ctx.updateItem('A', 5); ctx.today = '2026-12-03'; ctx.updateItem('A', 6); await ctx.flushDirtyToServer({ quiet: true });
  if (ctx.sentDays.join() !== '2026-12-03') bad('last night\'s number typed again this morning: sent for ' + ctx.sentDays.join());
  // Last night's save gets there only after this morning's number for the same item: that one stays.
  fresh(); typed(); srv.late = true; srv.latency = n => (n === 1 ? 30 : 1);
  ctx.updateItem('A', 5); const stuck = ctx.flushDirtyToServer({ quiet: true });
  ctx.today = '2026-12-03'; ctx.updateItem('A', 4); await ctx.flushDirtyToServer({ quiet: true }); await stuck;
  if (ctx.sentDays.join() !== CYCLE + ',2026-12-03' || ctx.toasts.map(x => x.msg).join() !== 'savedLate') bad('last night\'s save after this morning\'s number for the same item: sent for ' + ctx.sentDays.join() + ', said ' + ctx.toasts.map(x => x.msg).join());
  // Last night's was saved: this morning's is today's.
  fresh();
  typed(); ctx.updateItem('A', 5); await ctx.flushDirtyToServer({ quiet: true });
  ctx.today = '2026-12-03'; ctx.updateItem('B', 3); await ctx.flushDirtyToServer({ quiet: true });
  if (ctx.sentDays.join() !== CYCLE + ',2026-12-03') bad('a number typed the morning after a saved one: sent for ' + ctx.sentDays.join());
  // The autosave fails while the button's own save of the same number is out: that one says that it waits.
  fresh();
  srv.down = true; srv.latency = n => (n === 1 ? 5 : 30);
  ctx.state.countContext = count('Sysco', { A: 4 });
  const first = ctx.flushDirtyToServer({ quiet: true });
  await ctx.flushDirtyToServer({}); await first;
  if (ctx.toasts.map(x => x.msg).join() !== 'savedOffline' || waits() !== CYCLE + ' A=4') bad('a number that waits already, saved again with the button: said "' + ctx.toasts.map(x => x.msg).join() + '", waits ' + waits());
  // A number typed on the next list while the one before it is still saving gets its save after it.
  let fire = null; const saves = [], ends = [];
  const auto = vm.createContext({
    direct: { mode: 'direct' }, AUTOSAVE_MS: 4000, setTimeout: f => { fire = f; return 1; }, clearTimeout() {},
    state: { currentView: 'count', countContext: { vendor: 'Sysco', dirty: { A: 1 } } },
    flushDirtyToServer: () => { const c = auto.state.countContext; saves.push(c.vendor); return new Promise(y => ends.push(() => { c.dirty = {}; y(); })); }
  });
  vm.runInContext('let autosaveTimer_ = null;\n' + slices(template, ['scheduleAutosave_', 'autosaveNow_']), auto);
  const due = () => { const f = fire; fire = null; if (f) f(); };
  auto.scheduleAutosave_(); due();
  auto.state.countContext = { vendor: 'Baldor', dirty: { X: 2 } }; auto.scheduleAutosave_(); due();
  const meanwhile = saves.join();
  ends[0](); await wait(1); due();
  if (meanwhile !== 'Sysco' || saves.join() !== 'Sysco,Baldor') bad('a number typed while the list before is still saving: saves ' + meanwhile + ', then ' + saves.join());
  return out;
}

const DAY_RULE = 'return held && (todayStr_() <= held || direct.readOn === todayStr_()) ? held : todayStr_();';
const CONTROLS = [
  { name: 'a live save skips the queue (#45)', find: '        if (pendingSaves_().length || drainPromise_) {', replace: '        if (false) {' },
  { name: 'a merge does not mark the entry changed (#45)', find: '      queue[existingIdx].rev = (queue[existingIdx].rev || 0) + 1;\n', replace: '' },
  { name: 'the drain drops an entry merged while on its way (#45)',
    find: 'const after = readSaveQueue_(key).filter(e => !(e.id === entry.id && (e.rev || 0) === (entry.rev || 0)));',
    replace: 'const after = readSaveQueue_(key).filter(e => e.id !== entry.id);' },
  { name: 'no signal behind the queue is reported as sent (#45)', find: "      if (res.stopped === 'network') return true;", replace: "      if (res.stopped === 'network') return false;" },
  { name: 'a refusal blocks the queue (#46)', find: '          if (!isNetworkError_(err) && isSaveRefusal_(msg)) {', replace: '          if (false) {' },
  { name: 'any failure is taken as a refusal (#46)', find: '          if (!isNetworkError_(err) && isSaveRefusal_(msg)) {', replace: '          if (!isNetworkError_(err)) {' },
  { name: 'a refused entry is never tried again (#46)', find: '    queue.forEach(e => { delete e.failed; });\n', replace: '' },
  { name: 'a refused entry keeps values older than a direct save (#46)', find: '            dropRefusedItems_(ctx.vendor, directCycleDate_(), items);\n', replace: '' },
  { name: 'only a count saved offline reaches the phone\'s copy of the list', find: '        if (vCacheData && vCacheData.items) {', replace: '        if (queuedOffline && vCacheData && vCacheData.items) {' },
  { name: 'counts typed with no signal the next morning are yesterday\'s (#167)', find: DAY_RULE, replace: 'return held;' },
  { name: 'they have no day (#167)', find: DAY_RULE, replace: 'return held && todayStr_() > held ? null : held;' },
  { name: 'a phone whose clock is ahead keeps them for tomorrow (#167)', find: DAY_RULE, replace: 'return held && todayStr_() <= held ? held : todayStr_();' },
  { name: 'a live save looks for its entry by the day held (#167)', find: 'readSaveQueue_().find(e => e.id === id);', replace: 'readSaveQueue_().find(e => e.vendor === vendor && e.cycleDate === directCycleDate_());' },
  { name: 'a count too late for its order is only on the closed day (#167)', find: "              if (current().length) await api('saveOnHand', { vendor: ctx.vendor, items: current() });\n", replace: '' },
  { name: 'it replaces the number typed over it since', find: "if (current().length) await api('saveOnHand', { vendor: ctx.vendor, items: current() });", replace: "await api('saveOnHand', { vendor: ctx.vendor, items: items });" },
  { name: '"Syncing" covers an error', find: "showToast(t('syncing'), 'news');", replace: "showToast(t('syncing'), 'success');" },
  { name: '"synced" does', find: "t('synced'), 'news');", replace: "t('synced'), 'success');" },
  { name: '"Saved offline" covers "weren\'t ordered"', find: "showToast.errorUntil_ > Date.now() + 2400 ? 'news' : 'success'", replace: "'success'" },
  { name: '"Couldn\'t save" keeps it from being said', find: "showToast.errorUntil_ > Date.now() + 2400 ? 'news' : 'success'", replace: "'news'" },
  { name: 'a count that failed once waits for the next look', find: '        delete state.cache.vendorItems[ctx.vendor];\n', replace: '        if (!pendingSaves_().length) delete state.cache.vendorItems[ctx.vendor];\n' },
  { name: 'and nobody says so (#167)', find: "              showToast(t('savedLate'), 'error', 9000);\n", replace: '' },
  { name: 'nobody notes the day a number is typed on', find: '    ctx.typedOn[id] = queueDay_();\n', replace: '' },
  { name: 'one typed this morning goes to the closed day with last night\'s', find: 'const dirtyIds = all.filter(id => dayOf(id) === day);', replace: 'const dirtyIds = all;' },
  { name: 'this morning\'s are left unsaved', find: '        if (dirtyIds.length < all.length) return flushDirtyToServer(opts, ctx);\n', replace: '' },
  { name: 'they are looked for on the list that is open by then', find: 'return flushDirtyToServer(opts, ctx);', replace: 'return flushDirtyToServer(opts);' },
  { name: 'a number typed again keeps its first day', find: 'ctx.typedOn[id] = queueDay_();', replace: 'ctx.typedOn[id] = ctx.typedOn[id] || queueDay_();' },
  { name: 'a save goes to the day it leaves on', find: "items: items, cycleDate: day });", replace: 'items: items });' },
  { name: 'a save that fails waits for the day it failed on', find: 'if (left.length) enqueueSave_(ctx.vendor, left, day);', replace: 'if (left.length) enqueueSave_(ctx.vendor, left);' },
  { name: 'so does one behind the queue', find: 'queuedOffline = await saveBehindQueue_(ctx.vendor, items, day);', replace: 'queuedOffline = await saveBehindQueue_(ctx.vendor, items);' },
  { name: 'a save that fails puts an older number back', find: '            const left = current();', replace: '            const left = items;' },
  { name: 'the phone\'s copy takes it', find: 'for (const it of current()) byId', replace: 'for (const it of items) byId' },
  { name: 'a newer count waits for an earlier day', find: 'e.vendor === vendor && e.cycleDate > d ? e.cycleDate : d', replace: 'd' },
  { name: 'a late count waits for the closed day again', find: '              day = queueDay_();\n', replace: '' },
  { name: 'so does one on a phone whose clock is behind (#167)', find: '              day = queueDay_();\n', replace: '              day = todayStr_();\n' },
  { name: 'one refused on the new day\'s list goes to the closed day again', find: '              dirtyIds.forEach(id => { ctx.typedOn[id] = day; });\n', replace: '' },
  { name: 'the button counts a number that waits as sent', find: 'queuedOffline = left.length > 0 || pendingSaves_().length > 0;', replace: 'queuedOffline = left.length > 0;' },
  { name: 'a number typed while the list before is still saving is never sent', find: 'if (state._autosaving) { scheduleAutosave_(); return; }', replace: 'if (state._autosaving) return;' },
  { name: 'two lists save at once', find: 'if (state._autosaving) { scheduleAutosave_(); return; }', replace: '' },
  { name: 'Today loses its cards once what waited is sent (#168)', find: '        // cards stay meanwhile: the signal can be gone again (audit #168).', replace: '        state.cache.dashboard = null;' },
  { name: 'the strip hides a refusal (#46)', find: '    } else if (refused.length) {', replace: '    } else if (false) {' }
];

(async () => {
  try {
    // LF, as CI's Linux checkout has it: grab()'s patterns end on '\n', which a
    // Windows checkout (core.autocrlf) writes as '\r\n'.
    const template = SRC(T).replace(/\r\n/g, '\n');
    const fails = await problems(template);
    if (fails.length) {
      console.log('FAIL  ' + fails.length + ' problem(s):');
      for (const f of fails) console.log('  ' + f);
      process.exitCode = 1;
      return;
    }
    console.log('PASS  #45: a newer count lands after an older queued one; merged counts go again; a live save waits behind the queue; no signal is "saved offline"');
    console.log('PASS  #46: a refused list is set aside and named, the rest still go, retried at the next start; other failures stop in order');
    console.log('PASS  a count that went through is in the phone\'s copy of the list, which the count screen opens from');
    console.log('PASS  #167: counts typed with no signal the next morning are that day\'s, and a live save finds its own entry');
    console.log('PASS  a save that fails late: its counts keep their day, and an older number never comes back');
    console.log('PASS  a number typed while the list before is still saving gets its own save');
    let missed = 0;
    for (const c of CONTROLS) {
      const planted = F.plant(template, c.find, c.replace);
      const caught = (await problems(planted)).length > 0;
      if (!caught) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) { process.exitCode = 1; return; }
    console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
    console.log('offline_queue: ALL PASS');
  } catch (e) {
    console.log('FAIL  ' + (e.stack || e));
    process.exitCode = 1;
  }
})();
