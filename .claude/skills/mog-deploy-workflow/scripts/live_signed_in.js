#!/usr/bin/env node
'use strict';
// The store app on a phone screen, past the PIN, against a stand-in database
// (drive.js: no PIN, count or read reaches the real one). live_boot.js stops at
// the PIN screen; this goes past it.
//
//   node .claude/skills/mog-deploy-workflow/scripts/live_signed_in.js [slug] [an address, or a build's folder]
//
// What it holds:
//   offline  a count saved with no signal at one side of a location goes to that
//            side once the phone signs in at the other (audit #111, 2026-12-22)
//   sheet    the item sheet on a count list: it shows the pars of now, and none of
//            its three buttons saves over a par it never showed (#159, 2026-12-25)
//   midnight a list left open while a new day begins, and the next one opened (#165)
// A change it doesn't cover: add a case here, or run a list of your own (drive.js).
// A passing run ends "live_signed_in: OK (31 checks)", in about 25 seconds.
const { run, sleep, DAY } = require('./drive.js');
const dowOf = d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T12:00:00Z').getUTCDay()];

const CHOP = 'ITEM-0042', NAPKINS = 'ITEM-0050', ELPIS = 'Elpis Wholesale';
const NEXT = new Date(Date.parse(DAY + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
const par = T => T.s.tables.items.find(i => i.id === CHOP).par;
const setPar = (T, n) => T.theirs(t => { t.items.find(i => i.id === CHOP).par = n; });
// Someone else's par for today, in place of any other.
const ana = (T, n) => { (T.s.quickEdits = T.s.quickEdits || []).forEach(q => { q.active = false; });
  if (n !== null) T.s.quickEdits.push({ qid: 900 + T.s.quickEdits.length, at: new Date().toISOString(), cycle: DAY, by: 'Ana', active: true, review: 'open', kind: 'par_today', vendor: ELPIS, id: CHOP, parBefore: 1, parAfter: n }); };
const inForce = T => (T.s.quickEdits || []).filter(q => q.active).map(q => (q.by || 'me') + ' ' + (q.parAfter === null ? q.id : q.parAfter)).join(', ') || 'none';
const toast = T => T.page.evaluate(() => { const e = document.querySelector('#toast'); return e ? e.textContent.trim() : ''; });
// Elpis Wholesale's list, the cursor in Chopsticks' box, so the row keeps what it shows.
const list = async T => {
  await T.start(); await T.page.click('.vendor-card[data-vendor="' + ELPIS + '"]');
  await T.page.waitForSelector('.item[data-id="' + CHOP + '"] .step-val'); await T.page.focus('.item[data-id="' + CHOP + '"] .step-val');
};
const sheet = async T => {   // tapped; what it says
  await T.page.evaluate(id => document.querySelector('.item[data-id="' + id + '"] .item-info.qe-tap').click(), CHOP);
  await T.page.waitForSelector('#qe-par');
  return T.page.evaluate(() => document.getElementById('qe-par').value + ' | ' + document.querySelector('#qe-par').parentElement.querySelector('.name-help').textContent);
};
const press = async (T, button, n) => {   // a button of the sheet, then its question's yes
  if (button !== '#qe-normal') await T.page.fill('#qe-par', String(n));
  await T.page.click(button);
  if (button !== '#qe-normal') { await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block'); await T.page.click('#modal-confirm'); }
  await sleep(700); await T.page.waitForFunction(() => !document.getElementById('busy-overlay').classList.contains('open'), null, { timeout: 20000 }); await sleep(300);
};

const CASES = [];
// ---- offline ----
CASES.push(async (open, say) => {
  const T = await open({ phone: true }), here = T.s, there = T.sb.stores.get(T.sib);
  there.pins.pin = '1111';   // each side its own PIN: the count goes with the one typed here
  await T.goto(T.sib + '/');
  const ns = await T.page.evaluate(k => localStorage.getItem(k), 'mog_ns_' + T.sib);
  await T.page.evaluate(([ns, sib, slug, day]) => {
    localStorage.setItem('mog_name_' + sib, 'Ana');
    localStorage.setItem('mog_name_' + slug, 'Bo');
    localStorage.setItem('mog_' + ns + '_save_queue', JSON.stringify(
      [{ id: 'q1', vendor: 'Elpis Wholesale', items: [{ id: 'ITEM-0042', onHand: 4 }], cycleDate: day, queuedAt: Date.now() }]));
  }, [ns, T.sib, T.slug, DAY]);
  await T.goto(T.slug + '/');
  await T.signIn('2222');
  let notice = null;
  for (let i = 0; i < 40 && !notice; i++) {
    notice = await T.page.evaluate(() => (/Offline counts from \w+ synced/.exec(document.body.innerText) || [null])[0]);
    if (!notice) await sleep(150);
  }
  await sleep(1500);
  const counts = s => Array.from(T.sb.countsIn(s, DAY).values()).map(c => c.vendor + ' ' + c.id + '=' + c.onHand + ' by ' + c.countedBy).join();
  const left = await T.page.evaluate(k => localStorage.getItem(k), 'mog_' + ns + '_save_queue');
  say(notice === 'Offline counts from ' + there.side + ' synced', 'the phone says whose offline counts went', notice || 'nothing');
  say(counts(there) === 'Elpis Wholesale ITEM-0042=4 by Ana', 'they are in the other side\'s day, under the name used there', counts(there) || 'none');
  say(!counts(here), 'and not in this side\'s', counts(here) || 'none');
  say(!!ns && left === null, 'nothing is left waiting on the phone', left || '');
});

// ---- sheet ----
CASES.push(async (open, say) => {   // the par changed for good while the cursor is in a count box
  const T = await open({ phone: true }); await list(T); setPar(T, 8); await T.tick(); await sleep(900);
  const shows = await sheet(T);
  await press(T, '#qe-good', 2);
  say(/^8 /.test(shows) && par(T) === 2, 'sheet: it shows the par it writes over, not the row\'s', shows + '; par ' + par(T) + ', "' + (await toast(T)) + '"');
});
CASES.push(async (open, say) => {   // changed while the sheet is open
  const T = await open({ phone: true }); await list(T); await sheet(T); setPar(T, 8);
  await press(T, '#qe-good', 2);
  say(par(T) === 8 && /changed just now/.test(await toast(T)), 'sheet: the par changed behind it: refused', 'par ' + par(T) + ', "' + (await toast(T)) + '"');
  say(/^8 /.test(await sheet(T)), '   and the next try opens on theirs');
});
for (const [button, name] of [['#qe-today', 'Just today'], ['#qe-normal', 'Back to normal']]) CASES.push(async (open, say) => {   // for good, while the sheet is open
  const T = await open({ phone: true }); if (button === '#qe-normal') ana(T, 5);
  await list(T); const was = inForce(T); await sheet(T); setPar(T, 8);
  await press(T, button, 3);
  say(inForce(T) === was && /changed just now/.test(await toast(T)), 'sheet: the normal par changed behind it: ' + name + ' is refused', 'in force ' + inForce(T) + ', par ' + par(T) + ', "' + (await toast(T)) + '"');
});
for (const [button, name, after] of [['#qe-today', 'Just today', 'me 2'], ['#qe-good', 'From now on', 'none'], ['#qe-normal', 'Back to normal', 'none']]) CASES.push(async (open, say) => {
  const T = await open({ phone: true }); if (button === '#qe-normal') ana(T, 5);
  await list(T); await sheet(T); ana(T, 7); await sleep(3200);
  await press(T, button, 2);
  say(inForce(T) === 'Ana 7' && par(T) === 1, 'sheet: Ana\'s 7 for today, set behind it: ' + name + ' is refused', 'in force ' + inForce(T) + ', par ' + par(T) + ', "' + (await toast(T)) + '"');
  const shows = await sheet(T); await press(T, button, 2);
  say(/^7 .*Par 7 today · normally 1/.test(shows) && inForce(T) === after, '   the next try shows 7, and goes through', shows + '; in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
});
CASES.push(async (open, say) => {   // a read that left before Ana's save is still out when the button is pressed
  const T = await open({ phone: true }); await list(T); await sleep(3200);
  let held = 0; T.late = fn => (fn === 'mog_snapshot2' && !held++ ? 3000 : 0);
  await T.tick(); await sleep(300); ana(T, 7); await sheet(T);
  await press(T, '#qe-today', 2);
  say(held > 0 && inForce(T) === 'Ana 7', 'sheet: Ana\'s 7, saved while this phone\'s own read was still on its way: refused too', 'in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
});
CASES.push(async (open, say) => {   // saved, its answer lost: the next try isn't refused as someone else's
  const T = await open({ phone: true }); await list(T); await sheet(T);
  T.fail = fn => (fn === 'mog_quick_edit' ? 'lost' : null); await press(T, '#qe-today', 2); T.fail = null;
  const told = await toast(T); await sleep(300);
  const shows = await sheet(T); await press(T, '#qe-today', 3);
  say(/need a connection/.test(told) && /^2 /.test(shows) && inForce(T) === 'me 3', 'sheet: saved but its answer lost: the next one shows it and goes through', '"' + told + '", ' + shows + '; in force ' + inForce(T));
});
CASES.push(async (open, say) => {   // deleted meanwhile, in Spanish
  const T = await open({ phone: true }); await T.ctx.addInitScript(() => localStorage.setItem('mog_lang', 'es'));
  await list(T); await sheet(T); T.theirs(t => { t.items = t.items.filter(i => i.id !== CHOP); t.pickRows = t.pickRows.filter(p => p.id !== CHOP); });
  await press(T, '#qe-today', 2);
  say(/ya no existe/.test(await toast(T)), 'sheet: the item deleted meanwhile is said in the page\'s language', '"' + (await toast(T)) + '"');
});

CASES.push(async (open, say) => {   // 0 for today, "don't order it", is a par too
  const T = await open({ phone: true }); await list(T); await sheet(T); await press(T, '#qe-today', 0); await sleep(300);
  const shows = await sheet(T); await press(T, '#qe-today', 2);
  say(/^0 .*Par 0 today · normally 1/.test(shows) && inForce(T) === 'me 2', 'sheet: 0 for today, then 2: it shows the 0, and the 2 goes in', shows + '; in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
});
CASES.push(async (open, say) => {
  const T = await open({ phone: true }); ana(T, 0); await list(T);
  const shows = await sheet(T); await press(T, '#qe-normal');
  say(/^0 .*Par 0 today · normally 1/.test(shows) && inForce(T) === 'none' && /Saved/.test(await toast(T)), 'sheet: Ana\'s 0 for today: Back to normal ends it', shows + '; in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
});

// ---- midnight: the nightly close runs, yesterday's edits are over ----
const midnight = T => { T.s.state.cycleDate = NEXT; T.s.state.dayOfWeek = dowOf(NEXT); ana(T, null); };
for (const add of [false, true]) CASES.push(async (open, say) => {
  const T = await open({ phone: true }); await list(T);
  if (add) await T.page.click('#qe-add-btn'); else await sheet(T);
  midnight(T); await T.tick(); await sleep(3200);
  const go = async () => {
    if (!add) return press(T, '#qe-today', 2);
    await T.page.click('.qe-pick[data-id="' + NAPKINS + '"]'); await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block');
    await T.page.click('#modal-confirm'); await sleep(1000);
  };
  await go();
  say(inForce(T) === 'none' && /new day.*Try again/.test(await toast(T)), 'midnight: ' + (add ? '"+ Add an item"' : 'the sheet') + ' left open: nothing goes to the new day', 'in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
  if (add) await T.page.click('#qe-add-btn'); else await sheet(T);
  await go();
  say(inForce(T) !== 'none', '   the next try is the new day\'s, and goes through', 'in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
});

CASES.push(async (open, say) => {   // the new day has other pars, so the list is read a second time
  const T = await open({ phone: true }); T.theirs(t => t.vendors.forEach(v => { v.mults = [1, 2, 3, 4, 5, 6, 7]; }));
  await list(T); await sheet(T); midnight(T); await T.tick(); await sleep(3200);
  await T.page.fill('#qe-par', '2'); await T.page.click('#qe-today');
  await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block'); await T.page.click('#modal-confirm');
  const said = []; for (let i = 0; i < 24; i++) { const t = await toast(T); if (said[said.length - 1] !== t) said.push(t); await sleep(120); }
  say(inForce(T) === 'none' && /Try again/.test(said[said.length - 1]), 'midnight: other pars on the new day: the last word is that the change was refused', JSON.stringify(said) + '; in force ' + inForce(T));
});
CASES.push(async (open, say) => {   // read again on the new day by the 10-second look
  const T = await open({ phone: true }); await list(T); await T.page.evaluate(() => document.activeElement.blur());
  midnight(T); await sleep(3200); await T.tick(); await sleep(900);
  const told = await toast(T), shows = await sheet(T);
  await press(T, '#qe-today', 2);
  say(/a new day has started/.test(told) && inForce(T) === 'me 2', 'midnight: the phone reads the list again: it says so, and the next change is the new day\'s', '"' + told + '", ' + shows + '; in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
});

for (const signal of [true, false]) CASES.push(async (open, say) => {   // Today still on yesterday: the next vendor's list, which was counted yesterday
  const T = await open({ phone: true });
  T.sb.upsert(T.s, DAY, ELPIS, [{ id: CHOP, onHand: 4 }], 'Ana');
  const row = async v => { await T.page.click('.vendor-card[data-vendor="' + v + '"]'); await T.page.waitForSelector('#view-count .item .step-val'); };
  const back = () => T.page.evaluate(() => Array.from(document.querySelectorAll('button')).find(b => /^Back/.test(b.innerText.trim()) && b.offsetParent).click());
  const shows = () => T.page.evaluate(id => document.querySelector('#view-count .item[data-id="' + id + '"] .step-val').value, CHOP);
  await T.start(); await row(ELPIS); const before = await shows(); await back(); await row('Webstaurant'); await sleep(3200);
  midnight(T); await T.tick(); await sleep(900);
  if (!signal) T.fail = () => 'drop';
  await back(); await sleep(300); await row(ELPIS); await sleep(300);
  const after = await shows();
  say(before === '4' && after === '', 'midnight: the next list, opened ' + (signal ? 'at once' : 'with no signal') + ', doesn\'t show yesterday\'s count', '"' + before + '", then "' + after + '"');
});
CASES.push(async (open, say) => {   // a slow signal: refused once, not twice
  const T = await open({ phone: true }); await list(T); await sheet(T);
  midnight(T); await sleep(3200); T.late = () => 2000;
  await press(T, '#qe-today', 2);
  const told = await toast(T); await sheet(T); await press(T, '#qe-today', 2);
  say(/new day/.test(told) && inForce(T) === 'me 2', 'midnight: on a slow signal the second try goes through', '"' + told + '"; in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
});
CASES.push(async (open, say) => {   // counted with no signal, back on after the close
  const T = await open({ phone: true }); await list(T);
  T.fail = () => 'drop'; await T.page.fill('.item[data-id="' + CHOP + '"] .step-val', '4'); await T.page.evaluate(() => document.activeElement.blur()); await sleep(4500);
  midnight(T); T.fail = null; await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(900);
  const told = await toast(T); await sleep(2500); await T.tick(); await sleep(900);
  say(/weren.t ordered/.test(told) && (await toast(T)) === told, 'midnight: "weren\'t ordered" isn\'t covered by the news of the new day', '"' + told + '", then "' + (await toast(T)) + '"');
});
CASES.push(async (open, say) => {   // "From now on" ends the par for today it shows: said as what it is
  const T = await open({ phone: true }); ana(T, 5); await list(T); await sheet(T); midnight(T); await sleep(3200);
  await press(T, '#qe-good', 6);
  const told = await toast(T); await sheet(T); await press(T, '#qe-good', 6);
  say(/new day/.test(told) && par(T) === 6, 'midnight: "From now on" is refused once, as a new day', '"' + told + '"; par ' + par(T) + ', "' + (await toast(T)) + '"');
});

run('live_signed_in', CASES);
