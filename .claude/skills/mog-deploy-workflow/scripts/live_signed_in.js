#!/usr/bin/env node
'use strict';
// The live store pages, signed in, with no live data: Edge opens the real
// addresses and every supabase.co request is answered here by
// tests/fake_supabase.js, so no PIN, count or read reaches the database.
// live_boot.js stops at the PIN screen; this goes past it. Written for audit
// #111 (2026-12-22), kept on Sebastian's pick.
//
//   node .claude/skills/mog-deploy-workflow/scripts/live_signed_in.js [base address]
//
// Its one scenario: a count saved offline at Rosslyn BOH goes to BOH when the
// phone signs in at Rosslyn FOH. Testing another change: replace what runs
// between SCENARIO and CHECK (world() and open() stay as they are).
// Run live_boot.js once first: it installs playwright-core for both.
// Exit 0: the scenario held and the pages threw no error.

const os = require('os');
const path = require('path');
const REPO = path.join(__dirname, '..', '..', '..', '..');
const { FakeSupabase } = require(path.join(REPO, 'tests', 'fake_supabase.js'));
const { chromium } = require(path.join(os.tmpdir(), 'mog-live-boot', 'node_modules', 'playwright-core'));
const EDGE = process.env.MOG_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.argv[2] || 'https://sebheh.github.io/mog-mobile/';
const DAY = new Date().toISOString().slice(0, 10);   // the fake's day is UTC

// Rosslyn BOH (PIN 1111) and FOH (2222) in the fake, Baldor ordered every day.
function world() {
  const sb = new FakeSupabase(Date.now());
  for (const [slug, location, pin, side] of [['rpr', 'Roll Play Rosslyn BOH', '1111', 'BOH'], ['rprfo', 'Roll Play Rosslyn FOH', '2222', 'FOH']]) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    Object.assign(s, {
      profile: { timeZone: 'America/New_York', location, abbr: slug.toUpperCase(), concept: 'roll-play' }, side,
      phoneDirect: true, editorDirect: true, closeDirect: true, pins: { pin, master: '9999' }, recipients: [],
      tables: { vendors: [{ name: 'Baldor', mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }], areas: [], pickRows: [], items: [] },
      state: { cycleDate: DAY, dayOfWeek: new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
               emergencyOverride: false, vendorPicks: {}, todaysLog: [] }
    });
    sb.editorPublish(s);
    s.tables.items = [{ id: 'ITEM-0001' }];   // a save takes it; it isn't drawn on screen
  }
  return sb;
}

// A phone-sized page whose Supabase is sb. calls: every function it asked for.
async function open(browser, sb) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const calls = [], errors = [];
  await ctx.route(/supabase\.co/, route => {
    const rq = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const fn = rq.url().split('/rpc/')[1], body = JSON.parse(rq.postData() || '{}');
    calls.push(fn + (body.p_slug ? ' ' + body.p_slug : ''));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(sb.handle(fn, body)) });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  const go = async slug => { await page.goto(BASE + slug + '/?cb=' + Date.now(), { waitUntil: 'load' }); await page.waitForTimeout(1500); };
  return { page, go, calls, errors };
}

(async () => {
  const sb = world();
  const browser = await chromium.launch({ executablePath: EDGE });
  const { page, go, calls, errors } = await open(browser, sb);

  // SCENARIO
  await go('rpr');
  const ns = await page.evaluate(() => localStorage.getItem('mog_ns_rpr'));
  await page.evaluate(([ns, day]) => {
    localStorage.setItem('mog_name_rpr', 'Ana');
    localStorage.setItem('mog_name_rprfo', 'Bo');
    localStorage.setItem('mog_' + ns + '_save_queue', JSON.stringify(
      [{ id: 'q1', vendor: 'Baldor', items: [{ id: 'ITEM-0001', onHand: 4 }], cycleDate: day, queuedAt: Date.now() }]));
  }, [ns, DAY]);
  await go('rprfo');
  await page.fill('#pin-input', '2222');
  await page.click('#pin-submit');
  let notice = null;
  for (let i = 0; i < 40 && !notice; i++) {
    notice = await page.evaluate(() => (/Offline counts from \w+ synced/.exec(document.body.innerText) || [null])[0]);
    if (!notice) await page.waitForTimeout(150);
  }
  await page.waitForTimeout(1500);
  const left = await page.evaluate(ns => localStorage.getItem('mog_' + ns + '_save_queue'), ns);

  // CHECK
  const at = slug => Array.from(sb.countsIn(sb.stores.get(slug), DAY).values()).map(c => c.vendor + ' ' + c.id + '=' + c.onHand + ' by ' + c.countedBy);
  const ok = !!ns && notice === 'Offline counts from BOH synced' && left === null &&
             at('rpr').join() === 'Baldor ITEM-0001=4 by Ana' && !at('rprfo').length && !errors.length;
  console.log(JSON.stringify({ notice, left, boh: at('rpr'), foh: at('rprfo'), calls, errors }, null, 1));
  console.log(ok ? 'live_signed_in: OK' : 'live_signed_in: FAILED');
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch(e => { console.log('live_signed_in: FAILED  ' + (e.stack || e)); process.exit(1); });
