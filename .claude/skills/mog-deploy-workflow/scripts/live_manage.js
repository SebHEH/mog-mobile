#!/usr/bin/env node
'use strict';
// The Manage pages on a computer screen, as a store gets them, against a
// stand-in database (drive.js: no PIN, item or save reaches the real one). Run
// it on the canary after a change to a Manage page, and on a store still on the
// build before, where what changed has to fail.
//
//   node .claude/skills/mog-deploy-workflow/scripts/live_manage.js [slug] [an address, or a build's folder]
//
// What it holds:
//   shelf   a backup taken off a vendor's list in Shelf to Sheet leaves the item's card too (2026-12-22)
//   bulk    a bulk change, then a save in the open item (audit #154, 2026-12-24)
//   next    another item, vendor or page clicked while a save is out (#155, #156)
//   pin     the page's own PIN card over an open panel (#144)
//   rename  a rename saved with another change, over someone else's (#157)
//   review  what the independent review of those fixes found
//   notes   Apply on a phone's change for one day, on a page opened a while ago
//           (audit #158, 2026-12-25), and one that can't be applied (#164)
//   import  "Imported" closed, then a save, over someone else's change (#163)
//   par     a par being typed: it and each day's amount, before and after (2026-12-26)
// A change it doesn't cover: add a case here, or run a list of your own (drive.js).
// A passing run ends "live_manage: OK (87 checks)", in about a minute.
const { run, sleep } = require('./drive.js');

const RAMEKINS = 'ITEM-0034', CHOPSTICKS = 'ITEM-0042', NAPKINS = 'ITEM-0050';
const LOADED = {
  items: () => document.querySelectorAll('#it-tbody tr[data-id]').length === 3,
  vendors: () => document.querySelectorAll('#vd-tbody tr[data-name]').length === 3,
  areas: () => document.querySelectorAll('#ar-list li.ar-row').length > 1,
  overview: () => !!document.querySelector('[data-apply]'),
  pickpath: () => !!document.querySelector('.sh-v[data-vendor="Webstaurant"]')
};
// The page, opened from the app's sidebar as a manager does; or by itself, its own PIN card first.
const inApp = async (open, name) => { const T = await open(); await T.start(); await T.go(name); return [T, await T.frame(name + '.html', LOADED[name])]; };
const byItself = async (open, name) => { const T = await open({ width: 860 }); return [T, await T.alone(name + '.html', LOADED[name])]; };

// The database, as text.
const item = (T, id) => T.s.tables.items.find(i => i.id === id);
const areaOf = (T, id) => Array.from(new Set(T.s.tables.pickRows.filter(r => r.id === id).map(r => r.area))).join('+') || 'none';
const row = (T, id) => { const i = item(T, id); return i ? [i.name, i.pack, 'par ' + i.par, i.eligible.join('+'), areaOf(T, id), i.active ? 'on' : 'off'].join(' | ') : 'gone'; };
const vendor = (T, name) => { const v = T.s.tables.vendors.find(x => x.name === name); return v ? [v.name, v.mults.join(''), v.cutoff || '-', (v.contact || {}).phone || '-', v.meName || '-'].join(' | ') : 'gone'; };

// The page. An item or a vendor clicked in the list, ticked, open in the panel; the panel, as text.
const pick = (f, id) => f.click('#it-tbody tr[data-id="' + id + '"] .it-name');
const pickV = (f, name) => f.click('#vd-tbody tr[data-name="' + name + '"]');
const openItem = async (f, id) => { await pick(f, id); await f.waitForSelector('#pn-pack'); };
const openVendor = async (f, name) => { await pickV(f, name); await f.waitForSelector('#pn-mename'); };
const tick = (f, id) => f.evaluate(i => document.querySelector('input[data-chk="' + i + '"]').click(), id);
const value = (f, id) => f.evaluate(i => document.getElementById(i).value, id);
const panel = f => f.evaluate(() => {
  const p = document.querySelector('#it-panel, #vd-panel'), q = s => p.querySelector(s) || {};
  return p.hidden ? 'closed' : [q('.pn-title').textContent, q('#pn-name').value, 'Save ' + (q('#pn-save').disabled ? 'off' : 'on'), q('#pn-status').textContent].join(' / ');
});
const bar = f => f.evaluate(() => Array.from(document.querySelectorAll('#it-bulk .bk-btn, #it-bulk .bk-select')).map(b => (b.disabled ? 'off' : 'on')).join());
const said = f => f.waitForFunction(() => /Saved|Someone/.test(document.getElementById('pn-status').textContent))
  .then(() => f.evaluate(() => document.getElementById('pn-status').textContent), () => 'no answer');
const toasted = f => f.waitForFunction(() => !document.getElementById('it-toast').hidden, null, { timeout: 15000 });
const lastButton = f => f.evaluate(() => { const b = document.querySelectorAll('#mge-dlg-btns button'); b[b.length - 1].click(); });
const press = (f, id) => f.evaluate(i => document.getElementById(i).click(), id);   // also where the side rail covers it (#161)
const typeInto = async (T, f, id, text) => {   // with the mouse and the keyboard, so a locked field stays as it is
  const b = await (await f.$('#' + id)).boundingBox();
  await T.page.mouse.click(b.x + b.width - 8, b.y + b.height / 2); await T.page.keyboard.press('End'); await T.page.keyboard.type(text);
};
const DOWN = fn => (fn === 'mog_editor_apply' ? 500 : null);

const CASES = [];

