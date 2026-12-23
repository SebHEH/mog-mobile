'use strict';
// GATE: a vendor's MarginEdge name (supabase/schema_v29.sql): the Vendors
// page's field (template/editor/Vendors.html), its save through
// template/editor/catalogEdit.js (commitSaveVendor, getVendorsPage), the fake
// Supabase (fake_supabase.js, which mirrors schema v29 and is pinned in
// Postgres by supabase/tests/smoke_v29.sql), and Order history's Invoices
// matching on it. Checks:
//   - saved trimmed through Supabase, the editor's copy equal to Supabase's,
//     labelled in Changes, read back by getVendorsPage ('' when none)
//   - an unchanged save sends nothing, the same name with spaces around it
//     too; clearing it takes it off; 201 characters is refused before
//     anything is sent, and Supabase refuses one sent anyway
//   - the old days-and-cutoff save keeps it; a rename keeps it; a new vendor
//     saves with it
//   - a change worked out before someone else saved a name is a CONFLICT, in
//     the editor and in Supabase
//   - the phones' catalog never carries it
//   - Invoices: an order takes an invoice under its vendor's MarginEdge name,
//     at that store only (BOH's name never counts at FOH)
//   - the Vendors page (its own functions, lifted with slices()): the field
//     sits between Name and Delivery days, in English and Spanish, filled from
//     the vendor; its value rides in the save, trimmed
// Each has a planted-defect control.
//
// Run bare: node tests/vendor_me_name.test.js
// A passing run ends with "vendor_me_name: ALL PASS".

const path = require('path');
const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const SRC = file => F.source(null, file);
const CE_FILE = 'template/editor/catalogEdit.js', FAKE_FILE = 'tests/fake_supabase.js', PAGE_FILE = 'template/editor/Vendors.html';
const PIN = '4321';
const NOW = Date.UTC(2026, 10, 8, 15);   // 2026-11-08
const BALDOR = 'Baldor Specialty Foods Inc.';
const clone = x => JSON.parse(JSON.stringify(x));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const show = x => (typeof x === 'string' ? x : JSON.stringify(x === undefined ? null : x)).slice(0, 200);

function loadCE(text) {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(text, ctx, { filename: CE_FILE });
  return ctx.CatalogEdit;
}
// The fake from its source text, so a control can plant a defect in it too.
function loadFake(src) {
  const m = { exports: {} };
  const req = p => require(p.indexOf('./') === 0 ? path.join(__dirname, p) : p);
  new Function('require', 'module', 'exports', '__dirname', src)(req, m, m.exports, __dirname);
  return m.exports;
}

function tables() {
  return {
    vendors: [{ name: 'Baldor', mults: [1, 1, 1, 1, 1, 0, 0], cutoff: '10:00' },
              { name: 'Sysco', mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }],
    areas: [{ name: 'Walk-in', ord: 10 }],
    items: [{ id: 'ITEM-0001', name: 'Lettuce', primaryVendor: 'Baldor', pack: 'CS', par: 1, active: true, useMult: true,
              notes: '', sku: '', category: '', eligible: ['Baldor'], seq: 1 }],
    pickRows: [{ vendor: 'Baldor', id: 'ITEM-0001', area: 'Walk-in', shelfOrder: 10, seq: 1 }]
  };
}

