#!/usr/bin/env node
'use strict';
// Shelf to Sheet on the live canary, signed in, no live data: Edge opens the
// real page, every supabase.co request is answered by tests/fake_supabase.js.
// The Dec 16 case: a backup taken off Webstaurant's list, then an unrelated
// edit of the item (its pack), then Undo.
//   node live_lists.js [slug] [base address]
const os = require('os'), path = require('path');
const REPO = 'C:/Users/RAD-SEB/Documents/Github/mog-mobile';
const { FakeSupabase } = require(path.join(REPO, 'tests', 'fake_supabase.js'));
const { chromium } = require(path.join(os.tmpdir(), 'mog-live-boot', 'node_modules', 'playwright-core'));
const EDGE = process.env.MOG_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SLUG = process.argv[2] || 'rprfo';
const BASE = process.argv[3] || 'https://sebheh.github.io/mog-mobile/';
const DAY = new Date().toISOString().slice(0, 10);
const SHOTS = __dirname;

function world() {
  const sb = new FakeSupabase(Date.now());
  sb.provision(SLUG);
  const s = sb.stores.get(SLUG);
  const it = (id, name, main, eligible, seq) => ({ id, name, primaryVendor: main, pack: 'CASE', par: 1, active: true, useMult: true, notes: '', sku: '', category: '', eligible, seq });
  const vendors = ['Elpis Wholesale', 'Transfer', 'Webstaurant'].map(name => ({ name, mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }));
  const items = [it('ITEM-0034', 'Ramekin Cups (2oz)', 'Elpis Wholesale', ['Elpis Wholesale', 'Webstaurant', 'Transfer'], 2),
                 it('ITEM-0042', 'Chopsticks', 'Elpis Wholesale', ['Elpis Wholesale', 'Webstaurant'], 3),
                 it('ITEM-0050', 'Napkins', 'Webstaurant', ['Webstaurant'], 4)];
  let seq = 1;
  const pickRows = [];
  items.forEach((x, i) => x.eligible.forEach(v => pickRows.push({ vendor: v, id: x.id, area: i === 1 ? 'Expo' : 'Lobby Cabinets', shelfOrder: (i + 1) * 10, seq: ++seq })));
  Object.assign(s, {
    profile: { timeZone: 'America/New_York', location: 'Roll Play Rosslyn FOH', abbr: 'RPR', concept: 'roll-play' }, side: 'FOH',
    phoneDirect: true, editorDirect: true, closeDirect: true, pins: { pin: '2222', master: '9999' }, recipients: [], version: 1,
    tables: { vendors, areas: [{ name: 'Lobby Cabinets', ord: 10 }, { name: 'Expo', ord: 20 }], items, pickRows },
    state: { cycleDate: DAY, dayOfWeek: new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), emergencyOverride: false, vendorPicks: {}, todaysLog: [] }
  });
  sb.editorPublish(s);
  return { sb, s };
}