// ---- shelf ----
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'pickpath');
  const card = () => item(T, RAMEKINS).eligible.join(', ');
  const lists = () => T.s.tables.pickRows.filter(r => r.id === RAMEKINS).map(r => r.vendor).sort().join(', ');
  const now = [];
  await f.click('.sh-v[data-vendor="Webstaurant"]');
  await f.waitForFunction(() => /Ramekin/.test(document.getElementById('sh-lists').innerText));
  const select = await f.waitForSelector('xpath=//li[contains(@class,"sh-row")][.//b[text()="Ramekin Cups (2oz)"]]//select');
  await select.selectOption('-1');
  const box = await f.$eval('.sh-notyet', n => n.innerText.replace(/\s+/g, ' ').trim());
  say(/Saving takes Webstaurant off this item\. Pick an area to keep it\./.test(box), 'shelf: a backup taken off the list is told before the save', box);
  await f.click('#sh-save');
  await f.waitForFunction(() => !document.getElementById('sh-toast').hidden);
  const toast = await f.$eval('#sh-toast', n => n.textContent), saved = T.s.changeLog[T.s.changeLog.length - 1];
  say(toast === 'Saved Webstaurant’s list (2 items). Webstaurant is no longer a backup for Ramekin Cups (2oz).' &&
      saved.label === 'Saved the Webstaurant list (2 items); took Webstaurant off Ramekin Cups (2oz)', '   the save says so, on the page and in Changes', saved.label);
  now.push(card() + ' / ' + lists());
  // An unrelated edit through the page's own server call, as Items sends it.
  await f.evaluate(() => new Promise((yes, no) => google.script.run.withSuccessHandler(yes).withFailureHandler(no)
    .webedit_call(window.__MOG_EDITOR_HOST__.state.token, 'commitUpsertItem', [{ mode: 'edit', lookup: 'ITEM-0034', name: 'Ramekin Cups (2oz)', vendor: 'Elpis Wholesale',
      pack: 'Case', par: 1, active: 'true', useMult: 'true', eligibleVendors: ['Elpis Wholesale', 'Transfer'], areaName: '' }], { envelope: 1 })));
  now.push(card() + ' / ' + lists());
  say(now.every(x => x === 'Elpis Wholesale, Transfer / Elpis Wholesale, Transfer'), '   card and count lists agree, and a later pack edit keeps it so', now.join(' ; '));
  const undo = c => T.sb.handle('mog_editor_undo', { p_token: Array.from(T.s.sessions.keys()).pop(), p_change_id: c.id, p_by: 'x' }).ok;
  const both = undo(T.s.changeLog[T.s.changeLog.length - 1]) && undo(T.s.changeLog.find(c => c.label === saved.label));
  say(both && card() + ' / ' + lists() === 'Elpis Wholesale, Webstaurant, Transfer / Elpis Wholesale, Transfer, Webstaurant', '   both Undos put it back', card() + ' / ' + lists());
});

// ---- bulk: Chopsticks is open, the ticked items get a bulk change ----
const BULK = {
  'moved to an area': f => f.selectOption('#bk-area', 'Lobby Cabinets'),
  'made inactive': f => f.click('[data-bulk="off"]'),
  'added to a vendor': f => f.selectOption('#bk-addto', 'Transfer')
};
const ticked = async (open, ids) => { const [T, f] = await inApp(open, 'items'); await openItem(f, CHOPSTICKS); for (const id of ids) await tick(f, id); T.delay = 800; return [T, f]; };
for (const what of Object.keys(BULK)) CASES.push(async (open, say) => {
  const [T, f] = await ticked(open, [CHOPSTICKS]);
  await BULK[what](f); await toasted(f);
  const want = row(T, CHOPSTICKS).replace('CASE', 'BOX of 40');
  await f.fill('#pn-pack', 'BOX of 40'); await f.click('#pn-save'); await said(f);
  say(row(T, CHOPSTICKS) === want, 'bulk: ' + what + ', then a new pack saved in the open item: both kept', row(T, CHOPSTICKS));
});
for (const word of ['Cancel', 'Don\'t save', 'Save changes']) CASES.push(async (open, say) => {
  const [T, f] = await ticked(open, [CHOPSTICKS, NAPKINS]);
  await f.fill('#pn-pack', 'BOX of 40');
  await BULK['moved to an area'](f); await sleep(200);
  if (!(await T.dialog(f))) return say(false, 'bulk: over unsaved typing it asks first (' + word + ')', 'nothing asked');
  await T.answer(f, word);
  if (word === 'Cancel') {
    await sleep(1200);
    const menu = await f.evaluate(() => { const b = document.getElementById('bk-area'); return (b.value || 'empty') + (b.disabled ? ', grey' : ''); });
    say(areaOf(T, CHOPSTICKS) === 'Expo' && (await value(f, 'pn-pack')) === 'BOX of 40' && menu === 'empty', 'bulk: asked, Cancel: nothing sent, the typing kept, the menu back', menu);
    await BULK['moved to an area'](f); await sleep(200);
    return say(!!(await T.dialog(f)), '   the same area picked again asks again');
  }
  await toasted(f); await sleep(300);
  const pack = word === 'Save changes' ? 'BOX of 40' : 'CASE', shown = (await value(f, 'pn-area')) + ', ' + (await value(f, 'pn-pack')) + ', ' + (await panel(f));
  say(row(T, CHOPSTICKS) === 'Chopsticks | ' + pack + ' | par 1 | Elpis Wholesale+Webstaurant | Lobby Cabinets | on' && areaOf(T, NAPKINS) === 'Lobby Cabinets', 'bulk: asked, ' + word + ': saved', row(T, CHOPSTICKS));
  say(shown.indexOf('Lobby Cabinets, ' + pack + ',') === 0 && /Save off/.test(shown), '   and the panel shows it', shown);
});
CASES.push(async (open, say) => {
  const [T, f] = await ticked(open, [CHOPSTICKS]); T.delay = 1500;
  await BULK['moved to an area'](f); await typeInto(T, f, 'pn-pack', 'XX');
  const during = await value(f, 'pn-pack');
  await toasted(f); await sleep(200);
  const after = (await value(f, 'pn-pack')) + ', ' + (await value(f, 'pn-area'));
  say(during === 'CASE' && after === 'CASE, Lobby Cabinets', 'bulk: typed while it is out: the field is locked, then shows the new area', during + '; ' + after);
  await typeInto(T, f, 'pn-pack', '9');
  say((await value(f, 'pn-pack')) === 'CASE9' && /Save on/.test(await panel(f)), '   and open again after it');
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'items');
  await f.click('#it-add-btn'); await f.fill('#pn-name', 'Straws'); await tick(f, CHOPSTICKS); T.delay = 800;
  await BULK['moved to an area'](f); await sleep(200);
  say(!(await T.dialog(f)), 'bulk: a new item half typed: nothing to ask');
  await toasted(f); await sleep(200);
  const p = await panel(f);
  say(/ \/ Straws \/ Save on/.test(p) && areaOf(T, CHOPSTICKS) === 'Lobby Cabinets', '   it is still there, Add item on', p);
});
CASES.push(async (open, say) => {
  const [T, f] = await ticked(open, [NAPKINS]);
  T.theirs(t => { t.items.find(i => i.id === CHOPSTICKS).par = 9; t.items.find(i => i.id === NAPKINS).notes = 'theirs'; });
  await BULK['made inactive'](f); await toasted(f); await sleep(200);
  await f.fill('#pn-pack', 'BOX of 40'); await f.click('#pn-save');
  const says = await said(f);
  say(item(T, CHOPSTICKS).par === 9, 'bulk: someone else\'s par on the open item outlives its next save', row(T, CHOPSTICKS) + '; "' + says + '"');
});

