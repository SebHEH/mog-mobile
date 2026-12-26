'use strict';
// GATE: Manage → Items and HQ sign-in UI fixes (2026-12-21, from the
// mockups and review). The pages' real code (sliced from
// template/editor/Items.html and template/hq/index.html) with the DOM as
// plain objects. Checks:
//   - delete: Delete item… is not in the panel's footer row (Cancel and Save
//     changes stay, Add another when adding); it sits in its own section
//     below the footer, with the item's name, only when editing; its button
//     keeps id pn-delete, the panel's click on it still calls del(), and del()
//     still asks "Delete this item?"
//   - clear: an empty filtered list offers Clear filters / Quitar filtros;
//     tapping it (through the page's own click wiring) puts the search,
//     the pills, the vendor and the area back to the page's opening view;
//     no button with no items, or when nothing is filtered
//   - counts: each pill's number on a small fixture, with no filter, a
//     vendor filter and a search typed (redrawn while typing); every pill's
//     number is the rows it shows
//   - before: while a par is being changed (or how it works, or the main
//     vendor) the panel shows the par and each day's amount before and
//     after, by the order math's own rounding; what differs is marked, and
//     a par that changes no amount says so; nothing to compare (nothing
//     changed, no par before, a new item): the line as always (2026-12-26)
//   - banner: "Showing inactive items…" (EN and ES) above the list on
//     Inactive only
//   - pass: HQ's passphrase Show/Hide button flips the input type (both
//     boxes), aria-pressed and aria-label; it never submits the form; the
//     sign-in screen hides the passphrase again; "Forgot it? Ask an HQ
//     admin." under the form, hidden when using an invite, naming nobody
//   - width: HQ keeps a phone's width (audit #141, measured in a browser at
//     320 to 414 px): a table's box holds its hidden headings, and a card's
//     tag wraps
// Each has a planted-defect control.
//
// Run bare: node tests/items_hq_ui.test.js
// A passing run ends with "items_hq_ui: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices, sliceConst } = require('./slice_js.js');

const SRC = file => F.source(null, file);
const ITEMS = 'template/editor/Items.html';
const HQ = 'template/hq/index.html';
const MATH = slices(SRC('apps-script/OrderMath.gs'), ['computeSuggestedQty_']);
const ITEM_FNS = ['T', 'esc', 'plural', 'icon', 'lc', 'byId', 'onVendor', 'backupsOf', 'needsSetup', 'review', 'hasReview',
  'inView', 'inViewAs', 'sortKeyOf', 'visible', 'listed', 'countView', 'clearFilters', 'chipsHtml', 'renderToolbar', 'renderHead',
  'parCell', 'rowHtml', 'renderTable', 'selectedIds', 'renderBulk', 'shortDate', 'renderLto', 'draftFrom', 'emptyDraft', 'markDirty',
  'refreshMissing', 'ltoCallout', 'dayMult', 'fullPar', 'parChange', 'parPreview', 'reviewCallout', 'vendorsBlock', 'renderPanel', 'refreshPreview', 'renderPanelKeep', 'render', 'wire'];
const PAGE_IDS = ['it-ltos', 'it-toolbar', 'it-viewnote', 'it-thead', 'it-tbody', 'it-foot', 'it-bulk', 'it-panel', 'it-add-btn', 'it-chips'];
const DEFAULT_KEYS = ['q', 'view', 'vendor', 'onOff', 'area'];

function element(id) {
  return { id, innerHTML: '', textContent: '', hidden: false, type: '', attrs: {}, listeners: {},
           addEventListener(t, f) { this.listeners[t] = f; }, setAttribute(k, v) { this.attrs[k] = String(v); },
           getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, querySelectorAll() { return []; }, focus() {} };
}

