'use strict';
// No browser: the night's own code (supabase/functions/close/core.mjs) on a store whose vendor was renamed between two counts,
// the second one saved under the old name, as e14 shows an open list does. Pars 10; 7 and 4 counted, so 3 and 6 to order.
//   node _preview/r2_edits/e21_close.js
const path = require('path'), root = path.join(__dirname, '..', '..');
const mod = require(path.join(root, 'tests', 'fake_supabase.js')), FakeSupabase = mod.FakeSupabase || mod;
const { pathToFileURL } = require('url');
(async () => {
  const { closeFromSnapshot } = await import(pathToFileURL(path.join(root, 'supabase', 'functions', 'close', 'core.mjs')).href);
  const night = renamed => {
    const sb = new FakeSupabase(Date.now()), slug = 'rprfo';
    sb.provision(slug);
    const s = sb.stores.get(slug), DAY = new Date(Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const it = (id, name, seq) => ({ id, name, primaryVendor: 'Elpis Wholesale', pack: 'CASE', par: 10, active: true, useMult: true, notes: '', sku: '', category: '', eligible: ['Elpis Wholesale'], seq });
    Object.assign(s, {
      profile: { timeZone: 'America/New_York', location: 'Test', abbr: 'T', concept: 'roll-play' }, side: 'FOH',
      phoneDirect: true, editorDirect: true, closeDirect: true, pins: { pin: '2222', master: '9999' }, recipients: [], version: 1,
      tables: { vendors: [{ name: 'Elpis Wholesale', mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }], areas: [{ name: 'Lobby', ord: 10 }],
        items: [it('ITEM-0034', 'Ramekin Cups (2oz)', 2), it('ITEM-0042', 'Chopsticks', 3)],
        pickRows: [{ vendor: 'Elpis Wholesale', id: 'ITEM-0034', area: 'Lobby', shelfOrder: 10, seq: 2 }, { vendor: 'Elpis Wholesale', id: 'ITEM-0042', area: 'Lobby', shelfOrder: 20, seq: 3 }] },
      state: { cycleDate: DAY, dayOfWeek: new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/New_York' }), emergencyOverride: false, vendorPicks: {}, todaysLog: [] }
    });
    sb.editorPublish(s);
    const tok = sb.handle('mog_login', { p_slug: slug, p_pin: '2222' }).data.token;
    const count = (id, n) => { const r = sb.handle('mog_save_counts2', { p_token: tok, p_cycle_date: DAY, p_vendor: 'Elpis Wholesale', p_items: [{ id, onHand: n }], p_by: 'me' }); return r.ok ? 'ok, saved ' + r.data.saved : r.error; };
    const a = count('ITEM-0034', 7);
    let how = 'not renamed';
    if (renamed) {
      const ed = sb.handle('mog_editor_login', { p_slug: slug, p_pin: '2222' }).data.token;
      const r = sb.handle('mog_editor_apply', { p_token: ed, p_label: 'x', p_by: 'Sam', p_ops: [{ rename: 'vendors', from: 'Elpis Wholesale', to: 'Elpis Foods' }] });
      how = r.ok ? 'renamed in between' : 'NOT RENAMED ' + r.error;
    }
    const b = count('ITEM-0042', 4);
    sb.nowMs += 24 * 3600e3;
    const snap = sb.snapshot(slug, s), close = closeFromSnapshot(JSON.parse(JSON.stringify(snap.data || snap)));
    console.log(how + ': the two saves answered "' + a + '", "' + b + '"; the night\'s order: ' +
      (close.rows.map(r => JSON.stringify(r)).join('\n     ') || 'nothing'));
  };
  night(false); night(true);
})().catch(e => { console.error(e); process.exit(1); });