// ---- next: a new pack typed on Chopsticks, saved, and on before the answer ----
const typed = async open => { const [T, f] = await inApp(open, 'items'); await openItem(f, CHOPSTICKS); await f.fill('#pn-pack', 'BOX of 40'); T.delay = 1200; return [T, f]; };
const dontSave = async (T, f) => { const q = await T.dialog(f).catch(() => null); if (q) await T.answer(f, 'Don\'t save'); return q; };
CASES.push(async (open, say) => {
  const [T, f] = await typed(open);
  await f.click('#pn-save'); await sleep(150); await pick(f, NAPKINS); await sleep(100);
  const q = await dontSave(T, f);
  say(!q, 'next: Save, then another item at once: nothing to ask', q || '');
  await sleep(2200);
  const p = await panel(f);
  say(/^Napkins \/ Napkins \/ Save off/.test(p), '   it opens with its own values', p);
  T.delay = 0; await f.fill('#pn-par', '7'); await f.click('#pn-save'); await sleep(600);
  say(row(T, NAPKINS) === 'Napkins | CASE | par 7 | Webstaurant | Lobby Cabinets | on', '   its next save writes its own', row(T, NAPKINS));
  say(row(T, CHOPSTICKS) === 'Chopsticks | BOX of 40 | par 1 | Elpis Wholesale+Webstaurant | Expo | on', '   and the first is saved', row(T, CHOPSTICKS));
});
CASES.push(async (open, say) => {
  const [T, f] = await typed(open); T.fail = DOWN;
  await f.click('#pn-save'); await sleep(150); await pick(f, NAPKINS); await sleep(2200);
  const q = await T.dialog(f), p = await panel(f);
  say(!!q && /^Chopsticks/.test(p) && /server had a problem/.test(p), 'next: the save fails: asked over the item that failed, which says why', p);
  T.fail = null;
  if (q) { await T.answer(f, 'Save changes'); await sleep(3200); }
  const then = await panel(f);
  say(/^Napkins \/ Napkins/.test(then) && item(T, CHOPSTICKS).pack === 'BOX of 40', '   Save changes: saved, then on to the next', then);
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'items'); await openItem(f, CHOPSTICKS); T.delay = 1200;
  await f.click('#pn-delete'); await T.answer(f, 'Delete'); await sleep(150); await pick(f, NAPKINS); await sleep(2200);
  const p = await panel(f);
  say(/^Napkins \/ Napkins/.test(p) && !item(T, CHOPSTICKS), 'next: Delete, then another item at once: it opens and stays open', p);
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'items');
  await f.click('#it-add-btn'); await f.fill('#pn-name', 'Straws'); await f.fill('#pn-par', '2'); await f.selectOption('#pn-vendor', 'Transfer'); await f.selectOption('#pn-area', 'Expo');
  T.delay = 1200;
  await f.click('#pn-save'); await sleep(150); await pick(f, NAPKINS); await sleep(100);
  const q = await dontSave(T, f);
  await sleep(2200);
  const p = await panel(f);
  say(!q && /^Napkins \/ Napkins/.test(p) && T.s.tables.items.some(i => i.name === 'Straws'), 'next: Add item, then another item at once', (q ? 'asked; ' : '') + p);
});
CASES.push(async (open, say) => {
  const [T, f] = await typed(open);
  await f.click('#pn-save'); await sleep(150); await typeInto(T, f, 'pn-name', ' XL');
  const during = await panel(f);
  await said(f);
  say(/^Chopsticks \/ Chopsticks \//.test(during), 'next: typed while the save is out: the field is locked', during);
  T.fail = DOWN;
  await typeInto(T, f, 'pn-name', ' XL'); await f.click('#pn-save');
  await f.waitForFunction(() => /problem/.test(document.getElementById('pn-status').textContent)); await typeInto(T, f, 'pn-name', 'L');
  const after = await panel(f);
  say(/ \/ Chopsticks XLL \/ Save on/.test(after), '   open again once a save failed, the typing kept', after);
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'items'); await tick(f, NAPKINS); await openItem(f, CHOPSTICKS); await f.fill('#pn-pack', 'BOX of 40'); T.delay = 300;
  await f.click('#pn-save'); await said(f);
  say(!/off/.test(await bar(f)), 'next: ticked items: the bulk bar works after a save in the panel', await bar(f));
});
CASES.push(async (open, say) => {
  const [T, f] = await typed(open);
  await f.click('#pn-save'); await sleep(150); await T.go('vendors'); await sleep(100);
  const q = await dontSave(T, f);
  say(!q, 'next: Save, then Vendors in the sidebar: nothing to ask', q || '');
  const there = await T.frame('vendors.html', LOADED.vendors).then(() => true, () => false);
  say(there && item(T, CHOPSTICKS).pack === 'BOX of 40', '   Vendors opens, the item is saved', row(T, CHOPSTICKS));
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'vendors'); await openVendor(f, 'Transfer'); await f.fill('#pn-mename', 'Transfer Inc.'); T.delay = 1200;
  await f.click('#pn-save'); await sleep(150); await pickV(f, 'Webstaurant'); await sleep(100);
  const q = await dontSave(T, f);
  await sleep(2200);
  const p = await panel(f);
  say(!q && /^Webstaurant \/ Webstaurant \/ Save off/.test(p), 'next: Vendors: Save, then another vendor at once', (q ? 'asked; ' : '') + p);
  say(vendor(T, 'Transfer') === 'Transfer | 1111111 | - | - | Transfer Inc.' && vendor(T, 'Webstaurant') === 'Webstaurant | 1111111 | - | - | -', '   each row its own', vendor(T, 'Transfer') + ' ; ' + vendor(T, 'Webstaurant'));
});

