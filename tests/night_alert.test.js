'use strict';
// GATE: the maintainer's alert (schema_v31.sql; supabase/functions/close/
// core.mjs's runAlert and runAlertTest; audit #38). A store whose close is
// still due an hour after its midnight, or whose recap gave up after 3
// tries, gets one email to the backup watch's address through the mail
// relay; again once a day while it lasts, an hour after a failed send.
//
//   A. A stuck close, by core.mjs's runNight against the fake Supabase (whose
//      mog.night_* alert copies smoke_v31.sql pins to the SQL): nothing
//      before 1 AM or without an address; one email at 1:05 naming the
//      store, the cycle, the failed tries and the last error, with the
//      close function's logs and the night-log query; not again within the
//      day; a day later again, naming the first report; none once it closed.
//   B. A recap that gave up: its last error and the SQL that tries it again;
//      a failed send kept with its error, not tried within the hour, tried
//      after it with the same relay key; both kinds in one email; names
//      escaped in the HTML.
//   C. The test email: refused without an address; else a [TEST] email to
//      the address (the made-up sample when nothing is wrong, today's
//      problems otherwise), recording nothing.
//   D. index.ts calls the SQL functions schema_v31.sql defines, and
//      night_schedule.sql's mog.night_alert_test() posts the test step.
// Planted-defect controls on core.mjs.
//
// Run bare: node tests/night_alert.test.js     ends "night_alert: ALL PASS"

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const F = require('./fake_apps_script.js');
const { FakeSupabase } = require('./fake_supabase.js');

const H = 3600000, M = 60000;
const NIGHT = Date.UTC(2026, 10, 12, 0, 0, 0);   // midnight after cycle 11-11 (the fake's "local" is UTC)
const TO = 'watch@example.com';
const CORE = 'supabase/functions/close/core.mjs';
const LOGS = 'https://supabase.com/dashboard/project/mnfwqmrstdeuczveyykv/functions/close/logs';
const clone = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
const read = f => fs.readFileSync(path.join(F.REPO, f), 'utf8');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mog-night-alert-'));
let loads = 0;
async function loadCore(coreSrc) {
  const dir = path.join(TMP, String(++loads));
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'shared.mjs'), read('supabase/functions/close/shared.mjs'));
  fs.writeFileSync(path.join(dir, 'core.mjs'), coreSrc);
  return import(pathToFileURL(path.join(dir, 'core.mjs')).href);
}

// The db index.ts gives runNight, on the fake; answers cross JSON as on the
// wire. A store in `failing` can't be planned: its close throws every run,
// and runNight logs the failed try, as a database error would.
function makeDb(sb, failing) {
  return {
    secretOk: async s => s === 'secret',
    due: async () => clone(sb.nightDue(sb.nowMs)),
    plan: async slug => { if (failing.has(slug)) throw new Error('database unreachable for ' + slug); return { due: false }; },
    note: async (slug, step, cycle, ok, detail) => { sb.nightNote(slug, step, cycle, ok, clone(detail)); return null; },
    recapClaim: async () => ({ due: false }),
    backupClaim: async () => ({ due: false }),
    alertClaim: async () => clone(sb.nightAlertClaim(sb.nowMs)),
    alertDone: async (claimedAt, ok, detail) => clone(sb.nightAlertDone(claimedAt, ok, clone(detail))),
    alertTest: async () => clone(Object.assign(sb.backupTestData(sb.nowMs), { problems: sb.nightProblems(sb.nowMs) }))
  };
}
function makeMail() {
  const m = { sent: [], tried: 0, keys: [], failing: false };
  m.send = async msg => {
    m.tried++;
    m.keys.push(msg.idempotencyKey);
    if (m.failing) return { ok: false, error: 'HTTP 500: fake outage' };
    m.sent.push(clone(msg));
    return { ok: true, id: 'fake-' + m.sent.length };
  };
  return m;
}
function store(sb, slug, location, cycle) {
  sb.provision(slug);
  const s = sb.stores.get(slug);
  Object.assign(s, { closeDirect: true, location, catalog: { location }, recapDue: null, recapTries: 0, recapNextAt: null, recapSentFor: null,
                     state: { cycleDate: cycle, dayOfWeek: 'Wed', emergencyOverride: false, vendorPicks: {}, todaysLog: [] } });
  return s;
}
function fresh() {
  const sb = new FakeSupabase(NIGHT - 2 * H);
  sb.backupWatch.staleHours = 240;   // keep the backup watchdog quiet
  return sb;
}

