'use strict';
// GATE: the weekly unscanned-invoices email (schema_v33.sql;
// supabase/functions/close/core.mjs). Every Sunday at 8:00 AM New York the
// night names { step: 'unscanned' } for a MarginEdge-linked store; the
// function sends one email per active GM the claim returns, through the
// mail relay, and a maintainer can send the same email to one address.
// The SQL (who is missing, the Sunday clock, the retries) is pinned by
// supabase/tests/smoke_v33.sql. Here:
//   A. The email: subject [SLUG] Unscanned Invoices (N missing), the concept
//      band, the order range, the table (items, days waiting, 5 days and
//      over in the warning colour), the footer, names escaped, one of each
//      plural, a range that crosses a year.
//   B. The send: one message per GM the claim names, the relay key per
//      person, the recap's sender name; a failed address is retried by the
//      done call and the one that went is listed; a quiet week sends nothing.
//   C. The test email goes to the address given, records a note, and does
//      not mark the week; a bad address and a week with nothing missing send
//      nothing.
//   D. index.ts calls schema_v33's functions, night_schedule.sql posts
//      mog.unscanned_test, and the match is invoice_date after the order date.
// Planted-defect controls on core.mjs.
//
// Run bare: node tests/unscanned_invoices.test.js
// A passing run ends with "unscanned_invoices: ALL PASS".

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const F = require('./fake_apps_script.js');

const CORE = 'supabase/functions/close/core.mjs';
const read = f => fs.readFileSync(path.join(F.REPO, f), 'utf8');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mog-unscanned-'));
let loads = 0;
async function loadCore(coreSrc) {
  const dir = path.join(TMP, String(++loads));
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'shared.mjs'), read('supabase/functions/close/shared.mjs'));
  fs.writeFileSync(path.join(dir, 'core.mjs'), coreSrc);
  return import(pathToFileURL(path.join(dir, 'core.mjs')).href);
}

// The mockup's three rows, on the Rosslyn band. The dates are the picture's
// example; the real window (8 days before Sunday through 2 days before) is
// checked on unscannedRange below.
const ROWS = [
  { date: '2026-11-22', vendor: 'IGF', items: 6, days: 7 },
  { date: '2026-11-24', vendor: 'Organic Butcher', items: 4, days: 5 },
  { date: '2026-11-26', vendor: 'Chef Warehouse', items: 9, days: 3 }
];
const CLAIM = {
  due: true, slug: 'rpr', sunday: '2026-11-29', from: '2026-11-22', to: '2026-11-28',
  location: 'Roll Play - Rosslyn', concept: 'roll-play', attempt: 1,
  missing: ROWS,
  recipients: [{ name: 'Fionah', email: 'gm@example.com' }, { name: 'Second', email: 'gm2@example.com' }]
};
const FOOTER = 'Sent every Sunday at 8:00 AM ET to active GM recipients in Master Ordering Guide (using invoice data synced from MarginEdge at 6:00 PM ET). Orders placed within the last 48 hours are excluded so deliveries have time to be scanned. View full details in the Order History \u2192 Invoices tab.';

function harness(opts) {
  const o = opts || {};
  const calls = { done: [], notes: [], tests: 0 };
  const db = {
    due: async () => [{ slug: 'rpr', step: 'unscanned' }],
    unscannedClaim: async () => o.claim,
    unscannedDone: async (slug, sunday, sent, failed, detail) => {
      calls.done.push({ slug, sunday, sent, failed, detail });
      return { state: failed ? 'try again' : 'sent' };
    },
    note: async (slug, step, cycle, ok, detail) => { calls.notes.push({ slug, step, cycle, ok, detail }); return null; },
    unscannedTest: async () => { calls.tests++; return o.testData; }
  };
  const mail = { sent: [], tried: 0 };
  mail.send = async msg => {
    mail.tried++;
    if (o.fail && o.fail(msg)) return { ok: false, error: 'HTTP 500: fake outage' };
    mail.sent.push(msg);
    return { ok: true, id: 'fake-' + mail.sent.length };
  };
  return { db, mail, calls };
}