// ---- pin: a panel open, someone else's save, a new PIN set in HQ, the page's own PIN card ----
const cardOverItem = async (open, unsaved) => {
  const [T, f] = await byItself(open, 'items'); await openItem(f, CHOPSTICKS);
  if (unsaved) await f.fill('#pn-pack', 'BOX of 40');
  T.theirs(t => { t.items.find(x => x.id === CHOPSTICKS).par = 9; });
  T.changePin('3333');
  if (unsaved) await f.click('#pn-save'); else { await tick(f, NAPKINS); await f.click('[data-bulk="off"]'); }
  return [T, f];
};
const BOTH = 'Chopsticks | BOX of 40 | par 9 | Elpis Wholesale+Webstaurant | Expo | on';
CASES.push(async (open, say) => {
  const [T, f] = await cardOverItem(open, false);
  await T.cardIn('3333'); await sleep(900);
  say((await value(f, 'pn-par')) === '9', 'pin: Items, nothing typed: the open item shows their par', await value(f, 'pn-par'));
  await f.fill('#pn-pack', 'BOX of 40'); await f.click('#pn-save');
  const says = await said(f);
  say(row(T, CHOPSTICKS) === BOTH, '   and a save keeps it', row(T, CHOPSTICKS) + '; "' + says + '"');
});
CASES.push(async (open, say) => {   // the par flags still on their way
  const [T, f] = await cardOverItem(open, false);
  await T.page.route(/rpc\/mog_history/, async r => { await sleep(4000); return r.fallback(); });
  await T.cardIn('3333');
  await f.fill('#pn-pack', 'BOX of 40'); await f.click('#pn-save');
  const says = await said(f);
  say(row(T, CHOPSTICKS) === BOTH, 'pin: Items, typed and saved before the par flags came', row(T, CHOPSTICKS) + '; "' + says + '"');
  await sleep(3500);
  say((await value(f, 'pn-pack')) === 'BOX of 40' && /Save off/.test(await panel(f)), '   the panel once they came', await panel(f));
});
CASES.push(async (open, say) => {
  const [T, f] = await cardOverItem(open, true);
  await T.cardIn('3333'); await sleep(900);
  say((await value(f, 'pn-pack')) === 'BOX of 40' && /Save on/.test(await panel(f)), 'pin: Items, typed and not saved: the typing stays', await panel(f));
  await f.click('#pn-save');
  const says = await said(f);
  say(row(T, CHOPSTICKS) === BOTH, '   a save keeps both', row(T, CHOPSTICKS) + '; "' + says + '"');
});
for (const unsaved of [false, true]) CASES.push(async (open, say) => {
  const [T, f] = await byItself(open, 'vendors'); await openVendor(f, 'Transfer');
  if (unsaved) await f.fill('#pn-mename', 'Transfer Inc.');
  T.theirs(t => { t.vendors.find(x => x.name === 'Transfer').mults = [2, 0, 0, 0, 0, 0, 0]; });
  T.changePin('3333');
  if (unsaved) await f.click('#pn-save'); else { await press(f, 'pn-remove'); await sleep(100); await lastButton(f); }
  await T.cardIn('3333'); await sleep(900);
  if (!unsaved) {
    const days = await f.evaluate(() => Array.from(document.querySelectorAll('#vd-panel [data-mult]')).map(x => x.value).join(''));
    say(days === '2000000', 'pin: Vendors, nothing typed: the open vendor shows their days', days);
    await f.fill('#pn-mename', 'Transfer Inc.');
  }
  await f.click('#pn-save');
  const says = await said(f);
  say(vendor(T, 'Transfer') === 'Transfer | 2000000 | - | - | Transfer Inc.', (unsaved ? 'pin: Vendors, typed and not saved: ' : '   and ') + 'a save keeps both', vendor(T, 'Transfer') + '; "' + says + '"');
});
CASES.push(async (open, say) => {
  const [T, f] = await byItself(open, 'vendors'); await openVendor(f, 'Transfer');
  const to = v => (v === 'Transfer' ? 'Transfer (Tysons)' : v);
  T.theirs(t => {
    t.vendors.forEach(v => { v.name = to(v.name); });
    t.items.forEach(i => { i.eligible = i.eligible.map(to); i.primaryVendor = to(i.primaryVendor); });
    t.pickRows.forEach(r => { r.vendor = to(r.vendor); });
  });
  T.changePin('3333');
  await press(f, 'pn-remove'); await sleep(100); await lastButton(f);
  await T.cardIn('3333'); await sleep(900);
  say((await panel(f)) === 'closed', 'pin: Vendors: the open vendor renamed by someone meanwhile: its panel closes', await panel(f));
});

