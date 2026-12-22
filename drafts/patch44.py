# The client and fake side of the draft, into src44 only. Each replacement must match exactly once.
import io, os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'src44')
ONLY = set(sys.argv[1:])   # e.g. "fake" to patch the fake alone

def patch(tag, rel, pairs):
    if ONLY and tag not in ONLY:
        return
    p = os.path.join(ROOT, rel)
    s = io.open(p, encoding='utf-8', newline='').read()
    crlf = '\r\n' in s
    s = s.replace('\r\n', '\n')
    for old, new in pairs:
        n = s.count(old)
        if n != 1:
            raise SystemExit('%s: found %d of %r' % (rel, n, old[:90]))
        s = s.replace(old, new)
    io.open(p, 'w', encoding='utf-8', newline='').write(s.replace('\n', '\r\n') if crlf else s)
    print('patched', rel, len(pairs))

patch('fake', 'tests/fake_supabase.js', [
    # #112
    ("    const out = s.sessions.size;\n    s.sessions.clear();\n    return ok({ slug, location: s.profile.location, signedOut: out });",
     "    // v44 (audit #112): the other side's sign-ins end too.\n"
     "    let out = 0;\n"
     "    for (const x of [s, this.stores.get(this.siblingOf(slug))]) if (x) { out += x.sessions.size; x.sessions.clear(); }\n"
     "    return ok({ slug, location: s.profile.location, signedOut: out });"),
    # #114
    ("    const changed = [];\n    if (was !== loc) changed.push('name');",
     "    const pairName = () => { const o = this.stores.get(this.siblingOf(slug)); return o ? o.profile.location : null; };\n"
     "    const pairWas = pairName();\n"
     "    const changed = [];\n    if (was !== loc) changed.push('name');"),
    ("    return ok({ slug, location: loc, was, abbr, address, isTest, wasTest: changed.indexOf('test') >= 0 ? !isTest : isTest,\n"
     "                changed, web: changed.some(c => c === 'name' || c === 'address' || c === 'test') });",
     "    const pair = pairName();   // v44 (audit #114): named only when the save ended or made a pair\n"
     "    return ok(Object.assign({ slug, location: loc, was, abbr, address, isTest, wasTest: changed.indexOf('test') >= 0 ? !isTest : isTest,\n"
     "                changed, web: changed.some(c => c === 'name' || c === 'address' || c === 'test') },\n"
     "                pair !== pairWas ? { pairWas, pair } : {}));"),
    # #119
    ("      const onHand = toOnHand(e.onHand);\n"
     "      latest.set(vendor + '\\u0001' + id, { vendor, id, onHand: onHand !== null && onHand >= 0 && onHand <= 100000 ? onHand : null });",
     "      latest.set(vendor + '\\u0001' + id, { vendor, id, onHand: toOnHand(e.onHand) });"),
    ("    const m = this.countsFor(s, cycle);\n    for (const [k, v] of latest) {\n",
     "    // v44 (audit #119): a number outside 0 to 100000 is skipped, never blanks the one before.\n"
     "    for (const [k, v] of latest) if (v.onHand !== null && !(v.onHand >= 0 && v.onHand <= 100000)) latest.delete(k);\n"
     "    const m = this.countsFor(s, cycle);\n    for (const [k, v] of latest) {\n"),
    # #125
    (".replace(/\\s+/g, ' ').trim().slice(0, 60).trim();", ".replace(/\\s+/g, ' ').trim().slice(0, 40).trim();"),
])

patch('page', 'template/hq/stores.js', [
    ("      if (has('name') || has('code')) rows.push('Phones and Manage show it from their next refresh');\n",
     "      if (has('name') || has('code')) rows.push('Phones and Manage show it from their next refresh');\n"
     "      if (e.pair) rows.push('Now paired with ' + e.pair + ': the app has a BOH | FOH switch, and each side\\'s PIN opens both');\n"),
    ("        (rows.length ? '<ul class=\"clist\">' + rows.map(li).join('') + '</ul>' : '') + web + '</section>';\n    }\n    function deletedCard",
     "        (rows.length ? '<ul class=\"clist\">' + rows.map(li).join('') + '</ul>' : '') +\n"
     "        (e.pairWas ? '<div class=\"warnbox\">No longer paired with ' + esc(e.pairWas) + ': no BOH | FOH switch, and each PIN opens its own side only. ' +\n"
     "          'Give both the same site and the same Test tick to pair them.</div>' : '') + web + '</section>';\n    }\n    function deletedCard"),
])

patch('app', 'template/index.html', [
    # a PIN changed in HQ while this page was signed in with the old one
    ("      { p_slug: window.MOG_SUPABASE.slug, p_pin: state.pin }, timeoutMs);\n    if (!body.ok) throw envelopeError_(body);\n",
     "      { p_slug: window.MOG_SUPABASE.slug, p_pin: state.pin }, timeoutMs);\n"
     "    // Signed in with this PIN before and refused now: it was changed in HQ.\n"
     "    // Sent again at every live tick it would lock the store out for everyone\n"
     "    // (5 wrong, 5 minutes), so it's let go and the PIN screen asks.\n"
     "    if (body.error === 'Invalid PIN' && direct.mode === 'direct') {\n"
     "      state.pin = '';\n"
     "      direct.mode = null;\n"
     "      if (typeof direct.onSrEnd === 'function') direct.onSrEnd('pinChanged');\n"
     "    }\n"
     "    if (!body.ok) throw envelopeError_(body);\n"),
    ("  function srSessionEnded_() {\n    srForget_();\n",
     "  function srSessionEnded_(note) {\n    srForget_();\n    try { sessionStorage.removeItem('mog_pin_session'); } catch (e) { /* non-fatal */ }\n"),
    ("    stopCutoffTick_();\n    showPinScreen('srLinkExpired');\n", "    stopCutoffTick_();\n    showPinScreen(note || 'srLinkExpired');\n"),
    ("      srLinkExpired:    {", "      pinChanged:       { en: 'The store PIN was changed. Enter the new one.', es: 'El PIN de la tienda cambió. Escribe el nuevo.' },\n      srLinkExpired:    {"),
    # #119
    ("    if (val !== null && !isNaN(val) && val < 0) { val = 0; input.value = '0'; }\n",
     "    if (val !== null && !isNaN(val) && val < 0) { val = 0; input.value = '0'; }\n"
     "    // Over the most the server takes (mog.upsert_counts): the last number stays.\n"
     "    if (val > 100000) {\n"
     "      const was = (state.countContext.items.find(i => i.id === id) || {}).onHand;\n"
     "      input.value = (was === null || was === undefined) ? '' : was;\n"
     "      return;\n"
     "    }\n"),
])