// The Items page's script in its own context, the page's elements as plain objects.
function loadItems(src, es) {
  const els = {};
  PAGE_IDS.forEach(id => { els[id] = element(id); });
  const document = { activeElement: null, getElementById: id => els[id] || null, addEventListener() {}, querySelector: () => null };
  const ctx = { console, JSON, document, window: {}, calls: [] };
  vm.createContext(ctx);
  vm.runInContext('var ES = ' + !!es + ';\n' + ['DAYS', 'ICON', 'VIEWS', 'S'].map(n => sliceConst(src, n)).join('\n') +
    '\nfunction mgeSetLeaveGuard_() {}\n' + MATH + '\nfunction openAdd() {}' +
    '\nfunction del() { calls.push("del"); }\n' + slices(src, ITEM_FNS), ctx, { filename: ITEMS });
  const it = (id, name, vendor, extra) => Object.assign({ id, name, pack: 'CS', vendor, eligibleVendors: vendor ? [vendor] : [],
    storageArea: 'Walk-in', hasArea: true, par: 2, useMult: true, active: true }, extra || {});
  Object.assign(ctx.S, {
    items: [
      it('ITEM-0001', 'Lime', 'Sysco'),
      it('ITEM-0002', 'Tape', '', { pack: 'EA' }),                                          // needs setup: no vendor
      it('ITEM-0003', 'Brisket', 'Sysco', { par: '' }),                                     // needs setup: no par
      it('ITEM-0004', 'Nori', 'Amazon', { active: false, storageArea: '', hasArea: false }),
      it('ITEM-0005', 'Ice', 'Sysco', { active: false }),
      it('ITEM-0006', 'Oxtail', 'Amazon', { storageArea: 'Freezer' }),                      // par review
      it('ITEM-0007', 'Tofu', 'Sysco'),                                                     // flagged, but its par changed this week
      it('ITEM-0008', 'Mint & <Basil>', 'Amazon', { eligibleVendors: ['Amazon', 'Sysco'] }) // on Sysco's list as a backup
    ],
    vendors: ['Amazon', 'Sysco'], areas: ['Walk-in', 'Freezer'], mults: { Sysco: [1, 0, 0, 0, 0, 0, 0], Amazon: [0, 1, 0, 0, 0, 0, 0] },
    flags: { 'ITEM-0006': { timesOrdered: 5, flag: 'short', par: 4, avgOnHand: 1, emptyCount: 3, overCount: 0 },
             'ITEM-0007': { timesOrdered: 5, flag: 'short', par: 2, avgOnHand: 0, emptyCount: 4, overCount: 0 },
             'ITEM-0001': { timesOrdered: 2, flag: 'over', par: 2, avgOnHand: 5, emptyCount: 0, overCount: 2 } },
    minOrders: 3, adjusted: { 'ITEM-0007': true }, newIds: {}, loaded: true
  });
  return { ctx, els, S: ctx.S };
}

