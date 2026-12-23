#!/usr/bin/env node
'use strict';
// A phone's own update, on the live page: a browser that holds the old version
// opens the store after the fan-out and has to move to the new one by itself.
// Nobody signs in, and supabase.co resolves to nowhere: no live data is read.
//
//   node .claude/skills/mog-deploy-workflow/scripts/live_update.js <slug> before [base address]
//   node .claude/skills/mog-deploy-workflow/scripts/live_update.js <slug> after  [base address]
//
// "before" runs while the store still serves the old build, "after" once it
// serves the new one (wait_live.py). The browser's profile waits between the two
// in the temp folder. Chrome is driven over its debug port: under Playwright these
// pages crashed once their service worker ran (2026-12-23). Before v0.48.2 a first visit's
// page could stop answering (audit #137), so a second tab reads what is held.
// Exit 0: before, the served version is held; after, the newer one took its place,
// on its PIN screen, with no page error.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const [slug, phase] = process.argv.slice(2), BASE = process.argv[4] || 'https://sebheh.github.io/mog-mobile/';
if (!slug || !/^(before|after)$/.test(phase || '')) { console.log('usage: live_update.js <slug> before|after [base address]'); process.exit(2); }
const BIN = process.env.MOG_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE = path.join(os.tmpdir(), 'mog-live-update-' + slug), PORT = 9400 + process.pid % 300;
const sleep = ms => new Promise(r => setTimeout(r, ms)), errors = [];
if (phase === 'before') fs.rmSync(PROFILE, { recursive: true, force: true });
else if (!fs.existsSync(PROFILE)) { console.log('live_update: FAILED  no old version is held: run "before" while the store serves the old build'); process.exit(1); }

const chrome = spawn(BIN, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, '--no-first-run',
  '--no-default-browser-check', '--window-size=390,844', '--host-resolver-rules=MAP *.supabase.co 127.0.0.1:9', 'about:blank'], { stdio: 'ignore' });
const devtools = (p, method) => fetch('http://127.0.0.1:' + PORT + p, { method: method || 'GET' }).then(r => r.json());

async function tab(url) {
  const t = await devtools('/json/new?' + encodeURIComponent(url), 'PUT'), ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((y, n) => { ws.onopen = y; ws.onerror = n; });
  let id = 0; const wait = new Map();
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) { const w = wait.get(d.id); wait.delete(d.id); if (w) w(d.result); }
    else if (d.method === 'Runtime.exceptionThrown') { const x = d.params.exceptionDetails; errors.push(String((x.exception || {}).description || x.text).slice(0, 160)); }
  };
  const send = (method, params) => Promise.race([new Promise(y => { wait.set(++id, y); ws.send(JSON.stringify({ id, method, params: params || {} })); }), sleep(4000)]);
  await send('Runtime.enable');
  return async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r && r.result ? r.result.value : undefined; };
}

(async () => {
  for (let i = 0; i < 40; i++) { try { await devtools('/json/version'); break; } catch (e) { await sleep(250); } }
  const served = ((await (await fetch(BASE + slug + '/sw.js?cb=' + Date.now())).text()).match(/CACHE_VERSION = '(v[0-9]+)'/) || [])[1];
  const beside = await tab(BASE + 'stores.json');
  const held = async () => ((await beside("caches.keys().then(k => k.filter(x => x.indexOf('mog-shell-') === 0).join(' '))")) || '').replace(/mog-shell-/g, '');
  const old = await held(), t0 = Date.now(), at = () => '+' + ((Date.now() - t0) / 1000).toFixed(1) + ' s  ';
  let ok = false, why = '';
  if (phase === 'after' && old === served) why = 'the store serves ' + served + ', which this browser already holds: nothing to update';
  else {
    if (old) console.log('holds ' + old + ', the store serves ' + served);
    const store = await tab(BASE + slug + '/'), LOOK = "JSON.stringify({ app: (Array.from(document.querySelectorAll('script')).map(s => s.textContent).join(' ').match(/const versionStr = '([^']+)'/) || [])[1], pin: !!((document.getElementById('pin-input') || {}).offsetParent) })";
    let last = '';
    for (let i = 0; i < 30 && !ok; i++) {
      await sleep(1000);
      const now = await held(), page = phase === 'after' ? JSON.parse((await store(LOOK)) || '{}') : {};
      const line = 'holds ' + (now || 'nothing yet') + (page.app ? ', shows app ' + page.app : '');
      if (line !== last) { console.log(at() + line); last = line; }
      ok = now === served && (phase === 'before' || page.pin === true);
    }
    if (!ok) why = 'after 30 looks the browser ' + last + ', the store serves ' + served;
    if (errors.length) { ok = false; why = 'page errors ' + JSON.stringify(errors); }
  }
  console.log(ok ? 'live_update: OK' + (phase === 'before' ? '  now run "after" once the new build is served' : '  ' + old + ' to ' + served + ' by itself') : 'live_update: FAILED  ' + why);
  const ws = new WebSocket((await devtools('/json/version')).webSocketDebuggerUrl); await new Promise(y => { ws.onopen = y; });
  ws.send(JSON.stringify({ id: 1, method: 'Browser.close' })); await sleep(1500);   // a clean close writes the profile
  if (chrome.exitCode === null) chrome.kill();
  process.exit(ok ? 0 : 1);
})().catch(e => { console.log('live_update: FAILED  ' + String(e.stack || e).slice(0, 400)); chrome.kill(); process.exit(1); });