// ---- rename ----
const ELPIS = 'Elpis Wholesale';
const renamed = async (open, change, phone) => {   // Elpis Wholesale becomes Elpis, over someone else's change
  const [T, f] = await inApp(open, 'vendors'); await openVendor(f, ELPIS);
  T.theirs(t => change(t.vendors.find(x => x.name === ELPIS)));
  await f.fill('#pn-name', 'Elpis'); if (phone) await f.fill('#pn-c-phone', phone);
  T.delay = 300; await f.click('#pn-save');
  return [T, f, await said(f)];
};
CASES.push(async (open, say) => {
  const [T, f, says] = await renamed(open, v => { v.cutoff = '10:00'; v.mults = [2, 0, 2, 0, 3, 0, 0]; }, '222');
  say(vendor(T, 'Elpis') === 'Elpis | 2020300 | 10:00 | 222 | -', 'rename: a vendor, with a new phone, over their days and cutoff: all kept', vendor(T, 'Elpis') + '; "' + says + '"');
  say((await value(f, 'pn-cutoff')) === '10:00', '   the panel shows their cutoff', await value(f, 'pn-cutoff'));
});
CASES.push(async (open, say) => {
  const [T, , says] = await renamed(open, v => { v.contact = { phone: '111' }; }, '222');
  say(vendor(T, ELPIS) === 'Elpis Wholesale | 1111111 | - | 111 | -' && /Someone else/.test(says), 'rename: with a new phone, they set a phone too: refused, theirs stays', vendor(T, ELPIS) + '; "' + says + '"');
});
CASES.push(async (open, say) => {
  const [T, , says] = await renamed(open, v => { v.cutoff = '10:00'; }, '');
  say(vendor(T, 'Elpis') === 'Elpis | 1111111 | 10:00 | - | -' && item(T, CHOPSTICKS).eligible.join('+') === 'Elpis+Webstaurant', 'rename: alone, over their cutoff', vendor(T, 'Elpis') + '; "' + says + '"');
});
// Storage areas: one button of the row that names the area.
const inArea = (f, name, what) => f.evaluate(([n, w]) => {
  const r = Array.from(document.querySelectorAll('#ar-list li.ar-row')).find(x => x.innerText.indexOf(n) >= 0);
  (w === 'rename' ? r.querySelector('button[data-act="rename"], button[data-rename], .ar-rename') : Array.from(r.querySelectorAll('button')).find(b => /up/i.test(b.getAttribute('aria-label') || ''))).click();
}, [name, what]);
const areas = T => T.s.tables.areas.map(a => a.name + ':' + a.ord).join(' ');
const areaToast = f => f.evaluate(() => document.getElementById('ar-toast').textContent);
CASES.push(async (open, say) => {
  const T = await open();
  T.theirs(t => { t.areas.push({ name: 'Dry', ord: 30 }); });
  await T.start(); await T.go('areas');
  const f = await T.frame('areas.html', LOADED.areas);
  T.theirs(t => { t.areas = [{ name: 'Lobby Cabinets', ord: 10 }, { name: 'Dry', ord: 20 }, { name: 'Expo', ord: 30 }]; });
  await inArea(f, 'Expo', 'rename');
  await f.fill('#ar-rename-input', 'Front'); await f.press('#ar-rename-input', 'Enter');
  await inArea(f, 'Front', 'up');
  T.delay = 300; await f.click('#ar-save'); await sleep(1800);
  say(areas(T) === 'Lobby Cabinets:10 Dry:20 Expo:30' && /Someone else/.test(await areaToast(f)), 'rename: an area, and moved, over their order: refused, theirs stays', areas(T) + '; "' + (await areaToast(f)) + '"');
});

