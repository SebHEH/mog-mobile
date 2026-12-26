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
//   midnight a list left open while a new day begins, and the next one opened (#165);
//            a day picked under Override, the cursor in a box, a count that gets there just
//            after the close, last night's number not saved before one of this morning, or
//            still on its way when it's typed again, counts typed with no signal the next
//            morning, also right after the phone heard that last night's came too late (#167)
//   signal   counts typed with no signal stay on the list once it is back (#169), and
//            Today goes on by itself once they are sent (#168), the full order list with it;
//            a save that fails late: the next morning, after the number was corrected, or
//            behind another one of the same number;
//            Retry on Today
//   desk     on a computer Today beside an open list goes on after a quick edit (#168);
//            another list opened before this one's read is back, or its save; the full
//            order list opened right after a number is typed, with no signal too, and
//            another list opened, or counting on, a sheet or Review, while that save hangs
//   vendor   renamed, or removed, in Manage while its list is open (#166)
// A change it doesn't cover: add a case here, or run a list of your own (drive.js).
// A passing run ends "live_signed_in: OK (75 checks)", in about a minute.
const { run, sleep, DAY } = require('./drive.js');
const dowOf = d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T12:00:00Z').getUTCDay()];

const CHOP = 'ITEM-0042', NAPKINS = 'ITEM-0050', ELPIS = 'Elpis Wholesale';
const NEXT = new Date(Date.parse(DAY + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10), LATER = new Date(Date.parse(DAY + 'T12:00:00Z') + 2 * 864e5).toISOString().slice(0, 10);
const par = T => T.s.tables.items.find(i => i.id === CHOP).par;
const setPar = (T, n) => T.theirs(t => { t.items.find(i => i.id === CHOP).par = n; });
// Someone else's par for today, in place of any other.
const ana = (T, n) => { (T.s.quickEdits = T.s.quickEdits || []).forEach(q => { q.active = false; });
  if (n !== null) T.s.quickEdits.push({ qid: 900 + T.s.quickEdits.length, at: new Date().toISOString(), cycle: DAY, by: 'Ana', active: true, review: 'open', kind: 'par_today', vendor: ELPIS, id: CHOP, parBefore: 1, parAfter: n }); };
const inForce = T => (T.s.quickEdits || []).filter(q => q.active).map(q => (q.by || 'me') + ' ' + (q.parAfter === null ? q.id : q.parAfter)).join(', ') || 'none';
const toast = T => T.page.evaluate(() => { const e = document.querySelector('#toast'); return e ? e.textContent.trim() : ''; });
const back = T => T.page.evaluate(() => Array.from(document.querySelectorAll('button')).find(b => /^Back/.test(b.innerText.trim()) && b.offsetParent).click());
const tap = (T, v) => T.page.click('.vendor-card[data-vendor="' + v + '"]');
const card = (T, v) => T.page.evaluate(v => (document.querySelector('.vendor-card[data-vendor="' + v + '"]') || { innerText: 'no card' }).innerText.replace(/\s+/g, ' '), v);
// The open list's own rows, by the end of their ids (what it only offers from another list is no .item).
const rows = T => T.page.evaluate(() => Array.from(document.querySelectorAll('#view-count .item[data-id]')).map(e => e.getAttribute('data-id').slice(-2)).sort().join());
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
  const T = await open({ phone: true }); await list(T); await sleep(700); setPar(T, 8); await T.tick(); await sleep(900);   // the list's own read is back first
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
  const shows = () => T.page.evaluate(id => document.querySelector('#view-count .item[data-id="' + id + '"] .step-val').value, CHOP);
  await T.start(); await row(ELPIS); const before = await shows(); await back(T); await row('Webstaurant'); await sleep(3200);
  midnight(T); await T.tick(); await sleep(900);
  if (!signal) T.fail = () => 'drop';
  await back(T); await sleep(300); await row(ELPIS); await sleep(300);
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

// ---- counting, for the cases below ----
const RAM = 'ITEM-0034', box = id => '#view-count .item[data-id="' + id + '"] .step-val';
const type = async (T, id, n) => { await T.page.fill(box(id), String(n)); await T.page.evaluate(() => document.activeElement.blur()); };
const typed = (T, id) => T.page.evaluate(b => (document.querySelector(b) || { value: 'no row' }).value, box(id));
const saved = (T, day) => Array.from(T.sb.countsIn(T.s, day || DAY).values()).map(c => c.vendor + ' ' + c.id.slice(-2) + '=' + c.onHand).sort().join(', ') || 'none';
const signal = async (T, on) => { T.fail = on ? null : () => 'drop'; await T.ctx.setOffline(!on); };
// The phone's own clock: ownClock before the store opens, then morning sets it to 8 AM of the next day.
const ownClock = T => T.ctx.addInitScript(() => { const R = Date; window.__late = 0; const D = function (...a) { return a.length ? new R(...a) : new R(R.now() + window.__late); }; D.prototype = R.prototype; D.now = () => R.now() + window.__late; D.parse = R.parse; D.UTC = R.UTC; window.Date = D; });
const morning = T => T.page.evaluate(ms => { window.__late = ms; }, new Date(NEXT + 'T08:00:00') - Date.now());
// Webstaurant, which someone has counted, marked reviewed on its card: Today then has "View full order list".
const webReviewed = async T => {
  await T.page.evaluate(() => document.querySelector('.pill-mark[data-mark-vendor="Webstaurant"]').click()); await sleep(300);
  if (await T.page.evaluate(() => document.getElementById('modal').style.display === 'block')) await T.page.click('#modal-confirm');
  await T.page.waitForFunction(() => document.getElementById('view-full-btn') && !document.getElementById('markreview-overlay').classList.contains('open'), null, { timeout: 15000 });
};
const heard = async (T, re) => { let t = ''; for (let i = 0; i < 90; i++) { t = await toast(T); if (re.test(t)) return t; await sleep(100); } return 'not said, only: ' + t; };

CASES.push(async (open, say) => {   // a pick made on yesterday's list
  const T = await open({ phone: true }); T.s.state.emergencyOverride = true; await list(T); await sleep(3200);
  T.s.state.cycleDate = NEXT; T.s.state.dayOfWeek = dowOf(NEXT);
  const pick = async () => { await T.page.waitForSelector('.ovr-chip[data-mult="3"]'); await T.page.click('.ovr-chip[data-mult="3"]'); await sleep(900); };
  await pick(); const told = await toast(T), first = JSON.stringify(T.s.state.vendorPicks);
  await pick();
  say(/new day/.test(told) && first === '{}' && T.s.state.vendorPicks[ELPIS] === 3, 'midnight: a day picked under Override is refused once, and the next goes through', '"' + told + '", ' + first + ', then ' + JSON.stringify(T.s.state.vendorPicks));
});
CASES.push(async (open, say) => {   // the same, and Override is over, as after every close
  const T = await open({ phone: true }); T.s.state.emergencyOverride = true; await list(T); await sleep(3200);
  T.s.state.emergencyOverride = false; midnight(T); await T.page.click('.ovr-chip[data-mult="3"]'); await sleep(900);
  say(/a new day has started/.test(await toast(T)) && JSON.stringify(T.s.state.vendorPicks) === '{}', '   once Override is over it says the new day began, not to try again', '"' + (await toast(T)) + '", ' + JSON.stringify(T.s.state.vendorPicks));
});
for (const pars of ['other pars', 'the same pars']) CASES.push(async (open, say) => {   // counted yesterday, the cursor left in a box
  const T = await open({ phone: true }); if (pars === 'other pars') T.theirs(t => t.vendors.forEach(v => { v.mults = [1, 2, 3, 4, 5, 6, 7]; }));
  T.sb.upsert(T.s, DAY, ELPIS, [{ id: CHOP, onHand: 3 }, { id: RAM, onHand: 4 }], 'Ana'); await list(T);
  const shows = async () => (await typed(T, CHOP)) + ',' + (await typed(T, RAM)), before = await shows();
  midnight(T); await sleep(3200); await T.tick(); await sleep(900);
  say(before === '3,4' && (await shows()) === ',', 'midnight: the cursor in a box, ' + pars + ' on the new day: none of yesterday\'s counts stays on the list', '"' + before + '", then "' + (await shows()) + '"');
  await T.page.keyboard.type('7');
  say((await shows()) === '7,', '   and what is typed next goes in the box the cursor was in', '"' + (await shows()) + '"');
});
CASES.push(async (open, say) => {   // typed before the close, saved a moment after it, the phone's last look between the two
  const T = await open({ phone: true }); await list(T); await type(T, CHOP, 4); await sleep(2200); await T.tick(); await sleep(400); midnight(T);
  const told = await heard(T, /today.s list now/); await sleep(3200); await T.tick(); await sleep(900);
  say(/weren.t ordered/.test(told) && saved(T) === ELPIS + ' 42=4' && saved(T, NEXT) === ELPIS + ' 42=4' && (await typed(T, CHOP)) === '4', 'midnight: a count that gets there just after the close: it says so, and it is on the new day\'s list', '"' + told + '", the old day ' + saved(T) + ', the new one ' + saved(T, NEXT) + ', shows "' + (await typed(T, CHOP)) + '"');
});
CASES.push(async (open, say) => {   // the same, but the signal goes in that moment, and the phone's own clock is still on the old day
  const T = await open({ phone: true }); await list(T); await type(T, CHOP, 4); midnight(T);
  let gone = false; T.fail = fn => { const was = gone; gone = gone || fn === 'mog_save_counts2'; return was ? 'drop' : null; };
  const told = await heard(T, /weren.t ordered/); await sleep(4000); T.fail = null; await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(2500);
  say(/weren.t ordered/.test(told) && saved(T) === ELPIS + ' 42=4' && saved(T, NEXT) === ELPIS + ' 42=4', 'midnight: the same, with the signal gone in that moment and the phone\'s clock behind: it is on the new day\'s list once the signal is back', '"' + told + '", the old day ' + saved(T) + ', the new one ' + saved(T, NEXT));
});
for (const quiet of [false, true]) CASES.push(async (open, say) => {   // put away before last night's number was saved; another one is typed in the morning before that one goes; quiet: with no signal
  const T = await open({ phone: true }); await ownClock(T); await list(T); await type(T, CHOP, 5); midnight(T); await morning(T);
  if (quiet) await signal(T, false);
  await type(T, RAM, 3);
  if (quiet) { await sleep(4700); await signal(T, true); await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); }
  const told = await heard(T, /weren.t ordered/); await sleep(900);
  say(/weren.t ordered/.test(told) && saved(T) === ELPIS + ' 42=5' && saved(T, NEXT) === ELPIS + ' 34=3' + (quiet ? '' : ', ' + ELPIS + ' 42=5'), 'midnight: last night\'s number not saved yet, and one of this morning' + (quiet ? ', with no signal: each is on its own day' : ': this morning\'s is only on today\'s list, last night\'s on both') + ', and it says so', '"' + told + '", the old day ' + saved(T) + ', the new one ' + saved(T, NEXT));
});
for (const late of [false, true]) CASES.push(async (open, say) => {   // the phone's own clock is past the day it holds; late: the signal is back a day after
  const T = await open({ phone: true });
  await ownClock(T);
  await list(T); midnight(T); await signal(T, false);
  await morning(T);
  await type(T, CHOP, 4); await sleep(4700);
  if (late) {
    T.s.state.cycleDate = LATER; T.s.state.dayOfWeek = dowOf(LATER); await signal(T, true); await T.page.evaluate(() => window.dispatchEvent(new Event('online')));
    const told = await heard(T, /weren.t ordered/);
    return say(/weren.t ordered/.test(told) && saved(T, NEXT) === ELPIS + ' 42=4' && saved(T, LATER) === 'none', '   and sent only a day later, it isn\'t in that day\'s order', '"' + told + '", its own day ' + saved(T, NEXT) + ', the day it was sent ' + saved(T, LATER));
  }
  T.fail = fn => (fn === 'mog_save_counts2' ? 'drop' : null); await T.ctx.setOffline(false); await sleep(400);
  await T.tick(); await sleep(900); const shows = await typed(T, CHOP);   // the new day is read, the count not sent yet
  T.fail = null; await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1500);
  say(shows === '4' && saved(T, NEXT) === ELPIS + ' 42=4' && saved(T) === 'none', 'midnight: counted with no signal the next morning: it\'s that day\'s, and stays on screen', 'shows "' + shows + '", the new day ' + saved(T, NEXT) + ', the old one ' + saved(T));
});

