'use strict';
// GATE: HQ → Stores (template/hq/stores.js; schema v26, Sheet retirement
// step 4). The page's real code against the fake Supabase (fake_supabase.js
// mirrors v26; the SQL itself is pinned in Postgres by
// supabase/tests/smoke_v26.sql), with the page's boxes as plain objects.
// Checks:
//   - parity: the page's concept names and reserved web addresses are
//     schema_v26.sql's (mog.concept_name, mog.store_create)
//   - the form: the name it shows is the name the store gets, for every
//     concept, side and test tick; the web address and store code it
//     suggests pass the SQL's rules, follow the site, the concept and the
//     side, and stop following once typed over; Create waits for every box
//     and for the two PINs to agree
//   - Create: one save makes the store (phones, Manage, nightly close on;
//     today's cycle; the GM recipient; test stores off the hub list), the
//     page says what's next, its PIN signs in; a refusal
//     is shown in plain words and saves nothing; a sign-in that ran out
//     goes back to the sign-in screen
//   - Change PIN: the two boxes must agree; the new PIN works, the old one
//     doesn't, the store's sign-ins end, the row says who set it
//   - the manager PIN: set once for every store, then a new store has it
//     too; it can't be a store's PIN; a Sheet's PIN push is refused
//     (PINS_IN_HQ) once Supabase closes the store
//   - the page before v26 (no managerPin in HQ's data) says so and offers
//     nothing
//   - build.py: a store with no /exec address builds with an empty one and
//     needs "editor": "supabase"; "test": true is built but left off the hub
//   - Delete (schema v39): only a test store's row has it; before v39 runs
//     it says so; a Happy Supply
//     place held there is refused before anything is typed; the preview says
//     what goes; the button waits for the web address; the store goes, the
//     page says what's left, and New store refuses the address after;
//     the page's words and the fake's counts cover schema_v39.sql's
//     mog.store_rows, and the fake's refusals are the SQL's, word for word
//   - one save at a time (audit #136): until its answer is in and HQ has read
//     the stores again no panel opens or closes, so a refusal stays under its
//     own store; Edit store and New store, left while they save, don't pull
//     anyone back, and the Stores page says what came of it. Delete's first
//     step only reads: nothing waits for it, and what comes of it stays in its
//     own panel
// Each has a planted-defect control.
//
// Run bare: node tests/hq_stores.test.js
// A passing run ends with "hq_stores: ALL PASS".

const vm = require('vm');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const F = require('./fake_apps_script.js');
const { FakeSupabase } = require('./fake_supabase.js');

const REPO = F.REPO;
const SRC = fs.readFileSync(path.join(REPO, 'template/hq/stores.js'), 'utf8').replace(/\r\n/g, '\n');
const SQL = fs.readFileSync(path.join(REPO, 'supabase/schema_v26.sql'), 'utf8');
const SQL39 = fs.readFileSync(path.join(REPO, 'supabase/schema_v39.sql'), 'utf8');
const FAKE = fs.readFileSync(path.join(__dirname, 'fake_supabase.js'), 'utf8');
// mog.store_rows' counts the page leaves unsaid (every store has them, or
// they're part of another one).
const UNSAID = ['catalog', 'cycle', 'presence', 'pickRows', 'unscannedTo'];
const PY = process.env.PYTHON || 'python';
const NOW = Date.parse('2026-11-16T15:00:00Z');
const CONCEPTS = { 'roll-play': 'Roll Play', teasnyou: 'Teas’n You', an: 'ĂN', leid: 'Lei’d Poke' };
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const flush = () => new Promise(r => setImmediate(r));

function loadModule(src) {
  const ctx = { console, Date, Intl, document: { querySelectorAll: () => [] } };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'stores.js' });
  ctx.HQStores.testDoc = ctx.document;
  return ctx.HQStores;
}

// The SQL's rules, read out of schema_v26.sql.
function sqlNames() {
  const body = SQL.slice(SQL.indexOf('create or replace function mog.concept_name'));
  const out = {};
  const re = /when '([a-z-]+)'\s+then '((?:[^']|'')*)'/g;
  let m;
  const end = body.indexOf('$$;');
  while ((m = re.exec(body.slice(0, end)))) out[m[1]] = m[2].replace(/''/g, "'");
  return out;
}
// mog.store_rows' keys, read out of schema_v39.sql.
function sqlRowKeys() {
  const body = SQL39.slice(SQL39.indexOf('create or replace function mog.store_rows('));
  const out = [];
  const re = /'([A-Za-z]+)',\s+\(select count\(\*\) from mog\.[a-z_]+ x where x\.slug = p_slug\)/g;
  let m;
  const end = body.indexOf('$$;');
  while ((m = re.exec(body.slice(0, end)))) out.push(m[1]);
  return out;
}
function sqlReserved() {
  const m = /if v_slug in \(([^)]*)\) then/.exec(SQL39);
  return m ? m[1].split(',').map(s => s.trim().replace(/^'|'$/g, '')) : [];
}

// A fake Supabase with an HQ person signed in and two stores the Sheet way.
function world() {
  const sb = new FakeSupabase(NOW);
  const H = sb.hqState();
  H.users.set('Sebastian', { pass: 'correct horse battery', invite: null, inviteExpires: 0, fail: 0, lockedUntil: 0, roles: ['hq', 'warehouse'] });
  H.users.set('Dan', { pass: 'correct horse battery', invite: null, inviteExpires: 0, fail: 0, lockedUntil: 0, roles: ['warehouse'] });
  for (const [slug, loc, concept, pin, side] of [['rpr', 'Roll Play Rosslyn BOH', 'roll-play', '1111', 'BOH'], ['tnyt', 'Teas\'n You Tysons BOH', 'teasnyou', '2222', 'BOH']]) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    Object.assign(s, { profile: { timeZone: 'America/New_York', location: loc, abbr: slug.toUpperCase(), concept }, side,
      phoneDirect: true, editorDirect: true, closeDirect: true, pins: { pin, master: '9' + pin },
      tables: { vendors: [], areas: [], items: [], pickRows: [] }, recipients: [],
      state: { cycleDate: '2026-11-16', dayOfWeek: 'Mon', emergencyOverride: false, vendorPicks: {}, todaysLog: [] } });
    sb.editorPublish(s);
  }
  const tok = sb.handle('mog_hq_login', { p_name: 'Sebastian', p_passphrase: 'correct horse battery' }).data.token;
  const wtok = sb.handle('mog_hq_login', { p_name: 'Dan', p_passphrase: 'correct horse battery' }).data.token;
  return { sb, tok, wtok };
}

