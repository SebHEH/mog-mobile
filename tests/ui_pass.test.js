'use strict';
// GATE: the UI pass (app v0.45.0, store cache v92; designs approved from the
// mockups, 2026-12-21). The real functions, sliced from template/index.html,
// run with stubs for the screen around them. Checks:
//   - the count screen's bar: "n of total counted" (blank isn't counted, 0
//     is), Save for later and Review order wired to the old handlers, the bar
//     last on the screen and the old block and buttons gone; the number and
//     line follow each count (paintProgress_), in English and Spanish
//   - Today's "To check in": one open shows its card as before; two or more
//     show one summary card ("3 to check in from Elpis", "2 to check in" from
//     two vendors), the oldest day and its days waiting by the phone's today,
//     Show n / Hide in place, remembered while the app runs
//   - Exit manager asks first, and only Exit manager leaves; the button opens
//     the question, not the exit
//   - Settings' Counting as with no name (none or skipped): "No name yet" in
//     red and a Pick your name button in the row that opens the sheet
//   - a vendor card: a real button on the name with the vendor, items, cutoff
//     and status as its label, stretched over the card, the card's own
//     buttons above it, never a button inside a button
//   - the cutoff chips: their own background, at least 4.5:1
//   - the PIN screen: a label for the field, a wrong PIN empties it and puts
//     the cursor back, the line right under it; it names the place alone (no
//     BOH / FOH), and Sign in works again after a sign-out (app v0.46.0)
//   - every new string in EN and ES; nothing moves under reduced motion
//   - the text on Roll Play's green and Teas'n You's gold buttons: at least
//     4.5:1, and never white by hand, in the app and in Manage's messages (2026-12-25)
// Each has a planted-defect control.
//
// Run bare: node tests/ui_pass.test.js. A passing run ends with "ui_pass: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const NOW = Date.parse('2026-12-21T17:00:00Z');   // Monday Dec 21 in every US zone and UTC
const NEW_KEYS = ['countedOf', 'saveForLater', 'hsSumFrom', 'hsSum', 'hsOldest', 'hsOldest1', 'hsShowN', 'hsHide',
  'noNameYet', 'pickYourName', 'mgrExitTitle', 'mgrExitMsg', 'mgrExitStay', 'mgrExit'];

class FixedDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
const escapeHtml = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// The app's own T table, so the strings checked are the shipped ones.
function tableOf(template) {
  const m = /\n {2}const T = (\{[\s\S]*?\n {2}\});\n/.exec(template);
  if (!m) throw new Error('the T table was not found');
  return vm.runInNewContext('(' + m[1] + ')');
}

// A screen element; $ hands out the ones its view's HTML names by id.
function el(id) {
  const e = { id, innerHTML: '', textContent: '', value: '', hidden: false, disabled: false, attrs: {}, on: {}, focused: false, style: {},
    addEventListener(ev, fn) { (e.on[ev] = e.on[ev] || []).push(fn); },
    setAttribute(k, v) { e.attrs[k] = String(v); }, getAttribute(k) { return k in e.attrs ? e.attrs[k] : null; },
    querySelectorAll: () => [], querySelector: () => null, focus() { e.focused = true; },
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } } };
  return e;
}
function dom(viewId) {
  const view = el(viewId), made = {};
  const $ = id => (id === viewId ? view
    : view.innerHTML.indexOf('id="' + id + '"') >= 0 ? (made[id] = made[id] || el(id)) : (made[id] || null));
  return { view, made, $ };
}
function base(template, lang) {
  const T = tableOf(template);
  const state = { lang: lang || 'en' };
  return { T, state, String, Object, JSON, Math, Number, Array, Set, Promise, console: { log() {}, warn() {}, error() {} },
    t: k => (T.msg[k] && T.msg[k][state.lang]) || k, escapeHtml };
}
function run(template, ctx, fns) { vm.createContext(ctx); vm.runInContext(slices(template, fns), ctx); return ctx; }