// ---- signal ----
CASES.push(async (open, say) => {   // the first looks after it is back answer before the count is sent
  const T = await open({ phone: true }); await list(T);
  await signal(T, false); await type(T, CHOP, 4); await sleep(4700);
  T.fail = fn => (fn === 'mog_save_counts2' ? 'drop' : null); await T.ctx.setOffline(false); await sleep(400);
  const shows = []; for (let i = 0; i < 3; i++) { await T.tick(); await sleep(700); shows.push(await typed(T, CHOP)); }
  T.fail = null; await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(900);
  say(shows.join() === '4,4,4' && saved(T) === ELPIS + ' 42=4', 'signal: a count typed without it stays on the list once it is back, and is sent', JSON.stringify(shows) + ', then ' + saved(T));
});

CASES.push(async (open, say) => {   // the signal is there, only the one save failed: no look in between
  const T = await open({ phone: true }); await list(T); await type(T, CHOP, 4);
  let once = true; T.fail = fn => (fn === 'mog_save_counts2' && once ? (once = false, 'drop') : null); await T.page.click('#save-continue-btn'); await sleep(2500);
  say(!once && saved(T) === ELPIS + ' 42=4', 'signal: one save fails: the count is sent again as soon as Today is back', saved(T));
});

CASES.push(async (open, say) => {   // back on Today before the signal is
  const T = await open({ phone: true }); await list(T);
  await signal(T, false); await type(T, CHOP, 4); await sleep(4700); await back(T); await sleep(400);
  await signal(T, true); await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1500);
  T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 7 }], 'Ana'); await sleep(3200); await T.tick(); await sleep(900);
  say(saved(T) === ELPIS + ' 42=4, Webstaurant 50=7' && /1 \/ 1/.test(await card(T, 'Webstaurant')), 'signal: what waited is sent, and Today goes on showing what others count', saved(T) + '; ' + await card(T, 'Webstaurant'));
});

