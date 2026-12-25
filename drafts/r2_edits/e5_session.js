'use strict';
// The session runs out, or the PIN is changed in HQ, before the press, between the read and the save, or with a look on its way.
//   node _preview/r2_edits/e5_session.js rprfo .
const H = require('./h.js');
const { run, sleep, ana, inForce, item, count, sheet, phone, calls, go, toasts, shown, busyFor, squash, BUILD } = H;
const now = T => 'normal ' + item(T).par + ', today ' + inForce(T).replace(/ on \S+/g, '');
const start = async open => { const T = await phone(open); await count(T); await sleep(3300); T.pre = T.post = 200; return T; };
const told = async (T, at) => (await busyFor(T, at)) + ', "' + (await toasts(T, at)).join('" then "') + '", ' + calls(T, at) + ' -> ' + now(T);
const screen = T => T.page.evaluate(() => {
  const pin = getComputedStyle(document.getElementById('screen-pin')).display !== 'none', at = document.elementFromPoint(195, 420);
  const top = at ? (at.closest('#qe-backdrop') ? 'the sheet' : at.closest('#modal') || at.closest('#modal-backdrop') ? 'the question' : at.closest('#busy-overlay') ? 'the busy overlay' : at.closest('#screen-pin') ? 'the PIN screen' : at.closest('#screen-main') ? 'the app' : at.tagName + '#' + at.id) : 'nothing';
  const note = document.getElementById('pin-note'), err = document.getElementById('pin-error');
  return (pin ? 'PIN screen "' + [(note && !note.hidden) ? note.innerText : '', err ? err.innerText : ''].join(' ').replace(/\s+/g, ' ').trim() + '"' : 'app') + ', on top: ' + top;
});
const back = async (T, pin) => {   // the new PIN typed, then the same edit again
  await T.page.fill('#pin-input', pin); await T.page.click('#pin-submit');
  await T.page.waitForFunction(() => getComputedStyle(document.getElementById('screen-main')).display !== 'none' && !document.getElementById('transition-overlay').classList.contains('open'), null, { timeout: 20000 });
  await sleep(600);
  await T.page.evaluate(v => { const c = document.querySelector('.vendor-card[data-vendor="' + v + '"]'); if (c && c.offsetParent) c.click(); }, H.ELPIS);
  await T.page.waitForSelector('.item .step-val'); await sleep(900);
  await sheet(T); const at = await go(T, '#qe-today', 3);
  return 'signed in again, once more: ' + (await told(T, at));
};
const wrongPins = T => T.net.filter(e => e.fn === 'login' && e.ok !== 'ok').length + ' refused sign-in(s)';
const btn = process.argv[4] === 'good' ? '#qe-good' : '#qe-today';
const saveFn = btn === '#qe-good' ? 'set_par' : 'quick_edit';
const pinCases = [
  ['the PIN changed before the press', T => T.changePin('3333'), null, null],
  ['the PIN changed between the read and the save', null, T => { let once = 0; T.before = fn => { if (fn === saveFn && !once++) T.changePin('3333'); }; }, null],
  ['the PIN changed, a look on its way when pressed', null, null, async T => { T.changePin('3333'); await T.tick(); await sleep(40); }]
].map(([name, before, during, look]) => async (open, say) => {
  const T = await start(open);
  await T.page.fill('.item[data-id="' + H.RAM + '"] .step-val', '7');   // a count typed, not saved yet
  if (before) before(T);
  if (during) during(T);
  if (look) { T.pre = T.post = 700; await look(T); }
  let at;
  await sheet(T);
  if (look) { const s0 = await screen(T); at = await go(T, btn, 3); await sleep(400); say(true, '   (at the press: ' + s0 + ')'); }
  else at = await go(T, btn, 3);
  await sleep(500);
  const a = await told(T, at), scr = await screen(T);
  T.pre = T.post = 100;
  const again = await back(T, '3333');
  await sleep(4600);
  const counts = Array.from(T.s.counts).map(([d, m]) => d + ' ' + Array.from(m.entries()).map(([k, v]) => String(k).split('\u0001').pop() + '=' + v.onHand).join(',')).join('; ') || 'none';
  say(/PIN screen/.test(scr), BUILD + ' ' + name, a + '\n         ' + scr + '; ' + wrongPins(T) + '\n         ' + again + '; the typed count: ' + counts);
});
run('e5_session', [
  async (open, say) => {
    const T = await start(open); T.s.sessions.clear();
    await sheet(T); const at = await go(T, btn, 3);
    say(true, BUILD + ' the session ran out before the press', await told(T, at));
  },
  async (open, say) => {
    const T = await start(open); let once = 0;
    T.before = fn => { if (fn === saveFn && !once++) T.s.sessions.clear(); };
    await sheet(T); const at = await go(T, btn, 3);
    say(true, BUILD + ' the session ran out between the read and the save', await told(T, at));
  },
  ...pinCases,
  async (open, say) => {   // the PIN changed, a look on its way when the sheet opens; nobody presses: what is on screen
    const T = await start(open);
    T.pre = T.post = 700; T.changePin('3333'); await T.tick(); await sleep(40);
    await sheet(T); await sleep(3600);
    const s0 = await screen(T);
    const at = await go(T, btn, 3).catch(e => { say(true, '   (no button could be pressed)'); return Date.now(); });
    await sleep(400);
    say(!/the sheet/.test(s0), BUILD + ' the PIN screen comes while the item sheet is open', s0 + ' | pressed: ' + (await told(T, at)) + ' | then ' + (await screen(T)));
  }
]);