async function suite(core) {
  const fails = [];
  const bad = (part, what, got) => fails.push(part + ': ' + what + (got === undefined ? '' : ' :: ' + JSON.stringify(got).slice(0, 260)));

  // ---- A. A stuck close ----
  {
    const sb = fresh();
    const mail = makeMail();
    const failing = new Set(['zza']);
    store(sb, 'zza', 'Rosslyn BOH', '2026-11-11');
    const night = body => core.runNight(makeDb(sb, failing), mail, body || {}, { now: () => new Date(sb.nowMs), clock: () => 0 });
    for (const t of [5, 20, 35, 50]) { sb.nowMs = NIGHT + t * M; await night(); }
    if (mail.tried) bad('A', 'nothing before 1 AM', mail.sent);
    sb.nowMs = NIGHT + 65 * M;
    await night();
    if (mail.tried) bad('A', 'no address: nothing is sent', mail.sent);
    sb.backupWatch.alertTo = TO;
    sb.nowMs = NIGHT + 66 * M;
    const r1 = await night();
    const e = mail.sent[0];
    if (mail.sent.length !== 1 || !e || e.to !== TO) bad('A', '1:06 AM: one email to the watch\'s address', mail.sent);
    else {
      if (e.subject !== 'MOG night: close not run at Rosslyn BOH') bad('A', 'the subject names the store', e.subject);
      if (e.text.indexOf('Rosslyn BOH (zza): the close of Wed Nov 11 has not run.') < 0) bad('A', 'the text names the store, its slug and the cycle', e.text);
      if (e.text.indexOf('Failed tries in the last 24 hours: 6. The last, Wed Nov 11, 8:06 PM: database unreachable for zza.') < 0) bad('A', 'the failed tries and the last error, in New York time', e.text);
      if (e.text.indexOf(LOGS) < 0 || e.html.indexOf('<a href="' + LOGS + '">') < 0) bad('A', 'the close function\'s logs, linked', e.html);
      if (e.text.indexOf("select * from mog.night_log where slug = 'zza' order by id desc limit 10;") < 0) bad('A', 'the night-log query', e.text);
      if (e.name !== 'Master Ordering Guide') bad('A', 'sent under the recaps\' name', e.name);
      if (!/^mog-night-alert\/[0-9a-f]{32}$/.test(e.idempotencyKey || '')) bad('A', 'the claim\'s relay key', e.idempotencyKey);
      if (e.text.indexOf('First reported') >= 0) bad('A', 'a first alert names no earlier report', e.text);
    }
    if (!r1.ran.some(x => x.step === 'alert' && x.sent === 1 && x.problems.join() === 'zza/close/2026-11-11')) bad('A', 'the run reports it', r1.ran);
    const row = sb.nightAlerts.get('zza|close|2026-11-11');
    if (!row || row.lastOk !== true || row.sends !== 1) bad('A', 'the send is kept as done', row);

    sb.nowMs = NIGHT + 81 * M;
    await night();
    sb.nowMs = NIGHT + 66 * M + 23 * H + 50 * M;
    await night();
    if (mail.tried !== 1) bad('A', 'not again within the day', mail.tried);
    sb.nowMs = NIGHT + 66 * M + 24 * H;
    await night();
    const e2 = mail.sent[1];
    if (mail.sent.length !== 2 || !e2) bad('A', 'still stuck a day later: again', mail.sent.length);
    else {
      if (e2.text.indexOf('First reported Wed Nov 11, 8:06 PM.') < 0) bad('A', 'the reminder names the first report', e2.text);
      if (e2.idempotencyKey === e.idempotencyKey) bad('A', 'a new day, a new relay key', e2.idempotencyKey);
    }

    sb.stores.get('zza').state.cycleDate = '2026-11-14';   // it closed (the run below is 1:06 AM on 11-14)
    failing.clear();
    sb.nowMs = NIGHT + 66 * M + 48 * H;
    await night();
    if (mail.sent.length !== 2) bad('A', 'once it closed, nothing more', mail.sent.length);
  }

  // ---- B. A recap that gave up; a failed send; both kinds; escaping ----
  {
    const sb = fresh();
    const mail = makeMail();
    sb.backupWatch.alertTo = TO;
    const s = store(sb, 'zzb', 'Founders BOH & <FOH>', '2026-11-12');
    Object.assign(s, { recapDue: '2026-11-11', recapTries: 3, recapNextAt: NIGHT + 45 * M });
    sb.nowMs = NIGHT + 30 * M;
    sb.nightNote('zzb', 'recap', '2026-11-11', false, { errors: ['relay: QUOTA'], sent: 0, failed: 2, state: 'gave up', attempt: 3 });
    const night = body => core.runNight(makeDb(sb, new Set()), mail, body || {}, { now: () => new Date(sb.nowMs), clock: () => 0 });
    sb.nowMs = NIGHT + 40 * M;
    await night();
    if (mail.tried) bad('B', 'the last try\'s 15 minutes not up: nothing', mail.tried);
    mail.failing = true;
    sb.nowMs = NIGHT + 50 * M;
    const r1 = await night();
    const k1 = mail.keys[0];
    const row = sb.nightAlerts.get('zzb|recap|2026-11-11');
    if (mail.tried !== 1 || !row || row.lastOk !== false || !/fake outage/.test(JSON.stringify(row.detail))) bad('B', 'a failed send is kept with its error', row);
    if (!r1.ran.some(x => x.step === 'alert' && x.sent === 0 && /fake outage/.test(x.error || ''))) bad('B', 'the run reports the failure', r1.ran);
    sb.nowMs = NIGHT + 50 * M + 45 * M;
    await night();
    if (mail.tried !== 1) bad('B', 'a failed send is not tried again within the hour', mail.tried);
    mail.failing = false;
    sb.nowMs = NIGHT + 50 * M + 61 * M;
    await night();
    const e = mail.sent[0];
    if (mail.tried !== 2 || !e) bad('B', 'tried again after an hour', mail.tried);
    else {
      if (mail.keys[1] !== k1) bad('B', 'the retry keeps the relay key (same day, same problems)', mail.keys);
      if (e.subject !== 'MOG night: recap not sent for Founders BOH & <FOH>') bad('B', 'the subject names the store', e.subject);
      if (e.text.indexOf('(zzb): the recap for Wed Nov 11 gave up after 3 tries; nobody on its list got it.') < 0) bad('B', 'the text says the recap gave up', e.text);
      if (e.text.indexOf('The last try, Wed Nov 11, 7:30 PM: relay: QUOTA (2 failed, 0 sent).') < 0) bad('B', 'the last try\'s error and counts', e.text);
      if (e.text.indexOf("update mog.store_state set recap_tries = 0, recap_next_at = null where slug = 'zzb' and recap_due = '2026-11-11';") < 0) bad('B', 'the SQL that tries it again', e.text);
      if (e.html.indexOf('Founders BOH &amp; &lt;FOH&gt;') < 0 || e.html.indexOf('<FOH>') >= 0) bad('B', 'names escaped in the HTML', e.html);
    }
    // Both kinds in one email.
    store(sb, 'zzc', 'Tysons BOH', '2026-11-10');
    sb.nowMs = NIGHT + 3 * H;
    await night();
    const both = mail.sent[1];
    if (!both || both.subject !== 'MOG night: close not run at Tysons BOH' || mail.sent.length !== 2) bad('B', 'a new problem alone, the alerted one not repeated', mail.sent.map(x => x.subject));
    sb.nightAlerts.clear();
    sb.nowMs = NIGHT + 5 * H;
    await night();
    const e3 = mail.sent[2];
    if (!e3 || e3.subject !== 'MOG night: close not run at Tysons BOH; recap not sent for Founders BOH & <FOH>') bad('B', 'both kinds in one email', e3 && e3.subject);
  }

  // ---- B2. The Sunday email's two problems (schema v42; smoke_v42.sql pins when) ----
  {
    const e = core.nightAlertEmail({ problems: [
      { slug: 'zzb', kind: 'unscanned', cycle: '2026-12-06', location: 'Founders BOH & <FOH>', tries: 3, sent: 1, failed: 1,
        lastTry: { at: '2026-12-06T13:30:00Z', ok: false, error: 'relay: QUOTA' } },
      { slug: 'zzc', kind: 'unscanned', cycle: '2026-12-06', location: 'Tysons BOH', tries: 3, sent: 0, failed: 0, lastTry: null },
      { slug: 'zza', kind: 'feed', cycle: '2026-12-06', location: 'Rosslyn BOH', newestAt: '2026-12-04T23:15:00Z' }] }, false);
    const has = (what, text) => { if (e.text.indexOf(text) < 0) bad('B2', what, e.text); };
    if (e.subject !== 'MOG night: Sunday invoices email not sent for Founders BOH & <FOH>, Tysons BOH; MarginEdge invoices behind at Rosslyn BOH') bad('B2', 'the subject names both', e.subject);
    has('who was missed', '(zzb): the unscanned-invoices email of Sun Dec 6 stopped after 3 tries; 1 of its GMs got it, not all.');
    has('the last try\'s error', 'The last try, Sun Dec 6, 8:30 AM: relay: QUOTA.');
    has('runs that died say so', 'Tysons BOH (zzc): the unscanned-invoices email of Sun Dec 6 stopped after 3 tries; none of its GMs got it.\n\nNo try is logged');
    has('the SQL that tries it again', "update mog.unscanned_runs set state = null, tries = 0, next_at = null where slug = 'zzb' and sunday = '2026-12-06';");
    has('the feed\'s newest invoice', 'Rosslyn BOH (zza): its unscanned-invoices email of Sun Dec 6 is waiting, because its newest MarginEdge invoice came in Fri Dec 4, 6:15 PM, over 36 hours ago.');
    has('what to do about the feed', 'check that the evening MarginEdge run still works');
    if (e.html.indexOf('<FOH>') >= 0) bad('B2', 'names escaped in the HTML', e.html);
  }

  // ---- C. The test email ----
  {
    const sb = fresh();
    const mail = makeMail();
    const night = body => core.runNight(makeDb(sb, new Set()), mail, body || {}, { now: () => new Date(sb.nowMs), clock: () => 0 });
    sb.nowMs = NIGHT + 2 * H;
    const t0 = await night({ step: 'alert_test' });
    if (t0.ok || t0.error !== 'NO_ADDRESS' || mail.tried) bad('C', 'no address: refused, nothing sent', t0);
    sb.backupWatch.alertTo = TO;
    const t1 = await night({ step: 'alert_test' });
    const e = mail.sent[0];
    if (!t1.ok || !t1.sample || !e || e.to !== TO || e.subject !== '[TEST] MOG night: close not run at Test store; recap not sent for Test store') bad('C', 'nothing wrong: the sample, to the address', [t1, e && e.subject]);
    if (e && e.text.indexOf('This is a test of the MOG night alert.') !== 0) bad('C', 'the test says so first', e && e.text);
    store(sb, 'zzd', 'Rockville FOH', '2026-11-11');
    const t2 = await night({ step: 'alert_test' });
    const e2 = mail.sent[1];
    if (!t2.ok || t2.sample || !e2 || e2.subject !== '[TEST] MOG night: close not run at Rockville FOH') bad('C', 'a real problem: the test shows it', [t2, e2 && e2.subject]);
    if (sb.nightAlerts.size) bad('C', 'the test records nothing', Array.from(sb.nightAlerts.keys()));
  }
  return fails;
}

