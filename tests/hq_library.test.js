'use strict';
// GATE: HQ's Libraries page (HQ audit 2026-12-24, P1 8 to 13).
//
// The whole HQ page runs under Node as in hq_setup.test.js (its world() and
// its stand-in for the browser), against tests/fake_supabase.js:
//   - panel:   Previous and Next go through the list as shown; Cancel; Remove
//     in its own area;
//   - unsaved: one question before anything leaves what was typed; Save goes on
//     only when the save was taken; nothing typed, no question;
//   - two:     someone else's save, or a lost answer: what was typed stays, and
//     no old value goes over a newer one;
//   - history: each save with what it changed, by name; Restore is a new save;
//   - list:    sort, the vendor filter with counts, "At one store only" gone at 0;
//   - out:     left while its save is out: it goes on once the save was taken;
//   - next:    Previous and Next after a save that moved or hid the item;
//   - ticks:   a renamed item keeps its tick; ticked items not shown are counted;
//   - bulk, order: only what's filled in changes, named before the one save;
//   - csv:     read back as written; a preview, then one save, nothing removed;
//   - start:   the concept's own side first, with the count that is loaded;
//   - v45:     a database without schema v46: everything but History.
//
// A passing run ends with "hq_library: ALL PASS".

const { world, signIn, open, gate, clone } = require('./hq_setup.test.js');

const KEY = 'roll-play|BOH';
const lib = sb => sb.hqState().libraries.get(KEY);
const names = sb => lib(sb).items.map(i => i.name).join();
const get = (sb, name) => lib(sb).items.find(i => i.name === name);
// Someone else saves the library from another computer.
function other(sb, change) {
  const token = signIn(sb), l = sb.handle('mog_hq_data', { p_token: token }).data.libraries.find(x => x.side === 'BOH'), items = clone(l.items);
  const r = sb.handle('mog_hq_apply', { p_token: token, p_changes: [], p_links: [], p_libraries: [{ concept: 'roll-play', side: 'BOH', version: l.version, label: 'Elsewhere', items: change(items) || items }] });
  if (!r.ok) throw new Error('other: ' + JSON.stringify(r));
}
const shown = o => Array.from(o.html('lib-list').matchAll(/<span class="n">([^<]*)</g)).map(m => m[1]).join();
const title = o => (o.html('lib-panel').match(/<h2>([^<]*)</) || [])[1];
const pick = async (o, sb, name) => o.press('data-libsel', get(sb, name).id);
const tick = (o, sb, name, on) => o.set('data-libtick', get(sb, name).id, on !== false);
const typed = (o, k) => (o.T.S.panel || {})[k];
const drawn = (o, k) => o.find('data-pk', k).value;   // after the page drew the panel again