async function suite(core) {
  const fails = [];
  const bad = (part, what, got) => fails.push(part + ': ' + what + (got === undefined ? '' : ' :: ' + JSON.stringify(got).slice(0, 300)));

  // ---- A. The email ----
  {
    const e = core.unscannedEmail(CLAIM);
    if (e.subject !== '[RPR] Unscanned Invoices (3 missing)') bad('A', 'the subject is the slug and the count', e.subject);
    if (e.html.indexOf('background:#2d8c6b') < 0 || e.html.indexOf('color:#ffffff') < 0) bad('A', 'Roll Play band is #2d8c6b with white text');
    if (e.html.indexOf('Weekly Unscanned Invoices') < 0) bad('A', 'the subtitle');
    if (e.html.indexOf('Orders Nov 22 \u2013 Nov 28, 2026') < 0 || e.text.indexOf('Orders:   Nov 22 \u2013 Nov 28, 2026') < 0) bad('A', 'the order range', e.text.slice(0, 200));
    if (e.html.indexOf('3 missing invoices') < 0 || e.html.indexOf('Missing Invoices (3)') < 0) bad('A', 'the missing count');
    if (e.text.indexOf('These orders from the past week do not have a matching scanned invoice in MarginEdge yet.') < 0) bad('A', 'the intro');
    for (const row of ROWS) {
      if (e.html.indexOf(row.vendor) < 0 || e.text.indexOf(row.vendor) < 0) bad('A', 'the vendor ' + row.vendor);
      if (e.html.indexOf(row.items + ' items') < 0) bad('A', row.vendor + ' item count');
    }
    if (e.html.indexOf('Sun, Nov 22') < 0 || e.html.indexOf('Tue, Nov 24') < 0 || e.html.indexOf('Thu, Nov 26') < 0) bad('A', 'the order dates');
    if (e.html.indexOf('color:#c2410c;font-weight:700">7 days') < 0 || e.html.indexOf('color:#c2410c;font-weight:700">5 days') < 0) bad('A', '5 days and over are the warning colour');
    if (e.html.indexOf('color:#9aa0a6;font-weight:400">3 days') < 0) bad('A', 'under 5 days stays muted');
    if (e.html.indexOf(FOOTER) < 0 || e.text.indexOf(FOOTER) < 0) bad('A', 'the footer');
    if (e.html.indexOf('Order History') < 0 || e.html.indexOf('Invoices') < 0) bad('A', 'the footer names Order History');
    const odd = core.unscannedEmail({ slug: 'rpr', location: 'A & B <Rosslyn>', concept: 'roll-play', from: '2026-11-22', to: '2026-11-28',
                                      missing: [{ date: '2026-11-22', vendor: 'A & B <Co>', items: 1, days: 1 }] });
    if (odd.subject !== '[RPR] Unscanned Invoices (1 missing)') bad('A', 'one missing stays "missing"', odd.subject);
    if (odd.html.indexOf('1 missing invoice') < 0 || odd.html.indexOf('1 item') < 0 || odd.html.indexOf('1 day') < 0) bad('A', 'the singulars', odd.html);
    if (odd.html.indexOf('A &amp; B &lt;Co&gt;') < 0 || odd.html.indexOf('A &amp; B &lt;Rosslyn&gt;') < 0 || odd.html.indexOf('<Co>') >= 0) bad('A', 'a name is escaped');
    const tny = core.unscannedEmail({ slug: 'tnyt', location: 'Teas\u2019n You Tysons', concept: 'teasnyou', from: '2026-11-21', to: '2026-11-27',
                                      missing: [{ date: '2026-11-24', vendor: 'Sysco', items: 2, days: 5 }] });
    if (tny.html.indexOf('background:#D4A574') < 0 || tny.html.indexOf('color:#1a1a1a') < 0) bad('A', 'Teas\u2019n You band is gold with charcoal text');
    if (tny.html.indexOf('color:#6b5f43') < 0) bad('A', 'the gold band uses the dark sub-line');
    if (tny.subject !== '[TNYT] Unscanned Invoices (1 missing)') bad('A', 'the slug is upper case', tny.subject);
    if (core.unscannedRange('2026-11-21', '2026-11-27') !== 'Nov 21 \u2013 Nov 27, 2026') bad('A', 'the real window reads Nov 21 through Nov 27', core.unscannedRange('2026-11-21', '2026-11-27'));
    if (core.unscannedRange('2026-12-28', '2027-01-01') !== 'Dec 28, 2026 \u2013 Jan 1, 2027') bad('A', 'a range across a year names both years', core.unscannedRange('2026-12-28', '2027-01-01'));
    const flagged = core.unscannedEmail({ slug: 'rpr', location: 'Rosslyn', concept: 'roll-play', from: '2026-11-22', to: '2026-11-28', missing: [
      { date: '2026-11-22', vendor: 'Sysco', items: 1, days: 7, deleted: { source: 'email', number: 'S-9', reason: 'missing page', deleted: '2026-12-08' } },
      { date: '2026-11-24', vendor: 'Chef', items: 2, days: 5, deleted: { source: 'sweep', number: 'C-1', reason: 'No longer in MarginEdge', deleted: '2026-12-07' } }
    ] });
    if (flagged.subject !== '[RPR] Unscanned Invoices (2 missing)') bad('A', 'a flagged invoice still counts as missing', flagged.subject);
    if (flagged.text.indexOf('Deleted in MarginEdge #S-9 — missing page (2026-12-08). Re-upload it to MarginEdge.') < 0) bad('A', 'the email names an email-confirmed removal', flagged.text);
    if (flagged.text.indexOf('No longer in MarginEdge #C-1 (2026-12-07). Re-upload it to MarginEdge.') < 0) bad('A', 'the email names a sweep removal', flagged.text);
    if (flagged.html.indexOf('Deleted in MarginEdge #S-9') < 0 || flagged.html.indexOf('color:#9b1c1c') < 0) bad('A', 'the html names the removal');
    if (e.text.indexOf('Re-upload it to MarginEdge.') >= 0) bad('A', 'a row that is simply unscanned has no removal note');
  }

  // ---- B. The send ----
  {
    const h = harness({ claim: CLAIM });
    const out = await core.runNight(h.db, h.mail, {}, { clock: () => 0 });
    if (h.mail.sent.length !== 2) bad('B', 'one email per GM', h.mail.sent.map(m => m.to));
    else {
      const tos = h.mail.sent.map(m => m.to).sort();
      if (tos[0] !== 'gm2@example.com' || tos[1] !== 'gm@example.com') bad('B', 'only the claim\'s GMs', tos);
      if (h.mail.sent.some(m => m.subject !== '[RPR] Unscanned Invoices (3 missing)')) bad('B', 'the subject on the wire');
      if (h.mail.sent.some(m => m.name !== 'Master Ordering Guide')) bad('B', 'the recap\'s sender name');
      const keys = h.mail.sent.map(m => m.idempotencyKey).sort();
      if (keys[0] !== 'mog-unscanned/rpr/2026-11-29/gm2@example.com' || keys[1] !== 'mog-unscanned/rpr/2026-11-29/gm@example.com') bad('B', 'a relay key per recipient', keys);
      if (!h.mail.sent[0].html || !h.mail.sent[0].text) bad('B', 'both html and text');
    }
    const d = h.calls.done[0];
    if (!d || d.slug !== 'rpr' || d.sunday !== '2026-11-29' || d.failed !== 0 || d.sent.slice().sort().join(',') !== 'gm2@example.com,gm@example.com') bad('B', 'done lists both addresses', d);
    if (!out.ran || out.ran[0].sent !== 2 || out.ran[0].failed !== 0) bad('B', 'the run reports both sent', out.ran);

    const h2 = harness({ claim: CLAIM, fail: m => m.to === 'gm2@example.com' });
    await core.runNight(h2.db, h2.mail, {}, { clock: () => 0 });
    const d2 = h2.calls.done[0];
    if (!d2 || d2.failed !== 1 || JSON.stringify(d2.sent) !== '["gm@example.com"]') bad('B', 'a failed address is counted and the one that went is kept', d2);
    if (!d2 || !d2.detail || !d2.detail.errors || d2.detail.errors[0].indexOf('HTTP 500') < 0) bad('B', 'the error is recorded', d2 && d2.detail);

    const h3 = harness({ claim: { due: false, quiet: true, reason: 'nothing missing' } });
    const out3 = await core.runNight(h3.db, h3.mail, {}, { clock: () => 0 });
    if (h3.mail.tried || h3.calls.done.length) bad('B', 'a quiet week sends nothing and records no send', { tried: h3.mail.tried, done: h3.calls.done });
    if (!out3.ran || !out3.ran[0] || out3.ran[0].quiet !== true) bad('B', 'the run says the week was quiet', out3.ran);
  }

  // ---- C. The test email ----
  {
    const data = { ok: true, slug: 'rpr', sunday: '2026-11-29', from: '2026-11-21', to: '2026-11-27',
                   location: 'Roll Play - Rosslyn', concept: 'roll-play', missing: ROWS };
    const h = harness({ testData: data });
    const out = await core.runNight(h.db, h.mail, { step: 'unscanned_test', slug: 'rpr', to: 'Me@Example.com' }, { clock: () => 0 });
    if (h.mail.sent.length !== 1 || h.mail.sent[0].to !== 'Me@Example.com') bad('C', 'the test goes to the address given', h.mail.sent);
    else if (h.mail.sent[0].subject !== '[RPR] Unscanned Invoices (3 missing)') bad('C', 'the test uses the real subject', h.mail.sent[0].subject);
    else if (h.mail.sent[0].idempotencyKey !== 'mog-unscanned-test/rpr/2026-11-29/me@example.com') bad('C', 'the test key is not a GM\'s key', h.mail.sent[0].idempotencyKey);
    if (h.calls.done.length) bad('C', 'the test does not mark the week sent', h.calls.done);
    const note = h.calls.notes[0];
    if (!note || note.step !== 'unscanned_test' || note.cycle !== '2026-11-29' || !note.ok || note.detail.sent !== 1) bad('C', 'a note, without the address', note);
    if (!out.ok || out.subject !== '[RPR] Unscanned Invoices (3 missing)') bad('C', 'the answer is the subject', out);

    const badTo = harness({ testData: data });
    const outB = await core.runNight(badTo.db, badTo.mail, { step: 'unscanned_test', slug: 'rpr', to: 'not-an-email' }, { clock: () => 0 });
    if (badTo.mail.tried || badTo.calls.tests || outB.ok !== false) bad('C', 'a bad address sends nothing', outB);

    const none = harness({ testData: { ok: false, error: 'nothing missing' } });
    const outN = await core.runNight(none.db, none.mail, { step: 'unscanned_test', slug: 'rpr', to: 'me@example.com' }, { clock: () => 0 });
    if (none.mail.tried || none.calls.notes.length || outN.error !== 'nothing missing') bad('C', 'nothing missing sends nothing', outN);
  }

  return fails;
}

