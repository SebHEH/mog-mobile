'use strict';
// GATE: HQ → Stores → Edit store (template/hq/stores.js; schema v40). The
// page's real code against the fake Supabase (fake_supabase.js mirrors v40;
// the SQL itself is pinned in Postgres by supabase/tests/smoke_v40.sql), with
// the page's boxes as plain objects. Checks:
//   - parity: every refusal the fake gives is one the newest schema file's
//     mog.store_edit raises, word for word
//   - the form starts as the store is: for every store its site comes back
//     out of its name, the name shown is its name, nothing counts as changed
//     (and a curly apostrophe reads the same)
//   - Save changes waits for a change and for the site and the code, and
//     says what it will change; editRow trims and capitalises
//   - a save: the name, the code, the address and the test tick in
//     Supabase; the phones' catalog takes the new name; who edited is on the
//     row; the page says what changed and, when stores.json must follow,
//     "Update <slug>" (and the hub for a live store); a refusal is shown in
//     plain words and saves nothing; a warehouse-only sign-in can't edit
//   - an old form sends only what it changed (audit #113); a save whose answer
//     was lost says it may have saved, and the next one still says "Update
//     <slug>" (#116); a BOH | FOH pair that ends or starts is on the card (#114)
// Each has a planted-defect control.
//
// Run bare: node tests/hq_edit_store.test.js
// A passing run ends with "hq_edit_store: ALL PASS".

const vm = require('vm');
const fs = require('fs');
const path = require('path');
const F = require('./fake_apps_script.js');

const REPO = F.REPO;
const SRC = fs.readFileSync(path.join(REPO, 'template/hq/stores.js'), 'utf8').replace(/\r\n/g, '\n');
const FAKE_SRC = fs.readFileSync(path.join(REPO, 'tests/fake_supabase.js'), 'utf8');
// The newest schema file that defines mog.store_edit (v40, v42, v44...).
const SQL = fs.readdirSync(path.join(REPO, 'supabase')).filter(f => /^schema_v\d+\.sql$/.test(f))
  .sort((a, b) => b.replace(/\D/g, '') - a.replace(/\D/g, '')).map(f => fs.readFileSync(path.join(REPO, 'supabase', f), 'utf8'))
  .find(t => t.indexOf('create or replace function mog.store_edit(') >= 0);
const NOW = Date.parse('2026-12-10T15:00:00Z');
const CONCEPTS = { 'roll-play': 'Roll Play', teasnyou: 'Teas’n You', an: 'ĂN', leid: 'Lei’d Poke' };
const LEID_ADDRESS = '8032 Leesburg Pike Ste D, Vienna, VA 22182';
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const unesc = s => String(s).replace(/&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const flush = () => new Promise(r => setImmediate(r));

function loadModule(src) {
  const ctx = { console, Date, Intl, document: { querySelectorAll: () => [] } };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'stores.js' });
  return ctx.HQStores;
}
// The fake from its source text, so a control can plant a defect in it too.
function loadFake(src) {
  const m = { exports: {} };
  const req = p => require(p.indexOf('./') === 0 ? path.join(__dirname, p) : p);
  new Function('require', 'module', 'exports', '__dirname', src)(req, m, m.exports, __dirname);
  return m.exports;
}

