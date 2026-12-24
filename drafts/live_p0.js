// node drive.js <root that holds hq/ and icons/> <tag>: the built HQ page in Edge, every answer from the fake server.
const fs = require('fs'), os = require('os'), path = require('path');
const REPO = __dirname + '/../';
const { world, withLto, signIn } = require(REPO + 'tests/hq_setup.test.js');
const { chromium } = require(path.join(os.tmpdir(), 'mog-live-boot', 'node_modules', 'playwright-core'));
const ROOT = process.argv[2], TAG = process.argv[3], OLD = TAG === 'old', LIVE = ROOT.startsWith('https:');
const TYPES = { html: 'text/html', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', json: 'application/json', css: 'text/css' };
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const checks = [], errors = [];
  const chk = (n, ok, d) => { checks.push(!!ok); console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  :: ' + String(d).slice(0, 400))); };
  async function open(sb, w, h) {
    const tok = signIn(sb), ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h } });
    await ctx.addInitScript(t => { sessionStorage.setItem('mog_hq_token', t); sessionStorage.setItem('mog_hq_roles', '["hq"]'); }, tok);
    const st = { sent: [], lose: false };
    await ctx.route('**/*', async route => {
      const rq = route.request(), url = new URL(rq.url());
      if (/supabase\.co$/.test(url.host)) {
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        const fn = url.pathname.split('/rpc/')[1], body = JSON.parse(rq.postData() || '{}');
        if (fn === 'mog_hq_apply') { st.sent.push(body); await new Promise(r => setTimeout(r, 900)); }
        const a = JSON.stringify(sb.handle(fn, body));
        if (st.lose && fn === 'mog_hq_apply') { st.lose = false; return route.abort('connectionreset'); }
        return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: a });
      }
      if (LIVE && url.host === new URL(ROOT).host) return route.continue();
      if (url.host !== 'mog.test') return route.abort();
      const f = path.join(ROOT, url.pathname.replace(/\/$/, '/index.html'));
      return fs.existsSync(f) ? route.fulfill({ status: 200, contentType: TYPES[f.split('.').pop()] || 'application/octet-stream', body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: '' });
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    page.setDefaultTimeout(LIVE ? 12000 : 4000);
    await page.goto(LIVE ? ROOT + 'hq/?cb=' + Date.now() : 'http://mog.test/hq/', { waitUntil: 'load' });
    await page.waitForSelector('#app:not([hidden])');
    st.page = page;
    st.text = s => page.evaluate(q => (document.querySelector(q) || { innerText: '' }).innerText.replace(/\s+/g, ' ').trim(), s || 'body');
    st.wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    st.shot = n => page.screenshot({ path: __dirname + '/shots/' + TAG + '_' + n + '_' + w + '.png', fullPage: true });
    st.lib = async () => { await page.click('[data-nav="libraries"]'); await page.selectOption('#lib-concept', 'roll-play').catch(() => {}); };
    return st;
  }
  const sb = world();
  let o = await open(sb, 1280, 900), p = o.page;
  await o.lib(); await o.shot('library');
  await p.click('#lib-setup-btn');
  const tiles = () => p.$$eval('#su-stores .tile', l => l.map(b => b.dataset.tile + (b.getAttribute('aria-pressed') === 'true' ? '+' : '')).join(' '));
  chk('offered: only the new BOH store, ticked', await tiles() === 'rpnew+', await tiles());
  chk('the other side in one line', /The 2 FOH stores aren't listed/.test(await o.text('#su-stores')), await o.text('#su-stores'));
  await o.shot('setup_first');
  if (OLD) {
    // The build before: everything ticked goes, with nothing asked first.
    for (const t of await p.$$('#su-stores .tile[aria-pressed="false"]')) await t.click().catch(() => {});
    for (const t of await p.$$eval('#su-stores .tile[aria-pressed="false"]', l => l.map(b => b.dataset.tile))) await p.click('#su-stores [data-tile="' + t + '"]');
    console.log('old: ticked ' + await tiles());
    console.log('old: vendors, Rosslyn row: ' + (await o.text('#su-vendors')).slice(0, 900));
    await p.click('#su-save'); await p.waitForTimeout(2200);
    console.log('old: after the save: ' + await o.text('#su-status'));
    for (const s of ['rpnew', 'rpr', 'rprfo']) { const t = sb.stores.get(s).tables; console.log('old: ' + s + ' areas ' + t.areas.length + ', items ' + t.items.map(i => i.name).join(',') + ', vendors ' + t.vendors.map(v => v.name + ' ' + v.mults.join('')).join('; ')); }
  } else {
    await p.check('#su-have'); await p.click('#su-stores [data-tile="rpr"]');
    chk('stores with items after the tick', await tiles() === 'rpnew+ rpr+', await tiles());
    chk('the button waits for "Copy from"', await p.isDisabled('#su-next'));
    await p.selectOption('[data-sufrom="rpnew"]', 'rpr');
    await o.shot('setup'); chk('no sideways scroll', await o.wide() <= 0, await o.wide());
    await p.click('#su-next');
    await o.shot('last'); chk('no sideways scroll, last step', await o.wide() <= 0, await o.wide());
    chk('the save waits for the look', await p.isDisabled('#su-save'));
    console.log('last step: ' + await o.text('#su-preview'));
    await p.click('#su-back'); await p.click('#su-next');
    await p.check('#su-seen');
    await p.dblclick('#su-save'); await p.waitForTimeout(2600);
    chk('a double click sends one save', o.sent.length === 1, o.sent.length);
    chk('saved at two stores', /Saved at 2 stores/.test(await o.text('#su-status')), await o.text('#su-status'));
    const n = sb.stores.get('rpnew').tables, r = sb.stores.get('rpr').tables;
    chk('Fairfax: 3 areas, 8 items, no par, days from its FOH and Rosslyn', n.areas.length === 3 && n.items.length === 8 && n.items.every(i => i.par === null) &&
      n.vendors.map(v => v.name + v.mults.filter(Boolean).length).join() === 'Sysco1,B&T1,Transfer (Rosslyn)0,Zed Farms0', JSON.stringify(n.vendors));
    chk('Rosslyn: no Yuzu, no transfer to itself, Dough from Sysco', !r.items.some(i => i.name === 'Yuzu') && !r.vendors.some(v => /Transfer/.test(v.name)) && r.items.find(i => i.name === 'Dough').primaryVendor === 'Sysco', JSON.stringify(r.items));
    const ed = sb.handle('mog_editor_login', { p_slug: 'rpnew', p_pin: '4321' }).data.token;
    sb.handle('mog_editor_undo', { p_token: ed, p_change_id: sb.stores.get('rpnew').changeLog[0].id, p_by: 'GM' });
    chk('one Undo empties Fairfax again', ['vendors', 'areas', 'items', 'pickRows'].every(k => !sb.stores.get('rpnew').tables[k].length));
    // The library moves while the last step is open.
    const sb2 = world(), q = await open(sb2, 390, 844), g = q.page;
    await q.lib(); await q.shot('library'); chk('390: no sideways scroll, library', await q.wide() <= 0, await q.wide());
    await g.click('#lib-setup-btn'); await g.check('#su-have'); await g.click('#su-stores [data-tile="rpr"]'); await g.selectOption('[data-sufrom="rpnew"]', 'rpr'); await g.check('[data-sucopy="rpnew|pars"]');
    await q.shot('setup'); chk('390: no sideways scroll, setup', await q.wide() <= 0, await q.wide());
    await g.click('#su-next'); await q.shot('last'); chk('390: no sideways scroll, last step', await q.wide() <= 0, await q.wide());
    Object.assign(sb2.hqState().libraries.get('roll-play|BOH'), { version: 4 });
    await g.check('#su-seen'); await g.click('#su-save'); await g.waitForTimeout(2200);
    chk('a library changed meanwhile: refused, read again, nothing written', /library changed since HQ loaded it/.test(await q.text('#su-status')) && !sb2.stores.get('rpnew').tables.items.length && await g.isDisabled('#su-save'), await q.text('#su-status'));
    q.lose = true; await g.check('#su-seen'); await g.click('#su-save'); await g.waitForTimeout(2200);
    chk('a lost answer: the page shows what is there now, the old plan gone', /may have saved/.test(await q.text('#su-status')) && !/rpnew\+/.test(await g.$$eval('#su-stores .tile', l => l.map(b => b.dataset.tile + (b.getAttribute('aria-pressed') === 'true' ? '+' : '')).join(' '))), await q.text('#su-status'));
  }
  // The bar with ticked items, and Roll back.
  for (const w of [1280, 390]) {
    const b = await open(withLto(world()), w, 900), g = b.page;
    await b.lib(); await g.check('[aria-label="Tick lime" i]'); await g.check('[aria-label="Tick salt" i]'); await b.shot('bar');
    const box = async s => { const e = await g.$(s); return e ? e.boundingBox() : null; }, send = await box('#lib-send-ticked');
    const words = await g.evaluate(() => Array.from(document.querySelectorAll('#lib-bulk button')).map(x => x.id + ': ' + x.innerText + ' @' + Math.round(x.getBoundingClientRect().x)).join(' | '));
    console.log(w + ' bar: ' + words);
    chk(w + ': the setup and the removal apart', /Set up stores from these 2 items/.test(words) && /Remove 2 from the library/.test(words) && send, words);
    await g.click('[data-nav="ltos"]'); await g.click('[data-lto-sel]').catch(() => {}); await b.shot('lto');
    await g.click('[data-lto-act="rollback"]'); await b.shot('rollback');
    chk(w + ': Roll back off before the name', await g.isDisabled('[data-lto-go]'));
    if (!OLD) {
      await g.fill('#lt-rb-confirm', 'Chef'); await g.press('#lt-rb-confirm', 'Enter'); await g.waitForTimeout(400);
      chk(w + ': Enter with half the name does nothing', !b.sent.length);
      await g.fill('#lt-rb-confirm', "chef's fall pho"); chk(w + ': on with the name', !await g.isDisabled('[data-lto-go]'));
      await g.press('#lt-rb-confirm', 'Enter'); await g.waitForTimeout(400); chk(w + ': Enter sends nothing by itself', !b.sent.length);
      await g.click('[data-lto-go]'); await g.waitForTimeout(2200); chk(w + ': then it rolls back once', b.sent.length === 1 && b.sent[0].p_lto.action === 'rollback', b.sent.length);
    }
    chk(w + ': no sideways scroll', await b.wide() <= 0, await b.wide());
  }
  chk('no page error', !errors.length, errors.join(' / '));
  console.log(TAG + ': ' + checks.filter(Boolean).length + ' of ' + checks.length + ' checks right');
  await browser.close();
})().catch(e => { console.log('drive FAILED ' + e.stack); process.exit(1); });