// BOH and FOH at one MarginEdge location, each with a Baldor and an order from
// it on 11-02; MarginEdge has two invoices from "Baldor Specialty Foods Inc."
// dated 11-03 (smoke_v29's data).
function makeServer(Fk) {
  const sb = new Fk.FakeSupabase(NOW);
  for (const slug of ['zzme', 'zzmef']) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    s.pins = { pin: PIN };
    s.editorDirect = true;
    s.phoneDirect = true;
    s.profile = { timeZone: 'America/New_York', location: 'ZZ ME', abbr: 'ZZME', concept: 'roll-play' };
    s.tables = Fk.checkCatalogTables(tables());
    s.version = 1;
    s.catalog = Fk.catalogFromTables(s);
    s.state = { cycleDate: '2026-11-07', dayOfWeek: 'Sat', emergencyOverride: false, vendorPicks: {}, todaysLog: [] };
    s.log.push({ cycleDate: '2026-11-02', seq: 1, vendor: 'Baldor', id: 'ITEM-0001', name: 'Lettuce', pack: 'CS', area: '',
                 onHandPrev: null, qty: 1, loggedAt: null });
  }
  sb.meLink(9000039, 'zzme'); sb.meLink(9000039, 'zzmef');
  const inv = id => ({ orderId: id, vendorName: BALDOR, vendorId: '1', invoiceNumber: id, invoiceDate: '2026-11-03',
                       createdDate: '2026-11-04', status: 'CLOSED', orderTotal: '10' });
  const r = sb.handle('mog_invoices_put', { p_key: sb.meNewKey(), p_unit: 9000039, p_unit_name: 'ZZ ME', p_invoices: [inv('ME-1'), inv('ME-2')] });
  if (!r.ok) throw new Error('mog_invoices_put: ' + JSON.stringify(r));
  return sb;
}

// An editor at one store: its own copy of the tables, saving the way host.js callTool does.
function editor(CE, sb, slug) {
  const login = sb.handle('mog_editor_login', { p_slug: slug, p_pin: PIN });
  const ed = { token: login.data.token, tables: login.data.tables };
  ed.call = (fn, args) => {
    const out = CE.call(ed.tables, fn, args);
    if (!out.ops || !out.ops.length) return { out, r: null };
    const r = sb.handle('mog_editor_apply', { p_token: ed.token, p_label: out.label, p_by: 'Gate', p_ops: out.ops });
    if (r.ok) ed.tables = CE.applyOps(ed.tables, out.ops);
    return { out, r };
  };
  ed.server = () => sb.handle('mog_editor_get', { p_token: ed.token }).data.tables;
  return ed;
}