// The page: stores.js with index.html's helpers, the boxes as plain objects.
function page(HQS, sb, tok) {
  const els = {};
  const $ = id => els[id] || (els[id] = { id, value: '', textContent: '', innerHTML: '', hidden: false, disabled: false, className: '', checked: false });
  const S = { token: tok, data: null, view: 'stores' };
  const P = { els, $, S, signedOut: null, calls: [], hold: null, lose: false };
  // P.hold = []: each answer waits there for P.answer(); P.lose: the next one in is lost.
  const wait = async () => {
    if (P.hold) await new Promise(r => P.hold.push(r));
    if (P.lose) { P.lose = false; throw new Error('Failed to fetch'); }
  };
  const conceptName = k => CONCEPTS[k] || k;
  const plain = s => String(s || '').replace(/[’‘]/g, "'");
  const hq = {
    S, $, esc, CHEV: '', plural: (n, w) => n + ' ' + w + (n === 1 ? '' : 's'),
    rpc: async (fn, params) => { P.calls.push(fn); const r = JSON.parse(JSON.stringify(sb.handle(fn, JSON.parse(JSON.stringify(params))))); await wait(); return r; },
    SEARCH: '', storeBy: slug => S.data.stores.concat(S.data.archived).find(s => s.slug === slug),
    storeName: s => (s.location || s.slug) + (s.isTest && !/\(TEST\)\s*$/.test(s.location || '') ? ' (TEST)' : ''),
    shortName: s => { let n = String(s.location || s.slug); const cn = plain(conceptName(s.concept)); if (plain(n).toLowerCase().indexOf(cn.toLowerCase() + ' ') === 0) n = n.slice(cn.length + 1); return n; },
    conceptName, markHtml: () => '',
    load: async () => {
      const r = sb.handle('mog_hq_data', { p_token: S.token });
      await wait();
      if (!r.ok) return false;
      S.data = JSON.parse(JSON.stringify(r.data));
      if (P.v46) delete S.data.schema;
      S.data.archived = S.data.stores.filter(s => s.archivedAt); S.data.stores = S.data.stores.filter(s => !s.archivedAt);   // as index.html's load
      P.ST.render(S.view);
      return true;
    },
    go: v => { S.view = v; P.ST.render(v); },
    signedOut: msg => { P.signedOut = msg; S.data = null; }
  };
  P.ST = HQS.create(hq);
  P.HQDOC = HQS.testDoc;
  P.load = hq.load;
  P.go = hq.go;
  P.btn = attrs => ({ hasAttribute: a => Object.prototype.hasOwnProperty.call(attrs, a), getAttribute: a => (a in attrs ? attrs[a] : null) });
  P.type = (k, v) => { const t = $('ns-' + k); t.value = v; t.getAttribute = a => (a === 'data-ns' ? k : null); P.ST.input(t); };
  P.click = async attrs => { P.ST.click(P.btn(attrs)); for (let i = 0; i < 5; i++) await flush(); };
  P.answer = async () => { P.hold.shift()(); for (let i = 0; i < 5; i++) await flush(); };
  return P;
}

