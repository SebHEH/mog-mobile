'use strict';
// GATE: Store Reports' sign-in (schema v38). Store Reports' server asks for a
// one-time code with its own key (mog_sr_signin_new); its button opens a
// store's app at #sr=<code>, and the app trades the code (mog_sr_signin) for
// the same store session a store PIN gives, with no PIN held. Checks:
//   - the schema file is the contract: the two entry points with their
//     signatures, and only they are granted; the key function isn't; a code
//     is kept as its sha256, for 60 seconds; the session is mog_login's
//     ('store', 12 hours, mog.snapshot_json); the PIN lockout's columns are
//     never named; no delete, truncate or drop in it or its smoke file (the
//     connector runs both). smoke_v38.sql pins the SQL itself in PGlite;
//   - the fake (tests/fake_supabase.js) answers as the SQL does;
//   - the app (template/index.html: the real code, the screens stubbed):
//       the code leaves the address (replaceState) before the call; the page
//       answers the store worker's busy check while the code is traded (a
//       forced reload then would land between the code used up and the session
//       kept); a code that isn't 64 hex is never sent; a
//       sign-in holds no PIN, keeps the
//       session (never the code) for a reload, lets a kept PIN go, and sets
//       "Who's counting?" to the name through mog_people_join; an expired,
//       used or wrong code, or no signal, shows the PIN screen with the line
//       in English and Spanish; a reload resumes from the kept session; a
//       session that has ended goes to the PIN screen once, keeps the phone's
//       drafts and unsent counts, and sends nothing more; no signal at a
//       reload keeps the session; Sign out forgets it; a PIN sign-in is
//       unchanged and lets a kept Store Reports session go; a Store Reports
//       session gets the live tick; BOOT takes the code before the kept PINs;
//       a PIN changed in HQ is sent once more, never at every live tick
//       (audit #128): the PIN screen says so, the phone keeps its drafts, and
//       the new PIN signs in; a manager PIN from the hub is forgotten only when
//       it's refused (audit #135): with no signal, a garbled answer or a lockout
//       it stays kept, the PIN screen says which, a reload signs in with it (so
//       does Sign in with nothing typed, as the line asks), and a PIN typed there
//       wins over it, answered or not.
// Each part has planted-defect controls.
//
// Run bare: node tests/sr_signin.test.js. A passing run ends with "sr_signin: ALL PASS".

const path = require('path');
const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const T_FILE = 'template/index.html';
const SQL_FILE = 'supabase/schema_v38.sql';
const SMOKE_FILE = 'supabase/tests/smoke_v38.sql';
const FAKE_FILE = 'tests/fake_supabase.js';
const SRC = file => F.source(null, file);
const SB_URL = 'https://fake.supabase.co';
const SLUG = 'zztest';
const PIN = '1111';
const NAME = '  Ana   María' + '\t' + ' Pérez ';
const NAME_CLEAN = 'Ana María Pérez';

let failed = 0;
function report(name, problems) {
  if (!problems.length) { console.log('PASS  ' + name); return; }
  failed++;
  console.log('FAIL  ' + name + ':');
  for (const p of problems.slice(0, 12)) console.log('      ' + p);
}

