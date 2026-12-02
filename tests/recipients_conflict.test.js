'use strict';
// GATE: recipients saved over each other (audit 2026-12-02, #59; schema v32,
// app v0.40.0) and a removal by position (#49). Checks:
//   A. The phone's real api() (the DIRECT CLIENT block) against the fake
//      Supabase (whose mog_recipients_save2 copies smoke_v32's rules): two
//      phones load the list; one saves; the other's save with the list it
//      loaded is refused with CONFLICT and nothing of it is kept; a save with
//      the stored list (re-sorted, the address in another case) goes
//      through; before v32 (save2 missing) the old save still works.
//   B. The Recipients screen's own code (onRecipientsSaveClick_,
//      onRecipientRemoveClick_, adoptRecipients_), sliced with stubs: a
//      CONFLICT reloads the list, drops the edit and says so; Remove takes
//      off the person confirmed even when the list was refreshed (re-ordered)
//      while the question was open.
// Planted-defect controls on template/index.html.
//
// Run bare: node tests/recipients_conflict.test.js. A passing run ends with "recipients_conflict: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const H = require('./phone_harness.js');
const Fk = require('./fake_supabase.js');
const { slices } = require('./slice_js.js');

const PIN = '4321';
const SLUG = 'zztest32';
const clone = v => JSON.parse(JSON.stringify(v));

function server() {
  const sb = new Fk.FakeSupabase(Date.UTC(2026, 11, 2, 15, 0, 0));
  sb.provision(SLUG);
  const s = sb.stores.get(SLUG);
  s.pins = { pin: PIN };
  s.editorDirect = true;
  s.phoneDirect = true;
  s.profile = { timeZone: 'America/New_York', location: 'ZZ Smoke 32', abbr: 'ZZ32', concept: 'roll-play' };
  s.tables = Fk.checkCatalogTables({ vendors: [{ name: 'Sysco', mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }], areas: [], items: [], pickRows: [] });
  s.version = 1;
  s.catalog = Fk.catalogFromTables(s);
  s.state = { cycleDate: '2026-12-02', dayOfWeek: 'Wed', emergencyOverride: false, vendorPicks: {}, todaysLog: [] };
  s.recipients = [{ name: 'Ana', email: 'ana@example.com', active: true, gm: false },
                  { name: 'Bob', email: 'bob@example.com', active: true, gm: false }];
  s.recipientsSeeded = true;
  return sb;
}

async function partA(template) {
  const out = [];
  const srcOf = f => (f === 'template/index.html' ? template : F.source(null, f));
  const sb = server();
  const script = H.phoneScript(srcOf);
  const p1 = H.makePhone(script, sb, () => '{}', { slug: SLUG, pin: PIN });
  const p2 = H.makePhone(script, sb, () => '{}', { slug: SLUG, pin: PIN });
  const l1 = (await p1.answer('getRecipients')).data.recipients;
  const l2 = (await p2.answer('getRecipients')).data.recipients;
  const r1 = await p1.answer('saveRecipients', { recipients: l1.concat([{ name: 'Cy', email: 'cy@example.com', active: true }]), before: clone(l1), gmEdit: false });
  if (!r1.ok || sb.stores.get(SLUG).recipients.length !== 3) out.push('A: a save with the list as loaded did not go through: ' + JSON.stringify(r1).slice(0, 160));
  const r2 = await p2.answer('saveRecipients', { recipients: l2.concat([{ name: 'Dee', email: 'dee@example.com', active: true }]), before: clone(l2), gmEdit: false });
  const now = sb.stores.get(SLUG).recipients;
  if (r2.ok || !/^CONFLICT/.test(r2.error || '')) out.push('A: a save over a newer change was not refused with CONFLICT (#59): ' + JSON.stringify(r2).slice(0, 160));
  if (now.some(x => x.email === 'dee@example.com') || !now.some(x => x.email === 'cy@example.com')) out.push('A: the other phone\'s save erased the newer change (#59): ' + now.map(x => x.name).join(', '));
  const cur = (await p2.answer('getRecipients')).data.recipients;
  const odd = clone(cur).reverse().map(x => Object.assign(x, { email: x.email.toUpperCase() }));
  const r3 = await p2.answer('saveRecipients', { recipients: cur.concat([{ name: 'Dee', email: 'dee@example.com', active: true }]), before: odd, gmEdit: false });
  if (!r3.ok) out.push('A: the list as loaded, re-sorted and in another case, was refused: ' + JSON.stringify(r3).slice(0, 160));
  sb.httpFor.mog_recipients_save2 = 404;
  const p3 = H.makePhone(script, sb, () => '{}', { slug: SLUG, pin: PIN });
  const r4 = await p3.answer('saveRecipients', { recipients: [{ name: 'Eve', email: 'eve@example.com', active: true }], before: [], gmEdit: false });
  if (!r4.ok || sb.stores.get(SLUG).recipients.length !== 1) out.push('A: before v32 the old save did not run: ' + JSON.stringify(r4).slice(0, 160));
  return out;
}