// One element's outer HTML, from its opening tag to its matching </div>.
function block(html, open) {
  const at = html.indexOf(open);
  if (at < 0) return null;
  const re = /<div\b|<\/div>/g;
  re.lastIndex = at;
  let depth = 0, m;
  while ((m = re.exec(html))) {
    depth += m[0] === '</div>' ? -1 : 1;
    if (!depth) return { at, end: m.index + 6, html: html.slice(at, m.index + 6) };
  }
  return null;
}
const chips = html => {
  const out = {};
  const re = /data-view="(\w+)" aria-pressed="(true|false)">(?:<span[^>]*><\/span>)?([^<]*?) · (\d+)<\/button>/g;
  let m;
  while ((m = re.exec(html))) out[m[1]] = Number(m[4]);
  return out;
};
const rowsShown = html => (html.match(/<tr class="[^"]*" data-id="/g) || []).length;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function problems(srcOf) {
  const out = [];
  const fail = (sc, what) => out.push('[' + sc + ']: ' + what);
  const items = srcOf(ITEMS), hq = srcOf(HQ);
  const run = (sc, f) => { try { f(); } catch (e) { fail(sc, 'threw ' + e.message); } };

  // ---- delete ----
  run('delete', () => {
    for (const es of [false, true]) {
      const P = loadItems(items, es), S = P.S, lang = es ? 'ES' : 'EN';
      S.panel = { mode: 'edit', id: 'ITEM-0008' };
      S.draft = P.ctx.draftFrom(P.ctx.byId('ITEM-0008')); S.base = JSON.stringify(S.draft);
      P.ctx.renderPanel();
      const html = P.els['it-panel'].innerHTML;
      const foot = block(html, '<div class="pn-foot"'), zone = block(html, '<div class="pn-dangerzone"');
      if (!foot) { fail('delete', lang + ' edit: no footer'); continue; }
      if (/pn-delete|pn-danger|Delete item|Eliminar artículo/.test(foot.html)) fail('delete', lang + ' edit: Delete item is in the footer row');
      if (foot.html.indexOf('id="pn-cancel"') < 0 || foot.html.indexOf('id="pn-save"') < 0) fail('delete', lang + ' edit: the footer lost Cancel or Save changes');
      if (foot.html.indexOf(es ? 'Guardar cambios' : 'Save changes') < 0) fail('delete', lang + ' edit: no "Save changes" in the footer');
      if (!zone) { fail('delete', lang + ' edit: no section of its own for Delete item'); continue; }
      if (zone.at < foot.end) fail('delete', lang + ' edit: the Delete section is not below the footer');
      if ((html.match(/id="pn-delete"/g) || []).length !== 1 || zone.html.indexOf('id="pn-delete"') < 0) fail('delete', lang + ' edit: pn-delete is not once, in its section');
      const text = es ? 'Quita <b>Mint &amp; &lt;Basil&gt;</b> de todas las listas y del catálogo. Puedes deshacerlo en Cambios.'
                      : 'Takes <b>Mint &amp; &lt;Basil&gt;</b> off every list and out of the catalog. Undo is in Changes.';
      if (zone.html.indexOf('<p>' + text + '</p>') < 0) fail('delete', lang + ' edit: the section does not say ' + text);
      if (zone.html.indexOf('>' + (es ? 'Eliminar artículo…' : 'Delete item…') + '</button>') < 0) fail('delete', lang + ' edit: no Delete item… button');

      S.panel = { mode: 'add' };
      S.draft = P.ctx.emptyDraft(); S.base = JSON.stringify(S.draft);
      P.ctx.renderPanel();
      const add = P.els['it-panel'].innerHTML, addFoot = block(add, '<div class="pn-foot"');
      if (/pn-delete|pn-dangerzone/.test(add)) fail('delete', lang + ' add: a Delete section when adding');
      if (!addFoot || ['id="pn-another"', 'id="pn-cancel"', 'id="pn-save"'].some(x => addFoot.html.indexOf(x) < 0)) fail('delete', lang + ' add: the footer lost Add another, Cancel or Add item');
    }
    // The click on it still deletes, through the page's own wiring.
    const P = loadItems(items, false);
    P.ctx.wire();
    P.S.panel = { mode: 'edit', id: 'ITEM-0001' }; P.S.busy = false;
    P.els['it-panel'].listeners.click({ target: { closest: sel => (sel === 'button' ? { id: 'pn-delete', getAttribute: () => null } : null) } });
    if (P.ctx.calls.join() !== 'del') fail('delete', 'pn-delete no longer calls del(): ' + P.ctx.calls.join());
    if (items.indexOf("title: { en: 'Delete this item?', es: '¿Eliminar este artículo?' },") < 0) fail('delete', 'del() no longer asks "Delete this item?"');
  });

  // ---- clear ----
  run('clear', () => {
    const P = loadItems(items, false), S = P.S;
    const opening = {};
    DEFAULT_KEYS.forEach(k => { opening[k] = S[k]; });
    P.ctx.wire();
    Object.assign(S, { q: 'zzz', view: 'inactive', vendor: 'Sysco', onOff: 'off', area: 'Freezer' });
    P.ctx.render();
    const tb = P.els['it-tbody'].innerHTML;
    if (tb.indexOf('No items match these filters.') < 0) fail('clear', 'the fixture should show no rows: ' + tb.slice(0, 120));
    const btn = /<button([^>]*)>Clear filters<\/button>/.exec(tb);
    if (!btn) { fail('clear', 'no Clear filters button on an empty filtered list'); return; }
    const target = { closest: sel => { const m = /^button\[([\w-]+)\]$/.exec(sel); return m && btn[1].indexOf(m[1] + '=') >= 0 ? target : null; } };
    P.els['it-tbody'].listeners.click({ target });
    const now = {};
    DEFAULT_KEYS.forEach(k => { now[k] = S[k]; });
    if (!same(now, opening)) fail('clear', 'Clear filters left ' + JSON.stringify(now) + ', the opening view is ' + JSON.stringify(opening));
    if (rowsShown(P.els['it-tbody'].innerHTML) !== 6) fail('clear', 'after Clear filters the list shows ' + rowsShown(P.els['it-tbody'].innerHTML) + ' rows, not the 6 active');
    const bar = P.els['it-toolbar'].innerHTML;
    if (!/id="it-q"[^>]* value=""/.test(bar) || !/data-view="active" aria-pressed="true"/.test(bar)) fail('clear', 'the search box or the pills were not redrawn');

    // No button when there's nothing to clear.
    const Q = loadItems(items, false);
    Q.S.items = Q.S.items.filter(x => !x.active);
    Q.ctx.renderTable();
    if (/Clear filters/.test(Q.els['it-tbody'].innerHTML)) fail('clear', 'Clear filters on the opening view, which it can\'t change');
    Q.S.items = []; Q.S.q = 'x';
    Q.ctx.renderTable();
    if (/Clear filters/.test(Q.els['it-tbody'].innerHTML)) fail('clear', 'Clear filters with no items at all');
    const E = loadItems(items, true);
    E.S.q = 'zzz';
    E.ctx.renderTable();
    if (E.els['it-tbody'].innerHTML.indexOf('>Quitar filtros</button>') < 0) fail('clear', 'no "Quitar filtros" in Spanish');
  });

  // ---- counts ----
  run('counts', () => {
    const P = loadItems(items, false), S = P.S;
    const cases = [
      ['no filter', {}, { active: 6, setup: 2, review: 1, inactive: 2 }],
      ['Sysco\'s list', { vendor: 'Sysco', onOff: 'on' }, { active: 4, setup: 1, review: 0, inactive: 1 }],
      ['not on Sysco\'s list', { vendor: 'Sysco', onOff: 'off' }, { active: 2, setup: 1, review: 1, inactive: 1 }],
      ['the Freezer', { area: 'Freezer' }, { active: 1, setup: 0, review: 1, inactive: 0 }]
    ];
    for (const [name, filters, want] of cases) {
      Object.assign(S, { q: '', view: 'active', vendor: '', onOff: 'on', area: '' }, filters);
      P.ctx.renderToolbar();
      const got = chips(P.els['it-toolbar'].innerHTML);
      if (!same(got, want)) fail('counts', name + ': the pills say ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
      for (const v of Object.keys(got)) {
        S.view = v;
        P.ctx.renderTable();
        const n = rowsShown(P.els['it-tbody'].innerHTML);
        if (n !== got[v]) fail('counts', name + ': the ' + v + ' pill says ' + got[v] + ' but shows ' + n + ' rows');
      }
    }
    // Typing a search redraws the counts, through the page's own wiring.
    Object.assign(S, { q: '', view: 'active', vendor: '', onOff: 'on', area: '' });
    P.ctx.wire();
    P.ctx.render();
    P.els['it-toolbar'].listeners.input({ target: { id: 'it-q', value: 'ri' } });   // Brisket, Nori
    const typed = chips(P.els['it-chips'].innerHTML);
    if (!same(typed, { active: 1, setup: 1, review: 0, inactive: 1 })) fail('counts', 'while typing "ri" the pills say ' + JSON.stringify(typed));
  });

  // ---- before ----
  run('before', () => {
    // The table as text, a marked cell in brackets, and what is said under it.
    const read = html => {
      const t = /<table class="pn-change">(.*?)<\/table>([^<]*)/.exec(html);
      return t ? t[1].split('</tr>').slice(0, -1).map(r => r.replace(/<td class="chg">([^<]*)/g, '<td>[$1]').replace(/<\/t[dh]>/g, ' ').replace(/<[^>]*>/g, '').trim()).concat(t[2]).join(' / ') : 'none';
    };
    for (const es of [false, true]) {
      const P = loadItems(items, es), S = P.S, pn = P.els['it-panel'], line = P.els['pn-preview'] = element('pn-preview');
      const w = (en, sp) => (es ? sp : en), is = (what, got, want) => { if (got !== want) fail('before', (es ? 'ES ' : 'EN ') + what + ': ' + got + ', want ' + want); };
      S.mults = { Sysco: [1, 1, 0, 1.5, 0, 0, 0], Amazon: [0, 2, 0, 0, 1, 0, 0], 'A & <B>': [1, 0, 0, 0, 0, 0, 0] };
      P.ctx.wire();
      const open = id => { S.panel = { mode: 'edit', id }; S.draft = P.ctx.draftFrom(P.ctx.byId(id)); S.base = JSON.stringify(S.draft); P.ctx.renderPanel(); return pn.innerHTML; };
      const type = v => { pn.listeners.input({ target: { id: 'pn-par', value: v } }); return line.innerHTML; };
      const days = w('Mon Tue Thu', 'Lun Mar Jue'), amounts = (a, b, c) => '<b>' + days.split(' ').map((d, i) => d + ' ' + [a, b, c][i]).join(' · ') + '</b>';
      const head = 'Par ' + days + ' / ' + w('Before', 'Antes') + ' 2 2 2 3 / ' + w('After ', 'Después ');

      const opened = open('ITEM-0001');   // Lime, par 2, Sysco
      is('nothing changed yet', read(opened), 'none');
      if (opened.indexOf(amounts(2, 2, 3)) < 0) fail('before', 'nothing changed yet: the line is gone');
      is('par 2 to 1.5, no amount changes', read(type('1.5')), head + '[1.5] 2 2 3 / ' + w('The amounts stay the same: orders round up to whole units.',
        'Las cantidades siguen igual: los pedidos se redondean hacia arriba a unidades enteras.'));
      is('par 2 to 1', read(type('1')), head + '[1] [1] [1] [2] / ');
      is('the box empty', read(type('')), head + '– – – – / ');
      is('2.0 is 2', read(type('2.0')), 'none');
      if (line.innerHTML.indexOf(amounts(2, 2, 3)) < 0) fail('before', 'back at 2: the line is not back');
      pn.listeners.change({ target: { name: 'pn-mode', value: '0' } });
      is('Fixed amount', read(pn.innerHTML), head + '2 2 2 [2] / ');

      open('ITEM-0008');   // Mint, par 2, Amazon; Sysco as a backup
      pn.listeners.click({ target: { closest: () => ({ id: '', getAttribute: k => (k === 'data-main' ? 'Sysco' : null) }) } });
      is('another main vendor', read(pn.innerHTML), w('Par Mon Tue Thu Fri / Before 2 – 4 – 2 / After 2 [2] [2] [3] [–] / ', 'Par Lun Mar Jue Vie / Antes 2 – 4 – 2 / Después 2 [2] [2] [3] [–] / '));

      open('ITEM-0003');   // Brisket, no par yet
      is('the first par', read(type('3')) + line.innerHTML.slice(line.innerHTML.indexOf('<b>')), 'none' + amounts(3, 3, 5));
      S.panel = { mode: 'add' }; S.draft = P.ctx.emptyDraft(); S.draft.vendor = 'A & <B>'; S.base = JSON.stringify(P.ctx.emptyDraft());
      is('a new item', read(type('3')), 'none');
      if (line.innerHTML.indexOf('A &amp; &lt;B&gt;') < 0) fail('before', 'a vendor\'s name goes into the page as it is');
    }
  });

  // ---- banner ----
  run('banner', () => {
    if (!/<div id="it-toolbar"><\/div>\s*<div id="it-viewnote" class="it-note" role="status" hidden><\/div>\s*<div class="it-card">/.test(items))
      fail('banner', 'the note is not between the toolbar and the list');
    for (const es of [false, true]) {
      const P = loadItems(items, es);
      const text = es ? 'Mostrando artículos inactivos: no están en ninguna lista de conteo.' : 'Showing inactive items: they’re off every count list.';
      for (const v of ['active', 'setup', 'review', 'inactive']) {
        P.S.view = v;
        P.ctx.renderTable();
        const note = P.els['it-viewnote'], on = v === 'inactive';
        if (note.hidden === on) fail('banner', (es ? 'ES ' : 'EN ') + v + ': the note is ' + (on ? 'hidden' : 'shown'));
        if (on && note.textContent !== text) fail('banner', (es ? 'ES' : 'EN') + ' inactive: the note says ' + JSON.stringify(note.textContent));
      }
    }
  });

  // ---- pass (HQ) ----
  run('pass', () => {
    const field = block(hq, '<div class="field"><label for="si-pass"');
    if (!field) { fail('pass', 'no field for the passphrase'); return; }
    const btn = /<button([^>]*)id="si-show"([^>]*)>Show<\/button>/.exec(field.html);
    if (!/<input id="si-pass" type="password"/.test(field.html) || !btn) fail('pass', 'the passphrase box or its Show button is missing');
    else {
      const attrs = btn[1] + btn[2];
      if (attrs.indexOf('type="button"') < 0) fail('pass', 'Show would submit the form');
      if (attrs.indexOf('aria-pressed="false"') < 0 || attrs.indexOf('aria-label="Show passphrase"') < 0) fail('pass', 'Show starts without aria-pressed="false" and its label');
    }
    const forgot = /<\/form>\s*<p class="help" id="si-forgot">([^<]*)<\/p>/.exec(hq);
    if (!forgot || forgot[1] !== 'Forgot it? Ask an HQ admin.') fail('pass', 'the line under the form is ' + (forgot ? JSON.stringify(forgot[1]) : 'missing'));
    if (forgot && /Sebastian|Donny|Dan\b/.test(forgot[1])) fail('pass', 'the line under the form names a person');

    const els = {};
    const $ = id => els[id] || (els[id] = element(id));
    $('si-pass').type = 'password'; $('si-pass2').type = 'password';
    const ctx = { $, S: { invite: false }, document: { querySelectorAll: () => [] } };
    vm.createContext(ctx);
    const wiring = /\$\('si-show'\)\.onclick = [^\r\n]*;/.exec(hq);
    vm.runInContext(slices(hq, ['showPass', 'showSignin']) + '\n' + (wiring ? wiring[0] : ''), ctx, { filename: HQ });
    if (!els['si-show'].onclick) { fail('pass', 'nothing runs when Show is clicked'); return; }
    const state = () => [els['si-pass'].type, els['si-pass2'].type, els['si-show'].getAttribute('aria-pressed'), els['si-show'].getAttribute('aria-label')].join('|');
    els['si-show'].onclick();
    if (state() !== 'text|text|true|Hide passphrase') fail('pass', 'Show gave ' + state());
    els['si-show'].onclick();
    if (state() !== 'password|password|false|Show passphrase') fail('pass', 'Hide gave ' + state());
    els['si-show'].onclick();
    ctx.showSignin('');
    if (state() !== 'password|password|false|Show passphrase') fail('pass', 'the sign-in screen came back with the passphrase shown: ' + state());
    if (els['si-forgot'].hidden) fail('pass', '"Forgot it?" hidden on the sign-in');
    ctx.S.invite = true;
    ctx.showSignin('');
    if (!els['si-forgot'].hidden) fail('pass', '"Forgot it?" shown while using an invite');
  });

  // ---- width (HQ) ----
  run('width', () => {
    const css = hq.slice(hq.indexOf('<style>'), hq.indexOf('</style>')), phone = css.slice(css.indexOf('@media (max-width: 760px)'));
    if (!/\.sr \{[^}]*position: absolute;/.test(css) || !/\.scroll \{[^}]*overflow-x: auto;[^}]*position: relative;/.test(css)) fail('width', 'a hidden heading past its table\'s box widens the page');
    if (!/\.card > \.tag \{[^}]*white-space: normal;/.test(phone)) fail('width', 'a long name in a card\'s tag widens the page');
  });
  return out;
}

