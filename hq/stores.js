// HQ → Stores (schema v26, Sheet retirement step 4; docs/MOG_SheetRetirement_Spec.md
// R5, R6). Approved mockup: the "HQ Stores mockup" canvas
// (https://claude.ai/artifact/665XFnU7VfRaKXntyXLtxu), with Sebastian's two
// changes of 2026-11-15: one manager PIN for every store, set only here; and
// the New store form takes the picked concept's colours and logo.
//
//   Stores     every store: items, recap recipients, where its PIN was set,
//              who closes its nights; Change PIN per store; the one manager
//              PIN for every store at once
//   New store  one form, one save (mog_hq_stores 'create'): the store is made
//              in Supabase with phones, Manage and the nightly close on,
//              today's cycle and no items; its web page comes with the next
//              app update (stores.json, build.py; skill mog-add-store)
//   Edit store any store (schema v40, Donny 2026-12-10): its site (the place
//              in its name), store code, time zone (schema v47), delivery
//              address and test tick, in one save (mog_hq_stores 'edit'); its
//              web address, concept and side stay; its web page and the hub
//              follow with the next app update
//   Delete     a test store only (schema v39, Sebastian 2026-12-10): a
//              preview of what it holds (mog_hq_stores 'retirePreview'), its
//              web address typed to confirm, one save ('retire'): the store
//              and every row under it go, its address is retired for good;
//              its web page goes with the next app update
//   Archive    a real store (schema v47): the same panel, its name typed
//              ('archivePreview', 'archive'): no sign-in, no close, no recap,
//              in no list of HQ's; it keeps all it has, and "Bring it back"
//              ('unarchive') makes it as it was
//
// The rules live in the SQL (mog.store_create, mog.store_set_pin,
// mog.manager_pin_set, mog.store_retire, mog.store_edit); the page only suggests a web address and a store
// code, shows the name the store will get, and checks the two PIN boxes
// agree. index.html hands create() the helpers it shares, as ltos.js gets them.
(function (root) {
  'use strict';

  // Each concept's colours on the form: line (borders), solid (filled, with
  // ink on it, 4.5:1 or better) and tint (light grounds). The brand kit's.
  const BRAND = {
    'roll-play': { line: '#2D8C6B', solid: '#1F6B51', ink: '#ffffff', tint: '#E4F7F0' },
    teasnyou:    { line: '#D1AA5D', solid: '#D1AA5D', ink: '#2D2F2D', tint: '#F8F1E5' },
    an:          { line: '#3C1124', solid: '#3C1124', ink: '#ffffff', tint: '#F7F2EB' },
    leid:        { line: '#B51579', solid: '#B51579', ink: '#ffffff', tint: '#E0F6F2' }
  };
  const LOGO = { 'roll-play': 'rp-mark.svg', teasnyou: 'tny-mark.svg', an: 'an-mark.svg', leid: 'leid-mark.svg' };
  const ORDER = ['roll-play', 'teasnyou', 'an', 'leid'];
  // The name each store's location starts with: mog.concept_name, word for
  // word (straight apostrophes, as the stores' rows have them).
  const NAMES = { 'roll-play': 'Roll Play', teasnyou: 'Teas\'n You', an: 'ĂN', leid: 'Lei\'d Poke' };
  const PREFIX = { 'roll-play': 'rp', teasnyou: 'tny', an: 'an', leid: 'leid' };
  const TZ = [['America/New_York', 'Eastern (New York)'], ['America/Chicago', 'Central (Chicago)'], ['America/Denver', 'Mountain (Denver)'],
              ['America/Phoenix', 'Arizona (Phoenix)'], ['America/Los_Angeles', 'Pacific (Los Angeles)']];
  const LOCK = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z"/><path d="M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0"/><path d="M8 11v-4a4 4 0 1 1 8 0v4"/></svg>';
  const OK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1a6b48" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5l10 -10"/></svg>';

  // ---- Pure helpers (the gate runs them as they are) ----
  const alnum = s => String(s == null ? '' : s).replace(/[^A-Za-z0-9]/g, '');
  const site = s => String(s == null ? '' : s).trim().replace(/\s+/g, ' ');
  // "Roll Play Ballston FOH", plus " (TEST)" for a test store: the name the
  // SQL gives it.
  function locationOf(f) {
    return [NAMES[f.concept] || '', site(f.site), f.side].filter(Boolean).join(' ') + (f.isTest ? ' (TEST)' : '');
  }
  // A web address to start from: the concept, the site, "f" for FOH; 20 at most.
  // Nothing until a site is typed.
  function suggestSlug(f) {
    const p = PREFIX[f.concept] || '', tail = f.side === 'FOH' ? 'f' : '', s = alnum(f.site).toLowerCase();
    return s ? p + s.slice(0, 20 - p.length - tail.length) + tail : '';
  }
  // A store code to start from: RP + the site's first three letters + B or F.
  function suggestAbbr(f) {
    const s = alnum(f.site).toUpperCase();
    return s ? ((PREFIX[f.concept] || '').toUpperCase() + s.slice(0, 3) + (f.side === 'FOH' ? 'F' : 'B')).slice(0, 10) : '';
  }
  // What the save sends (mog_hq_stores 'create').
  function createRow(f) {
    return { concept: f.concept, side: f.side, site: site(f.site), slug: String(f.slug || '').trim().toLowerCase(),
             abbr: String(f.abbr || '').trim().toUpperCase(), timeZone: f.timeZone, address: String(f.address || '').trim(),
             pin: String(f.pin || ''), gmEmail: String(f.gmEmail || '').trim(), isTest: !!f.isTest };
  }
  // What stops the Create button: an empty box, or the two PINs differing.
  function missing(f) {
    if (!BRAND[f.concept]) return 'Pick the concept.';
    if (site(f.site).length < 2) return 'Type the site.';
    if (!String(f.slug || '').trim()) return 'Type the web address.';
    if (!String(f.abbr || '').trim()) return 'Type the store code.';
    if (!/^[0-9]{4,8}$/.test(String(f.pin || ''))) return 'Type a store PIN of 4 to 8 digits.';
    if (f.pin !== f.pin2) return 'The two store PINs differ.';
    return '';
  }
  const blank = () => ({ concept: 'roll-play', side: 'BOH', site: '', slug: '', abbr: '', timeZone: 'America/New_York',
                         address: '', pin: '', pin2: '', gmEmail: '', isTest: false, slugTouched: false, abbrTouched: false });

  // ---- Edit store (schema v40) ----
  // The site inside a store's name: "Lei'd Poke Tyson BOH (TEST)" is "Tyson"
  // (the concept, the side and "(TEST)" taken off; apostrophes either way).
  function siteOf(st) {
    const plain = s => String(s || '').replace(/[’‘]/g, '\'');
    let n = String(st.location || '').replace(/\s*\(TEST\)\s*$/i, '').trim();
    const cn = NAMES[st.concept] || '';
    if (cn && plain(n).toLowerCase().indexOf(plain(cn).toLowerCase() + ' ') === 0) n = n.slice(cn.length + 1);
    if ((st.side === 'BOH' || st.side === 'FOH') && n.toUpperCase().endsWith(' ' + st.side)) n = n.slice(0, -(st.side.length + 1));
    return site(n);
  }
  // The form for one store, and what it was when opened.
  function formFrom(st) {
    return { slug: st.slug, concept: st.concept, side: st.side, site: siteOf(st), abbr: st.abbr || '',
             address: st.address || '', isTest: !!st.isTest, timeZone: st.timeZone || 'America/New_York',
             was: { location: st.location || '', site: siteOf(st), abbr: st.abbr || '', address: String(st.address || '').trim(), isTest: !!st.isTest,
                    timeZone: st.timeZone || 'America/New_York' } };
  }
  // What the save sends (mog_hq_stores 'edit'): only what this form changed.
  // A key left out keeps what the store has now, so an old form never puts
  // back someone's newer change (audit #113, schema v44). f.sent: a try whose
  // answer was lost, so what it sent may be saved: those keys go again (#116).
  function editRow(f) {
    const v = { site: site(f.site), abbr: String(f.abbr || '').trim().toUpperCase(),
                address: String(f.address || '').trim(), isTest: !!f.isTest, timeZone: f.timeZone };
    const r = { slug: f.slug };
    for (const k of Object.keys(v)) if (v[k] !== f.was[k] || (f.sent && k in f.sent)) r[k] = v[k];
    return r;
  }
  // What stops Save changes: an empty box.
  function editMissing(f) {
    if (site(f.site).length < 2) return 'Type the site.';
    if (!String(f.abbr || '').trim()) return 'Type the store code.';
    return '';
  }
  // What the save would change, in mog.store_edit's words: name, code, address, test, zone.
  function editChanges(f) {
    const r = editRow(f), out = [];
    if ('site' in r || locationOf(f) !== f.was.location) out.push('name');
    if ('abbr' in r) out.push('code');
    if ('address' in r) out.push('address');
    if ('isTest' in r) out.push('test');
    if ('timeZone' in r) out.push('zone');
    return out;
  }

  // What a test store's Delete takes, in words: mog.store_rows' counts, the
  // ones above 0, in this order. The catalog row, the cycle and the phones
  // seen are every store's and go unsaid.
  const ROW_WORDS = [['items', 'item'], ['vendors', 'vendor'], ['areas', 'storage area'], ['counts', 'count'],
    ['orderLines', 'order line'], ['nightLog', 'night-log row'], ['recipients', 'recap recipient'], ['people', 'person', 'people'],
    ['changes', 'Manage change'], ['quickEdits', 'quick edit'], ['whOrders', 'Happy Supply order'], ['ltoSent', 'LTO sent'],
    ['hqLinks', 'HQ vendor link'], ['sessions', 'sign-in'], ['alerts', 'night alert'], ['unscanned', 'weekly email'],
    ['srCodes', 'Store Reports code'], ['meUnits', 'MarginEdge link'], ['srMap', 'Store Reports link']];
  function rowsSummary(rows) {
    const r = rows || {};
    return ROW_WORDS.filter(w => Number(r[w[0]]) > 0)
      .map(w => { const n = Number(r[w[0]]); return n + ' ' + (n === 1 ? w[1] : (w[2] || w[1] + 's')); });
  }
  // The Delete button waits for the web address, the Archive button for the
  // store's name, typed as the SQL compares it.
  const same = v => String(v == null ? '' : v).trim().replace(/[’‘]/g, '\'').replace(/\s+/g, ' ').toLowerCase();
  const confirmOk = (typed, want) => !!want && same(typed) === same(want);
  const LATER = 'after the next app update: ask whoever maintains the app';
  const zoneName = z => (TZ.find(t => t[0] === z) || [z, z])[1];
  function zoneOptions(z) {
    return (TZ.some(t => t[0] === z) ? TZ : TZ.concat([[z, z]])).map(t => '<option value="' + t[0] + '"' + (t[0] === z ? ' selected' : '') + '>' + t[1] + '</option>').join('');
  }

  function create(hq) {
    const { $, esc } = hq;
    const fresh = () => ({ form: blank(), created: null, edit: null, edited: null, pinFor: null, mpOpen: false, busy: false, loading: false, msg: {},
                           delFor: null, delPreview: null, delTyped: '', deleted: null, q: '', archived: false });
    const K = fresh();
    // Sign out: no typed PIN, form or open Delete stays (audit #76).
    function clear() { Object.assign(K, fresh()); for (const v of ['stores', 'newstore', 'editstore']) $('v-' + v).innerHTML = ''; }
    const data = () => hq.S.data;
    const v47 = () => data().schema >= 47;
    const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    const items = st => (st.tables && Array.isArray(st.tables.items) ? st.tables.items.length : null);
    const status = (key, text, bad) => '<div class="status' + (bad ? ' bad' : '') + '" id="st-' + key + '-status" role="status">' + esc(text || '') + '</div>';
    const say = (key, text, bad) => { K.msg[key] = { text, bad }; const el = $('st-' + key + '-status'); if (el) { el.textContent = text; el.className = 'status' + (bad ? ' bad' : ''); } };
    const msgOf = key => K.msg[key] || { text: '', bad: false };

    // ---- The Stores page ----
    function pinTag(st) {
      if (st.pinSetAt) return '<span class="tag ok">Set here ' + esc(when(st.pinSetAt)) + (st.pinSetBy ? ' · ' + esc(st.pinSetBy) : '') + '</span>';
      return st.hasPin ? '<span class="tag">Set before HQ</span>' : '<span class="tag warn">None</span>';
    }
    function closeTag(st) {
      return st.closeDirect ? '<span class="tag ok">Supabase, 12:00 AM</span>' : '<span class="tag warn">Off</span>';
    }
    function rowHtml(st) {
      const n = items(st);
      const made = st.createdBy ? ' · made in HQ ' + when(st.createdAt) + ' by ' + st.createdBy : '';
      const edited = st.editedBy ? ' · edited ' + when(st.editedAt) + ' by ' + st.editedBy : '';
      const del = !st.isTest && !v47() ? '' : ' <button type="button" class="btn small danger-line" data-st-del="' + esc(st.slug) + '" aria-expanded="' +
        (K.delFor === st.slug) + '">' + (st.isTest ? 'Delete' : 'Archive') + '</button>';
      return '<tr data-st-find="' + esc(findText(st)) + '"' + (K.pinFor === st.slug || K.delFor === st.slug ? ' class="sel"' : '') + '>' +
        '<td><span class="n">' + esc(st.isTest ? hq.storeName(st) : hq.shortName(st)) + '</span>' +
        '<span class="s">' + esc((st.abbr ? st.abbr + ' · ' : '') + '/' + st.slug + '/' + made + edited) + '</span></td>' +
        '<td class="num">' + (n == null ? '–' : n) + '</td><td class="num">' + (st.recipients == null ? '–' : st.recipients) + '</td>' +
        '<td>' + pinTag(st) + '</td><td>' + closeTag(st) + '</td>' +
        '<td style="text-align:right;white-space:nowrap"><button type="button" class="btn small" data-st-edit="' + esc(st.slug) + '">Edit</button> ' +
        '<button type="button" class="btn small" data-st-pin="' + esc(st.slug) + '" aria-expanded="' +
        (K.pinFor === st.slug) + '">Change PIN</button>' + del + '</td></tr>';
    }
    // What the search looks in: a store's name, concept, code and web address.
    const findText = st => same([hq.storeName(st), hq.conceptName(st.concept), st.abbr, st.slug].join(' '));
    // Rows hidden, not drawn again, so an open panel keeps what's typed in it.
    function search() {
      const q = same(K.q), rows = Array.from(document.querySelectorAll('#v-stores [data-st-find]')), hit = r => r.getAttribute('data-st-find').indexOf(q) >= 0;
      for (const r of rows) r.hidden = !hit(r) && !r.classList.contains('sel');
      for (const s of document.querySelectorAll('#v-stores [data-st-group]')) s.hidden = !!q && !Array.from(s.querySelectorAll('[data-st-find]')).some(r => !r.hidden);
      const none = $('st-none'), put = data().archived.filter(st => findText(st).indexOf(q) >= 0).length;
      if (none) { none.hidden = !q || rows.some(hit); none.textContent = 'No store matches.' + (put && !K.archived ? ' ' + hq.plural(put, 'archived store') + (put === 1 ? ' matches' : ' match') + ': Show archived stores.' : ''); }
    }
    // A real store's Archive: what stops, then its name typed.
    function arcPanel(st, m, p) {
      const li = t => '<li>' + t + '</li>';
      return '<div class="confirm" role="group" aria-labelledby="st-del-h" style="margin-top:14px">' +
        '<div class="confirm-title" id="st-del-h">Archive ' + esc(st.location || st.slug) + '</div>' +
        (!p ? status('del', m.text || 'Reading what is open there…', m.bad) + '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn" data-st-del-cancel="1">Cancel</button></div>' :
        '<ul class="su-list" id="st-del-what" style="margin:0">' +
          li('Its phones and Manage stop: everyone signed in there is signed out, and no PIN opens it, the manager PIN included.') +
          (p.pairWas ? li('<b>' + esc(p.pairWas) + '</b> stays open, but this store\'s PIN no longer opens it: from now on only its own PIN and the manager PIN do, and its BOH | FOH switch goes.') : '') +
          li('No close or recap runs from now on, so <b>what was counted there since the last close isn\'t ordered</b>.') +
          li('HQ leaves it out of every list: LTOs, libraries, vendors and Happy Supply.') +
          li('Nothing is deleted. Bring it back makes it as it was, its PIN included, and the nightly close goes on from that day.') +
          li('The hub shows its tile until the next app update: ask whoever maintains the app.') + '</ul>' +
        '<label class="field"><span>Type <b>' + esc(st.location || st.slug) + '</b> to confirm</span><input id="st-del-confirm" data-st-del-typed="1" maxlength="100" autocomplete="off" spellcheck="false" value="' + esc(K.delTyped) + '"></label>' +
        status('del', m.text, m.bad) +
        '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn" data-st-del-cancel="1">Cancel</button>' +
        '<button type="button" class="btn danger" id="st-del-go" data-st-del-go="1"' + (K.busy || !confirmOk(K.delTyped, delWant()) ? ' disabled' : '') + '>Archive store</button></div>') + '</div>';
    }
    // What has to be typed: a test store's web address, a real one's name.
    function delWant() { const st = K.delFor && hq.storeBy(K.delFor); return !st ? '' : st.isTest ? st.slug : st.location || st.slug; }
    // The archived ones, behind their button.
    function archivedCard() {
      const list = data().archived;
      if (!list.length) return '';
      return '<div class="actions"><button type="button" class="btn" data-st-archived="1" aria-expanded="' + K.archived + '">' + (K.archived ? 'Hide archived stores' : 'Show archived stores (' + list.length + ')') + '</button></div>' +
        (!K.archived ? '' : '<section class="card" data-st-group aria-label="Archived stores"><div class="card-head"><h2>Archived stores</h2><span class="muted" style="font-size:13px">No sign-in, no nightly close, no recap.</span></div>' +
          '<div class="scroll" style="margin-top:14px"><table><thead><tr><th>Store</th><th class="num">Items</th><th>Archived</th><th><span class="sr">Actions</span></th></tr></thead><tbody>' +
          list.map(st => '<tr data-st-find="' + esc(findText(st)) + '"><td><span class="n">' + esc(hq.storeName(st)) + '</span><span class="s">' + esc((st.abbr ? st.abbr + ' · ' : '') + '/' + st.slug + '/') + '</span></td>' +
            '<td class="num">' + (items(st) == null ? '–' : items(st)) + '</td><td>' + esc(when(st.archivedAt) + ' by ' + st.archivedBy) + '</td>' +
            '<td style="text-align:right"><button type="button" class="btn small" data-st-back="' + esc(st.slug) + '">Bring it back</button></td></tr>').join('') + '</tbody></table></div>' +
          '<p class="help">Bring it back makes a store as it was, its PIN included. Its nightly close and recap go on from that day; the days in between are not closed or mailed.</p></section>');
    }
    // A test store's Delete: what it holds, then its web address typed.
    function delPanel(st) {
      const m = msgOf('del'), p = K.delPreview && K.delPreview.slug === st.slug ? K.delPreview : null;
      if (!st.isTest) return arcPanel(st, m, p);
      const what = p ? rowsSummary(p.rows) : [];
      return '<div class="confirm" role="group" aria-labelledby="st-del-h" style="margin-top:14px">' +
        '<div class="confirm-title" id="st-del-h">Delete ' + esc(hq.storeName(st)) + ' for good</div>' +
        (!p ? status('del', m.text || 'Reading what it holds…', m.bad) :
        '<p id="st-del-what">' + (what.length ? 'Everything at this store goes with it: ' + esc(what.join(', ')) + '.' : 'It holds nothing yet: only its row goes.') + '</p>' +
        '<div class="warnbox">This can\'t be undone here: only from the nightly backup, by hand. Every phone and computer signed in there is signed out. ' +
        'Its web address /' + esc(st.slug) + '/ is retired: no new store can use it.</div>' +
        '<label class="field"><span>Type <b>' + esc(st.slug) + '</b> to confirm</span><input id="st-del-confirm" data-st-del-typed="1" maxlength="20" autocomplete="off" spellcheck="false" value="' + esc(K.delTyped) + '"></label>' +
        status('del', m.text, m.bad) +
        '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn" data-st-del-cancel="1">Cancel</button>' +
        '<button type="button" class="btn danger" id="st-del-go" data-st-del-go="1"' + (K.busy || !confirmOk(K.delTyped, st.slug) ? ' disabled' : '') +
        '>Delete store</button></div>') + '</div>';
    }
    function pinPanel(st) {
      const m = msgOf('pin');
      return '<div class="confirm" role="group" aria-labelledby="st-pin-h" style="margin-top:14px">' +
        '<div class="confirm-title" id="st-pin-h">Change the store PIN at ' + esc(hq.storeName(st)) + '</div>' +
        '<div class="grid2"><label class="field">New store PIN<input id="st-pin1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>' +
        '<label class="field">New store PIN again<input id="st-pin2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>' +
        '<p class="help" style="margin:0">The manager PIN isn\'t changed here: it\'s one code for every store, set on this page\'s Manager PIN card.</p>' +
        '<div class="warnbox">Saving signs out every phone and computer at this store, and at its other side (BOH or FOH) if it has one. KMs sign in again with the new PIN.</div>' +
        status('pin', m.text, m.bad) +
        '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn" data-st-pin-cancel="1">Cancel</button>' +
        '<button type="button" class="btn primary" data-st-pin-save="1">Save PIN</button></div></div>';
    }
    function tableHtml(list) {
      return '<div class="scroll" style="margin-top:14px"><table><thead><tr><th>Store</th><th class="num">Items</th><th class="num">Recap to</th>' +
        '<th>Store PIN</th><th>Nightly close</th><th><span class="sr">Actions</span></th></tr></thead><tbody>' +
        list.map(rowHtml).join('') + '</tbody></table></div>' +
        (list.some(st => st.slug === K.pinFor) ? pinPanel(list.find(st => st.slug === K.pinFor)) : '') +
        (list.some(st => st.slug === K.delFor) ? delPanel(list.find(st => st.slug === K.delFor)) : '');
    }
    function managerCard() {
      const mp = data().managerPin, every = data().stores.concat(data().archived), real = every.filter(st => !st.isTest).length, all = every.length;   // the archived ones too
      const m = msgOf('mp');
      const tag = !mp ? '<span class="tag warn">Not set yet</span>'
        : mp.everyStore ? '<span class="tag ok">One PIN for all ' + all + ' stores · set ' + esc(when(mp.setAt)) + ' by ' + esc(mp.setBy) + '</span>'
        : '<span class="tag warn">Not at every store: set it again</span>';
      const form = !K.mpOpen ? '' :
        '<div class="confirm" role="group" aria-labelledby="st-mp-h" style="margin-top:16px;flex:1 1 100%">' +
        '<div class="confirm-title" id="st-mp-h">' + (mp ? 'Change' : 'Set') + ' the manager PIN for every store</div>' +
        '<div class="grid2"><label class="field">Manager PIN<input id="st-mp1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>' +
        '<label class="field">Manager PIN again<input id="st-mp2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label></div>' +
        '<p class="help" style="margin:0">4 to 8 digits, different from every store\'s own PIN. All ' + all + ' stores (' + (real === all ? '' : real + ' and the test ones') + (data().archived.length ? (real === all ? '' : ', ') + 'archived ones too' : '') + ') get it at once.</p>' +
        '<div class="warnbox">Saving signs out manager mode everywhere. Managers sign in again from the hub with the new PIN.</div>' +
        status('mp', m.text, m.bad) +
        '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn" data-st-mp-cancel="1">Cancel</button>' +
        '<button type="button" class="btn primary" data-st-mp-save="1">Save the manager PIN</button></div></div>';
      return '<section class="card" aria-labelledby="st-mph" style="display:flex;flex-wrap:wrap;align-items:center;gap:16px">' +
        '<span style="color:var(--ink)">' + LOCK + '</span>' +
        '<div style="flex:1 1 420px;min-width:0"><h2 id="st-mph">Manager PIN</h2>' +
        '<p class="help" style="margin-top:4px">One code for every store in every concept: the hub\'s manager mode. Set here only, for every store at once; a new store gets it automatically.</p></div>' +
        tag + (K.mpOpen ? '' : '<button type="button" class="btn primary" data-st-mp-open="1">' + (mp ? 'Change the manager PIN' : 'Set the manager PIN') + '</button>') +
        form + '</section>';
    }
    function createdCard() {
      const c = K.created;
      if (!c) return '';
      const li = t => '<li>' + OK + esc(t) + '</li>';
      return '<section class="card focus" aria-labelledby="st-cr-h">' +
        '<div class="okhead"><span class="okdot"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5l10 -10"/></svg></span>' +
        '<h2 id="st-cr-h">' + esc(c.location) + ' is created</h2>' +
        '<button type="button" class="linkbtn" data-st-created-close="1" style="margin-left:auto">Close</button></div>' +
        '<ul class="clist">' + li('Phones count in Supabase') + li('Manage on a computer') + li('Closes each night from 12:00 AM, its own time') +
        li('Today\'s cycle open: ' + c.dayOfWeek + ' ' + c.cycleDate.slice(5)) +
        li('Store PIN set' + (c.managerPin ? '; the manager PIN on it too' : '; no manager PIN until it\'s set on this page')) +
        li(c.recipients ? 'Recap to 1 person (the GM)' : 'No recap recipient yet: the store\'s Settings → Recipients') + '</ul>' +
        '<div class="next">' +
        '<div class="nrow"><b>1</b><span class="t"><b>Put it on the web.</b> ' + (c.isTest ? 'Its own page, /' + esc(c.slug) + '/, works ' : 'Its own page, /' + esc(c.slug) + '/, works and the hub shows it ') +
        LATER + ', and name the store.' + (c.isTest ? ' A test store is not added to the hub.' : '') + '</span></div>' +
        '<div class="nrow"><b>2</b><span class="t"><b>Give it items.</b> From a library (Libraries → Set up stores from it), or sign in to the store on a computer and follow its Overview checklist.</span>' +
        '<button type="button" class="btn small" data-nav="libraries">Open Libraries</button></div></div></section>';
    }
    // After Edit store saved (v40): what changed, and what's left for the web.
    function editedCard() {
      const e = K.edited;
      if (!e) return '';
      const li = t => '<li>' + OK + esc(t) + '</li>';
      const has = k => e.changed.indexOf(k) >= 0;
      const rows = [];
      if (has('name')) rows.push('Name: ' + e.was + ' → ' + e.location);
      if (has('code')) rows.push('Store code: ' + e.abbr);
      if (has('address')) rows.push(e.address ? 'Delivery address: ' + e.address : 'Delivery address taken off');
      if (has('test')) rows.push(e.isTest ? 'Now a test store: off the hub; LTOs and libraries leave it out'
                                          : 'Now a live store: LTOs and libraries include it');
      if (has('zone')) rows.push('Time zone: ' + zoneName(e.timeZone) + '. Its day ends at midnight there');
      if (has('name') || has('code')) rows.push('Phones and Manage show it from their next refresh');
      if (e.pair) rows.push('Now paired with ' + e.pair + ': the app has a BOH | FOH switch, and each side\'s PIN opens both');
      const web = e.web
        ? '<div class="next"><div class="nrow"><b>1</b><span class="t"><b>Put it on the web.</b> ' + (has('test') && e.isTest ? 'The hub drops it, and its own page changes, ' : 'The hub and the store\'s own page show it ') +
          LATER + '.</span></div></div>'
        : '';
      return '<section class="card focus" aria-labelledby="st-ed-h">' +
        '<div class="okhead"><span class="okdot"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5l10 -10"/></svg></span>' +
        '<h2 id="st-ed-h">' + esc(e.location) + (e.changed.length ? ' is saved' : ': nothing to change') + '</h2>' +
        '<button type="button" class="linkbtn" data-st-edited-close="1" style="margin-left:auto">Close</button></div>' +
        (rows.length ? '<ul class="clist">' + rows.map(li).join('') + '</ul>' : '') +
        (e.pairWas ? '<div class="warnbox">No longer paired with ' + esc(e.pairWas) + ': no BOH | FOH switch, and each PIN opens its own side only. ' +
          'Give both the same site and the same Test tick to pair them.</div>' : '') + web + '</section>';
    }
    function deletedCard() {
      const d = K.deleted;
      if (!d) return '';
      const what = rowsSummary(d.rows);
      return '<section class="card focus" aria-labelledby="st-dl-h">' +
        '<div class="okhead"><span class="okdot"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5l10 -10"/></svg></span>' +
        '<h2 id="st-dl-h">' + esc(d.location) + ' is deleted</h2>' +
        '<button type="button" class="linkbtn" data-st-deleted-close="1" style="margin-left:auto">Close</button></div>' +
        '<p class="help" style="margin:8px 0 0">' + (what.length ? 'Gone with it: ' + esc(what.join(', ')) + '.' : 'It held nothing but its row.') +
        ' Its web address /' + esc(d.slug) + '/ is retired.</p>' +
        '<div class="next"><div class="nrow"><b>1</b><span class="t"><b>Take it off the web.</b> Its page at /' + esc(d.slug) + '/ goes with the next app update: ask whoever maintains the app.</span></div></div></section>';
    }
    function renderStores() {
      if (!data()) return;   // signed out while Delete or Archive read what the store holds
      const head = '<div class="page-head"><div><h1 id="st-h">Stores</h1>' +
        '<p>Every store, its PIN and its nightly close. A new store is made here.</p></div>' +
        '<div class="actions"><button type="button" class="btn primary big" data-st-new="1">New store</button></div></div>';
      const all = data().stores, real = all.filter(st => !st.isTest), tests = all.filter(st => st.isTest);
      const keys = ORDER.concat(Array.from(new Set(real.map(st => st.concept))).filter(k => ORDER.indexOf(k) < 0));
      const groups = keys.map(k => [k, real.filter(st => st.concept === k)]).filter(g => g[1].length);
      const stat = (k, v, m) => '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="m">' + m + '</div></div>';
      $('v-stores').innerHTML = head +
        '<div class="stats">' +
        stat('STORES', real.length, tests.length ? 'and ' + hq.plural(tests.length, 'test store') : 'no test stores') +
        stat('NIGHTLY CLOSE', real.filter(st => st.closeDirect).length + ' of ' + real.length, 'by Supabase, from 12:00 AM') +
        stat('PINS SET HERE', real.filter(st => st.pinSetAt).length + ' of ' + real.length, 'the rest were set before HQ') + '</div>' +
        (msgOf('list').text ? status('list', msgOf('list').text, msgOf('list').bad) : '') +
        createdCard() + editedCard() + deletedCard() + managerCard() +
        '<label class="search" style="flex:none"><span class="sr">Search stores</span>' + hq.SEARCH + '<input id="st-q" value="' + esc(K.q) + '" placeholder="Search stores by name, code or web address"></label><p class="empty" id="st-none" role="status" hidden></p>' +
        groups.map(g => '<section class="card" data-st-group aria-label="' + esc(hq.conceptName(g[0])) + '"><div class="card-head">' +
          '<div class="concept"><span class="mark">' + hq.markHtml(g[0]) + '</span><h2>' + esc(hq.conceptName(g[0])) + '</h2></div>' +
          '<span class="muted" style="font-size:13px">' + hq.plural(g[1].length, 'store') + '</span></div>' + tableHtml(g[1]) + '</section>').join('') +
        (tests.length ? '<section class="card" data-st-group aria-label="Test stores"><div class="card-head"><h2>Test stores</h2>' +
          '<span class="muted" style="font-size:13px">Not on the hub. No one orders from them.</span></div>' + tableHtml(tests) +
          '<p class="help">Store PINs are never shown here, only set. Changing a store\'s PIN signs out every phone at that store. ' +
          'Delete takes a test store away for good, with everything it holds; a real store ' + (v47() ? 'is archived instead' : 'has no Delete') + '.</p></section>' : '') + archivedCard();
      search();
    }

    // ---- New store ----
    function brandOf() { return BRAND[K.form.concept] || BRAND['roll-play']; }
    function renderNew() {
      const f = K.form, b = brandOf();
      const top = 'border-top:4px solid ' + b.line;
      const step = n => '<span class="step" style="background:' + b.solid + ';color:' + b.ink + '">' + n + '</span>';
      const side = v => '<button type="button" data-st-side="' + v + '" aria-pressed="' + (f.side === v) + '"' +
        (f.side === v ? ' style="box-shadow:inset 0 -3px 0 ' + b.line + ',0 1px 2px rgba(0,0,0,0.12)"' : '') + '>' + v + '</button>';
      const m = msgOf('ns');
      $('v-newstore').innerHTML =
        '<nav class="crumb" aria-label="Breadcrumb"><button type="button" data-nav="stores">Stores</button> › New store</nav>' +
        '<div class="page-head"><div><h1 id="ns-h">New store</h1>' +
        '<p>One form, one save. The store is made in Supabase with phones, Manage and the nightly close on, today\'s cycle and no items yet. Its web page and its tile on the hub come with the next app update.</p></div></div>' +
        '<section class="card" aria-labelledby="ns-0" style="' + top + '"><div class="step-title">' + step(1) + '<h2 id="ns-0">Which concept</h2></div>' +
        '<div class="ctiles" role="group" aria-label="Concept">' + ORDER.map(k => {
          const on = k === f.concept, kb = BRAND[k];
          return '<button type="button" class="ctile" data-st-concept="' + k + '" aria-pressed="' + on + '"' +
            (on ? ' style="border:3px solid ' + kb.line + ';background:' + kb.tint + ';padding:14px 10px;font-weight:700"' : '') + '>' +
            '<img src="' + LOGO[k] + '" alt=""><span>' + esc(hq.conceptName(k)) + '</span></button>';
        }).join('') + '</div></section>' +
        '<div class="band" style="background:' + b.tint + ';border:2px solid ' + b.line + '"><img src="' + LOGO[f.concept] + '" alt="' + esc(hq.conceptName(f.concept)) + '">' +
        '<div><div class="bt">New ' + esc(hq.conceptName(f.concept)) + ' store</div><div class="bs muted">Everything below is for ' + esc(hq.conceptName(f.concept)) +
        ': its colours on the order guide, its recap and its libraries.</div></div></div>' +
        '<section class="card" aria-labelledby="ns-1" style="' + top + '"><div class="step-title">' + step(2) + '<h2 id="ns-1">The store</h2></div>' +
        '<div class="grid2" style="margin-top:16px">' +
        '<div class="field"><span id="ns-side-l">Side</span><div class="seg" role="group" aria-labelledby="ns-side-l" style="align-self:flex-start">' + side('BOH') + side('FOH') + '</div></div>' +
        '<label class="field">Time zone<span class="select"><select id="ns-tz">' + zoneOptions(f.timeZone) +
        '</select>' + hq.CHEV + '</span></label>' +
        '<label class="field">Site<input id="ns-site" data-ns="site" maxlength="40" placeholder="The place, like Ballston" value="' + esc(f.site) + '"></label>' +
        '<label class="field">Delivery address <span class="muted" style="font-weight:400">Optional. Goes on each vendor\'s Copy order for email.</span>' +
        '<input id="ns-address" data-ns="address" maxlength="200" placeholder="Street, city, state, ZIP" value="' + esc(f.address) + '"></label>' +
        '<label class="check wide"><input type="checkbox" id="ns-test"' + (f.isTest ? ' checked' : '') + '><span><b>Test store.</b> <span class="muted">Built but not on the hub; LTOs and libraries leave it out. Its name gets "(TEST)".</span></span></label>' +
        '</div><div class="namebox" style="background:' + b.tint + '"><span class="muted">Its name everywhere:</span><b id="ns-name">' + esc(locationOf(f)) + '</b>' +
        '<span class="tag warn" id="ns-testtag"' + (f.isTest ? '' : ' hidden') + '>Test store</span></div></section>' +
        '<section class="card" aria-labelledby="ns-2" style="' + top + '"><div class="step-title">' + step(3) + '<h2 id="ns-2">Its address and code</h2></div>' +
        '<div class="grid2" style="margin-top:16px">' +
        '<label class="field">Web address<input id="ns-slug" data-ns="slug" maxlength="20" autocomplete="off" spellcheck="false" value="' + esc(f.slug) + '">' +
        '<span class="help" style="margin:0">sebheh.github.io/mog-mobile/<b id="ns-slug-echo">' + esc(f.slug) + '</b>/ · Permanent once published: phones bookmark it. 2 to 20 lowercase letters or digits.</span></label>' +
        '<label class="field">Store code<input id="ns-abbr" data-ns="abbr" maxlength="10" autocomplete="off" spellcheck="false" value="' + esc(f.abbr) + '">' +
        '<span class="help" style="margin:0">Shown in HQ and in the recap. Filled in from the concept, site and side.</span></label></div></section>' +
        '<section class="card" aria-labelledby="ns-3" style="' + top + '"><div class="step-title">' + step(4) + '<h2 id="ns-3">Store PIN</h2></div>' +
        '<div class="grid2" style="margin-top:16px">' +
        '<label class="field">Store PIN<input id="ns-pin" data-ns="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" value="' + esc(f.pin) + '">' +
        '<span class="help" style="margin:0">4 to 8 digits. KMs sign in with it on phones and computers.</span></label>' +
        '<label class="field">Store PIN again<input id="ns-pin2" data-ns="pin2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" value="' + esc(f.pin2) + '"></label></div>' +
        '<div class="lockline">' + LOCK + '<span><b>Manager PIN:</b> ' + (data().managerPin
          ? 'the one manager PIN every store shares goes on this store too. It\'s changed only on the Stores page, for every store at once.'
          : 'none goes on this store yet: set the one manager PIN on the Stores page, and every store gets it.') + '</span></div></section>' +
        '<section class="card" aria-labelledby="ns-4" style="' + top + '"><div class="step-title">' + step(5) + '<h2 id="ns-4">Nightly recap</h2></div>' +
        '<div class="grid2" style="margin-top:16px"><label class="field">GM email <span class="muted" style="font-weight:400">Optional.</span>' +
        '<input id="ns-email" data-ns="gmEmail" type="email" maxlength="120" placeholder="name@hehfood.com" value="' + esc(f.gmEmail) + '">' +
        '<span class="help" style="margin:0">The first person on the recap after each night\'s close. More people: the store\'s Settings → Recipients.</span></label></div></section>' +
        '<div class="bar" style="border-top:3px solid ' + b.line + '"><div class="bar-in"><div><div class="bar-title" id="ns-bar-title">Create ' + esc(locationOf(f)) + '</div>' +
        '<div class="status' + (m.bad ? ' bad' : '') + '" id="st-ns-status" role="status">' + esc(m.text || missing(f) || 'All in one save, or nothing.') + '</div></div>' +
        '<div class="actions"><button type="button" class="btn" data-nav="stores">Cancel</button>' +
        '<button type="button" class="btn big" id="ns-create" data-st-create="1" style="background:' + b.solid + ';border-color:' + b.solid + ';color:' + b.ink + '"' +
        (missing(f) || K.busy ? ' disabled' : '') + '>Create store</button></div></div></div>';
    }
    // A keystroke updates only what depends on it, so the box keeps focus.
    function derived() {
      const f = K.form;
      if (!f.slugTouched) { f.slug = suggestSlug(f); const el = $('ns-slug'); if (el) el.value = f.slug; }
      if (!f.abbrTouched) { f.abbr = suggestAbbr(f); const el = $('ns-abbr'); if (el) el.value = f.abbr; }
      const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
      set('ns-name', locationOf(f)); set('ns-bar-title', 'Create ' + locationOf(f)); set('ns-slug-echo', String(f.slug || '').trim().toLowerCase());
      const tag = $('ns-testtag'); if (tag) tag.hidden = !f.isTest;
      K.msg.ns = null;
      const st = $('st-ns-status'); if (st) { st.textContent = missing(f) || 'All in one save, or nothing.'; st.className = 'status'; }
      const btn = $('ns-create'); if (btn) btn.disabled = !!missing(f) || K.busy;
    }

    // ---- Edit store (v40) ----
    // The site, the store code, the delivery address and the test tick. The
    // concept, the side and the web address are shown, not changed.
    function editStatus(f) {
      const miss = editMissing(f), ch = editChanges(f);
      if (miss) return miss;
      if (!ch.length) return 'No changes yet.';
      const words = { name: 'its name', code: 'its code', address: 'its address', zone: 'its time zone', test: f.isTest ? 'making it a test store' : 'making it live' };
      return 'Saves ' + ch.map(k => words[k]).join(', ') + '.';
    }
    function renderEdit() {
      const f = K.edit, st = f && hq.storeBy(f.slug);
      if (!f || !st) { hq.go('stores'); return; }
      const b = BRAND[f.concept] || BRAND['roll-play'], top = 'border-top:4px solid ' + b.line;
      const m = msgOf('es');
      const can = !editMissing(f) && editChanges(f).length > 0 && !K.busy;
      $('v-editstore').innerHTML =
        '<nav class="crumb" aria-label="Breadcrumb"><button type="button" data-nav="stores">Stores</button> › Edit ' + esc(hq.storeName(st)) + '</nav>' +
        '<div class="page-head"><div><h1 id="es-h">Edit store</h1>' +
        '<p>Its name, store code, ' + (v47() ? 'time zone, ' : '') + 'delivery address and test tick, in one save. Its web address, concept and side stay; its PIN has its own button on the Stores page.</p></div></div>' +
        (LOGO[f.concept] ? '<div class="band" style="background:' + b.tint + ';border:2px solid ' + b.line + '"><img src="' + LOGO[f.concept] + '" alt="' + esc(hq.conceptName(f.concept)) + '">' +
          '<div><div class="bt">' + esc(hq.conceptName(f.concept)) + ' · ' + esc(f.side || '') + '</div><div class="bs muted">sebheh.github.io/mog-mobile/<b>' + esc(f.slug) +
          '</b>/ · these stay as they are</div></div></div>' : '') +
        '<section class="card" aria-labelledby="es-1" style="' + top + '"><h2 id="es-1">The store</h2>' +
        '<div class="grid2" style="margin-top:16px">' +
        '<label class="field">Site<input id="es-site" data-es="site" maxlength="40" placeholder="The place, like Ballston" value="' + esc(f.site) + '"></label>' +
        '<label class="field">Store code<input id="es-abbr" data-es="abbr" maxlength="10" autocomplete="off" spellcheck="false" value="' + esc(f.abbr) + '">' +
        '<span class="help" style="margin:0">Shown in HQ and in the recap. 2 to 10 capital letters or digits.</span></label>' +
        (v47() ? '<label class="field">Time zone<span class="select"><select id="es-tz">' + zoneOptions(f.timeZone) + '</select>' + hq.CHEV + '</span>' +
          '<span class="help" style="margin:0">The store\'s day ends at midnight there: the nightly close, the recap and the dates on its phones follow it.</span></label>' : '') +
        '<label class="field">Delivery address <span class="muted" style="font-weight:400">Optional. Goes on each vendor\'s Copy order for email.</span>' +
        '<input id="es-address" data-es="address" maxlength="200" placeholder="Street, city, state, ZIP" value="' + esc(f.address) + '"></label>' +
        '<label class="check wide"><input type="checkbox" id="es-test"' + (f.isTest ? ' checked' : '') + '><span><b>Test store.</b> <span class="muted">Not on the hub; LTOs and libraries leave it out. Its name gets "(TEST)".' +
        (f.was.isTest ? ' Untick it to make the store live.' : '') + '</span></span></label>' +
        '</div><div class="namebox" style="background:' + b.tint + '"><span class="muted">Its name everywhere:</span><b id="es-name">' + esc(locationOf(f)) + '</b>' +
        '<span class="tag warn" id="es-testtag"' + (f.isTest ? '' : ' hidden') + '>Test store</span></div>' +
        '<p class="help" style="margin-bottom:0">HQ, Manage, the recap and the phones take it at once. The hub and the store\'s own page show it ' + LATER + '.</p></section>' +
        '<div class="bar" style="border-top:3px solid ' + b.line + '"><div class="bar-in"><div><div class="bar-title" id="es-bar-title">Edit ' + esc(locationOf(f)) + '</div>' +
        '<div class="status' + (m.bad ? ' bad' : '') + '" id="st-es-status" role="status">' + esc(m.text || editStatus(f)) + '</div></div>' +
        '<div class="actions"><button type="button" class="btn" data-st-edit-cancel="1">Cancel</button>' +
        '<button type="button" class="btn big" id="es-save" data-st-edit-save="1" style="background:' + b.solid + ';border-color:' + b.solid + ';color:' + b.ink + '"' +
        (can ? '' : ' disabled') + '>Save changes</button></div></div></div>';
    }
    // A keystroke updates only what depends on it, so the box keeps focus.
    function editDerived() {
      const f = K.edit;
      if (!f) return;
      const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
      set('es-name', locationOf(f)); set('es-bar-title', 'Edit ' + locationOf(f));
      const tag = $('es-testtag'); if (tag) tag.hidden = !f.isTest;
      K.msg.es = null;
      const st = $('st-es-status'); if (st) { st.textContent = editStatus(f); st.className = 'status'; }
      const btn = $('es-save'); if (btn) btn.disabled = !!editMissing(f) || !editChanges(f).length || K.busy;
    }

    // ---- Saves ----
    // No answer isn't "not saved": what to do, so the card that says what's
    // left isn't lost with it (audit #116).
    const LOST = {
      edit: () => ' It may have saved: ' + (hq.S.view === 'editstore' ? 'press Save changes again to be sure.' : 'reload the page to check.'),
      pin: () => ' The PIN may have changed: save it again to be sure.',
      managerPin: () => ' The PIN may have changed: save it again to be sure.',
      create: slug => ' The store may have been made: reload the page first. If it\'s listed, its page /' + slug + '/ works ' + LATER + '.',
      retire: slug => ' The store may be gone: reload the page first. If it is, its page /' + slug + '/ goes with the next app update: ask whoever maintains the app.',
      archive: () => ' The store may be archived: reload the page to check.',
      unarchive: () => ' The store may be back: reload the page to check.'
    };
    async function send(action, row, key) {
      K.busy = true; K.lost = false;
      try {
        const r = await hq.rpc('mog_hq_stores', { p_token: hq.S.token, p_action: action, p_row: row });
        if (!r.ok && r.error === 'SESSION_EXPIRED') { K.msg[key] = null; hq.signedOut('Your sign-in ran out. Sign in again.'); return null; }
        if (!r.ok) { say(key, String(r.error || 'Not saved.').replace(/^REJECTED: /, '').replace(/^./, c => c.toUpperCase()) + '.', true); return null; }
        return r.data;
      } catch (err) { K.lost = true; say(key, err.message.replace(/\.?$/, '.') + (LOST[action] ? LOST[action](row.slug) : ''), true); return null; }
      finally { K.busy = false; }
    }
    // A form left while it saved (Cancel, another page): what came of it goes
    // on the Stores page, by the store's name (audit #136).
    function tell(view, name, m) {
      say('list', m && hq.S.view !== view ? name + (K.lost ? ': ' : ' wasn\'t saved: ') + m.text : '', true);
    }
    async function saveNew() {
      const f = K.form, name = locationOf(f);
      if (missing(f) || K.busy) return;
      const btn = $('ns-create'); if (btn) btn.disabled = true;
      say('ns', 'Creating the store…', false); say('list', 'Creating ' + name + '…', false);
      const d = await send('create', createRow(f), 'ns');
      if (!d) { derivedButton(); tell('newstore', name, K.msg.ns); return; }
      K.created = d; K.form = blank(); K.msg = {}; K.pinFor = null;
      await reloadAfterSave();
      if (hq.S.view === 'newstore') hq.go('stores');
    }
    // After a save the server took: HQ's reload. One that fails must not leave
    // "Saving…" on screen, or the boxes filled as if nothing happened (audit
    // #75): the saved text stays, with what to do.
    async function reloadAfterSave() {
      K.loading = true;
      try { await hq.load(); }
      catch (err) {
        const was = K.msg.list ? K.msg.list.text + ' ' : K.deleted ? 'Deleted ' + K.deleted.location + '. ' :
          K.created ? 'Created ' + K.created.location + '. ' : K.edited ? 'Saved ' + K.edited.location + '. ' : 'Saved. ';
        K.msg = { list: { text: was + 'HQ couldn\'t reload (' + err.message + '): reload the page to see it.', bad: true } };
        try { renderStores(); } catch (e) { /* the page's reload shows it */ }
      }
      K.loading = false;
    }
    function derivedButton() { const btn = $('ns-create'); if (btn) btn.disabled = !!missing(K.form) || K.busy; }
    async function saveEdit() {
      const f = K.edit;
      if (!f || editMissing(f) || !editChanges(f).length || K.busy) return;
      const btn = $('es-save'); if (btn) btn.disabled = true;
      say('es', 'Saving…', false); say('list', 'Saving ' + f.was.location + '…', false);
      const row = editRow(f), d = await send('edit', row, 'es');
      if (!d) {
        if (K.lost) f.sent = Object.assign({}, f.sent, row);
        const m = K.msg.es;
        tell('editstore', f.was.location, m);
        editDerived(); if (m) say('es', m.text, m.bad); return;
      }
      // After a lost answer the server may say "nothing to change": the card
      // tells what changed since the form opened.
      if (f.sent) {
        d.changed = editChanges(Object.assign(formFrom(Object.assign({}, d, { concept: f.concept, side: f.side, timeZone: f.timeZone })), { was: f.was }));
        d.was = f.was.location; d.web = d.changed.some(k => k !== 'code' && k !== 'zone');
      }
      d.timeZone = f.timeZone;
      K.edited = d; K.edit = null; K.created = null; K.msg = {}; K.pinFor = null;
      await reloadAfterSave();
      if (hq.S.view === 'editstore') hq.go('stores');
    }
    async function savePin() {
      const st = hq.storeBy(K.pinFor), a = ($('st-pin1') || {}).value || '', b = ($('st-pin2') || {}).value || '';
      if (!st || K.busy) return;
      if (!/^[0-9]{4,8}$/.test(a)) { say('pin', 'Type a store PIN of 4 to 8 digits.', true); return; }
      if (a !== b) { say('pin', 'The two PINs differ.', true); return; }
      say('pin', 'Saving…', false);
      const d = await send('pin', { slug: st.slug, pin: a }, 'pin');
      if (!d) return;
      K.pinFor = null; K.msg = { list: { text: 'New PIN saved at ' + hq.storeName(st) + '. ' + hq.plural(d.signedOut, 'sign-in') + ' ended there.', bad: false } };
      await reloadAfterSave();
    }
    async function saveManager() {
      const a = ($('st-mp1') || {}).value || '', b = ($('st-mp2') || {}).value || '';
      if (K.busy) return;
      if (!/^[0-9]{4,8}$/.test(a)) { say('mp', 'Type a manager PIN of 4 to 8 digits.', true); return; }
      if (a !== b) { say('mp', 'The two PINs differ.', true); return; }
      say('mp', 'Saving at every store…', false);
      const d = await send('managerPin', { pin: a }, 'mp');
      if (!d) return;
      K.mpOpen = false; K.msg = { list: { text: 'Manager PIN saved at all ' + d.stores + ' stores. ' + hq.plural(d.signedOut, 'manager-mode sign-in') + ' ended.', bad: false } };
      await reloadAfterSave();
    }
    // A test store's Delete, a real one's Archive: the preview first, then the save.
    async function openDelete(slug) {
      K.delFor = K.delFor === slug ? null : slug; K.delPreview = null; K.delTyped = ''; K.msg.del = null; K.pinFor = null; K.mpOpen = false;
      renderStores();
      if (!K.delFor) return;
      // A read, not a save: nothing waits for it, and what comes of it counts
      // only while its own panel waits for it (audit #136).
      let r;
      try { r = await hq.rpc('mog_hq_stores', { p_token: hq.S.token, p_action: hq.storeBy(slug).isTest ? 'retirePreview' : 'archivePreview', p_row: { slug } }); }
      catch (err) { r = { error: err.message }; }
      if (K.delFor !== slug || K.delPreview) return;
      if (r.error === 'SESSION_EXPIRED') { K.delFor = null; hq.signedOut('Your sign-in ran out. Sign in again.'); return; }
      if (r.ok) { K.delPreview = r.data; K.msg.del = null; }
      else say('del', String(r.error).replace(/^REJECTED: /, '').replace(/^./, c => c.toUpperCase()).replace(/\.?$/, '.'), true);
      renderStores();
      const el = $('st-del-confirm'); if (el && el.focus) el.focus();
    }
    function delButton() {
      const btn = $('st-del-go');
      if (btn) btn.disabled = K.busy || !confirmOk(K.delTyped, delWant());
    }
    async function saveDelete() {
      const slug = K.delFor;
      if (!slug || K.busy || !K.delPreview || !confirmOk(K.delTyped, delWant())) return;
      const test = hq.storeBy(slug).isTest;
      const btn = $('st-del-go'); if (btn) btn.disabled = true;
      say('del', test ? 'Deleting…' : 'Archiving…', false);
      const d = await send(test ? 'retire' : 'archive', { slug, confirm: K.delTyped }, 'del');
      if (!d) { delButton(); return; }
      K.deleted = test ? d : null; K.created = null; K.edited = null; K.delFor = null; K.delPreview = null; K.delTyped = '';
      K.msg = test ? {} : { list: { text: d.location + ' is archived. It\'s behind Show archived stores, with Bring it back.' +
        (d.pairWas ? ' ' + d.pairWas + ' opens only with its own PIN and the manager PIN now.' : ''), bad: false } };
      await reloadAfterSave();
      if (hq.S.view === 'stores' && root.scrollTo) root.scrollTo(0, 0);
    }
    async function bringBack(slug) {
      const st = hq.storeBy(slug);
      if (!st || K.busy) return;
      say('list', 'Bringing ' + st.location + ' back…', false); renderStores();
      const d = await send('unarchive', { slug }, 'list');
      if (!d) { renderStores(); return; }
      K.msg = { list: { text: d.location + ' is back: its PIN opens it again, and tonight\'s close and recap run.' + (d.pair ? ' It\'s paired with ' + d.pair + ' again: each PIN opens both sides.' : '') +
        (d.skipped ? ' What was counted there on ' + new Date(d.skipped + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' was never closed: that day has no order log and no recap.' : ''), bad: false } };
      await reloadAfterSave();
      if (hq.S.view === 'stores' && root.scrollTo) root.scrollTo(0, 0);
    }
    // Edit store's typing, while no save of it is out (what comes of one is told on the Stores page).
    function unsaved() {
      const f = K.edit;
      return !f || K.busy || K.loading || !editChanges(f).length ? null : { what: 'What you changed at ' + f.was.location + ' isn\'t saved.',
        save: async () => { await saveEdit(); return !K.edit; } };
    }
    function drop() { K.edit = null; }

    // ---- Events (index.html passes each one here first) ----
    function click(t) {
      // One panel at a time, and none opens or closes until the last save's
      // answer is in and HQ has read the stores again, 30 seconds each at most:
      // the answer would land on the panel opened after it (audit #136).
      if ((K.busy || K.loading) && hq.S.view === 'stores') return true;
      if (t.hasAttribute('data-st-concept')) { K.form.concept = t.getAttribute('data-st-concept'); derivedSilent(); renderNew(); return true; }
      if (t.hasAttribute('data-st-side')) { K.form.side = t.getAttribute('data-st-side'); derivedSilent(); renderNew(); return true; }
      if (t.hasAttribute('data-st-create')) { saveNew(); return true; }
      if (t.hasAttribute('data-st-pin')) { const s = t.getAttribute('data-st-pin'); K.pinFor = K.pinFor === s ? null : s; K.msg.pin = null; K.mpOpen = false; K.delFor = null; renderStores(); const el = $('st-pin1'); if (el && el.focus) el.focus(); return true; }
      if (t.hasAttribute('data-st-del')) { openDelete(t.getAttribute('data-st-del')); return true; }
      if (t.hasAttribute('data-st-del-cancel')) { K.delFor = null; K.delPreview = null; K.delTyped = ''; renderStores(); return true; }
      if (t.hasAttribute('data-st-del-go')) { saveDelete(); return true; }
      if (t.hasAttribute('data-st-archived')) { K.archived = !K.archived; renderStores(); return true; }
      if (t.hasAttribute('data-st-back')) { bringBack(t.getAttribute('data-st-back')); return true; }
      if (t.hasAttribute('data-st-edit-cancel')) { if (!K.busy) K.edit = null; hq.go('stores'); return true; }
      if (t.hasAttribute('data-st-deleted-close')) { K.deleted = null; renderStores(); return true; }
      if (t.hasAttribute('data-st-pin-cancel')) { K.pinFor = null; renderStores(); return true; }
      if (t.hasAttribute('data-st-pin-save')) { savePin(); return true; }
      if (t.hasAttribute('data-st-mp-open')) { K.mpOpen = true; K.pinFor = null; K.delFor = null; K.msg.mp = null; renderStores(); const el = $('st-mp1'); if (el && el.focus) el.focus(); return true; }
      if (t.hasAttribute('data-st-mp-cancel')) { K.mpOpen = false; renderStores(); return true; }
      if (t.hasAttribute('data-st-mp-save')) { saveManager(); return true; }
      if (t.hasAttribute('data-st-created-close')) { K.created = null; renderStores(); return true; }
      if (t.hasAttribute('data-st-new')) { K.pinFor = null; K.mpOpen = false; K.delFor = null; hq.go('newstore'); return true; }
      if (t.hasAttribute('data-st-edit')) {
        const st = hq.storeBy(t.getAttribute('data-st-edit'));
        if (!st) return true;
        K.edit = formFrom(st); K.msg.es = null; K.pinFor = null; K.mpOpen = false; K.delFor = null; K.delPreview = null; K.delTyped = '';
        hq.go('editstore');
        const el = $('es-site'); if (el && el.focus) el.focus();
        return true;
      }
      if (t.hasAttribute('data-st-edit-save')) { saveEdit(); return true; }
      if (t.hasAttribute('data-st-edited-close')) { K.edited = null; renderStores(); return true; }
      return false;
    }
    // A new concept or side moves the suggestions, as typing does.
    function derivedSilent() {
      const f = K.form;
      if (!f.slugTouched) f.slug = suggestSlug(f);
      if (!f.abbrTouched) f.abbr = suggestAbbr(f);
      K.msg.ns = null;
    }
    function input(t) {
      if (t.hasAttribute && t.hasAttribute('data-st-del-typed')) { K.delTyped = t.value; delButton(); return true; }
      if (t.id === 'st-q') { K.q = t.value; search(); return true; }
      const ek = t.getAttribute('data-es');
      if (ek) { if (K.edit) { K.edit[ek] = t.value; editDerived(); } return true; }
      const k = t.getAttribute('data-ns');
      if (!k) return false;
      K.form[k] = t.value;
      if (k === 'slug') K.form.slugTouched = t.value.trim() !== '';
      if (k === 'abbr') K.form.abbrTouched = t.value.trim() !== '';
      derived();
      return true;
    }
    function change(t) {
      if (t.id === 'ns-tz') { K.form.timeZone = t.value; return true; }
      if (t.id === 'ns-test') { K.form.isTest = !!t.checked; derived(); return true; }
      if (t.id === 'es-tz') { if (K.edit) { K.edit.timeZone = t.value; editDerived(); } return true; }
      if (t.id === 'es-test') { if (K.edit) { K.edit.isTest = !!t.checked; editDerived(); } return true; }
      return false;
    }
    function render(view) {
      if (view === 'stores') renderStores();
      if (view === 'newstore') renderNew();
      if (view === 'editstore') renderEdit();
    }
    return { views: ['stores', 'newstore', 'editstore'], render, click, input, change, clear, unsaved, drop, K };
  }

  root.HQStores = { create, locationOf, suggestSlug, suggestAbbr, createRow, missing, blank, rowsSummary, confirmOk, ROW_WORDS,
                    siteOf, formFrom, editRow, editMissing, editChanges, NAMES, BRAND, ORDER };
})(typeof window !== 'undefined' ? window : globalThis);
