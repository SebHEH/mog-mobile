'use strict';
// The shared driver behind live_manage.js and live_signed_in.js: a store's real
// pages in Edge, signed in, with every supabase.co call answered here by
// tests/fake_supabase.js, so no PIN, count or save reaches the database.
// A check for another change is a list of cases:
//
//   const { run } = require('./drive.js');
//   run('my_check', [async (open, say) => {
//     const T = await open();                       // open({ phone: true }) for a phone
//     await T.start(); await T.go('items');         // signed in, then a Manage page
//     const f = await T.frame('items.html', () => !!document.querySelector('#it-tbody tr[data-id]'));
//     say(<true or false>, 'what should hold', 'what was seen');
//   }]);
//
//   node <that file> [slug] [an address, or the folder of a build]
//
// No address: the live stores. "." is this checkout's own build, before a push;
// a folder with the build before it shows that the check can fail.
// Each case has its own store and its own page; five run at a time. A page that
// throws an error fails its case.
// Blind spots: Edge only, no service worker (live_update.js), no web fonts, and
// the fake's answers, not Postgres's (the smoke files).
// Run live_boot.js once first: it installs playwright-core.
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const REPO = path.join(__dirname, '..', '..', '..', '..');
const { FakeSupabase } = require(path.join(REPO, 'tests', 'fake_supabase.js'));
const STORES = require(path.join(REPO, 'stores.json'));
const placeOf = s => s.concept + ' ' + s.location.replace(/ [BF]OH$/, '');
// The other side of a store's location; Rosslyn BOH stands in for a store with one side.
const otherSide = slug => (STORES.find(o => o.slug !== slug && STORES.some(s => s.slug === slug && placeOf(s) === placeOf(o))) || STORES.find(o => o.slug === 'rpr')).slug;
const EDGE = process.env.MOG_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const DAY = new Date().toISOString().slice(0, 10);   // the fake's day is UTC
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const sleep = ms => new Promise(y => setTimeout(y, ms));

function serve(root) {
  const srv = http.createServer((rq, rs) => {
    let p = decodeURIComponent(rq.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(root, p);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rs.writeHead(404); rs.end('404'); return; }
    rs.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(rs);
  });
  return new Promise(y => srv.listen(0, '127.0.0.1', () => y({ base: 'http://localhost:' + srv.address().port + '/', close: () => srv.close() })));
}

// The store under test and its other side, alike: store PIN 2222, manager PIN
// 9999, three vendors ordered every day, three items, two storage areas.
function world(slugs) {
  const sb = new FakeSupabase(Date.now());
  for (const slug of slugs) {
    sb.provision(slug);
    const s = sb.stores.get(slug), side = STORES.some(x => x.slug === slug && / FOH$/.test(x.location)) ? 'FOH' : 'BOH';
    const it = (id, name, main, eligible, seq) => ({ id, name, primaryVendor: main, pack: 'CASE', par: 1, active: true, useMult: true, notes: '', sku: '', category: '', eligible, seq });
    const vendors = ['Elpis Wholesale', 'Transfer', 'Webstaurant'].map(name => ({ name, mults: [1, 1, 1, 1, 1, 1, 1], cutoff: null }));
    const items = [it('ITEM-0034', 'Ramekin Cups (2oz)', 'Elpis Wholesale', ['Elpis Wholesale', 'Webstaurant', 'Transfer'], 2),
                   it('ITEM-0042', 'Chopsticks', 'Elpis Wholesale', ['Elpis Wholesale', 'Webstaurant'], 3),
                   it('ITEM-0050', 'Napkins', 'Webstaurant', ['Webstaurant'], 4)];
    let seq = 1;
    const pickRows = [];
    items.forEach((x, i) => x.eligible.forEach(v => pickRows.push({ vendor: v, id: x.id, area: i === 1 ? 'Expo' : 'Lobby Cabinets', shelfOrder: (i + 1) * 10, seq: ++seq })));
    Object.assign(s, {
      profile: { timeZone: 'America/New_York', location: 'Roll Play Rosslyn ' + side, abbr: 'RPR', concept: 'roll-play' }, side,
      phoneDirect: true, editorDirect: true, closeDirect: true, pins: { pin: '2222', master: '9999' }, recipients: [], version: 1,
      tables: { vendors, areas: [{ name: 'Lobby Cabinets', ord: 10 }, { name: 'Expo', ord: 20 }], items, pickRows },
      state: { cycleDate: DAY, dayOfWeek: new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), emergencyOverride: false, vendorPicks: {}, todaysLog: [] }
    });
    sb.editorPublish(s);
  }
  return sb;
}

