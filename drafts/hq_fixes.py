# Applies the proposed #113/#116/#124 edits to the scratch copy (fix/), each anchor exactly once.
import io, os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fix')
def patch(rel, pairs):
    p = os.path.join(ROOT, rel)
    s = io.open(p, encoding='utf-8', newline='').read()
    for old, new in pairs:
        if s.count(old) != 1:
            sys.exit('%s: anchor found %d times: %r' % (rel, s.count(old), old[:90]))
        s = s.replace(old, new)
    io.open(p, 'w', encoding='utf-8', newline='').write(s)
    print('patched', rel)

patch('template/hq/stores.js', [
 # was: the site too, the address trimmed
 ("             was: { location: st.location || '', abbr: st.abbr || '', address: st.address || '', isTest: !!st.isTest } };",
  "             was: { location: st.location || '', site: siteOf(st), abbr: st.abbr || '', address: String(st.address || '').trim(), isTest: !!st.isTest } };"),
 ("""  // What the save sends (mog_hq_stores 'edit').
  function editRow(f) {
    return { slug: f.slug, site: site(f.site), abbr: String(f.abbr || '').trim().toUpperCase(),
             address: String(f.address || '').trim(), isTest: !!f.isTest };
  }
""",
  """  // What the save sends (mog_hq_stores 'edit'): only what this form changed.
  // A key left out keeps what the store has now, so an old form never puts
  // back someone's newer change (audit #113, schema v44). f.sent: a try whose
  // answer was lost, so what it sent may be saved: those keys go again (#116).
  function editRow(f) {
    const v = { site: site(f.site), abbr: String(f.abbr || '').trim().toUpperCase(),
                address: String(f.address || '').trim(), isTest: !!f.isTest };
    const r = { slug: f.slug };
    for (const k of Object.keys(v)) if (v[k] !== f.was[k] || (f.sent && k in f.sent)) r[k] = v[k];
    return r;
  }
"""),
 ("""    const r = editRow(f), w = f.was || {}, out = [];
    if (locationOf(f) !== w.location) out.push('name');
    if (r.abbr !== w.abbr) out.push('code');
    if (r.address !== String(w.address || '').trim()) out.push('address');
    if (r.isTest !== !!w.isTest) out.push('test');
    return out;
""",
  """    const r = editRow(f), out = [];
    if ('site' in r || locationOf(f) !== f.was.location) out.push('name');
    if ('abbr' in r) out.push('code');
    if ('address' in r) out.push('address');
    if ('isTest' in r) out.push('test');
    return out;
"""),
 # send(): say when the answer, not the save, is what failed
 ("""      K.busy = true;
      try {
        const r = await hq.rpc('mog_hq_stores',""",
  """      K.busy = true; K.lost = false;
      try {
        const r = await hq.rpc('mog_hq_stores',"""),
 ("""      } catch (err) { say(key, err.message, true); return null; }
      finally { K.busy = false; }""",
  """      } catch (err) { K.lost = true; say(key, err.message + (LOST[action] ? LOST[action](row.slug) : ''), true); return null; }
      finally { K.busy = false; }"""),
 ("""    // ---- Saves ----
    async function send(""",
  """    // ---- Saves ----
    // No answer isn't "not saved": what to do, so the "Tell Claude" card isn't
    // lost with it (audit #116).
    const LOST = {
      edit: () => ' It may have saved: press Save changes again to be sure.',
      create: slug => ' The store may have been made: reload the page first. If it\\'s listed, tell Claude "Publish ' + slug + '".',
      retire: slug => ' The store may be gone: reload the page first. If it is, tell Claude "Remove ' + slug + '".'
    };
    async function send("""),
 ("""      const d = await send('edit', editRow(f), 'es');
      if (!d) {
        let m = K.msg.es;
""",
  """      const row = editRow(f), d = await send('edit', row, 'es');
      if (!d) {
        if (K.lost) f.sent = Object.assign({}, f.sent, row);
        let m = K.msg.es;
"""),
 ("""      K.edited = d; K.edit = null; K.created = null; K.msg = {}; K.pinFor = null;""",
  """      // After a lost answer the server may say "nothing to change": the card
      // tells what changed since the form opened.
      if (f.sent) {
        d.changed = editChanges(Object.assign(formFrom(Object.assign({}, d, { concept: f.concept, side: f.side })), { was: f.was }));
        d.was = f.was.location; d.web = d.changed.some(k => k !== 'code');
      }
      K.edited = d; K.edit = null; K.created = null; K.msg = {}; K.pinFor = null;"""),
])

patch('tests/fake_supabase.js', [
 ("    const site = str('site').trim().replace(/\\s+/g, ' ');\n    const abbr = str('abbr').trim().toUpperCase();\n    const address = Object",
  "    // v44 (audit #113): a site or a code left out is the store's own.\n"
  "    const sent = k => Object.prototype.hasOwnProperty.call(row, k);\n"
  "    const own = String(was || '').replace(/\\s*\\(TEST\\)\\s*$/i, '').replace(/\\s+(BOH|FOH)$/i, '');\n"
  "    const bare = own.replace(/[\\u2019\\u2018]/g, '\\'').toLowerCase().indexOf(cname.toLowerCase() + ' ') === 0 ? own.slice(cname.length + 1) : own;\n"
  "    const site = (sent('site') ? str('site') : bare).trim().replace(/\\s+/g, ' ');\n"
  "    const abbr = (sent('abbr') ? str('abbr') : String(s.profile.abbr || '')).trim().toUpperCase();\n"
  "    const address = Object"),
])

patch('supabase/functions/close/core.mjs', [
 ("                            idempotencyKey: ('mog-unscanned-test/' + slug + '/' + data.sunday + '/' + to.toLowerCase()).slice(0, 256) });",
  "                            // The time first: every test is its own email, and a retry of this one still isn't sent twice.\n"
  "                            idempotencyKey: ('mog-unscanned-test/' + Date.now() + '/' + slug + '/' + data.sunday + '/' + to.toLowerCase()).slice(0, 256) });"),
])
