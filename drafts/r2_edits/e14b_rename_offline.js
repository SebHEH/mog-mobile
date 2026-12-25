'use strict';
// As e14, but the count was typed with no signal and waits on the phone while the vendor is renamed: where is it filed when the signal is back?
//   node _preview/r2_edits/e14b_rename_offline.js rprfo .
const H = require('./h.js');
const { run, sleep, count, phone, calls, toasts, BUILD } = H;
const NEWNAME = 'Elpis Foods';
const rename = T => {
  const tok = T.sb.handle('mog_editor_login', { p_slug: T.slug, p_pin: '2222' }).data.token;
  const r = T.sb.handle('mog_editor_apply', { p_token: tok, p_label: 'Renamed a vendor', p_by: 'Sam', p_ops: [{ rename: 'vendors', from: H.ELPIS, to: NEWNAME }] });
  return r.ok ? 'renamed' : 'NOT RENAMED: ' + r.error;
};
const counts = T => Array.from(T.s.counts.values()).map(m => Array.from(m.values()).map(r => r.vendor + ' ' + r.id + '=' + r.onHand).join(', ')).join(' | ') || 'none';
const type = async (T, id, n) => { await T.page.fill('.item[data-id="' + id + '"] .step-val', String(n)); await T.page.evaluate(() => document.activeElement.blur()); };
// onList: the list is still open when the signal is back; else the person went back to Today meanwhile.
const one = onList => async (open, say) => {
  const T = await phone(open); await count(T); await sleep(3300);
  T.rule = () => ({ how: 'drop', pre: 50 });
  await type(T, H.RAM, 7); await sleep(5000);
  if (!onList) { await T.page.evaluate(() => document.getElementById('back-btn').click()); await sleep(800); }
  const how = rename(T), t0 = Date.now();
  T.rule = null;
  for (let i = 0; i < 3; i++) { await T.tick().catch(() => {}); await sleep(5000); }
  const at = counts(T);
  say(new RegExp(NEWNAME + ' ' + H.RAM + '=7').test(at), BUILD + ' ' + how + ' while a count waits on the phone, ' + (onList ? 'the list still open' : 'back on Today'),
      'the server "' + at + '"; said "' + (await toasts(T, t0)).join('" "') + '"; calls: ' + calls(T, t0));
};
run('e14b_rename_offline', [one(true), one(false)]);