// Part 1: the save, Supabase and Invoices.
function saveProblems(CE, Fk) {
  const out = [];
  const bad = (what, detail) => { if (out.length < 30) out.push(what + (detail !== undefined ? ': ' + show(detail) : '')); };
  const refused = fn => { try { fn(); return ''; } catch (e) { return e.message; } };
  const sb = makeServer(Fk);
  const ed = editor(CE, sb, 'zzme'), edF = editor(CE, sb, 'zzmef');
  const stale = editor(CE, sb, 'zzme');   // read before the name is saved
  const az = t => Object.assign(clone(t), { vendors: clone(t.vendors).sort((x, y) => x.name.localeCompare(y.name)) });
  const inStep = (e, what) => { if (!same(az(e.tables), e.server())) bad(what + ': the editor\'s copy differs from Supabase', [az(e.tables).vendors, e.server().vendors]); };
  const vendorOf = (e, name) => e.server().vendors.find(v => v.name === name) || null;
  const matched = (r, day, vendor) => { const o = ((r && r.data && r.data.orders) || []).find(x => x.date === day && x.vendor === vendor); return o ? (o.invoice ? o.invoice.number : null) : undefined; };
  const invoices = e => sb.handle('mog_invoices', { p_token: e.token, p_from: '2026-11-01', p_to: '2026-11-07' });
  const edit = (name, extra) => Object.assign({ mode: 'edit', name: name, mults: [1, 1, 1, 1, 1, 0, 0], cutoff: '10:00', meName: '', contact: {} }, extra);
  // A step that throws (its vendor missing after an earlier failure) is reported after what was found first.
  try { saveSteps(); } catch (e) { bad('the save checks stopped', e.message); }
  return out;

  function saveSteps() {
  // ---- Before any name ----
  let page = CE.call(ed.tables, 'getVendorsPage', []).result;
  if ((page.find(v => v.name === 'Baldor') || {}).meName !== '') bad('getVendorsPage: no MarginEdge name reads as ""', page);
  if (ed.server().vendors.some(v => 'meName' in v)) bad('a vendor carries meName before any is saved', ed.server().vendors);
  let r = invoices(ed);
  if (!(r.ok && r.data.expected === 1 && r.data.scanned === 0 && matched(r, '2026-11-02', 'Baldor') === null)) bad('Invoices before a name', r.data || r);

  // ---- Saving one ----
  const save = ed.call('commitSaveVendor', [edit('Baldor', { meName: '  ' + BALDOR + ' ' })]);
  if (!save.r || !save.r.ok) bad('save', save.r);
  else {
    inStep(ed, 'save');
    if ((vendorOf(ed, 'Baldor') || {}).meName !== BALDOR) bad('save: stored trimmed', vendorOf(ed, 'Baldor'));
    if (save.out.ops.length !== 1 || save.out.ops[0].t !== 'vendors') bad('save: one vendor change', save.out.ops);
    if (save.out.label !== 'Updated vendor "Baldor": MarginEdge name none → "' + BALDOR + '"') bad('save: the label in Changes', save.out.label);
  }
  page = CE.call(ed.tables, 'getVendorsPage', []).result;
  if ((page.find(v => v.name === 'Baldor') || {}).meName !== BALDOR) bad('getVendorsPage: the name read back', page);
  if (ed.call('commitSaveVendor', [edit('Baldor', { meName: BALDOR })]).out.ops.length) bad('an unchanged save sends a change');
  if (ed.call('commitSaveVendor', [edit('Baldor', { meName: '   ' + BALDOR + '  ' })]).out.ops.length) bad('the same name with spaces around it sends a change');

  // ---- A change worked out before the name was saved ----
  const st = stale.call('commitSaveVendor', [edit('Baldor', { mults: [2, 1, 1, 1, 1, 0, 0] })]);
  if (!st.r || st.r.error !== 'CONFLICT') bad('Supabase takes a change worked out before the name was saved (no CONFLICT)', st.r);
  if ((vendorOf(ed, 'Baldor') || {}).meName !== BALDOR) bad('the stale change wiped the name', vendorOf(ed, 'Baldor'));
  if (!/^CONFLICT/.test(refused(() => CE.applyOps(ed.tables, st.out.ops)))) bad('the editor applies a change worked out before the name was saved (no CONFLICT)');

  // ---- Invoices ----
  r = invoices(ed);
  if (!(r.ok && r.data.scanned === 1 && matched(r, '2026-11-02', 'Baldor') === 'ME-1')) bad('Invoices: the order takes the invoice under its MarginEdge name', r.data || r);
  r = invoices(edF);
  if (!(r.ok && r.data.scanned === 0 && matched(r, '2026-11-02', 'Baldor') === null)) bad('Invoices: BOH\'s MarginEdge name counts at FOH', r.data || r);
  const fsave = edF.call('commitSaveVendor', [edit('Baldor', { meName: 'BALDOR SPECIALTY FOODS, INC' })]);
  r = invoices(edF);
  if (!(fsave.r && fsave.r.ok && r.data.scanned === 1 && matched(r, '2026-11-02', 'Baldor') === 'ME-2')) bad('Invoices: FOH with its own name takes the other invoice', r.data || fsave.r);

  // ---- The old days-and-cutoff save, a rename, clearing it ----
  const old = ed.call('commitUpdateVendorMultsAndCutoff', ['Baldor', [1, 1, 1, 1, 1, 1, 0], '10:00']);
  if (!old.r || !old.r.ok || (vendorOf(ed, 'Baldor') || {}).meName !== BALDOR) bad('the days-and-cutoff save drops the MarginEdge name', old.r || vendorOf(ed, 'Baldor'));
  const ren = ed.call('commitSaveVendor', [edit('Baldor', { newName: 'Baldor Foods', mults: [1, 1, 1, 1, 1, 1, 0], meName: BALDOR })]);
  if (!ren.r || !ren.r.ok || (vendorOf(ed, 'Baldor Foods') || {}).meName !== BALDOR) bad('a rename drops the MarginEdge name', ren.r || vendorOf(ed, 'Baldor Foods'));
  else inStep(ed, 'rename');
  const clr = ed.call('commitSaveVendor', [edit('Baldor Foods', { mults: [1, 1, 1, 1, 1, 1, 0], meName: '  ' })]);
  if (!clr.r || !clr.r.ok || 'meName' in (vendorOf(ed, 'Baldor Foods') || {})) bad('clearing the MarginEdge name leaves it', clr.r || vendorOf(ed, 'Baldor Foods'));
  else inStep(ed, 'clear');
  if (clr.out.label !== 'Updated vendor "Baldor Foods": MarginEdge name "' + BALDOR + '" → none') bad('clearing: the label in Changes', clr.out.label);

  // ---- Too long; a new vendor with one ----
  const long = refused(() => CE.call(ed.tables, 'commitSaveVendor', [edit('Sysco', { mults: [1, 1, 1, 1, 1, 1, 1], cutoff: '', meName: 'x'.repeat(201) })]));
  if (long !== 'MarginEdge name: 200 characters at most.') bad('201 characters is not refused before anything is sent', long);
  const cur = ed.tables.vendors.find(v => v.name === 'Sysco');
  const raw = sb.handle('mog_editor_apply', { p_token: ed.token, p_label: 'Gate', p_by: 'Gate',
    p_ops: [{ t: 'vendors', before: cur, after: Object.assign({}, cur, { meName: 'x'.repeat(201) }) }] });
  if (!/^REJECTED/.test(raw.error || '') || 'meName' in (vendorOf(ed, 'Sysco') || {})) bad('Supabase takes a 201-character MarginEdge name', raw);
  const add = ed.call('commitSaveVendor', [{ mode: 'add', name: 'Depot', mults: [0, 0, 0, 0, 0, 0, 0], cutoff: '', meName: ' Restaurant Depot LLC ', contact: {} }]);
  if (!add.r || !add.r.ok || (vendorOf(ed, 'Depot') || {}).meName !== 'Restaurant Depot LLC') bad('a new vendor with a MarginEdge name', add.r || vendorOf(ed, 'Depot'));
  if (add.out.label !== 'Added vendor "Depot" with its MarginEdge name') bad('add: the label in Changes', add.out.label);

  // ---- Phones never get it ----
  const catalog = JSON.stringify(sb.stores.get('zzme').catalog || {});
  if (/meName|Restaurant Depot LLC/.test(catalog)) bad('the phones\' catalog carries a MarginEdge name');
  }
}