// ---- review ----
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'items'); await openItem(f, CHOPSTICKS); T.delay = 1000; T.fail = DOWN;
  await press(f, 'pn-delete'); await sleep(100); await lastButton(f); await sleep(150); await pick(f, NAPKINS); await sleep(1800);
  const p = await panel(f);
  say(/^Chopsticks .*server had a problem/.test(p), 'review: a delete that failed, another item clicked: it stays and says so', p);
  T.fail = null; T.delay = 0; await pick(f, NAPKINS); await sleep(300);
  say(/^Napkins/.test(await panel(f)), '   and the next click opens the other item', await panel(f));
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'vendors'); await openVendor(f, 'Transfer'); T.delay = 1000; T.fail = DOWN;
  await f.click('#pn-remove'); await sleep(100); await lastButton(f); await sleep(150); await pickV(f, 'Webstaurant'); await sleep(1800);
  const p = await panel(f);
  say(/^Transfer .*server had a problem/.test(p), 'review: a vendor removal that failed, another vendor clicked: the same', p);
});
CASES.push(async (open, say) => {   // the bulk question's Save changes, the ticks changed while it is out
  const [T, f] = await inApp(open, 'items'); await tick(f, NAPKINS); await openItem(f, CHOPSTICKS); await f.fill('#pn-pack', 'BOX'); T.delay = 1200;
  await f.click('#it-bulk [data-bulk="off"]'); await sleep(100);
  if (await T.dialog(f)) await T.answer(f, 'Save changes');
  await sleep(200);
  const cancel = await f.evaluate(() => document.getElementById('pn-cancel').disabled), grey = await bar(f);
  say(/^off/.test(grey) && cancel, 'review: while the save is out the bulk bar and Cancel are grey', grey + ', Cancel ' + (cancel ? 'off' : 'on'));
  await tick(f, NAPKINS); await tick(f, RAMEKINS); await sleep(3600);
  say(!item(T, NAPKINS).active && item(T, RAMEKINS).active && item(T, CHOPSTICKS).pack === 'BOX', '   the change goes to what was ticked when it was pressed', [NAPKINS, RAMEKINS, CHOPSTICKS].map(id => row(T, id)).join(' ; '));
  const left = await f.evaluate(() => Array.from(document.querySelectorAll('#it-tbody input[type="checkbox"]:checked')).map(x => x.closest('tr').getAttribute('data-id')).join());
  say(left === RAMEKINS, '   the tick made meanwhile stays', left || 'none');
  say(!/off/.test(await bar(f)), '   the bulk bar works again', await bar(f));
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'items'); await openItem(f, CHOPSTICKS); await f.fill('#pn-pack', 'BOX'); T.delay = 900; T.fail = DOWN;
  await f.click('#pn-save'); await sleep(150); await tick(f, NAPKINS); await sleep(1500);
  say(!/off/.test(await bar(f)) && /Save on/.test(await panel(f)), 'review: after a save that failed the bulk bar works', await bar(f));
});
CASES.push(async (open, say) => {   // the storage area did not save, and the next item is open
  const [T, f] = await inApp(open, 'items'); await openItem(f, CHOPSTICKS);
  T.theirs(t => { t.areas[0].name = 'Lobby'; t.pickRows.forEach(r => { if (r.area === 'Lobby Cabinets') r.area = 'Lobby'; }); t.items.find(x => x.id === CHOPSTICKS).name = 'Chop Sticks'; });
  await f.selectOption('#pn-area', 'Lobby Cabinets'); await f.fill('#pn-par', '4'); T.delay = 700;
  await f.click('#pn-save'); await sleep(150); await pick(f, NAPKINS);
  let told = '';
  for (let i = 0; i < 60 && !/area/.test(told); i++) { await sleep(100); told = await f.evaluate(() => document.getElementById('it-toast').textContent); }
  say(item(T, CHOPSTICKS).par === 4 && /storage area didn.t save/.test(told), 'review: an area that did not save is told, the next item open', '"' + told + '" ' + (await panel(f)));
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'areas');
  T.theirs(t => { t.areas[1].name = 'EXPO'; t.pickRows.forEach(r => { if (r.area === 'Expo') r.area = 'EXPO'; }); });
  await inArea(f, 'Expo', 'up');
  T.delay = 200; await f.click('#ar-save'); await sleep(1500);
  say(/EXPO/.test(areas(T)) && /Someone else/.test(await areaToast(f)), 'review: their rename in letter case only stays', areas(T) + '; "' + (await areaToast(f)) + '"');
});
CASES.push(async (open, say) => {   // the answer lost, one more field typed
  const [T, f] = await inApp(open, 'items'); await openItem(f, CHOPSTICKS); await f.fill('#pn-pack', 'BOX');
  let n = 0; T.fail = fn => (fn === 'mog_editor_apply' && ++n === 1 ? 'lost' : null);
  await f.click('#pn-save');
  await f.waitForFunction(() => { const s = document.getElementById('pn-status').textContent; return s && !/Saving/.test(s); }, null, { timeout: 15000 });
  await f.fill('#pn-par', '5'); await f.click('#pn-save'); await sleep(1500);
  say(item(T, CHOPSTICKS).par === 5 && item(T, CHOPSTICKS).pack === 'BOX', 'review: the answer lost, a par typed, saved again: it saves', row(T, CHOPSTICKS) + '; ' + (await panel(f)));
});