// The next save stays on its way until the case lets go, then it fails: the server never saw it (arrives: it gets there).
const hang = async (T, arrives) => {
  let go, left; const gone = new Promise(y => { go = y; }), out = new Promise(y => { left = y; });
  await T.ctx.route(/mog_save_counts2/, async r => { if (r.request().method() !== 'POST' || go.used) return r.fallback(); go.used = true; left(); await gone; return arrives ? r.fallback() : r.abort('internetdisconnected').catch(() => {}); });
  return { go, out };
};
CASES.push(async (open, say) => {   // counted in the evening, the phone put away at once, taken out the next morning
  const T = await open({ phone: true });
  await ownClock(T);
  await list(T); const was = await hang(T); await type(T, CHOP, 4); await was.out; midnight(T);
  await morning(T); was.go(); await sleep(600); await T.tick();
  const told = await heard(T, /weren.t ordered/); await sleep(3200); await T.tick(); await sleep(900);
  say(/weren.t ordered/.test(told) && saved(T) === ELPIS + ' 42=4' && saved(T, NEXT) === 'none' && (await typed(T, CHOP)) === '', 'signal: last night\'s save fails this morning: it isn\'t today\'s count, and the phone says it wasn\'t ordered', '"' + told + '", its own day ' + saved(T) + ', today ' + saved(T, NEXT) + ', shows "' + (await typed(T, CHOP)) + '"');
});
CASES.push(async (open, say) => {   // last night's save fails once the list is today's, what waited gets there, and then the signal goes
  const T = await open({ phone: true }); await ownClock(T); await list(T); const was = await hang(T); await type(T, CHOP, 5); await was.out; midnight(T);
  await morning(T); await sleep(3200); await T.tick(); await sleep(900); was.go(); await sleep(600); await T.tick(); const told = await heard(T, /weren.t ordered/);
  await signal(T, false); await type(T, CHOP, 4); await sleep(4700); await back(T); await sleep(400); await tap(T, ELPIS); await sleep(900); const shows = await typed(T, CHOP);
  await signal(T, true); await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(5500);
  say(/weren.t ordered/.test(told) && shows === '4' && saved(T) === ELPIS + ' 42=5' && saved(T, NEXT) === ELPIS + ' 42=4', 'signal: gone again right after that: the list opened again has this morning\'s number, not last night\'s', '"' + told + '", shows "' + shows + '", its own day ' + saved(T) + ', today ' + saved(T, NEXT));
});
CASES.push(async (open, say) => {   // last night's number still on its way in the morning, when another is typed over it
  const T = await open({ phone: true }); await ownClock(T); await list(T); const was = await hang(T, true); await type(T, CHOP, 5); await was.out; midnight(T); await morning(T);
  await type(T, CHOP, 4); await T.page.click('#save-continue-btn'); await sleep(900); was.go(); const told = await heard(T, /weren.t ordered/); await sleep(900);
  say(/weren.t ordered/.test(told) && saved(T) === ELPIS + ' 42=5' && saved(T, NEXT) === ELPIS + ' 42=4', 'midnight: last night\'s number gets there after it was typed again this morning: this morning\'s stays on today\'s list', '"' + told + '", its own day ' + saved(T) + ', today ' + saved(T, NEXT));
});
CASES.push(async (open, say) => {   // last night's number and this morning's in one Save for later; the signal goes between the two
  const T = await open({ phone: true }); await ownClock(T); await list(T); await type(T, CHOP, 5); midnight(T); await morning(T); await type(T, RAM, 3);
  T.fail = (fn, b) => (fn === 'mog_save_counts2' && b.p_items.some(i => i.id === RAM) ? 'drop' : null); await T.page.click('#save-continue-btn');
  const told = await heard(T, /weren.t ordered/); await sleep(3000); const then = await toast(T);
  say(/weren.t ordered/.test(told) && then === told, 'midnight: "weren\'t ordered" stays its time when the next save fails', '"' + told + '", 3 s later "' + then + '"');
});
CASES.push(async (open, say) => {   // the number corrected while its first save hangs, then Save for later
  const T = await open({ phone: true }); await list(T); const was = await hang(T); await type(T, CHOP, 3); await was.out; await type(T, CHOP, 5);
  await T.page.click('#save-continue-btn'); await sleep(900); was.go(); await sleep(1500); await T.tick(); await sleep(900);
  say(saved(T) === ELPIS + ' 42=5', 'signal: a save that fails after the number was corrected doesn\'t put the old one back', saved(T));
});
CASES.push(async (open, say) => {   // Save for later while the number's own save still hangs, and both fail
  const T = await open({ phone: true }); await list(T); const was = await hang(T); await type(T, CHOP, 4); await was.out;
  T.fail = fn => (fn === 'mog_save_counts2' ? 'drop' : null); T.delay = 1500; await T.page.click('#save-continue-btn'); await sleep(300); was.go();
  const told = await heard(T, /Saved/); T.fail = null; T.delay = 0; await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1500);
  say(/Saved offline/.test(told) && saved(T) === ELPIS + ' 42=4', 'signal: Save for later, and both saves of the number fail: it says the number waits, and it is sent later', '"' + told + '", then ' + saved(T));
});
CASES.push(async (open, say) => {   // the server refuses a save, and then the signal goes
  const T = await open({ phone: true }); await list(T); await type(T, CHOP, 4);
  T.fail = fn => (fn === 'mog_save_counts2' ? 500 : null); await T.page.click('#save-continue-btn'); const first = await heard(T, /Couldn.t save/);
  await signal(T, false); await T.page.click('#save-continue-btn'); const told = await heard(T, /Saved offline/);
  say(/Couldn.t save/.test(first) && /Saved offline/.test(told), 'signal: Save for later right after "Couldn\'t save", with no signal by then: it says the number waits', '"' + first + '", then "' + told + '"');
});
CASES.push(async (open, say) => {   // the same count twice: with signal, then without
  const T = await open({ phone: true }); setPar(T, 10); T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 1 }], 'Ana'); await list(T); await type(T, CHOP, 1); await sleep(4700); await back(T); await sleep(400);
  await webReviewed(T);
  const full = async () => { await T.page.evaluate(() => document.getElementById('view-full-btn').click()); await sleep(900);
    return T.page.evaluate(() => (/Chopsticks.{0,40}/i.exec(document.getElementById('view-recap').innerText.replace(/\s+/g, ' ')) || ['no chopsticks'])[0]); };
  const first = await full(); await back(T); await tap(T, ELPIS); await T.page.waitForSelector(box(CHOP));
  await signal(T, false); await type(T, CHOP, 4); await sleep(4700); await back(T); await sleep(400);
  await signal(T, true); await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1500);
  const then = await full();
  say(/1 on hand 9\b/.test(first) && /4 on hand 6\b/.test(then), 'signal: the full order list has the count that waited', first + ', then ' + then);
});
CASES.push(async (open, say) => {   // Today asked for on a bad signal, just after a list was reviewed
  const T = await open({ phone: true }); await list(T); await type(T, CHOP, 4); await T.page.click('#review-btn'); await T.page.waitForSelector('#markreview-btn');
  await T.page.click('#markreview-btn'); await T.page.waitForFunction(() => document.getElementById('modal').style.display === 'block'); await T.page.click('#modal-confirm');
  await T.page.waitForFunction(() => document.getElementById('view-today').offsetParent && !document.getElementById('markreview-overlay').classList.contains('open'), null, { timeout: 15000 }); await sleep(3200);   // reads within 3 s share one answer
  T.fail = () => 'drop'; await T.page.evaluate(() => Array.from(document.querySelectorAll('[data-tab="today"]')).find(e => e.offsetParent).click());
  await T.page.waitForSelector('#retry-btn', { timeout: 25000 }); T.fail = null; await T.page.click('#retry-btn'); await sleep(1500);
  say(/Reviewed/.test(await card(T, ELPIS)), 'signal: Retry brings Today back, and what was reviewed still is', await card(T, ELPIS));
});