// opts: phone, or width and height (a computer; a Manage page by itself wants 860).
async function openPage(browser, slug, base, opts) {
  const sib = otherSide(slug), sb = world([slug, sib]);
  const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block' },
    opts.phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: opts.width || 1280, height: opts.height || 900 } }));
  // T.delay: how long each answer takes (ms). T.fail(fn, body): null = answered,
  // 'drop' = lost before the server saw it, 'lost' = done, its answer lost, a
  // number = that HTTP status. T.late(fn): how long (ms) an answer that is worked
  // out is still on its way; delay comes before the server looks.
  const T = { sb, s: sb.stores.get(slug), slug, sib, ctx, calls: [], errors: [], delay: 0, fail: null, late: null };
  await ctx.route(/googleapis|gstatic|jsdelivr/, r => r.abort());
  await ctx.route(/supabase\.co/, async route => {
    const rq = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const fn = rq.url().split('/rpc/')[1], body = JSON.parse(rq.postData() || '{}'), how = T.fail ? T.fail(fn, body) : null;
    T.calls.push(fn + (body.p_slug ? ' ' + body.p_slug : '') + (how ? ' (' + how + ')' : ''));
    if (T.delay) await sleep(T.delay);
    if (how === 'drop') return route.abort('internetdisconnected').catch(() => {});
    if (typeof how === 'number') return route.fulfill({ status: how, contentType: 'text/plain', headers: cors, body: 'down' }).catch(() => {});
    const out = JSON.stringify(sb.handle(fn, body));
    if (T.late) await sleep(T.late(fn) || 0);
    if (how === 'lost') return route.abort('internetdisconnected').catch(() => {});
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: out }).catch(() => {});
  });
  // The app's 10-second look at the server runs only when a case says T.tick():
  // which comes first, a save or that look, is then certain.
  await ctx.addInitScript(() => {
    const real = window.setInterval;
    window.__ticks = [];
    window.setInterval = function (f, ms) { if (ms === 10000 && window.top === window) { window.__ticks.push(f); return -1; } return real.apply(window, arguments); };
  });
  const page = T.page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  page.on('pageerror', e => T.errors.push(e.message));
  page.on('dialog', d => d.accept().catch(() => {}));   // "Leave site?"
  T.tick = () => page.evaluate(() => window.__ticks.forEach(f => f()));
  T.goto = (at, hash) => page.goto(base + at + '?cb=' + Date.now() + (hash || ''), { waitUntil: 'load' });
  T.signIn = async pin => {
    await page.waitForFunction(() => { const e = document.getElementById('screen-pin'); return e && getComputedStyle(e).display !== 'none'; });
    await page.fill('#pin-input', pin);
    await page.click('#pin-submit');
    await page.waitForFunction(() => getComputedStyle(document.getElementById('screen-main')).display !== 'none', null, { timeout: 30000 });
    await page.waitForFunction(() => { const t = document.getElementById('transition-overlay'); return !t || !t.classList.contains('open'); }, null, { timeout: 30000 });
  };
  // The store, signed in, "Who's counting?" skipped.
  T.start = async hash => {
    await T.goto(slug + '/', hash);
    await T.signIn('2222');
    await page.waitForSelector('#name-skip', { timeout: 15000 }).then(b => b.click(), () => {});
  };
  // A page of Manage from the sidebar (items, vendors, areas, pickpath, ...), then its frame once ready() holds in it.
  T.go = name => page.click('[data-manage="' + name + '"]');
  T.frame = async (file, ready) => {
    for (const until = Date.now() + 20000; Date.now() < until; await sleep(100)) {
      const f = page.frames().find(x => x !== page.mainFrame() && x.url().indexOf('editor/' + file) >= 0);
      if (f) { try { if (!ready || await f.evaluate(ready)) return f; } catch (e) { /* still loading */ } }
    }
    throw new Error(file + ' did not open: ' + page.frames().map(f => f.url()).join(' | '));
  };
  // The same page by itself, with no app around it: its own PIN card first.
  T.alone = async (file, ready) => {
    await T.goto(slug + '/editor/' + file);
    await T.cardIn('2222');
    if (ready) await page.waitForFunction(ready, null, { timeout: 20000 });
    return page.mainFrame();
  };
  T.cardIn = async pin => {
    await page.waitForFunction(() => { const o = document.getElementById('mge-overlay'), c = document.getElementById('mge-pin-card'); return o && !o.hasAttribute('hidden') && !c.hidden; }, null, { timeout: 20000 });
    await page.fill('#mge-pin', pin);
    await page.click('#mge-btn');
    await page.waitForFunction(() => document.getElementById('mge-overlay').hasAttribute('hidden'), null, { timeout: 20000 });
  };
  // The question a Manage page is asking, or null; and one of its buttons.
  T.dialog = f => f.evaluate(() => {
    const o = document.getElementById('mge-dlg-overlay');
    return o && o.classList.contains('open') ? document.getElementById('mge-dlg-title').textContent : null;
  });
  T.answer = (f, text) => f.click('#mge-dlg-btns button:text-is("' + text + '")');
  // Someone else's save, made meanwhile; a new store PIN set in HQ (both sides are signed out).
  T.theirs = change => { change(T.s.tables); sb.editorPublish(T.s); };
  T.changePin = pin => { for (const x of [slug, sib].map(k => sb.stores.get(k))) { x.pins.pin = pin; x.sessions.clear(); } };
  return T;
}