(async () => {
  const { sb, s } = world();
  const card = id => s.tables.items.find(i => i.id === id).eligible.join(', ');
  const lists = id => s.tables.pickRows.filter(r => r.id === id).map(r => r.vendor).sort().join(', ');
  const browser = await chromium.launch({ executablePath: EDGE });
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const errors = [], calls = [];
  await ctx.route(/supabase\.co/, route => {
    const rq = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const fn = rq.url().split('/rpc/')[1], body = JSON.parse(rq.postData() || '{}');
    calls.push(fn);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(sb.handle(fn, body)) });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  const step = [];

  // SCENARIO
  await page.goto(BASE + SLUG + '/?cb=' + Date.now(), { waitUntil: 'load' });
  await page.fill('#pin-input', '2222');
  await page.click('#pin-submit');
  await page.waitForTimeout(2500);
  const skip = await page.$('#name-skip, [data-name-skip]');
  if (skip) await skip.click();
  await page.evaluate(() => { const n = document.querySelector('[data-manage="pickpath"]'); if (n) n.click(); });
  let frame = null;
  for (let i = 0; i < 60 && !frame; i++) {
    frame = page.frames().find(f => /editor\/pickpath\.html/.test(f.url())) || null;
    if (frame && !(await frame.$('.sh-v[data-vendor="Webstaurant"]'))) frame = null;
    if (!frame) await page.waitForTimeout(250);
  }
  if (!frame) throw new Error('Shelf to Sheet did not open: ' + page.frames().map(f => f.url()).join(' | '));
  await frame.click('.sh-v[data-vendor="Webstaurant"]');
  await frame.waitForFunction(() => /Ramekin/.test(document.getElementById('sh-lists').innerText));
  const offIt = async name => {
    const row = await frame.waitForSelector('xpath=//li[contains(@class,"sh-row")][.//b[text()="' + name + '"]]//select');
    await row.selectOption('-1');
  };
  await offIt('Ramekin Cups (2oz)');
  const box = await frame.$eval('.sh-notyet', n => n.innerText.replace(/\s+/g, ' ').trim());
  await page.screenshot({ path: path.join(SHOTS, 'shelf_before_save.png') });
  await frame.click('#sh-save');
  await frame.waitForFunction(() => !document.getElementById('sh-toast').hidden);
  const toast = await frame.$eval('#sh-toast', n => n.textContent);
  await page.screenshot({ path: path.join(SHOTS, 'shelf_after_save.png') });
  step.push(['after Save', card('ITEM-0034'), lists('ITEM-0034')]);
  const label = s.changeLog[s.changeLog.length - 1].label;

  // An unrelated edit through the same page's server call, as Items sends it.
  await frame.evaluate(() => new Promise((yes, no) => google.script.run.withSuccessHandler(yes).withFailureHandler(no)
    .webedit_call(window.__MOG_EDITOR_HOST__.state.token, 'commitUpsertItem', [{ mode: 'edit', lookup: 'ITEM-0034', name: 'Ramekin Cups (2oz)', vendor: 'Elpis Wholesale',
      pack: 'Case', par: 1, active: 'true', useMult: 'true', eligibleVendors: ['Elpis Wholesale', 'Transfer'], areaName: '' }], { envelope: 1 })));
  step.push(['after the pack edit', card('ITEM-0034'), lists('ITEM-0034')]);
  const undo = c => sb.handle('mog_editor_undo', { p_token: Array.from(s.sessions.keys()).pop(), p_change_id: c.id, p_by: 'x' }).ok;
  const both = undo(s.changeLog[s.changeLog.length - 1]) && undo(s.changeLog.find(c => c.label === label));
  step.push(['after both Undos', card('ITEM-0034'), lists('ITEM-0034')]);

  // CHECK
  const want = JSON.stringify([['after Save', 'Elpis Wholesale, Transfer', 'Elpis Wholesale, Transfer'],
    ['after the pack edit', 'Elpis Wholesale, Transfer', 'Elpis Wholesale, Transfer'],
    ['after both Undos', 'Elpis Wholesale, Webstaurant, Transfer', 'Elpis Wholesale, Transfer, Webstaurant']]);
  const ok = JSON.stringify(step) === want && both && !errors.length &&
    /Saving takes Webstaurant off this item\. Pick an area to keep it\./.test(box) &&
    toast === 'Saved Webstaurant’s list (2 items). Webstaurant is no longer a backup for Ramekin Cups (2oz).' &&
    label === 'Saved the Webstaurant list (2 items); took Webstaurant off Ramekin Cups (2oz)';
  console.log(JSON.stringify({ box, toast, label, step, both, errors }, null, 1));
  console.log(ok ? 'live_lists: OK' : 'live_lists: FAILED');
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch(e => { console.log('live_lists: FAILED  ' + (e.stack || e)); process.exit(1); });