// ---- notes: Needs review on the Overview, one of Maria's from a day that is over ----
const note = (T, more) => { T.s.quickEdits = [Object.assign({ qid: 900, at: new Date().toISOString(), cycle: '2026-12-20', by: 'Maria', active: false, review: 'open', vendor: 'Elpis Wholesale', id: CHOPSTICKS, parBefore: null, parAfter: null }, more)]; };
const asks = f => f.evaluate(() => { const o = document.querySelector('#mge-dlg-overlay.open'); return o ? o.innerText.replace(/\s+/g, ' ').trim() : ''; });
const overview = async (open, more, theirs) => { const T = await open(); note(T, more); if (theirs) T.theirs(theirs); await T.start(); await T.go('overview'); return [T, await T.frame('overview.html', LOADED.overview)]; };
const apply = async (T, f) => {   // what it asked, then what the page says and lists once it's done
  await f.click('[data-apply]'); await sleep(300);
  const asked = await asks(f); await T.answer(f, 'Apply'); await sleep(1800);
  const now = await T.frame('overview.html');
  return { asked, says: await asks(now), left: !!(await now.$('[data-apply]')) };
};
const listed = async T => {   // its message answered: what the page lists then
  await T.answer(await T.frame('overview.html'), 'OK'); await sleep(900);
  return (await T.frame('overview.html', () => !!document.getElementById('ov-attn-h'))).evaluate(() => Array.from(document.querySelectorAll('.ov-attn .ov-row-title')).map(e => e.textContent).join(' | '));
};
CASES.push(async (open, say) => {
  const [T, f] = await overview(open, { kind: 'par_today', parBefore: 1, parAfter: 3 }, t => { t.items.find(i => i.id === CHOPSTICKS).par = 8; });
  const r = await apply(T, f);
  say(/8 → 3 \(the par was 1 that day\)/.test(r.asked) && item(T, CHOPSTICKS).par === 3 && !r.left, 'notes: asks about the par it writes over', '"' + r.asked + '" ' + row(T, CHOPSTICKS));
});
for (const more of [{ kind: 'par_today', parBefore: 1, parAfter: 3 }, { kind: 'add_today', id: NAPKINS }]) for (const how of ['dismissed', 'reverted']) CASES.push(async (open, say) => {
  const [T, f] = await overview(open, more), was = JSON.stringify(T.s.tables);
  T.s.quickEdits[0].review = how;
  const r = await apply(T, f), then = await listed(T);
  say(JSON.stringify(T.s.tables) === was && /no longer waiting/.test(r.says) && !/Maria|one day|Added to/.test(then), 'notes: ' + more.kind + ' ' + how + ' meanwhile: nothing changes, it says so, the row goes', '"' + r.says + '" then ' + (then || 'none'));
});
CASES.push(async (open, say) => {   // the phone set another par since
  const [T, f] = await overview(open, { kind: 'par_today', parBefore: 1, parAfter: 3 });
  T.s.quickEdits[0].review = 'reverted'; T.s.quickEdits.push(Object.assign({}, T.s.quickEdits[0], { qid: 901, review: 'open', parAfter: 4 }));
  const r = await apply(T, f), then = await listed(T);
  say(/no longer waiting/.test(r.says) && item(T, CHOPSTICKS).par === 1 && /1 → 4/.test(then), 'notes: changed again on the phone: says so, then lists the new one', '"' + r.says + '" then ' + then);
});
CASES.push(async (open, say) => {   // the page says 3, the note says 3, it's 8 by now
  const [T, f] = await overview(open, { kind: 'par_today', parBefore: 1, parAfter: 3 }, t => { t.items.find(i => i.id === CHOPSTICKS).par = 3; });
  T.theirs(t => { t.items.find(i => i.id === CHOPSTICKS).par = 8; });
  const r = await apply(T, f);
  say(/changed just now/.test(r.says) && r.left && T.s.quickEdits[0].review === 'open' && item(T, CHOPSTICKS).par === 8, 'notes: the par changed since the page opened: says so, and the note stays', '"' + r.says + '" ' + row(T, CHOPSTICKS));
});
CASES.push(async (open, say) => {   // a slow connection, two notes
  const T = await open(); note(T, { kind: 'par_today', parBefore: 1, parAfter: 3 });
  T.s.quickEdits.push(Object.assign({}, T.s.quickEdits[0], { qid: 901, id: RAMEKINS, parAfter: 6 }));
  await T.start(); await T.go('overview');
  const f = await T.frame('overview.html', LOADED.overview);
  T.delay = 700; await f.click('[data-apply="900"]'); await sleep(300); await T.answer(f, 'Apply'); await sleep(200);
  const off = await f.evaluate(() => { MOG_OVERVIEW_REFRESH(); return Array.from(document.querySelectorAll('[data-apply], [data-dismiss]')).every(b => getComputedStyle(b).pointerEvents === 'none'); });   // drawn again meanwhile, too
  await sleep(4000); T.delay = 0;
  const g = await T.frame('overview.html', LOADED.overview);
  await g.click('[data-apply="901"]'); await sleep(300); await T.answer(g, 'Apply'); await sleep(1800);
  say(off && item(T, CHOPSTICKS).par === 3 && item(T, RAMEKINS).par === 6 && T.s.quickEdits.every(q => q.review === 'applied'), 'notes: two applied on a slow connection: the second waits for the first, both are in', (off ? 'off' : 'on') + '; ' + row(T, CHOPSTICKS) + '; ' + row(T, RAMEKINS));
});
CASES.push(async (open, say) => {   // two notes, one dismissed
  const T = await open(); note(T, { kind: 'par_today', parBefore: 1, parAfter: 3 });
  T.s.quickEdits.push(Object.assign({}, T.s.quickEdits[0], { qid: 901, id: RAMEKINS, parAfter: 6 }));
  await T.start(); await T.go('overview');
  const f = await T.frame('overview.html', LOADED.overview);
  await f.click('[data-dismiss="900"]'); await sleep(900);
  await f.click('[data-apply="901"]'); await sleep(400);
  const asked = await asks(f); if (asked) { await T.answer(f, 'Apply'); await sleep(1800); }
  say(/→ 6/.test(asked) && item(T, RAMEKINS).par === 6 && item(T, CHOPSTICKS).par === 1 && T.s.quickEdits.map(q => q.review).join() === 'dismissed,applied', 'notes: one dismissed, then the next applied: it asks, and it\'s in', '"' + asked + '"; ' + row(T, RAMEKINS));
});
CASES.push(async (open, say) => {   // on to another page before the first answer
  const [T, f] = await overview(open, { kind: 'par_today', parBefore: 1, parAfter: 3 });
  T.delay = 700; await f.click('[data-apply]'); await sleep(300); await T.answer(f, 'Apply'); await sleep(200);
  await T.go('items'); await sleep(4000); T.delay = 0;
  const g = await T.frame('items.html', LOADED.items);
  say(item(T, CHOPSTICKS).par === 3 && T.s.quickEdits[0].review === 'applied' && !(await asks(g)), 'notes: Items pressed right after Apply: it\'s saved, then Items opens', row(T, CHOPSTICKS) + '; the note ' + T.s.quickEdits[0].review);
});
CASES.push(async (open, say) => {   // someone renames its vendor while the page is open
  const [T, f] = await overview(open, { kind: 'add_today', vendor: 'Transfer', id: CHOPSTICKS });
  T.theirs(t => { Object.assign(t, JSON.parse(JSON.stringify(t).replace(/"Transfer"/g, '"Transfer Tysons"'))); }); T.s.quickEdits[0].vendor = 'Transfer Tysons';
  const r = await apply(T, f);
  say(!r.says && T.s.tables.pickRows.some(p => p.vendor === 'Transfer Tysons' && p.id === CHOPSTICKS) && !r.left, 'notes: its vendor was renamed meanwhile: it goes on that vendor\'s list', '"' + r.says + '"; the note ' + T.s.quickEdits[0].review);
});
CASES.push(async (open, say) => {   // someone made it permanent while the page is open
  const [T, f] = await overview(open, { kind: 'par_today', parBefore: 1, parAfter: 3 });
  T.s.quickEdits[0].review = 'applied'; T.theirs(t => { t.items.find(i => i.id === CHOPSTICKS).par = 3; });
  await f.click('[data-dismiss]'); await sleep(900);
  say(/^Dismiss This one is no longer waiting/.test(await asks(f)), 'notes: Dismiss after someone applied it says so', '"' + (await asks(f)) + '"');
});
for (const [what, why, more, theirs] of [
  ['a vendor the store dropped', /"Costco" isn.t at this store any more\. Press Dismiss/, { vendor: 'Costco' }],
  ['an inactive item', /"Napkins" is inactive/, { id: NAPKINS }, t => { t.items.find(i => i.id === NAPKINS).active = false; }],
  ['an item with no storage area', /"Lids" has no storage area/, { id: 'ITEM-0051' }, t => t.items.push(Object.assign({}, t.items[2], { id: 'ITEM-0051', name: 'Lids', seq: 5, primaryVendor: 'Transfer', eligible: ['Transfer'] }))]
]) CASES.push(async (open, say) => {
  const [T, f] = await overview(open, Object.assign({ kind: 'add_today' }, more), theirs), was = JSON.stringify(T.s.tables);
  const r = await apply(T, f);
  say(why.test(r.says) && r.left && T.s.quickEdits[0].review === 'open' && JSON.stringify(T.s.tables) === was, 'notes: ' + what + ' can\'t go on the list: says why, and the note stays', '"' + r.says + '"');
});