const SCENARIOS = {
  async panel(src, bad) {
    const sb = world(), o = await open(src, sb);
    if (!/Item 1 of 8/.test(o.text('lib-panel')) || title(o) !== 'Lime' || !o.find('id', 'pn-prev').disabled) bad('opens on the first item, with its place', o.text('lib-panel'));
    await o.press('id', 'pn-next');
    if (title(o) !== 'Salt' || !/Item 2 of 8/.test(o.text('lib-panel'))) bad('Next', o.text('lib-panel'));
    await o.set('id', 'lib-sort', 'name');
    if (shown(o) !== 'Dough,House sauce,Lime,Mint,Rice,Salt,Yuzu,Zest' || !/Item 6 of 8/.test(o.text('lib-panel'))) bad('the place follows the sort', shown(o) + ' ' + o.text('lib-panel'));
    await o.press('id', 'pn-prev');
    if (title(o) !== 'Rice') bad('Previous goes by the list as shown', title(o));
    await o.set('id', 'lib-vendor', 'sysco');
    if (shown(o) !== 'Lime,Mint,Rice,Yuzu' || !/Item 3 of 4/.test(o.text('lib-panel'))) bad('the place in a filtered list', shown(o) + ' ' + o.text('lib-panel'));
    await o.press('id', 'pn-next');
    if (title(o) !== 'Yuzu' || !o.find('id', 'pn-next').disabled) bad('Next stops at the end of what\'s shown', title(o));
    o.type('data-pk', 'pack', 'CASE');
    if (o.find('id', 'pn-save').disabled) bad('Save is off after typing');
    await o.press('id', 'pn-cancel');
    if (title(o) !== 'Yuzu' || drawn(o, 'pack') !== 'EA' || o.dialog()) bad('Cancel puts back the saved values and stays there', title(o) + ' ' + typed(o, 'pack'));
    const h = o.html('lib-panel');
    if (!(h.indexOf('id="pn-save"') < h.indexOf('class="danger-zone"') && h.indexOf('class="danger-zone"') < h.indexOf('id="pn-remove"'))) bad('Remove isn\'t in its own area');
    await o.press('id', 'pn-remove');
    if (names(sb) !== 'Lime,Salt,Mint,Rice,Dough,House sauce,Zest' || title(o) !== 'Rice') bad('Remove takes that item only, and opens the one beside it', names(sb) + ' ' + title(o));
    o.type('data-pk', 'pack', 'BAG'); await o.press('id', 'pn-save');
    if (get(sb, 'Rice').pack !== 'BAG' || title(o) !== 'Rice' || lib(sb).version !== 5) bad('Save', JSON.stringify(get(sb, 'Rice')));
  },

  async unsaved(src, bad) {
    const sb = world(), o = await open(src, sb);
    const leave = { item: ['data-libsel', get(sb, 'Mint') && sb.handle('mog_hq_data', { p_token: signIn(sb) }).data.libraries[0].items[2].id], next: ['id', 'pn-next'], side: ['data-libside', 'FOH'], page: ['data-nav', 'links'],
      add: ['id', 'lib-add'], setup: ['id', 'lib-setup-btn'], history: ['id', 'lib-history'], order: ['id', 'lib-order'], out: ['id', 'signout'] };
    const sign = () => o.window.document.getElementById('signout').onclick();
    const leaves = async k => { if (k === 'out') { sign(); await o.idle(); } else await o.press(...leave[k]); };
    if (o.window.onbeforeunload({ preventDefault() {} }) !== undefined) bad('nothing typed, and closing the tab asks');
    for (const k of Object.keys(leave)) {
      o.type('data-pk', 'pack', 'TYPED');
      await leaves(k);
      if (!/What you changed in “Lime” isn't saved/.test(o.dialog())) { bad(k + ': no question', o.dialog()); return; }
      await o.press('data-ask', 'keep');
      if (o.dialog() || title(o) !== 'Lime' || typed(o, 'pack') !== 'TYPED' || o.T.S.view !== 'libraries') bad(k + ': Keep editing loses it', title(o) + ' ' + typed(o, 'pack'));
    }
    if (o.window.onbeforeunload({ preventDefault() {} }) !== '') bad('closing the tab doesn\'t ask');
    // Another concept: the box goes back to this one.
    const c = o.find('id', 'lib-concept'); c.value = 'teasnyou';
    o.on.change({ target: c }); await o.idle();
    if (!o.dialog() || c.value !== 'roll-play') bad('another concept: no question, or the box says the other one', c.value);
    o.window.document.getElementById('ask').oncancel({ preventDefault() {} }); await o.idle();
    if (o.dialog() || o.T.S.lib !== KEY || typed(o, 'pack') !== 'TYPED') bad('Escape isn\'t Keep editing');
    // Save, refused here: stay. Then discard.
    o.type('data-pk', 'name', '');
    await leaves('next'); await o.press('data-ask', 'save');
    if (title(o) !== 'Lime' || typed(o, 'pack') !== 'TYPED' || o.sent.length || !/has no name/.test(o.text('lib-status'))) bad('a refused save goes on', title(o) + ' ' + o.text('lib-status'));
    await leaves('next'); await o.press('data-ask', 'discard');
    if (title(o) !== 'Salt' || o.sent.length) bad('Discard doesn\'t go on', title(o));
    await o.press('id', 'pn-prev');
    if (o.dialog() || title(o) !== 'Lime' || typed(o, 'pack') !== 'CS') bad('discarded, but still there', typed(o, 'pack'));
    // Save, taken: go on.
    o.type('data-pk', 'pack', 'TUB');
    await leaves('page'); await o.press('data-ask', 'save');
    if (get(sb, 'Lime').pack !== 'TUB' || o.T.S.view !== 'links') bad('Save doesn\'t go on', o.T.S.view);
    await o.press('data-nav', 'libraries');
    // Save, not taken by the server: stay.
    o.type('data-pk', 'pack', 'JAR'); other(sb, l => { l[1].pack = 'BOX'; });
    await leaves('next'); await o.press('data-ask', 'save');
    if (title(o) !== 'Lime' || typed(o, 'pack') !== 'JAR' || get(sb, 'Lime').pack !== 'TUB') bad('not saved, and it goes on', title(o) + ' ' + typed(o, 'pack'));
    await o.press('id', 'pn-cancel');
    // A new item, a bulk edit and a new order ask too; opened and left alone they don't.
    await o.press('id', 'lib-add'); await o.press('id', 'lib-order');
    if (o.dialog() || !/Change the order/.test(o.text('lib-body'))) bad('an empty new item asks');
    await o.press('id', 'lib-add'); o.type('data-pk', 'notes', 'x'); await leaves('order');
    if (!/new item isn't saved/.test(o.dialog())) bad('a new item: no question');
    await o.press('data-ask', 'discard');
    await tick(o, sb, 'Rice'); await o.press('data-libmove', 'top'); await leaves('history');
    if (!/new order isn't saved/.test(o.dialog())) bad('a new order: no question', o.dialog());
    await o.press('data-ask', 'discard'); await o.press('id', 'lib-list-btn');
    await o.press('id', 'lib-bulk-edit'); await o.press('id', 'bk-cancel'); await o.press('id', 'lib-bulk-edit');
    o.type('data-bulk', 'pack', 'X'); await leaves('page');
    if (!/ticked items isn't saved/.test(o.dialog())) bad('a bulk edit: no question');
    await o.press('data-ask', 'save');
    if (get(sb, 'Rice').pack !== 'X' || o.T.S.view !== 'links') bad('a bulk edit saved from the question');
    await o.press('data-nav', 'libraries'); o.type('data-pk', 'pack', 'GONE'); await leaves('page'); await o.press('data-ask', 'discard'); await o.press('data-nav', 'libraries');
    if (drawn(o, 'pack') === 'GONE') bad('discarded for another page, and there again on the way back');
    // Sign out, let go: signed out, nothing kept.
    o.type('data-pk', 'pack', 'LAST'); await leaves('out'); await o.press('data-ask', 'discard');
    if (o.T.S.token || o.T.S.data || o.window.onbeforeunload({ preventDefault() {} }) !== undefined) bad('Sign out after Discard');
  },

  async two(src, bad) {
    const sb = world(), o = await open(src, sb);
    // The same item: their pack comes in, my note stays, and the next save has both.
    o.type('data-pk', 'notes', 'mine'); other(sb, l => { l[0].pack = 'THEIRS'; });
    await o.press('id', 'pn-save');
    if (o.sent[0].p_libraries[0].version !== 3 || get(sb, 'Lime').notes) bad('an old list went over a newer one', JSON.stringify(get(sb, 'Lime')));
    if (drawn(o, 'notes') !== 'mine') bad('CONFLICT: what was typed is gone', o.html('lib-panel'));
    if (drawn(o, 'pack') !== 'THEIRS' || !/Something changed/.test(o.text('lib-status'))) bad('CONFLICT: their value isn\'t shown', typed(o, 'pack'));
    await o.press('id', 'pn-save');
    if (get(sb, 'Lime').notes !== 'mine' || get(sb, 'Lime').pack !== 'THEIRS' || o.sent[1].p_libraries[0].version !== 4) bad('saved again: not both', JSON.stringify(get(sb, 'Lime')));
    // The same field: said, not silently over.
    o.type('data-pk', 'pack', 'MINE'); other(sb, l => { l[0].pack = 'CAN'; });
    await o.press('id', 'pn-save');
    if (drawn(o, 'pack') !== 'MINE' || !/Someone else saved this item meanwhile: the pack is “CAN” now/.test(o.text('lib-panel'))) bad('both changed the pack: not said', o.text('lib-panel'));
    // A lost answer to a save that was taken: no second save to make.
    await o.press('id', 'pn-cancel'); o.type('data-pk', 'pack', 'LOST'); o.lose = true;
    await o.press('id', 'pn-save');
    if (typed(o, 'pack') !== 'LOST' || o.dialog()) bad('a lost answer drops what was typed', typed(o, 'pack'));
    o.down = false; await o.T.load(); await o.idle();
    if (get(sb, 'Lime').pack !== 'LOST' || !o.find('id', 'pn-save').disabled) bad('saved after all: Save is still on');
    // A rename whose answer was lost, and one someone else made: nothing typed is left to save.
    o.type('data-pk', 'name', 'Limes'); o.lose = true; await o.press('id', 'pn-save'); o.down = false; await o.T.load(); await o.idle();
    if (get(sb, 'Limes').was.join() !== 'Lime' || !o.find('id', 'pn-save').disabled) bad('a rename that was saved after all: Save is still on');
    await o.press('id', 'pn-next');
    if (o.dialog() || title(o) !== 'Salt') bad('a rename that was saved after all still asks', o.dialog());
    other(sb, l => { l[1].name = 'Sea salt'; }); await o.T.load(); await o.idle();
    if (title(o) !== 'Sea salt' || !o.find('id', 'pn-save').disabled) bad('nothing typed, someone else renamed it, and Save is on', title(o));
    other(sb, l => { l[1].name = 'Salt'; l[0].name = 'Lime'; }); await o.T.load(); await o.idle();
    // A new item whose answer was lost: not added twice.
    await o.press('id', 'lib-add'); o.type('data-pk', 'name', 'Basil'); await o.set('id', 'pn-main', 'Sysco'); o.lose = true;
    await o.press('id', 'pn-save'); o.down = false; await o.T.load(); await o.idle();
    if (title(o) !== 'Basil' || !/Item 9 of 9/.test(o.text('lib-panel'))) bad('a new item that was saved after all still reads as new', title(o));
    // The item is gone: what was typed is a new item, and says so.
    await pick(o, sb, 'Zest'); o.type('data-pk', 'notes', 'keep me'); other(sb, l => l.filter(x => x.name !== 'Zest'));
    await o.press('id', 'pn-save');
    if (title(o) !== 'New item' || typed(o, 'name') !== 'Zest' || typed(o, 'notes') !== 'keep me' || !/isn't in the library any more/.test(o.text('lib-panel'))) bad('the item is gone, and what was typed too', title(o));
    await o.press('id', 'pn-save');
    if (get(sb, 'Zest').notes !== 'keep me') bad('it can\'t be put back');
    // A bulk edit and an order are worked out again over the newer list.
    await tick(o, sb, 'Salt'); await o.press('id', 'lib-bulk-edit'); await o.set('data-bulk', 'vendor', 'Sysco'); other(sb, l => { l[1].notes = 'new note'; });
    await o.press('id', 'bk-save'); await o.press('id', 'bk-save');
    if (get(sb, 'Salt').notes !== 'new note' || get(sb, 'Salt').vendor !== 'Sysco') bad('a bulk edit over a newer list', JSON.stringify(get(sb, 'Salt')));
    await o.press('id', 'lib-order'); await o.press('data-libmove', 'top'); other(sb, l => l.concat({ name: 'Fresh', pack: '', vendor: 'Sysco', backups: [], notes: '' }));
    await o.press('id', 'or-save'); await o.press('id', 'or-save');
    if (!/^Salt,Lime,.*,Fresh$/.test(names(sb))) bad('a new order over a newer list', names(sb));
    // Another person signs in on this page: a fresh one, with no browser question.
    o.type('data-pk', 'notes', 'left'); o.T.S.name = 'Someone else';
    await o.T.signedIn({ token: signIn(sb), roles: ['hq'], name: 'Ana' });
    if (!o.reloaded || o.window.onbeforeunload({ preventDefault() {} }) !== undefined) bad('the next person gets asked about what the last one typed');
  },

  async out(src, bad) {
    const sb = world(), o = await open(src, sb), leave = async (attr, value) => { const s = o.click('id', 'pn-save'); await o.press(attr, value); await s; };
    o.type('data-pk', 'pack', 'TUB'); await leave('data-nav', 'links');
    if (get(sb, 'Lime').pack !== 'TUB' || o.T.S.view !== 'links' || o.dialog()) bad('left while its save was out: the press is lost', o.T.S.view);
    await o.press('data-nav', 'libraries');
    // Refused: it stays, with what was typed and why.
    o.type('data-pk', 'pack', 'JAR'); other(sb, l => { l[1].pack = 'BOX'; }); await leave('data-nav', 'links');
    if (o.T.S.view !== 'libraries' || typed(o, 'pack') !== 'JAR' || !/Something changed/.test(o.text('lib-status'))) bad('the save was refused, and it went on', o.T.S.view + ' ' + typed(o, 'pack'));
    // Another save of HQ's is out: said.
    o.T.S.busy = true; await o.press('data-nav', 'links');
    if (o.T.S.view !== 'libraries' || !/HQ is still saving something else/.test(o.text('lib-status'))) bad('another save is out: nothing said', o.text('lib-status'));
    o.T.S.busy = false;
    const s = o.click('id', 'pn-save'), gone = o.window.document.getElementById('signout').onclick(); await o.idle(); await s; await gone;
    if (get(sb, 'Lime').pack !== 'JAR' || o.T.S.token) bad('Sign out while its save was out', get(sb, 'Lime').pack);
  },

  async next(src, bad) {
    const sb = world(), o = await open(src, sb);
    await o.set('id', 'lib-vendor', 'sysco');   // Lime, Mint, Rice, Yuzu
    await pick(o, sb, 'Mint'); await o.set('id', 'pn-main', 'B&T'); await o.press('id', 'pn-next'); await o.press('data-ask', 'save');
    if (get(sb, 'Mint').vendor !== 'B&T' || title(o) !== 'Rice' || !/Item 2 of 3/.test(o.text('lib-panel'))) bad('Next after a save that took the item out of the list', title(o));
    await o.set('id', 'pn-main', 'B&T'); await o.press('id', 'pn-prev'); await o.press('data-ask', 'save');
    if (title(o) !== 'Lime') bad('Previous after such a save', title(o));
    // The same with Save first.
    await o.press('id', 'lib-add'); o.type('data-pk', 'name', 'Basil'); await o.set('id', 'pn-main', 'Sysco'); await o.press('id', 'pn-save');
    await pick(o, sb, 'Yuzu'); await o.set('id', 'pn-main', 'B&T'); await o.press('id', 'pn-save');
    if (title(o) !== 'Yuzu' || !/Not in the list as shown/.test(o.text('lib-panel')) || o.find('id', 'pn-prev').disabled) bad('saved out of the list: its place is lost', o.text('lib-panel'));
    await o.press('id', 'pn-next');
    if (title(o) !== 'Basil') bad('Next after Save, from where it was', title(o));
    // A new name moves it in the sort: Next still goes on from where it was.
    await o.set('id', 'lib-vendor', ''); await o.set('id', 'lib-sort', 'name'); await pick(o, sb, 'Dough'); o.type('data-pk', 'name', 'Zz dough'); await o.press('id', 'pn-next'); await o.press('data-ask', 'save');
    if (title(o) !== 'House sauce') bad('Next after a save that moved the item', title(o));
    // Another filter: from its start.
    await o.set('id', 'lib-vendor', 'zed farms'); await o.press('id', 'pn-next');
    if (title(o) !== 'Zest') bad('Next in another filter', title(o));
  },

  async ticks(src, bad) {
    const sb = world(), o = await open(src, sb);
    for (const k of ['Salt', 'Mint', 'Rice']) await tick(o, sb, k);
    await pick(o, sb, 'Mint'); o.type('data-pk', 'name', 'Mint leaves');
    await o.press('id', 'lib-send-ticked'); await o.press('data-ask', 'save');
    if (!/^Set up stores from these 3 items/.test(o.text('su-h')) || !/Salt, Mint leaves, Rice/.test(o.text('su-sub'))) bad('a renamed item loses its tick on the way to the setup', o.text('su-h') + ' ' + o.text('su-sub').slice(0, 80));
    // Renamed again while the setup is open.
    other(sb, l => { l[2].name = 'Fresh mint'; }); await o.T.load(); await o.idle();
    if (!/^Set up stores from these 3 items/.test(o.text('su-h')) || !/Salt, Fresh mint, Rice/.test(o.text('su-sub'))) bad('renamed under an open setup, and left out', o.text('su-sub').slice(0, 80));
    await o.press('data-nav', 'libraries');
    await o.set('id', 'lib-vendor', 'zed farms');
    if (!/3 ticked, 3 not shown/.test(o.text('lib-head')) || !/3 items ticked, 3 not shown/.test(o.text('lib-bulk'))) bad('ticked items that aren\'t shown: not said', o.text('lib-head') + ' ' + o.text('lib-bulk'));
    await o.set('id', 'lib-all', true); await o.press('id', 'lib-bulk-edit');
    if (!/Edit 4 ticked items, 3 not shown/.test(o.text('lib-panel'))) bad('the form doesn\'t say it', o.text('lib-panel').slice(0, 120));
    await o.set('id', 'lib-vendor', '');
    if (/not shown/.test(o.text('lib-panel').slice(0, 40) + o.text('lib-head'))) bad('all shown, and it still says so');
  },

  async history(src, bad) {
    const sb = world(), o = await open(src, sb);
    o.type('data-pk', 'name', 'Limes'); await o.set('id', 'pn-main', 'B&T'); await o.press('id', 'pn-save');
    if (get(sb, 'Limes').was.join() !== 'Lime' || !/Called Lime before/.test(o.text('lib-panel')) || title(o) !== 'Limes') bad('a renamed item isn\'t the same item', JSON.stringify(get(sb, 'Limes')));
    await pick(o, sb, 'Zest'); await o.press('id', 'pn-remove');
    await o.press('id', 'lib-history');
    const h = () => o.text('lib-body');
    if (!/Ana · version 5/.test(h()) || !/The list now/.test(h()) || !/Removed "Zest" Removed: Zest\./.test(h())) bad('the newest save', h());
    if (!/version 4 Restore this list Renamed "Lime" to "Limes" Changed: Lime is now Limes : main vendor Sysco → B&T; backup vendors B&T → none/.test(h())) bad('a renamed and changed item, from what to what', h());
    // Someone saves meanwhile: opened again, the newest save shows against its own list.
    other(sb, l => { l.push({ name: 'Basil', pack: '', vendor: 'Sysco', backups: [], notes: '' }); });
    await o.press('id', 'lib-list-btn'); await o.press('id', 'lib-history');
    if (!/version 6 The list now Elsewhere Added: Basil\./.test(h())) bad('a save made elsewhere', h());
    // Restore version 4's list: Zest back, with its id; Basil goes.
    const zest = sb.hqState().libraryLog.find(g => g.version === 5).itemsBefore.find(i => i.name === 'Zest').id;
    await o.press('data-histback', sb.hqState().libraryLog.find(g => g.version === 4).id);
    if (o.sent.length !== 2 || !/What changes against the list now: Comes back: Zest\. Goes: Basil\./.test(h())) bad('Restore says what it would change, and asks', h());
    await o.press('id', 'hs-no');
    if (/What changes against/.test(h())) bad('Not now');
    await o.press('data-histback', sb.hqState().libraryLog.find(g => g.version === 4).id); await o.press('id', 'hs-restore');
    const sent = o.sent[2].p_libraries[0];
    if (sent.version !== 6 || !/^Restored the list of /.test(sent.label) || lib(sb).version !== 7) bad('a restore isn\'t a normal save', JSON.stringify(sent).slice(0, 200));
    if (names(sb) !== 'Limes,Salt,Mint,Rice,Yuzu,Dough,House sauce,Zest' || get(sb, 'Zest').id !== zest || get(sb, 'Limes').was.join() !== 'Lime') bad('the list put back', JSON.stringify(lib(sb).items.map(i => [i.name, i.was])));
    if (!/version 7 The list now Restored the list of/.test(h()) || !/version 4 Same as the list now/.test(h())) bad('History after a restore', h());
    // A list from before ids: the items that are still there keep theirs.
    const log = sb.hqState().libraryLog, was = log.find(g => g.version === 4);
    was.itemsBefore.forEach(i => { delete i.id; delete i.was; });
    const id = get(sb, 'Salt').id;
    await o.press('id', 'lib-list-btn'); await o.press('data-libsel', id); o.type('data-pk', 'pack', 'TUB'); await o.press('id', 'pn-save');
    // Twenty at a time.
    for (let n = 0; n < 20; n++) other(sb, l => { l[1].notes = 'n' + n; });
    await o.press('id', 'lib-history');
    if ((o.html('lib-body').match(/class="vrow"/g) || []).length !== 20 || /version 8 /.test(h())) bad('not the last twenty', h().slice(0, 200));
    await o.press('id', 'hs-more');
    if ((o.html('lib-body').match(/class="vrow"/g) || []).length !== 25 || o.find('id', 'hs-more')) bad('Show older saves', String((o.html('lib-body').match(/class="vrow"/g) || []).length));
    if (get(sb, 'Salt').id !== id) bad('an item changed its id');
  },

  async list(src, bad) {
    const sb = world(), o = await open(src, sb);
    if (!/Every main vendor \(8\)/.test(o.text('lib-filters')) || !/Sysco \(4\)/.test(o.text('lib-filters')) || !/B&T \(1\)/.test(o.text('lib-filters'))) bad('the vendor filter\'s counts', o.text('lib-filters'));
    await o.set('id', 'lib-sort', 'vendor');
    if (shown(o) !== 'Salt,Lime,Mint,Rice,Yuzu,Dough,House sauce,Zest') bad('by main vendor', shown(o));
    await o.set('id', 'lib-sort', '');
    if (shown(o) !== 'Lime,Salt,Mint,Rice,Yuzu,Dough,House sauce,Zest') bad('the library\'s own order', shown(o));
    // Fairfax gets everything but Lime: Lime is at one store only.
    const at = sb.stores.get('rpnew').tables, rpr = sb.stores.get('rpr').tables;
    at.items = clone(rpr.items).filter(i => i.name !== 'Lime'); at.vendors = clone(rpr.vendors); at.areas = clone(rpr.areas);
    await o.T.load(); await o.idle();
    if (!/At one store only · 1/.test(o.text('lib-filters'))) bad('"At one store only" isn\'t offered', o.text('lib-filters'));
    await o.press('data-libfilter', 'lonely');
    if (shown(o) !== 'Lime') bad('"At one store only"', shown(o));
    at.items.push(Object.assign(clone(rpr.items[0]), { id: 'ITEM-0099' }));
    await o.T.load(); await o.idle();
    if (!/At one store only · 0/.test(o.text('lib-filters'))) bad('the filter in use disappeared', o.text('lib-filters'));
    await o.press('data-libfilter', 'lonely');
    if (/At one store only/.test(o.text('lib-filters'))) bad('"At one store only" with nothing in it', o.text('lib-filters'));
    if (shown(o).split(',').length !== 8) bad('the filter doesn\'t turn off', shown(o));
  },

  async bulk(src, bad) {
    const sb = world(), o = await open(src, sb);
    for (const k of ['Lime', 'Salt', 'Mint']) await tick(o, sb, k);
    await o.press('id', 'lib-bulk-edit');
    if (!/Edit 3 ticked items/.test(o.text('lib-panel')) || !o.find('id', 'bk-save').disabled) bad('the form', o.text('lib-panel'));
    await o.set('data-bulk', 'vendor', 'B&T');
    let w = o.text('bk-what');
    if (!/Lime : main vendor Sysco → B&T; backup vendors B&T → none/.test(w) || !/Mint : main vendor Sysco → B&T/.test(w) || !/1 other has that already/.test(w)) bad('what changes isn\'t named', w);
    await o.set('data-bulk', 'add', 'Sysco'); o.type('data-bulk', 'pack', ' TUB ');
    await o.press('id', 'bk-save');
    const L = lib(sb).items;
    if (o.sent.length !== 1 || L.slice(0, 3).some(i => i.vendor !== 'B&T' || i.backups.join() !== 'Sysco' || i.pack !== 'TUB') || L[3].vendor !== 'Sysco' || L[3].pack !== '50 LB') bad('one save, the ticked items only', JSON.stringify(L.slice(0, 4)));
    if (o.sent[0].p_libraries[0].label !== 'Edited 3 items: main vendor B&T, added backup Sysco, pack TUB') bad('its label', o.sent[0].p_libraries[0].label);
    await o.press('id', 'lib-bulk-edit'); await o.set('data-bulk', 'drop', 'Sysco');
    await tick(o, sb, 'Mint', false);
    if (!/Edit 2 ticked items/.test(o.text('lib-panel'))) bad('the form doesn\'t follow the ticks', o.text('lib-panel'));
    await o.press('id', 'bk-save');
    if (get(sb, 'Lime').backups.length || get(sb, 'Mint').backups.join() !== 'Sysco' || get(sb, 'Lime').vendor !== 'B&T') bad('dropping a backup', JSON.stringify(lib(sb).items.slice(0, 3)));
  },

  async order(src, bad) {
    const sb = world(), o = await open(src, sb);
    await o.set('id', 'lib-sort', 'name'); await tick(o, sb, 'Mint'); await tick(o, sb, 'Rice');
    await o.press('id', 'lib-order');
    if (shown(o) !== 'Lime,Salt,Mint,Rice,Yuzu,Dough,House sauce,Zest' || !o.find('id', 'or-save').disabled) bad('opens in the library\'s own order', shown(o));
    const go = async (how, want) => { await o.press('data-libmove', how); if (shown(o) !== want) bad(how, shown(o)); };
    await go('up', 'Lime,Mint,Rice,Salt,Yuzu,Dough,House sauce,Zest');
    await go('down', 'Lime,Salt,Mint,Rice,Yuzu,Dough,House sauce,Zest');
    if (!o.find('id', 'or-save').disabled) bad('back where it was, and Save is on');
    await go('end', 'Lime,Salt,Yuzu,Dough,House sauce,Zest,Mint,Rice');
    await go('down', 'Lime,Salt,Yuzu,Dough,House sauce,Zest,Mint,Rice');
    await go('top', 'Mint,Rice,Lime,Salt,Yuzu,Dough,House sauce,Zest');
    if (o.sent.length) bad('it saved before Save the order');
    await o.press('id', 'or-save');
    if (o.sent.length !== 1 || names(sb) !== 'Mint,Rice,Lime,Salt,Yuzu,Dough,House sauce,Zest' || o.sent[0].p_libraries[0].label !== 'New order') bad('Save the order', names(sb));
    await o.press('id', 'lib-history');
    if (!/New order In a new order\./.test(o.text('lib-body'))) bad('History names a new order', o.text('lib-body'));
  },

  async csv(src, bad) {
    const sb = world(), o = await open(src, sb), CE = o.window.CatalogEdit;
    const nasty = [{ name: 'Jalapeño, "hot"', pack: '=1+1', vendor: 'Cano’s; Sons', backups: ['A;B', 'B&T'], notes: 'one\ntwo' }, { name: '\'=x', pack: '-', vendor: '@home', backups: [], notes: '' },
                   { name: '1/2', pack: '\'tis', vendor: 'Sysco', backups: [], notes: '' }];
    other(sb, l => l.slice(0, 5).concat(nasty)); await o.T.load(); await o.idle();
    await o.press('id', 'lib-csv-out');
    const file = o.file, lines = file.split('\r\n');
    if (o.download !== 'roll-play-boh-library.csv' || file.charCodeAt(0) !== 0xFEFF || lines[0].slice(1) !== 'Item,Pack,Main vendor,Backup vendors,Notes' || lines[1] !== 'Lime,CS,Sysco,B&T,') bad('the file', o.download + ' ' + lines.slice(0, 2).join(' / '));
    if (!/^"Jalapeño, ""hot""",'=1\+1,Cano’s; Sons,A;B; B&T,"one\ntwo"$/.test(lines[6])) bad('a cell Excel would take for a formula, quotes, commas, line breaks', lines[6]);
    const load = async (text, name) => { const t = o.find('id', 'lib-csv-file'); t.files = [{ name: name || 'x.csv', arrayBuffer: async () => (typeof text === 'string' ? new TextEncoder().encode(text) : text) }]; o.on.change({ target: t }); await o.idle(); };
    await load(file);
    if (!/8 lines are the same as in the library/.test(o.text('lib-body')) || !o.find('id', 'csv-save').disabled) bad('read back, it isn\'t the same', o.text('lib-body'));
    // The accents of Excel's plain CSV, another column order, no Notes column.
    await load(Buffer.from('Pack,Item,Main vendor,Backup vendors\r\nBOX,lime,Sysco,B&T;Sysco\r\nCS,Pi\xf1a,Sysco,\r\nCS,Salt,,\r\n,,B&T,\r\nCS,Basil,Zed Farm,\r\nCS,Pi\xf1a,B&T,\r\n', 'latin1'), 'mine.csv');
    const t = o.text('lib-body');
    if (o.sent.length || !/What mine\.csv changes/.test(t) || !/Changed \(1\) lime : name Lime → lime; pack CS → BOX/.test(t) || !/New \(2\) Piña CS · Sysco Basil CS · Zed Farm/.test(t)) bad('the preview', t);
    if (!/Lines left out \(3\)/.test(t) || !/Row 4, Salt : "Salt" has no main vendor/.test(t) || !/Row 5: it has no item name/.test(t) || !/Row 7, Piña : the file has this item twice/.test(t)) bad('the lines left out, with why', t);
    if (!/HQ doesn't know yet: Zed Farm\./.test(t)) bad('a vendor HQ doesn\'t know', t);
    await o.press('id', 'csv-save');
    if (o.sent.length !== 1 || lib(sb).items.length !== 10 || names(sb).slice(-10) !== 'Piña,Basil' || get(sb, 'lime').pack !== 'BOX' || get(sb, 'lime').backups.join() !== 'B&T' || get(sb, 'Salt').vendor !== 'B&T') bad('the save', names(sb) + JSON.stringify(lib(sb).items[0]));
    if (o.sent[0].p_libraries[0].label !== 'From a CSV file: 2 added, 1 changed' || !o.html('lib-list')) bad('its label, then the list', o.sent[0].p_libraries[0].label);
    // An item's older name, and a file of something else.
    await o.press('data-libsel', get(sb, 'Mint').id); o.type('data-pk', 'name', 'Mint leaves'); await o.press('id', 'pn-save');
    await load('Item,Main vendor\nMint,Sysco\n');
    if (!/the library calls it "Mint leaves" now/.test(o.text('lib-body'))) bad('an item under its older name', o.text('lib-body'));
    // Empty lines count, as in Excel; a line break inside a cell doesn't.
    await load('\n\nItem,Pack,Main vendor,Backup vendors\n\nRice,"50\nLB",SYSCO,\n,X,,\nBasil,BOX,zed farm,b&t; sysco\nOkra,,ZED FARM,\n\n');
    const v = o.text('lib-body');
    if (!/\(1\) Row 6: it has no item name/.test(v)) bad('the row isn\'t the one Excel shows', v);
    if (/SYSCO|b&t|sysco/.test(v) || !/Basil : pack CS → BOX; backup vendors none → B&T; Sysco/.test(v) || !/New \(1\) Okra Zed Farm/.test(v)) bad('a vendor in other capitals becomes another one', v);
    await o.press('id', 'csv-save');
    if (get(sb, 'Rice').vendor !== 'Sysco' || get(sb, 'Okra').vendor !== 'Zed Farm') bad('saved in other capitals', JSON.stringify([get(sb, 'Rice'), get(sb, 'Okra')]));
    for (const x of ['Name;Price\nMint;3\n', 'Item;Pack\nMint;3\n', 'Item\tPack\nMint\t3\n', Buffer.from('\ufeffItem\tPack\nMint\t3\n', 'utf16le')]) {
      await load(x);
      if (!/can't find an "Item" column.*CSV UTF-8 \(Comma delimited\)/.test(o.text('lib-status')) || o.T.S.libMode) bad('a file it can\'t read', o.text('lib-status'));
    }
    await load(' \n');
    if (!/This file is empty/.test(o.text('lib-status'))) bad('an empty file', o.text('lib-status'));
    if (CE.libraryFromCsv('Item\nMint leaves\n', lib(sb).items).items[2].pack !== 'EA') bad('a column the file doesn\'t have changes something');
  },

  async start(src, bad) {
    const sb = world();
    sb.hqState().libraries.delete(KEY);
    Object.assign(sb.stores.get('rpr').tables.items[1], { active: false });
    const o = await open(src, sb);
    const from = () => o.html('lib-body').match(/<select id="lib-from">(.*?)<\/select>/)[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    let f = from();
    if (f !== 'Roll Play Rosslyn BOH (3 items)') bad('only this side\'s stores, with the count that comes in', f);
    if (!/Show other stores \(1\)/.test(o.text('lib-body'))) bad('the others behind a tick', o.text('lib-body'));
    await o.set('id', 'lib-from-all', true); f = from();
    if (!/^Roll Play Rosslyn BOH \(3 items\) Roll Play Rosslyn BOH \(TEST\) \(5 items\)$/.test(f)) bad('the others, after them', f);
    o.find('id', 'lib-from').value = 'rpr'; await o.press('id', 'lib-load');
    if (!/^3 items from Roll Play Rosslyn BOH, not saved yet/.test(o.text('lib-body'))) bad('what is loaded', o.text('lib-body'));
    await o.press('id', 'seed-save');
    if (names(sb) !== 'Lime,Mint,Rice' || shown(o) !== 'Lime,Mint,Rice') bad('saved as the library', names(sb));
  },

  async v45(src, bad) {
    const sb = world(), o = await open(src, sb, { v45: true });
    if (o.find('id', 'lib-history')) bad('History is offered on a database without it');
    await o.press('id', 'pn-next'); o.type('data-pk', 'name', 'Sea salt'); await o.press('id', 'pn-save');
    if (title(o) !== 'Sea salt' || !get(sb, 'Sea salt') || o.sent[0].p_libraries[0].items.some(i => i.id || i.was)) bad('a rename without ids', title(o));
    await o.set('data-libtick', 'lime', true); await o.press('id', 'lib-order'); await o.press('data-libmove', 'down'); await o.press('id', 'or-save');
    if (!/^Sea salt,Lime/.test(names(sb))) bad('the order without ids', names(sb));
    await o.press('id', 'lib-rm-ticked');
    if (get(sb, 'Lime') || /History/.test(o.asks.join())) bad('the removal speaks of a History that isn\'t there', o.asks.join());
  }
};

const CEF = 'template/editor/catalogEdit.js';
const CONTROLS = [
  { name: 'Next by the library\'s order', on: 'panel', find: "const shown = libShown(items), i = libIndex(shown", replace: "const shown = items, i = libIndex(shown" },
  { name: 'Cancel opens another item', on: 'panel', find: "openItem(S.libSel === NEW ? null : S.libSel)", replace: "openItem(null)" },
  { name: 'Remove beside Save', on: 'panel', find: "'<div class=\"danger-zone\">' + btn('pn-remove'", replace: "'<div>' + btn('pn-remove'" },
  { name: 'the buttons don\'t ask', on: 'unsaved', find: "      if (leavesList(t) && unsaved() && !(await letGo())) return;\n", replace: "" },
  { name: 'Sign out doesn\'t ask', on: 'unsaved', find: "if (await letGo()) signOut();", replace: "signOut();" },
  { name: 'another concept doesn\'t ask', on: 'unsaved', find: "if (!(await letGo())) return; }\n        S.lib", replace: "}\n        S.lib" },
  { name: 'the tab closes', on: 'unsaved', find: "if (unsaved()) { e.preventDefault(); return ''; }", replace: "" },
  { name: 'Save goes on when refused', on: 'unsaved', find: "if (how === 'save') return u.save();", replace: "if (how === 'save') { await u.save(); return true; }" },
  { name: 'Discard keeps it', on: 'unsaved', find: "if (how === 'discard') { dropUnsaved(); renderAll(); }", replace: "" },
  { name: 'typing dropped at a CONFLICT', on: 'two', find: "      if (!S.panel) return;\n", replace: "      if (S.panel) openItem(S.libSel);\n      return;\n" },
  { name: 'their value isn\'t taken in', on: 'two', find: "if (eq(p[f], was[f])) p[f] = JSON.parse(JSON.stringify(now[f]));", replace: "if (eq(p[f], was[f])) ;" },
  { name: 'their value isn\'t named', on: 'two', find: "if (both.length) S.panelNote", replace: "if (false) S.panelNote" },
  { name: 'a new item saved twice', on: 'two', find: "p.vendor) { openItem(keyOf(twin)); return; }", replace: "false) { return; }" },
  { name: 'the next person is asked', on: 'two', find: "{ dropUnsaved(); location.reload();", replace: "{ location.reload();" },
  { name: 'an old order over new items', on: 'two', find: "return out.concat(Array.from(left));", replace: "return out;" },
  { name: 'a saved rename reads as typed', on: 'two', find: "p.id = now.id; p.was = now.was;", replace: "" },
  { name: 'the press is lost while a save is out', on: 'out', find: "if (libOut) return libOut;", replace: "if (libOut) return false;" },
  { name: 'it goes on when that save is refused', on: 'out', find: "if (libOut) return libOut;", replace: "if (libOut) return libOut.then(() => true);" },
  { name: 'another save is out, and nothing said', on: 'out', find: "if (S.busy) ({ vendors: VN, ltos: LT }[S.view] || { status: libStatus }).status('bad', 'HQ is still", replace: "if (false) libStatus('bad', 'HQ is still" },
  { name: 'Next worked out after the save', on: 'next', find: "        if (to) { openItem(keyOf(to));", replace: "        const to = beside(libItems(S.lib))[t.id.slice(3)];\n        if (to) { openItem(keyOf(to));" },
  { name: 'the place of an item saved out of the list', on: 'next', find: "const at = S.libAt.view === view ? S.libAt.i : 0;", replace: "const at = i < 0 ? 0 : i;" },
  { name: 'that place in another filter', on: 'next', find: "const at = S.libAt.view === view ? S.libAt.i : 0;", replace: "const at = S.libAt.i || 0;" },
  { name: 'a tick goes by the name', on: 'ticks', find: "    const keyOf = it => it.id || lc(it.name);", replace: "    const keyOf = it => lc(it.name);" },
  { name: 'a setup\'s items go by the name', on: 'ticks', find: "S.setupOnly.indexOf(keyOf(it)) >= 0) : items;", replace: "(S.names = S.names || items.filter(x => S.setupOnly.indexOf(keyOf(x)) >= 0).map(x => x.name)).indexOf(it.name) >= 0) : items;" },
  { name: 'ticked and not shown, not said', on: 'ticks', find: "return n ? ', ' + n + ' not shown' : '';", replace: "return '';" },
  { name: 'History over an old list', on: 'history', find: "          await load();\n          if (S.hist !== h", replace: "          if (S.hist !== h" },
  { name: 'History read once', on: 'history', find: "S.hist.saves[0].version !== libraryOf(S.lib).version) {", replace: "false) {" },
  { name: 'Restore without asking', on: 'history', find: "(h.back === x.id && !same ? ", replace: "(false ? " },
  { name: 'a rename is one gone and one new', on: 'history', file: CEF, find: "(o, r) => !!o.id && o.id === r.id, (o, r) => low(o.name) === low(r.name), (o, r) => had(r, o.name) || had(o, r.name)", replace: "(o, r) => low(o.name) === low(r.name)" },
  { name: 'the page\'s ids aren\'t sent', on: 'history', find: "delete row.was; return row;", replace: "delete row.was; delete row.id; return row;" },
  { name: '"At one store only" at 0', on: 'list', find: "(alone || S.libFilter === 'lonely' ?", replace: "(true ?" },
  { name: 'the filter in use disappears', on: 'list', find: "(alone || S.libFilter === 'lonely' ?", replace: "(alone ?" },
  { name: 'a bulk edit of every item', on: 'bulk', find: "(!S.libTick[keyOf(it)] ? it :", replace: "(false ? it :" },
  { name: 'the empty pack is written', on: 'bulk', find: "pack: b.pack.trim() || it.pack,", replace: "pack: b.pack.trim()," },
  { name: 'each move saves the sort', on: 'order', find: "S.order = libItems(S.lib).map(keyOf);", replace: "S.order = libShown(libItems(S.lib)).map(keyOf);" },
  { name: 'moved up past each other', on: 'order', find: "if (on(l[i]) && !on(l[i - 1]))", replace: "if (on(l[i]))" },
  { name: 'a formula in the file', on: 'csv', file: CEF, find: "/^'*[=+\\-@]/.test(v) ? \"'\" + v : v", replace: "v" },
  { name: 'the apostrophe stays', on: 'csv', file: CEF, find: ".replace(/^'(?='*[=+\\-@])/, '')", replace: "" },
  { name: 'a ; in a name splits it', on: 'csv', file: CEF, find: "!(have && cell(3) === backupText(have))", replace: "true" },
  { name: 'a missing column empties', on: 'csv', file: CEF, find: "if (cell(1) !== null) next.pack = cell(1);", replace: "next.pack = cell(1) || '';" },
  { name: 'Excel\'s own letters', on: 'csv', find: "{ fatal: true }", replace: "{}" },
  { name: 'an older name added again', on: 'csv', file: CEF, find: "      if (now) return no(", replace: "      if (false) return no(" },
  { name: 'empty lines not counted', on: 'csv', file: CEF, find: "parseCsv(text, true)", replace: "parseCsv(text)" },
  { name: 'a vendor as the file spells it', on: 'csv', file: CEF, find: "next.vendor = spell(cell(2));", replace: "next.vendor = cell(2);" },
  { name: 'a backup as the file spells it', on: 'csv', file: CEF, find: ".split(';').map(spell);", replace: ".split(';');" },
  { name: 'every store at once', on: 'start', find: "all.filter(x => x.own || S.startAll)", replace: "all" },
  { name: 'the count of all its items', on: 'start', find: "return CE.librarySeed(st.tables).items.length;", replace: "return st.tables.items.length;" },
  { name: 'History on an older database', on: 'v45', find: "(lib.version && hasLog() ?", replace: "(lib.version ?" }
];

if (require.main === module) gate('hq_library', SCENARIOS, CONTROLS, 'the item panel; what isn\'t saved; two people and lost answers; leaving while a save is out; Next after a save; ticks by item; History and Restore; sort and filters; ticked items; the order; CSV out and in; Start from; a database without v46');
