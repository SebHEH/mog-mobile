'use strict';
// A vendor renamed in Manage (its real save, counts and edits following) while this phone has its list open: quick edits, and counts typed after it.
//   node _preview/r2_edits/e14_rename.js rprfo .
const H = require('./h.js');
const { run, sleep, inForce, item, count, sheet, phone, calls, go, toasts, squash, DAY, BUILD } = H;
const NEWNAME = process.env.NEWNAME || 'Elpis Foods';   // NEWNAME='ELPIS WHOLESALE' node ...: only the capitals change
const rename = T => {
  const tok = T.sb.handle('mog_editor_login', { p_slug: T.slug, p_pin: '2222' }).data.token;
  const r = T.sb.handle('mog_editor_apply', { p_token: tok, p_label: 'Renamed a vendor', p_by: 'Sam', p_ops: [{ rename: 'vendors', from: H.ELPIS, to: NEWNAME }] });
  return r.ok ? 'renamed' : 'NOT RENAMED: ' + r.error;
};
const counts = T => Array.from(T.s.counts.values()).map(m => Array.from(m.values()).map(r => r.vendor + ' ' + r.id + '=' + r.onHand).join(', ')).join(' | ') || 'none';
const typeIn = async (T, id, n) => { await T.page.fill('.item[data-id="' + id + '"] .step-val', String(n)); await T.page.evaluate(() => document.activeElement.blur()); };
run('e14_rename', [async (open, say) => {
  const T = await phone(open); await count(T); await sleep(1500);
  await typeIn(T, H.RAM, 7); await sleep(5000);
  const before = counts(T), how = rename(T), after = counts(T), t0 = Date.now();
  await T.tick(); await sleep(700);
  const told = (await toasts(T, t0)).join('" "');
  await typeIn(T, H.CHOP, 4); await sleep(5200); await T.tick(); await sleep(700);
  const typed = counts(T), told2 = (await toasts(T, t0)).join('" "');
  const title = squash(await T.page.evaluate(() => (document.querySelector('.breadcrumb, #breadcrumb') || {}).innerText || ''));
  await sheet(T); const at = await go(T, '#qe-today', 3), said = (await toasts(T, at)).pop();
  await sleep(300);
  // As the order is made: what the store's list of that vendor has now.
  const tok = T.sb.handle('mog_login', { p_slug: T.slug, p_pin: '2222' }).data;
  const orders = tok.counts.filter(c => c.vendor === NEWNAME).map(c => c.id + '=' + c.onHand).join(', ') || 'none';
  await T.page.evaluate(() => document.getElementById('back-btn').click()); await sleep(800); await T.tick(); await sleep(800);
  const cards = await T.page.evaluate(() => Array.from(document.querySelectorAll('.vendor-card')).map(c => c.getAttribute('data-vendor') + ': ' + c.innerText.replace(/\s+/g, ' ').trim()).join(' ; '));
  say(/ITEM-0042=4/.test(orders), BUILD + ' ' + how + ' while its list is open',
      '\n         counted before "' + before + '", after the rename "' + after + '"; the phone said "' + told + '"' +
      '\n         then 4 Chopsticks typed: the server "' + typed + '", the phone said "' + told2 + '", still on "' + title + '"' +
      '\n         Just today 3: "' + said + '" -> ' + inForce(T) + '; counts under the new name: ' + orders + '\n         Today: ' + cards);
}]);