function staticChecks() {
  const fails = [];
  const idx = read('supabase/functions/close/index.ts');
  const v31 = read('supabase/schema_v31.sql');
  const sched = read('supabase/night_schedule.sql');
  for (const [call, def] of [['mog.night_alert_claim()', 'create or replace function mog.night_alert_claim(p_at timestamptz default now())'],
                             ['mog.night_alert_done(${claimedAt}::timestamptz, ${ok}, ${sql.json(detail as any)})',
                              "create or replace function mog.night_alert_done(p_claimed_at timestamptz, p_ok boolean, p_detail jsonb default '{}'::jsonb)"],
                             ['mog.night_problems()', 'create or replace function mog.night_problems(p_at timestamptz default now())']]) {
    if (idx.indexOf(call) < 0) fails.push('D: index.ts calls ' + call);
    if (v31.indexOf(def) < 0) fails.push('D: schema_v31.sql defines ' + def);
  }
  if (!/create or replace function mog\.night_alert_test\(\)[\s\S]*?jsonb_build_object\('step', 'alert_test'\)/.test(sched)) fails.push('D: night_schedule.sql defines mog.night_alert_test() posting the alert_test step');
  if (sched.indexOf('revoke all on function mog.night_alert_test() from public, anon, authenticated;') < 0) fails.push('D: night_schedule.sql closes mog.night_alert_test()');
  return fails;
}