// ---------------------------------------------------------------------------
// 1. The schema file is the contract
// ---------------------------------------------------------------------------
function schemaProblems(sql, smoke) {
  const out = [];
  const bad = s => out.push(s);
  const fnBody = name => {
    const at = sql.indexOf('function ' + name + '(');
    if (at < 0) return '';
    const end = sql.indexOf('\n$$;', at);
    return sql.slice(at, end < 0 ? sql.length : end);
  };
  if (!/runs after schema_v37 \([^)]*\); nothing changed/.test(sql)) bad('the guard says it runs after schema_v37 and nothing changed');
  if (!/position\('meInvoice' in pg_get_functiondef\(/.test(sql)) bad('the guard looks for v37 (mog_orders_export with meInvoice)');
  for (const [f, s] of [[SQL_FILE, sql], [SMOKE_FILE, smoke]]) {
    if (/\b(delete|truncate|drop)\b/i.test(s)) bad(f + ' names delete, truncate or drop (the connector refuses it)');
  }
  if (!/create table if not exists mog\.sr_signin \(/.test(sql)) bad('mog.sr_signin (the key\'s hash) is made');
  if (!/create table if not exists mog\.sr_signins \(\s*code_hash\s+text primary key,\s*slug\s+text not null,\s*name\s+text not null default '',\s*made_at\s+timestamptz not null default now\(\),\s*expires_at\s+timestamptz not null,\s*used_at\s+timestamptz\s*\)/.test(sql.replace(/--[^\n]*/g, ''))) {
    bad('mog.sr_signins has the contract\'s columns (code_hash, slug, name, made_at, expires_at, used_at)');
  }
  if (!/function mog\.sr_signin_new_key\(\)\s*returns text/.test(sql)) bad('mog.sr_signin_new_key() returns text');
  if (!/function public\.mog_sr_signin_new\(p_key text, p_slug text, p_name text\)\s*returns jsonb/.test(sql)) bad('public.mog_sr_signin_new(p_key text, p_slug text, p_name text) returns jsonb');
  if (!/function public\.mog_sr_signin\(p_slug text, p_code text\)\s*returns jsonb/.test(sql)) bad('public.mog_sr_signin(p_slug text, p_code text) returns jsonb');
  const grants = (/foreach f in array array\[([\s\S]*?)\] loop/.exec(sql) || [])[1] || '';
  const granted = (grants.match(/'([^']+)'/g) || []).map(s => s.slice(1, -1));
  if (granted.join('|') !== 'public.mog_sr_signin_new(text, text, text)|public.mog_sr_signin(text, text)') bad('exactly the two entry points are granted: ' + granted.join(', '));
  if (!/revoke all on all functions in schema mog from public, anon, authenticated;/.test(sql)) bad('every mog function (the key function among them) is revoked from public, anon and authenticated');
  if (!/notify pgrst, 'reload schema';\s*$/.test(sql)) bad('the file ends with notify pgrst');
  const mk = fnBody('public.mog_sr_signin_new');
  if (!/'BAD_SIGNIN_KEY'/.test(mk) || mk.indexOf('BAD_SIGNIN_KEY') > mk.indexOf('UNKNOWN_STORE')) bad('the key is checked first (BAD_SIGNIN_KEY before UNKNOWN_STORE)');
  if (!/not s\.is_test/.test(mk) || !/mog\.sr_stores/.test(mk)) bad('a code is only for a store in mog.sr_stores that isn\'t a test');
  if (!/mog\.sha256_hex\(v_code\)/.test(mk) || !/interval '60 seconds'/.test(mk) || !/'expiresInSec', 60/.test(mk)) bad('a code is kept as its sha256, for 60 seconds');
  if (!/encode\(extensions\.gen_random_bytes\(32\), 'hex'\)/.test(mk)) bad('a code is 32 random bytes as hex');
  const si = fnBody('public.mog_sr_signin');
  if (!/'SIGNIN_EXPIRED'/.test(si) || !/x\.used_at is null/.test(si) || !/x\.expires_at > now\(\)/.test(si) || !/x\.slug = v_slug/.test(si) || !/for update/.test(si)) {
    bad('a code is found unused, unexpired, for that store, its row locked');
  }
  if (si.indexOf("'SIGNIN_EXPIRED'") > si.indexOf("'Unknown store'")) bad('the code is checked before the store');
  if (!/mog\.snapshot_json\(s\.slug, 'store', null\)/.test(si)) bad('the snapshot is mog_login\'s helper, as a store PIN');
  if (!/insert into mog\.sessions \(token_hash, slug, auth_type, expires_at\)\s*values \(mog\.sha256_hex\(v_token\), s\.slug, 'store', now\(\) \+ interval '12 hours'\)/.test(si)) bad('the session is a \'store\' row for 12 hours, as mog_login makes');
  if (!/'srName',\s+c\.name/.test(si)) bad('the answer carries srName');
  if (/\b(fail_count|locked_until)\b/.test(sql.replace(/--[^\n]*/g, ''))) bad('the file names the PIN lockout\'s columns (a code never touches the lockout)');
  if (/function public\.mog_login\(/.test(sql)) bad('mog_login is redefined (its answers must not change)');
  return out;
}

// ---------------------------------------------------------------------------
// 2. The fake answers as the SQL does
// ---------------------------------------------------------------------------
function loadFake(src) {
  const m = { exports: {} };
  const req = p => require(p.indexOf('./') === 0 ? path.join(__dirname, p) : p);
  new Function('require', 'module', 'exports', '__dirname', src)(req, m, m.exports, __dirname);
  return m.exports;
}

// A store the phones can sign in to (PIN 1111), in Store Reports' map, with a
// sign-in key. Built the way pwa_direct's "from now on" store is.
function makeStore(Fk) {
  const sb = new Fk.FakeSupabase(Date.UTC(2026, 11, 9, 15));
  sb.provision(SLUG);
  const s = sb.stores.get(SLUG);
  Object.assign(s, { pins: { pin: PIN }, phoneDirect: true, editorDirect: false, version: 1,
    profile: { timeZone: 'America/New_York', location: 'ZZ Rosslyn FOH', abbr: 'ZZF', concept: 'roll-play' },
    state: { cycleDate: '2026-12-09', dayOfWeek: 'Wed', emergencyOverride: false, vendorPicks: {}, todaysLog: [] } });
  s.tables = Fk.checkCatalogTables({
    vendors: [{ name: 'Sysco', mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }],
    areas: [{ name: 'Walk-in', ord: 10 }],
    items: [{ id: 'ITEM-0001', name: 'Lime', primaryVendor: 'Sysco', pack: 'CS', par: 3, active: true, useMult: true, eligible: ['Sysco'], seq: 2 }],
    pickRows: [{ vendor: 'Sysco', id: 'ITEM-0001', area: 'Walk-in', shelfOrder: 10, seq: 2 }] });
  s.catalog = Fk.catalogFromTables(s);
  sb.sr.map.push({ slug: SLUG, srStore: 'rp_ross', dept: 'foh', isTest: false },
                 { slug: 'zztestt', srStore: 'rp_ross', dept: 'boh', isTest: true });
  return { sb, s, key: sb.srSigninNewKey() };
}

function fakeProblems(fakeSrc) {
  const out = [];
  const bad = (s, got) => out.push(s + (got === undefined ? '' : ' :: ' + JSON.stringify(got).slice(0, 160)));
  const Fk = loadFake(fakeSrc);
  const { sb, s, key } = makeStore(Fk);
  const neu = (k, slug, name) => sb.handle('mog_sr_signin_new', { p_key: k, p_slug: slug, p_name: name });
  const signin = (slug, code) => sb.handle('mog_sr_signin', { p_slug: slug, p_code: code });

  if (!/^[0-9a-f]{64}$/.test(key) || sb.srIn.keyHash === key) bad('the key is 64 hex characters and only its hash is kept');
  for (const k of ['', '  ', null, 'nope', key + 'x']) {
    const r = neu(k, SLUG, 'Ana');
    if (r.ok || r.error !== 'BAD_SIGNIN_KEY') bad('a blank, null or wrong key is BAD_SIGNIN_KEY', r);
  }
  for (const slug of ['nosuch', 'zztestt', '']) {
    const r = neu(key, slug, 'Ana');
    if (r.ok || r.error !== 'UNKNOWN_STORE') bad('an unmapped or test store is UNKNOWN_STORE: ' + slug, r);
  }
  if (sb.srIn.codes.size) bad('a refused request made a code');
  const made = neu(' ' + key + ' ', ' ZZTEST ', NAME);
  const code = made.ok && made.data.code;
  if (!made.ok || !/^[0-9a-f]{64}$/.test(code) || made.data.slug !== SLUG || made.data.expiresInSec !== 60 ||
      Object.keys(made.data).sort().join() !== 'code,expiresInSec,slug') bad('a code: 64 hex, the slug cleaned, 60 seconds', made);
  const row = sb.srIn.codes.get(require('crypto').createHash('sha256').update(String(code)).digest('hex'));
  if (!row || row.name !== NAME_CLEAN || row.expiresAt !== sb.nowMs + 60000 || sb.srIn.codes.has(code)) bad('only its hash is kept, with the name cleaned', row);
  const long = neu(key, SLUG, 'x'.repeat(100));
  if (Array.from(sb.srIn.codes.values()).pop().name !== 'x'.repeat(40) || !long.ok) bad('a long name is cut to 40 characters');

  // The sign-in: the PIN's answer plus srName; the PIN lockout untouched.
  s.failCount = 3; s.lockedUntil = sb.nowMs + 300000;
  const pin = sb.handle('mog_login', { p_slug: SLUG, p_pin: PIN });
  const r = signin(SLUG, code);
  if (pin.ok || pin.error !== 'Too many attempts') bad('the store is locked out by wrong PINs for this check', pin);
  if (!r.ok || r.data.srName !== NAME_CLEAN || r.data.authType !== 'store' || r.data.isManagerMode !== false || !r.data.token) bad('a good code signs in as the store, with srName', r);
  if (s.failCount !== 3 || s.lockedUntil !== sb.nowMs + 300000) bad('a code never moves the PIN lockout', { failCount: s.failCount });
  const sess = r.ok && s.sessions.get(r.data.token);
  if (!sess || sess.authType !== 'store' || sess.expires !== sb.nowMs + 12 * 3600000) bad('the session is the store PIN\'s: store, 12 hours', sess);
  s.failCount = 0; s.lockedUntil = 0;
  const pinOk = sb.handle('mog_login', { p_slug: SLUG, p_pin: PIN });
  if (!pinOk.ok || Object.keys(r.data).filter(k => k !== 'srName').sort().join() !== Object.keys(pinOk.data).sort().join()) bad('the answer is the PIN\'s keys plus srName');
  if (sb.handle('mog_snapshot', { p_token: r.data.token }).ok !== true) bad('the token works for the phone\'s calls');

  // Once only; another store's; expired; the store's own state.
  const again = signin(SLUG, code);
  if (again.ok || again.error !== 'SIGNIN_EXPIRED') bad('a used code is SIGNIN_EXPIRED', again);
  for (const c of ['', 'bogus', 'a'.repeat(64), key]) {
    const w = signin(SLUG, c);
    if (w.ok || w.error !== 'SIGNIN_EXPIRED') bad('a wrong code is SIGNIN_EXPIRED', w);
  }
  const c2 = neu(key, SLUG, 'Bo').data.code;
  const other = signin('nosuch', c2);
  if (other.ok || other.error !== 'SIGNIN_EXPIRED' || !signin(SLUG, c2.toUpperCase()).ok) bad('another store\'s code is SIGNIN_EXPIRED there and stays good at its own', other);
  const c3 = neu(key, SLUG, 'Bo').data.code;
  sb.nowMs += 60001;
  const late = signin(SLUG, c3);
  if (late.ok || late.error !== 'SIGNIN_EXPIRED') bad('a code older than 60 seconds is SIGNIN_EXPIRED', late);
  const c4 = neu(key, SLUG, 'Bo').data.code;
  s.phoneDirect = false;
  const off = signin(SLUG, c4);
  s.phoneDirect = true;
  if (off.ok || off.error !== 'USE_EXEC' || !signin(SLUG, c4).ok) bad('phones off is USE_EXEC, and the code stays unused', off);
  const c5 = neu(key, SLUG, 'Bo').data.code;
  const kept = s.catalog; s.catalog = null;
  const unsynced = signin(SLUG, c5);
  s.catalog = kept;
  if (unsynced.ok || unsynced.error !== 'STORE_NOT_SYNCED' || !signin(SLUG, c5).ok) bad('a store not synced is STORE_NOT_SYNCED, and the code stays unused', unsynced);
  const again2 = sb.srSigninNewKey();
  if (neu(key, SLUG, 'Bo').error !== 'BAD_SIGNIN_KEY' || !neu(again2, SLUG, 'Bo').ok) bad('a new key takes the place of the old one');
  return out;
}

// ---------------------------------------------------------------------------
// 3. The app
// ---------------------------------------------------------------------------
const PRELUDE = [
  'var API_TIMEOUT_MS = 30000; var offlineState = false; var drainPromise_ = null;',
  "var OFFLINE_SLOTS = { QUEUE: 'save_queue' }; function nsKey_(s) { return 'mog_t_' + s; }",
  'function setOffline_() { offlineState = true; } function setOnline_() { offlineState = false; }',
  'function refreshBanner_() {} function showToast() {} function t(k) { return k; } function setDashboardFetchedAt_() {} function todayStr_() { return ""; }'
].join('\n');
const PHONE_FNS = ['api', 'isNetworkError_', 'readSaveQueue_', 'writeSaveQueue_', 'queueDay_', 'enqueueSave_',
  'drainSaveQueue_', 'drainSaveQueueRun_', 'pendingSaves_', 'isSaveRefusal_'];
const UI_FNS = ['srTakeCode_', 'srSessionHere_', 'srForget_', 'srLetGo_', 'srSignedIn_', 'srSignIn_', 'srResume_',
  'srSessionEnded_', 'setCountingName_', 'tryPin', 'signOut', 'liveTick_', 'showPinScreen', 'wireSwBusyProtocol_', 'manageGuard_',
  'pinErrorText_', 'handlePinSubmit'];

function phoneScript(srcOf) {
  const html = srcOf(T_FILE);
  const a = html.indexOf('// >>> DIRECT CLIENT'), b = html.indexOf('// <<< DIRECT CLIENT');
  if (a < 0 || b < a) throw new Error('DIRECT CLIENT markers missing from template/index.html');
  // The glossary sits inside the page's wrapper, so sliceConst can't reach it.
  const T = /\r?\n {2}const T = \{[\s\S]*?\r?\n {2}\};/.exec(html);
  if (!T) throw new Error('const T not found in template/index.html');
  return new vm.Script(srcOf('apps-script/OrderMath.gs') + '\n' + PRELUDE + '\n' + T[0] + '\n' + html.slice(a, b) + '\n' +
                       slices(html, PHONE_FNS.concat(UI_FNS)) + '\n', { filename: 'sr-phone-under-test.js' });
}

const quiet = Object.assign(Object.create(console), { warn() {}, error() {} });
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)); };
const mapStore = m => ({
  getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); },
  get length() { return m.size; }, key: i => (Array.from(m.keys())[i] === undefined ? null : Array.from(m.keys())[i])
});

