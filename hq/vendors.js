// HQ's Vendors page (HQ audit 2026-12-24, P1 6 and 7): every vendor name HQ
// uses for a concept, where it is, and what each store calls it.
//
// An HQ vendor name is only text: in the concept's libraries, in its running
// LTOs and in the names HQ remembers per store (Vendor names). Rename, merge
// and remove change all of them in one save: the libraries whole, each at the
// version on screen, a ticked store's own rename as Manage makes it, and the
// rest by mog_hq_apply's LTO action `vendor` (schema v47; an older database
// is offered the list only). A store that isn't ticked keeps its vendor.
//
// index.html hands create() the helpers it shares, as ltos.js.
(function (root) {
  'use strict';

  function create(hq) {
    const { S, CE, $, esc, plural, lc, btn, namesHtml } = hq;
    // mode: null, 'rename', 'merge' or 'remove'; to: the name typed or picked;
    // check: the step before the save; stale: the data a save left unread.
    const V = { concept: null, q: '', sel: null, mode: null, to: '', ticks: {}, check: false, stale: null };
    const quote = s => '“' + s + '”';
    const canChange = () => S.data.schema >= 47;
    function status(cls, text) { $('vn-status').className = 'status' + (cls ? ' ' + cls : ''); $('vn-status').textContent = text; }

    // ---- The names ----
    const stores = () => hq.storesOf(V.concept).filter(st => !st.isTest);
    const libs = () => S.data.libraries.filter(l => l.concept === V.concept);
    const running = () => S.data.ltos.filter(l => l.concept === V.concept && l.status === 'running');
    // What a store calls it: remembered, or the same name; a guess isn't one.
    const calls = (st, name) => (hq.usable(st) ? hq.vendorAt(st, name, true) : '');
    // Every HQ name of the concept, by lc: the items it's the main vendor or a
    // backup of, per library (src) and running LTO.
    function names() {
      const out = new Map();
      const at = n => { const k = lc(n); if (k && !out.has(k)) out.set(k, { key: k, name: String(n).trim(), libs: [], ltos: [] }); return out.get(k); };
      const read = (src, kind) => {
        for (const it of src.items) [it.vendor].concat(it.backups || []).forEach((v, i) => {
          const r = at(v); if (!r) return;
          let x = r[kind].find(y => y.src === src);
          if (!x) r[kind].push(x = { src, main: [], back: [] });
          x[i ? 'back' : 'main'].push(it.name);
        });
      };
      libs().forEach(l => read(l, 'libs'));
      running().forEach(l => read(l, 'ltos'));
      for (const l of S.data.links) if (stores().some(st => st.slug === l.slug)) at(l.hqName);
      return Array.from(out.values()).sort((a, b) => a.name.localeCompare(b.name));
    }
    const rowOf = key => names().find(r => r.key === key) || null;
    // The stores' own vendors no HQ name leads to.
    function onlyAtStores(all) {
      const out = new Map();
      for (const st of stores()) {
        if (!hq.usable(st)) continue;
        const known = new Set(all.map(r => calls(st, r.name)));
        for (const v of st.tables.vendors) {
          if (known.has(v.name)) continue;
          if (!out.has(lc(v.name))) out.set(lc(v.name), { name: v.name, at: [] });
          out.get(lc(v.name)).at.push(hq.shortName(st));
        }
      }
      return Array.from(out.values()).sort((a, b) => a.name.localeCompare(b.name));
    }
    // "15 items (BOH 12, FOH 3)"
    function counts(r, how) {
      const by = r.libs.filter(x => x[how].length), n = by.reduce((t, x) => t + x[how].length, 0);
      return n ? plural(n, 'item') + ' (' + by.map(x => x.src.side + (by.length > 1 ? ' ' + x[how].length : '')).join(', ') + ')' : '';
    }

    // ---- The list ----
    function render() {
      if (!V.concept) V.concept = hq.conceptKeys().find(k => S.data.libraries.some(l => l.concept === k && l.items.length)) || hq.conceptKeys()[0];
      settle();
      $('vn-bar').innerHTML = '<span class="mark">' + hq.markHtml(V.concept) + '</span><label class="select"><span class="sr">Concept</span><select id="vn-concept">' +
        hq.conceptKeys().map(k => '<option value="' + esc(k) + '"' + (k === V.concept ? ' selected' : '') + '>' + esc(hq.conceptName(k)) + '</option>').join('') + '</select>' + hq.CHEV + '</label>' +
        '<div class="meta">' + plural(names().length, 'vendor name') + ' in its libraries, its running LTOs and what HQ remembers of its stores.</div>';
      $('vn-body').innerHTML = '<div class="cols"><section class="card list-card" aria-label="Vendor names"><div class="list-tools"><label class="search"><span class="sr">Search vendors</span>' + hq.SEARCH +
        '<input id="vn-q" value="' + esc(V.q) + '" placeholder="Search vendors"></label></div><div id="vn-list"></div></section>' +
        '<section class="card panel" id="vn-panel" aria-label="Vendor"></section></div>';
      renderList();
      renderPanel();
    }
    function renderList() {
      const all = names(), hit = x => !lc(V.q) || lc(x.name).indexOf(lc(V.q)) >= 0, shown = all.filter(hit), own = onlyAtStores(all).filter(hit), here = stores().filter(hq.usable);
      $('vn-list').innerHTML = '<div role="list">' + shown.map(r => {
        const main = counts(r, 'main'), back = counts(r, 'back'), n = here.filter(st => calls(st, r.name)).length;
        const says = [main && 'Main vendor of ' + main, back && (main ? 'backup of ' : 'Backup of ') + back, r.ltos.length && plural(r.ltos.length, 'running LTO')].filter(Boolean).join(' · ') || 'On no item, only remembered';
        return '<div class="lwrap" role="listitem"><button type="button" class="lrow" data-vnsel="' + esc(r.key) + '" aria-current="' + (r.key === V.sel) + '"><span class="t"><span class="n">' + esc(r.name) + '</span>' +
          '<span class="s">' + esc(says) + '</span></span><span class="at">' + n + ' of ' + plural(here.length, 'store') + '</span></button></div>';
      }).join('') + '</div>' + (shown.length ? '' : '<p class="empty" style="margin:16px 18px">' + (all.length ? 'No vendor name matches.' : 'No vendor names yet: they come with the first library.') + '</p>') +
        (own.length ? '<details class="vn-own"' + (V.q ? ' open' : '') + '><summary>Only at stores · ' + own.length + '</summary><p class="help">Vendors its stores have that no library, LTO or remembered name uses.</p>' +
          own.map(x => '<div class="prow"><b>' + esc(x.name) + '</b><span>' + esc(x.at.join(', ')) + '</span></div>').join('') + '</details>' : '') +
        '<div class="list-foot">Showing ' + shown.length + ' of ' + plural(all.length, 'vendor name') + '</div>';
    }

    // ---- The open vendor ----
    // After HQ read everything again: what is typed stays while its vendor is
    // there; a save that was taken after all, its answer lost, isn't sent again.
    function settle() {
      const all = names(), r = all.find(x => x.key === V.sel), to = V.to.trim();
      if (V.mode && (!r || (V.mode === 'rename' && V.check && r.name === to))) {
        const now = V.mode !== 'remove' && all.find(x => x.key === lc(to)), was = V.was;
        const not = Object.keys(V.ticks).filter(k => V.ticks[k]).map(hq.storeBy).filter(st => st && !hq.vendorNames(st).some(n => lc(n) === lc(to))).map(hq.shortName);
        const took = now && S.lost && V.sent && !not.length && isStored(V.sent);
        drop();
        V.sel = now ? now.key : null;
        V.note = took ? quote(was) + ' is ' + quote(now.name) + ' now: saved already.' : quote(was) + ' isn\'t one of HQ\'s vendor names any more.' +
          (to ? ' The name you had for it was ' + quote(to) + (now ? ', which is in the list now' : '') + '.' : '') + (S.lost ? '' : ' Nothing of yours was saved.') +
          (not.length ? ' Not renamed at ' + not.join(', ') + '.' : '');
      }
      if (!rowOf(V.sel)) V.sel = all.length ? all[0].key : null;
      if (V.check && !(V.mode === 'remove' ? !mains(rowOf(V.sel)).length : ready(rowOf(V.sel)))) V.check = false;
    }
    // A save whose answer was lost: does every item it was for have the new name?
    // Someone else's save can have taken the old one away too.
    function isStored(sent) {
      return sent.at.every(x => {
        const src = libs().concat(running()).find(y => (x.id ? y.id === x.id : y.concept === x.concept && y.side === x.side));
        return !!src && x.items.every(n => { const it = src.items.find(y => lc(y.name) === lc(n)); return !it || [it.vendor].concat(it.backups || []).some(v => lc(v) === lc(sent.to)); });
      });
    }
    function drop() { V.mode = null; V.to = ''; V.ticks = {}; V.check = false; V.note = ''; V.sent = null; }
    function open(key) { drop(); V.sel = key; }
    // The items of a library or an LTO, in one line per kind.
    function itemsHtml(x) {
      return ['main', 'back'].filter(h => x[h].length).map(h => '<div>' + (h === 'main' ? 'Main vendor of ' : 'Backup of ') + plural(x[h].length, 'item') + ': ' + namesHtml(x[h]) + '</div>').join('');
    }
    const srcName = x => (x.src.side ? hq.libName(x.src.concept + '|' + x.src.side) + ' library' : 'LTO ' + quote(x.src.name));
    function renderPanel() {
      const r = rowOf(V.sel), p = $('vn-panel');
      if (!r) { p.innerHTML = '<p class="empty">Nothing to show yet.</p>'; return; }
      if (V.mode) { p.innerHTML = V.check ? stepHtml(r) : formHtml(r); return; }
      const used = r.libs.concat(r.ltos);
      p.innerHTML = '<h2>' + esc(r.name) + '</h2>' + (V.note ? '<div class="note-box warn" role="status">' + esc(V.note) + '</div>' : '') +
        (used.length ? used.map(x => '<div class="vn-use"><h3 class="lt-h3">' + esc(srcName(x)) + '</h3>' + itemsHtml(x) + '</div>').join('')
          : '<p class="help">On no item of a library or a running LTO. HQ only remembers it.</p>') +
        '<div><h3 class="lt-h3">At its stores</h3>' + stores().map(st => {
          const c = calls(st, r.name), other = c && lc(c) !== r.key;
          return '<div class="prow"><b>' + esc(hq.shortName(st)) + '</b><span>' + (!hq.usable(st) ? '<span class="muted">Not reachable</span>' : !c ? '<span class="muted">Not there</span>'
            : other ? 'Calls it ' + esc(quote(c)) + (canChange() ? '<br><button type="button" class="linkbtn" data-vnuse="' + esc(c) + '">Use that name in the library too</button>' : '') : 'Has it' + (c === r.name ? '' : ' as ' + esc(quote(c)))) + '</span></div>';
        }).join('') + '</div>' +
        (canChange() ? '<div class="actions">' + btn('vn-rename', 'Rename') + (names().length > 1 ? btn('vn-merge', 'Merge into another') : '') + '</div>' +
          '<div class="danger-zone">' + btn('vn-remove', 'Remove from HQ', 'danger-line') + '</div>' : '');
    }

    // ---- Rename, merge, remove: the name first ----
    const taken = r => { const o = V.mode === 'rename' && lc(V.to) !== r.key && rowOf(lc(V.to)); return o || null; };
    const ready = r => { const to = V.to.trim(); return !!to && to !== r.name && !taken(r) && (V.mode !== 'merge' || !!rowOf(lc(to))); };
    function formHtml(r) {
      const back = btn('vn-cancel', 'Cancel');
      if (V.mode === 'remove') {   // still some item's main vendor
        return '<h2>' + esc(quote(r.name)) + ' can\'t be removed yet</h2><div class="note-box warn">It is the main vendor of these items. Give them another one first, or merge it into another vendor.</div>' +
          mains(r).map(x => '<div><h3 class="lt-h3">' + esc(srcName(x)) + '</h3>' + namesHtml(x.main) + '</div>').join('') + '<div class="actions">' + back + (names().length > 1 ? btn('vn-merge', 'Merge into another') : '') + '</div>';
      }
      return (V.mode === 'rename' ? '<h2>Rename ' + esc(quote(r.name)) + '</h2><p class="help">In the libraries, the running LTOs and what HQ remembers. The next step names what changes, and asks per store.</p>' +
          '<label class="field">New name<input id="vn-to" value="' + esc(V.to) + '" maxlength="100" autocomplete="off"></label>'
        : '<h2>Merge ' + esc(quote(r.name)) + '</h2><p class="help">Its items get the vendor you pick, and ' + esc(quote(r.name)) + ' is no longer one of HQ\'s names.</p>' +
          '<label class="field">Into<span class="select"><select id="vn-into"><option value="">Choose a vendor</option>' + names().filter(x => x !== r && x.key !== r.key).map(x =>
            '<option value="' + esc(x.name) + '"' + (x.key === lc(V.to) ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select>' + hq.CHEV + '</span></label>') +
        '<div id="vn-why" role="status">' + whyHtml(r) + '</div><div class="row-between" style="margin-top:4px">' + back + btn('vn-next', 'Next: what changes', 'primary', !ready(r)) + '</div>';
    }
    function whyHtml(r) {
      const o = taken(r);
      return o ? '<div class="note-box warn">' + esc(quote(o.name)) + ' is in the list already: merge them instead. ' + '<button type="button" class="linkbtn" id="vn-instead">Merge into ' + esc(quote(o.name)) + '</button></div>'
        : V.mode === 'rename' && V.to.trim() === r.name ? '<span class="muted">That\'s its name now.</span>' : '';
    }
    const mains = r => r.libs.concat(r.ltos).filter(x => x.main.length);

    // ---- What changes, before the save ----
    // The library's items with the name swapped (null: taken off the backups);
    // cleanLibrary drops a vendor an item then has twice.
    function swapped(items, r, to) {
      const put = v => (lc(v) === r.key ? to : v);
      return items.map(it => Object.assign({}, it, { vendor: put(it.vendor), backups: (it.backups || []).map(put).filter(v => v !== null) }));
    }
    // Each store that has the vendor: what it calls it, and whether HQ can rename it there.
    function atStores(r) {
      const to = V.to.trim();
      return stores().map(st => ({ st, name: hq.shortName(st), calls: calls(st, r.name) })).filter(x => x.calls).map(x => {
        const other = to && hq.vendorNames(x.st).some(n => n !== x.calls && lc(n) === lc(to)), can = V.mode === 'rename' && x.calls !== to && !other;
        return Object.assign(x, { other, can, tick: can && !!V.ticks[x.st.slug] });
      });
    }
    function stepHtml(r) {
      const to = V.to.trim(), used = r.libs.concat(r.ltos), at = atStores(r), out = V.mode === 'remove', ticked = at.filter(x => x.tick).length;
      const n = x => plural(x.main.length + x.back.length, 'item');
      const twice = V.mode === 'merge' ? used.reduce((t, x) => t + x.src.items.filter(it => { const v = [it.vendor].concat(it.backups || []).map(lc); return v.indexOf(r.key) >= 0 && v.indexOf(lc(to)) >= 0; }).length, 0) : 0;
      const li = list => '<ul class="su-list">' + list.map(x => '<li>' + x + '</li>').join('') + '</ul>';
      const items = used.length ? li(used.map(x => '<b>' + esc(srcName(x)) + '</b>: ' + (out ? 'off the backups of ' + namesHtml(x.back) : n(x)))) : '<p class="help">No item of a library or a running LTO has it.</p>';
      const S1 = q => esc(quote(q));
      let head, where;
      if (V.mode === 'rename') {
        head = 'Rename ' + S1(r.name) + ' to ' + S1(to);
        where = !at.length ? '<p class="help">No store has this vendor.</p>' : '<p class="help">A store keeps its own name unless you tick it, and HQ remembers what it calls it. A ticked store sees the rename in its Changes and can undo it.</p>' + at.map(x =>
          '<div class="vn-store">' + (x.can ? '<label class="check wide"><input type="checkbox" data-vntick="' + esc(x.st.slug) + '"' + (x.tick ? ' checked' : '') + '><span>Rename it at ' + esc(x.name) + ' too</span></label><p class="help">Calls it ' + S1(x.calls) + ' now.</p>'
            : '<b>' + esc(x.name) + '</b><p class="help">' + (x.other ? 'Has another vendor called ' + S1(to) + ', so its ' + S1(x.calls) + ' keeps its name.' : 'Calls it ' + S1(to) + ' already.') + '</p>') + '</div>').join('');
      } else if (out) {
        head = 'Remove ' + S1(r.name) + ' from HQ';
        where = '<p class="help">Nothing changes at a store' + (at.length ? ': ' + esc(at.map(x => x.name).join(', ')) + ' ' + (at.length === 1 ? 'keeps' : 'keep') + ' the vendor and its items' : '') + '. HQ forgets what they call it.</p>';
      } else {
        head = 'Merge ' + S1(r.name) + ' into ' + S1(to);
        const has = x => calls(x.st, to);
        where = '<p class="help">The stores keep their own vendors: nothing changes on their lists or orders.</p>' + (at.length ? li(at.map(x => '<b>' + esc(x.name) + '</b>: ' + (has(x)
          ? 'HQ uses its ' + S1(has(x)) + (lc(has(x)) === lc(x.calls) ? '' : '. Its ' + S1(x.calls) + ' stays there, only at the store') : 'HQ remembers its ' + S1(x.calls) + ' as ' + S1(to)) + '.')) : '');
      }
      return '<h2>' + head + '</h2><div><h3 class="lt-h3">' + (out ? 'What goes' : 'What gets the ' + (V.mode === 'merge' ? 'vendor ' : 'new name ') + S1(to)) + '</h3>' + items +
        (twice ? '<p class="help">' + plural(twice, 'item') + ' had both: ' + S1(to) + ' is there once.</p>' : '') + '</div><div><h3 class="lt-h3">At its stores</h3>' + where + '</div>' +
        '<div class="row-between" style="margin-top:4px">' + btn('vn-back', out ? 'Cancel' : 'Back') + btn('vn-save', out ? 'Remove it from HQ' : V.mode === 'merge' ? 'Merge them' : 'Rename it' + (ticked ? ', at ' + plural(ticked, 'store') + ' too' : ''),
          out ? 'danger' : 'primary', S.busy || V.stale === S.data) + '</div>' + (V.stale === S.data ? hq.STALE : '');
    }
    async function saveIt() {
      const r = rowOf(V.sel);
      if (!r || !V.check || S.busy || V.stale === S.data) return false;
      const how = V.mode, to = how === 'remove' ? null : V.to.trim(), had = S.data;
      const total = r.libs.reduce((t, x) => t + x.main.length + x.back.length, 0), what = ' (' + plural(total, 'item') + ')';
      const label = how === 'rename' ? 'Renamed vendor "' + r.name + '" to "' + to + '"' + what : how === 'merge' ? 'Merged vendor "' + r.name + '" into "' + to + '"' + what
        : 'Removed vendor "' + r.name + '" from the backups' + what;
      const at = atStores(r), ticked = at.filter(x => x.tick), used = r.libs.concat(r.ltos);
      let plan, sent;
      try {
        plan = ticked.map(x => {
          const v = x.st.tables.vendors.find(y => y.name === x.calls);
          return { st: x.st, out: CE.call(x.st.tables, 'commitSaveVendor', [Object.assign({}, v, { mode: 'edit', newName: to })]) };
        });
        sent = r.libs.map(x => hq.libPayload(x.src, swapped(x.src.items, r, to), label));
      } catch (err) { status('bad', err.message); return false; }
      const lto = { action: 'vendor', how, concept: V.concept, from: r.name, to, ltos: r.ltos.map(x => ({ id: x.src.id, version: x.src.version })) };
      // The rest of what the step named, for the line that says it's saved.
      const kept = how === 'remove' ? [] : at.filter(x => !x.tick && lc(x.calls) !== lc(to) && (how === 'rename' || !calls(x.st, to))).map(x => x.name);
      const also = (r.ltos.length ? ' Changed in ' + r.ltos.map(srcName).join(' and ') + ' too.' : '') + (kept.length ? ' HQ remembers what ' + kept.join(' and ') + (kept.length === 1 ? ' calls it.' : ' call it.') : '') +
        (how === 'remove' && at.length ? ' HQ forgot what its stores call it.' : '');
      V.sent = { to, at: used.map(x => ({ id: x.src.id, concept: x.src.concept, side: x.src.side, items: x.main.concat(x.back) })) };
      const ok = await hq.save(plan, 'vn-status', () => {
        // An LTO being written on the New LTO page keeps the vendor it had picked,
        // and what was picked for that vendor at each store; so does a setup.
        if (to && S.concept.rollout === V.concept) S.rows = swapped(S.rows, r, to);
        if (how === 'rename') carry(r.key, lc(to), ticked, to);
        open(to && lc(to));
      }, sent, lto);
      if (ok && also && !V.note) $('vn-status').textContent += also;
      if (S.data === had) V.stale = had;   // not read again: what's on screen can't be sent once more
      if (S.data && S.view === 'vendors') render();
      return ok;
    }

    // The choices made by hand on New LTO and in a setup, filed by HQ's name in
    // lower case: under the new one, and the name a ticked store has now.
    function carry(from, key, ticked, to) {
      const move = (m, k, k2) => { if (k !== k2 && m[k] !== undefined) { m[k2] = m[k]; delete m[k]; } };
      const su = S.su || {}, own = stores();
      for (const m of [S.map, su.map, su.days]) if (m) for (const st of own) move(m, st.slug + '|' + from, st.slug + '|' + key);
      if (S.concept.rollout === V.concept) for (const m of [S.newDays, S.daysFrom]) move(m, from, key);
      for (const x of ticked) for (const m of [S.map, su.map]) if (m) for (const k of Object.keys(m)) if (k.indexOf(x.st.slug + '|') === 0 && m[k] === x.calls) m[k] = to;
    }

    // ---- What isn't saved, and the presses ----
    function unsaved() {
      const r = V.mode && V.mode !== 'remove' && rowOf(V.sel);
      if (!r || !V.to.trim() || V.to.trim() === r.name) return null;
      return { what: (V.mode === 'merge' ? 'The merge of ' : 'The new name for ') + quote(r.name) + ' isn\'t saved.', save: () => {
        if (V.check) return saveIt();
        next();   // never saved without the step that names what changes
        status('bad', V.check ? 'Not saved yet: this is what changes. Check it, then save.' : 'Not saved: ' + $('vn-why').textContent);
        return false;
      } };
    }
    function start(mode, to) {
      drop();
      V.mode = mode; V.to = to || '';
      V.was = rowOf(V.sel).name;
      if (mode === 'remove') V.check = !mains(rowOf(V.sel)).length;
      status('', ''); renderPanel(); hq.showPanel('vn-panel');
      const f = $('vn-to') || $('vn-into'); if (f) f.focus();
    }
    function next() { V.check = ready(rowOf(V.sel)); renderPanel(); hq.showPanel('vn-panel'); }
    function click(t) {
      const sel = t.getAttribute('data-vnsel'), use = t.getAttribute('data-vnuse');
      if (sel != null) { open(sel); status('', ''); renderList(); renderPanel(); hq.showPanel('vn-panel'); return true; }
      if (use != null) { start('rename', use); return true; }
      if (t.id === 'vn-instead') { start('merge', taken(rowOf(V.sel)).name); return true; }
      if (t.id === 'vn-rename' || t.id === 'vn-merge' || t.id === 'vn-remove') { start(t.id.slice(3)); return true; }
      if (t.id === 'vn-cancel' || (t.id === 'vn-back' && V.mode === 'remove')) { drop(); status('', ''); renderPanel(); return true; }
      if (t.id === 'vn-next') { next(); return true; }
      if (t.id === 'vn-back') { V.check = false; status('', ''); renderPanel(); return true; }
      if (t.id === 'vn-save') { saveIt(); return true; }
      return false;
    }
    function typed() { const r = rowOf(V.sel); $('vn-why').innerHTML = whyHtml(r); $('vn-next').disabled = !ready(r); }
    function change(t) {
      if (t.id === 'vn-concept') {
        const to = t.value;
        t.value = V.concept;
        Promise.resolve(hq.letGo()).then(ok => { if (ok) { V.concept = to; V.q = ''; open(null); status('', ''); render(); } });
        return true;
      }
      if (t.id === 'vn-into') { V.to = t.value; typed(); return true; }
      const tick = t.getAttribute('data-vntick');
      if (tick == null) return false;
      V.ticks[tick] = t.checked; renderPanel();
      const again = document.querySelector('[data-vntick="' + tick + '"]'); if (again) again.focus();
      return true;
    }
    function input(t) {
      if (t.id === 'vn-q') { V.q = t.value; renderList(); return true; }
      if (t.id === 'vn-to') { V.to = t.value; typed(); return true; }
      return false;
    }

    return { render, click, change, input, unsaved, drop, status };
  }

  root.HQVendors = { create };
})(typeof window !== 'undefined' ? window : this);