// ---- desk ----
CASES.push(async (open, say) => {   // Webstaurant's read is still out when Elpis Wholesale's list opens
  const T = await open({ width: 1360, height: 900 }); await T.start(); await sleep(3200);
  T.late = fn => (fn === 'mog_snapshot2' ? 1500 : 0); await tap(T, 'Webstaurant'); await sleep(300); await tap(T, ELPIS); await sleep(2600);
  const open1 = await rows(T); await signal(T, false); await tap(T, 'Webstaurant'); await sleep(600);
  say(open1 === '34,42' && (await rows(T)) === '50', 'desk: another list opened before this one\'s read is back: each keeps its own items', ELPIS + ' ' + open1 + ', then Webstaurant with no signal ' + (await rows(T)));
});
CASES.push(async (open, say) => {
  const T = await open({ width: 1360, height: 900 }); await T.start(); await sleep(400);
  await T.page.click('.vendor-card[data-vendor="' + ELPIS + '"]'); await T.page.waitForSelector(box(CHOP));
  await sheet(T); await press(T, '#qe-today', 2);
  T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 7 }], 'Ana'); await sleep(3200); await T.tick(); await sleep(900);
  say(/1 \/ 1/.test(await card(T, 'Webstaurant')), 'desk: after a quick edit on the open list, Today beside it still shows what others count', await card(T, 'Webstaurant'));
});

