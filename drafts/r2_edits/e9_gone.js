'use strict';
// The item or the vendor changed in Manage while the sheet is open; a store whose catalog the phone may not edit; an offline start.
//   node _preview/r2_edits/e9_gone.js rprfo .
const H = require('./h.js');
const { run, sleep, ana, inForce, item, count, sheet, phone, calls, go, toasts, shown, BUILD } = H;
const now = T => (item(T) ? 'normal ' + item(T).par + (item(T).active ? '' : ' (inactive)') : 'no item') + ', today ' + inForce(T).replace(/ on \S+/g, '');
const row = async T => (await H.row(T)).replace('Chopsticks CASE · ', '').replace(' − + — []', '');
const rows = T => T.page.evaluate(() => Array.from(document.querySelectorAll('#view-count .item')).map(e => e.getAttribute('data-id')).join(',') || 'none');
const NAME = { '#qe-today': 'Just today 3', '#qe-good': 'From now on 3', '#qe-normal': 'Back to normal' };
const WHAT = {
  'the item deleted': t => { t.items = t.items.filter(i => i.id !== H.CHOP); t.pickRows = t.pickRows.filter(r => r.id !== H.CHOP); },
  'the item made inactive': t => { t.items.find(i => i.id === H.CHOP).active = false; t.pickRows = t.pickRows.filter(r => r.id !== H.CHOP); },
  'the item taken off this list': t => { const i = t.items.find(x => x.id === H.CHOP); i.primaryVendor = 'Webstaurant'; i.eligible = ['Webstaurant']; t.pickRows = t.pickRows.filter(r => !(r.id === H.CHOP && r.vendor === H.ELPIS)); },
  'the vendor renamed': t => { const n = 'Elpis Foods'; t.vendors.find(v => v.name === H.ELPIS).name = n; t.pickRows.forEach(r => { if (r.vendor === H.ELPIS) r.vendor = n; }); t.items.forEach(i => { if (i.primaryVendor === H.ELPIS) i.primaryVendor = n; i.eligible = i.eligible.map(v => v === H.ELPIS ? n : v); }); }
};
const gone = (what, buttons) => async (open, say) => {
  const out = []; let ok = true;
  for (const b of buttons) {
    const T = await phone(open);
    if (b === '#qe-normal') ana(T).today(5);
    await count(T); await sleep(3200);
    await T.page.fill('.item[data-id="' + H.RAM + '"] .step-val', '7');   // a count typed meanwhile
    await sheet(T);
    T.theirs(WHAT[what]);
    const at = await go(T, b, b === '#qe-normal' ? null : 3), said = (await toasts(T, at)).pop(), after = now(T);
    await sleep(300); await T.tick(); await sleep(700);
    const later = (await toasts(T, at)).slice(1).join(' / '), list = await rows(T), typed = await T.page.evaluate(i => (document.querySelector('.item[data-id="' + i + '"] .step-val') || {}).value, H.RAM);
    let again = '';
    if (await T.page.$('.item[data-id="' + H.CHOP + '"] .item-info.qe-tap')) { await sheet(T); const at2 = await go(T, b === '#qe-normal' ? '#qe-today' : b, 3); again = '; once more "' + (await toasts(T, at2)).pop() + '" -> ' + now(T); }
    const saved = b === '#qe-normal' ? /today none/.test(after) : b === '#qe-good' ? /normal 3/.test(after) : /me 3/.test(after);
    const bad = (said === 'Saved') !== saved;
    if (bad) ok = false;
    out.push((bad ? '** ' : '') + NAME[b] + ': "' + said + '" -> ' + after + '; after the next look' + (later ? ' "' + later + '",' : '') + ' the list ' + list + ', the typed count "' + typed + '"' + again);
    await T.ctx.close();
  }
  say(ok, BUILD + ' ' + what, '\n         ' + out.join('\n         '));
};
run('e9_gone', [
  gone('the item deleted', ['#qe-today', '#qe-good', '#qe-normal']),
  gone('the item made inactive', ['#qe-today', '#qe-good', '#qe-normal']),
  gone('the item taken off this list', ['#qe-today', '#qe-good', '#qe-normal']),
  gone('the vendor renamed', ['#qe-today', '#qe-good', '#qe-normal']),
  async (open, say) => {   // the phone may not edit this store's catalog
    const T = await phone(open);
    await T.goto(T.slug + '/').catch(() => {});
    T.s.editorDirect = false;
    await count(T); await sleep(3200);
    const s = await sheet(T), good = await T.page.$('#qe-good');
    const at = await go(T, '#qe-today', 3), said = (await toasts(T, at)).pop();
    const s2 = await sheet(T), at2 = await go(T, '#qe-normal', null);
    say(!good && said === 'Saved' && /today none/.test(now(T)), BUILD + ' a store the phone may not edit', (good ? 'HAS From now on' : 'no From now on') + ', "' + shown(s) + '", "' + said + '", then "' + shown(s2) + '", "' + (await toasts(T, at2)).pop() + '" -> ' + now(T));
  },
  async (open, say) => {   // and turned off while the sheet is open
    const T = await phone(open); await count(T); await sleep(3200);
    await sheet(T); T.s.editorDirect = false;
    const at = await go(T, '#qe-good', 3), said = (await toasts(T, at)).pop();
    await sleep(500);
    const s = await sheet(T), good = await T.page.$('#qe-good');
    say(!good, BUILD + ' the switch turned off with the sheet open', '"' + said + '" -> ' + now(T) + '; the next sheet ' + (good ? 'still has' : 'has no') + ' From now on, "' + shown(s) + '"');
  }
]);