async function checks(HQS, label) {
  const fails = {};
  const fail = (k, m) => { (fails[k] = fails[k] || []).push(m); };

  // ---- Parity with the SQL ----
  const names = sqlNames();
  if (JSON.stringify(Object.keys(names).sort()) !== JSON.stringify(Object.keys(HQS.NAMES).sort())) fail('parity', 'concepts ' + Object.keys(names) + ' vs ' + Object.keys(HQS.NAMES));
  for (const k of Object.keys(names)) if (HQS.NAMES[k] !== names[k]) fail('parity', k + ': "' + HQS.NAMES[k] + '" vs the SQL\'s "' + names[k] + '"');
  if (!sqlReserved().length || Object.keys(names).length !== 4) fail('parity', 'could not read the SQL\'s rules');
  const keys = sqlRowKeys();
  const said = HQS.ROW_WORDS.map(w => w[0]);
  if (keys.length !== 24) fail('parity', 'could not read mog.store_rows (' + keys.length + ' keys)');
  if (JSON.stringify(keys.filter(k => UNSAID.indexOf(k) < 0).sort()) !== JSON.stringify(said.slice().sort())) fail('parity', 'the page says ' + said + ', the SQL counts ' + keys);
  {
    const sb = new FakeSupabase(NOW);
    sb.provision('zzrows');
    if (JSON.stringify(Object.keys(sb.storeRows('zzrows')).sort()) !== JSON.stringify(keys.slice().sort())) fail('parity', 'the fake counts ' + Object.keys(sb.storeRows('zzrows')));
  }
  for (const m of ['is a real store: only a test store can be deleted', ': move it to another store first',
                   'belonged to a deleted store: pick another (phones may still hold its counts)', 'there\'\'s no store ']) {
    const fk = m.replace(/''/g, "\\'");
    if (SQL39.indexOf(m) < 0 || FAKE.indexOf(fk) < 0) fail('parity', 'the refusal "' + m + '" is not in both the SQL and the fake');
  }
  {
    const sm = HQS.rowsSummary({ items: 2, vendors: 1, counts: 0, people: 1, whOrders: 3, catalog: 1, cycle: 1 });
    if (JSON.stringify(sm) !== JSON.stringify(['2 items', '1 vendor', '1 person', '3 Happy Supply orders'])) fail('parity', 'the summary: ' + JSON.stringify(sm));
    if (!HQS.confirmOk(' RPHQTEST ', 'rphqtest') || HQS.confirmOk('rphq', 'rphqtest') || HQS.confirmOk('', '')) fail('delete', 'the typed address');
  }

  // ---- The form's suggestions and name ----
  const sites = ['Ballston', 'HQ Test', 'Union Market 2', 'St. Elmo\'s', 'A very long site name here', 'Ño Sé'];
  for (const concept of HQS.ORDER) for (const side of ['BOH', 'FOH']) for (const isTest of [false, true]) for (const site of sites) {
    const f = Object.assign(HQS.blank(), { concept, side, site, isTest });
    f.slug = HQS.suggestSlug(f); f.abbr = HQS.suggestAbbr(f);
    if (!/^[a-z0-9]{2,20}$/.test(f.slug) || sqlReserved().indexOf(f.slug) >= 0) fail('suggest', 'slug ' + f.slug + ' for ' + site);
    if (!/^[A-Z0-9]{2,10}$/.test(f.abbr)) fail('suggest', 'code ' + f.abbr + ' for ' + site);
    if ((side === 'FOH') !== /f$/.test(f.slug) || (side === 'FOH') !== /F$/.test(f.abbr)) fail('suggest', side + ' not in ' + f.slug + ' / ' + f.abbr);
    const want = names[concept] + ' ' + site.trim().replace(/\s+/g, ' ') + ' ' + side + (isTest ? ' (TEST)' : '');
    if (HQS.locationOf(f) !== want) fail('name', HQS.locationOf(f) + ' vs ' + want);
  }
  if (HQS.suggestSlug(HQS.blank()) !== '' || HQS.suggestAbbr(HQS.blank()) !== '') fail('suggest', 'a suggestion before any site');

  // ---- New store, through the page ----
  // A step that throws (a store the page never made) is a failure too; the
  // failures found before it stand.
  try {
    const { sb, tok } = world();
    const P = page(HQS, sb, tok);
    await P.load();
    P.S.view = 'newstore'; P.ST.render('newstore');
    if (!/Which concept/.test(P.els['v-newstore'].innerHTML) || !/an-mark\.svg/.test(P.els['v-newstore'].innerHTML)) fail('form', 'no concept tiles');
    P.type('site', 'Ballston');
    if (P.ST.K.form.slug !== 'rpballston' || P.ST.K.form.abbr !== 'RPBALB' || P.els['ns-name'].textContent !== 'Roll Play Ballston BOH') {
      fail('form', 'typing the site: ' + P.ST.K.form.slug + ' ' + P.ST.K.form.abbr + ' ' + P.els['ns-name'].textContent);
    }
    await P.click({ 'data-st-concept': 'teasnyou' });
    await P.click({ 'data-st-side': 'FOH' });
    if (P.ST.K.form.slug !== 'tnyballstonf' || !/#D1AA5D/.test(P.els['v-newstore'].innerHTML) || !/tny-mark\.svg/.test(P.els['v-newstore'].innerHTML)) {
      fail('form', 'concept and side: ' + P.ST.K.form.slug + ', the Teas\'n You colours ' + /#D1AA5D/.test(P.els['v-newstore'].innerHTML));
    }
    P.type('slug', 'tnyballf');
    P.type('site', 'Ballston Quarter');
    if (P.ST.K.form.slug !== 'tnyballf' || P.ST.K.form.abbr !== 'TNYBALF') fail('form', 'a typed web address moved: ' + P.ST.K.form.slug);
    P.type('pin', '48151'); P.type('pin2', '48152');
    if (!P.els['ns-create'].disabled || !/differ/.test(P.els['st-ns-status'].textContent)) fail('form', 'Create open with two PINs differing');
    P.type('pin2', '48151');
    if (P.els['ns-create'].disabled) fail('form', 'Create still closed: ' + P.els['st-ns-status'].textContent);
    P.type('gmEmail', 'gm.ballston@example.com');

    // A refusal: the address another store has.
    P.type('slug', 'rpr');
    await P.click({ 'data-st-create': '1' });
    if (sb.stores.size !== 2 || P.els['st-ns-status'].textContent !== 'The web address rpr is taken.') fail('create', 'refusal: ' + P.els['st-ns-status'].textContent);
    P.type('slug', 'tnyballf');
    await P.click({ 'data-st-create': '1' });
    const s = sb.stores.get('tnyballf');
    if (!s || !s.phoneDirect || !s.editorDirect || !s.closeDirect || s.isTest || s.profile.location !== 'Teas\'n You Ballston Quarter FOH'
        || s.state.cycleDate !== '2026-11-16' || !s.catalog || (s.recipients || []).length !== 1 || s.createdBy !== 'Sebastian') {
      fail('create', 'the store: ' + JSON.stringify(s && { loc: s.profile.location, close: s.closeDirect, by: s.createdBy, r: s.recipients }));
    }
    if (P.S.view !== 'stores' || !/Its own page, \/tnyballf\/, works and the hub shows it after the next app update: ask whoever maintains the app/.test(P.els['v-stores'].innerHTML) || !/is created/.test(P.els['v-stores'].innerHTML)) fail('create', 'the page after: ' + P.S.view);
    if (P.ST.K.form.pin || P.ST.K.form.site) fail('create', 'the form kept the PIN');
    const login = sb.handle('mog_login', { p_slug: 'tnyballf', p_pin: '48151' });
    if (!login.ok || login.data.authType !== 'store') fail('create', 'its PIN: ' + JSON.stringify(login).slice(0, 120));

    // A test store, and what the hub would list.
    P.go('newstore');
    P.type('site', 'HQ Test'); P.type('pin', '5150'); P.type('pin2', '5150');
    P.ST.change({ id: 'ns-test', checked: true });
    await P.click({ 'data-st-create': '1' });
    const t = sb.stores.get('rphqtest');
    if (!t || !t.isTest || t.profile.location !== 'Roll Play HQ Test BOH (TEST)' || !/not added to the hub/.test(P.els['v-stores'].innerHTML)) {
      fail('create', 'test store: ' + JSON.stringify(t && t.profile));
    }

    // ---- Change PIN ----
    await P.click({ 'data-st-pin': 'tnyballf' });
    if (!/Change the store PIN at Teas'n You Ballston Quarter FOH/.test(P.els['v-stores'].innerHTML.replace(/&#39;/g, '\''))) fail('pin', 'no panel');
    P.$('st-pin1').value = '77777'; P.$('st-pin2').value = '77778';
    await P.click({ 'data-st-pin-save': '1' });
    if (sb.stores.get('tnyballf').pins.pin !== '48151' || !/differ/.test(P.ST.K.msg.pin && P.ST.K.msg.pin.text)) fail('pin', 'saved with two PINs differing');
    P.$('st-pin2').value = '77777';
    await P.click({ 'data-st-pin-save': '1' });
    const st = sb.stores.get('tnyballf');
    if (st.pins.pin !== '77777' || st.sessions.size !== 0 || sb.handle('mog_login', { p_slug: 'tnyballf', p_pin: '48151' }).ok
        || !/1 sign-in ended/.test(P.els['v-stores'].innerHTML) || !/Set here/.test(P.els['v-stores'].innerHTML)) {
      fail('pin', 'after: ' + st.pins.pin + ', sessions ' + st.sessions.size);
    }

    // ---- The manager PIN ----
    await P.click({ 'data-st-mp-open': '1' });
    P.$('st-mp1').value = '1111'; P.$('st-mp2').value = '1111';
    await P.click({ 'data-st-mp-save': '1' });
    if (!/store PIN at Roll Play Rosslyn BOH/.test(P.ST.K.msg.mp && P.ST.K.msg.mp.text) || sb.hq.managerPin) fail('manager', 'a store\'s PIN taken: ' + JSON.stringify(P.ST.K.msg.mp));
    P.$('st-mp1').value = '864209'; P.$('st-mp2').value = '864209';
    await P.click({ 'data-st-mp-save': '1' });
    const every = Array.from(sb.stores.values()).every(x => x.pins.master === '864209');
    if (!every || !/One PIN for all 4 stores/.test(P.els['v-stores'].innerHTML)) fail('manager', 'not at every store');
    P.go('newstore');
    P.type('site', 'Navy Yard'); P.type('pin', '864209'); P.type('pin2', '864209');
    await P.click({ 'data-st-create': '1' });
    if (sb.stores.has('rpnavyyard') || !/manager PIN/.test(P.els['st-ns-status'].textContent)) fail('manager', 'a store PIN equal to it: ' + P.els['st-ns-status'].textContent);
    P.type('pin', '2468'); P.type('pin2', '2468');
    await P.click({ 'data-st-create': '1' });
    const nv = sb.stores.get('rpnavyyard');
    if (!nv || nv.pins.master !== '864209' || sb.handle('mog_login', { p_slug: 'rpnavyyard', p_pin: '864209' }).data.authType !== 'master') fail('manager', 'a new store lacks it');
    const pushed = sb.handle('mog_sync_set_pins', { p_slug: 'rpr', p_key: sb.stores.get('rpr').key, p_pin: '3333', p_master_pin: '' });
    if (pushed.error !== 'PINS_IN_HQ' || sb.stores.get('rpr').pins.pin !== '1111') fail('manager', 'a Sheet\'s push at a store Supabase closes: ' + JSON.stringify(pushed));
    sb.stores.get('rpr').closeDirect = false;
    sb.handle('mog_sync_set_pins', { p_slug: 'rpr', p_key: sb.stores.get('rpr').key, p_pin: '3333', p_master_pin: '' });
    if (sb.stores.get('rpr').pins.master !== '864209') fail('manager', 'a Sheet\'s push cleared the one manager PIN');

    // ---- Delete a test store ----
    const del = () => P.els['v-stores'].innerHTML;
    if (!/data-st-del="rphqtest"/.test(del()) || />Delete</.test(del().replace(/<button[^>]*data-st-del="rphqtest"[^>]*>Delete</, ''))) fail('delete', 'Delete on the wrong rows');
    const ht = sb.stores.get('rphqtest');
    ht.tables.items.push({ id: 'i1', name: 'Rice' }); ht.tables.vendors.push({ name: 'Sysco' });
    ht.counts.set('2026-11-16', new Map([['Sysco|i1', 3]]));
    const W = sb.whState();
    W.locations.push({ id: 991, name: 'HQ Shelf', heldBy: 'Ana', heldStore: 'rphqtest', active: true, ord: 0 });
    await P.click({ 'data-st-del': 'rphqtest' });
    if (!/>The Happy Supply place HQ Shelf is held at Roll Play HQ Test BOH \(TEST\): move it to another store first\.</.test(del()) || /st-del-confirm/.test(del()) || !sb.stores.has('rphqtest')) fail('delete', 'a held place: ' + del().slice(0, 200));
    W.locations.pop();
    await P.click({ 'data-st-del': 'rphqtest' });   // closes
    await P.click({ 'data-st-del': 'rphqtest' });   // opens again
    if (!/Delete Roll Play HQ Test BOH \(TEST\) for good/.test(del()) || !/1 item, 1 vendor, 1 count/.test(del())
        || !/id="st-del-go"[^>]*disabled/.test(del())) fail('delete', 'the preview: ' + (P.ST.K.delPreview && JSON.stringify(P.ST.K.delPreview.rows)));
    const box = P.$('st-del-confirm');
    const typeDel = v => { box.value = v; box.hasAttribute = a => a === 'data-st-del-typed'; box.getAttribute = () => null; P.ST.input(box); };
    typeDel('rphq');
    await P.click({ 'data-st-del-go': '1' });
    if (!sb.stores.has('rphqtest') || P.els['st-del-go'].disabled !== true) fail('delete', 'gone with the address half typed');
    typeDel('rphqtest');
    if (P.els['st-del-go'].disabled !== false) fail('delete', 'the button stays closed with the address typed');
    await P.click({ 'data-st-del-go': '1' });
    const ret = sb.hq.retired && sb.hq.retired.get('rphqtest');
    if (sb.stores.has('rphqtest') || !ret || ret.retiredBy !== 'Sebastian' || !/is deleted/.test(del()) || !/Its page at \/rphqtest\/ goes with the next app update: ask whoever maintains the app/.test(del())
        || /Test stores/.test(del())) fail('delete', 'after: ' + JSON.stringify(ret) + ' ' + del().slice(0, 160));
    const real = sb.handle('mog_hq_stores', { p_token: tok, p_action: 'retire', p_row: { slug: 'tnyballf', confirm: 'tnyballf' } });
    if (real.ok || !/is a real store/.test(real.error) || !sb.stores.has('tnyballf')) fail('delete', 'a real store: ' + JSON.stringify(real));
    P.go('newstore');
    P.type('site', 'HQ Test'); P.type('pin', '5151'); P.type('pin2', '5151');
    P.ST.change({ id: 'ns-test', checked: true });
    await P.click({ 'data-st-create': '1' });
    if (sb.stores.has('rphqtest') || !/belonged to a deleted store/.test(P.els['st-ns-status'].textContent)) fail('delete', 'New store took the retired address: ' + P.els['st-ns-status'].textContent);
    P.go('stores');

    // ---- A sign-in that ran out ----
    sb.hq.sessions.clear();
    P.go('newstore');
    P.type('site', 'Clarendon'); P.type('pin', '1357'); P.type('pin2', '1357');
    await P.click({ 'data-st-create': '1' });
    if (P.signedOut == null || sb.stores.has('rpclarendon')) fail('create', 'a sign-in that ran out: ' + P.signedOut);
  } catch (e) { fail('threw', String(e && e.stack || e).split('\n').slice(0, 2).join(' ')); }

  // ---- Sign out: no typed PIN, form or open Delete stays (audit #76) ----
  {
    const { sb, tok } = world();
    sb.stores.get('tnyt').isTest = true;
    const P = page(HQS, sb, tok);
    await P.load();
    await P.click({ 'data-st-del': 'tnyt' });
    P.S.view = 'newstore'; P.ST.render('newstore');
    P.type('site', 'Ballston'); P.type('pin', '4321'); P.type('pin2', '4321');
    P.ST.clear();
    const left = JSON.stringify(P.ST.K) + ['stores', 'newstore', 'editstore'].map(v => P.els['v-' + v].innerHTML).join('');
    if (/4321|Ballston|tnyt/.test(left) || P.ST.K.pinFor || P.ST.K.delFor || P.ST.K.mpOpen) fail('clear', left.slice(0, 200));
  }
  // ---- One save at a time, its answer where it belongs (audit #136) ----
  try {
    const { sb, tok } = world();
    sb.handle('mog_hq_stores', { p_token: tok, p_action: 'managerPin', p_row: { pin: '864209' } });
    const two = sb.stores.get('tnyt');   // a second Roll Play store, with a Delete on its row
    two.isTest = true;
    Object.assign(two.profile, { location: 'Roll Play Tysons BOH', concept: 'roll-play' });
    const P = page(HQS, sb, tok), K = P.ST.K;
    await P.load();
    if (!/data-st-new="1">New store</.test(P.els['v-stores'].innerHTML)) fail('busy', 'New store\'s button opens its page by itself, a save out or not');
    P.hold = [];
    const at = () => JSON.stringify({ view: P.S.view, pinFor: K.pinFor, mpOpen: K.mpOpen, delFor: K.delFor });
    const list = () => (K.msg.list || {}).text || '';
    // Every button that opens or closes a panel, pressed with an answer still out.
    const shut = async when => {
      const was = at();
      for (const [attr, v] of [['data-st-pin', 'tnyt'], ['data-st-edit', 'tnyt'], ['data-st-del', 'tnyt'], ['data-st-mp-open', '1'], ['data-st-new', '1'], ['data-st-pin-cancel', '1']]) {
        await P.click({ [attr]: v });
        if (at() !== was) { fail('busy', attr + ' with ' + when + ': ' + was + ' became ' + at()); return; }
      }
    };
    // Drawn again during a save, its button stays alive: nothing would bring it back.
    const alive = (attr, what) => {
      P.go('libraries'); P.go('stores');
      if (new RegExp(attr + '="1"[^>]*disabled').test(P.els['v-stores'].innerHTML)) fail('busy', what + ' drawn dead during a save');
    };
    const pin = async v => { P.$('st-pin1').value = P.$('st-pin2').value = v; await P.click({ 'data-st-pin-save': '1' }); };
    await P.click({ 'data-st-pin': 'rpr' });
    await pin('864209');   // refused: it's the manager PIN
    await shut('a PIN save out');
    alive('data-st-pin-save', 'Save PIN');
    await P.answer();
    if (K.pinFor !== 'rpr' || !/manager PIN/.test((K.msg.pin || {}).text)) fail('busy', 'a refusal: ' + at() + ' ' + JSON.stringify(K.msg));
    await pin('4321'); await P.answer();
    await shut('HQ reading the stores again');
    await P.answer();
    if (K.pinFor || !/New PIN saved at Roll Play Rosslyn BOH/.test(P.els['v-stores'].innerHTML)) fail('busy', 'a PIN saved: ' + at() + ' ' + list());
    await P.click({ 'data-st-pin': 'rpr' });
    await pin('5432'); await P.answer();
    P.lose = true; await P.answer();   // saved, HQ's reading after it lost
    await P.click({ 'data-st-pin': 'tnyt' });
    if (K.pinFor !== 'tnyt' || !/couldn't reload/.test(list())) fail('busy', 'after a reading that was lost nothing opens: ' + at() + ' ' + list());
    await P.click({ 'data-st-del': 'tnyt' }); await P.answer();
    await P.click({ 'data-st-mp-open': '1' });
    if (!K.mpOpen || K.delFor) fail('busy', 'two panels open: ' + at());
    P.$('st-mp1').value = P.$('st-mp2').value = '5432'; await P.click({ 'data-st-mp-save': '1' });   // refused: it's Rosslyn's
    alive('data-st-mp-save', 'Save the manager PIN');
    await P.answer();

    // Edit store and New store, left while they save.
    const type = (attr, k, v) => P.ST.input({ value: v, hasAttribute: () => false, getAttribute: a => (a === attr ? k : null) });
    const edit = async (k, v) => { P.go('stores'); await P.click({ 'data-st-edit': 'rpr' }); type('data-es', k, v); await P.click({ 'data-st-edit-save': '1' }); };
    const make = async slug => {
      P.go('stores'); await P.click({ 'data-st-new': '1' });
      for (const [k, v] of [['site', 'Ballston'], ['slug', slug], ['pin', '5150'], ['pin2', '5150']]) type('data-ns', k, v);
      await P.click({ 'data-st-create': '1' });
    };
    const told = (what, text) => { if (list() !== text) fail('left', what + ': "' + list() + '"'); };
    await edit('site', 'Tysons'); P.go('stores');
    told('Edit store saving', 'Saving Roll Play Rosslyn BOH…');
    await P.answer();
    told('Edit store refused', 'Roll Play Rosslyn BOH wasn\'t saved: There\'s already a store called Roll Play Tysons BOH.');
    await edit('address', '1 Lost Ln'); P.go('stores'); P.lose = true; await P.answer();
    told('Edit store\'s answer lost', 'Roll Play Rosslyn BOH: Failed to fetch. It may have saved: reload the page to check.');
    await make('rpr'); P.go('stores');
    told('New store saving', 'Creating Roll Play Ballston BOH…');
    await P.answer();
    told('New store refused', 'Roll Play Ballston BOH wasn\'t saved: The web address rpr is taken.');
    await edit('address', '2 New Street'); P.go('libraries'); await P.answer(); await P.answer();
    if (P.S.view !== 'libraries' || !K.edited) fail('left', 'Edit store saved: brought back to ' + P.S.view);
    await make('rpballston'); P.go('libraries'); await P.answer(); await P.answer();
    if (P.S.view !== 'libraries' || !K.created) fail('left', 'New store made: brought back to ' + P.S.view);
    // Not left, and HQ's reading after the save lost: the Stores page, saying so.
    await edit('address', '3 New Street'); await P.answer(); P.lose = true; await P.answer();
    if (P.S.view !== 'stores' || !/^Saved Roll Play Rosslyn BOH\. HQ couldn't reload/.test(list())) fail('left', 'a reading that was lost: ' + P.S.view + ' ' + list());

    // Delete's first step, what the store holds, is a reading: two test stores.
    P.hold = null; sb.stores.get('rpr').isTest = true; await P.load(); P.hold = [];
    await P.click({ 'data-st-del': 'tnyt' }); await P.click({ 'data-st-pin': 'rpr' });
    if (K.pinFor !== 'rpr') fail('busy', 'nothing opens while Delete reads: ' + at());
    await pin('6543'); await P.answer();   // the reading in, the save still out
    await shut('a PIN save out and Delete\'s reading in');
    await P.answer(); await P.answer();
    const under = [], lost = async () => { P.lose = true; await P.answer(); under.push((K.msg.del || {}).text || ''); };
    for (const s of ['tnyt', 'rpr', 'rpr', 'rpr']) await P.click({ 'data-st-del': s });   // Tysons, then Rosslyn: opened, closed, opened
    await lost(); await P.answer(); await lost();   // Tysons' reading, Rosslyn's first (what it holds), its second
    if (under.join('') || !/st-del-confirm/.test(P.els['v-stores'].innerHTML)) fail('busy', 'a reading that was lost, said where it doesn\'t belong: ' + JSON.stringify(under));
    sb.hq.sessions.clear();
    await P.click({ 'data-st-del': 'tnyt' }); await P.answer();
    if (P.signedOut == null || K.delFor) fail('busy', 'the sign-in ran out as Delete read: ' + P.signedOut + ' ' + at());
  } catch (e) { fail('busy', String(e && e.stack || e).split('\n').slice(0, 2).join(' ')); }
  // ---- Archive a real store, and bring it back (HQ audit 17, schema v47) ----
  try {
    const { sb, tok } = world(), rpr = sb.stores.get('rpr'), W = sb.whState();
    sb.handle('mog_hq_stores', { p_token: tok, p_action: 'managerPin', p_row: { pin: '864209' } });
    const phone = pin => sb.handle('mog_login', { p_slug: 'rpr', p_pin: pin }), kept = phone('1111').data.token;
    const manage = () => sb.handle('mog_editor_login', { p_slug: 'rpr', p_pin: '1111' });
    if (!manage().ok) fail('archive', 'the setup: Manage');
    const P = page(HQS, sb, tok), K = P.ST.K, html = () => P.els['v-stores'].innerHTML;
    P.v46 = true; await P.load();
    if (/>Archive</.test(html())) fail('archive', 'offered before schema v47');
    P.v46 = false; await P.load();
    if (!/data-st-del="rpr"[^>]*>Archive</.test(html()) || /Show archived/.test(html())) fail('archive', 'the button, and nothing archived yet');
    // Something open there: refused, naming it, with nothing to type.
    W.orders.push({ id: 901, number: 'HS-0901', slug: 'rpr', status: 'shipped', heldAt: null, lines: [] });
    await P.click({ 'data-st-del': 'rpr' });
    if (!/>Roll Play Rosslyn BOH has a Happy Supply order that isn&#39;t finished \(HS-0901\): receive or cancel it first\.</.test(html()) || /st-del-confirm/.test(html())) fail('archive', 'an open order: ' + (K.msg.del || {}).text);
    Object.assign(W.orders.find(o => o.id === 901), { heldAt: 1, status: 'ordered' });
    await P.click({ 'data-st-del': 'rpr' }); await P.click({ 'data-st-del': 'rpr' });
    if (!/has a delivery that isn't checked in \(HS-0901\): check it in first\./.test((K.msg.del || {}).text)) fail('archive', 'a delivery: ' + (K.msg.del || {}).text);
    W.orders.splice(W.orders.findIndex(o => o.id === 901), 1);
    await P.click({ 'data-st-del': 'rpr' }); await P.click({ 'data-st-del': 'rpr' });
    const step = html();
    for (const say of [/no PIN opens it/, /what was counted there since the last close isn't ordered/, /Nothing is deleted\. Bring it back makes it as it was/, /The hub shows its tile until the next app update/, /Type <b>Roll Play Rosslyn BOH<\/b> to confirm/])
      if (!say.test(step)) fail('archive', 'the step doesn\'t say ' + say);
    const box = P.$('st-del-confirm'), type = v => { box.value = v; box.hasAttribute = a => a === 'data-st-del-typed'; box.getAttribute = () => null; P.ST.input(box); };
    type('rpr'); await P.click({ 'data-st-del-go': '1' });
    if (rpr.archivedAt || P.els['st-del-go'].disabled !== true) fail('archive', 'archived with its web address typed');
    type(' roll play  rosslyn BOH'); await P.click({ 'data-st-del-go': '1' });
    if (!rpr.archivedAt || rpr.archivedBy !== 'Sebastian' || !/Roll Play Rosslyn BOH is archived\. It's behind Show archived stores/.test((K.msg.list || {}).text)) fail('archive', 'saved: ' + rpr.archivedAt + ' ' + JSON.stringify(K.msg));
    if (/data-st-edit="rpr"/.test(html()) || !/Show archived stores \(1\)/.test(html()) || /data-st-back/.test(html())) fail('archive', 'behind its button');
    if (!/One PIN for all 2 stores/.test(html())) fail('archive', 'the manager PIN still covers it');
    if (phone('1111').error !== 'Unknown store' || phone('864209').error !== 'Unknown store' || manage().error !== 'Unknown store') fail('archive', 'a PIN opens it: ' + phone('1111').error);
    if (sb.handle('mog_today', { p_token: kept }).ok) fail('archive', 'a kept session still works');
    if (sb.nightDue(NOW + 3 * 86400000).some(x => (x.slug || x) === 'rpr')) fail('archive', 'the night still closes it');
    await P.click({ 'data-st-archived': '1' });
    if (!/data-st-back="rpr">Bring it back</.test(html()) || !/by Sebastian</.test(html())) fail('archive', 'the list: ' + html().slice(-600));
    sb.nowMs = NOW + 5 * 3600000;
    P.lose = true; await P.click({ 'data-st-back': 'rpr' });
    if (!/may be back: reload the page to check/.test((K.msg.list || {}).text)) fail('archive', 'a lost answer: ' + (K.msg.list || {}).text);
    await P.click({ 'data-st-back': 'rpr' });
    if (rpr.archivedAt || !/data-st-edit="rpr"/.test(html()) || /archived stores/.test(html()) || !phone('1111').ok || !manage().ok) fail('archive', 'back: ' + (K.msg.list || {}).text);

    // ---- Its other side: the PIN of the archived one opens it no more; a day never closed is named ----
    {
      const w = world(), B = w.sb.stores.get('rpr');
      w.sb.provision('rprfo');
      Object.assign(w.sb.stores.get('rprfo'), { profile: Object.assign({}, B.profile, { location: 'Roll Play Rosslyn FOH' }), side: 'FOH', pins: { pin: '3333', master: '91111' },
        phoneDirect: true, editorDirect: true, closeDirect: true, tables: { vendors: [], areas: [], items: [], pickRows: [] }, recipients: [], state: JSON.parse(JSON.stringify(B.state)) }); w.sb.editorPublish(w.sb.stores.get('rprfo'));
      const Q = page(HQS, w.sb, w.tok), said = () => Q.ST.K.msg.list.text, foh = () => w.sb.handle('mog_login', { p_slug: 'rprfo', p_pin: '1111' }).ok;
      if (!foh()) fail('pair', 'the setup: one PIN for both sides');
      await Q.load(); await Q.click({ 'data-st-del': 'rpr' });
      if (!/<b>Roll Play Rosslyn FOH<\/b> stays open, but this store's PIN no longer opens it: from now on only its own PIN and the manager PIN do/.test(Q.els['v-stores'].innerHTML)) fail('pair', 'the step leaves the other side out');
      const b = Q.$('st-del-confirm'); b.value = 'Roll Play Rosslyn BOH'; b.hasAttribute = a => a === 'data-st-del-typed'; b.getAttribute = () => null; Q.ST.input(b);
      B.state.cycleDate = '2026-11-14';
      w.sb.countsFor(B, B.state.cycleDate).set('x', { vendor: 'x', id: 'x', onHand: 2 });
      await Q.click({ 'data-st-del-go': '1' });
      if (foh() || !/Roll Play Rosslyn FOH opens only with its own PIN and the manager PIN now\./.test(said())) fail('pair', 'archived: ' + said());
      await Q.click({ 'data-st-archived': '1' }); await Q.click({ 'data-st-back': 'rpr' });
      if (!foh() || !/It's paired with Roll Play Rosslyn FOH again: each PIN opens both sides\./.test(said()) || !/What was counted there on Nov 14 was never closed: that day has no order log and no recap\./.test(said())) fail('pair', 'back: ' + said());
    }

    // ---- The search: rows hidden, an open panel kept ----
    const row = st => ({ hidden: false, classList: { contains: c => c === 'sel' && K.pinFor === st }, getAttribute: () => (html().match(new RegExp('<tr data-st-find="([^"]*/?' + st + ')"')) || [])[1] || '' });
    const rows = [row('rpr'), row('tnyt')], q = v => P.ST.input({ id: 'st-q', value: v });
    P.HQDOC.querySelectorAll = s => (/find/.test(s) ? rows : []);
    const shown = () => rows.map(r => (r.hidden ? '-' : '+')).join('');
    q('roll'); if (shown() !== '+-') fail('search', 'by concept: ' + shown());
    q('TNYT'); if (shown() !== '-+') fail('search', 'by code: ' + shown());
    await P.click({ 'data-st-pin': 'rpr' });
    if (shown() !== '++') fail('search', 'an open panel\'s row stays: ' + shown());
    q('nowhere'); if (P.els['st-none'].hidden !== false || P.els['st-none'].textContent !== 'No store matches.') fail('search', 'nothing matches: ' + P.els['st-none'].textContent);
    q(''); if (shown() !== '++' || P.els['st-none'].hidden !== true) fail('search', 'emptied: ' + shown());
    P.HQDOC.querySelectorAll = () => [];

    // ---- Plain words: nobody at a store knows Claude ----
    const said = [];
    for (const v of ['newstore', 'stores']) { P.go(v); said.push(P.els['v-' + v].innerHTML); }
    await P.click({ 'data-st-edit': 'rpr' }); said.push(P.els['v-editstore'].innerHTML);
    K.created = { location: 'X', slug: 'x', dayOfWeek: 'Mon', cycleDate: '2026-11-16' }; K.edited = { location: 'X', slug: 'x', changed: ['name'], web: true }; K.deleted = { location: 'X', slug: 'x', rows: {} };
    P.go('stores'); said.push(html());
    if (/Claude/.test(said.join(' ')) || (said[3].match(/next app update/g) || []).length < 3) fail('words', 'Claude, or no word on the web page');
  } catch (e) { fail('archive', String(e && e.stack || e).split('\n').slice(0, 3).join(' ')); }
  // A warehouse-only person (the fake as the SQL).
  {
    const { sb, wtok } = world();
    if (sb.handle('mog_hq_stores', { p_token: wtok, p_action: 'create', p_row: {} }).error !== 'SESSION_EXPIRED') fail('create', 'a warehouse-only person may create');
  }
  return fails;
}

// ---- build.py: a store with no /exec, and a test store ----
function buildChecks(plant) {
  const fails = {};
  const fail = (k, m) => { (fails[k] = fails[k] || []).push(m); };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mog-hqstores-'));
  const hub = path.join(dir, 'hub.html');
  fs.writeFileSync(hub, '<script>\n  const STORE_REGISTRY = [];  // __STORE_REGISTRY__ build-injected\n</script>\n');
  const code = [
    'import json, sys, io',
    'sys.path.insert(0, ' + JSON.stringify(REPO) + ')',
    'import build',
    'stores = json.loads(sys.argv[1])',
    'out = {"reserved": sorted(build.RESERVED_SLUGS)}',
    'try:',
    '    build.validate_stores([dict(slug="nodeploy", concept="Roll Play", location="X BOH", ns="s_nodeploy")])',
    '    out["noEditor"] = "accepted"',
    'except SystemExit:',
    '    out["noEditor"] = "refused"',
    'build.validate_stores(stores)',
    'tpl = io.open(build.TEMPLATE_INDEX, encoding="utf-8").read()',
    'sw = io.open(build.TEMPLATE_SW, encoding="utf-8").read()',
    'build.generate_store(stores[0], tpl, sw, False, build.read_order_math(), build.read_supabase_project(), target_dir=sys.argv[2])',
    'page = io.open(sys.argv[2] + "/index.html", encoding="utf-8").read()',
    'out["api"] = ("MOG_API_URL" in page) or ("script.google.com/macros" in page)',
    'build.HUB_INDEX = sys.argv[3]',
    'build.inject_hub_registry(stores, False)',
    'out["hub"] = io.open(sys.argv[3], encoding="utf-8").read()',
    'print("RESULT " + json.dumps(out))'
  ].join('\n');
  const stores = [
    { slug: 'zzhq26', concept: 'Roll Play', location: 'Navy Yard FOH', editor: 'supabase', ns: 's_zzhq26' },
    { slug: 'zzhq26t', concept: 'Roll Play', location: 'HQ Test FOH', editor: 'supabase', test: true, ns: 's_zzhq26t' },
    { slug: 'rpr', concept: 'Roll Play', location: 'Rosslyn BOH', editor: 'supabase', ns: 'AKfycbxRbLvq' }
  ];
  const r = spawnSync(PY, ['-B', '-c', plant ? plant(code) : code, JSON.stringify(stores), path.join(dir, 'out'), hub], { encoding: 'utf8', cwd: REPO });
  const line = (r.stdout || '').split('\n').find(l => l.indexOf('RESULT ') === 0);
  if (!line) { fail('build', 'python: ' + (r.stderr || r.stdout).slice(-400)); return fails; }
  const out = JSON.parse(line.slice(7));
  if (JSON.stringify(out.reserved) !== JSON.stringify(sqlReserved().sort())) fail('build', 'reserved ' + out.reserved + ' vs the SQL\'s ' + sqlReserved());
  if (out.noEditor !== 'refused') fail('build', 'a store with no /exec and no app editor was accepted');
  if (out.api !== false) fail('build', 'the page still carries an /exec address');
  if (!/"zzhq26"/.test(out.hub) || /"zzhq26t"/.test(out.hub) || !/"rpr"/.test(out.hub)) fail('build', 'the hub list: ' + out.hub.slice(0, 200));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* the OS cleans tmp */ }
  return fails;
}

const PLANTS = [
  { name: 'the page calls Teas\'n You with a curly apostrophe', where: 'page', bites: 'parity',
    old: "teasnyou: 'Teas\\'n You'", neu: "teasnyou: 'Teas\\u2019n You'" },
  { name: 'Sign out keeps the New store form', where: 'page', bites: 'clear', old: 'Object.assign(K, fresh());', neu: 'K.delFor = null;' },
  { name: 'the suggestion drops the f for FOH', where: 'page', bites: 'suggest',
    old: "tail = f.side === 'FOH' ? 'f' : ''", neu: "tail = ''" },
  { name: 'the name shown leaves out (TEST)', where: 'page', bites: 'name',
    old: "(f.isTest ? ' (TEST)' : '')", neu: "''" },
  { name: 'a typed web address is overwritten', where: 'page', bites: 'form',
    old: "if (k === 'slug') K.form.slugTouched = t.value.trim() !== '';", neu: '' },
  { name: 'Create opens with the two PINs differing', where: 'page', bites: 'form',
    old: "if (f.pin !== f.pin2) return 'The two store PINs differ.';", neu: '' },
  { name: 'Create drops the test tick', where: 'page', bites: 'create',
    old: 'gmEmail: String(f.gmEmail || \'\').trim(), isTest: !!f.isTest };', neu: 'gmEmail: String(f.gmEmail || \'\').trim(), isTest: false };' },
  { name: 'Change PIN saves with the boxes differing', where: 'page', bites: 'pin',
    old: "if (a !== b) { say('pin', 'The two PINs differ.', true); return; }", neu: '' },
  { name: 'a sign-in that ran out stays on the page', where: 'page', bites: 'create',
    old: "if (!r.ok && r.error === 'SESSION_EXPIRED') { K.msg[key] = null; hq.signedOut('Your sign-in ran out. Sign in again.'); return null; }", neu: '' },
  { name: 'a real store gets a Delete button', where: 'page', bites: 'delete',
    old: "(st.isTest ? 'Delete' : 'Archive') + '</button>'", neu: "'Delete</button>'" },
  { name: 'Delete opens before the web address is typed', where: 'page', bites: 'delete',
    old: "const confirmOk = (typed, want) => !!want && same(typed) === same(want);",
    neu: 'const confirmOk = (typed, want) => !!want;' },
  { name: 'Archive is offered before schema v47', where: 'page', bites: 'archive', old: "!st.isTest && !v47() ? ''", neu: "false ? ''" },
  { name: 'Archive opens without what stops', where: 'page', bites: 'archive', old: "so <b>what was counted there since the last close isn\\'t ordered</b>", neu: 'so nothing happens' },
  { name: 'Archive leaves the other side out', where: 'page', bites: 'pair', old: "(p.pairWas ? li(", neu: "(false ? li(" },
  { name: 'a day never closed isn\'t named', where: 'page', bites: 'pair', old: "(d.skipped ? ", neu: "(false ? " },
  { name: 'Archive asks a test store\'s question', where: 'page', bites: 'archive', old: "return !st ? '' : st.isTest ? st.slug : st.location || st.slug;", neu: "return st ? st.slug : '';" },
  { name: 'archived stores are nowhere on the page', where: 'page', bites: 'archive', old: " + archivedCard();\n", neu: ';\n' },
  { name: 'the manager PIN card leaves the archived out', where: 'page', bites: 'archive', old: 'every = data().stores.concat(data().archived)', neu: 'every = data().stores' },
  { name: 'the search looks at names only', where: 'page', bites: 'search', old: "same([hq.storeName(st), hq.conceptName(st.concept), st.abbr, st.slug].join(' '))", neu: 'same(hq.storeName(st))' },
  { name: 'the search closes an open panel', where: 'page', bites: 'search', old: "r.hidden = !hit(r) && !r.classList.contains('sel');", neu: 'r.hidden = !hit(r);' },
  { name: 'the page tells the reader to tell Claude', where: 'page', bites: 'words', old: "const LATER = 'after the next app update: ask whoever maintains the app';", neu: "const LATER = 'when you tell Claude';" },
  { name: 'the deleted card leaves out what is left', where: 'page', bites: 'delete',
    old: "/ goes with the next app update: ask whoever maintains the app.</span>", neu: "/ is there.</span>" },
  { name: 'the preview leaves out the counts', where: 'page', bites: 'parity',
    old: "['counts', 'count'],", neu: '' },
  { name: 'a panel opens while a save is out (#136)', where: 'page', bites: 'busy',
    old: "if ((K.busy || K.loading) && hq.S.view === 'stores') return true;", neu: '' },
  { name: 'a panel opens while HQ reads the stores again', where: 'page', bites: 'busy',
    old: "if ((K.busy || K.loading) && hq.S.view === 'stores') return true;", neu: "if (K.busy && hq.S.view === 'stores') return true;" },
  { name: 'nothing opens again after the reading', where: 'page', bites: 'busy', old: '      K.loading = false;', neu: '' },
  { name: 'Save PIN drawn dead during a save', where: 'page', bites: 'busy',
    old: "data-st-pin-save=\"1\">Save PIN", neu: "data-st-pin-save=\"1\"' + (K.busy ? ' disabled' : '') + '>Save PIN" },
  { name: 'Save the manager PIN drawn dead during a save', where: 'page', bites: 'busy',
    old: "data-st-mp-save=\"1\">Save", neu: "data-st-mp-save=\"1\"' + (K.busy ? ' disabled' : '') + '>Save" },
  { name: 'New store\'s button opens its page by itself', where: 'page', bites: 'busy', old: 'data-st-new="1">New store', neu: 'data-nav="newstore">New store' },
  { name: 'the manager PIN opens over an open Delete', where: 'page', bites: 'busy',
    old: 'K.mpOpen = true; K.pinFor = null; K.delFor = null;', neu: 'K.mpOpen = true; K.pinFor = null;' },
  { name: 'Delete\'s reading shuts the page like a save', where: 'page', bites: 'busy',
    old: "'retirePreview' : 'archivePreview', p_row: { slug } }); }",
    neu: "'retirePreview' : 'archivePreview', p_row: { slug } }, K.busy = true).finally(() => { K.busy = false; }); }" },
  { name: 'Delete\'s reading, once in, opens the page during a save', where: 'page', bites: 'busy',
    old: 'if (K.delFor !== slug || K.delPreview) return;', neu: 'K.busy = false; if (K.delFor !== slug || K.delPreview) return;' },
  { name: 'a lost reading is said under another store', where: 'page', bites: 'busy',
    old: 'if (K.delFor !== slug || K.delPreview) return;', neu: 'if (K.delPreview) return;' },
  { name: 'a lost reading is said over what the store holds', where: 'page', bites: 'busy',
    old: 'if (K.delFor !== slug || K.delPreview) return;', neu: 'if (K.delFor !== slug) return;' },
  { name: 'a sign-in that ran out as Delete reads stays on the page', where: 'page', bites: 'busy',
    old: "if (r.error === 'SESSION_EXPIRED') { K.delFor = null; hq.signedOut('Your sign-in ran out. Sign in again.'); return; }", neu: '' },
  { name: 'Delete refused in the server\'s own words', where: 'page', bites: 'delete',
    old: "say('del', String(r.error).replace(/^REJECTED: /, '')", neu: "say('del', String(r.error)" },
  { name: 'Edit store saved pulls the person back', where: 'page', bites: 'left', old: "if (hq.S.view === 'editstore') hq.go('stores');", neu: "hq.go('stores');" },
  { name: 'New store made pulls the person back', where: 'page', bites: 'left', old: "if (hq.S.view === 'newstore') hq.go('stores');", neu: "hq.go('stores');" },
  { name: 'New store left while it saves: nothing says so', where: 'page', bites: 'left', old: " say('list', 'Creating ' + name + '…', false);", neu: '' },
  { name: 'Edit store refused after Cancel is told nowhere', where: 'page', bites: 'left', old: "        tell('editstore', f.was.location, m);", neu: '' },
  { name: 'New store refused after Cancel is told nowhere', where: 'page', bites: 'left', old: "tell('newstore', name, K.msg.ns); ", neu: '' },
  { name: 'a lost Edit store says to press a button that is gone', where: 'page', bites: 'left',
    old: "(hq.S.view === 'editstore' ? 'press Save changes again to be sure.' : 'reload the page to check.')", neu: "'press Save changes again to be sure.'" },
  { name: 'the hub lists a test store', where: 'build', bites: 'build',
    py: code => code.replace('import build', 'import build\n_inj = build.inject_hub_registry\ndef _all(stores, d):\n    return _inj([dict(e, test=False) if e.get("test") else e for e in stores], d)\nbuild.inject_hub_registry = _all') },
  { name: 'a reserved address missing from build.py', where: 'build', bites: 'build',
    py: code => code.replace('import build', 'import build\nbuild.RESERVED_SLUGS = build.RESERVED_SLUGS - {"docs"}') },
  { name: 'build.py takes a store with neither /exec nor the app editor', where: 'build', bites: 'build',
    py: code => code.replace('import build', 'import build\n_v = build.validate_stores\nbuild.validate_stores = lambda s: _v([dict(e, editor="supabase") for e in s])') }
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
  const clean = await checks(loadModule(SRC), 'clean');
  report('page and fake: parity with schema_v26.sql and v39, the form, Create, Change PIN, the manager PIN, Delete, Sign out, one save at a time', clean);
  report('build.py: no /exec address, a test store off the hub', buildChecks(null));
  for (const p of PLANTS) {
    let fails;
    if (p.where === 'page') {
      if (SRC.split(p.old).length !== 2) { failed++; console.log('FAIL  control "' + p.name + '": its text is not in stores.js once'); continue; }
      fails = await checks(loadModule(SRC.replace(p.old, p.neu)), p.name);
    } else fails = buildChecks(p.py);
    if (fails[p.bites]) console.log('PASS  control "' + p.name + '" bites (' + fails[p.bites].length + ' in "' + p.bites + '")');
    else { failed++; console.log('FAIL  control "' + p.name + '" did NOT bite "' + p.bites + '" (' + Object.keys(fails).join(', ') + ')'); }
  }
  console.log(failed ? 'hq_stores: ' + failed + ' FAILED' : 'hq_stores: ALL PASS');
  process.exit(failed ? 1 : 0);
})();
