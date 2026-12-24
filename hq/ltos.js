// HQ's LTOs page (schema v14, docs/MOG_LTO_Spec.md): every LTO HQ sent to a
// concept's stores, where it stands at each one, and what HQ can do with it
// while it runs: send it to more stores, make it standard (its items go into
// the concept library), end it (its items made inactive) or roll it back
// (its items deleted, as if never sent: apart from the rest, the LTO's name
// typed first). Approved mockup: the "MOG HQ
// redesign" canvas, board "HQ · LTOs". Since schema v47 (HQ audit 17 and 18)
// a running one can be edited, and a finished one archived.
//
// Each store's change is worked out by catalogEdit.js (commitHqLto,
// commitHqRollout for more stores) and saved with the page's own save: every
// store or none, the LTO's record in the same transaction (mog_hq_apply's
// fifth argument), one change per store that the store can undo. Where an
// LTO stands at a store is read from that store's own rows
// (CatalogEdit.ltoStoreState), so a KM's setup or Undo shows here at once.
//
// index.html hands create() the helpers it shares (the store picker's
// vendor rows, rolloutPlan, save...), as warehouse.js gets rpc.
(function (root) {
  'use strict';

  const STATUS = { running: ['Running', 'ok'], ended: ['Ended', ''], rolledback: ['Rolled back', ''], standard: ['Made standard', 'blue'] };

  function create(hq) {
    const { CE, $, esc, plural, lc } = hq;
    // A list in a sentence: "A, B and C" (six names at most, then "and N more").
    const few = names => (names.length > 6 ? names.slice(0, 5).join(', ') + ' and ' + (names.length - 5) + ' more'
      : names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names.join(''));
    const L = { sel: null, filter: 'running', confirm: null, typed: '', more: {}, concept: null, q: '', archived: false, otherSide: false, tests: false,
                edit: null, note: '', stale: null };
    const canChange = () => hq.S.data.schema >= 47;

    const all = () => hq.S.data.ltos;
    const ofConcept = () => all().filter(l => l.concept === L.concept);
    const byId = id => all().find(l => l.id === id) || null;
    const who = by => String(by || '').replace(/^HQ · /, '');
    const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    const whenLong = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
    const isTest = rec => rec.stores.length > 0 && rec.stores.every(x => { const st = hq.storeBy(x.slug); return st && st.isTest; });
    const itemNames = rec => rec.items.map(it => it.name);

    // A fresh id, made here so the items can carry it in the same save.
    function newId() {
      const c = root.crypto;
      const r = c && c.randomUUID ? c.randomUUID().replace(/-/g, '') : Date.now().toString(36) + Math.random().toString(36).slice(2, 14);
      return 'lto_' + r.toLowerCase();
    }

    // Where the LTO stands at one store, from that store's rows.
    function storeRow(rec, x) {
      const st = hq.storeBy(x.slug);
      const row = (tag, cls, detail) => ({ st, slug: x.slug, name: st ? hq.shortName(st) : x.slug, tag, cls, detail });
      if (!st) return row('Gone', '', 'This store is no longer on MOG.');
      if (st.archivedAt) return row('Archived', '', 'On the Stores page. It keeps the items it has.');
      if (!hq.usable(st)) return row('Not reachable', '', 'Its editor isn\'t on the app, so HQ can\'t read it.');
      if (rec.status === 'standard') return row('Standard', 'blue', 'Now the store\'s own items.');
      const s = CE.ltoStoreState(st.tables, rec.id, rec.takenOut);
      if (!s.items.length) {
        return rec.status === 'rolledback' ? row('Removed', '', 'Rolled back by ' + who(rec.statusBy) + '. The store can undo it in its own Changes.')
          : row('Removed', '', x.changeId ? 'Deleted at the store.' : 'It already had these items, so nothing was added.');
      }
      if (rec.status === 'ended' && s.inactive < s.items.length) return row('Active again', 'warn', 'Made active again since the end: at the store, or by a setup in HQ.');
      if (s.setup) {
        const need = s.items.filter(i => i.state === 'setup').map(i => i.name + ' (' + [i.par === '' ? 'no par' : '', i.area ? '' : 'no storage area'].filter(Boolean).join(', ') + ')');
        return row('Needs setup', 'warn', few(need) + '. Shown at the top of the store\'s Items page.');
      }
      if (s.inactive === s.items.length) return row('Inactive', '', 'Off the count list. Par and order history kept. Active again, it needs a storage area.');
      const one = s.items.length === 1 && s.items[0];
      return row('Set up', 'ok', one && one.state === 'ready' ? 'Par ' + one.par + ', ' + one.area : plural(s.ready, 'item') + ' set up' + (s.inactive ? ', ' + s.inactive + ' inactive' : ''));
    }
    function progress(rec) {
      if (rec.status !== 'running') return STATUS[rec.status][0] + ' at ' + plural(rec.stores.length, 'store');
      const at = rec.stores.map(x => storeRow(rec, x)).filter(r => r.tag !== 'Archived');
      return at.filter(r => r.tag === 'Set up').length + ' of ' + plural(at.length, 'store') + ' set up';
    }

    // ---- What each action does at each store ----
    function planFor(rec, action) {
      return rec.stores.map(x => {
        const st = hq.storeBy(x.slug);
        if (!st || !hq.usable(st)) return { st: st || { slug: x.slug, location: x.slug }, error: 'not reachable' };
        try {
          return { st, out: CE.call(st.tables, 'commitHqLto', [{ action, lto: rec.id, name: rec.name,
            vendorsAdded: x.vendorsAdded, backupsAdded: x.backupsAdded, takenOut: rec.takenOut }]) };
        } catch (err) { return { st, error: err.message }; }
      });
    }
    // What a step does to items that aren't in the LTO's list, by store: ones an
    // edit took out still carry its id, and a store may have renamed one.
    const perStore = (plan, namesOf) => plan.filter(p => p.out && namesOf(p.out.result).length).map(p => few(namesOf(p.out.result)) + ' at ' + hq.shortName(p.st)).join('; ');
    const unlisted = (rec, plan) => perStore(plan, r => r.items.filter(n => !rec.items.some(it => lc(it.name) === lc(n))));
    // Make it standard: its items into the library of each side it reached.
    function standardLibraries(rec) {
      const sides = [];
      for (const x of rec.stores) { const st = hq.storeBy(x.slug); if (st && !st.isTest && st.side && sides.indexOf(st.side) < 0) sides.push(st.side); }
      return sides.map(side => {
        const key = hq.libKey(rec.concept, side), lib = hq.libraryOf(key);
        try {
          const r = CE.libraryAdd(lib.items, rec.items);
          return { key, r, payload: r.added.length ? hq.libPayload(lib, r.items, 'LTO "' + rec.name + '" made standard: added ' + plural(r.added.length, 'item')) : null };
        } catch (err) { return { key, error: err.message }; }
      });
    }
    // In three: the side or sides it went to, the other side, the test stores.
    function moreStores(rec) {
      const sent = new Set(rec.stores.map(x => x.slug)), can = hq.storesOf(rec.concept).filter(st => hq.usable(st) && !sent.has(st.slug));
      const sides = rec.stores.map(x => hq.storeBy(x.slug)).filter(Boolean).map(st => st.side), real = can.filter(st => !st.isTest);
      return { same: real.filter(st => sides.indexOf(st.side) >= 0), other: real.filter(st => sides.indexOf(st.side) < 0), tests: can.filter(st => st.isTest) };
    }

    // ---- Edit a running LTO (HQ audit 18) ----
    // base: the LTO as it was when what's typed began. A row's `of` is its item
    // there; a row without one is new, and one of base's items on no row is taken out.
    const FIELDS = ['name', 'pack', 'notes', 'vendor'];
    const tidy = v => String(v == null ? '' : v).trim();
    const rowOf = it => ({ name: tidy(it.name), pack: tidy(it.pack), notes: tidy(it.notes), vendor: tidy(it.vendor), backups: (it.backups || []).slice(), of: it });
    const asText = r => JSON.stringify(FIELDS.map(f => tidy(r[f])).concat([r.backups || []]));
    // A new row nothing is typed in yet isn't one.
    const rowsIn = e => e.rows.filter(r => r.of || FIELDS.some(f => tidy(r[f])) || r.backups.length);
    const differs = e => tidy(e.name) !== e.base.name || rowsIn(e).map(asText).join() !== e.base.items.map(asText).join();
    // The LTO's items as the edit leaves them; throws what's wrong. An item keeps
    // its older names, so a store that undid a rename is still found.
    function editedItems(e) {
      if (!tidy(e.name)) throw new Error('Name the LTO.');
      const rows = rowsIn(e);
      if (!rows.length) throw new Error('An LTO keeps at least one item. To stop it, use End this LTO.');
      if (rows.length > 200) throw new Error('An LTO holds at most 200 items.');
      let items;
      try { items = CE.cleanLibrary(rows.map(r => Object.assign({}, r, { was: null }))); }
      catch (err) { throw new Error(err.message.replace('is in the library twice', 'is listed twice')); }
      // A new row with the name of an item taken out is that item.
      const free = e.base.items.filter(it => !rows.some(r => r.of === it));
      return items.map((it, i) => {
        const of = rows[i].of || free.find(x => lc(x.name) === lc(it.name)) || null;
        const was = !of ? [] : (of.was || []).filter(n => lc(n) !== lc(it.name)).concat(lc(of.name) === lc(it.name) ? [] : [of.name]);
        return { of, item: was.length ? Object.assign(it, { was }) : it };
      });
    }
    // Someone else saved this LTO, or our own answer was lost: what was typed
    // goes over what's there now, never the older rest of it.
    function settle() {
      const e = L.edit, rec = e && byId(e.base.id);
      if (!e || !hq.S.data || (rec && rec.status === 'running' && rec.version === e.base.version)) return;
      if (!rec || rec.status !== 'running') {
        L.edit = null;
        if (differs(e)) L.note = '“' + e.base.name + '” ' + (rec ? 'was ' + STATUS[rec.status][0].toLowerCase() + ' by ' + who(rec.statusBy) : 'is gone') + ' meanwhile, so your edit wasn\'t saved. It had: ' +
          tidy(e.name) + '; ' + rowsIn(e).filter(r => !r.of || asText(r) !== asText(r.of)).map(r => [r.name, r.pack, r.vendor, r.notes].map(tidy).filter(Boolean).join(', ')).join('; ') + '.';
        return;
      }
      // The same item there: the one whose names go on from its own (renamed there,
      // it has more of them, and its old name may be another item's now), else the
      // same name, else an older one.
      const used = new Set(), now = new Map(), trail = x => (x.was || []).concat(x.name).map(lc);
      const long = list => list.slice().sort((a, b) => trail(b).length - trail(a).length);
      for (const same of [(it, x) => trail(it).every((n, i) => trail(x)[i] === n), (it, x) => lc(x.name) === lc(it.name), (it, x) => trail(x).indexOf(lc(it.name)) >= 0]) {
        for (const it of long(e.base.items)) {
          const x = !now.has(it) && long(rec.items).find(y => !used.has(y) && same(it, y));
          if (x) { now.set(it, x); used.add(x); }
        }
      }
      e.rows = e.rows.map(r => {
        const was = r.of, x = was ? now.get(was) : rec.items.find(y => !used.has(y) && lc(y.name) === lc(tidy(r.name)));
        if (!x) return was && asText(r) === asText(was) ? null : Object.assign(r, { of: null });   // taken out there: only what I changed stays, as a new one
        used.add(x);
        if (was) {
          for (const f of FIELDS) if (tidy(r[f]) === tidy(was[f])) r[f] = tidy(x[f]);
          if (JSON.stringify(r.backups) === JSON.stringify(was.backups || [])) r.backups = (x.backups || []).slice();
        }
        return Object.assign(r, { of: x });
      }).filter(Boolean).concat(rec.items.filter(x => !used.has(x)).map(rowOf));
      if (tidy(e.name) === e.base.name) e.name = rec.name;
      e.base = rec; e.check = false;
      if (differs(e)) e.note = 'This LTO was saved meanwhile, by ' + who(rec.editedBy || rec.createdBy) + '. What you typed is still here, over what it is now: check it before you save.';
      else L.edit = null;
    }
    // Each store's change: its share of the new items as a send works it out
    // (its vendors too), then the edits at the items it has.
    function editPlan(rec, e, items) {
      const at = rec.stores.map(x => hq.storeBy(x.slug) || { slug: x.slug, location: x.slug }), good = at.filter(st => st.tables && hq.usable(st));
      const add = items.filter(x => !x.of).map(x => x.item), sent = add.length ? hq.rolloutPlan(add, tidy(e.name), good, rec.id) : null;
      const edits = e.base.items.map(it => { const x = items.find(y => y.of === it); return { was: it, now: x ? x.item : null }; });
      const names = [].concat.apply([], e.base.items.concat(items.map(x => x.item)).map(it => [it.vendor].concat(it.backups || [])));
      return at.map(st => {
        if (good.indexOf(st) < 0) return { st, error: 'HQ can\'t reach it.' };
        const share = sent && sent.find(p => p.st === st);
        if (share && share.error) return { st, error: share.error };
        const vendors = {};
        for (const v of names) vendors[lc(v)] = hq.vendorAt(st, v);
        try {
          return { st, links: share ? share.links : [], out: CE.call(st.tables, 'commitHqLto', [{ action: 'edit', lto: rec.id, name: tidy(e.name), items: edits, vendors, add: share ? share.share : null, takenOut: e.base.takenOut }]) };
        } catch (err) { return { st, error: err.message }; }
      });
    }
    const whyNot = e => { try { editedItems(e); return differs(e) ? '' : 'Nothing is changed yet.'; } catch (err) { return err.message; } };
    function editHtml(rec) {
      const e = L.edit, note = e.note ? '<div class="note-box warn" role="status">' + esc(e.note) + '</div>' : '';
      const card = (title, body) => '<div class="confirm" role="region" aria-label="' + esc(title) + '"><div class="confirm-title">' + esc(title) + '</div>' + note + body + '</div>';
      if (!e.check) {
        const why = whyNot(e);
        return card('Edit ' + rec.name, '<label class="field" style="max-width:420px">LTO name<input id="lt-ename" data-ename maxlength="80" value="' + esc(e.name) + '"></label>' +
          hq.itemRowsHtml(e.rows, rec.concept, 'e') +
          '<div><button type="button" class="btn small" data-lto-eadd>+ Add an item</button></div>' +
          '<p class="help" style="margin:0">A new item goes to the stores this LTO is at, with no par and no storage area. One you remove becomes inactive there: its par stays, its storage area goes. Put back, it keeps its par and the store\'s own pack and vendors, and needs a storage area again. No other par or storage area is touched.</p>' +
          '<div class="row-between" style="margin-top:0"><button type="button" class="btn" data-lto-cancel>Cancel</button><span class="help" id="lt-ewhy" style="margin:0">' + esc(why) + '</span>' +
          hq.btn('lt-enext', 'See what changes', 'primary', !!why) + '</div>');
      }
      const items = editedItems(e), add = items.filter(x => !x.of).map(x => x.item), plan = L.plan = editPlan(rec, e, items), stale = L.stale === hq.S.data;
      const good = plan.filter(p => p.out), n = good.filter(p => p.out.ops.length).length;
      const li = list => '<ul class="su-list" style="margin:0">' + list.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>';
      return card('What changes', (tidy(e.name) !== e.base.name ? '<p>The LTO is called <b>' + esc(tidy(e.name)) + '</b>, in HQ and at its stores.</p>' : '') +
        (add.length ? '<h3 class="lt-h3" style="margin-bottom:0">Vendor at each store, for the new ' + (add.length === 1 ? 'item' : 'items') + '</h3>' + hq.vendorRowsHtml(add, good.map(p => p.st)) : '') +
        '<div>' + plan.map(p => {
          const r = p.out && p.out.result, guess = !r ? [] : items.map(x => x.item.vendor).concat(...items.map(x => x.item.backups)).filter((v, i, a) => a.indexOf(v) === i)
            .filter(v => hq.vendorAt(p.st, v) && !hq.vendorAt(p.st, v, true) && r.did.some(t => t.indexOf(hq.vendorAt(p.st, v)) >= 0) && !(p.links || []).some(l => l.hqName === v));
          return '<div class="prow"><b>' + esc(hq.shortName(p.st)) + (p.st.archivedAt ? ' <span class="tag">Archived</span>' : '') + '</b>' + (p.error ? '<span class="bad">' + esc(p.error) + '</span>' : '<span>' +
            (r.did.length ? li(r.did) : 'Nothing changes here.') +
            (r.missing.length ? '<span class="tag warn" style="margin-top:6px;height:auto;padding:3px 8px;white-space:normal">' + esc(r.missing.map(v => hq.shortName(p.st) + ' has no ' + v + ': add it on the Vendors page first').join('. ')) + '</span><span class="help"> Saved without it, the item there stays with the vendors it has, and a later edit here won\'t move it: only the store\'s Manage will.</span>' : '') +
            r.guessed.map(g => '<div class="help">“' + esc(g.here) + '” is taken for ' + esc(g.was) + ' there: it\'s the only item of this LTO left over, so check it.</div>').join('') +
            guess.map(v => '<div class="help">“' + esc(hq.vendorAt(p.st, v)) + '” is taken for ' + esc(v) + ' there: only the name is close, so check it.</div>').join('') +
            (r.kept.length ? '<div class="muted" style="margin-top:6px">Stays as the store has it:' + li(r.kept) + '</div>' : '') + '</span>') + '</div>';
        }).join('') + '</div>' +
        '<p class="help" style="margin:0">Every store or none. ' + (n ? 'Each store sees one change by HQ · ' + esc(hq.S.name) + ' that it can undo in its own Changes.' : 'No store has anything to change.') + '</p>' +
        '<div class="row-between" style="margin-top:0">' + hq.btn('lt-eback', 'Back') +
        hq.btn('lt-esave', n ? 'Save it, at ' + plural(n, 'store') : 'Save it', 'primary', hq.S.busy || stale || plan.some(p => p.error)) + '</div>' + (stale ? hq.STALE : ''));
    }
    async function saveEdit() {
      const e = L.edit, rec = e && byId(e.base.id), had = hq.S.data;
      if (!rec || !e.check || hq.S.busy || L.stale === had || L.plan.some(p => p.error)) return false;
      const list = editedItems(e), items = list.map(x => x.item);
      // Taken out, now or before, by every name it had: its row at a store keeps the LTO's id.
      const takenOut = [].concat(e.base.takenOut || [], ...e.base.items.filter(it => !list.some(x => x.of === it)).map(it => (it.was || []).concat(it.name)))
        .filter((n, i, a) => a.findIndex(m => lc(m) === lc(n)) === i && !items.some(it => lc(it.name) === lc(n)));
      const lto = { action: 'edit', id: rec.id, version: e.base.version, name: tidy(e.name), items, takenOut,
        stores: L.plan.filter(p => p.out.result.vendorsAdded.length || p.out.result.backupsAdded.length)
          .map(p => ({ slug: p.st.slug, vendorsAdded: p.out.result.vendorsAdded, backupsAdded: p.out.result.backupsAdded })) };
      const ok = await hq.save(L.plan, 'lt-status', () => { L.edit = null; hq.S.map = {}; }, null, lto);
      if (hq.S.data === had) L.stale = had;   // not read again: the same edit can't be sent once more
      if (hq.S.data && hq.S.view === 'ltos') render();
      return ok;
    }
    function unsaved() {
      const e = L.edit;
      if (!e || !differs(e)) return null;
      return { what: 'What you changed in “' + e.base.name + '” isn\'t saved.', save: () => {
        if (e.check) return saveEdit();
        next();   // never saved without the step that names what changes
        status('bad', e.check ? 'Not saved yet: this is what changes. Check it, then save.' : 'Not saved: ' + whyNot(e));
        return false;
      } };
    }
    function drop() { L.edit = null; }
    function next() { L.edit.check = !whyNot(L.edit); L.edit.note = ''; renderDetail(); const el = $('lt-detail'); if (el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }
    function typed() { const why = whyNot(L.edit); $('lt-ewhy').textContent = why; $('lt-enext').disabled = !!why; }

    function confirmHtml(rec) {
      const names = itemNames(rec), stores = rec.stores.map(x => hq.storeBy(x.slug)).filter(Boolean).map(hq.shortName);
      const everyOrNone = 'Every store or none. Each store sees one change by HQ · ' + hq.S.name + ' that it can undo in its own Changes.';
      let title = '', lines = [], warn = '', extra = '', foot = '', cta = '', danger = false, ok = true;
      if (L.confirm === 'end') {
        const plan = planFor(rec, 'end');
        L.plan = plan; L.libs = null;
        title = 'End ' + rec.name + '?';
        lines = [few(names) + (names.length === 1 ? ' becomes' : ' become') + ' inactive at ' + few(stores) + ': off the count list and out of the storage area, with the par and order history kept.',
                 'If it comes back, each store makes it active again from Items, Inactive, with its par, and gives it a storage area.'];
        const also = unlisted(rec, plan), left = perStore(plan, r => r.left);
        if (also) lines.push('Inactive too, under a name that isn\'t in the list above: ' + also + '.');
        if (left) lines.push('An edit took these out and the store made them active again, so they stay: ' + left + '.');
        foot = everyOrNone; cta = 'End it at ' + plural(stores.length, 'store');
        ok = !plan.some(p => p.error);
      } else if (L.confirm === 'rollback') {
        const plan = planFor(rec, 'rollback');
        L.plan = plan; L.libs = null;
        const vendors = [];
        for (const x of rec.stores) for (const v of (x.vendorsAdded || [])) if (!vendors.some(w => lc(w) === lc(v))) vendors.push(v);
        const setUp = rec.stores.filter(x => { const st = hq.storeBy(x.slug); return st && hq.usable(st) &&
          CE.ltoStoreState(st.tables, rec.id).items.some(i => i.par !== '' || i.area); }).map(x => hq.shortName(hq.storeBy(x.slug)));
        title = 'Roll back ' + rec.name + ' at ' + plural(stores.length, 'store') + '?';
        lines = [few(names) + (names.length === 1 ? ' is' : ' are') + ' deleted at ' + few(stores) + ', as if never sent.',
                 vendors.length ? 'Vendors it added (' + few(vendors) + ') go too, where no other item uses them.' : 'This LTO added no vendors.'];
        const also = unlisted(rec, plan);
        if (also) lines.push('Deleted too, with their pars, under a name that isn\'t in the list above (taken out by an edit, or renamed at the store): ' + also + '.');
        if (rec.stores.some(x => (x.backupsAdded || []).length)) lines.push('Backup vendors it gave items a store already had come off again.');
        if (setUp.length) warn = few(setUp) + (setUp.length === 1 ? ' already set it up' : ' already set them up') + ' (a par or a storage area). Rolling back deletes that too; the store gets it back with Undo in its own Changes.';
        extra = '<label class="field"><span>Type <b>' + esc(rec.name) + '</b> to confirm</span><input id="lt-rb-confirm" data-lto-typed autocomplete="off" spellcheck="false" value="' + esc(L.typed) + '"></label>';
        foot = everyOrNone; cta = 'Roll back at ' + plural(stores.length, 'store'); danger = true;
        ok = !plan.some(p => p.error) && typedOk(rec);
        L.canRollBack = !plan.some(p => p.error);
      } else if (L.confirm === 'standard') {
        const plan = planFor(rec, 'standard'), libs = standardLibraries(rec);
        L.plan = plan; L.libs = libs.filter(x => x.payload).map(x => x.payload);
        title = 'Make ' + rec.name + ' standard?';
        if (!libs.length) lines = ['The TEST store has no library: its items just stop being LTO items.'];
        else {
          // Each library by name: what it gains, and what it has already (libraryAdd leaves those rows alone).
          for (const x of libs) if (x.r) {
            const lib = hq.libName(x.key) + ' library';
            if (x.r.added.length) lines.push('Added to the ' + lib + ': ' + x.r.added.join(', ') + '. With the pack, vendors and notes of this LTO.');
            if (x.r.kept.length) lines.push('In the ' + lib + ' already: ' + x.r.kept.join(', ') + '. The library keeps its own pack, vendors and notes for ' + (x.r.kept.length === 1 ? 'it' : 'them') + '; nothing from the LTO is copied.');
          }
          lines.push(names.length === 1 ? 'At each store it stops being an LTO item: its chip goes, and ending this LTO can no longer touch it. Its par, vendors and storage area there stay.'
                     : 'At each store they stop being LTO items: their chips go, and ending this LTO can no longer touch them. Their pars, vendors and storage areas there stay.');
        }
        const also = unlisted(rec, plan);
        if (also) lines.push('The same goes for ' + also + ': taken out by an edit, or renamed at the store. ' + (libs.length ? 'Not added to a library.' : ''));
        const bad = libs.find(x => x.error);
        if (bad) warn = hq.libName(bad.key) + ': ' + bad.error;
        foot = 'The LTO stays in this list as Made standard.'; cta = 'Make it standard';
        ok = !plan.some(p => p.error) && !bad;
      } else if (L.confirm === 'more') {
        const m = moreStores(rec), can = m.same.concat(m.other, m.tests), picked = can.filter(st => L.more[st.slug]);
        title = 'Send ' + rec.name + ' to more stores';
        lines = [can.length ? 'Pick the stores to add. Each gets the items with no par and no storage area, at the top of its Items page.' : 'Every ' + hq.conceptName(rec.concept) + ' store has it already.'];
        const tiles = list => '<div class="tiles" style="margin-top:4px">' + list.map(st => '<button type="button" class="tile" data-lto-more="' + esc(st.slug) + '" aria-pressed="' + !!L.more[st.slug] + '">' +
            '<span class="box">' + hq.TICK + '</span><span class="tile-text"><span class="tile-name">' + esc(hq.shortName(st)) + '</span>' +
            '<span class="tile-meta">' + esc(st.isTest ? 'TEST' : st.side || '') + '</span></span></button>').join('') + '</div>';
        const more = (key, text) => '<button type="button" class="btn small" data-lto-list="' + key + '">' + esc(text) + '</button>';
        const others = Array.from(new Set(m.other.map(st => st.side || 'other')));
        extra = (m.same.length ? tiles(m.same) : can.length ? '<p class="help" style="margin:0">Every store of the side it went to has it already.</p>' : '') +
          (L.otherSide && m.other.length ? tiles(m.other) : '') + (L.tests && m.tests.length ? tiles(m.tests) : '') +
          (!(m.other.length && !L.otherSide) && !(m.tests.length && !L.tests) ? '' : '<div class="actions">' +
            (m.other.length && !L.otherSide ? more('otherSide', 'Show the ' + others.join(' and ') + ' stores too (' + m.other.length + ')') : '') +
            (m.tests.length && !L.tests ? more('tests', 'Show test stores (' + m.tests.length + ')') : '') + '</div>');
        if (picked.length) {
          const plan = hq.rolloutPlan(rec.items, rec.name, picked, rec.id);
          L.plan = plan; L.libs = null;
          extra += '<h3 class="lt-h3">Vendor at each store</h3>' + hq.vendorRowsHtml(rec.items, picked) +
                   '<h3 class="lt-h3">What each store gets</h3>' + hq.previewHtml(plan, '');
          ok = !!plan && !plan.some(p => p.error);
        } else { L.plan = null; ok = false; }
        foot = can.length ? 'Every store or none.' : ''; cta = picked.length ? 'Send to ' + plural(picked.length, 'store') : 'Pick stores first';
      }
      return '<div class="confirm" role="region" aria-label="' + esc(title) + '"><div class="confirm-title">' + esc(title) + '</div>' +
        lines.map(t => '<p>' + esc(t) + '</p>').join('') + (warn ? '<p class="warnbox">' + esc(warn) + '</p>' : '') + extra +
        (foot ? '<p class="help" style="margin:0">' + esc(foot) + '</p>' : '') +
        '<div class="actions"><button type="button" class="btn ' + (danger ? 'danger' : 'primary') + '" data-lto-go' + (ok && !hq.S.busy ? '' : ' disabled') + '>' + esc(cta) + '</button>' +
        '<button type="button" class="btn" data-lto-cancel>Cancel</button></div></div>';
    }

    // ---- The page ----
    function render() {
      if (!L.concept) L.concept = hq.S.concept.rollout || hq.conceptKeys()[0];
      $('lt-concept').innerHTML = '<span class="mark">' + hq.markHtml(L.concept) + '</span><label class="select"><span class="sr">Concept</span><select data-lto-concept>' +
        hq.conceptKeys().map(k => { const n = all().filter(l => l.concept === k).length;
          return '<option value="' + esc(k) + '"' + (k === L.concept ? ' selected' : '') + '>' + esc(hq.conceptName(k)) + (n ? ' · ' + plural(n, 'LTO') : '') + '</option>'; }).join('') +
        '</select>' + hq.CHEV + '</label>';
      $('lt-cols').innerHTML = '<div class="card list-card lt-list"><div class="list-tools"><label class="search"><span class="sr">Search LTOs and their items</span>' + hq.SEARCH +
        '<input id="lt-q" value="' + esc(L.q) + '" placeholder="Search LTOs and items"></label></div><div role="list" id="lt-list"></div></div><section class="card lt-detail" id="lt-detail" aria-labelledby="lt-name"></section>';
      settle();
      if (L.edit) L.sel = L.edit.base.id;
      renderList();
      renderDetail();
    }
    function renderList() {
      const put = ofConcept().filter(l => l.archivedAt), hit = l => !lc(L.q) || [l.name].concat(itemNames(l)).some(n => lc(n).indexOf(lc(L.q)) >= 0);
      const list = ofConcept().filter(l => (L.archived || !l.archivedAt) && hit(l)), running = list.filter(l => l.status === 'running');
      const shown = list.filter(l => L.filter === 'all' || (L.filter === 'running') === (l.status === 'running'));
      $('lt-archived').innerHTML = put.length ? '<button type="button" class="btn small" data-lto-archived aria-pressed="' + L.archived + '">' + (L.archived ? 'Hide archived' : 'Show archived (' + put.length + ')') + '</button>' : '';
      $('lt-filters').innerHTML = [['running', 'Running · ' + running.length], ['finished', 'Finished · ' + (list.length - running.length)], ['all', 'All · ' + list.length]]
        .map(f => '<button type="button" class="pill" data-lto-filter="' + f[0] + '" aria-pressed="' + (L.filter === f[0]) + '">' + esc(f[1]) + '</button>').join('');
      const was = L.sel;
      if (!L.edit && !shown.some(l => l.id === L.sel)) { L.sel = shown.length ? shown[0].id : null; L.confirm = null; }   // what's being edited stays open
      $('lt-list').innerHTML = shown.map(l => { const st = STATUS[l.status] || ['', ''];
        return '<button type="button" class="lrow" role="listitem" data-lto-sel="' + esc(l.id) + '" aria-current="' + (l.id === L.sel) + '">' +
          '<span class="t"><span class="n">' + esc(l.name) + (isTest(l) ? ' <span class="tag">TEST</span>' : '') + '</span>' +
          '<span class="s"><span class="tag ' + st[1] + '">' + esc(st[0]) + '</span>' + (l.archivedAt ? ' <span class="tag">Archived</span>' : '') + ' ' + esc(when(l.createdAt) + ' · ' + plural(l.items.length, 'item') + ' · ' + plural(l.stores.length, 'store')) + '</span>' +
          '<span class="s">' + esc(progress(l)) + '</span></span></button>'; }).join('') ||
        '<p class="empty" style="margin:16px 18px">' + (list.length ? 'None here.' : ofConcept().length ? (L.q ? 'No LTO or item matches.' : 'None here.') : 'No ' + esc(hq.conceptName(L.concept)) + ' LTO yet. Send one from New LTO.') + '</p>';
      return was !== L.sel;
    }
    function renderDetail() {
      const rec = byId(L.sel);
      $('lt-detail').innerHTML = (L.note ? '<div class="note-box warn" role="status">' + esc(L.note) + '</div>' : '') + (rec ? detailHtml(rec) : '<p class="muted" style="margin:0">Pick an LTO.</p>');
    }
    function detailHtml(rec) {
      const st = STATUS[rec.status] || ['', ''];
      const rows = rec.stores.map(x => storeRow(rec, x));
      const vendors = [];
      for (const x of rec.stores) for (const v of (x.vendorsAdded || [])) if (!vendors.some(w => lc(w) === lc(v))) vendors.push(v);
      const status = rec.status !== 'running'
        ? '<p class="muted" style="margin:0">' + esc(st[0] + ' ' + whenLong(rec.statusAt) + ' by ' + who(rec.statusBy) + '. Each store can undo it in its own Changes.') + '</p>' +
          (!canChange() ? '' : '<div class="actions" style="align-items:center"><button type="button" class="btn" data-lto-put="' + (rec.archivedAt ? 'unarchive">Bring back' : 'archive">Archive') + '</button><span class="help" style="margin:0">' +
            esc(rec.archivedAt ? 'Archived ' + when(rec.archivedAt) + ' by ' + who(rec.archivedBy) + '.' : 'Takes it out of this list. Nothing changes at a store, and you can bring it back.') + '</span></div>')
        : '<div class="actions" role="group" aria-label="What to do with this LTO">' +
          (canChange() ? '<button type="button" class="btn" data-lto-edit>Edit</button>' : '') +
          '<button type="button" class="btn" data-lto-act="more">Send to more stores</button>' +
          '<button type="button" class="btn" data-lto-act="standard">Make it standard</button>' +
          '<button type="button" class="btn" data-lto-act="end">End this LTO</button></div>';
      // Away from the others: it deletes, and asks for the LTO's name.
      const danger = rec.status !== 'running' ? '' : '<div class="danger-zone"><h3 class="lt-h3">Roll back</h3>' +
        '<p class="help" style="margin:0">Deletes this LTO\'s items at its stores, with the pars and storage areas set up there. To stop it and keep the pars, use End this LTO.</p>' +
        (L.confirm === 'rollback' ? confirmHtml(rec) : '<button type="button" class="btn danger-line" data-lto-act="rollback">Roll back this LTO</button>') + '</div>';
      const head = '<div><div class="actions" style="align-items:center"><h2 id="lt-name">' + esc(rec.name) + '</h2><span class="tag ' + st[1] + '">' + esc(st[0]) + '</span>' +
          (isTest(rec) ? '<span class="tag">TEST store only</span>' : '') + '</div>' +
        '<p class="help">Sent ' + esc(whenLong(rec.createdAt)) + ' by ' + esc(who(rec.createdBy)) + '.' + (rec.editedAt ? ' Edited ' + esc(whenLong(rec.editedAt)) + ' by ' + esc(who(rec.editedBy)) + '.' : '') + '</p></div>';
      if (L.edit) return head + editHtml(rec);
      return head + status + (L.confirm && L.confirm !== 'rollback' && rec.status === 'running' ? confirmHtml(rec) : '') +
        '<div><h3 class="lt-h3">Items</h3><div class="scroll"><table><thead><tr><th>Item</th><th>Pack</th><th>Main vendor</th><th>Backups</th></tr></thead><tbody>' +
        rec.items.map(it => '<tr><td><b>' + esc(it.name) + '</b></td><td>' + esc(it.pack) + '</td><td>' + esc(it.vendor) + '</td><td class="muted">' + esc((it.backups || []).join(', ') || 'None') + '</td></tr>').join('') +
        '</tbody></table></div>' + (vendors.length ? '<p class="help">Vendors this LTO added: ' + esc(few(vendors)) + '. A roll back takes each one off again where no other item uses it.</p>' : '') + '</div>' +
        '<div><h3 class="lt-h3">At each store</h3><div class="lt-stores">' + rows.map(r => '<div class="prow"><b>' + esc(r.name) +
          (r.st && r.st.isTest ? ' <span class="tag">TEST</span>' : '') + '</b><span><span class="tag ' + r.cls + '">' + esc(r.tag) + '</span> ' + esc(r.detail) + '</span></div>').join('') + '</div></div>' + danger;
    }

    // ---- Saving an action ----
    async function go() {
      const rec = byId(L.sel);
      if (!rec || !L.confirm || hq.S.busy) return;
      if (L.confirm === 'rollback' && !typedOk(rec)) return;
      const action = L.confirm, lto = { action, id: rec.id, version: rec.version };
      if (action === 'more') {
        if (!L.plan) return;
        lto.stores = L.plan.map(p => ({ slug: p.st.slug, vendorsAdded: p.out.result.vendorsAdded, backupsAdded: p.out.result.backupsAdded }));
      }
      // Saved: keep showing it, though it no longer runs.
      const done = await hq.save(L.plan, 'lt-status', () => { L.confirm = null; L.more = {}; hq.S.map = {}; if (action !== 'more') L.filter = 'all'; }, L.libs, lto);
      if (done) render();
    }
    // Out of the list, or back in it: nothing at a store.
    async function put(action) {
      const rec = byId(L.sel);
      if (!rec || hq.S.busy) return;
      if (await hq.save([], 'lt-status', () => { L.confirm = null; }, null, { action, id: rec.id, version: rec.version })) render();
    }

    function click(t) {
      const sel = t.getAttribute('data-lto-sel');
      if (sel) { L.sel = sel; L.edit = null; L.note = ''; L.confirm = null; L.typed = ''; L.more = {}; status('', ''); render(); return true; }
      const f = t.getAttribute('data-lto-filter');
      if (f) { L.filter = f; render(); return true; }
      const act = t.getAttribute('data-lto-act');
      if (act) { L.confirm = act; L.note = ''; L.typed = ''; L.more = {}; L.otherSide = L.tests = false; status('', ''); render(); const el = act === 'rollback' && $('lt-rb-confirm'); if (el && el.focus) el.focus(); return true; }
      const more = t.getAttribute('data-lto-more');
      if (more) { L.more[more] = !L.more[more]; render(); return true; }
      const show = t.getAttribute('data-lto-list');
      if (show) { L[show] = true; render(); return true; }
      if (t.hasAttribute('data-lto-archived')) { L.archived = !L.archived; render(); return true; }
      const where = t.getAttribute('data-lto-put');
      if (where) { put(where); return true; }
      if (t.hasAttribute('data-lto-edit')) {
        const rec = byId(L.sel);
        L.edit = { base: rec, name: rec.name, rows: rec.items.map(rowOf), check: false, note: '' };
        L.confirm = null; L.note = ''; status('', ''); render();
        const el = $('lt-ename'); if (el && el.focus) el.focus();
        return true;
      }
      if (t.hasAttribute('data-lto-eadd')) { L.edit.rows.push(rowOf({})); L.edit.rows[L.edit.rows.length - 1].of = null; renderDetail(); return true; }
      const out = t.getAttribute('data-edrop'), chip = t.getAttribute('data-echip');
      if (out != null) { L.edit.rows.splice(Number(out), 1); renderDetail(); return true; }
      if (chip != null) { hq.toggleIn(L.edit.rows[Number(chip)].backups, t.getAttribute('data-v')); renderDetail(); return true; }
      if (t.id === 'lt-enext') { next(); return true; }
      if (t.id === 'lt-eback') { L.edit.check = false; status('', ''); renderDetail(); return true; }
      if (t.id === 'lt-esave') { saveEdit(); return true; }
      if (t.hasAttribute('data-lto-cancel')) { L.confirm = null; L.edit = null; L.typed = ''; L.more = {}; status('', ''); render(); return true; }
      if (t.hasAttribute('data-lto-go')) { go(); return true; }
      return false;
    }
    function change(t) {
      const main = t.getAttribute('data-emain');
      if (main != null) { const r = L.edit.rows[Number(main)]; r.vendor = t.value; r.backups = r.backups.filter(b => lc(b) !== lc(t.value)); renderDetail(); return true; }
      if (!t.hasAttribute('data-lto-concept')) return false;
      const to = t.value;
      t.value = L.concept;
      Promise.resolve(hq.letGo()).then(ok => { if (ok) { L.concept = to; L.sel = null; L.edit = null; L.confirm = null; L.note = ''; L.q = ''; status('', ''); render(); } });
      return true;
    }
    // The name typed to roll back, as HQ's Delete store compares its address;
    // a curly or a straight apostrophe is the same to the person typing.
    function typedOk(rec) {
      const same = v => lc(v).replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
      return !!same(rec.name) && same(L.typed) === same(rec.name);
    }
    function input(t) {
      if (t.id === 'lt-q') { L.q = t.value; if (renderList()) renderDetail(); return true; }
      if (L.edit && t.id === 'lt-ename') { L.edit.name = t.value; typed(); return true; }
      const row = t.getAttribute && t.getAttribute('data-erow');
      if (row != null) { L.edit.rows[Number(row)][t.getAttribute('data-k')] = t.value; typed(); return true; }
      if (!t.hasAttribute || !t.hasAttribute('data-lto-typed')) return false;
      L.typed = t.value;
      const b = document.querySelector('[data-lto-go]'), rec = byId(L.sel);
      if (b) b.disabled = !rec || !L.canRollBack || !typedOk(rec) || hq.S.busy;
      return true;
    }
    function status(cls, text) { const el = $('lt-status'); if (el) { el.className = 'status' + (cls ? ' ' + cls : ''); el.textContent = text; } }
    // After New LTO: open the one just sent.
    function show(id, concept) { L.concept = concept; L.sel = id; L.filter = 'running'; L.confirm = null; L.q = ''; }
    function badge() {
      const el = $('lt-badge');
      if (!el) return;
      const n = hq.S.data ? all().filter(l => l.status === 'running').length : 0;
      el.hidden = !n; el.textContent = n;
    }

    return { views: ['ltos'], render, click, change, input, show, badge, newId, unsaved, drop, status };
  }

  root.HQLtos = { create };
})(typeof window !== 'undefined' ? window : this);