for (const quiet of [false, true]) CASES.push(async (open, say) => {   // "View full order list" right after a number, before it saves itself; quiet: with no signal
  const T = await open({ width: 1360, height: 900 }); setPar(T, 10); T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 1 }], 'Ana');
  await T.start(); await webReviewed(T); await tap(T, ELPIS); await T.page.waitForSelector(box(CHOP)); if (quiet) await signal(T, false); await type(T, CHOP, 4);
  await T.page.evaluate(() => document.getElementById('view-full-btn').click()); await sleep(1500);
  const has = await T.page.evaluate(() => (/Chopsticks.{0,40}/i.exec(document.getElementById('view-recap').innerText.replace(/\s+/g, ' ')) || ['no chopsticks'])[0]);
  if (quiet) { await signal(T, true); await T.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1500); }
  say(/4 on hand 6\b/.test(has) && saved(T) === ELPIS + ' 42=4, Webstaurant 50=1', 'desk: the full order list opened right after a number is typed' + (quiet ? ', with no signal' : '') + ': it has the number, and the number is saved', has + '; ' + saved(T));
});
CASES.push(async (open, say) => {   // "View full order list" while the number's save hangs; nothing seems to happen, so another list is opened and typed into
  const T = await open({ width: 1360, height: 900 }); T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 1 }], 'Ana');
  await T.start(); await webReviewed(T); await tap(T, ELPIS); await T.page.waitForSelector(box(CHOP)); const was = await hang(T); await type(T, CHOP, 4);
  await T.page.evaluate(() => document.getElementById('view-full-btn').click()); await was.out;
  await tap(T, 'Webstaurant'); await T.page.click('#modal-confirm'); await T.page.waitForSelector(box(NAPKINS)); await type(T, NAPKINS, 7); was.go(); await sleep(5200);
  const on = await T.page.evaluate(() => ['count', 'recap'].filter(v => document.getElementById('view-' + v).offsetParent).join());
  say(on === 'count' && saved(T) === ELPIS + ' 42=4, Webstaurant 50=7', 'desk: the full order list pressed while a save hangs, then another list: that one stays, and both numbers are saved', on + '; ' + saved(T));
});
CASES.push(async (open, say) => {   // the same, and counting goes on: the save is through between two digits
  const T = await open({ width: 1360, height: 900 }); T.sb.upsert(T.s, DAY, 'Webstaurant', [{ id: NAPKINS, onHand: 1 }], 'Ana');
  await T.start(); await webReviewed(T); await tap(T, ELPIS); await T.page.waitForSelector(box(CHOP)); const was = await hang(T, true); await type(T, CHOP, 4);
  await T.page.evaluate(() => document.getElementById('view-full-btn').click()); await was.out;
  await T.page.click(box(RAM)); await T.page.keyboard.type('1'); was.go(); await sleep(900); await T.page.keyboard.type('5'); await sleep(5200);
  say((await rows(T)) === '34,42' && saved(T) === ELPIS + ' 34=15, ' + ELPIS + ' 42=4, Webstaurant 50=1', 'desk: the full order list pressed while a save hangs, and counting goes on: the list stays, and that number is saved whole', saved(T));
});
for (const then of ['sheet', 'Review']) CASES.push(async (open, say) => {   // another list pressed while a save is out, then something on this one
  const T = await open({ width: 1360, height: 900 }); await list(T); T.late = fn => (fn === 'mog_save_counts2' ? 1500 : 0); await type(T, CHOP, 4); await tap(T, 'Webstaurant');
  if (then === 'sheet') await sheet(T); else await T.page.click('#review-btn');
  await sleep(2800); if (then === 'sheet') { await T.page.click('#qe-cancel'); await sleep(300); } else await T.page.waitForSelector('#markreview-btn');
  say((await top(T)) === ELPIS, 'desk: another list pressed while a save hangs, then ' + (then === 'sheet' ? 'an item\'s sheet' : 'Review') + ': it is about the list that was open', 'on "' + (await top(T)) + '"');
});
CASES.push(async (open, say) => {   // a number typed on the next list while a save of the one before still hangs
  const T = await open({ width: 1360, height: 900 }); await list(T); const was = await hang(T); await type(T, CHOP, 4); await was.out;
  await tap(T, 'Webstaurant'); await T.page.waitForSelector(box(NAPKINS)); await type(T, NAPKINS, 7); await sleep(4400); was.go(); await sleep(4800);
  say(saved(T) === ELPIS + ' 42=4, Webstaurant 50=7', 'desk: a number typed while the list before it is still being saved is saved by itself too', saved(T));
});

