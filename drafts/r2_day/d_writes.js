'use strict';
// What is saved from yesterday's list after midnight, before any look: the day pick, "From now on", "Take off today's list", "Back to normal".
//   node _preview/r2_day/d_writes.js rprfo .
const D = require('./day.js');
const { run, sleep, CHOP, NAPKINS, RAM, ELPIS, DAY, NEXT } = D;
const seed = T => T.sb.upsert(T.s, DAY, ELPIS, [{ id: RAM, onHand: 0 }, { id: CHOP, onHand: 0 }], 'Ana');
const picks = T => JSON.stringify(T.s.state.vendorPicks) + ' Override ' + T.s.state.emergencyOverride + ' on ' + T.s.state.cycleDate;
run('d_writes', [
  async (open, say) => {   // the day pick
    const T = await D.watch(await open({ phone: true })); T.s.state.emergencyOverride = true; seed(T); await D.count(T); await sleep(400);
    const before = (await D.view(T, 'count')).slice(0, 110);
    D.close(T); await sleep(3200); await D.mark(T);
    await T.page.click('.ovr-chip[data-mult="4"]'); await sleep(300); await D.idle(T); await sleep(400);
    const p = picks(T), t = await D.toasts(T), after = (await D.view(T, 'count')).slice(0, 110);
    // later that day someone turns Override on: the pick made on yesterday's list sizes the order
    T.s.state.emergencyOverride = true; await sleep(3100); await T.tick(); await sleep(900);
    say(!T.s.state.vendorPicks[ELPIS], 'Override: a day picked on yesterday\'s list after midnight isn\'t kept for the new day', '"' + before + '" | saved ' + p + ' {' + t + '} | "' + after + '" | Override on again: "' + (await D.view(T, 'count')).slice(0, 90) + '" rows ' + (await D.rows(T)));
  },
  async (open, say) => {   // "From now on"
    const T = await D.watch(await open({ phone: true })); seed(T); await D.count(T); await sleep(400);
    D.close(T); await sleep(3200); await D.mark(T);
    await D.sheet(T); await D.save(T, 4, '#qe-good');
    const t = await D.toasts(T), r = await D.rows(T);
    await sleep(3100); await T.tick(); await sleep(800);
    say(/new day/.test(t), '"From now on" after midnight: says that a new day has started (yesterday\'s counts go)', 'par ' + D.item(T).par + ' {' + t + '} | rows ' + r + ' | after a look {' + (await D.toasts(T)) + '} | sheet day ' + T.s.state.cycleDate);
  },
  async (open, say) => {   // "From now on" with a par for today in force yesterday
    const T = await D.watch(await open({ phone: true })); D.ana(T).today(5); seed(T); await D.count(T); await sleep(400);
    D.close(T); (T.s.quickEdits || []).forEach(q => { q.active = false; }); await sleep(3200);
    const s = await D.sheet(T); await D.mark(T); await D.save(T, 4, '#qe-good');
    const t = await D.toasts(T), r = await D.rows(T);
    const s2 = await D.sheet(T); await D.save(T, 4, '#qe-good');
    say(!/changed just now/.test(t), '"From now on", a par for today in force until midnight: the reason is the new day, nobody changed it', '"' + s.all.slice(0, 60) + '" {' + t + '} rows ' + r + ' | again "' + s2.all.slice(0, 40) + '" {' + (await D.toasts(T)) + '} par ' + D.item(T).par);
  },
  async (open, say) => {   // "Take off today's list", then "Back to normal"
    const T = await D.watch(await open({ phone: true })); const A = D.ana(T); A.today(5);
    T.sb.handle('mog_quick_edit', { p_token: T.sb.handle('mog_login', { p_slug: T.slug, p_pin: '2222' }).data.token, p_by: 'Ana', p_cycle_date: DAY, p_kind: 'add_today', p_vendor: ELPIS, p_item_id: NAPKINS });
    seed(T); await D.count(T); await sleep(400);
    const r0 = await D.rows(T);
    D.close(T); await sleep(3200); await D.mark(T);
    await D.sheet(T, NAPKINS); await T.page.click('#qe-takeoff'); await sleep(300); await D.idle(T); await sleep(900);
    const t1 = await D.toasts(T), r1 = await D.rows(T);
    say(/new day/.test(t1) && !/^50|; 50/.test(r1), '"Take off today\'s list" after midnight', r0 + ' | {' + t1 + '} | ' + r1 + ' | edits ' + D.edits(T));
    const T2 = await D.watch(await open({ phone: true })); D.ana(T2).today(5); seed(T2); await D.count(T2); await sleep(400);
    D.close(T2); await sleep(3200); await D.mark(T2);
    await D.sheet(T2); await T2.page.click('#qe-normal'); await sleep(300); await D.idle(T2); await sleep(900);
    say(/new day/.test(await D.toasts(T2)), '"Back to normal" after midnight', '{' + (await D.toasts(T2)) + '} | ' + (await D.rows(T2)) + ' | edits ' + D.edits(T2));
  },
  async (open, say) => {   // Override on over midnight, a look: the picker goes, the message
    const T = await D.watch(await open({ phone: true })); T.s.state.emergencyOverride = true; T.s.state.vendorPicks = { [ELPIS]: 3 }; seed(T); await D.count(T); await sleep(400);
    const r0 = await D.rows(T), v0 = (await D.view(T, 'count')).slice(0, 90);
    D.close(T); await sleep(3200); await D.mark(T); await T.tick(); await sleep(900);
    const v1 = (await D.view(T, 'count')).slice(0, 90);
    say(/new day/.test(await D.toasts(T)) && !/delivery/.test(v1), 'Override on over midnight, then a look', '"' + v0 + '" ' + r0 + ' | {' + (await D.toasts(T)) + '} "' + v1 + '" ' + (await D.rows(T)) + ' | ' + picks(T));
  }
]);