let failed = 0;
const main = problems(SRC);
if (main.length) {
  failed++;
  console.log(`FAIL  ${main.length} problem(s):`);
  for (const p of main.slice(0, 20)) console.log('      ' + p);
} else {
  console.log('PASS  Delete item in its own section, Clear filters, the pills\' counts, a par before and after, the inactive note, HQ\'s Show passphrase and width on a phone');
}

const CONTROLS = [
  { name: 'Delete item back in the footer row', scenario: 'delete', file: ITEMS,
    find: "        (edit ? '' : '<label class=\"pn-another\">",
    replace: "        (edit ? '<button type=\"button\" class=\"pn-danger\" id=\"pn-delete\">Delete item…</button>' : '<label class=\"pn-another\">" },
  { name: 'the Delete section shown when adding', scenario: 'delete', file: ITEMS,
    find: "      if (edit) {\n        h += '<div class=\"pn-dangerzone\"><p>'",
    replace: "      if (true) {\n        h += '<div class=\"pn-dangerzone\"><p>'" },
  { name: 'the Delete section without the item\'s name', scenario: 'delete', file: ITEMS,
    find: "'<b>' + esc(it.name) + '</b>'", replace: "'<b></b>'" },
  { name: 'Clear filters keeps the search', scenario: 'clear', file: ITEMS,
    find: "      S.q = ''; S.view = 'active'; S.vendor = ''; S.onOff = 'on'; S.area = '';",
    replace: "      S.view = 'active'; S.vendor = ''; S.onOff = 'on'; S.area = '';" },
  { name: 'Clear filters not wired', scenario: 'clear', file: ITEMS,
    find: "        if (e.target.closest('button[data-clearfilters]')) { clearFilters(); return; }\n", replace: '' },
  { name: 'Clear filters never drawn', scenario: 'clear', file: ITEMS,
    find: "          (filtered ? '<br><button", replace: "          (false ? '<br><button" },
  { name: 'the pills count without the other filters', scenario: 'counts', file: ITEMS,
    find: '      return S.items.filter(function (it) { return inViewAs(it, v); }).length;',
    replace: "      return S.items.filter(function (it) { return v === 'active' ? it.active : v === 'inactive' ? !it.active : v === 'setup' ? needsSetup(it) : hasReview(it); }).length;" },
  { name: 'the pills not redrawn while typing', scenario: 'counts', file: ITEMS,
    find: " document.getElementById('it-chips').innerHTML = chipsHtml(); }", replace: ' }' },
  { name: 'no before and after while a par is typed', scenario: 'before', file: ITEMS,
    find: "(change || '<b>' + parts.join(' · ') + '</b>')", replace: "'<b>' + parts.join(' · ') + '</b>'" },
  { name: 'the old par gone once the box is empty', scenario: 'before', file: ITEMS,
    find: "'Escribe un par para ver la cantidad de cada día de pedido.') + change;", replace: "'Escribe un par para ver la cantidad de cada día de pedido.');" },
  { name: 'the old amounts worked out from the new par', scenario: 'before', file: ITEMS,
    find: 'cols.push([day, fullPar(was, i), fullPar(d, i)]);', replace: 'cols.push([day, fullPar(d, i), fullPar(d, i)]);' },
  { name: 'the amounts not rounded up', scenario: 'before', file: ITEMS,
    find: 'computeSuggestedQty_(parseFloat(d.par), d.useMult, dayMult(d, i), 0) || 0;', replace: 'parseFloat(d.par) * (d.useMult ? dayMult(d, i) : 1);' },
  { name: 'a changed amount not marked', scenario: 'before', file: ITEMS,
    find: "(k === 2 && differs(c) ? ' class=\"chg\"' : '')", replace: "''" },
  { name: 'an empty box marked as a change', scenario: 'before', file: ITEMS,
    find: "return d.par !== '' && c[1] !== c[2];", replace: 'return c[1] !== c[2];' },
  { name: '"stay the same" said when they don\'t', scenario: 'before', file: ITEMS,
    find: ' && !cols.slice(1).some(differs)', replace: '' },
  { name: 'a day that only the old vendor delivers left out', scenario: 'before', file: ITEMS,
    find: 'if (dayMult(was, i) > 0 || dayMult(d, i) > 0)', replace: 'if (dayMult(d, i) > 0)' },
  { name: '2.0 taken for a change from 2', scenario: 'before', file: ITEMS,
    find: '(onlyPar && Number(was.par) === now)', replace: '(onlyPar && was.par === d.par)' },
  { name: 'a before and after for a first par', scenario: 'before', file: ITEMS,
    find: "if (was.par === '' || (onlyPar", replace: 'if ((onlyPar' },
  { name: 'a vendor\'s name as markup', scenario: 'before', file: ITEMS,
    find: 'v = esc(d.vendor);', replace: 'v = d.vendor;' },
  { name: 'the inactive note on every view', scenario: 'banner', file: ITEMS,
    find: "      note.hidden = S.view !== 'inactive';", replace: '      note.hidden = false;' },
  { name: 'no inactive note', scenario: 'banner', file: ITEMS,
    find: "      note.hidden = S.view !== 'inactive';", replace: '      note.hidden = true;' },
  { name: 'Show changes only the second box', scenario: 'pass', file: HQ,
    find: "      for (const id of ['si-pass', 'si-pass2']) $(id).type", replace: "      for (const id of ['si-pass2']) $(id).type" },
  { name: 'aria-pressed stuck at false', scenario: 'pass', file: HQ,
    find: "$('si-show').setAttribute('aria-pressed', String(on));", replace: "$('si-show').setAttribute('aria-pressed', 'false');" },
  { name: 'Show submits the form', scenario: 'pass', file: HQ,
    find: '<button type="button" class="btn" id="si-show"', replace: '<button class="btn" id="si-show"' },
  { name: 'the sign-in screen keeps the passphrase shown', scenario: 'pass', file: HQ,
    find: '      showPass(false);\n    }', replace: '    }' },
  { name: '"Forgot it?" shown with an invite', scenario: 'pass', file: HQ,
    find: "      $('si-forgot').hidden = S.invite;\n", replace: '' },
  { name: 'the help names a person', scenario: 'pass', file: HQ,
    find: 'Forgot it? Ask an HQ admin.', replace: 'Forgot it? Ask Sebastian.' },
  { name: 'a table\'s hidden heading widens the page (#141)', scenario: 'width', file: HQ,
    find: 'overflow-x: auto; position: relative; }', replace: 'overflow-x: auto; }' },
  { name: 'a card\'s tag never wraps', scenario: 'width', file: HQ,
    find: 'padding: 3px 8px; white-space: normal; }', replace: 'padding: 3px 8px; }' }
];
for (const c of CONTROLS) {
  let res;
  try { res = problems(f => (f === c.file ? F.plant(SRC(f), c.find, c.replace) : SRC(f))); } catch (e) {
    failed++; console.log(`FAIL  control "${c.name}" crashed instead of biting: ${e.message}`); continue;
  }
  const hits = res.filter(p => p.startsWith('[' + c.scenario + ']')).length;
  if (hits) console.log(`PASS  control "${c.name}" bites (${hits} in "${c.scenario}")`);
  else { failed++; console.log(`FAIL  control "${c.name}" did NOT bite "${c.scenario}"`); }
}
console.log(failed ? 'items_hq_ui: ' + failed + ' FAILED' : 'items_hq_ui: ALL PASS');
process.exit(failed ? 1 : 0);
