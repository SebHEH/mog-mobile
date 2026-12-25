// MOG editor host: the editor's pages running as static pages on Supabase
// (docs/MOG_OneApp_Spec.md Phases 2 and 4): Editor Home and Order History
// from Apps Script, and the app's own Overview, Items, Vendors, Storage
// areas, Shelf to Sheet and Changes. The Health check is part of the
// Overview since 2026-11-11 (its rows, its two fixes).
//
// The page talks to its server only through google.script.run: the PIN gate
// calls editorAuth / editorPing, and every tool call goes through
// webedit_call(token, fn, args). This file supplies google.script.run so
// those calls are answered here instead:
//   editorAuth(pin)      -> mog_editor_login (same PIN, same lockout)
//   editorPing(token)    -> mog_editor_get   (validates and loads the tables)
//   webedit_call(fn, ..) -> catalogEdit.js on the tables held here; a write
//                           is sent with mog_editor_apply, then kept locally
// It loads before the page's own scripts (build.py puts it first in <head>),
// needs window.MOG_SUPABASE = { url, key, slug }, window.MOG_EDITOR_PAGE
// (which page this is) and window.CatalogEdit.
//
// Links: every page links the others as BASE_URL + '?page=<name>', and
// build.py sets BASE_URL to index.html (Editor Home), so Editor Home sends
// ?page=<name> on to that page's file. Tools not in the app yet show as
// coming soon there.
//
// It also adds the Changes panel (the store's change log, with Undo), the
// Needs review panel, and the Import from MarginEdge button (meImport.js).
//
// On a computer these pages run inside the app (?embed=1, a frame beside the
// app's sidebar; docs/MOG_OneApp_Spec.md U2): the app holds the session and
// the language, and a page opened by itself there goes to the app.
(function () {
  'use strict';

  const cfg = window.MOG_SUPABASE || {};
  const CE = window.CatalogEdit;
  const PAGE = window.MOG_EDITOR_PAGE || 'items';
  // The pages in the app, by the ?page= name the Apps Script editor uses.
  const PAGES = { editor: 'index.html', items: 'items.html', vendors: 'vendors.html', areas: 'areas.html', pickpath: 'pickpath.html',
                  history: 'history.html', changes: 'changes.html', overview: 'overview.html' };
  // What a link to a Manage page may carry along (?page=items&area=__none):
  // the filter it opens on (Items: view, area, q; Vendors: open; Shelf to
  // Sheet: vendor). The app passes them on to the page's frame.
  const LINK_PARAMS = ['view', 'area', 'q', 'open', 'vendor'];

  // Inside the app (docs/MOG_OneApp_Spec.md U2): on a computer the app is the
  // one page that loads, and this page runs in a frame beside its sidebar
  // (<page>.html?embed=1). The app (window.MOG_SHELL) holds the session and
  // the language. EditorShell reads MOG_EMBED to drop its own chrome.
  const SHELL = (function () {
    try {
      if (window.parent === window || new URLSearchParams(location.search).get('embed') !== '1') return null;
      return window.parent.MOG_SHELL || null;   // same site, so same origin
    } catch (e) { return null; }
  })();
  window.MOG_EMBED = !!SHELL;
  if (SHELL) window.MOG_EMBED_OPEN = function (page) { SHELL.open(page); };   // EditorShell's "← Editor home"
  // Until its header is in place (EditorShell's mgeMountWebChrome_, or its
  // PIN card), the page stays hidden, so its in-Sheet look never flashes in
  // the app. Shown after 6 seconds whatever happens.
  if (SHELL && document.head && document.documentElement) {
    const hide = document.createElement('style');
    hide.textContent = 'html.mge-embed-boot body{visibility:hidden}';
    document.head.appendChild(hide);
    document.documentElement.classList.add('mge-embed-boot');
    setTimeout(function () { document.documentElement.classList.remove('mge-embed-boot'); }, 6000);
  }
  // The app's name for this page (its #<route>).
  const ROUTE = (function () {
    if (PAGE !== 'home') return PAGE;
    let want = null;
    try { want = new URLSearchParams(location.search).get('page'); } catch (e) { want = null; }
    return (want && want !== 'editor' && PAGES[want]) ? want : 'overview';
  })();
  // An editor page opened by itself on a computer (a bookmark, an old link)
  // goes to the app, which opens it beside the sidebar.
  if (!SHELL && window.parent === window && typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: fine) and (min-width: 900px)').matches) {
    const filter = linkQuery(new URLSearchParams(location.search));
    location.replace('../#' + ROUTE + (filter ? '?' + filter : ''));
    return;
  }
  if (SHELL) {
    try { localStorage.setItem('mog_edit_lang', SHELL.lang() === 'es' ? 'es' : 'en'); } catch (e) { /* the page opens in English */ }
  }

  // Editor Home reached as index.html?page=<name>: open that page instead.
  if (PAGE === 'home' && typeof location !== 'undefined' && location.search && !SHELL) {
    const params = new URLSearchParams(location.search);
    const want = params.get('page');
    if (want && want !== 'editor' && PAGES[want]) {
      const rest = linkQuery(params);
      location.replace(PAGES[want] + (rest ? '?' + rest : ''));
    }
  }
  const H = { token: null, tables: null, changes: [], version: null, store: null };
  const TIMEOUT_MS = 15000;

  // The tool pages' EN/ES switch sets a body class without storing it; Editor
  // Home stores it (mog_edit_lang) instead.
  const lang = () => {
    const b = document.body;
    if (b && b.classList.contains('lang-es')) return 'es';
    if (b && b.classList.contains('lang-en')) return 'en';
    try { return localStorage.getItem('mog_edit_lang') === 'es' ? 'es' : 'en'; } catch (e) { return 'en'; }
  };
  const tr = (en, es) => (lang() === 'es' ? es : en);
  // An error the PIN card can show: worded for the person like any other, with
  // both languages on it, since the card's own EN / ES switch can change after.
  const worded = (en, es) => Object.assign(new Error(tr(en, es)), { en: en, es: es });

  // The name this device counts under in the app ("Who's counting?").
  function whoName() {
    try { const v = localStorage.getItem('mog_name_' + (cfg.slug || '')); return v ? v : null; } catch (e) { return null; }
  }

  // The last calls' times, for checking the under-1s target
  // (__MOG_EDITOR_HOST__.timings in the console).
  const timings = [];

  // Inside the app, a session that ran out mid-page is the app's to renew (the
  // PIN it holds): the same request goes once more, and again when the session
  // the app had is over too. The tables on screen stay, so a save, an Undo or an
  // Apply still meets what someone else changed meanwhile (audit #68, #105). Not
  // renewed (the app's PIN screen is up, or no connection): an error like any
  // other, not this page's PIN card, so what was typed stays and the next try
  // asks the app again (audit #138).
  async function rpc(fn, params, asks = 2) {
    const r = await post(fn, params);
    if (r.error !== 'SESSION_EXPIRED' || !SHELL || !H.token) return r;   // no H.token yet: editorPing
    const fresh = asks ? await SHELL.token(params.p_token) : null;
    if (!fresh) throw new Error(tr('That didn’t go through: the session ended. Try again.', 'No se pudo completar: la sesión terminó. Inténtalo de nuevo.'));
    H.token = fresh;
    return rpc(fn, Object.assign({}, params, { p_token: fresh }), asks - 1);
  }
  async function post(fn, params) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const t0 = Date.now();
    try {
      const resp = await fetch(cfg.url + '/rest/v1/rpc/' + fn, {
        method: 'POST',
        headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: controller.signal
      });
      const text = await resp.text();
      timings.push({ fn: fn, ms: Date.now() - t0, bytes: text.length });
      if (timings.length > 50) timings.shift();
      let json = null;
      try { json = JSON.parse(text); } catch (e) { json = null; }
      if (resp.status !== 200 || !json || typeof json.ok !== 'boolean') {
        console.error(fn + ': HTTP ' + resp.status + ' ' + String(text).substring(0, 300));
        throw worded('The server had a problem (HTTP ' + resp.status + '). Try again in a minute.',
                     'El servidor tuvo un problema (HTTP ' + resp.status + '). Inténtalo de nuevo en un minuto.');
      }
      return json;
    } catch (e) {
      // Our 15 seconds, or the browser's own error with no connection (a TypeError).
      if (!e || (e.name !== 'AbortError' && e.name !== 'TypeError')) throw e;
      console.error(fn, e);
      throw worded('The server did not answer. Check the connection and try again.',
                   'El servidor no respondió. Revisa la conexión e inténtalo de nuevo.');
    } finally {
      clearTimeout(t);
    }
  }

  // The server refused a call: its own words go to the console, the person gets
  // these (audit #70). SESSION_EXPIRED goes on as it is: the pages look for it.
  function refused(r) {
    if (r.error === 'SESSION_EXPIRED') return new Error('SESSION_EXPIRED');
    console.error('Supabase refused: ' + r.error);
    const gone = /Vendor "(.+)" is not listed/.exec(r.error);
    if (gone) return new Error(tr('The vendor "' + gone[1] + '" isn’t at this store any more. Choose another one, or reload the page.',
                                  'El proveedor "' + gone[1] + '" ya no está en esta tienda. Elige otro, o recarga la página.'));
    return new Error(tr('That didn’t go through. Check what you typed, or reload the page and try again.',
                        'No se pudo completar. Revisa lo que escribiste, o recarga la página e inténtalo de nuevo.'));
  }

  // A sign-in answer (login or get) becomes what the page works on. A token
  // from ANOTHER store is refused: every store's editor shares this site's
  // storage, and the server would happily serve that other store's catalog.
  function adopt(data) {
    if (!data || !data.store || data.store.slug !== cfg.slug) return false;
    H.tables = data.tables;
    H.changes = data.changes || [];
    H.reviews = data.reviews || [];   // schema v7: phones' "just today" edits waiting for review
    H.version = data.catalogVersion;
    H.store = data.store;
    if (data.store.abbr) window.MOG_ABBR = data.store.abbr;
    fillPage();
    mountChanges();
    return true;
  }

  // Editor Home's Health Check tile opens the Overview, where the Health
  // check is now; a tool not in the app shows as coming soon.
  function fillPage() {
    if (PAGE === 'home' && Array.isArray(window.HOME_SECTIONS)) {
      for (const sec of window.HOME_SECTIONS) {
        for (const c of sec.cards || []) {
          if (c.page === 'healthcheck') Object.assign(c, { page: 'overview', en: 'Overview', es: 'Resumen' });
          if (!PAGES[c.page]) c.live = false;
        }
      }
    }
  }

  async function refresh() {
    const r = await rpc('mog_editor_get', { p_token: H.token });
    if (!r.ok || !adopt(r.data)) throw new Error('SESSION_EXPIRED');
  }

  // A tool call. Reads answer from the tables; a write is sent, and kept
  // locally once Supabase took it. A row someone else changed in the
  // meantime (CONFLICT): reload the tables and work the call out again, once,
  // merged with what they changed (CE.mergeReplay, audit #66): the pages send
  // whole rows, and a plain replay put their change back. When both changed
  // the same thing nothing is sent. Whatever a save fails on, the tables the
  // page drew from are put back, so saving the same draft again meets the
  // conflict too and can't overwrite theirs.
  async function callTool(fn, args) {
    const drawn = { tables: H.tables, version: H.version };
    try { return await saveOrReplay(fn, args); } catch (e) {
      H.tables = drawn.tables; H.version = drawn.version;
      throw e;
    }
  }
  // Every row a save writes is in the tables already: an earlier try reached
  // Supabase and only its answer was lost (audit #69).
  function landed(ops) {
    try { CE.applyOps(H.tables, CE.inverseOps(ops)); return true; } catch (e) { return false; }
  }
  async function saveOrReplay(fn, args) {
    let first = null, held = null;
    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1 && landed(first.ops)) return first.result;
      let out = null;
      try { out = CE.call(H.tables, fn, args); } catch (e) { if (pass === 0) throw e; console.error(e); }   // what it was about is gone
      if (out && (!out.ops || !out.ops.length)) return out.result;
      if (pass === 0) first = out;
      else {
        const ops = out && CE.mergeReplay(held, H.tables, first.ops, out.ops);
        if (!ops) {
          throw new Error(tr('Someone else changed this just now, so your change wasn\'t saved. Reload the page and make it again.',
                             'Alguien más acaba de cambiar esto, así que tu cambio no se guardó. Recarga la página y hazlo de nuevo.'));
        }
        if (!ops.length) return out.result;
        out.ops = ops;
        out.label = first.label;   // what this person changed, not the replay's view of it
      }
      const by = whoName();
      const r = await rpc('mog_editor_apply', { p_token: H.token, p_label: out.label, p_by: by, p_ops: out.ops });
      if (r.ok) {
        H.tables = CE.applyOps(H.tables, out.ops);
        H.version = r.data.catalogVersion;
        H.changes.unshift({ id: r.data.changeId, at: new Date().toISOString(), by: by, label: out.label, undoes: null, undoneBy: null });
        renderChanges();
        return out.result;
      }
      if (r.error === 'SESSION_EXPIRED' || r.error === 'EDITOR_NOT_DIRECT') throw new Error('SESSION_EXPIRED');
      if (r.error === 'CONFLICT' && pass === 0) { held = H.tables; await refresh(); continue; }
      if (r.error === 'CONFLICT') {
        throw new Error(tr('Someone else changed this just now. Reload the page and try again.',
                           'Alguien más acaba de cambiar esto. Recarga la página e inténtalo de nuevo.'));
      }
      throw refused(r);
    }
  }

  // ---- Calls answered here, not by catalogEdit.js --------------------------------
  // Order History and the Par Review flags read Supabase's order log, and the
  // Health Check the store's status (docs/MOG_OneApp_Spec.md T1, T4); the
  // history and flag math is OrderMath.gs's (orderMath.js), the Sheet's own.

  async function history(dateFrom, dateTo) {
    const r = await rpc('mog_history', { p_token: H.token, p_from: dateFrom || null, p_to: dateTo || null });
    if (!r.ok) throw refused(r);
    return { rows: historyRowsFromLog_(r.data.rows), vendors: r.data.vendors || [], today: r.data.today };
  }

  // Items.gs getManageItemsBootstrap_: flags over the last 28 days, base pars
  // from the items Manage Items shows (par > 0).
  async function parFlags() {
    // A few days more than the 28-day window, so a computer clock a little
    // off still reads every row the window needs; the cutoff itself is the
    // store's own today (mog_history), as on the Sheet.
    const from = new Date(Date.now() - 35 * 86400000).toISOString().slice(0, 10);
    const h = await history(from, null);
    const parMap = new Map();
    for (const it of CE.call(H.tables, 'getAllItemsForView', []).result) {
      const par = Number(it.par);
      if (it.id && !isNaN(par) && par > 0) parMap.set(it.id, par);
    }
    return parReviewFlags_(h.rows, parMap, parFlagCutoff_(h.today));
  }

  const HOST_CALLS = {
    getManageItemsBootstrap: async function () {
      let flags = {};
      try { flags = await parFlags(); } catch (e) { flags = {}; }   // as Items.gs: no flags beats no page
      return CE.call(H.tables, 'getManageItemsBootstrap', [flags, parFlagRules_().MIN_ORDERS]).result;
    },
    // History.gs getOrderHistoryBootstrap_ / getOrderHistory_.
    getOrderHistoryBootstrap: async function (args) {
      const f = args[0] || {};
      const h = await history(f.dateFrom, f.dateTo);
      const vendors = h.vendors.slice().sort();
      return { vendors: vendors.length ? vendors : CE.vendorList(H.tables), rows: historyRowsFiltered_(h.rows, f).rows };
    },
    getOrderHistory: async function (args) {
      const f = args[0] || {};
      const h = await history(f.dateFrom, f.dateTo);
      return historyRowsFiltered_(h.rows, f).rows;
    },
    // Order History's Invoices tab (schema_v28.sql): each vendor order and the MarginEdge
    // invoice it was matched to, or none. Before v28 runs, installed: false.
    getInvoices: async function (args) {
      const f = args[0] || {};
      let r;
      try {
        r = await rpc('mog_invoices', { p_token: H.token, p_from: f.dateFrom || null, p_to: f.dateTo || null });
      } catch (e) {
        if (/HTTP 404/.test(String(e && e.message))) return { installed: false };
        throw e;
      }
      if (!r.ok) throw refused(r);
      return Object.assign({ installed: true }, r.data);
    },
    getStoreHealthReport: async function () {
      const r = await rpc('mog_editor_status', { p_token: H.token });
      if (!r.ok) throw refused(r);
      return CE.call(H.tables, 'getStoreHealthReport', [r.data, (H.store && H.store.location) || window.MOG_STORE]).result;
    },
    runHealthFix: async function (args) {
      if (args[0] === 'place_backups') {
        const res = await callTool('commitPlaceBackupVendors', []);
        return { ok: true, message: 'Placed ' + res.placed + ' item' + (res.placed === 1 ? '' : 's') +
                                    ' on their backup vendors\' lists. Undo it from Changes if needed.' };
      }
      if (args[0] === 'clear_lockout') {
        const r = await rpc('mog_editor_clear_lockout', { p_token: H.token });
        if (!r.ok) throw refused(r);
        return { ok: true, message: 'The PIN lockout is cleared.' };
      }
      return { ok: false, message: 'That fix is not part of the app\'s Health Check.' };
    }
  };

  const SERVER = {
    editorAuth: async function (pin) {
      const r = await rpc('mog_editor_login', { p_slug: cfg.slug, p_pin: String(pin == null ? '' : pin) });
      // Signed in again over unsaved edits: the tables they were made on stay, so
      // their save still meets what someone else changed meanwhile (audit #105, #138).
      const drawn = typeof window.MGE_LEAVE_GUARD === 'function' ? { tables: H.tables, version: H.version } : null;
      if (r.ok && adopt(r.data)) { Object.assign(H, drawn, { token: r.data.token }); return { ok: true, token: r.data.token }; }
      return { ok: false, lockout: !!r.lockout, retryAfterMs: r.retryAfterMs };
    },
    editorPing: async function (token) {
      const r = await rpc('mog_editor_get', { p_token: String(token || '') });
      if (r.ok && adopt(r.data)) { H.token = token; return { ok: true }; }
      // Inside the app, a session that ran out is the app's to renew: it
      // signs in again with the PIN it holds, so this page never asks.
      if (SHELL) {
        const fresh = await SHELL.token(String(token || ''));
        if (!fresh) throw worded('The session couldn’t be renewed. Check the connection and try again.', 'No se pudo renovar la sesión. Revisa la conexión e inténtalo de nuevo.');
        if (fresh !== token) {
          const again = await rpc('mog_editor_get', { p_token: fresh });
          if (again.ok && adopt(again.data)) {
            H.token = fresh;
            try { localStorage.setItem('mog_edit_token', fresh); } catch (e) { /* the app hands it over again */ }
            return { ok: true };
          }
        }
      }
      return { ok: false };
    },
    webedit_call: async function (token, fn, args) {
      if (SHELL && H.token) token = H.token;   // the session the app renewed, not the page's first one
      if (!H.tables || token !== H.token) {
        if (!token || !(await SERVER.editorPing(token)).ok) throw new Error('SESSION_EXPIRED');
      }
      const own = Object.prototype.hasOwnProperty.call(HOST_CALLS, fn) ? HOST_CALLS[fn] : null;
      const result = await (own ? own(args || []) : callTool(fn, args || []));
      return { __mogEnvelope: 1, result: result };
    }
  };

  // google.script.run: each access starts a fresh call chain, as in Apps Script.
  function runner() {
    let ok = null, fail = null;
    const proxy = new Proxy({}, {
      get: function (_, prop) {
        if (prop === 'withSuccessHandler') return function (f) { ok = f; return proxy; };
        if (prop === 'withFailureHandler') return function (f) { fail = f; return proxy; };
        if (prop === 'withUserObject') return function () { return proxy; };
        return function () {
          const args = [].slice.call(arguments);
          Promise.resolve()
            .then(function () {
              const fn = SERVER[prop];
              if (!fn) throw new Error('"' + String(prop) + '" is not allowed.');
              return fn.apply(null, args);
            })
            .then(function (res) { if (ok) ok(res); },
                  function (err) {
                    const e = err instanceof Error ? err : new Error(String(err));
                    if (fail) fail(e); else console.error(e);
                  });
        };
      }
    });
    return proxy;
  }

  window.google = { script: { get run() { return runner(); } } };

  // ---- The Changes panel ------------------------------------------------------

  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function when(at) {
    const d = new Date(at);
    if (isNaN(d)) return '';
    return d.toLocaleString(lang() === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  // ---- The rail ------------------------------------------------------------

  // The app's rail down the left (docs/MOG_OneApp_Spec.md L1), here with
  // Editor lit: Today, History and Settings go back to the app's own screens
  // (../, ../#history, ../#settings), Editor goes to Editor Home. Leaving
  // with unsaved edits asks first, through the page's leave guard.
  const RAIL_BADGE = { 'roll-play': 'RP', 'teasnyou': 'TY', 'an': 'ĂN' };
  const RAIL_ITEMS = [
    { id: 'today', href: '../', en: 'Today', es: 'Hoy',
      icon: '<path d="M5 12H3l9-9 9 9h-2"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>' },
    { id: 'history', href: '../#history', en: 'History', es: 'Historial',
      icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>' },
    { sep: true },
    { id: 'editor', href: 'index.html', en: 'Editor', es: 'Editor', active: true,
      icon: '<path d="M4 20h4L18.5 9.5a2.83 2.83 0 0 0-4-4L4 16v4"/><path d="M13.5 6.5l4 4"/>' },
    { spacer: true },
    { id: 'settings', href: '../#settings', en: 'Settings', es: 'Ajustes',
      icon: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>' }
  ];

  function mountRail() {
    if (SHELL) { mountEmbed(); return; }   // the app's sidebar is the rail
    if (document.getElementById('mge-rail') || !document.body) return;
    const css = document.createElement('style');
    css.textContent =
      'body.mge-has-rail{padding-left:88px}' +
      '#mge-rail{position:fixed;top:0;bottom:0;left:0;width:88px;z-index:50;box-sizing:border-box;padding:14px 0;' +
      'display:flex;flex-direction:column;align-items:center;gap:6px;background:#fff;border-right:1px solid #d0d4da;font-family:Inter,Arial,sans-serif}' +
      '#mge-rail .mge-rail-badge{width:42px;height:42px;border-radius:12px;margin-bottom:12px;display:flex;align-items:center;justify-content:center;' +
      'background:var(--web-accent,#2d8c6b);color:var(--web-accent-text,#fff);font:800 14px Inter,Arial,sans-serif}' +
      '#mge-rail a{width:72px;padding:10px 0 8px;border-radius:12px;display:flex;flex-direction:column;align-items:center;gap:5px;' +
      'color:#555;font-size:11px;font-weight:600;text-decoration:none}' +
      '#mge-rail a:hover{background:#f4f5f7}' +
      '#mge-rail a.on{background:var(--web-accent-soft,#e6f3ee);color:var(--web-accent-dark,#216b51);font-weight:700}' +
      '#mge-rail svg{width:22px;height:22px}' +
      '#mge-rail .mge-rail-sep{width:40px;height:1px;background:#d0d4da;margin:6px 0}#mge-rail .mge-rail-spacer{flex:1}';
    document.head.appendChild(css);
    const rail = document.createElement('nav');
    rail.id = 'mge-rail';
    rail.setAttribute('aria-label', 'Main');
    const badge = document.createElement('div');
    badge.className = 'mge-rail-badge';
    badge.setAttribute('aria-hidden', 'true');
    const concept = typeof window.CONCEPT === 'string' ? window.CONCEPT : '';
    badge.textContent = RAIL_BADGE[concept] || String(window.MOG_STORE || 'Store').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
    rail.appendChild(badge);
    for (const it of RAIL_ITEMS) {
      if (it.sep || it.spacer) {
        const d = document.createElement('div');
        d.className = it.sep ? 'mge-rail-sep' : 'mge-rail-spacer';
        rail.appendChild(d);
        continue;
      }
      const a = document.createElement('a');
      a.href = it.href;
      a.setAttribute('data-rail', it.id);
      if (it.active) { a.className = 'on'; a.setAttribute('aria-current', 'page'); }
      a.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        it.icon + '</svg><span></span>';
      a.onclick = function (e) {
        if (it.active && PAGE === 'home') { e.preventDefault(); return; }
        if (typeof window.MGE_LEAVE_GUARD !== 'function') return;   // nothing unsaved to ask about
        e.preventDefault();
        window.MGE_LEAVE_GUARD(function () { window.location.href = it.href; });
      };
      rail.appendChild(a);
    }
    document.body.appendChild(rail);
    document.body.classList.add('mge-has-rail');
    // Relabel the rail and the bottom bar after the page's EN/ES switch.
    document.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('.lang-btn')) setTimeout(renderChanges, 0);
    });
    renderRail();
  }

  // Inside the app: the app's title font, and a link to another editor page
  // (?page=<name>, Editor Home's tiles and the tools' "Open ... →") opens it
  // beside the sidebar instead of loading over the app.
  let embedMounted = false;
  function mountEmbed() {
    if (embedMounted || !document.body) return;
    embedMounted = true;
    const font = document.createElement('link');
    font.rel = 'stylesheet';
    font.href = 'https://fonts.googleapis.com/css2?family=Archivo+Black&display=swap';
    document.head.appendChild(font);
    document.addEventListener('click', function (e) {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      let params = null;
      try { params = new URL(a.getAttribute('href'), location.href).searchParams; } catch (err) { params = null; }
      const want = params && params.get('page');
      if (!want) return;
      e.preventDefault();
      e.stopPropagation();
      SHELL.open(want === 'editor' ? 'overview' : want, linkQuery(params));
    }, true);
  }

  // A link's filter, for the app to pass on: the LINK_PARAMS it carries, as
  // a query string ('' when none).
  function linkQuery(params) {
    const out = new URLSearchParams();
    for (const k of LINK_PARAMS) { const v = params.get(k); if (v) out.set(k, v); }
    return out.toString();
  }

  function renderRail() {
    for (const it of RAIL_ITEMS) {
      const a = it.id && document.querySelector('#mge-rail a[data-rail="' + it.id + '"] span');
      if (a) a.textContent = tr(it.en, it.es);
    }
  }

  // The panels, bottom left: ↶ Changes (the change log, with Undo) and
  // ⚑ Needs review (phones' "just today" edits, with Apply and Dismiss).
  function mountChanges() {
    mountRail();
    if (document.getElementById('mge-changes-btn') || !document.body) return;
    const css = document.createElement('style');
    css.textContent =
      '#mge-host-bar{position:fixed;left:104px;bottom:16px;z-index:60;display:flex;gap:8px}' +
      '#mge-host-bar button{border:1px solid #d0d4da;background:#fff;color:#333;' +
      'border-radius:999px;padding:8px 14px;font:600 13px Inter,Arial,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.12);cursor:pointer}' +
      '#mge-host-bar button:hover{background:#f4f5f7}#mge-host-bar button[hidden]{display:none}' +
      '#mge-reviews-btn{border-color:#d9a441 !important;color:#7a5200 !important}' +
      '.mge-panel{position:fixed;left:104px;bottom:62px;z-index:61;width:min(460px,calc(100vw - 32px));max-height:60vh;overflow:auto;' +
      'background:#fff;border:1px solid #d0d4da;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.18);font:13px Inter,Arial,sans-serif;color:#222}' +
      '.mge-panel[hidden]{display:none}' +
      '.mge-panel h3{margin:0;padding:12px 14px;font-size:14px;border-bottom:1px solid #eee;position:sticky;top:0;background:#fff}' +
      '.mge-ch{display:flex;gap:10px;align-items:flex-start;padding:10px 14px;border-bottom:1px solid #f0f0f0}' +
      '.mge-ch-main{flex:1;min-width:0}.mge-ch-label{word-wrap:break-word}.mge-ch-meta{color:#777;font-size:12px;margin-top:2px}' +
      '.mge-ch.undone .mge-ch-label{color:#999;text-decoration:line-through}' +
      '.mge-ch-btns{display:flex;gap:6px;flex-shrink:0}' +
      '.mge-ch button{border:1px solid #c9ced6;background:#fff;border-radius:6px;padding:4px 10px;font:600 12px Inter,Arial,sans-serif;cursor:pointer}' +
      '.mge-ch button:hover{background:#f4f5f7}.mge-ch-empty{padding:14px;color:#777}' +
      // Storage Areas and Shelf to Sheet have a Save footer along the bottom.
      'body.mge-host-raised #mge-host-bar{bottom:84px}body.mge-host-raised .mge-panel{bottom:130px}';
    document.head.appendChild(css);
    if (PAGE === 'areas' || PAGE === 'pickpath') document.body.classList.add('mge-host-raised');
    // Inside the app the bar goes: Changes is a page in the sidebar (spec
    // U8), ⚑ Needs review is on the Overview, and Import from MarginEdge sits
    // by Manage Items' title (and the Overview's).
    if (SHELL) css.textContent += '#mge-host-bar{display:none}' +
      '#mge-import-btn.mge-title-import{order:2;margin-left:auto;border:1px solid #d0d4da;background:#fff;color:#222;border-radius:10px;' +
      'padding:10px 16px;font:600 14px Inter,Arial,sans-serif;cursor:pointer}#mge-import-btn.mge-title-import:hover{background:#f4f5f7}';
    const bar = document.createElement('div');
    bar.id = 'mge-host-bar';
    const changesBtn = document.createElement('button');
    changesBtn.id = 'mge-changes-btn';
    changesBtn.type = 'button';
    changesBtn.onclick = function () { togglePanel('mge-changes'); };
    if (SHELL) changesBtn.hidden = true;
    const reviewsBtn = document.createElement('button');
    reviewsBtn.id = 'mge-reviews-btn';
    reviewsBtn.type = 'button';
    reviewsBtn.onclick = function () { togglePanel('mge-reviews'); };
    bar.appendChild(changesBtn);
    bar.appendChild(reviewsBtn);
    if (window.MeImport && PAGE === 'items') {
      const importBtn = document.createElement('button');
      importBtn.id = 'mge-import-btn';
      importBtn.type = 'button';
      importBtn.onclick = openImport;
      const title = SHELL && document.querySelector('.web-titlebar .web-title');
      if (title) { importBtn.className = 'mge-title-import'; title.appendChild(importBtn); }
      else bar.appendChild(importBtn);
    }
    document.body.appendChild(bar);
    for (const id of ['mge-changes', 'mge-reviews']) {
      const panel = document.createElement('div');
      panel.id = id;
      panel.className = 'mge-panel';
      panel.hidden = true;
      document.body.appendChild(panel);
    }
    renderChanges();
  }

  function togglePanel(id) {
    const other = id === 'mge-changes' ? 'mge-reviews' : 'mge-changes';
    const p = document.getElementById(id);
    p.hidden = !p.hidden;
    document.getElementById(other).hidden = true;
    renderChanges();
  }

  function renderChanges() {
    const btn = document.getElementById('mge-changes-btn');
    const panel = document.getElementById('mge-changes');
    if (!btn || !panel) return;
    btn.textContent = '↶ ' + tr('Changes', 'Cambios');
    renderRail();
    const importBtn = document.getElementById('mge-import-btn');
    if (importBtn) importBtn.textContent = '⬇ ' + tr('Import from MarginEdge', 'Importar de MarginEdge');
    renderReviews();
    // The Changes page (changes.html, spec U8): the whole log, on the page.
    const page = document.getElementById('mge-changes-page');
    if (page) fillChanges(page, false);
    if (typeof window.MOG_OVERVIEW_REFRESH === 'function') window.MOG_OVERVIEW_REFRESH();
    if (panel.hidden) return;
    fillChanges(panel, true);
  }

  // The change log, newest first, Undo on each change not yet undone.
  function fillChanges(el, withTitle) {
    let html = withTitle ? '<h3>' + esc(tr('Catalog changes', 'Cambios al catálogo')) + '</h3>' : '';
    if (!H.changes.length) html += '<div class="mge-ch-empty">' + esc(tr('No changes yet.', 'Todavía no hay cambios.')) + '</div>';
    for (const c of H.changes) {
      const undone = !!c.undoneBy;
      html += '<div class="mge-ch' + (undone ? ' undone' : '') + '"><div class="mge-ch-main">' +
        '<div class="mge-ch-label">' + esc(c.label) + '</div>' +
        '<div class="mge-ch-meta">' + esc(when(c.at)) + ' · ' + esc(c.by || tr('Someone', 'Alguien')) +
        (undone ? ' · ' + esc(tr('undone', 'deshecho')) : '') + '</div></div>' +
        (undone ? '' : '<button type="button" data-undo="' + esc(c.id) + '">' + esc(tr('Undo', 'Deshacer')) + '</button>') +
        '</div>';
    }
    el.innerHTML = html;
    el.querySelectorAll('button[data-undo]').forEach(function (b) {
      b.onclick = function () { askUndo(Number(b.getAttribute('data-undo'))); };
    });
  }

  // ---- Import from MarginEdge (meImport.js) -------------------------------------

  // The import saves through callTool like any edit (logged, undoable), then
  // the page reloads to show the new items, as after an Undo. Unsaved edits
  // on the page come first.
  function openImport() {
    const go = function () {
      window.MeImport.open({
        tables: function () { return H.tables; },
        call: callTool,
        tr: tr,
        done: function (res) {
          const n = res.itemsAdded, v = res.vendorsAdded.length, skip = res.skipped.length;
          const en = [n ? 'Imported ' + n + ' item' + (n === 1 ? '' : 's') + '. They are under Needs setup in Items: give each a storage area and a par.' : '',
                      v ? 'Added ' + v + ' vendor' + (v === 1 ? '' : 's') + '. Set their delivery days in Vendors; until then they order nothing.' : '',
                      skip ? skip + ' item' + (skip === 1 ? ' was' : 's were') + ' already in the catalog.' : ''].filter(Boolean).join(' ');
          const es = [n ? 'Se importaron ' + n + ' artículo' + (n === 1 ? '' : 's') + '. Están en Por configurar, en Artículos: dale a cada uno un área y un par.' : '',
                      v ? 'Se agregaron ' + v + ' proveedor' + (v === 1 ? '' : 'es') + '. Ponles días de entrega en Proveedores; hasta entonces no piden nada.' : '',
                      skip ? skip + ' ya estaba' + (skip === 1 ? '' : 'n') + ' en el catálogo.' : ''].filter(Boolean).join(' ');
          const reload = function () { window.location.reload(); };
          if (typeof window.mgeConfirm_ === 'function') {
            // It's saved by now, so every way out of the message loads the page again:
            // left as it was, its next save put older values back (audit #163).
            window.mgeConfirm_({ title: { en: 'Imported', es: 'Importado' }, msg: { en: en, es: es }, cancelLabel: '',
                                 confirmLabel: { en: 'OK', es: 'OK' }, onClose: reload });
          } else {
            window.alert(tr(en, es));
            reload();
          }
        }
      });
    };
    if (typeof window.MGE_LEAVE_GUARD === 'function') window.MGE_LEAVE_GUARD(go);
    else go();
  }

  // ---- Needs review: phones' "just today" edits (schema v7) ---------------------

  const num = v => (v === null || v === undefined ? '—' : String(Math.round(Number(v) * 1000) / 1000));
  const itemName = id => { const it = (H.tables ? H.tables.items : []).find(x => x.id === id); return it ? it.name : id; };
  const dayOf = d => {
    const x = new Date(String(d) + 'T12:00:00');
    return isNaN(x) ? String(d) : x.toLocaleDateString(lang() === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric' });
  };
  // Apply replaces the par of now, which may have changed since that day (audit #158).
  const parShown = r => { const it = (H.tables ? H.tables.items : []).find(x => x.id === r.itemId); return it ? it.par : r.parBefore; };
  function reviewLabel(r) {
    if (r.kind === 'par_today') {
      const now = num(parShown(r)), was = num(r.parBefore);
      return tr('Par for one day', 'Par por un día') + ' (' + dayOf(r.cycleDate) + '): "' + itemName(r.itemId) + '" ' + now + ' → ' + num(r.parAfter) +
        (now === was ? '' : ' (' + (r.parBefore == null ? tr('it had no par that day', 'no tenía par ese día') : tr('the par was ' + was + ' that day', 'el par era ' + was + ' ese día')) + ')');
    }
    return tr('Added to', 'Agregado a') + ' ' + r.vendor + ' ' + tr('for', 'para') + ' ' + dayOf(r.cycleDate) + ': "' +
      itemName(r.itemId) + '". ' + tr('Add it for good?', '¿Agregarlo para siempre?');
  }

  function renderReviews() {
    const btn = document.getElementById('mge-reviews-btn');
    const panel = document.getElementById('mge-reviews');
    if (!btn || !panel) return;
    const n = (H.reviews || []).length;
    btn.hidden = n === 0;
    btn.textContent = '⚑ ' + tr('Needs review', 'Por revisar') + ' (' + n + ')';
    if (!n) panel.hidden = true;
    if (panel.hidden) return;
    let html = '<h3>' + esc(tr("Phones' changes for one day", 'Cambios de un día desde teléfonos')) + '</h3>';
    for (const r of H.reviews) {
      html += '<div class="mge-ch"><div class="mge-ch-main">' +
        '<div class="mge-ch-label">' + esc(reviewLabel(r)) + '</div>' +
        '<div class="mge-ch-meta">' + esc(when(r.at)) + ' · ' + esc(r.by || tr('Someone', 'Alguien')) + '</div></div>' +
        '<div class="mge-ch-btns">' +
          '<button type="button" data-apply="' + esc(r.id) + '">' + esc(tr('Apply', 'Aplicar')) + '</button>' +
          '<button type="button" data-dismiss="' + esc(r.id) + '">' + esc(tr('Dismiss', 'Descartar')) + '</button>' +
        '</div></div>';
    }
    panel.innerHTML = html;
    panel.querySelectorAll('button[data-apply]').forEach(function (b) {
      b.onclick = function () { askReview(Number(b.getAttribute('data-apply')), 'applied'); };
    });
    panel.querySelectorAll('button[data-dismiss]').forEach(function (b) {
      b.onclick = function () { askReview(Number(b.getAttribute('data-dismiss')), 'dismissed'); };
    });
  }

  // Apply makes a one-day edit permanent, as a normal logged change (so it
  // can be undone): the par becomes the item's par; an added item goes on
  // that vendor's list for good (the Assign tab's own rule: eligible, and on
  // the list in its storage area). Dismiss only clears the flag. One that can't
  // go on the list says why, and stays (audit #164). T: the tables read just now.
  function reviewOps(r, T) {
    const row = T.items.find(x => x.id === r.itemId);
    if (!row) throw new Error(tr('That item no longer exists. Press Dismiss.', 'Ese artículo ya no existe. Presiona Descartar.'));
    if (r.kind === 'par_today') {
      if (JSON.stringify(row.par) === JSON.stringify(r.parAfter)) return { ops: [], label: '' };   // so already, as after an Apply whose answer was lost
      if (num(row.par) !== num(parShown(r))) throw changedNow();   // not the par the question showed
      const after = Object.assign({}, row, { par: r.parAfter });
      return { ops: [{ t: 'items', key: row.id, before: row, after: after }],
               label: 'Applied a phone change: par of "' + row.name + '" ' + num(row.par) + ' → ' + num(r.parAfter) };
    }
    if (!T.vendors.some(v => v.name === r.vendor)) {
      throw new Error(tr('The vendor "' + r.vendor + '" isn’t at this store any more. Press Dismiss.',
                         'El proveedor "' + r.vendor + '" ya no está en esta tienda. Presiona Descartar.'));
    }
    const onList = T.pickRows.filter(p => p.vendor === r.vendor).map(p => p.id);
    if (onList.indexOf(r.itemId) >= 0) return { ops: [], label: '' };
    const out = CE.call(T, 'commitSetVendorItems', [r.vendor, onList.concat([r.itemId])]);
    // That save's list is the vendor's whole list, so it would take the vendor
    // off every item with no row there yet (no storage area): only this one changes.
    const ops = out.ops.filter(op => (op.after || op.before).id === r.itemId);
    if (!ops.some(op => op.t === 'pickRows')) {
      throw new Error(row.active === false
        ? tr('"' + row.name + '" is inactive, so it can’t go on a list. Make it active in Items first, then press Apply.',
             '"' + row.name + '" está inactivo, así que no puede ir en una lista. Actívalo primero en Artículos y luego presiona Aplicar.')
        : tr('"' + row.name + '" has no storage area, so it can’t go on a list. Give it one in Items first, then press Apply.',
             '"' + row.name + '" no tiene área, así que no puede ir en una lista. Ponle una primero en Artículos y luego presiona Aplicar.'));
    }
    return { ops: ops, label: 'Applied a phone change: added "' + row.name + '" to ' + r.vendor };
  }

  const changedNow = () => new Error(tr('That item changed just now. Reload the page and try again.', 'Ese artículo cambió hace un momento. Recarga la página e inténtalo de nuevo.'));

  // One at a time: the reload after an Apply would cut off the next one.
  let reviewOut = false;
  function reviewBusy(on) {
    reviewOut = on;
    document.documentElement.setAttribute('aria-busy', String(on));   // EditorShell.html greys the buttons by it, redrawn ones too
  }

  function askReview(id, status) {
    const r = (H.reviews || []).find(x => x.id === id);
    if (!r || reviewOut) return;
    const go = function () { doReview(r, status); };
    if (status === 'dismissed') { go(); return; }
    const confirmIt = function () {
      if (typeof window.mgeConfirm_ === 'function') {
        window.mgeConfirm_({ title: { en: 'Make this permanent?', es: '¿Hacerlo permanente?' },
                             msg: { en: reviewLabel(r), es: reviewLabel(r) },
                             confirmLabel: { en: 'Apply', es: 'Aplicar' }, onConfirm: go });
      } else if (window.confirm(tr('Make this permanent?', '¿Hacerlo permanente?') + '\n\n' + reviewLabel(r))) {
        go();
      }
    };
    if (typeof window.MGE_LEAVE_GUARD === 'function') window.MGE_LEAVE_GUARD(confirmIt);
    else confirmIt();
  }

  async function doReview(r, status) {
    const title = status === 'applied' ? { en: 'Apply', es: 'Aplicar' } : { en: 'Dismiss', es: 'Descartar' };
    // An Apply reads before it saves, so a link pressed meanwhile waits for it, as over unsaved edits.
    let next = null;
    const hold = function (proceed) { next = proceed; };
    const leave = function () {
      if (next) next(); else window.location.reload();
      setTimeout(function () { reviewBusy(false); }, 3000);   // still here: the browser asked about typing, "Stay" was the answer
    };
    // Loaded again, so the page shows what waits now: the phone may have changed it to another par.
    const gone = function () {
      say('This one is no longer waiting for review: it was applied, dismissed or changed again on a phone.',
          'Esto ya no está por revisar: se aplicó, se descartó o se cambió otra vez en un teléfono.', title, leave);
    };
    reviewBusy(true);
    try {
      if (status === 'applied') {
        if (typeof window.MGE_LEAVE_GUARD !== 'function') window.MGE_LEAVE_GUARD = hold;
        // Still waiting? This page may be old (audit #158). Read into a variable, never
        // refresh(): H.tables has to stay what this page was drawn from (#144).
        const now = await rpc('mog_editor_get', { p_token: H.token });
        if (!now.ok) throw refused(now);
        const note = (now.data.reviews || []).find(x => x.id === r.id);   // its vendor may have a new name
        if (!note) { gone(); return; }
        const plan = reviewOps(note, now.data.tables);
        if (plan.ops.length) {
          const a = await rpc('mog_editor_apply', { p_token: H.token, p_label: plan.label, p_by: whoName(), p_ops: plan.ops });
          if (!a.ok) {
            throw a.error !== 'CONFLICT' ? refused(a) : changedNow();
          }
        }
      }
      const m = await rpc('mog_editor_review', { p_token: H.token, p_id: r.id, p_status: status });
      if (!m.ok && m.error !== 'Not waiting for review') throw refused(m);
      if (!m.ok && status === 'dismissed') { gone(); return; }
    } catch (e) {
      reviewBusy(false);
      if (e.message === 'SESSION_EXPIRED' && typeof window.mgeReshowGate_ === 'function') window.mgeReshowGate_();
      else say(e.message, e.message, title, next);
      return;
    } finally {
      if (window.MGE_LEAVE_GUARD === hold) window.MGE_LEAVE_GUARD = null;
    }
    if (status === 'applied') { leave(); return; }
    reviewBusy(false);
    H.reviews = H.reviews.filter(x => x.id !== r.id);
    renderReviews();
    if (typeof window.MOG_OVERVIEW_REFRESH === 'function') window.MOG_OVERVIEW_REFRESH();
  }

  function say(en, es, title, onClose) {   // title: what was tried, Undo unless given
    if (typeof window.mgeConfirm_ === 'function') {
      window.mgeConfirm_({ title: title || { en: 'Undo', es: 'Deshacer' }, msg: { en: en, es: es }, cancelLabel: '', confirmLabel: { en: 'OK', es: 'OK' }, onClose: onClose });
    } else {
      window.alert(tr(en, es));
      if (onClose) onClose();
    }
  }

  function askUndo(id) {
    const c = H.changes.find(x => x.id === id);
    if (!c) return;
    const go = function () { doUndo(c); };
    const confirmIt = function () {
      if (typeof window.mgeConfirm_ === 'function') {
        window.mgeConfirm_({ title: { en: 'Undo this change?', es: '¿Deshacer este cambio?' },
                             msg: { en: c.label, es: c.label }, danger: true,
                             confirmLabel: { en: 'Undo', es: 'Deshacer' }, onConfirm: go });
      } else if (window.confirm(tr('Undo this change?', '¿Deshacer este cambio?') + '\n\n' + c.label)) {
        go();
      }
    };
    // Unsaved edits on the page come first (the page reloads after an undo).
    if (typeof window.MGE_LEAVE_GUARD === 'function') window.MGE_LEAVE_GUARD(confirmIt);
    else confirmIt();
  }

  async function doUndo(c) {
    let r;
    try {
      r = await rpc('mog_editor_undo', { p_token: H.token, p_change_id: c.id, p_by: whoName() });
    } catch (e) {
      say(e.message, e.message);
      return;
    }
    if (r.ok) { window.location.reload(); return; }
    if (r.error === 'CONFLICT') {
      const later = r.laterChange;
      say('Something this change touched has changed since' + (later ? ': "' + later.label + '". Undo that first.' : '.'),
          'Algo que tocó este cambio cambió después' + (later ? ': "' + later.label + '". Deshaz eso primero.' : '.'));
      return;
    }
    if (r.error === 'ALREADY_UNDONE') { window.location.reload(); return; }
    if (r.error === 'SESSION_EXPIRED' && typeof window.mgeReshowGate_ === 'function') { window.mgeReshowGate_(); return; }
    refused(r);   // the server's own words, to the console
    say('This can’t be undone yet: a vendor or storage area it needs was removed or renamed after it. Undo that change first.',
        'Todavía no se puede deshacer: un proveedor o un área que necesita se quitó o cambió de nombre después. Deshaz ese cambio primero.');
  }

  // What the Overview page (Overview.html, spec U4) reads and does: the same
  // tables, change log and phone edits this page signed in with, and the
  // same Undo / Apply / Dismiss / Import as the panels.
  const overview = {
    counts: () => CE.call(H.tables, 'getOverviewCounts', [H.changes]).result,
    changes: () => H.changes.slice(),
    reviews: () => (H.reviews || []).slice(),
    reviewLabel: reviewLabel,
    when: when,
    undo: askUndo,
    review: askReview,
    importItems: () => (window.MeImport ? openImport() : null),
    parFlags: parFlags,
    health: () => HOST_CALLS.getStoreHealthReport([]),
    // The Health check's two fixes, on its Overview rows: place_backups (a
    // logged, undoable change) and clear_lockout.
    fix: id => HOST_CALLS.runHealthFix([id]),
    today: () => (SHELL && typeof SHELL.today === 'function' ? SHELL.today() : null),
    goToday: () => { if (SHELL && typeof SHELL.go === 'function') SHELL.go('today'); },
    store: () => H.store
  };

  // For tests (and the Overview).
  window.__MOG_EDITOR_HOST__ = { state: H, server: SERVER, timings: timings, reviewOps: reviewOps, doReview: doReview, overview: overview };
})();
