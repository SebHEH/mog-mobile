'use strict';
// GATE: a vendor renamed or removed while a phone has its list open (audit #166,
// supabase/schema_v48.sql). The app's own code (the direct client, the save queue,
// vendorRenamed_, vendorRemoved_) in the phone harness, against the fake Supabase.
// Checks:
//   - the stand-in's rule, mog.vendor_now's (Postgres's own is held by
//     supabase/tests/smoke_v48.sql): renamed, renamed twice, capitals only, taken
//     back, a new vendor with the old name, removed, that name or the next one
//     used again; an area's rename is none
//   - the open list goes on under the new name: the counts typed and waiting, the
//     backups kept on it, the draft, the name on top; the message waits for a
//     dialog and for what is being said already
//   - a count that leaves under the old name shows under the new one, also when a
//     read that left before it comes back after it
//   - a quick edit and a read of the list go under the new name
//   - removed: the list closes and says why, once no dialog is open, and says
//     nothing when it was left meanwhile
//   - Today, or another vendor's list: nothing moves and nothing is said
// Each has a planted-defect control.
//
// Run bare: node tests/vendor_now.test.js. A passing run ends with "vendor_now: ALL PASS".

const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');
const { FakeSupabase } = require('./fake_supabase.js');
const { phoneScript, makePhone } = require('./phone_harness.js');

const FILE = 'template/index.html', SLUG = 'zzn', DAY = '2026-12-25', NOW = 'Elpis Foods';
const wait = ms => new Promise(r => setTimeout(r, ms));

function store() {
  const sb = new FakeSupabase(Date.parse(DAY + 'T18:00:00Z'));
  sb.provision(SLUG);
  const s = sb.stores.get(SLUG);
  const item = (id, name, eligible, seq) => ({ id, name, primaryVendor: eligible[0], pack: 'CS', par: 4, active: true, useMult: true, notes: '', sku: '', category: '', eligible, seq });
  Object.assign(s, {
    profile: { location: 'Test BOH', abbr: 'ZZN', concept: 'roll-play', timeZone: 'America/New_York' },
    phoneDirect: true, editorDirect: true, pins: { pin: '4321' }, version: 1,
    tables: {
      vendors: ['Elpis', 'Sysco'].map(name => ({ name, mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null })),
      areas: [{ name: 'Walk-in', ord: 10 }],
      items: [item('A', 'Lime', ['Elpis'], 2), item('B', 'Rice', ['Elpis'], 3), item('C', 'Salt', ['Sysco'], 4)],
      pickRows: [{ vendor: 'Elpis', id: 'A', area: 'Walk-in', shelfOrder: 10, seq: 2 }, { vendor: 'Elpis', id: 'B', area: 'Walk-in', shelfOrder: 20, seq: 3 },
                 { vendor: 'Sysco', id: 'C', area: 'Walk-in', shelfOrder: 30, seq: 4 }]
    },
    state: { cycleDate: DAY, dayOfWeek: 'Fri', emergencyOverride: false, vendorPicks: {}, todaysLog: [] }
  });
  sb.editorPublish(s);
  const edit = (fn, p) => {
    const r = sb.handle(fn, Object.assign({ p_token: sb.handle('mog_editor_login', { p_slug: SLUG, p_pin: '4321' }).data.token, p_by: 'Sam' }, p));
    if (!r.ok) throw new Error(JSON.stringify(p) + ': ' + r.error);
    return r.data.changeId;
  };
  const apply = (...ops) => edit('mog_editor_apply', { p_label: 'x', p_ops: ops });
  return {
    sb, s, apply, undo: id => edit('mog_editor_undo', { p_change_id: id }),
    rename: (from, to) => apply({ rename: 'vendors', from, to }),
    add: name => apply({ t: 'vendors', before: null, after: { name, mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null } }),
    // Manage takes it off the items and lists in the same save; here that part goes past the log.
    remove: name => { const t = s.tables; t.pickRows = t.pickRows.filter(r => r.vendor !== name);
      t.items.forEach(i => { i.eligible = i.eligible.filter(v => v !== name); i.primaryVendor = i.eligible[0] || null; });
      return apply({ t: 'vendors', before: t.vendors.find(v => v.name === name), after: null }); },
    held: () => Array.from(sb.countsIn(s, DAY).values()).map(c => c.vendor + ' ' + c.id + '=' + c.onHand).sort().join(', ') || 'none'
  };
}