// mog.store_edit's refusals, as patterns: % is a value, '' an apostrophe.
function sqlRefusals() {
  const a = SQL.indexOf('create or replace function mog.store_edit(');
  const body = SQL.slice(a, SQL.indexOf('\n$$;', a));
  const out = [];
  const re = /raise exception 'REJECTED: ((?:[^']|'')*)'/g;
  let m;
  while ((m = re.exec(body))) {
    const text = m[1].replace(/''/g, '\'');
    out.push(new RegExp('^REJECTED: ' + text.split('%').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+') + '$'));
  }
  return out;
}

// HQ people, three stores the Sheet way, and Lei'd Poke Tyson BOH (TEST)
// and a second Lei'd test store made in HQ, as the real one was.
function world(Fk) {
  const sb = new Fk.FakeSupabase(NOW);
  const H = sb.hqState();
  H.users.set('Sebastian', { pass: 'correct horse battery', invite: null, inviteExpires: 0, fail: 0, lockedUntil: 0, roles: ['hq', 'warehouse'] });
  H.users.set('Dan', { pass: 'correct horse battery', invite: null, inviteExpires: 0, fail: 0, lockedUntil: 0, roles: ['warehouse'] });
  for (const [slug, loc, concept, pin, side] of [['rpr', 'Roll Play Rosslyn BOH', 'roll-play', '1111', 'BOH'],
                                                 ['tnyt', 'Teas\'n You Tysons BOH', 'teasnyou', '2222', 'BOH'],
                                                 ['tnytf', 'Teas\'n You Tysons FOH', 'teasnyou', '3333', 'FOH']]) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    Object.assign(s, { profile: { timeZone: 'America/New_York', location: loc, abbr: slug.toUpperCase(), concept }, side,
      phoneDirect: true, editorDirect: true, closeDirect: true, pins: { pin, master: '9' + pin },
      tables: { vendors: [], areas: [], items: [], pickRows: [] }, recipients: [],
      state: { cycleDate: '2026-12-10', dayOfWeek: 'Thu', emergencyOverride: false, vendorPicks: {}, todaysLog: [] } });
    sb.editorPublish(s);
  }
  const tok = sb.handle('mog_hq_login', { p_name: 'Sebastian', p_passphrase: 'correct horse battery' }).data.token;
  const wtok = sb.handle('mog_hq_login', { p_name: 'Dan', p_passphrase: 'correct horse battery' }).data.token;
  const make = (slug, site, abbr, pin) => {
    const r = sb.handle('mog_hq_stores', { p_token: tok, p_action: 'create', p_row: { concept: 'leid', side: 'BOH', site, slug, abbr,
      timeZone: 'America/New_York', address: LEID_ADDRESS, pin, gmEmail: '', isTest: true } });
    if (!r.ok) throw new Error('setup ' + slug + ': ' + JSON.stringify(r));
  };
  make('leidtyson', 'Tyson', 'LEIDTYSB', '4646');
  make('leidball', 'Ballston', 'LEIDBALB', '4747');
  return { sb, tok, wtok };
}

// The page: stores.js with index.html's helpers, the boxes as plain objects.
function page(HQS, sb, tok) {
  const els = {};
  const $ = id => els[id] || (els[id] = { id, value: '', textContent: '', innerHTML: '', hidden: false, disabled: false, className: '', checked: false });
  const S = { token: tok, data: null, view: 'stores' };
  const P = { els, $, S };
  const conceptName = k => CONCEPTS[k] || k;
  const plain = s => String(s || '').replace(/[’‘]/g, '\'');
  const hq = {
    S, $, esc, CHEV: '', plural: (n, w) => n + ' ' + w + (n === 1 ? '' : 's'),
    // P.lose: the server takes the save, its answer never comes back.
    rpc: async (fn, params) => {
      const r = JSON.parse(JSON.stringify(sb.handle(fn, JSON.parse(JSON.stringify(params)))));
      if (P.lose && fn === 'mog_hq_stores') { P.lose = false; throw new Error('The server did not answer.'); }
      return r;
    },
    SEARCH: '', storeBy: slug => S.data.stores.concat(S.data.archived).find(s => s.slug === slug),
    storeName: s => (s.location || s.slug) + (s.isTest && !/\(TEST\)\s*$/.test(s.location || '') ? ' (TEST)' : ''),
    shortName: s => { let n = String(s.location || s.slug); const cn = plain(conceptName(s.concept)); if (plain(n).toLowerCase().indexOf(cn.toLowerCase() + ' ') === 0) n = n.slice(cn.length + 1); return n; },
    conceptName, markHtml: () => '',
    load: async () => {
      const r = sb.handle('mog_hq_data', { p_token: S.token });
      if (!r.ok) return false;
      S.data = JSON.parse(JSON.stringify(r.data));
      if (P.v46) delete S.data.schema;
      S.data.archived = S.data.stores.filter(s => s.archivedAt); S.data.stores = S.data.stores.filter(s => !s.archivedAt);   // as index.html's load
      P.ST.render(S.view);
      return true;
    },
    go: v => { S.view = v; P.ST.render(v); },
    signedOut: () => { S.data = null; }
  };
  P.ST = HQS.create(hq);
  P.load = hq.load;
  P.btn = attrs => ({ hasAttribute: a => Object.prototype.hasOwnProperty.call(attrs, a), getAttribute: a => (a in attrs ? attrs[a] : null) });
  P.type = (k, v) => { const t = $('es-' + k); t.value = v; t.getAttribute = a => (a === 'data-es' ? k : null); P.ST.input(t); };
  P.click = async attrs => { P.ST.click(P.btn(attrs)); for (let i = 0; i < 5; i++) await flush(); };
  P.stores = () => unesc(els['v-stores'].innerHTML);
  P.form = () => unesc(els['v-editstore'].innerHTML);
  return P;
}

