// node live_vendors.js <repo root>: the built Vendors page in Edge on the fake server, at 1280 and 390.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(__dirname + '/live_p0.js', 'utf8').replace(/\r/g, '');
const head = src.slice(0, src.indexOf('  const sb = world();\n')).replace(/page\.on\('dialog', d => d\.accept\(\)\);/, "page.on('dialog', d => { st.dialogs = (st.dialogs || []).concat(d.type() + ': ' + d.message()); d.accept(); });");
const body = `
  const settle = p => p.waitForFunction(() => !document.getElementById('vn-body').inert && !/Saving/.test(document.getElementById('vn-status').textContent), null, { timeout: 8000 });
  for (const [w, h] of [[1280, 900], [390, 844]]) {
    const sb = withLto(world()), L = sb.hqState().libraries.get('roll-play|BOH'), tag = w + ': ';
    for (let n = 1; n <= 60; n++) L.items.push({ name: 'Extra item number ' + n, pack: '', vendor: ['Sysco', 'B&T', 'Restaurant Depot'][n % 3], backups: n % 4 ? [] : ['Zed Farms'], notes: '' });
    for (let n = 1; n <= 9; n++) L.items.push({ name: 'Special ' + n, pack: '', vendor: 'Vendor with quite a long name ' + n, backups: [], notes: '' });
    sb.hqState().libraries.set('roll-play|FOH', { concept: 'roll-play', side: 'FOH', version: 1, updatedAt: L.updatedAt, updatedBy: L.updatedBy, items: [{ name: 'Cups', pack: 'CS', vendor: 'Sysco', backups: ['B&T'], notes: '' }] });
    sb.stores.get('rpr').tables.vendors.push({ name: 'Corner shop', mults: [0,0,0,0,0,0,0], cutoff: null });
    const lib = () => sb.hqState().libraries.get('roll-play|BOH');
    const o = await open(sb, w, h), p = o.page, panel = () => o.text('#vn-panel');
    const inView = async sel => { const b = await p.locator(sel).boundingBox(); return b && b.y >= 0 && b.y + b.height <= h; };
    const shot = async n => { await p.waitForTimeout(150); await o.shot(n); chk(tag + n + ': no sideways scroll', await o.wide() <= 0, await o.wide()); };
    const view = n => p.screenshot({ path: __dirname + '/shots/new_' + n + '_view_' + w + '.png' });
    await p.click('[data-nav="vendors"]'); await p.waitForSelector('#vn-panel h2');
    await shot('v_list');
    await p.click('.vn-own summary'); chk(tag + 'only at stores', /Corner shop Rosslyn BOH/.test(await o.text('.vn-own')), await o.text('.vn-own'));
    await p.click('[data-vnsel="sysco"]'); await p.waitForTimeout(200); await view('v_panel');
    chk(tag + 'the panel is in view', await inView('#vn-panel h2'));
    await shot('v_panel');
    // Rename, typed key by key: the box keeps the cursor.
    await p.click('#vn-rename'); await p.keyboard.type('b&t');
    chk(tag + 'typed in the name box at once, refused', await p.inputValue('#vn-to') === 'b&t' && await p.isDisabled('#vn-next') && /merge them instead/.test(await panel()), await panel()); await view('v_taken');
    await p.fill('#vn-to', ''); await p.keyboard.type('Sysco Metro DC'); await view('v_rename');
    await p.click('[data-vnsel="zed farms"]');
    chk(tag + 'asks before another vendor', await p.isVisible('#ask') && /new name for “Sysco”/.test(await o.text('#ask')), await o.text('#ask')); await view('v_ask');
    await p.click('[data-ask="save"]'); await p.waitForTimeout(100);
    chk(tag + 'Save shows the step, saves nothing', o.sent.length === 0 && await p.isVisible('#vn-save'), await panel());
    await p.check('[data-vntick="rpr"]');
    chk(tag + 'the tick keeps the focus', await p.evaluate(() => document.activeElement.dataset.vntick) === 'rpr');
    await view('v_step'); await shot('v_step');
    // While the save is out nothing can be pressed or typed.
    await p.click('#vn-save'); await p.waitForTimeout(200); await view('v_saving');
    chk(tag + 'locked while it is out', await p.evaluate(() => document.getElementById('vn-body').inert) && /Saving/.test(await o.text('#vn-status')), await o.text('#vn-status'));
    await p.click('#vn-save', { force: true, timeout: 500 }).catch(() => {});
    await settle(p);
    chk(tag + 'saved once, all of it', o.sent.length === 1 && !lib().items.some(i => i.vendor === 'Sysco') && sb.stores.get('rpr').tables.vendors[0].name === 'Sysco Metro DC' && /Sysco Metro DC/.test(await o.text('#vn-panel h2')), o.sent.length + await panel());
    await view('v_saved');
    // Use that name.
    await p.click('[data-vnuse="Sysco Foods"]'); chk(tag + 'use that name', await p.inputValue('#vn-to') === 'Sysco Foods'); await p.click('#vn-cancel');
    // Someone else saves the library: CONFLICT, the step stays.
    await p.click('#vn-rename'); await p.fill('#vn-to', 'Sysco Two'); await p.click('#vn-next'); await p.check('[data-vntick="rpnewf"]');
    lib().version++; lib().items.push({ name: 'Theirs', pack: '', vendor: 'Sysco Metro DC', backups: [], notes: '' });
    await p.click('#vn-save'); await settle(p); await p.waitForTimeout(300); await view('v_conflict');
    chk(tag + 'CONFLICT: the step and its tick stay, over the new list', /Something changed/.test(await o.text('#vn-status')) && await p.isChecked('[data-vntick="rpnewf"]') && /26 items|27 items/.test(await panel()), await o.text('#vn-status') + await panel());
    chk(tag + 'why it wasn\\'t saved is in view', await inView('#vn-status'), JSON.stringify(await p.locator('#vn-status').boundingBox()));
    // The answer is lost, the save was taken.
    o.lose = true; await p.click('#vn-save'); await settle(p); await p.waitForTimeout(300); await view('v_lost');
    chk(tag + 'a lost answer: saved already, said so, no save offered', /saved already/.test(await panel()) && !(await p.isVisible('#vn-save')) && o.sent.length === 3, await panel());
    // Merge.
    await p.click('#vn-merge'); await p.selectOption('#vn-into', 'B&T'); await view('v_merge'); await p.click('#vn-next'); await view('v_mergestep'); await shot('v_mergestep');
    chk(tag + 'the merge step', /2 items had both/.test(await panel()), await panel());
    await p.click('#vn-save'); await settle(p);
    chk(tag + 'merged', !lib().items.some(i => [i.vendor].concat(i.backups).includes('Sysco Two')) && lib().items.every(i => !i.backups.includes(i.vendor)) && /B&T/.test(await o.text('#vn-panel h2')), await panel());
    // Remove.
    await p.click('#vn-remove'); await view('v_refused'); chk(tag + 'refused while main', /can't be removed yet/.test(await panel()) && !(await p.isVisible('#vn-save')), await panel()); await p.click('#vn-cancel');
    lib().items = lib().items.filter(i => i.vendor !== 'Zed Farms'); lib().version++;
    await p.reload(); await p.waitForSelector('#app:not([hidden])'); await p.click('[data-nav="vendors"]'); await p.click('[data-vnsel="zed farms"]');
    await p.click('#vn-remove'); await p.waitForTimeout(100); await view('v_remove'); await p.click('#vn-save'); await settle(p);
    chk(tag + 'removed', !lib().items.some(i => i.backups.includes('Zed Farms')) && !/Zed Farms/.test(await o.text('#vn-list')), await o.text('#vn-status'));
    // The browser's own question, and Add a vendor.
    await p.click('#vn-rename'); await p.fill('#vn-to', 'typed'); o.dialogs = [];
    await p.reload(); await p.waitForSelector('#app:not([hidden])');
    chk(tag + 'the browser asks on leaving', o.dialogs.some(d => /beforeunload/.test(d)), JSON.stringify(o.dialogs));
    await p.click('[data-nav="vendors"]'); await p.click('.page-head [data-nav="vendor"]'); await shot('v_add');
    chk(tag + 'Add a vendor, and back', await p.isVisible('#v-name'));
    await p.click('.crumb [data-nav="vendors"]:visible'); chk(tag + 'back on the list', await p.isVisible('#vn-list'));
    await p.selectOption('#vn-concept', { index: 1 }); await p.waitForTimeout(100); await shot('v_empty');
    chk(tag + 'a concept with none', /No vendor names yet/.test(await o.text('#vn-list')), await o.text('#vn-list'));
  }
  chk('no page error', !errors.length, errors.join(' | '));
  await browser.close();
  console.log('vendors: ' + checks.filter(Boolean).length + ' of ' + checks.length + ' checks right');
})();
`;
process.argv[3] = 'new';
module.paths.push(__dirname);
new Function('require', '__dirname', 'process', 'console', head + body)(require, __dirname, process, console);