// The phone, signed in, with this vendor's list open (view: 'count', 'review' or 'today').
async function phone(html, script, W, vendor, view) {
  const p = makePhone(script, W.sb, () => { throw new Error('/exec was called'); }, { slug: SLUG, pin: '4321' });
  const seen = { said: [], drawn: [], dialog: false, toast: false, late: false, hold: null };
  const real = p.ctx.fetch;
  Object.assign(p.ctx, {
    setTimeout: (f, ms) => setTimeout(f, ms === 500 ? 4 : ms),   // the message's wait for its turn
    t: k => ({ vendorNow: '{old} is now {new}', vendorGone: '{v} was removed' })[k] || k,
    // late: like the page's, a message is on screen a moment after it's said.
    showToast: Object.assign((m, kind) => { seen.said.push((kind === 'error' ? '! ' : '') + m); if (seen.late) setTimeout(() => { seen.toast = true; }, 1); }, { errorUntil_: 0 }),
    uiIsInteractive_: () => seen.dialog, $: () => ({ classList: { contains: () => seen.toast } }),
    setTitle: (v, name) => { seen.drawn.push(v + ' ' + name); }, setCountBreadcrumb_: name => { seen.drawn.push('crumb ' + name); },
    openReview: () => { seen.drawn.push('review ' + p.ctx.state.countContext.vendor); },
    repaintToday_: () => { seen.drawn.push('Today'); }, readVendorOfflineCache_: v => v + ' on the phone', prefetchTodaysVendors_() {},
    switchTab: async tab => { p.ctx.state.currentView = tab; seen.drawn.push(tab); },
    // seen.hold: a save stays on its way to the server until goSave(), and a read's
    // answer, worked out, on its way back until goRead().
    fetch: (u, o) => (seen.hold && /mog_save_counts2$/.test(u) ? new Promise(y => { seen.goSave = () => y(real(u, o)); })
      : seen.hold && /mog_snapshot2$/.test(u) ? real(u, o).then(r => new Promise(y => { seen.goRead = () => y(r); })) : real(u, o))
  });
  p.run('var bkKeptByList_ = new Map();\n' + slices(html, ['draftKey', 'loadDraft', 'saveDraft', 'clearDraft', 'bkKept_', 'vendorRenamed_', 'vendorRemoved_']) +
        '\ndirect.onVendorNow = vendorRenamed_; direct.onVendorGone = vendorRemoved_;');
  const first = await p.answer('getDashboard', {});
  if (!first.ok) throw new Error('no sign-in: ' + first.error);
  Object.assign(p.ctx.state, { currentView: view || 'count', countContext: { vendor, dateStr: DAY, dirty: {}, items: [] } });
  p.ctx.state.cache.dashboard = { date: DAY, vendors: [{ name: 'Elpis' }, { name: 'Sysco' }] };
  p.ctx.state.cache.vendorItems.Elpis = 'kept';
  const look = () => p.run('(async () => { directExpire_(); await directSnapshot_(); })()');
  const shows = async name => { const r = await p.answer('getVendorItems', { vendor: name }); return r.ok ? r.data.vendor + ': ' + r.data.items.map(i => i.id + '=' + i.onHand).join(' ') : r.error; };
  return Object.assign(p, { seen, look, shows, open: () => p.ctx.state.countContext.vendor });
}