// ---- 1. The count bar ----
function countProblems(template, bad) {
  const items = [{ id: 'A', name: 'Rice', onHand: 0 }, { id: 'B', name: 'Nori', onHand: 5 }, { id: 'C', name: 'Salt', onHand: null },
                 { id: 'D', name: 'Soy', onHand: '' }];
  for (const lang of ['en', 'es']) {
    const d = dom('view-count');
    const c = Object.assign(base(template, lang), {
      $: d.$, direct: { mode: 'direct' },
      onReviewClick() {}, onSaveContinueClick() {}, onCountInputChange() {}, onStepperClick() {}, openItemSheet_() {},
      openAddItemSheet_() {}, showBackupHere_() {}, onOverridePickTap_() {}, renderLiveBanner_() {}, setTitle() {},
      listSplit_: x => ({ shown: x.items, away: new Set(), elsewhere: [], backups: [] }),
      overridePickerHtml_: () => '', hsIsVendor_: () => false, hsHeld_: () => false, backupLineFor_: () => '',
      computeSuggested: () => null, fmtQty_: String, homeList_: () => '', hsAvailable_: () => null,
      elsewhereHtml_: () => '', elseSig_: () => '', backupSectionHtml_: () => '', bkSig_: () => ''
    });
    c.state.countContext = { vendor: 'Sysco', items: items.map(x => Object.assign({}, x)) };
    run(template, c, ['renderCount', 'countedIn_', 'countBarHtml_']);
    c.renderCount();
    const h = d.view.innerHTML;
    const want = lang === 'en' ? ['2 of 4', '>counted<', '>Save for later<', '>Review order<'] : ['2 de 4', '>contados<', '>Guardar para después<', '>Revisar pedido<'];
    for (const w of want) if (h.indexOf(w) < 0) bad('count bar (' + lang + '): no "' + w + '" in it: ' + h.slice(h.indexOf('count-bar'), h.indexOf('count-bar') + 400));
    const at = h.indexOf('class="count-bar"');
    if (at < 0 || h.indexOf('id="save-continue-btn"') < at || h.indexOf('id="review-btn"') < at) bad('count bar: the two buttons are not in the bar');
    if (h.indexOf('id="qe-add-btn"') < 0 || h.indexOf('id="qe-add-btn"') > at || h.lastIndexOf('class="item"') > at) bad('count bar: not last on the screen, under "+ Add an item"');
    if (h.indexOf('count-progress') >= 0 || (h.match(/id="review-btn"/g) || []).length !== 1 || (h.match(/id="save-continue-btn"/g) || []).length !== 1)
      bad('count bar: the old top block or the old buttons are still there');
    const on = id => ((d.made[id] && d.made[id].on.click) || [])[0];
    if (on('review-btn') !== c.onReviewClick) bad('count bar: Review order is not onReviewClick');
    if (on('save-continue-btn') !== c.onSaveContinueClick) bad('count bar: Save for later is not onSaveContinueClick');
  }
  // Live: the number and the line follow each count.
  const num = el('num'), line = el('line');
  const bar = { querySelector: s => (s === '.cb-num' ? num : s === '.cb-line span' ? line : null) };
  const view = { querySelector: s => (s === '.count-bar' ? bar : null) };
  const its = items.map(x => Object.assign({}, x));
  const p = Object.assign(base(template, 'en'), { $: () => view, shownItems_: () => its });
  p.state.countContext = {};
  run(template, p, ['paintProgress_', 'countedIn_']);
  its[2].onHand = 3;
  p.paintProgress_();
  if (num.textContent !== '3 of 4' || line.style.transform !== 'scaleX(0.75)') bad('count bar: a new count shows ' + JSON.stringify([num.textContent, line.style.transform]) + ', not 3 of 4 and three quarters');
  if (!/\.count-bar \{\s*position: sticky; bottom: 0;/.test(template)) bad('count bar: not pinned (position: sticky; bottom: 0)');
}

// ---- 2. To check in ----
function checkInProblems(template, bad) {
  const el1 = (id, day) => ({ id, number: 'EL-000' + id, held: true, heldVendor: 'Elpis', status: 'ordered', cycleDate: day, lines: [{ cases: 1 }] });
  const hs1 = { id: 9, number: 'HS-0009', status: 'shipped', cycleDate: '2026-12-20', shippedAt: '2026-12-20T15:00:00Z', lines: [{ cases: 2, casesShipped: 2 }] };
  const make = orders => {
    const d = dom('x');
    const c = Object.assign(base(template, 'en'), { Date: FixedDate, $: d.$, fmtQty_: String,
      direct: { mode: 'direct', live: { hs: { vendor: 'Happy Supply', orders } } } });
    run(template, c, ['hs_', 'hsYmd_', 'hsDay_', 'hsCheckIns_', 'hsCheckedToday_', 'hsCheckInVendor_', 'hsCheckInMeta_', 'hsCheckInHtml_',
                      'localYmd_', 'todayStr_', 'hsCheckInSumHtml_', 'hsToggleText_', 'hsToggleCheckIns_']);
    return { c, d };
  };
  // One: its card, as before.
  let { c } = make([el1(1, '2026-12-18')]);
  let h = c.hsCheckInHtml_();
  if (h.indexOf('checkin-sum') >= 0 || h.indexOf('checkin-list') >= 0 || h.indexOf('data-hs-receive="1"') < 0) bad('check in: one open does not show its own card: ' + h);
  // Three from Elpis: one summary card, the cards hidden under it.
  const m = make([el1(2, '2026-12-20'), el1(1, '2026-12-18'), el1(3, '2026-12-19')]);
  c = m.c;
  h = c.hsCheckInHtml_();
  for (const w of ['3 to check in from Elpis', 'Oldest Fri, Dec 18: 3 days waiting', '>Show 3<', 'aria-expanded="false"', 'class="checkin-list" id="hs-checkin-list" hidden'])
    if (h.indexOf(w) < 0) bad('check in: three from Elpis lack "' + w + '": ' + h.slice(0, 700));
  if ((h.match(/class="checkin-card checkin-sum"/g) || []).length !== 1) bad('check in: not exactly one summary card');
  const list = h.indexOf('id="hs-checkin-list"');
  if (!(h.indexOf('data-hs-receive="1"') > list && h.indexOf('data-hs-receive="3"') > list)) bad('check in: the cards are not under Show');
  // Show, Hide, and remembered for the next draw.
  m.d.view.innerHTML = h;
  const btn = el('t'); btn.setAttribute('data-hs-toggle', '3');
  c.hsToggleCheckIns_(btn);
  const lst = m.d.$('hs-checkin-list');
  if (!lst || lst.hidden !== false || btn.textContent !== 'Hide' || btn.getAttribute('aria-expanded') !== 'true') bad('check in: Show did not open the list: ' + JSON.stringify([lst && lst.hidden, btn.textContent]));
  h = c.hsCheckInHtml_();
  if (h.indexOf('id="hs-checkin-list" hidden') >= 0 || h.indexOf('>Hide<') < 0) bad('check in: open is forgotten at the next draw');
  c.hsToggleCheckIns_(btn);
  if (lst.hidden !== true || btn.textContent !== 'Show 3') bad('check in: Hide did not close the list');
  // Two vendors: no "from"; one day waiting says day.
  h = make([el1(1, '2026-12-20'), hs1]).c.hsCheckInHtml_();
  if (h.indexOf('>2 to check in<') < 0 || h.indexOf('Oldest Sun, Dec 20: 1 day waiting') < 0) bad('check in: two vendors, one day: ' + h.slice(0, 500));
  if (!/html \+= hsCheckInHtml_\(\);\n\s*html \+= '<div class="section-label">' \+ escapeHtml\(t\('vendorsToday'\)\)/.test(template.replace(/\r\n/g, '\n')))
    bad('check in: Today no longer draws it above "Vendors today"');
  if (template.indexOf("view.querySelectorAll('[data-hs-toggle]').forEach(btn => btn.addEventListener('click', () => hsToggleCheckIns_(btn)));") < 0)
    bad('check in: Show is not wired on Today');
}

// ---- 3. Exit manager ----
async function exitProblems(template, bad) {
  // leaves: what the page says to unsaved work (a Manage edit, recipients).
  for (const [answer, leaves] of [[false, true], [true, true], [true, false]]) {
    const asked = [], exits = [];
    let page = 0;
    const c = Object.assign(base(template, answer ? 'es' : 'en'), {
      showConfirm: async o => { asked.push(o); return answer; }, exitManagerMode: () => exits.push(1),
      leaveManage_: go => { page++; go(); }, leaveAppScreen_: async () => leaves });
    run(template, c, ['onManagerExitClick_']);
    await c.onManagerExitClick_(); await new Promise(r => setImmediate(r));
    const o = asked[0] || {};
    const want = answer ? ['¿Salir del modo gerente?', 'Vuelves a la lista de tiendas. Al abrir una tienda de nuevo te pide un PIN.', 'Salir de gerente', 'Quedarme']
                        : ['Exit manager mode?', 'You go back to the store list. Opening a store again asks for a PIN.', 'Exit manager', 'Stay'];
    if (JSON.stringify([o.title, o.msg, o.confirmLabel, o.cancelLabel]) !== JSON.stringify(want)) bad('exit: the question reads ' + JSON.stringify(o));
    if (exits.length !== (answer && leaves ? 1 : 0)) bad('exit: ' + (!answer ? 'Stay left manager mode anyway' : leaves ? 'Exit manager did not leave' : 'it left over unsaved recipients'));
    if (page !== (answer ? 1 : 0)) bad('exit: a Manage page\'s unsaved edits are not asked about');
  }
  if (template.indexOf("mgrExitBtn.addEventListener('click', onManagerExitClick_)") < 0 || /addEventListener\('click', exitManagerMode\)/.test(template))
    bad('exit: the button leaves without asking');
  if (!/id="manager-exit-btn" type="button">\s*<span class="lang-en">Exit manager<\/span>\s*<span class="lang-es">Salir de gerente<\/span>/.test(template))
    bad('exit: the button is not "Exit manager" / "Salir de gerente"');
}

// ---- 4. Counting as ----
async function nameProblems(template, bad) {
  for (const name of [null, '', 'Ana']) {
    const d = dom('view-settings'), opened = [];
    const c = Object.assign(base(template, 'en'), { $: d.$, direct: { mode: 'direct' }, isDesk_: () => false,
      liveName_: () => name, directStatusText_: () => 'ok', changeLang_() {}, openRecipients() {}, openPeople_() {},
      directExpire_() {}, directSnapshot_: async () => ({}), openNamePicker_: () => opened.push(1), onSignOutClick_() {} });
    c.state.location = 'Roll Play Rosslyn BOH';
    run(template, c, ['renderSettings']);
    c.renderSettings();
    const h = d.view.innerHTML;
    const row = h.slice(h.indexOf('id="settings-name"'), h.indexOf('settings-section-label', h.indexOf('id="settings-name"')));
    if (name) {
      if (row.indexOf('>Ana<') < 0 || row.indexOf('name-pick-btn') >= 0) bad('counting as: a picked name shows ' + row);
      continue;
    }
    if (row.indexOf('<span class="name-missing">No name yet</span>') < 0) bad('counting as (' + JSON.stringify(name) + '): no "No name yet": ' + row);
    if (row.indexOf('<button type="button" class="name-pick-btn" id="settings-pick-name">Pick your name</button>') < 0) bad('counting as (' + JSON.stringify(name) + '): no Pick your name button in the row');
    const click = ((d.made['settings-name'] || { on: {} }).on.click || [])[0];
    if (click) await click();
    if (opened.length !== 1) bad('counting as: the row (and its button) does not open "Who\'s counting?"');
  }
  // A fixed dark red, not var(--red): Roll Play's --red is 3.5:1 on white, below AA.
  if (!/\.name-missing \{ color: #b42318;/.test(template)) bad('counting as: "No name yet" is not the readable red #b42318');
}

// ---- 5. Vendor cards, 7. cutoff chips ----
function lum(hex) {
  const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function cardProblems(template, bad) {
  const card = (v, status, urgency) => {
    const c = Object.assign(base(template, 'en'), { getCutoffUrgency: () => urgency, fmt12h: () => '2:00 PM', shownCountFor_: () => null,
      vendorContact_: n => (n === 'Sysco' ? { phone: '1' } : null), hsIsVendor_: () => false, hsCardOrder_: () => null,
      hsOrderLine_: () => '', vendorLiveHtml_: () => '' });
    run(template, c, ['renderVendorCard']);
    return c.renderVendorCard(v, status, '2026-12-21');
  };
  const nesting = h => { let d = 0, max = 0; for (const m of h.match(/<\/?button\b/g) || []) { d += m[1] === '/' ? -1 : 1; max = Math.max(max, d); } return max; };
  let h = card({ name: 'Sysco', itemCount: 5, enteredCount: 2, cutoffTime: '14:00' }, 'in_progress', 'missed');
  if (h.indexOf('<button type="button" class="vc-open" aria-label="Sysco, 5 items, cutoff missed (2:00 PM), 2 / 5 entered">Sysco</button>') < 0)
    bad('vendor card: no name button with the vendor, items, cutoff and status: ' + h);
  if (nesting(h) !== 1 || h.indexOf('class="pill-mark"') < 0 || h.indexOf('class="vc-btn"') < 0) bad('vendor card: a button inside a button: ' + h);
  if (h.indexOf('class="vendor-card tappable status-progress cutoff-missed" data-vendor="Sysco"') < 0) bad('vendor card: the card lost its class or data-vendor');
  h = card({ name: 'B&T', itemCount: 1, cutoffTime: null }, 'reviewed', 'none');
  if (h.indexOf('aria-label="B&amp;T, 1 item, Reviewed">B&amp;T</button>') < 0) bad('vendor card: a reviewed card\'s label: ' + h);
  h = card({ name: 'Baldor', itemCount: 3, cutoffTime: '14:00' }, 'not_started', 'approaching');
  if (h.indexOf('<span class="cutoff-badge-warn"><i class="ti ti-clock" aria-hidden="true"></i>cutoff approaching 2:00 PM</span>') < 0 ||
      h.indexOf('aria-label="Baldor, 3 items, cutoff approaching 2:00 PM, Not started"') < 0) bad('vendor card: the approaching chip or label: ' + h);
  const css = template.replace(/\r\n/g, '\n');
  for (const re of [/\.vendor-card \{ position: relative; \}/, /\.vc-open::after \{ content: ''; position: absolute; inset: 0;/,
                    /\.vendor-card \.pill-mark, \.vendor-card \.vc-btn \{ position: relative; z-index: 1; \}/, /\.vc-open:focus-visible::after \{ outline: 2px solid/])
    if (!re.test(css)) bad('vendor card: the CSS lacks ' + re);
  if (css.indexOf("if (e.target.closest('.pill-mark') || e.target.closest('.vc-btn')) return;") < 0) bad('vendor card: the card\'s click no longer skips its own buttons');
  for (const cls of ['cutoff-badge-warn', 'cutoff-badge-missed']) {
    const m = new RegExp('\\.' + cls + ' \\{ background: (#[0-9a-f]{6}); color: (#[0-9a-f]{6});').exec(css);
    if (!m) { bad('cutoff chip: .' + cls + ' has no background and colour of its own'); continue; }
    if (contrast(m[1], m[2]) < 4.5) bad('cutoff chip: .' + cls + ' is ' + contrast(m[1], m[2]).toFixed(2) + ':1');
  }
}

// ---- 6. The PIN ----
async function pinProblems(template, bad) {
  const ids = { 'pin-input': el('pin-input'), 'pin-error': el('pin-error'), 'pin-submit': el('pin-submit') };
  ids['pin-input'].value = '1234';
  const c = Object.assign(base(template, 'en'), { $: id => ids[id] || null,
    tryPin: async () => { throw new Error('Invalid PIN'); }, isNetworkError_: () => false });
  run(template, c, ['handlePinSubmit', 'pinErrorText_']);
  await c.handlePinSubmit();
  const i = ids['pin-input'];
  if (i.value !== '' || !i.focused || ids['pin-error'].textContent !== 'Wrong PIN. Try again.')
    bad('PIN: a wrong PIN leaves ' + JSON.stringify({ value: i.value, focused: i.focused, line: ids['pin-error'].textContent }));
  if (!/<label class="pin-label" for="pin-input"><span class="lang-en">Store PIN<\/span><span class="lang-es">PIN de la tienda<\/span><\/label>\s*<input class="pin-input" id="pin-input"[^>]*>\s*<p class="pin-error" id="pin-error">/.test(template))
    bad('PIN: no "Store PIN" label right above the field, or the line is not right under it');

  // Enter again while the first try is out (audit #123): one PIN sent, and the
  // next try goes out as always.
  const refuse = [];
  const c3 = Object.assign(base(template, 'en'), { $: id => ids[id] || null, isNetworkError_: () => false,
    tryPin: () => new Promise((yes, no) => refuse.push(no)) });
  run(template, c3, ['handlePinSubmit', 'pinErrorText_']);
  const enter = () => { i.value = '1234'; return c3.handlePinSubmit(); };
  let tries = [enter(), enter()];
  if (refuse.length !== 1) bad('PIN: Enter twice sent the PIN ' + refuse.length + ' times');
  refuse.splice(0).forEach(no => no(new Error('Invalid PIN')));
  await Promise.all(tries);
  tries = [enter()];
  if (refuse.length !== 1) bad('PIN: no second try after a wrong PIN');
  refuse.forEach(no => no(new Error('Invalid PIN')));
  await Promise.all(tries);

  // Signed in, then out: the sign-in left the button off.
  const cls = { add() {}, remove() {} };
  for (const id of ['screen-pin', 'screen-stale', 'screen-main', 'pin-note']) ids[id] = el(id);
  ids['pin-submit'].disabled = true;
  const c2 = Object.assign(base(template, 'en'), { $: id => ids[id] || null, setTimeout() {}, document: { documentElement: { classList: cls } } });
  run(template, c2, ['showPinScreen', 'storeNameForVendor_']);
  c2.showPinScreen();
  if (ids['pin-submit'].disabled) bad('PIN: Sign in stays off after a sign-out');
  for (const [loc, want] of [['Rosslyn BOH', 'Rosslyn'], ['Rosslyn FOH', 'Rosslyn'], ['Founders', 'Founders']])
    if (c2.storeNameForVendor_(loc) !== want) bad('PIN: ' + loc + ' reads ' + c2.storeNameForVendor_(loc));
  if (template.indexOf("$('pin-place').textContent = storeNameForVendor_(st.location);") < 0) bad('PIN: the title does not name the place alone');
}

// ---- 8. Strings and reduced motion ----
function stringProblems(template, bad) {
  const T = tableOf(template);
  for (const k of NEW_KEYS) {
    const e = T.msg[k];
    if (!e || typeof e.en !== 'string' || typeof e.es !== 'string' || !e.en || !e.es) { bad('strings: ' + k + ' lacks EN or ES'); continue; }
    const holes = s => (s.match(/\{\w+\}/g) || []).sort().join();
    if (holes(e.en) !== holes(e.es)) bad('strings: ' + k + ' has different {holes} in EN and ES');
  }
  const css = template.replace(/\r\n/g, '\n');
  const rm = /@media \(prefers-reduced-motion: reduce\) \{\n\s*\.tabbar::before, \.side-switch::before, \.cb-line span \{ transition: none; \}\n\s*\.item\.saved-pulse, \.item\.saved-pulse::after, \.skel-bar \{ animation: none; \}/;
  if (!rm.test(css)) bad('reduced motion: the slides, the saved pulse or the shimmer still move');
  if (css.indexOf('        if (!queuedOffline) pulseSaved_(dirtyIds.filter(') < 0) bad('saved pulse: not shown when a count reaches the server');
}

// ---- 8. The text on a button in the brand's colour ----
const SHELL = F.source(null, 'apps-script/EditorShell.html');
function brandProblems(template, bad, shell) {
  for (const theme of ['roll-play', 'teasnyou']) {
    const block = (new RegExp('\\[data-theme="' + theme + '"\\] \\{[^}]*\\}').exec(template) || [''])[0];
    const [ground, text] = ['teal', 'on-teal'].map(k => (new RegExp('--' + k + ':\\s*(#[0-9a-f]{6});', 'i').exec(block) || [])[1]);
    if (!ground || !text) bad('buttons: ' + theme + ' doesn\'t set the text on its colour');
    else if (contrast(ground, text) < 4.5) bad('buttons: ' + theme + '\'s are ' + contrast(ground, text).toFixed(2) + ':1');
  }
  const white = /[^{}]*\{[^{}]*background: var\(--teal\);[^{}]*[ ;]color: (?!var\(--on-teal\))[^{}]*\}/.exec(template);
  if (white) bad('buttons: a text colour of its own on the brand\'s: ' + white[0].trim().slice(0, 90));
  if (!/\.mge-dlg-save\s*\{[^}]*color: var\(--web-accent-text, #fff\);/.test(shell)) bad('buttons: the main button of a message in Manage doesn\'t take the brand\'s text colour');
}

async function problems(template, shell) {
  const out = [];
  const bad = s => { if (out.length < 20) out.push(s); };
  for (const [name, fn] of [['count', countProblems], ['check in', checkInProblems], ['exit', exitProblems], ['name', nameProblems],
                            ['card', cardProblems], ['pin', pinProblems], ['strings', stringProblems], ['buttons', brandProblems]]) {
    try { await fn(template, bad, shell || SHELL); } catch (e) { bad(name + ': did not run: ' + (e.stack || e).toString().split('\n').slice(0, 3).join(' | ')); }
  }
  return out;
}

const CONTROLS = [
  { name: 'Review order not wired', find: "    if ($('review-btn'))         $('review-btn').addEventListener('click', onReviewClick);\n", replace: '' },
  { name: 'a blank count counted', find: "    return items.filter(it => it.onHand !== null && it.onHand !== '' && it.onHand !== undefined).length;", replace: '    return items.length;' },
  { name: 'the bar does not follow the counts', find: "    bar.querySelector('.cb-num').textContent = t('countedOf')", replace: "    void t('countedOf')" },
  { name: 'Save for later left at the old label', find: "escapeHtml(t('saveForLater')) + '</button>' +\n      '<button type=\"button\" class=\"cta\" id=\"review-btn\">'",
    replace: "escapeHtml(t('saveContinue')) + '</button>' +\n      '<button type=\"button\" class=\"cta\" id=\"review-btn\">'" },
  { name: 'one check-in gets a summary', find: '      html += open.length === 1 ? cards :', replace: '      html += open.length === 0 ? cards :' },
  { name: 'the newest counts as the oldest', find: '.filter(Boolean).sort()[0];', replace: '.filter(Boolean).sort().reverse()[0];' },
  { name: 'two vendors read as one', find: 'const oneVendor = vendors.every(v => v === vendors[0]);', replace: 'const oneVendor = true;' },
  { name: 'Show does not open the list', find: '    if (list) list.hidden = !state.hsCheckInOpen;\n', replace: '' },
  { name: 'Exit leaves without the answer', find: '    if (ok) leaveManage_(async () => {', replace: '    leaveManage_(async () => {' },
  { name: 'Exit drops a Manage page\'s unsaved edits', find: '    if (ok) leaveManage_(async () => { if (await leaveAppScreen_()) exitManagerMode(); });', replace: '    if (ok && await leaveAppScreen_()) exitManagerMode();' },
  { name: 'Exit drops recipients not saved', find: '{ if (await leaveAppScreen_()) exitManagerMode(); }', replace: '{ exitManagerMode(); }' },
  { name: 'the Exit button leaves at once', find: "mgrExitBtn.addEventListener('click', onManagerExitClick_)", replace: "mgrExitBtn.addEventListener('click', exitManagerMode)" },
  { name: 'a skipped name shows no button', find: "'\">' + (liveName_()\n                ? escapeHtml(liveName_())", replace: "'\">' + (liveName_() !== null\n                ? escapeHtml(liveName_())" },
  { name: 'no Pick your name button', find: "'<button type=\"button\" class=\"name-pick-btn\" id=\"settings-pick-name\">' + escapeHtml(t('pickYourName')) + '</button>')", replace: "'')" },
  { name: 'the Contact button inside the name button', find: "escapeHtml(v.name) + '</button>' + contactHtml + '</div>' +", replace: "escapeHtml(v.name) + contactHtml + '</button></div>' +" },
  { name: 'the label without the status', find: 'cutoffText, statusText].filter(Boolean)', replace: 'cutoffText].filter(Boolean)' },
  { name: 'Mark reviewed under the stretched button', find: '    .vendor-card .pill-mark, .vendor-card .vc-btn { position: relative; z-index: 1; }\n', replace: '' },
  { name: 'a faint approaching chip', find: '.cutoff-badge-warn { background: #ffffff; color: #9a3412;', replace: '.cutoff-badge-warn { background: #fff3e0; color: #f59e0b;' },
  { name: 'a wrong PIN stays in the field', find: "        $('pin-input').value = '';\n", replace: '' },
  { name: 'a wrong PIN leaves the cursor out', find: "        $('pin-input').focus();\n      }", replace: '      }' },
  { name: 'Enter twice sends the PIN twice', find: '    if (!pin || btn.disabled) return;', replace: '    if (!pin) return;' },
  { name: 'no label on the PIN field', find: '<label class="pin-label" for="pin-input">', replace: '<label class="pin-label">' },
  { name: 'Sign in stays off after a sign-out', find: "    $('pin-submit').disabled = false;   //", replace: '    //' },
  { name: 'the side in the sign-in title', find: "$('pin-place').textContent = storeNameForVendor_(st.location);", replace: "$('pin-place').textContent = st.location;" },
  { name: 'a new string in English only', find: "hsHide:           { en: 'Hide', es: 'Ocultar' },", replace: "hsHide:           { en: 'Hide', es: '' }," },
  { name: 'the shimmer moves under reduced motion', find: '      .item.saved-pulse, .item.saved-pulse::after, .skel-bar { animation: none; }\n', replace: '' },
  { name: 'white on Teas\'n You\'s gold', find: '      --on-teal:    #1a1a1a;   /* white is 2.2:1 on it */\n', replace: '' },
  { name: 'white on Roll Play\'s green', find: '--on-teal:    #1a1a1a;   /* white is 1.9:1 on it */', replace: '--on-teal:    #ffffff;' },
  { name: 'one button white by hand', find: '.name-chip.on { background: var(--teal); border-color: var(--teal); color: var(--on-teal); }', replace: '.name-chip.on { background: var(--teal); border-color: var(--teal); color: #fff; }' },
  { name: 'white on the brand\'s colour in Manage\'s messages', shell: true, find: 'background: var(--web-accent, #2d8c6b); color: var(--web-accent-text, #fff); }\n  .mge-dlg-', replace: 'background: var(--web-accent, #2d8c6b); color: #fff; }\n  .mge-dlg-' }
];

(async () => {
  try {
    const template = F.source(null, 'template/index.html').replace(/\r\n/g, '\n');   // a fresh Windows clone has CRLF (audit #133)
    const fails = await problems(template);
    if (fails.length) {
      console.log('FAIL  ' + fails.length + ' problem(s):');
      for (const f of fails) console.log('  ' + f);
      process.exitCode = 1;
      return;
    }
    console.log('PASS  the count bar, To check in, Exit manager, Counting as, vendor cards and cutoff chips, the PIN field, strings, reduced motion and the text on the brand\'s colours');
    let missed = 0;
    for (const c of CONTROLS) {
      let res;
      try { res = await (c.shell ? problems(template, F.plant(SHELL, c.find, c.replace)) : problems(F.plant(template, c.find, c.replace))); }
      catch (e) { missed++; console.log('FAIL  control "' + c.name + '" crashed instead of biting: ' + e.message); continue; }
      if (res.length) console.log('PASS  control "' + c.name + '" bites (' + res[0].slice(0, 110) + ')');
      else { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) process.exitCode = 1;
    else {
      console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
      console.log('ui_pass: ALL PASS');
    }
  } catch (e) {
    console.log('FAIL  ' + (e.stack || e));
    process.exitCode = 1;
  }
})();