// ---- import: Chopsticks is open; they set its par to 9 and add an item, so the import reads the list again ----
const CSV = 'Vendor,Vendor Item Name,Product,Category,Item Code,Last Purch Date\nElpis Wholesale,STRAW PAPER BLK,Paper Straws,Paper Goods,PS-1,' + new Date().toISOString().slice(0, 10) + '\n';
for (const [way, leave] of [['OK', (T, f) => T.answer(f, 'OK')], ['a click beside it', (T, f) => f.click('#mge-dlg-overlay', { position: { x: 8, y: 8 } })]]) CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'items'); await openItem(f, CHOPSTICKS);
  T.theirs(t => { t.items.find(i => i.id === CHOPSTICKS).par = 9; t.items.push(Object.assign({}, t.items[2], { id: 'ITEM-0051', name: 'Lids', seq: 5, primaryVendor: 'Transfer', eligible: ['Transfer'] })); });
  await f.click('#mge-import-btn');
  await f.setInputFiles('input[data-act="file"]', { name: 'vendorItems.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await f.waitForFunction(() => !document.getElementById('mei-vendor-step').hidden); await f.click('[data-act="go"]');
  await f.waitForFunction(() => !document.getElementById('mei-item-step').hidden); await f.click('[data-act="go"]');
  await f.waitForSelector('#mge-dlg-overlay.open'); await T.answer(f, 'Import');
  await f.waitForFunction(() => document.getElementById('mge-dlg-title').textContent === 'Imported', null, { timeout: 15000 });
  const buttons = await f.evaluate(() => Array.from(document.querySelectorAll('#mge-dlg-btns button')).map(b => b.textContent).join());
  await leave(T, f); await sleep(700);
  const now = await T.frame('items.html', () => document.querySelectorAll('#it-tbody tr[data-id]').length > 2);
  say(buttons === 'OK' && (await now.evaluate(() => document.querySelectorAll('#it-tbody tr[data-id]').length)) === 5, 'import: "Imported" closed with ' + way + ': the page has the new list', buttons + '; ' + (await panel(now)));
  if (await now.evaluate(() => document.getElementById('it-panel').hidden)) await openItem(now, CHOPSTICKS);
  await now.fill('#pn-pack', 'BOX'); await now.click('#pn-save');
  const told = await said(now);
  say(item(T, CHOPSTICKS).par === 9 && item(T, CHOPSTICKS).pack === 'BOX', '   and a save after it keeps their par 9', row(T, CHOPSTICKS) + '; "' + told + '"');
});
// Plain messages have one button; a question keeps both.
CASES.push(async (open, say) => {
  const [T, f] = await overview(open, { kind: 'par_today', parBefore: 1, parAfter: 3 });
  T.fail = fn => (fn === 'mog_editor_review' ? 'drop' : null);
  await f.click('[data-dismiss]');
  await f.waitForSelector('#mge-dlg-overlay.open', { timeout: 20000 });
  say(/^Dismiss .* OK$/.test(await asks(f)) && !/Cancel/.test(await asks(f)), 'notes: a Dismiss with no answer: one button', '"' + (await asks(f)) + '"');
  T.fail = null; await T.answer(f, 'OK'); await f.click('[data-apply]'); await sleep(300);
  say(/Cancel Apply$/.test(await asks(f)), '   the question after it has both', '"' + (await asks(f)) + '"');
});

// ---- par ----
// The table while a par is being typed, as text, what differs with a star.
const change = f => f.evaluate(() => {
  const t = document.querySelector('#pn-preview .pn-change');
  return t ? Array.from(t.rows).map(r => Array.from(r.cells).map(c => (c.className === 'chg' ? '*' : '') + c.textContent).join(' ').trim()).join(' / ') : 'none';
});
CASES.push(async (open, say) => {
  const [T, f] = await inApp(open, 'items');
  await openItem(f, CHOPSTICKS);
  const line = () => f.evaluate(() => document.getElementById('pn-preview').textContent), was = await line();
  const rows = after => 'Par Mon Tue Wed Thu Fri Sat Sun / Before 1 1 1 1 1 1 1 1 / After ' + after;
  say((await change(f)) === 'none' && /Mon 1 · Tue 1/.test(was), 'par: an item just opened: the line as always', was);
  await f.fill('#pn-par', '3');
  say((await change(f)) === rows('*3 *3 *3 *3 *3 *3 *3 *3'), '   a par typed: before and after, what differs marked', await change(f));
  await f.fill('#pn-par', '0.5');
  say((await change(f)) === rows('*0.5 1 1 1 1 1 1 1') && /The amounts stay the same/.test(await line()), '   one that changes no amount says so', await change(f));
  await f.fill('#pn-par', '');
  say((await change(f)) === rows('– – – – – – – –'), '   the box empty: the old ones stay', await change(f));
  await f.click('#pn-cancel');
  say((await change(f)) === 'none' && (await line()) === was, '   Cancel: the line again', await line());
  await f.fill('#pn-par', '3'); await press(f, 'pn-save'); await said(f);
  say((await change(f)) === 'none' && /Mon 3 · Tue 3/.test(await line()) && item(T, CHOPSTICKS).par === 3, '   saved: the line, with the new amounts', await line());
  const wide = await f.evaluate(() => Math.max(...Array.from(document.querySelectorAll('input[name="pn-mode"]')).map(x => x.offsetWidth)));
  say(wide < 20, '   the two round buttons keep their own width', wide + ' px');
});

run('live_manage', CASES);