async function checks(html) {
  const out = [], bad = (what, got) => { out.push(what + (got === undefined ? '' : ': ' + got)); };
  const is = (what, got, want) => { if (got !== want) bad(what, got + ' (wanted ' + want + ')'); };
  const script = phoneScript(f => (f === FILE ? html : F.source(null, f)));

  // ---- The rule ----
  const rule = (what, change, name, want) => { const W = store(); change(W); is('the rule, ' + what, String(W.sb.vendorNow(W.s, name)), want); };
  rule('a name the store has', () => {}, 'Elpis', 'Elpis');
  rule('in other capitals', () => {}, 'ELPIS', 'Elpis');
  rule('no such vendor', () => {}, 'Nobody', 'null');
  rule('renamed', W => { W.rename('Elpis', NOW); }, 'Elpis', NOW);
  rule('renamed twice', W => { W.rename('Elpis', NOW); W.rename(NOW, 'E & Co'); }, 'Elpis', 'E & Co');
  rule('only its capitals', W => { W.rename('Elpis', 'ELPIS'); }, 'Elpis', 'ELPIS');
  const chain = W => { W.rename('Elpis', 'B'); W.rename('B', 'C'); W.add('B'); W.rename('B', 'D'); };
  rule('A to B to C, then a new B to D: A is C', chain, 'Elpis', 'C');
  rule('and B is D', chain, 'B', 'D');
  rule('taken back', W => { W.rename('Elpis', NOW); W.rename(NOW, 'Elpis'); }, NOW, 'Elpis');
  rule('a new vendor has the old name', W => { W.rename('Elpis', NOW); W.add('Elpis'); }, 'Elpis', 'Elpis');
  rule('removed', W => { W.remove('Elpis'); }, 'Elpis', 'null');
  rule('renamed, then removed', W => { W.rename('Elpis', NOW); W.remove(NOW); }, 'Elpis', 'null');
  rule('renamed, removed, and a new vendor has that name', W => { W.rename('Elpis', NOW); W.remove(NOW); W.add(NOW); }, 'Elpis', 'null');
  rule('the old name used again, that vendor removed', W => { W.rename('Elpis', NOW); W.add('Elpis'); W.remove('Elpis'); }, 'Elpis', 'null');
  rule('renamed, removed, put back with Undo', W => { W.rename('Elpis', NOW); W.undo(W.remove(NOW)); }, 'Elpis', NOW);
  rule('an area\'s rename', W => { W.apply({ rename: 'areas', from: 'Walk-in', to: 'Z' }); }, 'Walk-in', 'null');

  // ---- Renamed, the list open ----
  await Promise.all([
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis'), c = p.ctx;
      p.run('enqueueSave_')('Elpis', [{ id: 'A', onHand: 7 }]);   // waits on the phone
      p.run('saveDraft')(DAY, 'Elpis', { B: 2 }); p.run('bkKept_')('Elpis').add('B');
      c.state.countContext.dirty = { B: 2 };
      p.seen.dialog = p.seen.toast = true;
      W.rename('Elpis', NOW);
      await p.look();
      is('renamed: the open list', p.open(), NOW);
      is('renamed: a count that waits is on the list of the new name at once', p.run("direct.snap.counts.filter(c => c.vendor === '" + NOW + "').map(c => c.id + '=' + c.onHand).join()"), 'A=7');
      is('renamed: the draft', JSON.stringify([p.run('loadDraft')(DAY, NOW), p.run('loadDraft')(DAY, 'Elpis')]), '[{"B":2},{}]');
      is('renamed: a backup kept on the list', String(p.run('bkKept_')(NOW).has('B')), 'true');
      is('renamed: its card on Today, and the list kept for a moment with no signal', c.state.cache.dashboard.vendors.map(v => v.name).join() + ' ' + c.state.cache.vendorItems[NOW], NOW + ',Sysco kept');
      await wait(60);
      is('renamed: Today drawn again, and the name on top', p.seen.drawn.join(), 'Today,count ' + NOW + ',crumb ' + NOW);
      is('renamed: what waited is sent, under the new name', W.held() + '; waiting ' + p.run('readSaveQueue_')().length, NOW + ' A=7; waiting 0');
      const told = () => p.seen.said.filter(m => /is now/.test(m)).length, early = [];
      p.seen.toast = false; await wait(30); early.push(told());                          // the dialog is still open
      p.seen.toast = true; p.seen.dialog = false; await wait(30); early.push(told());   // something is still being said
      p.seen.toast = false; await wait(30);
      is('renamed: said once, after a dialog and after what is said already', early.join() + ',' + p.seen.said.pop(), '0,0,Elpis is now ' + NOW);
      is('renamed: the list, read again', await p.shows(NOW), NOW + ': A=7 B=null');
      await p.look(); await wait(30);
      is('renamed: the next look says nothing', String(p.seen.said.filter(m => /is now/.test(m)).length), '0');
    })(),
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis', 'review');
      delete p.ctx.state.cache.vendorItems.Elpis;   // as a save leaves it
      W.rename('Elpis', 'ELPIS'); await p.look(); await wait(30);
      is('renamed right after a save: the list still opens with no signal', p.ctx.state.cache.vendorItems.ELPIS, 'Elpis on the phone');
      is('only its capitals, on Review: drawn again under the new name', p.open() + ' ' + p.seen.drawn.join() + ' ' + p.seen.said.join(), 'ELPIS Today,review ELPIS Elpis is now ELPIS');
    })(),
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      p.run('enqueueSave_')('Elpis', [{ id: 'A', onHand: 7 }]); p.seen.late = true;
      W.rename('Elpis', 'E $& Co'); await p.look(); await wait(30);
      is('renamed: what the sync says stays on screen', p.seen.said.join(), 'syncing,synced');
      p.seen.late = p.seen.toast = false; await wait(30);
      is('and the new name comes after it, letter for letter', p.seen.said.join(), 'syncing,synced,Elpis is now E $& Co');
    })(),
    // ---- A count that leaves under the old name ----
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      W.rename('Elpis', NOW);
      const r = await p.answer('saveOnHand', { vendor: 'Elpis', items: [{ id: 'A', onHand: 5 }] });
      is('saved under the old name: filed under the new', (r.ok ? '' : r.error) + W.held(), NOW + ' A=5');
      is('and the old list shows it until the next look', await p.shows('Elpis'), 'Elpis: A=5 B=null');
      p.ctx.directExpire_();
      is('the list read under the old name comes back under the new', await p.shows('Elpis'), NOW + ': A=5 B=null');
    })(),
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      p.seen.hold = true;
      const save = p.answer('saveOnHand', { vendor: 'Elpis', items: [{ id: 'A', onHand: 5 }] }); await wait(5);
      W.rename('Elpis', NOW);
      const read = p.look(); await wait(20);   // worked out: it has the new name and not the count
      p.seen.goSave(); await save; p.seen.goRead(); await read;
      is('a read the server answered before the count, back after it: the count stays on the list', await p.shows(p.open()), NOW + ': A=5 B=null');
    })(),
    // ---- Another list opened before this one's read is back ----
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      p.ctx.directExpire_(); p.seen.hold = true;
      const read = p.shows('Elpis'), edit = p.answer('quickEdit', { kind: 'add_today', vendor: 'Elpis', id: 'C', cycleDate: DAY }); await wait(5);
      p.ctx.state.countContext = { vendor: 'Sysco', dateStr: DAY, dirty: {}, items: [] };
      p.seen.hold = false; p.seen.goRead();
      is('its answer is still its own list', await read, 'Elpis: A=null B=null');
      await edit;
      is('and an edit made there stays there', (W.s.quickEdits[0] || {}).vendor, 'Elpis');
    })(),
    // ---- The store closes while a read is on its way ----
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis'), item = { vendor: 'Elpis', items: [{ id: 'A', onHand: 5 }] };
      p.seen.hold = true;
      const read = p.look(); await wait(20);   // worked out: the day that closes now
      W.s.state.cycleDate = '2026-12-31';
      const save = p.answer('saveOnHand', Object.assign({ cycleDate: DAY }, item)); await wait(5);
      p.seen.goSave(); await wait(20); p.seen.hold = false; p.seen.goRead();
      const first = await save; await read;
      const next = await p.answer('saveOnHand', item);
      is('a count too late for its order goes on the new day\'s list, whatever that read says', [first, next].map(r => (r.ok ? r.data.late : r.error)).join(', '), 'true, false');
    })(),
    // ---- A quick edit ----
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      W.rename('Elpis', NOW); p.ctx.directExpire_();
      const r = await p.answer('quickEdit', { kind: 'add_today', vendor: 'Elpis', id: 'C', cycleDate: DAY });
      is('an item added for today from the old list', (r.ok ? 'on ' + (W.s.quickEdits[0] || {}).vendor + '\'s, shows ' + r.data.itemsPayload.vendor : r.error), 'on ' + NOW + '\'s, shows ' + NOW);
    })(),
    // ---- Removed ----
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      p.seen.dialog = true;
      W.remove('Elpis'); await p.look(); await wait(20);
      is('removed, a dialog open: it waits', p.ctx.state.currentView + ' ' + p.seen.said.join(), 'count ');
      p.seen.dialog = false; await p.look(); await wait(20);
      is('removed: back to Today, and why', p.ctx.state.currentView + ' ' + p.seen.said.join(), 'today ! Elpis was removed');
    })(),
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      p.ctx.showToast.errorUntil_ = Date.now() + 80;   // "these counts weren't ordered" is on screen
      W.remove('Elpis'); await p.look(); await wait(30);
      const early = p.seen.said.join(); await wait(90);
      is('removed: after an error that is still on screen', early + '|' + p.seen.said.join(), '|! Elpis was removed');
    })(),
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      p.run('enqueueSave_')('Elpis', [{ id: 'A', onHand: 7 }]);
      W.remove('Elpis'); await p.look(); await wait(40);
      is('removed with a count waiting: why the list closed is the last thing said', p.seen.said.join(), 'syncing,synced,! Elpis was removed');
    })(),
    (async () => {
      const W = store(), p = await phone(html, script, W, 'Elpis');
      W.remove('Elpis'); await p.look(); p.ctx.state.countContext = { vendor: 'Sysco', dateStr: DAY, dirty: {}, items: [] }; await wait(20);
      is('removed, another list opened meanwhile: that one stays', p.ctx.state.currentView + ' ' + p.seen.said.join(), 'count ');
    })(),
    // ---- Not this list's ----
    (async () => {
      for (const [vendor, view] of [['Sysco', 'count'], ['Elpis', 'today']]) {
        const W = store(), p = await phone(html, script, W, vendor, view);
        W.rename('Elpis', NOW); await p.look(); await wait(20);
        is(view === 'today' ? 'renamed, Today on screen' : 'renamed, another vendor\'s list open', p.open() + ' ' + p.seen.drawn.join() + p.seen.said.join(), vendor + ' ');
      }
    })()
  ]);
  return out;
}
const problems = async html => { try { return await checks(html); } catch (e) { return ['threw: ' + (e.message || String(e))]; } };