// Part 2: the Vendors page's own panel and save, in English and Spanish.
async function pageProblems(pageSrc, CE) {
  const out = [];
  let code;
  try {
    code = slices(pageSrc, ['T', 'esc', 'plural', 'icon', 'byName', 'draftFrom', 'emptyDraft', 'markDirty', 'setDraft', 'renderPanel', 'save']);
  } catch (e) { return ['page: its functions could not be lifted: ' + e.message]; }
  for (const es of [false, true]) {
    const els = { 'vd-panel': { innerHTML: '', hidden: true } };
    const calls = [], said = [];
    const ctx = {
      ES: es, console, Promise,
      DAY: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      DAY3: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], ICON: { close: '' }, CONTACT: [],
      document: { getElementById: id => els[id] || null, querySelector: () => null, querySelectorAll: () => [] },
      mgeSetLeaveGuard_: () => {}, mgeGuard3_: () => {}, guard: p => p(),
      daysFromMults: CE.daysFromMults, explainHtml: () => '',
      renderTable: () => {}, setStatus: t => said.push(t), toast: () => {}, errText: e => String(e), reload: () => Promise.resolve(),
      call: (fn, payload) => { calls.push([fn, JSON.parse(JSON.stringify(payload))]); return Promise.resolve({ name: payload.newName || payload.name, mode: payload.mode }); }
    };
    vm.createContext(ctx);
    try { vm.runInContext(code, ctx, { filename: PAGE_FILE }); } catch (e) { return ['page: its functions did not run: ' + e.message]; }
    const lang = es ? 'es' : 'en';
    ctx.S = { vendors: [{ name: 'Baldor', mults: [1, 1, 1, 1, 1, 0, 0], cutoffTime: '10:00', meName: BALDOR, contact: {}, itemCount: 1, backupCount: 0 }],
              loaded: true, panel: { mode: 'edit', name: 'Baldor' }, draft: null, base: '', dirty: false, busy: false, adv: false };
    vm.runInContext('setDraft(draftFrom(S.vendors[0])); renderPanel();', ctx);
    const html = els['vd-panel'].innerHTML;
    const iName = html.indexOf('id="pn-name"'), iMe = html.indexOf('id="pn-mename"'), iDays = html.indexOf('data-day="0"');
    if (!(iName >= 0 && iMe > iName && iDays > iMe)) out.push('page (' + lang + '): the MarginEdge name field is not between Name and Delivery days');
    const input = (html.match(/<input[^>]*id="pn-mename"[^>]*>/) || [''])[0];
    if (input.indexOf('value="' + BALDOR + '"') < 0) out.push('page (' + lang + '): the field doesn\'t show the vendor\'s MarginEdge name: ' + input);
    const label = es ? 'Nombre en MarginEdge' : 'MarginEdge name';
    if (html.lastIndexOf(label, iMe) < iName) out.push('page (' + lang + '): the field isn\'t labelled "' + label + '"');
    ctx.S.draft.meName = '  Baldor Foods Inc ';
    await vm.runInContext('save()', ctx);
    const last = calls[calls.length - 1];
    if (!last || last[0] !== 'commitSaveVendor' || last[1].meName !== 'Baldor Foods Inc') out.push('page (' + lang + '): the save doesn\'t carry the MarginEdge name, trimmed: ' + show(last));
    // A name another vendor has: refused here, in the page's language (audit #70); its own name isn't.
    ctx.S.vendors.push({ name: 'Sysco' });
    const sent = calls.length;
    for (const panel of [{ mode: 'add' }, { mode: 'edit', name: 'Baldor' }]) {
      ctx.S.panel = panel; ctx.S.draft.name = ' sysco ';
      await vm.runInContext('save()', ctx);
      if (calls.length !== sent || said[said.length - 1] !== (es ? 'Ya hay un proveedor llamado "Sysco".' : 'There is already a vendor called "Sysco".')) {
        out.push('page (' + lang + '): ' + panel.mode + ' with a taken name: ' + (calls.length !== sent ? 'sent' : said[said.length - 1]));
      }
    }
    ctx.S.panel = { mode: 'edit', name: 'Baldor' }; ctx.S.draft.name = 'BALDOR';
    await vm.runInContext('save()', ctx);
    if (calls.length !== sent + 1) out.push('page (' + lang + '): a vendor\'s own name in another case was refused');
    if (vm.runInContext('emptyDraft().meName', ctx) !== '') out.push('page (' + lang + '): a new vendor\'s draft has no empty MarginEdge name');
  }
  if (!/else if \(t\.id === 'pn-mename'\) d\.meName = t\.value;/.test(pageSrc)) out.push('page: typing in the field doesn\'t change the draft');
  return out;
}

