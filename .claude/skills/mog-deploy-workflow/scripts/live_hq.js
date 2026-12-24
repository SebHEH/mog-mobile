#!/usr/bin/env node
'use strict';
// The live HQ page, signed in, with no live data: Edge opens the real address
// and every supabase.co request is answered here by tests/fake_supabase.js, so
// no passphrase, save or read reaches the database. HQ has no canary: run it
// right after a push that changes template/hq/. Written for schema v44's HQ
// page (2026-12-22), kept on Sebastian's pick.
//
//   node .claude/skills/mog-deploy-workflow/scripts/live_hq.js [base address]
//
// Its scenario is HQ -> Stores: Edit store (an old form, a lost answer, a
// BOH | FOH pair that ends and starts) and the Change PIN card. Testing
// another change: replace what runs between SCENARIO and CHECK.
// It checks what the page says and sends, not how it looks, and the fake's
// answers, not the SQL's (that's the smoke file).
// Run live_boot.js once first: it installs playwright-core for both.
// Exit 0: every check passed and the page threw no error ("live_hq: OK").

const os = require('os');
const path = require('path');
const REPO = path.join(__dirname, '..', '..', '..', '..');
const { FakeSupabase } = require(path.join(REPO, 'tests', 'fake_supabase.js'));
const { chromium } = require(path.join(os.tmpdir(), 'mog-live-boot', 'node_modules', 'playwright-core'));
const EDGE = process.env.MOG_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.argv[2] || 'https://sebheh.github.io/mog-mobile/';
const DAY = new Date().toISOString().slice(0, 10);   // the fake's day is UTC

// An HQ person and one location with both sides, Teas'n You Tysons.
function world() {
  const sb = new FakeSupabase(Date.now());
  sb.hqState().users.set('Ana', { pass: 'correct horse battery', invite: null, inviteExpires: 0, fail: 0, lockedUntil: 0, roles: ['hq'] });
  for (const [slug, location, pin, side] of [['tnyt', 'Teas\'n You Tysons BOH', '2222', 'BOH'], ['tnytf', 'Teas\'n You Tysons FOH', '3333', 'FOH']]) {
    sb.provision(slug);
    const s = sb.stores.get(slug);
    Object.assign(s, {
      profile: { timeZone: 'America/New_York', location, abbr: slug.toUpperCase(), concept: 'teasnyou' }, side,
      phoneDirect: true, editorDirect: true, closeDirect: true, pins: { pin, master: '9999' }, recipients: [],
      tables: { vendors: [], areas: [], items: [], pickRows: [] },
      state: { cycleDate: DAY, dayOfWeek: 'Tue', emergencyOverride: false, vendorPicks: {}, todaysLog: [] }
    });
    sb.editorPublish(s);
  }
  return sb;
}

(async () => {
  const sb = world();
  const tok = sb.handle('mog_hq_login', { p_name: 'Ana', p_passphrase: 'correct horse battery' }).data.token;
  const browser = await chromium.launch({ executablePath: EDGE });
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(t => { sessionStorage.setItem('mog_hq_token', t); sessionStorage.setItem('mog_hq_roles', '["hq"]'); }, tok);
  const sent = [], errors = [], checks = [];
  let lose = false;   // the next store save is done, its answer lost
  await ctx.route(/supabase\.co/, route => {
    const rq = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const fn = rq.url().split('/rpc/')[1], body = JSON.parse(rq.postData() || '{}');
    const answer = sb.handle(fn, body);
    if (fn === 'mog_hq_stores') sent.push(body.p_row);
    if (lose && fn === 'mog_hq_stores') { lose = false; return route.abort('connectionreset'); }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(answer) });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + 'hq/?cb=' + Date.now(), { waitUntil: 'load' });
  await page.click('[data-nav="stores"]');
  const text = () => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const chk = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  const edit = async (slug, id, value) => { await page.click('[data-st-edit="' + slug + '"]'); await page.fill('#' + id, value); };
  const save = async () => { await page.click('#es-save'); await page.waitForTimeout(700); return text(); };
  const close = () => page.click('[data-st-edited-close]');

  // SCENARIO
  await edit('tnyt', 'es-abbr', 'TNYTB');   // someone else saves an address while this form is open
  sb.handle('mog_hq_stores', { p_token: tok, p_action: 'edit', p_row: { slug: 'tnyt', address: '1 New Address Rd' } });
  sent.length = 0;
  let t = await save();
  chk('an old form sends only the code, and the newer address stays',
    JSON.stringify(sent[0]) === '{"slug":"tnyt","abbr":"TNYTB"}' && JSON.stringify(sb.stores.get('tnyt')).includes('1 New Address Rd'), [sent, t]);
  await close();

  await edit('tnytf', 'es-address', '2 Lost Answer Ln');
  lose = true;
  t = await save();
  chk('a lost answer says it may have saved', /It may have saved: press Save changes again to be sure/.test(t), t);
  t = await save();
  chk('saving again still says to put it on the web, in plain words', /is saved/.test(t) && /Put it on the web/.test(t) && /whoever maintains the app/.test(t), t);
  await close();

  await edit('tnyt', 'es-site', 'Tysons East');
  t = await save();
  chk('a site that ends the pair is on the card', /No longer paired with Teas.n You Tysons FOH/.test(t), t);
  await close();
  await edit('tnyt', 'es-site', 'Tysons');
  t = await save();
  chk('and one that makes it again', /Now paired with Teas.n You Tysons FOH/.test(t), t);
  await close();

  await page.click('[data-st-pin="tnyt"]');
  t = await text();
  chk('Change PIN names the other side', /at this store, and at its other side \(BOH or FOH\) if it has one/.test(t), t);

  // CHECK
  chk('no page error', !errors.length, errors);
  for (const c of checks) console.log((c.ok ? 'PASS  ' : 'FAIL  ') + c.name + (c.ok ? '' : '  ' + JSON.stringify(c.detail).slice(0, 900)));
  const ok = checks.every(c => c.ok);
  console.log(ok ? 'live_hq: OK' : 'live_hq: FAILED');
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch(e => { console.log('live_hq: FAILED  ' + (e.stack || e)); process.exit(1); });