const CONTROLS = [
  { name: 'the new name in the answer is ignored', find: "if (data.vendorNow && typeof", replace: 'if (false && typeof' },
  { name: 'the phone doesn\'t say which list is open', find: 'p_vendor: open }', replace: 'p_vendor: null }' },
  { name: 'a count that waits stays under the old name', find: '    queue.forEach(function (e) { if (e.vendor === from) e.vendor = to; });\n', replace: '' },
  { name: 'the typed counts stay under the old name', find: '    saveDraft(ctx.dateStr, to, loadDraft(ctx.dateStr, from));\n', replace: '' },
  { name: 'a kept backup is forgotten', find: '    bkKept_(from).forEach(function (id) { bkKept_(to).add(id); });\n', replace: '' },
  { name: 'the open list keeps the old name', find: '    ctx.vendor = to;\n', replace: '' },
  { name: 'Review keeps the old name on top', find: "      if (state.currentView === 'review') openReview();\n      else {", replace: '      {' },
  { name: 'the message comes over a dialog', find: "while (uiIsInteractive_() || $('toast')", replace: "while ($('toast')" },
  { name: 'the message covers another', find: "while (uiIsInteractive_() || $('toast').classList.contains('show'))", replace: 'while (uiIsInteractive_())' },
  { name: 'or one that was only just said', find: "      do await new Promise(function (r) { setTimeout(r, 500); });\n      while (uiIsInteractive_() || $('toast').classList.contains('show'));", replace: "      while (uiIsInteractive_() || $('toast').classList.contains('show')) await new Promise(function (r) { setTimeout(r, 500); });" },
  { name: 'the removal covers an error on screen', find: '      while (Date.now() < showToast.errorUntil_) await', replace: '      if (false) await' },
  { name: 'a $& in the new name is read as a pattern', find: ".replace('{new}', function () { return to; })", replace: ".replace('{new}', to)" },
  { name: '"synced" covers why the list closed', find: '      await drainSaveQueue_();   // its "synced" would hide this\n', replace: '' },
  { name: 'its card on Today keeps the old name', find: "    if (state.cache.dashboard) state.cache.dashboard.vendors.forEach(function (v) { if (v.name === from) v.name = to; });\n", replace: '' },
  { name: 'the kept list isn\'t found under the new name', find: '    if (kept) state.cache.vendorItems[to] = kept;\n', replace: '' },
  { name: 'nor right after a save', find: 'state.cache.vendorItems[from] || readVendorOfflineCache_(from);', replace: 'state.cache.vendorItems[from];' },
  { name: 'Today isn\'t drawn again', find: '    setTimeout(repaintToday_, 0);', replace: '    ' },
  { name: 'nothing sends what waits', find: "      await drainSaveQueue_();\n      // After a dialog", replace: '      // After a dialog' },
  { name: 'a save\'s answer is kept under the old name only', find: 'const rows = !res.vendor || res.vendor === save.vendor ? save.rows', replace: 'const rows = true ? save.rows' },
  { name: 'or under the new name only', find: ': save.rows.concat(save.rows.map(', replace: ': [].concat(save.rows.map(' },
  { name: 'the list is read under the old name', find: 'vendorNameFromInputs_(inputs, list.vendor));', replace: 'vendorNameFromInputs_(inputs, payload.vendor));' },
  { name: 'a read takes the list that is open when it\'s back', find: 'vendorNameFromInputs_(inputs, list.vendor));', replace: 'vendorNameFromInputs_(inputs, liveVendor_() || payload.vendor));' },
  { name: 'a late count goes to the closed day again', find: "          if (direct.snapFlight) await direct.snapFlight.catch(function () {});   // it can have left before the close\n", replace: '' },
  { name: 'a quick edit goes under the old name', find: '    payload.vendor = list.vendor;', replace: '    ' },
  { name: 'and so does a quick edit', find: '    payload.vendor = list.vendor;', replace: '    payload.vendor = liveVendor_() || payload.vendor;' },
  { name: 'removed, and nobody says so', find: 'if (data.vendorGone && typeof', replace: 'if (false && typeof' },
  { name: 'the list closes under a dialog', find: 'if (liveVendor_() !== vendor || uiIsInteractive_()) return;', replace: 'if (liveVendor_() !== vendor) return;' },
  { name: 'it closes whatever list is open by then', find: 'if (liveVendor_() !== vendor || uiIsInteractive_()) return;', replace: 'if (uiIsInteractive_()) return;' }
];

(async () => {
  const html = F.source(null, FILE);
  const main = await problems(html);
  let failed = main.length ? 1 : 0;
  console.log(main.length ? 'FAIL  ' + main.join('\n      ')
    : 'PASS  a vendor renamed or removed under an open list: the rule, what the phone keeps moves, counts and quick edits go under the new name, the removal is said, other lists are left alone');
  await Promise.all(CONTROLS.map(async c => {
    let res;
    try { res = await problems(F.plant(html, c.find, c.replace)); }
    catch (e) { failed++; console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`); return; }
    if (res.length) console.log(`PASS  control "${c.name}" bites (${res[0].slice(0, 130)})`);
    else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite`); }
  }));
  console.log(failed ? `vendor_now: ${failed} FAILED` : 'vendor_now: ALL PASS');
  process.exit(failed ? 1 : 0);
})();