async function partB(template) {
  const out = [];
  const toasts = [], answers = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {} }, JSON,
    state: { recipients: null, recipientsBase: null, recipientsDirty: false, cache: { recipients: null }, lang: 'en' },
    $: () => null, t: k => k,
    showToast: (m, kind) => toasts.push(m),
    showConfirm: async () => { if (ctx.duringConfirm) ctx.duringConfirm(); return true; },
    isNetworkError_: () => false, recipientsGmEditable_: () => false,
    renderRecipients_() {},
    api: async (action, payload) => { answers.push({ action, payload: clone(payload || {}) }); return ctx.answer(action, payload); }
  };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['adoptRecipients_', 'onRecipientsSaveClick_', 'onRecipientRemoveClick_']), ctx);

  // CONFLICT: the list is reloaded, the edit dropped, and the screen says so.
  const theirs = [{ name: 'Ana', email: 'ana@example.com', active: true, gm: false }, { name: 'Cy', email: 'cy@example.com', active: true, gm: false }];
  ctx.adoptRecipients_([{ name: 'Ana', email: 'ana@example.com', active: true, gm: false }]);
  ctx.state.recipients.push({ name: 'Dee', email: 'dee@example.com', active: true });
  ctx.state.recipientsDirty = true;
  ctx.answer = async (action) => {
    if (action === 'saveRecipients') throw new Error('CONFLICT: the list was changed on another device');
    return { recipients: clone(theirs) };
  };
  await ctx.onRecipientsSaveClick_();
  const sent = answers.find(a => a.action === 'saveRecipients');
  if (!sent || JSON.stringify(sent.payload.before) !== JSON.stringify([{ name: 'Ana', email: 'ana@example.com', active: true, gm: false }])) out.push('B: the save did not send the list as loaded (#59): ' + JSON.stringify(sent && sent.payload.before));
  if (ctx.state.recipientsDirty || ctx.state.recipients.map(x => x.name).join() !== 'Ana,Cy' || ctx.state.recipientsBase.map(x => x.name).join() !== 'Ana,Cy') out.push('B: a CONFLICT did not reload the list as it is now: ' + JSON.stringify(ctx.state.recipients));
  if (!toasts.includes('recipientsConflict')) out.push('B: a CONFLICT was not explained: ' + toasts.join(' | '));

  // Remove: the list refreshed (re-ordered) while the question was open.
  ctx.adoptRecipients_([{ name: 'Ann', email: 'ann@example.com', active: true }, { name: 'Bob', email: 'bob@example.com', active: true },
                        { name: 'Cy', email: 'cy@example.com', active: true }]);
  ctx.duringConfirm = () => { ctx.adoptRecipients_([{ name: 'Bob', email: 'bob@example.com', active: true }, { name: 'Cy', email: 'cy@example.com', active: true },
                                                     { name: 'Ann', email: 'ann@example.com', active: true }]); };
  await ctx.onRecipientRemoveClick_(1);   // Bob was at 1 when the question opened
  const left = ctx.state.recipients.map(x => x.name).join();
  if (left !== 'Cy,Ann') out.push('B: Remove took off whoever was at that position, not the person confirmed (#49): left ' + left);
  return out;
}

const CONTROLS = [
  { name: 'the phone never sends the list as loaded (#59)', find: "      const result = await api('saveRecipients', { recipients: state.recipients, before: state.recipientsBase, gmEdit: recipientsGmEditable_() });",
    replace: "      const result = await api('saveRecipients', { recipients: state.recipients, gmEdit: recipientsGmEditable_() });" },
  { name: 'save2 is never called (#59)', find: '        if (Array.isArray(payload.before) && direct.live.recipients2 !== false) {', replace: '        if (false) {' },
  { name: 'a CONFLICT is shown as a plain error (#59)', find: "      } else if (/^CONFLICT/.test(String(err && err.message))) {", replace: '      } else if (false) {' },
  { name: 'the list as loaded is never kept (#59)', find: '    state.recipientsBase = JSON.parse(JSON.stringify(list || []));\n', replace: '' },
  { name: 'Remove goes by position (#49)', find: '    let at = list.indexOf(r);\n    if (at < 0) {', replace: '    let at = idx;\n    if (at < 0) {' }
];

(async () => {
  try {
    const template = F.source(null, 'template/index.html');
    const run = async tpl => (await partA(tpl)).concat(await partB(tpl));
    const fails = await run(template);
    if (fails.length) {
      console.log('FAIL  ' + fails.length + ' problem(s):');
      for (const f of fails) console.log('  ' + f);
      process.exitCode = 1;
      return;
    }
    console.log('PASS  #59: a save over a newer change gets CONFLICT and keeps nothing; the list as loaded matches in any order and case; before v32 the old save runs');
    console.log('PASS  #59/#49: the screen reloads the list and says so on a CONFLICT; Remove takes off the person confirmed');
    let missed = 0;
    for (const c of CONTROLS) {
      let caught;
      try { caught = (await run(F.plant(template, c.find, c.replace))).length > 0; }
      catch (e) { if (/plant:/.test(e.message)) throw e; caught = true; }
      if (!caught) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) { process.exitCode = 1; return; }
    console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
    console.log('recipients_conflict: ALL PASS');
  } catch (e) {
    console.log('FAIL  ' + (e.stack || e));
    process.exitCode = 1;
  }
})();