async function problems(srcOf) {
  let CE, Fk;
  try { CE = loadCE(srcOf(CE_FILE)); } catch (e) { return ['catalogEdit.js did not load: ' + e.message]; }
  try { Fk = loadFake(srcOf(FAKE_FILE)); } catch (e) { return ['the fake did not load: ' + e.message]; }
  let one;
  try { one = saveProblems(CE, Fk); } catch (e) { return ['the save checks crashed: ' + e.message]; }
  if (one.length) return one;
  return pageProblems(srcOf(PAGE_FILE), CE);
}

const CONTROLS = [
  { name: 'the editor doesn\'t compare the MarginEdge name', file: CE_FILE,
    find: "    vendors:  ['mults', 'cutoff', 'contact', 'meName'],", replace: "    vendors:  ['mults', 'cutoff', 'contact']," },
  { name: 'the save drops the MarginEdge name', file: CE_FILE,
    find: '    if (meName) v.meName = meName; else delete v.meName;', replace: '    delete v.meName;' },
  { name: 'the MarginEdge name kept untrimmed', file: CE_FILE,
    find: '  function cleanMeName(s) {\n    const v = s_(s);', replace: "  function cleanMeName(s) {\n    const v = String(s || '');" },
  { name: 'no length limit in the editor', file: CE_FILE,
    find: "    if (v.length > 200) throw new Error('MarginEdge name: 200 characters at most.');\n", replace: '' },
  { name: 'Changes don\'t say the MarginEdge name changed', file: CE_FILE,
    find: "        parts.push('MarginEdge name ' + (before.meName ? '\"' + before.meName + '\"' : 'none') + ' → ' + (after.meName ? '\"' + after.meName + '\"' : 'none'));\n",
    replace: '' },
  { name: 'getVendorsPage leaves the MarginEdge name out', file: CE_FILE,
    find: "               meName: v.meName || '', contact: v.contact ? clone(v.contact) : {},", replace: '               contact: v.contact ? clone(v.contact) : {},' },
  { name: 'the fake doesn\'t compare the MarginEdge name', file: FAKE_FILE,
    find: "vendors: ['mults', 'cutoff', 'contact', 'meName']", replace: "vendors: ['mults', 'cutoff', 'contact']" },
  { name: 'the fake doesn\'t keep the MarginEdge name', file: FAKE_FILE,
    find: '    if (meName) v.meName = meName;\n', replace: '' },
  { name: 'the fake has no length limit', file: FAKE_FILE,
    find: "  if (v.length > 200) throw new Error('MarginEdge name is longer than 200 characters');\n", replace: '' },
  { name: 'Invoices ignore the MarginEdge name', file: FAKE_FILE,
    find: 'o.mkey ? [o.mkey] : []', replace: '[]' },
  { name: 'Invoices take the MarginEdge name from any store at the location', file: FAKE_FILE,
    find: '      const sv = ((st.tables && st.tables.vendors) || []).find(v => v.name === r.vendor);',
    replace: '      const sv = [...slugs].map(x => this.stores.get(x)).map(x => ((x && x.tables && x.tables.vendors) || []).find(v => v.name === r.vendor && v.meName)).find(Boolean);' },
  { name: 'the page\'s save leaves the MarginEdge name out', file: PAGE_FILE,
    find: "                      meName: String(d.meName || '').trim(), contact: contact };", replace: '                      contact: contact };' },
  { name: 'the page doesn\'t fill the field from the vendor', file: PAGE_FILE,
    find: "return { name: v.name, meName: v.meName || '', mults: mults,", replace: "return { name: v.name, meName: '', mults: mults," },
  { name: 'a vendor name already taken goes to the server', file: PAGE_FILE,
    find: '      if (taken) {\n', replace: '      if (false) {\n' },
  { name: 'typing in the field doesn\'t change the draft', file: PAGE_FILE,
    find: "        else if (t.id === 'pn-mename') d.meName = t.value;\n", replace: '' }
];

(async () => {
  let failed = 0;
  const main = await problems(SRC);
  if (main.length) { failed++; console.log('FAIL  ' + main.join('\n      ')); }
  else console.log('PASS  vendor MarginEdge name: saved trimmed through Supabase, labelled, read back, cleared, kept by the days save and a rename, ' +
                   'CONFLICT, refusals, never on phones; Invoices match on it at its own store; the page\'s field and save in English and Spanish');
  for (const c of CONTROLS) {
    let res;
    try {
      const planted = F.plant(SRC(c.file), c.find, c.replace);
      res = await problems(f => (f === c.file ? planted : SRC(f)));
    } catch (e) { failed++; console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`); continue; }
    if (res.length) console.log(`PASS  control "${c.name}" bites (${res[0].slice(0, 110)})`);
    else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite`); }
  }
  console.log(failed ? `vendor_me_name: ${failed} FAILED` : 'vendor_me_name: ALL PASS');
  process.exit(failed ? 1 : 0);
})();
