// node live_lib.js <repo root>: the built Libraries page in Edge on the fake server, at 1280 and 390.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(__dirname + '/live_p0.js', 'utf8').replace(/\r/g, '');
// live_p0.js's own browser and open(), then these scenarios.
const head = src.slice(0, src.indexOf('  const sb = world();\n')).replace(/page\.on\('dialog', d => d\.accept\(\)\);/, "page.on('dialog', d => { st.dialogs = (st.dialogs || []).concat(d.type() + ': ' + d.message()); d.accept(); });");
const body = `
  const settle = p => p.waitForFunction(() => !document.getElementById('lib-body').inert && !/Saving/.test(document.getElementById('lib-status').textContent), null, { timeout: 8000 });
  for (const [w, h] of [[1280, 900], [390, 844]]) {
    const sb = world(), L = sb.hqState().libraries.get('roll-play|BOH'), tag = w + ': ';
    for (let n = 1; n <= 60; n++) L.items.push({ name: 'Extra item number ' + n, pack: n % 3 ? 'CS (4 x 5 LB)' : 'EA', vendor: ['Sysco', 'B&T', 'Restaurant Depot'][n % 3], backups: n % 4 ? [] : ['Zed Farms'], notes: '' });
    const o = await open(sb, w, h), p = o.page, body = () => o.text('#lib-body'), names = () => L2().items.map(i => i.name), L2 = () => sb.hqState().libraries.get('roll-play|BOH');
    const shot = async n => { await p.waitForTimeout(150); await o.shot(n); chk(tag + n + ': no sideways scroll', await o.wide() <= 0, await o.wide()); };
    const view = n => p.screenshot({ path: __dirname + '/shots/new_' + n + '_view_' + w + '.png' });
    await o.lib(); await shot('l_list');
    // Far down the list: the panel is in view.
    await p.click('text=Extra item number 40'); await p.waitForTimeout(200);
    const box = await p.locator('#lib-panel h2').boundingBox();
    chk(tag + 'the item opened from far down is in view', box && box.y >= 0 && box.y < h, JSON.stringify(box)); await view('l_far');
    await p.fill('[data-pk="pack"]', 'TYPED BOX');
    await p.click('#pn-next');
    chk(tag + 'asks before Next', await p.isVisible('#ask') && /Extra item number 40/.test(await o.text('#ask')), await o.text('#ask')); await view('l_ask');
    await p.keyboard.press('Escape');
    chk(tag + 'Escape keeps it', !(await p.isVisible('#ask')) && await p.inputValue('[data-pk="pack"]') === 'TYPED BOX');
    await p.click('#pn-next'); await p.click('[data-ask="save"]'); await settle(p);
    chk(tag + 'Save, then the next item', L2().items.find(i => i.name === 'Extra item number 40').pack === 'TYPED BOX' && await p.inputValue('[data-pk="name"]') === 'Extra item number 41', await p.inputValue('[data-pk="name"]'));
    // Save refused: its reason is in view.
    await p.fill('[data-pk="name"]', 'Lime'); await p.click('#pn-save'); await p.waitForTimeout(100);
    const st = await p.locator('#lib-status').boundingBox();
    chk(tag + 'why it wasn\\'t saved is in view', /in the library twice/.test(await o.text('#lib-status')) && st.y >= 0 && st.y < h, JSON.stringify(st) + await o.text('#lib-status')); await view('l_refused');
    await p.click('#pn-cancel');
    // The browser's own question.
    await p.fill('[data-pk="notes"]', 'typed'); o.dialogs = [];
    await p.reload(); await p.waitForSelector('#app:not([hidden])');
    chk(tag + 'the browser asks on leaving', o.dialogs.some(d => /beforeunload/.test(d)), JSON.stringify(o.dialogs));
    await o.lib();
    // Sort, filter, ticks, the bulk form.
    await p.selectOption('#lib-vendor', { index: 2 }); await p.selectOption('#lib-sort', 'name'); await p.check('#lib-all');
    await p.click('#lib-bulk-edit'); await p.selectOption('[data-bulk="add"]', 'Sysco'); await p.fill('[data-bulk="pack"]', 'TUB'); await shot('l_bulk'); await view('l_bulk');
    await p.click('#bk-save'); await settle(p);
    chk(tag + 'the bulk edit in one save', L2().items.filter(i => i.pack === 'TUB').length > 10, await o.text('#lib-status'));
    await p.click('#lib-untick');
    // The order.
    await p.click('#lib-order'); await p.check('[aria-label="Tick extra item number 60" i]'); await p.click('[data-libmove="top"]'); await p.click('[data-libmove="down"]'); await view('l_order'); await shot('l_order');
    await p.click('#or-save'); await settle(p);
    chk(tag + 'the order', names()[1] === 'Extra item number 60', names().slice(0, 3).join());
    // CSV out and in.
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#lib-csv-out')]);
    const f = __dirname + '/shots/lib_' + w + '.csv'; await d.saveAs(f);
    chk(tag + 'the CSV\\'s name', d.suggestedFilename() === 'roll-play-boh-library.csv', d.suggestedFilename());
    await p.setInputFiles('#lib-csv-file', f); await p.waitForSelector('#csv-h');
    chk(tag + 'read back: all the same', /68 lines are the same/.test(await body()), (await body()).slice(0, 300));
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/Lime,CS/, 'Lime,40 LB').replace(/Salt,CS,B&T/, 'Salt,CS,Cisco') + 'Jalapeño,CS,Sysco,B&T;Zed Farms,\\r\\nNo vendor item,CS,,,\\r\\n' + Array.from({ length: 15 }, (_, i) => 'New ' + i + ',EA,Sysco,,\\r\\n').join(''));
    await p.setInputFiles('#lib-csv-file', f); await p.waitForTimeout(200); await shot('l_csv');
    await p.click('#csv-save'); await settle(p);
    chk(tag + 'the CSV saved', names().indexOf('Jalapeño') > 0 && L2().items.length === 84, L2().items.length + (await o.text('#lib-status')));
    // A rename, then History and Restore.
    await p.click('.lrow >> nth=0'); await p.fill('[data-pk="name"]', 'Limes 200 ct'); await p.click('#pn-save'); await settle(p);
    await p.click('#lib-history'); await p.waitForSelector('[data-histback]'); await shot('l_history');
    await p.click('[data-histback] >> nth=2'); await p.waitForTimeout(100); await shot('l_restore'); await view('l_restore');
    await p.click('#hs-restore'); await settle(p); await p.waitForTimeout(300);
    chk(tag + 'restored', /Restored the list of/.test(await body()) && names().indexOf('Jalapeño') < 0, (await body()).slice(0, 200));
    await p.click('#lib-list-btn');
    await p.click('[data-libside="FOH"]'); await p.waitForTimeout(100); await shot('l_start');
    // The setup's last step: an older name, inactive, different.
    const lib = L2().items; Object.assign(lib.find(i => i.name === 'Mint'), { name: 'Mint leaves', was: ['Mint'] });
    sb.stores.get('rpr').tables.items[0].active = false;
    await p.reload(); await p.waitForSelector('#app:not([hidden])'); await o.lib(); await p.click('#lib-setup-btn'); await p.check('#su-have'); await p.click('#su-stores [data-tile="rpr"]');
    await p.selectOption('[data-sufrom="rpnew"]', 'rpr'); await p.click('#su-next'); await p.click('.su-differ >> nth=0'); await shot('l_last');
    const t = await o.text('#su-preview');
    chk(tag + 'the last step names them', /Here under an older name: Mint \\(now Mint leaves\\)/.test(t) && /Make this 1 item active again/.test(t) && /Different here/.test(t), t.slice(0, 900));
  }
  chk('no page error', !errors.length, errors.join(' | '));
  await browser.close();
  console.log('lib: ' + checks.filter(Boolean).length + ' of ' + checks.length + ' checks right');
})();
`;
process.argv[3] = 'new';
module.paths.push(__dirname);
new Function('require', '__dirname', 'process', 'console', head + body)(require, __dirname, process, console);