async function run(name, cases) {
  const slug = process.argv[2] || 'rprfo', at = process.argv[3] || 'https://sebheh.github.io/mog-mobile/';
  const { chromium } = require(path.join(os.tmpdir(), 'mog-live-boot', 'node_modules', 'playwright-core'));
  const srv = /^https?:/.test(at) ? { base: at, close() {} } : await serve(path.resolve(at));
  const browser = await chromium.launch({ executablePath: EDGE });
  let checks = 0, wrong = 0;
  const say = (ok, what, seen) => { checks++; if (!ok) wrong++; console.log((ok ? 'ok     ' : 'WRONG  ') + what + (seen ? '   ' + seen : '')); };
  const queue = cases.slice();
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const one = queue.shift(), pages = [];
      try {
        // On an older build a case can wait forever for something that never comes there (2026-12-26).
        await Promise.race([one(async opts => { const T = await openPage(browser, slug, srv.base, opts || {}); pages.push(T); return T; }, say),
                            sleep(240000).then(() => { throw new Error('not done after 4 minutes'); })]);
      } catch (e) {
        say(false, 'a case stopped', String(e.message || e).split('\n')[0] + ' ' + ((new RegExp(path.basename(process.argv[1]) + ':\\d+').exec(e.stack || '') || [''])[0]));
      }
      for (const T of pages) { if (T.errors.length) say(false, 'the page threw an error', T.errors.join(' | ')); await T.ctx.close(); }
    }
  }));
  await browser.close();
  srv.close();
  const ok = checks > 0 && !wrong;
  console.log(name + ': ' + (ok ? 'OK (' + checks + ' checks)' : 'FAILED (' + wrong + ' of ' + checks + ' wrong)') + '  ' + slug + ' at ' + at);
  process.exit(ok ? 0 : 1);
}

module.exports = { run, sleep, DAY };
