'use strict';
// Scroll, long lists, a renamed main vendor under backup items, a rename right after a save with the signal gone.
const X = require('./x.js');
const { sleep, ELPIS, WEB, CHOP, RAM, NAPKINS, TRA } = X;
const desk = (open, o, at) => X.begin(open, Object.assign({ phone: false, width: 1280, height: 700 }, o), at);
const long = T => X.big(T, 18);
X.run('s8 scroll and names', [
  async (open, ck, log) => {   // 0: a computer, Today scrolled down beside a list; a par for today; then a look; then a rename elsewhere; then the minute
    const T = await desk(open, { before: long });
    await X.scroll(T, 600); const a = await X.scroll(T);
    await X.openList(T, 'Lyon'); await sleep(300); const b = await X.scroll(T);
    await X.par(T, X.own('Lyon', 1), 7, '#qe-today'); await sleep(300); const c = await X.scroll(T);
    await X.tick(T, 700); const d = await X.scroll(T);
    X.rename(T, 'Lyon Foods', 'Lyon'); await sleep(3100); await X.tick(T, 900); const e = await X.scroll(T);
    await X.minute(T); const f = await X.scroll(T);
    ck([b, c, d, e, f].every(x => Math.abs(x - a) <= 2), 'Today stays where it was scrolled', 'scrolled ' + a + ', list open ' + b + ', par for today ' + c + ', look ' + d + ', renamed ' + e + ', minute ' + f);
  },
  async (open, ck, log) => {   // 1: a phone: Today scrolled; Ana counts; look; minute; rename
    const T = await X.begin(open, { before: long });
    await X.scroll(T, 700); const a = await X.scroll(T);
    X.other(T, 'Ana').count('Sysco', X.own('Sysco', 1), 1); await sleep(3100); await X.tick(T); const b = await X.scroll(T);
    await X.minute(T); const c = await X.scroll(T);
    X.rename(T, 'Lyon Foods', 'Lyon'); await sleep(3100); await X.tick(T, 900); const d = await X.scroll(T);
    ck([b, c, d].every(x => Math.abs(x - a) <= 2), 'Today stays where it was scrolled', 'scrolled ' + a + ', look ' + b + ', minute ' + c + ', rename ' + d + ' | card Lyon Foods: ' + (await X.card(T, 'Lyon Foods')) + ' | Sysco ' + (await X.card(T, 'Sysco')));
  },
  async (open, ck, log) => {   // 2: Webstaurant's list open, Override off: Elpis (main vendor of its backup items) renamed elsewhere
    const T = await X.begin(open); await X.openList(T, WEB);
    log('before', (await X.list(T)) + ' || ' + (await X.text(T, '#view-count')).slice(0, 400));
    X.rename(T, 'Elpis Foods'); await sleep(3100); await X.tick(T, 700); await sleep(3100); await X.tick(T, 700);
    const l = await X.text(T, '#view-count');
    ck(!/Elpis Wholesale/.test(l) && /Elpis Foods/.test(l), 'its backup box carries the new name', (await X.list(T)) + ' || ' + l.slice(0, 400));
  },
  async (open, ck, log) => {   // 3: the same with the cursor in a box, then without
    const T = await X.begin(open); await X.openList(T, WEB); await T.page.click(X.box(NAPKINS));
    X.rename(T, 'Elpis Foods'); await sleep(3100); await X.tick(T, 700);
    log('cursor in the box', await X.list(T));
    await T.page.evaluate(() => document.activeElement.blur()); await sleep(3100); await X.tick(T, 700);
    const l = await X.text(T, '#view-count');
    ck(!/Elpis Wholesale/.test(l) && /Elpis Foods/.test(l), 'cursor gone, one look later the new name', (await X.list(T)) + ' || ' + l.slice(0, 300));
  },
  async (open, ck, log) => {   // 4: saved, renamed elsewhere, one look on the list, then the signal goes: does the card open?
    const T = await X.begin(open); await X.openList(T); await X.type(T, CHOP, 3); await sleep(4600);
    X.rename(T, 'Elpis Foods'); await X.tick(T, 900);
    await X.signal(T, false); await X.back(T); await sleep(500);
    log('Today', await X.cards(T));
    let ok = true, why = '';
    try { await X.openList(T, 'Elpis Foods'); } catch (e) { ok = false; why = String(e.message).split('\n')[0]; }
    ck(ok, 'with no signal the renamed card opens its list', ok ? await X.list(T) : why + ' ' + (await X.text(T, '#view-count')).slice(0, 200));
  },
  async (open, ck, log) => {   // 5: on Today: just saved and back, renamed, a look, the signal goes at once
    const T = await X.begin(open); await X.openList(T); await X.type(T, CHOP, 3); await X.back(T);
    X.rename(T, 'Elpis Foods'); await sleep(3100); await X.tick(T, 700);
    await X.signal(T, false);
    log('Today', await X.cards(T));
    let ok = true, why = '';
    try { await X.openList(T, 'Elpis Foods'); } catch (e) { ok = false; why = String(e.message).split('\n')[0]; }
    ck(ok, 'with no signal the renamed card opens its list', ok ? await X.list(T) : why + ' ' + (await X.text(T, '#view-count')).slice(0, 200));
  }
]);