// ---- vendor ---- as Manage does it: one step in the change log
const NOW = 'Elpis Foods';
const rename = (T, to) => {
  const r = T.sb.handle('mog_editor_apply', { p_token: T.sb.handle('mog_editor_login', { p_slug: T.slug, p_pin: '2222' }).data.token, p_label: 'x', p_by: 'Sam', p_ops: [{ rename: 'vendors', from: ELPIS, to }] });
  if (!r.ok) throw new Error('not renamed: ' + r.error);
};
const remove = T => T.theirs(t => {
  t.vendors = t.vendors.filter(v => v.name !== ELPIS); t.pickRows = t.pickRows.filter(p => p.vendor !== ELPIS);
  t.items.forEach(i => { i.eligible = i.eligible.filter(v => v !== ELPIS); if (i.primaryVendor === ELPIS) i.primaryVendor = i.eligible[0] || null; });
});
const top = T => T.page.evaluate(() => { const e = document.getElementById('topbar-title'); return (e.querySelector('.lang-en') || e).textContent; });
for (const to of [NOW, ELPIS.toUpperCase()]) CASES.push(async (open, say) => {
  const T = await open({ phone: true }); await list(T); await type(T, RAM, 7); await sleep(4700);
  rename(T, to); await T.page.focus(box(CHOP)); await T.page.fill(box(CHOP), '4');   // typed, not saved yet, the cursor still in it
  await T.tick(); const told = await heard(T, /is now/), at = await top(T), shows = [await typed(T, RAM), await typed(T, CHOP)].join();
  await sleep(4700); await T.page.evaluate(() => document.activeElement.blur());
  say(told === ELPIS + ' is now ' + to && at === to && shows === '7,4' && saved(T) === to + ' 34=7, ' + to + ' 42=4', 'vendor: renamed to "' + to + '" under an open list: it says so and goes on, with every count', '"' + told + '", on top "' + at + '", shows ' + shows + '; ' + saved(T));
  await sheet(T); await press(T, '#qe-today', 2);
  say(inForce(T) === 'me 2' && /Saved/.test(await toast(T)), '   a par for today goes through there', 'in force ' + inForce(T) + ', "' + (await toast(T)) + '"');
});
CASES.push(async (open, say) => {   // a count that waited on the phone
  const T = await open({ phone: true }); await list(T); await signal(T, false); await type(T, CHOP, 4); await sleep(4700);
  rename(T, NOW); await signal(T, true); await sleep(600); await T.tick();
  const told = await heard(T, /is now/);
  say(told === ELPIS + ' is now ' + NOW && saved(T) === NOW + ' 42=4' && (await typed(T, CHOP)) === '4', 'vendor: renamed while a count waits with no signal: it goes under the new name', '"' + told + '", ' + saved(T) + ', shows "' + (await typed(T, CHOP)) + '"');
});
CASES.push(async (open, say) => {   // nothing counted yet; its items are on lists that come before the new name; then the signal goes
  const T = await open({ phone: true }), to = 'Wholesale Elpis'; await list(T); await T.page.evaluate(() => document.activeElement.blur());
  rename(T, to); await T.tick(); await heard(T, /is now/); await T.tick(); await sleep(900);
  say((await rows(T)) === '34,42', 'vendor: renamed: what isn\'t counted yet stays on its list', await rows(T));
  await signal(T, false); await back(T); await sleep(500); const today = await card(T, to), opened = [];
  for (const v of ['Webstaurant', to]) { await tap(T, v); await sleep(600); opened.push(await rows(T)); await back(T); await sleep(400); }
  say(today !== 'no card' && opened.join(' + ') === '50 + 34,42', '   and with no signal right after it, Today has its cards and opens every list', today + '; ' + opened.join(' + '));
});
CASES.push(async (open, say) => {   // what waited came after the close, and the vendor has a new name
  const T = await open({ phone: true }); await list(T); await signal(T, false); await type(T, CHOP, 4); await sleep(4700);
  midnight(T); rename(T, NOW); T.fail = fn => (fn === 'mog_save_counts2' ? 'drop' : null); await T.ctx.setOffline(false); await sleep(600);
  T.fail = null; await T.tick();   // the look brings the new name, and sends what waited
  const first = await heard(T, /weren.t ordered/), at = Date.now(); let then = await heard(T, /is now/); if (!/is now/.test(then)) then = await heard(T, /is now/);
  say(/weren.t ordered/.test(first) && then === ELPIS + ' is now ' + NOW && Date.now() - at > 7000, 'vendor: "weren\'t ordered" stays its time before the new name is said', '"' + first + '", ' + Math.round((Date.now() - at) / 1000) + ' s later "' + then + '"');
});
CASES.push(async (open, say) => {   // Today still has the card of the old name
  const T = await open({ phone: true }); await T.start(); await sleep(3200); rename(T, NOW);
  await T.page.click('.vendor-card[data-vendor="' + ELPIS + '"]'); await T.page.waitForSelector(box(CHOP));
  await type(T, CHOP, 4); await sleep(4700); await T.tick(); const told = await heard(T, /is now/);
  say(told === ELPIS + ' is now ' + NOW && (await top(T)) === NOW && saved(T) === NOW + ' 42=4', 'vendor: opened from Today\'s old card after the rename', '"' + told + '", on top "' + (await top(T)) + '", ' + saved(T));
});
for (const busy of [false, true]) CASES.push(async (open, say) => {   // removed, the item sheet open or not
  const T = await open({ phone: true }); await list(T); await T.page.evaluate(() => document.activeElement.blur());
  if (busy) await sheet(T);
  remove(T); await sleep(3200); await T.tick(); await sleep(900);
  const waits = await T.page.evaluate(() => !!document.getElementById('qe-par'));
  if (busy) { await T.page.click('#qe-cancel'); await T.tick(); }
  const told = await heard(T, /was removed/);
  const left = await T.page.evaluate(() => getComputedStyle(document.getElementById('view-count')).display + ' ' + Array.from(document.querySelectorAll('.vendor-card')).map(c => c.getAttribute('data-vendor')).join());
  say(waits === busy && told === ELPIS + ' was removed. Counts on its list aren\'t ordered.' && /^none /.test(left) && left.indexOf(ELPIS) < 0, 'vendor: removed' + (busy ? ' with the item sheet open: once that is closed,' : ':') + ' the list closes and says why', '"' + told + '", ' + left);
});

run('live_signed_in', CASES);