const CONTROLS = [
  { name: 'the night never runs the alert', find: "      else if (d.step === 'alert') ran.push(await runAlert(db, mail));\n", replace: '' },
  { name: 'the test step is not routed', find: "  if (body.step === 'alert_test') return runAlertTest(db, mail);\n", replace: '' },
  { name: 'the alert goes to another address', find: '    res = await mail.send({ name: RECAP_NAME, to: claim.to, subject: email.subject, text: email.text, html: email.html,\n                            idempotencyKey: String(claim.key',
    replace: "    res = await mail.send({ name: RECAP_NAME, to: 'x@example.com', subject: email.subject, text: email.text, html: email.html,\n                            idempotencyKey: String(claim.key" },
  { name: 'a failed send is recorded as sent', find: '  await db.alertDone(claim.claimedAt, ok,', replace: '  await db.alertDone(claim.claimedAt, true,' },
  { name: 'the alert has no relay key', find: "idempotencyKey: String(claim.key || '') });", replace: "idempotencyKey: '' });" },
  { name: 'the close\'s last error dropped', find: "'. The last, ' + nyTime(t.at) + ': ' + (t.error || 'no error kept') + '.'", replace: "'. The last, ' + nyTime(t.at) + '.'" },
  { name: 'the recap\'s retry SQL dropped', find: "      lines.push(\"update mog.store_state set recap_tries = 0, recap_next_at = null where slug = '\" + p.slug +\n                 \"' and recap_due = '\" + p.cycle + \"';\");\n", replace: '' },
  { name: 'a Sunday email that gave up reads as nothing wrong', find: "  if (sundays.length) parts.push('Sunday invoices email not sent for ' + where(sundays));", replace: '' },
  { name: 'a feed that is behind reads as nothing wrong', find: "  if (feeds.length) parts.push('MarginEdge invoices behind at ' + where(feeds));", replace: '' },
  { name: 'the test claims the alert', find: '  const data = await db.alertTest();', replace: '  const data = await db.alertTest(); await db.alertClaim();' },
  { name: 'the subject drops the store', find: "  if (closes.length) parts.push('close not run at ' + where(closes));", replace: "  if (closes.length) parts.push('close not run');" },
  { name: 'the first report never named', find: "the night run may not be reaching this store.');\n    if (p.firstAlertAt) lines.push(", replace: "the night run may not be reaching this store.');\n    if (false) lines.push(" },
  { name: 'the HTML not escaped', find: "      : '<p>' + link(escHtml(l)) + '</p>').join('') + '</div>';", replace: "      : '<p>' + link(l) + '</p>').join('') + '</div>';" }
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
    console.log('PASS  a stuck close: nothing before 1 AM or without an address, one email naming the store and the last error, once a day, none once closed');
    console.log('PASS  a recap that gave up: its error and the retry SQL; a failed send an hour later with the same key; both kinds in one email; names escaped');
    console.log('PASS  the test email to the watch\'s address only, recording nothing; index.ts and night_schedule.sql call v31\'s functions');
    let missed = 0;
    for (const c of CONTROLS) {
      const planted = F.plant(plain, c.find, c.replace);
      let caught;
      try { caught = (await suite(await loadCore(planted))).length > 0; } catch (e) { caught = true; }
      if (!caught) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) { process.exitCode = 1; return; }
    console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
    console.log('night_alert: ALL PASS');
  } catch (e) {
    console.log('FAIL  ' + (e.stack || e));
    process.exitCode = 1;
  } finally {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* temp */ }
  }
})();
