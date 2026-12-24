// node live_sl.js <repo root>: the built Stores and LTOs pages in Edge on the fake server, at 1280 and 390, answers 0.9 s late.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/live_p0.js', 'utf8').replace(/\r/g, '');
const head = src.slice(0, src.indexOf('  const sb = world();\n'))
  .replace(/page\.on\('dialog', d => d\.accept\(\)\);/, "page.on('dialog', d => { st.dialogs = (st.dialogs || []).concat(d.type() + ': ' + d.message()); d.accept(); });")
  .replace(/fn === 'mog_hq_apply'/g, '/^mog_hq_(apply|stores)$/.test(fn)');
const body = `
  for (const [w, h] of [[1280, 900], [390, 844]]) {
    const tag = w + ': ', sb = withLto(world()), H = sb.hqState(), ID = 'lto_test0001chefspho';
    sb.nowMs = Date.UTC(2026, 11, 24, 17);
    const l = () => H.ltos.get(ID), rpr = sb.stores.get('rpr');
    // At FOH too, and a second item; an ended LTO beside it.
    const CE = require(REPO + 'template/editor/catalogEdit.js');
    H.ltos.set('lto_old00000000', Object.assign(JSON.parse(JSON.stringify(l())), { id: 'lto_old00000000', name: 'Summer rolls', status: 'ended', statusAt: '2026-12-01T12:00:00Z', statusBy: 'HQ · Ana', items: [{ name: 'Rice paper', pack: 'CS', vendor: 'Sysco', backups: [], notes: '' }] }));
    H.ltoStores.push({ ltoId: 'lto_old00000000', slug: 'rpr', sentAt: '2026-11-01T12:00:00Z', sentBy: 'HQ · Ana', changeId: null, vendorsAdded: [], backupsAdded: [] });
    H.libraries.get('roll-play|BOH').items.push({ name: 'Star anise', pack: 'LB', vendor: 'Sysco', backups: [], notes: '' });
    const o = await open(sb, w, h), p = o.page;
    const shot = async n => { await p.waitForTimeout(150); await o.shot(n); chk(tag + n + ': no sideways scroll', await o.wide() <= 0, await o.wide()); };
    const view = n => p.screenshot({ path: __dirname + '/shots/new_' + n + '_view_' + w + '.png' });
    const apply = () => o.sent.filter(x => 'p_changes' in x).length, calls = a => o.sent.filter(x => x.p_action === a).length;
    const inView = async sel => { const b = await p.locator(sel).boundingBox(); return b && b.y > -1 && b.y + b.height <= h; };
    const said = (sel, re) => p.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s) || {}).textContent || ''), [sel, re.source], { timeout: 6000 });

    // ---- Stores ----
    await p.click('[data-nav="stores"]'); await shot('s_list');
    await p.fill('#st-q', ''); await p.click('#st-q'); await p.keyboard.type('fairfax');
    const rows = () => p.locator('tr[data-st-find]:visible').count();
    chk(tag + 'search: two rows, the box keeps the cursor', await rows() === 2 && await p.evaluate(() => document.activeElement.id) === 'st-q', await rows());
    await p.keyboard.type('zz'); chk(tag + 'nothing matches', await p.isVisible('#st-none')); await view('s_none'); await p.fill('#st-q', '');
    await p.click('[data-st-edit="rpr"]'); await p.waitForSelector('#es-tz'); await shot('s_edit');
    await p.selectOption('#es-tz', 'America/Chicago'); await view('s_editzone');
    await p.click('[data-nav="ltos"]'); chk(tag + 'Edit store asks on leaving', await p.isVisible('#ask') && /Rosslyn BOH isn't saved/.test(await o.text('#ask')), await o.text('#ask')); await view('s_ask'); await p.click('[data-ask="keep"]');
    sb.nowMs = Date.UTC(2026, 11, 24, 5, 30);
    await p.click('#es-save'); await said('#st-es-status', /Try again during the day/); await view('s_zonerefused');
    chk(tag + 'another date there: refused, the form kept', rpr.profile.timeZone === 'America/New_York' && await p.inputValue('#es-tz') === 'America/Chicago', rpr.profile.timeZone);
    sb.nowMs = Date.UTC(2026, 11, 24, 17);
    await p.click('#es-save'); await p.waitForSelector('#v-stores:not([hidden])'); await p.waitForTimeout(200); await shot('s_zonesaved');
    chk(tag + 'the zone saved', rpr.profile.timeZone === 'America/Chicago' && /Time zone: .*Central/.test(await o.text('#v-stores')), await o.text('#v-stores'));
    // Archive.
    await p.click('[data-st-del="rpr"]'); await p.waitForSelector('#st-del-confirm'); await view('s_archive'); await shot('s_archive');
    await p.click('#st-del-confirm'); await p.keyboard.type('rpr'); chk(tag + 'its address is not enough', await p.isDisabled('#st-del-go'));
    await p.fill('#st-del-confirm', 'roll play rosslyn boh'); chk(tag + 'its name is', !(await p.isDisabled('#st-del-go'))); await view('s_archivetyped');
    await p.click('#st-del-go'); await p.click('#st-del-go', { timeout: 400, force: true }).catch(() => {}); await p.waitForTimeout(200); await view('s_archiving');
    await said('#v-stores', /Rosslyn BOH is archived/); await p.waitForTimeout(200); await shot('s_archived');
    chk(tag + 'archived once', !!rpr.archivedAt && calls('archive') === 1 && await p.locator('[data-st-edit="rpr"]').count() === 0, calls('archive'));
    await p.click('[data-st-archived]'); await shot('s_archivedlist');
    await p.click('[data-nav="rollout"]'); chk(tag + 'not in New LTO', !/Rosslyn BOH(?! \\(TEST\\))/.test(await o.text('#ro-stores')), await o.text('#ro-stores'));
    await p.click('[data-nav="stores"]'); await p.click('[data-st-back="rpr"]'); await said('#v-stores', /Rosslyn BOH is back/); await p.waitForTimeout(200); await shot('s_back');
    chk(tag + 'back', !rpr.archivedAt && await p.locator('[data-st-edit="rpr"]').count() === 1);

    // ---- LTOs ----
    await p.click('[data-nav="ltos"]'); await p.waitForSelector('[data-lto-edit]'); await shot('l_list');
    await p.click('[data-lto-filter="all"]'); await p.click('#lt-q'); await p.keyboard.type('rice');
    chk(tag + 'the search by an item, the cursor stays', await p.locator('[data-lto-sel]').count() === 1 && await p.evaluate(() => document.activeElement.id) === 'lt-q', await o.text('#lt-list'));
    await view('l_search');
    await p.click('[data-lto-put="archive"]'); await said('#lt-status', /Archived/); await p.waitForTimeout(200); chk(tag + 'archived', !!H.ltos.get('lto_old00000000').archivedAt && /Show archived \\(1\\)/.test(await o.text('#lt-archived')), await o.text('#lt-status'));
    await p.fill('#lt-q', ''); await p.click('[data-lto-archived]'); await p.click('[data-lto-sel="lto_old00000000"]'); await shot('l_archived');
    await p.click('[data-lto-put="unarchive"]'); await said('#lt-status', /Back in the list/); await p.waitForTimeout(200);
    await p.click('[data-lto-filter="running"]');
    // Send to more stores.
    await p.click('[data-lto-act="more"]'); await shot('l_more'); chk(tag + 'more: its side only, nothing ticked', await p.locator('[data-lto-more]').count() === 1 && await p.locator('[data-lto-more][aria-pressed="true"]').count() === 0, await o.text('#lt-detail'));
    await p.click('[data-lto-list="otherSide"]'); await p.click('[data-lto-list="tests"]'); await p.click('[data-lto-more="rprfo"]'); await shot('l_moreall');
    await p.click('[data-lto-go]'); await said('#lt-status', /saved|Saved|Sent/i); await p.waitForTimeout(1200);
    chk(tag + 'sent to FOH', H.ltoStores.some(x => x.ltoId === ID && x.slug === 'rprfo'), await o.text('#lt-status'));
    // Edit.
    await p.click('[data-lto-edit]'); await shot('l_edit'); await view('l_edit');
    chk(tag + 'the LTO name has the cursor', await p.evaluate(() => document.activeElement.id) === 'lt-ename');
    await p.click('[data-erow="0"][data-k="pack"]'); await p.keyboard.press('Control+A'); await p.keyboard.type('GAL');
    chk(tag + 'typed key by key', await p.inputValue('[data-erow="0"][data-k="pack"]') === 'GAL');
    await p.selectOption('[data-emain="0"]', 'B&T');
    await p.click('[data-lto-eadd]'); await p.fill('[data-erow="1"][data-k="name"]', 'Star anise'); await p.selectOption('[data-emain="1"]', 'Sysco'); await shot('l_editfilled');
    await p.click('[data-nav="stores"]'); chk(tag + 'asks on leaving', await p.isVisible('#ask'), await o.text('#ask')); await p.click('[data-ask="save"]'); await p.waitForTimeout(150);
    chk(tag + 'Save shows the step, saves nothing', await p.isVisible('#lt-esave') && l().version === 2, l().version);
    await view('l_step'); await shot('l_step');
    chk(tag + 'what a store has not got', /Rosslyn FOH has no B&T: add it on the Vendors page first/.test(await o.text('#lt-detail')), await o.text('#lt-detail'));
    // Someone else saves it meanwhile.
    const r = sb.handle('mog_hq_apply', { p_token: signIn(sb), p_changes: [], p_links: [], p_libraries: [], p_lto: { action: 'edit', id: ID, version: l().version, name: 'Their pho', items: l().items.map(i => Object.assign({}, i, { notes: 'Theirs' })), stores: [] } });
    if (!r.ok) throw new Error(JSON.stringify(r));
    await p.click('#lt-esave'); await p.waitForTimeout(200); await view('l_saving'); chk(tag + 'locked while it is out', await p.evaluate(() => document.getElementById('lt-cols').inert));
    await said('#lt-detail', /saved meanwhile/); await p.waitForTimeout(200); await view('l_conflict'); await shot('l_conflict');
    chk(tag + 'CONFLICT: typed is still here, over theirs', l().version === 3 && await p.inputValue('[data-erow="0"][data-k="pack"]') === 'GAL' && await p.inputValue('[data-erow="0"][data-k="notes"]') === 'Theirs' && await p.inputValue('#lt-ename') === 'Their pho' && await inView('#lt-status'), await o.text('#lt-detail'));
    await p.click('#lt-enext'); o.lose = true; const n = apply(); await p.click('#lt-esave'); await said('#lt-status', /may have saved/); await p.waitForTimeout(500); await view('l_lost');
    chk(tag + 'a lost answer: saved once, not offered again', apply() === n + 1 && l().version === 4 && !(await p.isVisible('#lt-esave')), await o.text('#lt-detail'));
    chk(tag + 'what the stores have', rpr.tables.items.some(i => i.name === 'Star anise') && rpr.tables.items.find(i => i.name === 'Pho broth').primaryVendor === 'B&T' && sb.stores.get('rprfo').tables.items.find(i => i.name === 'Pho broth').primaryVendor === 'Sysco Foods', JSON.stringify(rpr.tables.items.map(i => i.name + i.primaryVendor)));
    await shot('l_edited');
    // Standard.
    await p.click('[data-lto-act="standard"]'); await shot('l_standard'); await view('l_standard');
    chk(tag + 'standard: what is there already, by name', /In the Roll Play BOH library already: Star anise/.test(await o.text('#lt-detail')), await o.text('#lt-detail'));
    await p.click('[data-lto-cancel]');
    await p.click('[data-lto-edit]'); await p.fill('#lt-ename', 'x'); o.dialogs = []; await p.reload(); await p.waitForSelector('#app:not([hidden])');
    chk(tag + 'the browser asks on leaving', (o.dialogs || []).some(d => /beforeunload/.test(d)), JSON.stringify(o.dialogs));
  }
  chk('no page error', !errors.length, errors.join(' | '));
  await browser.close();
  console.log('stores and LTOs: ' + checks.filter(Boolean).length + ' of ' + checks.length + ' checks right');
})().catch(e => { console.log('STOPPED ' + e.stack.split('\\n').slice(0, 6).join(' ')); process.exit(1); });
`;
process.argv[3] = 'new';
module.paths.push(__dirname);
new Function('require', '__dirname', 'process', 'console', head + body)(require, __dirname, process, console);