// One tab of the store's app: localStorage and sessionStorage are Maps a test can
// share between phones (a reload is a new phone with the same Maps).
function makePhone(script, sb, opts) {
  opts = opts || {};
  const calls = { sb: [], hashAt: [], pins: [], after: 0, replaced: [], wiped: 0, swMessage: null, reloads: 0 };
  const sbFetch = sb.fetchFn();
  const local = opts.local || new Map(), session = opts.session || new Map();
  const loc = { pathname: '/mog-mobile/' + SLUG + '/', search: '', hash: opts.hash || '', reload() { calls.reloads++; } };
  const els = {};
  const el = id => els[id] || (els[id] = { id, style: {}, textContent: '', innerHTML: '', hidden: true, value: '',
                                            classList: { add() {}, remove() {} }, focus() {} });
  const ctx = {
    console: quiet, AbortController, clearTimeout,
    setTimeout: (fn, ms) => setTimeout(fn, (ms === 700 || ms === 1400) ? 0 : ms),   // api()'s retry backoff at once
    window: { MOG_SUPABASE: { url: SB_URL, key: 'pub', slug: SLUG }, location: loc },
    location: loc,
    history: { replaceState(st, title, url) {
      calls.replaced.push(url);
      const i = String(url).indexOf('#');
      loc.hash = i >= 0 ? String(url).slice(i) : '';
    } },
    document: { visibilityState: 'visible', documentElement: { classList: { add() {}, remove() {} } } },
    state: { pin: '', location: '', locAbbr: '', isManagerMode: false, lang: 'en', currentTab: 'today', currentView: 'settings',
             cache: { dashboard: { date: '2026-12-09', vendors: [] }, vendorItems: {}, historyDates: null, historyVendors: {},
                      invoices: null, recap: null, recipients: null },
             recipients: null, recipientsDirty: false, recipientsAddOpen: false },
    localStorage: mapStore(local), sessionStorage: mapStore(session),
    $: el,
    escapeHtml: v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    refreshManagerBanner_() {},
    proceedAfterAuth: async () => { calls.after++; },
    stopCutoffTick_() {}, resetManage_() {},
    clearAllOfflineState_() { calls.wiped++; },
    uiIsInteractive_: () => false, todayOnScreen_: () => false, liveRefreshCount_() {},
    maybeBackgroundRefreshDashboard_() {}, openNamePickerIfNeeded_() {}, renderSettings() {},
    // The store worker's side of the busy check (sw.js FORCE_CLIENT_RELOAD).
    navigator: { serviceWorker: { addEventListener: (type, fn) => { if (type === 'message') calls.swMessage = fn; } } },
    countsAreDirty_: () => false,
    fetch: (url, o) => {
      const fn = url.split('/rpc/')[1];
      calls.sb.push(fn);
      if (fn === 'mog_sr_signin') calls.hashAt.push(loc.hash);
      if (fn === 'mog_login') calls.pins.push(JSON.parse(o.body).p_pin);
      return sbFetch(url, o);
    }
  };
  vm.createContext(ctx);
  script.runInContext(ctx);
  vm.runInContext('direct.onSrEnd = srSessionEnded_; wireSwBusyProtocol_();', ctx);   // as BOOT and the wiring do
  const run = code => vm.runInContext(code, ctx);
  return {
    ctx, calls, local, session, loc, el, run,
    // What the page answers the store worker's busy check (true: its reload waits).
    busy: () => {
      let answer = null;
      calls.swMessage({ data: { type: 'mog-busy-check' }, ports: [{ postMessage: m => { answer = m; } }] });
      return answer && answer.busy;
    },
    direct: () => JSON.parse(run('JSON.stringify({ mode: direct.mode, sr: direct.sr, token: direct.token })')),
    note: () => { const n = el('pin-note'); return n.hidden ? null : n.innerHTML; }
  };
}

