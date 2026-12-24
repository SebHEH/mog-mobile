#!/usr/bin/env node
// live_boot.js: the live check of a canary after wait_live.py says it's served.
// Loads each address in Edge with no sign-in and reports what a person would
// meet: the PIN screen (a store page), the app version, console errors, failed
// requests, and any call to Supabase before sign-in (there must be none).
//
//   node .claude/skills/mog-deploy-workflow/scripts/live_boot.js https://sebheh.github.io/mog-mobile/rprfo/ [more addresses]
//   options: --phone (a 390-wide touch screen; default a 1280-wide computer)
//
// Exit 0: every page clean (a store page on its PIN screen); 1: something to
// look at (printed); 2: no browser. Never types a PIN: a wrong one counts
// against the store's lockout (mog-supabase-schema).
//
// playwright-core is installed once into the temp folder (no repo dependency);
// the browser is the installed Edge (MOG_BROWSER overrides the path).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const EDGE = process.env.MOG_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const DIR = path.join(os.tmpdir(), 'mog-live-boot');

function playwright() {
  const mod = path.join(DIR, 'node_modules', 'playwright-core');
  if (!fs.existsSync(path.join(mod, 'package.json'))) {
    fs.mkdirSync(DIR, { recursive: true });
    if (!fs.existsSync(path.join(DIR, 'package.json'))) fs.writeFileSync(path.join(DIR, 'package.json'), '{"name":"mog-live-boot","private":true}');
    console.log('installing playwright-core into ' + DIR + ' (once)...');
    execSync('npm install playwright-core --no-audit --no-fund', { cwd: DIR, stdio: 'ignore' });
  }
  return require(mod);
}

(async () => {
  const args = process.argv.slice(2);
  const phone = args.indexOf('--phone') >= 0;
  const urls = args.filter(a => !a.startsWith('--'));
  if (!urls.length) { console.log('usage: node live_boot.js <address> [more] [--phone]'); process.exit(2); }
  if (!fs.existsSync(EDGE)) { console.log('No browser at ' + EDGE + ' (set MOG_BROWSER).'); process.exit(2); }
  const { chromium } = playwright();
  const browser = await chromium.launch({ executablePath: EDGE });
  let bad = 0;
  for (const url of urls) {
    // serviceWorkers 'block': each page straight from the server, never one a worker kept.
    const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block' },
      phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } }));
    const page = await ctx.newPage();
    const errors = [], failed = [], supabase = [];
    page.on('pageerror', e => errors.push(String(e.message).slice(0, 200)));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
    // One the page itself dropped isn't a failure: a Manage page opened by itself
    // moves on into the app before its font arrives (2026-12-24).
    page.on('requestfailed', r => { const why = (r.failure() || {}).errorText || ''; if (why !== 'net::ERR_ABORTED') failed.push('failed ' + r.url() + ' ' + why); });
    page.on('response', r => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
    page.on('request', r => { if (/supabase\.co/.test(r.url())) supabase.push(r.method() + ' ' + r.url().replace(/\?.*/, '')); });
    await page.goto(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'cb=' + Date.now(), { waitUntil: 'networkidle' });
    await page.waitForTimeout(2500);
    const seen = await page.evaluate(() => {
      const pin = document.getElementById('screen-pin');
      const v = Array.from(document.querySelectorAll('script')).map(s => s.textContent).join('\n').match(/const versionStr = '([^']+)'/);
      return { store: !!pin, pinShown: !!pin && getComputedStyle(pin).display !== 'none', version: v ? v[1] : null };
    });
    const problems = [];
    if (seen.store && !seen.pinShown) problems.push('the PIN screen is not showing');
    if (errors.length) problems.push(errors.length + ' console error(s)');
    if (failed.length) problems.push(failed.length + ' failed request(s)');
    if (supabase.length) problems.push(supabase.length + ' Supabase call(s) before sign-in');
    console.log((problems.length ? 'CHECK ' : 'OK    ') + url + (seen.version ? '  (app ' + seen.version + ')' : '') +
      (seen.store ? (seen.pinShown ? '  PIN screen' : '') : '  (not a store page)'));
    for (const l of problems.concat(errors, failed, supabase).slice(0, 12)) console.log('      ' + l);
    if (problems.length) bad++;
    await ctx.close();
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