async function checks(HQS, Fk) {
  const fails = {};
  const fail = (k, m) => { (fails[k] = fails[k] || []).push(m); };
  let w;
  try { w = world(Fk); } catch (e) { fail('fake', e.message); return fails; }
  const { sb, tok, wtok } = w;
  const edit = row => sb.handle('mog_hq_stores', { p_token: tok, p_action: 'edit', p_row: row });

  // ---- Parity: the fake's refusals are mog.store_edit's ----
  const pats = sqlRefusals();
  if (pats.length < 7) fail('parity', 'could not read mog.store_edit\'s refusals (' + pats.length + ')');
  const lt = { slug: 'leidtyson', site: 'Tyson', abbr: 'LEIDTYSB', address: LEID_ADDRESS, isTest: true };
  const bad = [
    Object.assign({}, lt, { slug: 'nosuch' }), Object.assign({}, lt, { site: 'T' }), Object.assign({}, lt, { site: 'Tyson FOH' }),
    Object.assign({}, lt, { site: 'Lei\'d Poke Tyson' }), Object.assign({}, lt, { site: 'Ballston' }),
    Object.assign({}, lt, { abbr: 'L' }), Object.assign({}, lt, { address: 'x'.repeat(201) })
  ];
  for (const row of bad) {
    const r = edit(row);
    if (r.ok) { fail('refuse', 'saved: ' + JSON.stringify(row).slice(0, 80)); continue; }
    if (!pats.some(p => p.test(r.error))) fail('parity', '"' + r.error + '" is not one of mog.store_edit\'s refusals');
  }
  if (sb.stores.get('leidtyson').profile.location !== 'Lei\'d Poke Tyson BOH (TEST)' || sb.stores.get('leidtyson').editedBy) fail('refuse', 'a refusal wrote something');
  const wr = sb.handle('mog_hq_stores', { p_token: wtok, p_action: 'edit', p_row: Object.assign({}, lt, { site: 'Tysons' }) });
  if (wr.ok || wr.error !== 'SESSION_EXPIRED') fail('refuse', 'a warehouse-only sign-in: ' + JSON.stringify(wr).slice(0, 100));

  // ---- The form starts as the store is ----
  const data = sb.handle('mog_hq_data', { p_token: tok }).data;
  for (const st of data.stores) {
    const f = HQS.formFrom(st);
    if (HQS.locationOf(f) !== st.location) fail('form', st.slug + ': the form names it "' + HQS.locationOf(f) + '", not "' + st.location + '"');
    if (HQS.editChanges(f).length) fail('form', st.slug + ': opens with changes ' + HQS.editChanges(f));
  }
  if (HQS.siteOf({ location: 'Lei’d Poke Tyson BOH (TEST)', concept: 'leid', side: 'BOH' }) !== 'Tyson') fail('form', 'a curly apostrophe');
  const f0 = HQS.formFrom(data.stores.find(s => s.slug === 'leidtyson'));
  if (HQS.editMissing(Object.assign({}, f0, { site: ' T ' })) !== 'Type the site.' || HQS.editMissing(Object.assign({}, f0, { abbr: '  ' })) !== 'Type the store code.'
      || HQS.editMissing(f0) !== '') fail('form', 'the empty boxes');
  const row = HQS.editRow(Object.assign({}, f0, { site: '  Tysons   Corner ', abbr: ' leidtysb ', address: '  1 Main St ' }));
  if (JSON.stringify(row) !== JSON.stringify({ slug: 'leidtyson', site: 'Tysons Corner', address: '1 Main St' })) fail('form', 'editRow: ' + JSON.stringify(row));
  if (JSON.stringify(HQS.editRow(f0)) !== '{"slug":"leidtyson"}') fail('form', 'an untouched form sends ' + JSON.stringify(HQS.editRow(f0)));
  const ch = g => HQS.editChanges(Object.assign({}, f0, g)).join(',');
  if (ch({ site: 'Tysons' }) !== 'name' || ch({ abbr: 'LTB' }) !== 'code' || ch({ address: '' }) !== 'address' || ch({ isTest: false }) !== 'name,test') {
    fail('form', 'editChanges: ' + [ch({ site: 'Tysons' }), ch({ abbr: 'LTB' }), ch({ address: '' }), ch({ isTest: false })].join(' | '));
  }

  // ---- The page ----
  const P = page(HQS, sb, tok);
  await P.load();
  if (!/data-st-edit="leidtyson"/.test(P.stores()) || !/data-st-edit="rpr"/.test(P.stores())) fail('page', 'no Edit button on the rows');
  await P.click({ 'data-st-edit': 'leidtyson' });
  if (P.S.view !== 'editstore' || !/value="Tyson"/.test(P.form()) || P.form().indexOf('Lei\'d Poke Tyson BOH (TEST)') < 0) fail('page', 'the form: ' + P.S.view);
  if (!/data-st-edit-save="1"[^>]* disabled>/.test(P.form()) || !/No changes yet\./.test(P.form())) fail('page', 'Save open with nothing changed');
  P.type('site', 'Tysons');
  if (P.els['es-name'].textContent !== 'Lei\'d Poke Tysons BOH (TEST)') fail('page', 'the name: ' + P.els['es-name'].textContent);
  if (P.els['es-save'].disabled || P.els['st-es-status'].textContent !== 'Saves its name.') fail('page', 'the status: ' + P.els['st-es-status'].textContent);

  // A refusal: a name another store has.
  P.type('site', 'Ballston');
  await P.click({ 'data-st-edit-save': '1' });
  if (P.els['st-es-status'].textContent !== 'There\'s already a store called Lei\'d Poke Ballston BOH (TEST).' || P.S.view !== 'editstore'
      || sb.stores.get('leidtyson').profile.location !== 'Lei\'d Poke Tyson BOH (TEST)') fail('refuse', 'a taken name: ' + P.els['st-es-status'].textContent);

  // The save: a new site and live.
  P.type('site', 'Tysons');
  P.ST.change({ id: 'es-test', checked: false });
  if (P.els['es-name'].textContent !== 'Lei\'d Poke Tysons BOH' || !/making it live/.test(P.els['st-es-status'].textContent)) fail('page', 'live: ' + P.els['st-es-status'].textContent);
  await P.click({ 'data-st-edit-save': '1' });
  const s = sb.stores.get('leidtyson');
  if (s.profile.location !== 'Lei\'d Poke Tysons BOH' || s.isTest || s.editedBy !== 'Sebastian' || s.address !== LEID_ADDRESS || s.profile.abbr !== 'LEIDTYSB') {
    fail('save', 'the store: ' + JSON.stringify({ loc: s.profile.location, test: s.isTest, by: s.editedBy, addr: s.address, abbr: s.profile.abbr }));
  }
  if (!s.catalog || s.catalog.location !== 'Lei\'d Poke Tysons BOH') fail('save', 'the phones\' catalog: ' + (s.catalog && s.catalog.location));
  const after = P.stores();
  if (P.S.view !== 'stores' || after.indexOf('Lei\'d Poke Tysons BOH is saved') < 0 || after.indexOf('Name: Lei\'d Poke Tyson BOH (TEST) → Lei\'d Poke Tysons BOH') < 0
      || !/Now a live store/.test(after) || !/The hub and the store's own page show it after the next app update: ask whoever maintains the app\./.test(after)) {
    fail('save', 'the page after: ' + P.S.view + ' ' + after.slice(0, 160));
  }
  if (!/edited [^·<]* by Sebastian/.test(after)) fail('save', 'the row doesn\'t say who edited it');

  // The address alone (a Sheet store): stores.json follows, no name line.
  await P.click({ 'data-st-edit': 'rpr' });
  P.type('address', '1 Rosslyn Way');
  await P.click({ 'data-st-edit-save': '1' });
  const a = P.stores();
  if (sb.stores.get('rpr').address !== '1 Rosslyn Way' || sb.stores.get('rpr').profile.location !== 'Roll Play Rosslyn BOH'
      || !/Delivery address: 1 Rosslyn Way/.test(a) || /Name: /.test(a) || !/Put it on the web/.test(a)) fail('save', 'an address alone: ' + a.slice(0, 160));

  // A store in use can't become a test store (schema v42, audit #106): the
  // page shows why, keeps the form, and the store stays as it was.
  sb.stores.get('rpr').counts.set('2026-12-09', new Map([['Sysco|ITEM-0001', { onHand: 1 }]]));
  await P.click({ 'data-st-edit': 'rpr' });
  P.ST.change({ id: 'es-test', checked: true });
  await P.click({ 'data-st-edit-save': '1' });
  if (sb.stores.get('rpr').isTest || sb.stores.get('rpr').profile.location !== 'Roll Play Rosslyn BOH' || P.S.view !== 'editstore'
      || !/is in use .* can't become a test store/.test(P.els['st-es-status'].textContent)) {
    fail('refuse', 'a store in use to test: ' + P.S.view + ' ' + P.els['st-es-status'].textContent);
  }

  // The code alone: nothing for stores.json.
  await P.click({ 'data-st-edit': 'tnyt' });
  P.type('abbr', 'tnytb');
  await P.click({ 'data-st-edit-save': '1' });
  const c = P.stores();
  if (sb.stores.get('tnyt').profile.abbr !== 'TNYTB' || !/Store code: TNYTB/.test(c) || /Put it on the web/.test(c) || sb.stores.get('tnyt').catalog.abbr !== 'TNYTB') {
    fail('save', 'a code alone: ' + c.slice(0, 160));
  }

  // An old form (audit #113): someone renamed the store, changed its code and
  // took it back to test since this one opened; only the address goes.
  await P.click({ 'data-st-edit': 'leidtyson' });
  if (!edit({ slug: 'leidtyson', site: 'Vienna', abbr: 'LVB', isTest: true }).ok) fail('fake', 'the other save');
  P.type('address', '9 Pike');
  await P.click({ 'data-st-edit-save': '1' });
  if (s.profile.location !== 'Lei\'d Poke Vienna BOH (TEST)' || s.profile.abbr !== 'LVB' || !s.isTest || s.address !== '9 Pike') {
    fail('old form', JSON.stringify({ loc: s.profile.location, abbr: s.profile.abbr, test: s.isTest, addr: s.address }));
  }

  // A lost answer (audit #116): it says it may have saved, Save stays open
  // (typed back too), and the next save still says what's left for the web.
  await P.click({ 'data-st-edit': 'tnytf' });
  P.type('site', 'Tysons Galleria');
  P.lose = true;
  await P.click({ 'data-st-edit-save': '1' });
  if (!/may have saved: press Save changes again/.test(P.els['st-es-status'].textContent) || P.els['es-save'].disabled) fail('lost', 'the status: ' + P.els['st-es-status'].textContent);
  P.type('site', 'Tysons');
  if (P.els['es-save'].disabled) fail('lost', 'typed back, Save is closed though the new name may be saved');
  P.type('site', 'Tysons Galleria');
  await P.click({ 'data-st-edit-save': '1' });
  const l = P.stores();
  if (!/Put it on the web/.test(l) || l.indexOf('Name: Teas\'n You Tysons FOH → Teas\'n You Tysons Galleria FOH') < 0) fail('lost', 'the page after: ' + l.slice(0, 160));

  // The time zone (HQ audit 17): what follows it in words; refused at an hour
  // when it's another date there; an answer lost; not offered before schema v47.
  const rprZone = () => sb.stores.get('rpr').profile.timeZone, was = sb.nowMs;
  const zone = async z => { await P.click({ 'data-st-edit': 'rpr' }); P.ST.change({ id: 'es-tz', value: z, getAttribute: () => null, hasAttribute: () => false }); };
  await zone('America/Chicago');
  if (!/id="es-tz".*The store's day ends at midnight there: the nightly close, the recap and the dates on its phones follow it\./.test(P.form().replace(/\n/g, ' '))) fail('zone', 'what follows it, in words');
  if (P.els['st-es-status'].textContent !== 'Saves its time zone.' || P.els['es-save'].disabled) fail('zone', 'the status: ' + P.els['st-es-status'].textContent);
  sb.nowMs = Date.parse('2026-12-10T05:30:00Z');   // 12:30 AM in New York, 11:30 PM the day before in Chicago
  await P.click({ 'data-st-edit-save': '1' });
  if (rprZone() !== 'America/New_York' || !/another date there right now.*Try again during the day\.$/.test(P.els['st-es-status'].textContent)) fail('zone', 'at another date there: ' + rprZone() + ' ' + P.els['st-es-status'].textContent);
  sb.nowMs = was;
  P.lose = true;
  await P.click({ 'data-st-edit-save': '1' });
  if (!/may have saved/.test(P.els['st-es-status'].textContent)) fail('zone', 'a lost answer: ' + P.els['st-es-status'].textContent);
  await P.click({ 'data-st-edit-save': '1' });
  if (rprZone() !== 'America/Chicago' || !/Time zone: [^<]*Central[^<]*\. Its day ends at midnight there/.test(P.stores()) || /Put it on the web/.test(P.stores())) fail('zone', 'saved: ' + rprZone() + ' ' + P.stores().slice(0, 1200));
  if (sb.stores.get('rpr').catalog.timeZone !== 'America/Chicago') fail('zone', 'the phones\' catalog: ' + sb.stores.get('rpr').catalog.timeZone);
  if (edit({ slug: 'rpr', timeZone: 'Mars/Base' }).ok || !pats.some(p => p.test(edit({ slug: 'rpr', timeZone: 'Mars/Base' }).error))) fail('zone', 'a name that is no time zone');
  P.v46 = true; await P.load(); await P.click({ 'data-st-edit': 'rpr' });
  if (/es-tz/.test(P.form())) fail('zone', 'offered before schema v47');
  P.v46 = false; await P.load();

  // Leaving with something typed (index.html asks before it goes).
  await P.click({ 'data-st-edit': 'rpr' });
  if (P.ST.unsaved()) fail('unsaved', 'asks with nothing typed');
  P.type('address', '7 Left Behind Rd');
  const u = P.ST.unsaved();
  if (!u || u.what !== 'What you changed at Roll Play Rosslyn BOH isn\'t saved.') fail('unsaved', 'no question: ' + JSON.stringify(u));
  else if (!(await u.save()) || sb.stores.get('rpr').address !== '7 Left Behind Rd') fail('unsaved', 'its Save: ' + sb.stores.get('rpr').address);
  await P.click({ 'data-st-edit': 'rpr' }); P.type('address', 'x'); await P.click({ 'data-st-edit-cancel': '1' });
  if (P.S.view !== 'stores' || P.ST.K.edit) fail('unsaved', 'Cancel keeps the form');

  // A pair that starts, then ends (audit #114): the card says so, and a save
  // that leaves the pair alone doesn't.
  const save = async (id, v) => { await P.click({ 'data-st-edit': 'tnytf' }); P.type(id, v); await P.click({ 'data-st-edit-save': '1' }); return P.stores(); };
  let q = await save('site', 'Tysons');
  if (q.indexOf('Now paired with Teas\'n You Tysons BOH: the app has a BOH | FOH switch') < 0 || /No longer paired/.test(q)) fail('pair', 'a pair made: ' + q.slice(0, 300));
  q = await save('address', '2 Main St');
  if (/paired with/i.test(q)) fail('pair', 'a pair left alone: ' + q.slice(0, 300));
  q = await save('site', 'Vienna');
  if (q.indexOf('No longer paired with Teas\'n You Tysons BOH: no BOH | FOH switch, and each PIN opens its own side only.') < 0 || /Now paired/.test(q)) fail('pair', 'a pair ended: ' + q.slice(0, 300));
  return fails;
}

const PLANTS = [
  { name: 'the form keeps "(TEST)" in the site', where: 'page', bites: 'form',
    old: ".replace(/\\s*\\(TEST\\)\\s*$/i, '')", neu: '' },
  { name: 'the save drops the test tick', where: 'page', bites: 'save',
    old: "address: String(f.address || '').trim(), isTest: !!f.isTest, timeZone", neu: "address: String(f.address || '').trim(), isTest: true, timeZone" },
  { name: 'the test tick isn\'t a change', where: 'page', bites: 'form',
    old: "    if ('isTest' in r) out.push('test');", neu: '' },
  { name: 'the save sends the whole form', where: 'page', bites: 'old form',
    old: "if (v[k] !== f.was[k] || (f.sent && k in f.sent)) r[k] = v[k];", neu: 'r[k] = v[k];' },
  { name: 'a lost answer isn\'t remembered', where: 'page', bites: 'lost',
    old: '        if (K.lost) f.sent = Object.assign({}, f.sent, row);', neu: '' },
  { name: 'the card doesn\'t say a pair ended', where: 'page', bites: 'pair', old: "(e.pairWas ? '", neu: "(false ? '" },
  { name: 'the card doesn\'t say a pair started', where: 'page', bites: 'pair', old: '      if (e.pair) rows.push(', neu: '      if (false) rows.push(' },
  { name: 'the fake names the pair every time', where: 'fake', bites: 'pair', old: 'pair !== pairWas ? { pairWas, pair } : {}', neu: '{ pairWas, pair }' },
  { name: 'the fake refuses a site left out', where: 'fake', bites: 'old form',
    old: "(sent('site') ? str('site') : bare)", neu: "str('site')" },
  { name: 'Save opens with nothing changed', where: 'page', bites: 'page',
    old: 'const can = !editMissing(f) && editChanges(f).length > 0 && !K.busy;', neu: 'const can = !editMissing(f) && !K.busy;' },
  { name: 'no Edit button on the rows', where: 'page', bites: 'page',
    old: "<button type=\"button\" class=\"btn small\" data-st-edit=\"' + esc(st.slug) + '\">Edit</button> ", neu: '' },
  { name: 'the card leaves out what is left for the web', where: 'page', bites: 'save',
    old: 'const web = e.web', neu: 'const web = false' },
  { name: 'a refusal is wiped off the screen', where: 'page', bites: 'refuse',
    old: 'editDerived(); if (m) say(\'es\', m.text, m.bad); return;', neu: 'editDerived(); return;' },
  { name: 'the row doesn\'t say who edited', where: 'page', bites: 'save',
    old: "const edited = st.editedBy ? ' · edited ' + when(st.editedAt) + ' by ' + st.editedBy : '';", neu: "const edited = '';" },
  { name: 'the fake keeps the old name', where: 'fake', bites: 'save',
    old: 's.profile.location = loc; s.profile.abbr = abbr;', neu: 's.profile.abbr = abbr;' },
  { name: 'the fake leaves the phones\' catalog as it was', where: 'fake', bites: 'save',
    old: "if (changed.some(c => c === 'name' || c === 'code' || c === 'zone')) this.editorPublish(s);", neu: '' },
  { name: 'the zone isn\'t sent', where: 'page', bites: 'zone', old: "isTest: !!f.isTest, timeZone: f.timeZone };\n    const r", neu: "isTest: !!f.isTest };\n    const r" },
  { name: 'the zone is offered before schema v47', where: 'page', bites: 'zone', old: "(v47() ? '<label class=\"field\">Time zone", neu: "(true ? '<label class=\"field\">Time zone" },
  { name: 'the card says to put a zone on the web', where: 'page', bites: 'zone', old: "k !== 'code' && k !== 'zone'", neu: "k !== 'code'" },
  { name: 'the fake moves a store to another date', where: 'fake', bites: 'zone', old: 'if (day(zone) !== day(zoneWas)) return', neu: 'if (false) return' },
  { name: 'typing is left without a word', where: 'page', bites: 'unsaved', old: "return !f || K.busy || K.loading || !editChanges(f).length ? null", neu: 'return true ? null' },
  { name: 'the fake takes a name another store has', where: 'fake', bites: 'refuse',
    old: "if (Array.from(this.stores.entries()).some(([k, x]) => k !== slug && String(x.profile.location || '').toLowerCase() === loc.toLowerCase())) {",
    neu: 'if (false) {' },
  { name: 'the fake words a refusal its own way', where: 'fake', bites: 'parity',
    old: "return rej('leave BOH or FOH out of the site: the side stays ' + side);", neu: "return rej('leave BOH or FOH out of the site');" }
];

(async function main() {
  let failed = 0;
  const report = (label, fails) => {
    const keys = Object.keys(fails);
    if (!keys.length) { console.log('PASS  ' + label); return; }
    failed++;
    console.log('FAIL  ' + label);
    for (const k of keys) for (const m of fails[k].slice(0, 4)) console.log('      [' + k + '] ' + m);
  };
  report('Edit store: parity with mog.store_edit, the form, Save changes, a save and what the page says, refusals',
         await checks(loadModule(SRC), loadFake(FAKE_SRC)));
  for (const p of PLANTS) {
    const text = p.where === 'page' ? SRC : FAKE_SRC;
    if (text.split(p.old).length !== 2) { failed++; console.log('FAIL  control "' + p.name + '": its text is not in ' + (p.where === 'page' ? 'stores.js' : 'fake_supabase.js') + ' once'); continue; }
    const planted = text.replace(p.old, p.neu);
    let fails;
    try {
      fails = p.where === 'page' ? await checks(loadModule(planted), loadFake(FAKE_SRC)) : await checks(loadModule(SRC), loadFake(planted));
    } catch (e) { failed++; console.log('FAIL  control "' + p.name + '" crashed instead of biting: ' + e.message); continue; }
    if (fails[p.bites]) console.log('PASS  control "' + p.name + '" bites (' + fails[p.bites].length + ' in "' + p.bites + '")');
    else { failed++; console.log('FAIL  control "' + p.name + '" did NOT bite "' + p.bites + '" (' + Object.keys(fails).join(', ') + ')'); }
  }
  console.log(failed ? 'hq_edit_store: ' + failed + ' FAILED' : 'hq_edit_store: ALL PASS');
  process.exit(failed ? 1 : 0);
})();