async function appProblems(srcOf) {
  const out = [];
  const bad = (s, got) => out.push(s + (got === undefined ? '' : ' :: ' + JSON.stringify(got).slice(0, 200)));
  const html = srcOf(T_FILE);
  let script;
  try { script = phoneScript(srcOf); } catch (e) { return ['the code did not load: ' + e.message]; }
  const Fk = loadFake(SRC(FAKE_FILE));
  const T = vm.runInNewContext('(' + /\r?\n {2}const T = (\{[\s\S]*?\r?\n {2}\});/.exec(html)[1] + ')');
  const msg = T.msg.srLinkExpired || {};
  const noteOk = n => !!n && n.indexOf('<span class="lang-en">' + msg.en.replace(/'/g, '&#39;') + '</span>') >= 0 &&
    n.indexOf('<span class="lang-es">' + msg.es.replace(/'/g, '&#39;') + '</span>') >= 0;
  if (!msg.en || !msg.es) return ['T.msg.srLinkExpired has no English or no Spanish'];
  const mint = (sb, key) => sb.handle('mog_sr_signin_new', { p_key: key, p_slug: SLUG, p_name: NAME }).data.code;
  const holdsCode = (p, code) => Array.from(p.local.values()).concat(Array.from(p.session.values())).some(v => String(v).indexOf(code) >= 0);

  try {
    // ---- The code leaves the address before the call; a sign-in ----
    let { sb, s, key } = makeStore(Fk);
    let code = mint(sb, key);
    const session = new Map([['mog_pin_session', '4444'], ['mog_pin_session_slug', SLUG],
                             ['mog_master_pin', '9999'], ['mog_master_active', '1']]);
    const local = new Map();
    const a = makePhone(script, sb, { hash: '#sr=' + code, session, local });
    const taken = a.run('srTakeCode_()');
    if (taken !== code) bad('srTakeCode_ answers the code from #sr=', taken);
    if (a.loc.hash !== '' || a.calls.replaced.join() !== '/mog-mobile/' + SLUG + '/') bad('the code leaves the address and the history (replaceState, no #)', a.calls.replaced);
    // A reload the store worker forces waits while the code is traded: it would
    // come back with the code used up and no session.
    const busyBefore = a.busy();
    const trading = a.run('srSignIn_')(taken);
    const busyDuring = a.busy();
    await trading;
    if (busyBefore !== false || busyDuring !== true || a.busy() !== false) {
      bad('the page answers the store worker\'s busy check while the code is traded, and only then', { busyBefore, busyDuring });
    }
    await settle();
    if (a.calls.hashAt.join() !== '') bad('the address held the code when mog_sr_signin was called', a.calls.hashAt);
    const d = a.direct();
    if (d.mode !== 'direct' || d.sr !== true || !d.token || a.run('state.pin') !== '') bad('signed in by Store Reports, with no PIN held', d);
    if (a.calls.sb.indexOf('mog_login') >= 0 || a.calls.pins.length) bad('a Store Reports sign-in sent a PIN', a.calls.sb);
    if (a.calls.after !== 1) bad('the app opens as after a PIN (proceedAfterAuth once)', a.calls.after);
    if (a.run('state.location') !== 'ZZ Rosslyn FOH' || a.run('state.isManagerMode') !== false) bad('the store\'s place, not manager mode', a.run('state.location'));
    const kept = JSON.parse(session.get('mog_sr_session') || 'null');
    if (!kept || kept.slug !== SLUG || kept.token !== d.token) bad('the tab keeps the session for a reload (this store\'s, its token)', kept);
    if (holdsCode(a, code)) bad('the code itself was kept on the device');
    if (session.has('mog_pin_session') || session.has('mog_pin_session_slug') || session.has('mog_master_pin') || session.has('mog_master_active')) {
      bad('a PIN or manager PIN the tab kept was not let go', Array.from(session.keys()));
    }
    if (local.get('mog_name_' + SLUG) !== NAME_CLEAN) bad('"Who\'s counting?" is the name Store Reports sent', local.get('mog_name_' + SLUG));
    if (a.calls.sb.indexOf('mog_people_join') < 0 || !s.people.has(NAME_CLEAN.toLowerCase())) bad('the name joins the store\'s list through mog_people_join', a.calls.sb);
    // It stays changeable as today: the same call the picker makes.
    await a.run('setCountingName_')('Bo');
    await settle();
    if (local.get('mog_name_' + SLUG) !== 'Bo' || !s.people.has('bo')) bad('the name can still be changed (setCountingName_)');
    if (!/const kept = setCountingName_\(name\);/.test(html)) bad('"Who\'s counting?" saves through setCountingName_');
    // A Store Reports session gets the live tick, like a PIN session.
    a.calls.sb.length = 0;
    a.run('liveTick_()');
    await settle();
    if (a.calls.sb.indexOf('mog_snapshot2') < 0) bad('the live tick reads for a Store Reports session', a.calls.sb);

    // ---- A reload resumes from the kept session ----
    const b = makePhone(script, sb, { session, local });
    const keptB = b.run('srSessionHere_()');
    await b.run('srResume_')(keptB);
    await settle();
    const db = b.direct();
    if (!keptB || db.mode !== 'direct' || db.sr !== true || db.token !== d.token || b.calls.after !== 1) bad('a reload resumes the kept session', { keptB, db, after: b.calls.after });
    if (b.calls.sb.join() !== 'mog_snapshot2') bad('a resume reads once with the token, nothing else', b.calls.sb);
    if (b.note() !== null) bad('a resume showed the PIN screen\'s note');
    // A read already on its way at start (the drain, before any sign-in) isn't the resume's.
    const b2 = makePhone(script, sb, { session, local });
    const keptB2 = b2.run('srSessionHere_()');
    // (Marked handled here too, so a planted defect that never awaits it can't stop the run.)
    b2.run("direct.snapFlight = Promise.reject(new Error('NOT_SIGNED_IN')).finally(function () { direct.snapFlight = null; });" +
           ' direct.snapFlight.catch(function () {});');
    if (keptB2) await b2.run('srResume_')(keptB2);
    await settle();
    if (!keptB2 || b2.direct().mode !== 'direct' || !session.has('mog_sr_session') || b2.calls.after !== 1) bad('a resume with a failing read already on its way still resumes', b2.direct());
    // Another store's kept session isn't this one's.
    const other = new Map([['mog_sr_session', JSON.stringify({ slug: 'rpr', token: 'tok' })]]);
    if (makePhone(script, sb, { session: other }).run('srSessionHere_()') !== null) bad('another store\'s Store Reports session is tried here');

    // ---- A session that ends mid-session: the PIN screen once, nothing more sent ----
    local.set('mog_t_draft_2026-12-09_Sysco', '{"ITEM-0001":2}');
    local.set('mog_t_save_queue', JSON.stringify([{ id: 'q1', vendor: 'Sysco', cycleDate: '2026-12-09', items: [{ id: 'ITEM-0001', onHand: 2 }] }]));
    sb.nowMs += 12 * 3600000 + 1000;
    b.calls.sb.length = 0;
    b.run('liveTick_()');
    await settle();
    if (!noteOk(b.note())) bad('a session that ends goes to the PIN screen with the line in English and Spanish', b.note());
    if (session.has('mog_sr_session') || b.direct().mode !== null || b.direct().sr !== false) bad('an ended session is let go', b.direct());
    if (b.calls.sb.join() !== 'mog_snapshot2' || b.calls.pins.length) bad('an ended session sends one read and never a PIN', b.calls.sb);
    if (!local.has('mog_t_draft_2026-12-09_Sysco') || !local.has('mog_t_save_queue') || local.get('mog_name_' + SLUG) !== 'Bo' || b.calls.wiped) {
      bad('an ended session keeps the drafts, unsent counts and name (it isn\'t a Sign out)');
    }
    b.calls.sb.length = 0;
    for (let i = 0; i < 3; i++) b.run('liveTick_()');
    let after = null;
    try { await b.run('api')('getDashboard'); } catch (e) { after = e.message; }
    await settle();
    if (b.calls.sb.length || after !== 'NOT_SIGNED_IN') bad('after the PIN screen nothing more is sent (no loop)', { sent: b.calls.sb, after });

    // ---- A reload after the session ended: the PIN screen with the line ----
    ({ sb, key } = makeStore(Fk));
    const s2 = new Map();
    const c = makePhone(script, sb, { session: s2 });
    await c.run('srSignIn_')(mint(sb, key));
    await settle();   // the name's join, before the clock moves
    sb.nowMs += 12 * 3600000 + 1000;
    const r = makePhone(script, sb, { session: s2 });
    await r.run('srResume_')(r.run('srSessionHere_()'));
    await settle();
    if (!noteOk(r.note()) || s2.has('mog_sr_session') || r.calls.after || r.calls.pins.length || r.calls.sb.join() !== 'mog_snapshot2') {
      bad('a reload whose session ended shows the PIN screen with the line, lets it go and sends no PIN', { sent: r.calls.sb, note: r.note() });
    }

    // ---- No signal at a reload: the PIN screen says so, the session stays ----
    ({ sb, key } = makeStore(Fk));
    const s3 = new Map();
    await makePhone(script, sb, { session: s3 }).run('srSignIn_')(mint(sb, key));
    await settle();
    sb.down = true;
    const n = makePhone(script, sb, { session: s3 });
    await n.run('srResume_')(n.run('srSessionHere_()'));
    sb.down = false;
    if (!s3.has('mog_sr_session') || n.el('pin-error').textContent !== 'pinNetworkError' || n.note() !== null || n.direct().mode !== null) {
      bad('no signal at a reload keeps the session and says there is no signal', { kept: s3.has('mog_sr_session'), err: n.el('pin-error').textContent });
    }
    await n.run('handlePinSubmit()');
    if (n.calls.reloads !== 1) bad('Sign in with nothing typed tries the kept Store Reports session again (a reload)', n.calls.reloads);

    // ---- A code that doesn't sign in: the PIN screen with the line ----
    for (const [what, prep] of [
      ['an expired code', (sbx, k) => { const cx = mint(sbx, k); sbx.nowMs += 61000; return cx; }],
      ['a used code', (sbx, k) => { const cx = mint(sbx, k); sbx.handle('mog_sr_signin', { p_slug: SLUG, p_code: cx }); return cx; }],
      ['a wrong code', () => 'f'.repeat(64)],
      ['a code that isn\'t 64 hex', () => 'not-a-code'],
      ['no signal', (sbx, k) => { sbx.down = true; return mint(sbx, k); }]
    ]) {
      const fresh = makeStore(Fk);
      const sx = new Map([['mog_pin_session', '4444'], ['mog_pin_session_slug', SLUG], ['mog_master_pin', '9999']]);
      const p = makePhone(script, fresh.sb, { session: sx });
      const cx = prep(fresh.sb, fresh.key);
      await p.run('srSignIn_')(cx);
      fresh.sb.down = false;
      if (!noteOk(p.note()) || p.direct().mode !== null || p.direct().sr || p.calls.after) bad(what + ': the PIN screen with the line, nothing signed in', p.note());
      if (sx.has('mog_sr_session') || sx.get('mog_pin_session') !== '4444') bad(what + ': nothing the tab kept is touched, nothing new kept');
      await p.run('handlePinSubmit()');
      if (p.calls.reloads) bad(what + ': Sign in with nothing typed signs in with what the tab kept, under a line that asks for the PIN');
      if (p.calls.pins.length) bad(what + ': a PIN was sent');
      if (what === 'a code that isn\'t 64 hex' && p.calls.sb.length) bad('a code that isn\'t 64 hex is sent', p.calls.sb);
    }
    // The address without a code, and the one-load stash the hashchange listener fills.
    const h = makePhone(script, sb, { hash: '#history' });
    if (h.run('srTakeCode_()') !== null || h.loc.hash !== '#history' || h.calls.replaced.length) bad('an address with no code is left alone');
    const st = new Map([['mog_sr_code', 'abc']]);
    const hs = makePhone(script, sb, { session: st });
    if (hs.run('srTakeCode_()') !== 'abc' || st.has('mog_sr_code')) bad('the code a hashchange kept for one load is taken, once');

    // ---- Sign out forgets the session ----
    ({ sb, key } = makeStore(Fk));
    const s4 = new Map();
    const o = makePhone(script, sb, { session: s4 });
    await o.run('srSignIn_')(mint(sb, key));
    await settle();
    o.run('signOut()');
    if (s4.has('mog_sr_session') || o.direct().sr || o.direct().mode !== null) bad('Sign out forgets the Store Reports session', Array.from(s4.keys()));

    // ---- A PIN sign-in is unchanged ----
    ({ sb, s, key } = makeStore(Fk));
    const s5 = new Map([['mog_sr_session', JSON.stringify({ slug: SLUG, token: 'old' })]]);
    const pp = makePhone(script, sb, { session: s5 });
    await pp.run('tryPin')(PIN);
    if (pp.calls.sb.join() !== 'mog_login' || pp.calls.pins.join() !== PIN || pp.run('state.pin') !== PIN) bad('a PIN signs in with mog_login alone', pp.calls.sb);
    if (s5.get('mog_pin_session') !== PIN || s5.get('mog_pin_session_slug') !== SLUG) bad('a PIN sign-in keeps the PIN for a reload, as before');
    if (s5.has('mog_sr_session') || pp.direct().sr !== false) bad('a PIN sign-in lets a kept Store Reports session go');
    sb.nowMs += 12 * 3600000 + 1000;
    pp.calls.sb.length = 0;
    pp.run('liveTick_()');
    await settle();
    if (pp.calls.sb.indexOf('mog_login') < 0 || pp.note() !== null) bad('a PIN session that ends signs in again with the PIN, no PIN screen', pp.calls.sb);
    // ---- A PIN changed in HQ under a phone signed in with the old one (audit #128) ----
    {
      const f = makeStore(Fk), s6 = new Map([['mog_master_active', '1']]);
      const c = makePhone(script, f.sb, { session: s6 });
      await c.run('tryPin')(PIN);
      c.run('otherDrain.notBefore = Infinity');   // the old PIN was refused at the other side
      f.s.pins.pin = '3333'; f.s.sessions.clear(); f.s.failCount = 0;
      for (let i = 0; i < 8; i++) { f.sb.nowMs += 10000; c.run('direct.snapAt = 0; liveTick_()'); await settle(); }
      if (f.s.failCount !== 1) bad('a PIN changed in HQ is sent once more, not at every tick', { failCount: f.s.failCount });
      const line = '<span class="lang-en">The store PIN was changed. Enter the new one.</span><span class="lang-es">El PIN de la tienda cambió. Escribe el nuevo.</span>';
      if (c.note() !== line) bad('a PIN changed in HQ: the PIN screen says so, in both languages', c.note());
      if (c.run('state.pin') || s6.has('mog_pin_session') || s6.has('mog_master_active')) bad('a PIN changed in HQ: the old one is let go, for a reload too', Array.from(s6.keys()));
      if (c.calls.wiped) bad('a PIN changed in HQ keeps this phone\'s drafts and unsent counts');
      if (c.run('otherDrain.notBefore') !== 0) bad('a PIN changed in HQ: the new one gets its own try at the other side');
      // The old PIN typed from habit, then the app hidden: sent once, then never again.
      try { await c.run('tryPin')(PIN); } catch (e) { /* refused */ }
      const tries = f.s.failCount;
      for (let i = 0; i < 3; i++) { await c.run("api('saveOnHand', { vendor: 'Sysco', items: [{ id: 'ITEM-0001', onHand: 1 }] }).catch(() => {})"); await settle(); }
      if (tries !== 2 || f.s.failCount !== 2 || c.run('state.pin')) bad('a refused PIN is kept and sent again by the next save', { tries, after: f.s.failCount });
      // A save and a read that find the session over together: one sign-in.
      const pair = makePhone(script, f.sb, {});
      f.s.pins.pin = PIN; f.s.failCount = 0;
      await pair.run('tryPin')(PIN);
      f.s.pins.pin = '3333'; f.s.sessions.clear();
      await Promise.all(["api('saveOnHand', { vendor: 'Sysco', items: [{ id: 'ITEM-0001', onHand: 1 }] })", 'direct.snapAt = 0, directSnapshot_()'].map(x => pair.run(x).catch(() => {})));
      if (f.s.failCount !== 1) bad('two calls that find the PIN changed send it ' + f.s.failCount + ' times');
      f.s.failCount = 0;
      // Two calls out with the old PIN; the second's refusal lands after the new PIN signed in.
      const late = makePhone(script, f.sb, {}), held = [];
      f.s.pins.pin = PIN;
      await late.run('tryPin')(PIN);
      f.s.pins.pin = '3333'; f.s.failCount = 0;
      const send = late.ctx.fetch;
      late.ctx.fetch = (u, o) => send(u, o).then(r => (JSON.parse(o.body).p_pin === PIN ? new Promise(y => held.push(() => y(r))) : r));
      const two = ['directLogin_()', 'directLogin_()'].map(x => late.run(x).catch(() => {}));
      await settle();
      held.shift()();
      await two[0];
      await late.run('tryPin')('3333');
      held.shift()();
      await two[1];
      if (late.direct().mode !== 'direct' || late.run('state.pin') !== '3333') bad('a late refusal of the old PIN ends the new sign-in', late.direct());
    }
    // ---- The manager PIN from the hub, tried when the store opens (audit #135) ----
    {
      const from = html.indexOf("  let masterPin = '';"), tail = html.slice(from, html.indexOf('\n})();', from));   // BOOT, from the kept PINs on
      const MGR = '9999', KEPT = [['mog_master_pin', MGR], ['mog_master_active', '1']];
      const shop = () => { const f = makeStore(Fk); f.s.pins.master = MGR; return f.sb; };
      let giveUp = null;   // set while a try is out for good (a network that hangs)
      // The store opened or reloaded in this tab, up to the app, the PIN screen or the hub.
      const open = async (sbx, sess, lang, onFetch) => {
        const p = makePhone(script, sbx, { session: sess }), send = p.ctx.fetch;
        if (onFetch) p.ctx.fetch = (u, o) => onFetch(() => send(u, o));
        Object.assign(p.ctx, { srCode: null, showMainApp: async () => { p.el('screen-pin').style.display = 'none'; }, playTransitionAnimation: work => work });
        p.ctx.state.lang = lang || 'en';
        p.run('t = k => T.msg[k][state.lang]; (function () {' + tail + '\n})();');
        const there = () => giveUp || p.loc.href || p.calls.after || p.el('screen-pin').style.display === 'flex';
        for (const end = Date.now() + 2000; !there() && Date.now() < end;) await new Promise(r => setImmediate(r));
        p.type = pin => { p.el('pin-input').value = pin; return p.run('handlePinSubmit()'); };
        p.is = () => [p.loc.href ? 'hub' : p.el('screen-pin').style.display === 'flex' ? 'PIN screen' : 'app', p.run('state.isManagerMode') ? 'manager' : 'store',
                      'kept: ' + ['mog_master_pin', 'mog_master_active', 'mog_pin_session'].map(k => sess.get(k) || '-').join(' ')].join(', ');
        return p;
      };
      for (const [what, on, off, want] of [
        ['no signal', x => { x.down = true; }, x => { x.down = false; }, 'pinNetworkError'],
        ['a garbled answer', x => { x.httpFor.mog_login = 502; }, x => { delete x.httpFor.mog_login; }, 'pinServerHiccup'],
        ['the store locked', x => { x.stores.get(SLUG).lockedUntil = x.nowMs + 290000; }, x => { x.nowMs += 300000; }, 'pinLockedError']
      ]) {
        for (const lang of ['en', 'es']) {
          const sbx = shop(), sess = new Map(KEPT);
          on(sbx);
          const p = await open(sbx, sess, lang), line = p.el('pin-error').textContent;
          if (p.is() !== 'PIN screen, store, kept: 9999 1 -' || p.run('state.pin')) bad('#135 a manager PIN with ' + what + ': the PIN screen, the PIN kept, nothing signing in behind it', p.is() + ' ' + p.run('state.pin'));
          if (line !== T.msg[want][lang].replace('{minutes}', '5')) bad('#135 the PIN screen doesn\'t say ' + what + ' (' + lang + ')', line);
          off(sbx);
          const r = await open(sbx, sess, lang);
          if (r.is() !== 'app, manager, kept: 9999 1 -') bad('#135 after ' + what + ' a reload signs the manager in, nothing typed', r.is());
          await p.type('');
          if (p.calls.reloads !== 1) bad('#135 ' + what + ': Sign in with nothing typed tries the kept PIN again (a reload)', p.calls.reloads);
          // A store PIN typed there that gets the same answer: the reload after it asks for a PIN.
          on(sbx);
          const sess2 = new Map(KEPT), q = await open(sbx, sess2, lang);
          await q.type(PIN);
          const now = q.is() + ' | ' + q.el('pin-error').textContent;
          off(sbx);
          const later = await open(sbx, sess2, lang);
          if (now !== 'PIN screen, store, kept: - - - | ' + line || later.is() !== 'PIN screen, store, kept: - - -' || later.calls.pins.length) {
            bad('#135 a store PIN typed over the kept manager PIN with ' + what + ': a reload doesn\'t open manager mode', { now, later: later.is(), sent: later.calls.pins });
          }
        }
      }
      // Refused: back to the hub, as before.
      let sbx = shop(), sess = new Map([['mog_master_pin', '5555'], ['mog_master_active', '1']]);
      let p = await open(sbx, sess);
      if (p.loc.href !== '../?master_failed=1' || p.is() !== 'hub, store, kept: - - -') bad('#135 a refused manager PIN is forgotten and the hub says so', p.is());
      // A store's own PIN typed in the hub's manager box: a store sign-in, and the hub's manager mode is over.
      sbx = shop(); sess = new Map([['mog_master_pin', PIN], ['mog_master_active', '1']]);
      p = await open(sbx, sess);
      if (p.is() !== 'app, store, kept: - - ' + PIN) bad('#135 a store PIN from the hub\'s manager box stays kept as the manager\'s', p.is());
      // Kept with no signal, then a PIN typed on that screen: the last sign-in is what a reload comes back as.
      for (const [kept, slip, typed, want] of [[MGR, '', PIN, 'app, store, kept: - - ' + PIN], ['5555', '', MGR, 'app, manager, kept: 9999 1 -'],
                                               [MGR, '7777', MGR, 'app, manager, kept: 9999 1 -']]) {
        sbx = shop(); sess = new Map([['mog_master_pin', kept], ['mog_master_active', '1']]);
        sbx.down = true;
        p = await open(sbx, sess);
        if (slip) await p.type(slip);
        sbx.down = false;
        await p.type(typed);
        const now = p.is(), later = (await open(sbx, sess)).is();
        if (now !== want || later !== want) bad('#135 ' + typed + ' typed over a kept ' + kept + (slip ? ' after ' + slip + ' got no answer' : '') + ': that sign-in, after a reload too', { now, later });
      }
      // A store PIN's own try still out (a network that hangs) when the page is loaded again.
      sbx = shop(); sess = new Map(KEPT);
      sbx.down = true;
      p = await open(sbx, sess);
      sbx.down = false;
      p.ctx.fetch = () => new Promise(() => {});
      p.type(PIN);
      p = await open(sbx, sess);
      if (p.is() !== 'PIN screen, store, kept: - - -') bad('#135 a reload while a typed store PIN is still out opens manager mode', p.is());
      // The kept PIN's last try still out (a network that hangs) when a PIN typed meanwhile signs in.
      const hanging = () => {
        let n = 0;
        giveUp = null;
        return open(shop(), new Map(KEPT), 'en', send => (++n < 3 ? Promise.reject(new TypeError('Failed to fetch')) : n === 3 ? new Promise((yes, no) => { giveUp = no; }) : send()));
      };
      for (const typed of [PIN, MGR]) {
        p = await hanging();
        await p.type(typed);
        const now = p.is();
        giveUp(new TypeError('Failed to fetch'));
        await settle();
        if (now.indexOf('app') !== 0 || p.is() !== now || p.run('state.pin') !== typed) bad('#135 the kept PIN\'s last try ends the sign-in typed meanwhile', { now, after: p.is() });
      }
      // The same with half a PIN in the box, then with a wrong one just answered.
      for (const [typed, tap, want] of [['99', false, '9999 1 - | 99 | ' + T.msg.pinNetworkError.en], ['7777', true, '- - - |  | ' + T.msg.pinError.en]]) {
        p = await hanging();
        if (tap) await p.type(typed); else p.el('pin-input').value = typed;
        giveUp(new TypeError('Failed to fetch'));
        await settle();
        const now = p.is() + ' | ' + p.el('pin-input').value + ' | ' + p.el('pin-error').textContent;
        if (now !== 'PIN screen, store, kept: ' + want) bad('#135 what was typed or answered stays when the kept PIN\'s last try ends', now);
      }
      // "Wrong PIN", the box emptied and in focus: Enter once more is no way into manager mode.
      await p.type('');
      if (p.calls.reloads) bad('#135 Enter in the emptied box after a wrong PIN loads the page again', p.calls.reloads);
      // The line names the button as it reads.
      const label = /id="pin-submit"[^>]*>\s*<span class="lang-en">([^<]+)<\/span><span class="lang-es">([^<]+)<\/span>/.exec(html) || [];
      if (T.msg.pinServerHiccup.en.indexOf('Tap ' + label[1] + ' again') < 0 || T.msg.pinServerHiccup.es.indexOf('Toca ' + label[2] + ' otra vez') < 0) {
        bad('#135 the hiccup line asks for a button that isn\'t there', { label: label.slice(1), line: T.msg.pinServerHiccup });
      }
    }
    const w = makePhone(script, sb, {});
    const fails = s.failCount;
    let wrong = null;
    try { await w.run('tryPin')('0000'); } catch (e) { wrong = e.message; }
    if (wrong !== 'Invalid PIN' || s.failCount !== fails + 1) bad('a wrong PIN still counts toward the lockout', { wrong, failCount: s.failCount });
    const z = makePhone(script, sb, {});
    z.run('liveTick_()');
    await settle();
    if (z.calls.sb.length) bad('the live tick runs before anyone signed in', z.calls.sb);
  } catch (e) {
    bad('crashed: ' + (e.stack || e).toString().split('\n').slice(0, 3).join(' | '));
  }

  // ---- The list left open when a sign-in ended (showMainApp) ----
  for (const [dateStr, sent] of [['2026-12-09', 1], ['2026-12-08', 0]]) {
    const cx = { window: { location: { hash: '' } }, state: { countContext: { dateStr, dirty: { A: 7 } } }, sent: 0, directCycleDate_: () => '2026-12-09',
      flushDirtyToServer() { cx.sent += cx.state.countContext ? 1 : 0; return new Promise(y => { cx.landed = y; }); }, $: () => ({ style: {} }), document: { documentElement: { classList: { add() {}, remove() {} } } },
      updateRail_() {}, manageGuard_: () => null, managePageFor_: () => '', tabs: 0, switchTab: async () => { cx.tabs++; }, MANAGE_PAGES_: {}, setTimeout() {}, openNamePickerIfNeeded_() {} };
    vm.createContext(cx);
    vm.runInContext(slices(html, ['showMainApp', 'countsAreDirty_']), cx);
    cx.showMainApp();
    if (cx.sent !== sent || cx.state.countContext !== null) bad('counts left unsaved from ' + dateStr + ' at a sign-in on 2026-12-09: ' + (sent ? 'not sent' : 'sent into the new day') + ', or the list stays open', { sent: cx.sent });
    if (sent && cx.tabs) bad('Today loads before the unsaved counts are in, so their list shows the ones before');
    if (cx.landed) cx.landed();
    await settle();
    if (cx.tabs !== 1) bad('Today loads once after a sign-in', cx.tabs);
  }
  if (html.indexOf("document.visibilityState === 'hidden' && directSignedIn_() && countsAreDirty_()") < 0) bad('hiding the app on the PIN screen sends or queues counts');

  // ---- BOOT, the <head> splash and the markup ----
  const boot = html.slice(html.indexOf('  // BOOT'));
  const at = t => boot.indexOf(t);
  const order = ['const srCode = srTakeCode_();', 'setLang(state.lang);', 'let masterPin', 'const sessionPin = pinSessionHere_();',
                 'const srKept = srSessionHere_();', 'if (srCode !== null) {', 'srSignIn_(srCode);', '} else if (masterPin) {',
                 'tryPin(masterPin)', '} else if (sessionPin) {', 'tryPin(sessionPin)', '} else if (srKept) {', 'srResume_(srKept);'];
  for (let i = 0; i < order.length; i++) {
    if (at(order[i]) < 0) bad('BOOT has ' + order[i]);
    else if (i && at(order[i]) < at(order[i - 1])) bad('BOOT has ' + order[i] + ' after ' + order[i - 1]);
  }
  if (at('direct.onSrEnd = srSessionEnded_;') < 0) bad('BOOT sends an ended Store Reports session to the PIN screen');
  if (!/addEventListener\('hashchange', function \(\) \{\r?\n\s*const code = srTakeCode_\(\);[\s\S]{0,200}sessionStorage\.setItem\('mog_sr_code', code\);[\s\S]{0,120}location\.reload\(\);/.test(boot)) {
    bad('the same link in a tab already on the page takes the code and loads again');
  }
  const head = (/<script>([\s\S]*?)<\/script>/.exec(html) || [])[1] || '';
  if (head.indexOf("getItem('mog_sr_session')") < 0 || head.indexOf("getItem('mog_sr_code')") < 0 || head.indexOf("'#sr='") < 0) bad('the splash shows while a Store Reports sign-in signs in');
  if (!/<p class="pin-note" id="pin-note" role="status" hidden><\/p>/.test(html)) bad('the PIN screen has its note line, hidden');
  return out;
}

// ---------------------------------------------------------------------------
const SCHEMA_CONTROLS = [
  { name: 'a code that clears the PIN lockout', file: SQL_FILE,
    find: '  update mog.sr_signins set used_at = now() where code_hash = c.code_hash;',
    replace: '  update mog.stores set fail_count = 0 where slug = s.slug;\n  update mog.sr_signins set used_at = now() where code_hash = c.code_hash;' },
  { name: 'the key function granted', file: SQL_FILE,
    find: "    'public.mog_sr_signin(text, text)'\n  ] loop", replace: "    'public.mog_sr_signin(text, text)',\n    'mog.sr_signin_new_key()'\n  ] loop" },
  { name: 'a session for a manager', file: SQL_FILE,
    find: "s.slug, 'store', now() + interval '12 hours');", replace: "s.slug, 'master', now() + interval '12 hours');" },
  { name: 'the word the connector refuses', file: SMOKE_FILE,
    find: '-- Every row should say PASS.\n-- ====', replace: '-- Every row should say PASS; delete nothing.\n-- ====' }
];
const FAKE_CONTROLS = [
  { name: 'the fake takes a used code', find: 'c.usedAt !== null || ', replace: '' },
  { name: 'the fake clears the PIN lockout on a code', find: '  c.usedAt = this.nowMs;\n', replace: '  c.usedAt = this.nowMs;\n  s.failCount = 0;\n' }
];
const APP_CONTROLS = [
  { name: 'the code stays in the address until after the call',
    find: "      try { history.replaceState(null, '', window.location.pathname + window.location.search); }\n      catch (e) { /* the code works once, for 60 seconds, either way */ }\n",
    replace: '' },
  { name: 'a code that isn\'t 64 hex is sent', find: "    if (!/^[0-9a-f]{64}$/.test(c)) throw new Error('SIGNIN_EXPIRED');\n", replace: '' },
  { name: 'no name from Store Reports', find: '    if (data.srName) setCountingName_(data.srName);\n', replace: '' },
  { name: 'the name kept but never joined',
    find: "        const joined = await api('joinPerson', { name: name });\n        if (joined && joined.name) setLiveName_(joined.name);",
    replace: '        const joined = null;' },
  { name: 'the session not kept for a reload',
    find: "      sessionStorage.setItem('mog_sr_session', JSON.stringify({ slug: storeSlug_(), token: direct.token }));\n", replace: '' },
  { name: 'the code kept on the device', find: '    srSignedIn_(data);\n    if (data.srName)',
    replace: "    sessionStorage.setItem('mog_sr_last', code);\n    srSignedIn_(data);\n    if (data.srName)" },
  { name: 'a kept PIN not let go', find: "      sessionStorage.removeItem('mog_pin_session');\n      sessionStorage.removeItem('mog_pin_session_slug');\n      sessionStorage.removeItem('mog_pin_session_sib');\n      sessionStorage.removeItem('mog_master_pin');",
    replace: "      sessionStorage.removeItem('mog_master_pin');" },
  { name: 'a failed code shows no line', find: "      showPinScreen('srLinkExpired');\n      return;", replace: '      showPinScreen();\n      return;' },
  { name: 'an ended session calls no one', find: "      if (typeof direct.onSrEnd === 'function') direct.onSrEnd();\n", replace: '' },
  { name: 'an ended session falls to the PIN check', find: '    if (direct.sr && !state.pin) {', replace: '    if (false) {' },
  { name: 'an ended session wipes the phone like Sign out', find: '    srForget_();\n    srLetGo_();\n    state.cache.dashboard = null;',
    replace: '    srForget_();\n    srLetGo_();\n    clearAllOfflineState_();\n    state.cache.dashboard = null;' },
  { name: 'no signal at a reload forgets the session',
    find: "      if (offline || String((err && err.message) || '').indexOf('BAD_JSON') === 0) {", replace: '      if (false) {' },
  { name: 'a resume takes a read already on its way',
    find: '        if (direct.snapFlight) await direct.snapFlight.catch(function () { /* not this session\'s */ });\n', replace: '' },
  { name: 'Sign out keeps the session',
    find: "    // And the session Store Reports gave this tab, for the same reason.\n    try { sessionStorage.removeItem('mog_sr_session'); } catch (e) { /* non-fatal */ }\n",
    replace: '' },
  { name: 'a PIN sign-in keeps an old Store Reports session',
    find: "    direct.sr = false;\n    try { sessionStorage.removeItem('mog_sr_session'); } catch (e) { /* non-fatal */ }\n    // The PIN is held",
    replace: '    // The PIN is held' },
  { name: 'the live tick needs a PIN again',
    find: '    if (!directSignedIn_()) return;   // a PIN, or a Store Reports session (schema v38)',
    replace: "    if (direct.mode !== 'direct' || !state.pin) return;" },
  { name: 'BOOT tries the kept PINs before the code',
    find: "  if (srCode !== null) {\n    // Store Reports' link (srCode, taken at the top of BOOT): before the\n    // manager PIN and the kept PIN.\n    srSignIn_(srCode);\n  } else if (masterPin) {",
    replace: '  if (masterPin) {' },
  { name: 'the worker\'s reload not held off while the code is traded',
    find: 'const busy = countsAreDirty_() || !!state.recipientsDirty || !!state.srSigningIn || !!manageGuard_();',
    replace: 'const busy = countsAreDirty_() || !!state.recipientsDirty || !!manageGuard_();' },
  { name: 'the busy flag never raised', find: '    state.srSigningIn = true;   // until the session is kept (wireSwBusyProtocol_)\n', replace: '' },
  { name: 'a PIN changed in HQ is sent at every tick (#128)',
    find: "const refused = body.error === 'Invalid PIN' && state.pin === pin;", replace: 'const refused = false;' },
  { name: 'a late refusal ends a newer sign-in (#128)', find: "body.error === 'Invalid PIN' && state.pin === pin;", replace: "body.error === 'Invalid PIN';" },
  { name: 'a PIN refused on the PIN screen is kept', find: "    if (refused) state.pin = '';", replace: "    if (refused && direct.mode === 'direct') state.pin = '';" },
  { name: 'calls out together each sign in', find: '(direct.loginFlight || (direct.loginFlight = directLogin_()', replace: '((direct.loginFlight = directLogin_()' },
  { name: 'yesterday\'s unsaved counts go into today', find: 'open && countsAreDirty_() && open.dateStr === directCycleDate_() ?', replace: 'open && countsAreDirty_() ?' },
  { name: 'Today loads before the unsaved counts are in', find: "(sending ? sending.then(function () { return switchTab('today'); }) : switchTab('today'))", replace: "switchTab('today')" },
  { name: 'the list stays open past a sign-in', find: '    state.countContext = null;\n    $(\'screen-pin\')', replace: '    $(\'screen-pin\')' },
  { name: 'a changed PIN shows Store Reports\' line (#128)', find: "    showPinScreen(note || 'srLinkExpired');", replace: "    showPinScreen('srLinkExpired');" },
  { name: 'the old PIN kept for a reload (#128)', find: "    try {\n      sessionStorage.removeItem('mog_pin_session');\n      sessionStorage.removeItem('mog_master_pin');\n      sessionStorage.removeItem('mog_master_active');\n    } catch (e) { /* non-fatal */ }\n    showPinScreen(note",
    replace: '    showPinScreen(note' },
  { name: 'a manager with no signal is told the code was wrong (#135)', find: "        if (err.message !== 'Invalid PIN') {\n          state.pin = '';", replace: "        if (false) {\n          state.pin = '';" },
  { name: 'the PIN screen doesn\'t say why (#135)', find: "          $('pin-error').textContent = said || pinErrorText_(err);\n", replace: '' },
  { name: 'the kept manager PIN signs in behind the PIN screen (#135)', find: "          state.pin = '';   // nothing signs in behind the PIN screen\n", replace: '' },
  { name: 'a store PIN from the hub\'s manager box stays kept as the manager\'s (#135)',
    find: "        sessionStorage.removeItem('mog_master_pin');\n        sessionStorage.removeItem('mog_master_active');\n        sessionStorage.setItem('mog_pin_session', pin);",
    replace: "        sessionStorage.setItem('mog_pin_session', pin);" },
  { name: 'a manager PIN typed over a wrong kept one is lost at a reload (#135)',
    find: "          sessionStorage.setItem('mog_master_pin', pin);\n", replace: '' },
  { name: 'a manager PIN typed after a slip got no answer is lost at a reload (#135)',
    find: "        sessionStorage.setItem('mog_master_pin', '');\n", replace: "        sessionStorage.removeItem('mog_master_pin');\n" },
  { name: 'the hub doesn\'t know that manager is back (#135)', find: "          sessionStorage.setItem('mog_master_active', '1');\n", replace: '' },
  { name: 'a store PIN with no answer yet reloads as the manager (#135)',
    find: 'if (kept && kept !== pin) {', replace: 'if (false) {' },
  { name: 'the manager PIN is let go only once another PIN is answered (#135)',
    find: "      const kept = sessionStorage.getItem('mog_master_pin');\n",
    replace: "      await tryPin(pin).catch(() => {});\n      const kept = sessionStorage.getItem('mog_master_pin');\n" },
  { name: 'the hub still says manager mode after another PIN (#135)',
    find: "        sessionStorage.setItem('mog_master_pin', '');\n        sessionStorage.removeItem('mog_master_active');\n", replace: "        sessionStorage.setItem('mog_master_pin', '');\n" },
  { name: 'Sign in with nothing typed does nothing over a kept manager PIN (#135)',
    find: "(sessionStorage.getItem('mog_master_pin') || srSessionHere_())", replace: '(srSessionHere_())' },
  { name: 'Sign in with nothing typed does nothing over a kept Store Reports session',
    find: "(sessionStorage.getItem('mog_master_pin') || srSessionHere_())", replace: "(sessionStorage.getItem('mog_master_pin'))" },
  { name: 'Enter after a wrong PIN loads the page again (#135)',
    find: "(sessionStorage.getItem('mog_master_pin') || srSessionHere_())", replace: 'true' },
  { name: 'nothing typed signs in under an expired link', find: '      if (!pin && errEl.textContent && (', replace: '      if (!pin && (' },
  { name: 'the hiccup line in Spanish names another button', find: "Toca Entrar otra vez.' }", replace: "Toca Iniciar sesión otra vez.' }" },
  { name: 'the kept PIN\'s last try ends a sign-in typed meanwhile (#135)', find: "        if ($('pin-submit').disabled) return;\n", replace: '' },
  { name: 'the kept PIN\'s last try wipes half a PIN typed (#135)', find: "          $('pin-input').value = typed;\n", replace: '' },
  { name: 'the kept PIN\'s last try hides the answer a typed PIN got (#135)', find: 'said || pinErrorText_(err)', replace: 'pinErrorText_(err)' },
  { name: 'the PIN screen\'s line in English only',
    find: "'</span><span class=\"lang-es\">' + escapeHtml(m.es) + '</span>'", replace: "'</span>'" }
];

(async () => {
  try {
    const sql = SRC(SQL_FILE), smoke = SRC(SMOKE_FILE), fake = SRC(FAKE_FILE), html = SRC(T_FILE);
    report('schema: the two entry points and only they are granted; a code is a 60-second sha256; a session is mog_login\'s; ' +
           'the lockout is never named; nothing the connector refuses', schemaProblems(sql, smoke));
    report('fake: the key, the store, the code (once, 60 seconds, its own store), the PIN\'s answer plus srName, the lockout untouched',
           fakeProblems(fake));
    report('app: the code leaves the address first; a sign-in with no PIN, kept for a reload, under Store Reports\' name; ' +
           'a failed code or an ended session shows the PIN screen with the line once; Sign out forgets it; PIN sign-in unchanged',
           await appProblems(file => (file === T_FILE ? html : SRC(file))));

    const plantIn = (text, c) => F.plant(text, c.find, c.replace);
    let missed = 0;
    const bite = (name, res) => {
      if (res.length) console.log(`PASS  control "${name}" bites (${String(res[0]).slice(0, 110)})`);
      else { missed++; console.log(`FAIL  control "${name}" did NOT bite`); }
    };
    for (const c of SCHEMA_CONTROLS) {
      let res;
      try { res = c.file === SQL_FILE ? schemaProblems(plantIn(sql, c), smoke) : schemaProblems(sql, plantIn(smoke, c)); }
      catch (e) { console.log(`FAIL  control "${c.name}" crashed: ${e.message}`); missed++; continue; }
      bite(c.name, res);
    }
    for (const c of FAKE_CONTROLS) {
      let res;
      try { res = fakeProblems(plantIn(fake, c)); }
      catch (e) { res = ['threw: ' + e.message]; }
      bite(c.name, res);
    }
    for (const c of APP_CONTROLS) {
      let res;
      try {
        const planted = plantIn(html, c);
        res = await appProblems(file => (file === T_FILE ? planted : SRC(file)));
      } catch (e) { console.log(`FAIL  control "${c.name}" crashed: ${e.message}`); missed++; continue; }
      bite(c.name, res);
    }
    if (missed) failed++;
    const total = SCHEMA_CONTROLS.length + FAKE_CONTROLS.length + APP_CONTROLS.length;
    if (!missed) console.log('PASS  all ' + total + ' planted defects caught');
    console.log(failed ? `sr_signin: ${failed} FAILED` : 'sr_signin: ALL PASS');
    process.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('FAIL  threw: ' + (e.stack || e));
    console.log('sr_signin: 1 FAILED');
    process.exit(1);
  }
})();
