# Gate edits that go with apply_fix.py, on the scratch copy (fix/).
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

patch('tests/hq_edit_store.test.js', [
 ("JSON.stringify({ slug: 'leidtyson', site: 'Tysons Corner', abbr: 'LEIDTYSB', address: '1 Main St', isTest: true })) fail('form', 'editRow: ' + JSON.stringify(row));",
  "JSON.stringify({ slug: 'leidtyson', site: 'Tysons Corner', address: '1 Main St' })) fail('form', 'editRow: ' + JSON.stringify(row));\n"
  "  if (JSON.stringify(HQS.editRow(f0)) !== '{\"slug\":\"leidtyson\"}') fail('form', 'an untouched form sends ' + JSON.stringify(HQS.editRow(f0)));"),
 ("    rpc: async (fn, params) => JSON.parse(JSON.stringify(sb.handle(fn, JSON.parse(JSON.stringify(params))))),",
  "    // P.lose: the server takes the save, its answer never comes back.\n"
  "    rpc: async (fn, params) => {\n"
  "      const r = JSON.parse(JSON.stringify(sb.handle(fn, JSON.parse(JSON.stringify(params)))));\n"
  "      if (P.lose && fn === 'mog_hq_stores') { P.lose = false; throw new Error('The server did not answer.'); }\n"
  "      return r;\n"
  "    },"),
 ("    fail('save', 'a code alone: ' + c.slice(0, 160));\n  }\n  return fails;",
  "    fail('save', 'a code alone: ' + c.slice(0, 160));\n  }\n\n"
  "  // An old form (audit #113): someone renamed the store, changed its code and\n"
  "  // took it back to test since this one opened; only the address goes.\n"
  "  await P.click({ 'data-st-edit': 'leidtyson' });\n"
  "  if (!edit({ slug: 'leidtyson', site: 'Vienna', abbr: 'LVB', isTest: true }).ok) fail('fake', 'the other save');\n"
  "  P.type('address', '9 Pike');\n"
  "  await P.click({ 'data-st-edit-save': '1' });\n"
  "  if (s.profile.location !== 'Lei\\'d Poke Vienna BOH (TEST)' || s.profile.abbr !== 'LVB' || !s.isTest || s.address !== '9 Pike') {\n"
  "    fail('old form', JSON.stringify({ loc: s.profile.location, abbr: s.profile.abbr, test: s.isTest, addr: s.address }));\n  }\n\n"
  "  // A lost answer (audit #116): it says it may have saved, Save stays open\n"
  "  // (typed back too), and the next save still says \"Update <slug>\".\n"
  "  await P.click({ 'data-st-edit': 'tnytf' });\n"
  "  P.type('site', 'Tysons Galleria');\n"
  "  P.lose = true;\n"
  "  await P.click({ 'data-st-edit-save': '1' });\n"
  "  if (!/may have saved: press Save changes again/.test(P.els['st-es-status'].textContent) || P.els['es-save'].disabled) fail('lost', 'the status: ' + P.els['st-es-status'].textContent);\n"
  "  P.type('site', 'Tysons');\n"
  "  if (P.els['es-save'].disabled) fail('lost', 'typed back, Save is closed though the new name may be saved');\n"
  "  P.type('site', 'Tysons Galleria');\n"
  "  await P.click({ 'data-st-edit-save': '1' });\n"
  "  const l = P.stores();\n"
  "  if (!/\"Update tnytf\"/.test(l) || l.indexOf('Name: Teas\\'n You Tysons FOH → Teas\\'n You Tysons Galleria FOH') < 0) fail('lost', 'the page after: ' + l.slice(0, 160));\n"
  "  return fails;"),
 ("    old: \"    if (r.isTest !== !!w.isTest) out.push('test');\", neu: '' },",
  "    old: \"    if ('isTest' in r) out.push('test');\", neu: '' },\n"
  "  { name: 'the save sends the whole form', where: 'page', bites: 'old form',\n"
  "    old: \"if (v[k] !== f.was[k] || (f.sent && k in f.sent)) r[k] = v[k];\", neu: 'r[k] = v[k];' },\n"
  "  { name: 'a lost answer isn\\'t remembered', where: 'page', bites: 'lost',\n"
  "    old: \"        if (K.lost) f.sent = Object.assign({}, f.sent, row);\\n\", neu: '' },\n"
  "  { name: 'the fake refuses a site left out', where: 'fake', bites: 'old form',\n"
  "    old: \"(sent('site') ? str('site') : bare)\", neu: \"str('site')\" },"),
])
patch('tests/unscanned_invoices.test.js', [
 ("    else if (h.mail.sent[0].idempotencyKey !== 'mog-unscanned-test/rpr/2026-11-29/me@example.com') bad('C', 'the test key is not a GM\\'s key', h.mail.sent[0].idempotencyKey);",
  "    else if (!/^mog-unscanned-test\\/\\d{13}\\/rpr\\/2026-11-29\\/me@example\\.com$/.test(h.mail.sent[0].idempotencyKey)) bad('C', 'the test key is its own: not a GM\\'s, with the time, so a second test isn\\'t taken for the first (audit #124)', h.mail.sent[0].idempotencyKey);"),
 ("  { name: 'no relay key', find:",
  "  { name: 'every test has the same relay key', find: \"'mog-unscanned-test/' + Date.now() + '/' + \", replace: \"'mog-unscanned-test/' + \" },\n"
  "  { name: 'no relay key', find:"),
])