function staticChecks() {
  const fails = [];
  const idx = read('supabase/functions/close/index.ts');
  const sql = read('supabase/schema_v33.sql');
  const sched = read('supabase/night_schedule.sql');
  for (const call of ['mog.unscanned_claim(', 'mog.unscanned_done(', 'mog.unscanned_test_data(']) {
    if (idx.indexOf(call) < 0) fails.push('D: index.ts calls ' + call);
  }
  if (!/i\.invoice_date > ord\.cycle_date/.test(sql)) fails.push('D: the match is not invoice_date after the order date');
  if (/invoice_date >=/.test(sql)) fails.push('D: a same-day invoice still matches');
  if (!/create or replace function mog\.unscanned_test\(p_slug text, p_to text\)[\s\S]*?jsonb_build_object\('step', 'unscanned_test'/.test(sched)) fails.push('D: night_schedule.sql posts the unscanned_test step');
  if (sched.indexOf('revoke all on function mog.unscanned_test(text, text) from public, anon, authenticated;') < 0) fails.push('D: night_schedule.sql closes mog.unscanned_test()');
  return fails;
}

const CONTROLS = [
  { name: 'the night never runs the email', find: "      else if (d.step === 'unscanned') ran.push(await runUnscanned(db, mail, d.slug));\n", replace: '' },
  { name: 'the test step is not routed', find: "  if (body.step === 'unscanned_test') return runUnscannedTest(db, mail, body);\n", replace: '' },
  { name: 'a quiet week still sends', find: "  if (!claim || !claim.due) {\n    return { slug, step: 'unscanned', due: false, quiet: !!(claim && claim.quiet), reason: (claim && claim.reason) || null };\n  }\n", replace: '' },
  { name: 'the subject uses the location', find: "  const subject = '[' + slug + '] Unscanned Invoices (' + n + ' missing)';", replace: "  const subject = '[' + location + '] Unscanned Invoices (' + n + ' missing)';" },
  { name: 'a vendor name is not escaped', find: "escHtml(row.vendor)", replace: "row.vendor" },
  { name: 'no relay key', find: "idempotencyKey: unscannedIdempotencyKey(slug, claim.sunday, r.email)", replace: "idempotencyKey: ''" },
  { name: 'a failed send is recorded as sent', find: "await db.unscannedDone(slug, claim.sunday, sentTo, failed,", replace: "await db.unscannedDone(slug, claim.sunday, sentTo, 0," },
  { name: 'the test marks the week sent', find: "  const data = await db.unscannedTest(slug);", replace: "  const data = await db.unscannedTest(slug); await db.unscannedDone(slug, data && data.sunday, [], 0, {});" }
];

(async () => {
  try {
    const plain = read(CORE);
    const fails = (await suite(await loadCore(plain))).concat(staticChecks());
    if (fails.length) {
      console.log('FAIL  ' + fails.length + ' problem(s):');
      for (const f of fails) console.log('  ' + f);
      process.exitCode = 1;
      return;
    }
    console.log('PASS  the email: [SLUG] subject, concept band, range, table, warning colour from 5 days, footer, escaped names');
    console.log('PASS  one email per GM with its relay key; a failure is retried; a quiet week sends nothing');
    console.log('PASS  the test email goes to the given address and does not mark the week; index.ts and the schedule call v33');
    let missed = 0;
    for (const c of CONTROLS) {
      const planted = F.plant(plain, c.find, c.replace);
      let caught;
      try { caught = (await suite(await loadCore(planted))).length > 0; } catch (e) { caught = true; }
      if (!caught) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) { process.exitCode = 1; return; }
    console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
    console.log('unscanned_invoices: ALL PASS');
  } catch (e) {
    console.log('FAIL  ' + (e.stack || e));
    process.exitCode = 1;
  } finally {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* temp */ }
  }
})();
