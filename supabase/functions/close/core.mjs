// MOG's nightly close and recap in Supabase (docs/MOG_SheetRetirement_Spec.md,
// step 2: R1, R2, R3, R8). The Edge Function `close` (index.ts) runs it every
// time pg_cron's tick finds something due (supabase/night_schedule.sql).
//
// Pure: no Deno, no database driver, no network of its own. index.ts hands it
// `db` (one call per mog.night_* SQL function, schema_v23.sql) and `mail`
// (relayMailer below: one email through the mail relay, mail-relay/Relay.gs),
// so tests/night_close.test.js runs this same file against the fake Supabase
// and a fake mailer, and tests/mail_relay.test.js runs relayMailer against the
// real Relay.gs.
//
// The order math and the email are the server's own: shared.mjs is
// apps-script/OrderMath.gs, Concepts.gs and RecapEmail.gs, copied in verbatim
// by build.py. Nothing here re-implements them.

import {
  orderInputsFromSnapshot_, orderLogRowsFromInputs_, recapFromLogRows_, conceptTheme_, recapEmailContent_
} from './shared.mjs';

// Sebastian, 2026-11-11: from noreply@hehfood.com, no Reply-To; 2026-11-12:
// sent by the mail relay (MailApp with noReply, Google's no-reply address on
// the domain), not a new email service. The name is the one Apps Script's
// MailApp sends under.
export const RECAP_NAME = 'Master Ordering Guide';

// One run stops picking up new work after this long, well inside the free
// plan's 150 s wall clock; what's left is due again on the next tick.
export const RUN_BUDGET_MS = 100000;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Mon..Sun of a 'YYYY-MM-DD' (Apps Script's formatDate(now, tz, 'EEE') of the
// same day).
export function dowOf(dateStr) {
  return DAYS[new Date(String(dateStr) + 'T12:00:00Z').getUTCDay()];
}

// The close Apps Script's closeCycleInDb_ makes from this snapshot at night:
// the cycle Supabase is on, closed into the store's today (both from the
// snapshot, so in the store's own time zone), its order log worked out by
// OrderMath.gs, and no "today's log" (that's only for a same-day re-close,
// which the night never does). null when the cycle isn't behind today.
export function closeFromSnapshot(snap) {
  const st = (snap && snap.state) || {};
  if (!st.cycleDate || !st.today || !(st.cycleDate < st.today)) return null;
  return {
    closing:   st.cycleDate,
    newCycle:  st.today,
    newDow:    dowOf(st.today),
    rows:      orderLogRowsFromInputs_(orderInputsFromSnapshot_(snap)),
    todaysLog: []
  };
}

// A logged cycle's recap: { subject, text, html }, as Apps Script's
// sendPendingRecap_ builds it from the same log (buildRecapFromLog_ ->
// recapFromLogRows_ -> sendRecapEmail_), with the store's name and its
// concept's colours from mog.stores. null when the log has nothing to order.
export function recapEmail(store, rows, cycleDate) {
  const recap = recapFromLogRows_(rows || [], cycleDate);
  if (!recap.sections.length) return null;
  return recapEmailContent_(String(store.location || ''), conceptTheme_(store.concept),
                            recap.sections, recap.cycleDate, recap.totalItems);
}

// The mail relay keeps a key 6 hours: a second send of the same cycle's
// recap to the same person in that time is answered, not sent. A recap's
// tries are 15 minutes apart, 3 at most.
export function idempotencyKey(slug, cycleDate, email) {
  return ('mog-recap/' + slug + '/' + cycleDate + '/' + String(email || '').trim().toLowerCase()).slice(0, 256);
}

function message(e) {
  return String((e && e.message) || e || 'unknown error').slice(0, 300);
}

// The mailer index.ts gives runNight: one email per POST to the mail relay
// (mail-relay/Relay.gs), a standalone Apps Script that sends it with MailApp.
//   fetchFn  the runtime's fetch (the gate passes one that runs Relay.gs)
//   url      the relay's /exec address
//   secret   MOG_RELAY_SECRET
//   wait     ms => Promise, the pause between tries (the gate passes none)
// Apps Script answers 200 with JSON whatever happened, after a redirect fetch
// follows. Anything that isn't the relay's JSON, and a send the relay
// couldn't make, is tried again, 3 tries in all; a refusal (the secret, a bad
// address) is the answer at once. The key makes a retry safe.
// Each call is given up after `limitMs` (RELAY_TIMEOUT_MS; audit #40,
// 2026-12-02): a hung Apps Script call used to hold the whole night run until
// the Edge Function's wall clock killed it, so every later store's recap
// waited for the next tick. The timer races the fetch, so a fetch that
// ignores the abort can't hold it either. A call that hung isn't tried again
// at once: the recap's own next try (15 minutes later) is.
const RELAY_REFUSALS = /^(NOT_ALLOWED|BAD_JSON|BAD_TO|NO_SUBJECT|NO_BODY|TOO_LONG_)/;
export const RELAY_TIMEOUT_MS = 20000;
export function relayMailer(fetchFn, url, secret, wait, limitMs) {
  const pause = wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const limitAfter = limitMs || RELAY_TIMEOUT_MS;
  return {
    async send(m) {
      if (!url || /FILL_ME_IN/.test(url)) return { ok: false, error: 'the mail relay address is not set' };
      if (!secret) return { ok: false, error: 'MOG_RELAY_SECRET is not set' };
      const body = JSON.stringify({ secret, to: m.to, subject: m.subject, text: m.text, html: m.html,
                                    name: m.name || '', key: m.idempotencyKey || '' });
      let last = '';
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (attempt > 1) await pause(1000 * (attempt - 1));
        let status = 0, text = '', hung = false;
        try {
          const ctl = typeof AbortController === 'function' ? new AbortController() : null;
          let timer = null;
          const limit = new Promise((_, reject) => {
            timer = setTimeout(() => {
              hung = true;
              if (ctl) ctl.abort();
              reject(new Error('no answer in ' + Math.round(limitAfter / 1000) + ' s'));
            }, limitAfter);
          });
          limit.catch(() => {});   // handled by the races below
          try {
            const res = await Promise.race([fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
                                                           redirect: 'follow', signal: ctl ? ctl.signal : undefined }), limit]);
            status = res.status;
            text = await Promise.race([res.text(), limit]);
          } finally {
            clearTimeout(timer);
          }
        } catch (e) {
          last = 'network: ' + message(e);
          if (hung) break;
          continue;
        }
        let a = null;
        try { a = JSON.parse(text); } catch (_) { a = null; }
        if (a && a.ok === true) return { ok: true, id: a.duplicate ? 'duplicate' : null };
        if (a && a.error) {
          last = 'relay: ' + String(a.error).slice(0, 200);
          if (RELAY_REFUSALS.test(String(a.error))) break;
          continue;
        }
        last = 'HTTP ' + status + ': ' + text.slice(0, 200);
      }
      return { ok: false, error: last };
    }
  };
}

// One store's close, then its recap at once when the close owes one.
async function runClose(db, mail, slug, nowIso, clock) {
  const t0 = clock();
  const plan = await db.plan(slug, 'close');
  if (!plan || !plan.due) return { slug, step: 'close', due: false, reason: (plan && plan.reason) || null };
  const c = closeFromSnapshot(plan.snapshot);
  if (!c) return { slug, step: 'close', due: false, reason: 'the cycle is not behind today' };
  const r = await db.close(slug, c.closing, c.newCycle, c.newDow, c.rows, nowIso, clock() - t0);
  const d = (r && r.data) || {};
  const out = { slug, step: 'close', ok: !!(r && r.ok), closed: !!d.closed, logged: d.logged || 0,
                cycle: c.closing, error: (r && r.error) || null, heldError: d.heldError || null };
  if (r && r.recapDue) out.recap = await runRecap(db, mail, slug);
  return out;
}

// The recap a close owes: claimed first (one try, counted), then one email
// per active recipient, then the outcome.
async function runRecap(db, mail, slug) {
  const claim = await db.recapClaim(slug);
  if (!claim || !claim.due) return { slug, step: 'recap', due: false, reason: (claim && claim.reason) || null };
  const cycle = claim.cycle;
  const recipients = Array.isArray(claim.recipients) ? claim.recipients : [];
  let email = null;
  try {
    email = recipients.length ? recapEmail(claim, claim.rows, cycle) : null;
  } catch (e) {
    await db.recapDone(slug, cycle, 0, 0, { attempt: claim.attempt, error: 'building the email: ' + message(e) });
    return { slug, step: 'recap', cycle, sent: 0, error: message(e) };
  }
  if (!email) {
    await db.recapDone(slug, cycle, 0, 0, { attempt: claim.attempt, nothing: true,
                                            why: recipients.length ? 'nothing in the log' : 'no active recipients' });
    return { slug, step: 'recap', cycle, sent: 0, nothing: true };
  }
  let sent = 0, failed = 0;
  const errors = [];
  for (const r of recipients) {
    let res;
    try {
      res = await mail.send({ name: RECAP_NAME, to: r.email, subject: email.subject, text: email.text, html: email.html,
                              idempotencyKey: idempotencyKey(slug, cycle, r.email) });
    } catch (e) {
      res = { ok: false, error: message(e) };
    }
    if (res && res.ok) sent++;
    else { failed++; if (errors.length < 5) errors.push(String((res && res.error) || 'failed').slice(0, 200)); }
  }
  await db.recapDone(slug, cycle, sent, failed, Object.assign({ attempt: claim.attempt, recipients: recipients.length },
                                                              errors.length ? { errors } : {}));
  return { slug, step: 'recap', cycle, sent, failed };
}

// A store Apps Script still closes: the close Supabase would make, kept for
// the morning's comparison, written nowhere else.
async function runShadow(db, slug, clock) {
  const t0 = clock();
  const plan = await db.plan(slug, 'shadow');
  if (!plan || !plan.due) return { slug, step: 'shadow', due: false };
  const c = closeFromSnapshot(plan.snapshot);
  if (!c) return { slug, step: 'shadow', due: false };
  await db.shadowDone(slug, c.closing, c.rows, clock() - t0);
  return { slug, step: 'shadow', cycle: c.closing, rows: c.rows.length };
}

// One logged cycle's recap to one address, for a maintainer to see it
// (body: { step: 'test', slug, date, to }). Touches no flag; the address
// isn't logged.
async function runTest(db, mail, body) {
  const slug = String(body.slug || ''), date = String(body.date || ''), to = String(body.to || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return { ok: false, error: 'a test needs slug, date (YYYY-MM-DD) and to' };
  }
  const data = await db.testData(slug, date);
  if (!data || !data.ok) return { ok: false, error: (data && data.error) || 'no data' };
  const email = recapEmail(data, data.rows, date);
  if (!email) return { ok: false, error: 'nothing in the log for ' + slug + ' on ' + date };
  const res = await mail.send({ name: RECAP_NAME, to, subject: email.subject, text: email.text, html: email.html });
  await db.note(slug, 'test', date, !!(res && res.ok), res && res.ok ? { sent: 1 } : { error: String(res && res.error) });
  return { ok: !!(res && res.ok), subject: email.subject, error: res && res.ok ? null : res && res.error };
}

// ---- The backup watchdog (schema v24) -------------------------------------
// SebHEH/mog-backup writes a heartbeat after each good, matched backup; when
// none is newer than 30 hours, mog.night_due names { step: 'backup' } and
// this sends one email to the watch's address (mog.backup_watch.alert_to),
// at most once a day while it lasts (once an hour after a failed send).

export const BACKUP_ACTIONS_URL = 'https://github.com/SebHEH/mog-backup/actions/workflows/backup.yml';
const NY = 'America/New_York';

// "Thu Nov 12, 5:49 AM" in New York time, as every MOG time is read.
export function nyTime(iso) {
  const d = new Date(String(iso || ''));
  if (isNaN(d.getTime())) return '';
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: NY, weekday: 'short', month: 'short', day: 'numeric',
                                                     hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d)) {
    p[x.type] = x.value;
  }
  return p.weekday + ' ' + p.month + ' ' + p.day + ', ' + p.hour + ':' + p.minute + ' ' + String(p.dayPeriod || '').toUpperCase();
}

// The backup alert's relay key: its New York day, not the claim's instant, so
// a run that died after the relay sent gets "duplicate" from the claim an
// hour later instead of a second email (audit #41). The relay keeps a key
// only after a send that went through, so a failed send is still tried again.
export function backupAlertKey(claimedAt) {
  const d = new Date(String(claimedAt || ''));
  if (isNaN(d.getTime())) return 'mog-backup-alert/' + String(claimedAt || '');
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit' })
                    .formatToParts(d)) {
    p[x.type] = x.value;
  }
  return 'mog-backup-alert/' + p.year + '-' + p.month + '-' + p.day;
}

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// The alert (or, with test, the test of it) from mog.backup_status's answer:
// { subject, text, html }.
export function backupAlertEmail(st, test) {
  st = st || {};
  const hours = Number(st.hours);
  const hoursText = isFinite(hours) ? (Math.round(hours * 10) / 10) + ' hours' : 'an unknown time';
  const newest = st.newest
    ? 'The newest good backup: ' + nyTime(st.newest) + ' New York time (run ' + st.run + ').'
    : 'No good backup has been recorded since the watch started, ' + nyTime(st.watchFrom) + ' New York time.';
  let subject, lines;
  if (test) {
    subject = '[TEST] MOG backup watchdog: the newest good backup is ' + hoursText + ' old';
    lines = [
      'This is a test of the MOG backup watchdog. Nothing is wrong because of this email.',
      newest,
      st.stale ? 'That is past the ' + st.staleHours + '-hour limit: a real alert is due too.'
               : 'An alert goes to this address when no good backup is newer than ' + st.staleHours + ' hours.',
      'The nightly backup: ' + BACKUP_ACTIONS_URL
    ];
  } else {
    subject = 'MOG backup: no good backup for ' + hoursText;
    lines = [
      'The nightly backup of MOG\'s database (SebHEH/mog-backup) has not finished a good, matched run for ' + hoursText + '.',
      newest,
      'What to do: open Actions, Nightly backup: ' + BACKUP_ACTIONS_URL,
      'A red run shows what failed. No run at all means the schedule did not start: press Run workflow.',
      'This email comes again once a day until a good backup lands.'
    ];
  }
  const text = lines.join('\n\n') + '\n';
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#1a1a1a">' +
    lines.map(l => '<p>' + escHtml(l).replace(escHtml(BACKUP_ACTIONS_URL),
      '<a href="' + BACKUP_ACTIONS_URL + '">' + escHtml(BACKUP_ACTIONS_URL) + '</a>') + '</p>').join('') + '</div>';
  return { subject, text, html };
}

// The alert mog.night_due named: claimed first (so a second run doesn't send
// it too), sent, then its outcome kept.
async function runBackup(db, mail) {
  const claim = await db.backupClaim();
  if (!claim || !claim.due) return { step: 'backup', due: false };
  const email = backupAlertEmail(claim, false);
  let res;
  try {
    res = await mail.send({ name: RECAP_NAME, to: claim.to, subject: email.subject, text: email.text, html: email.html,
                            idempotencyKey: backupAlertKey(claim.claimedAt) });
  } catch (e) {
    res = { ok: false, error: message(e) };
  }
  const ok = !!(res && res.ok);
  await db.backupDone('alert', ok, ok ? { sent: 1, hours: claim.hours } : { error: String((res && res.error) || 'failed').slice(0, 200) });
  return { step: 'backup', sent: ok ? 1 : 0, hours: claim.hours, error: ok ? null : String((res && res.error) || 'failed') };
}

// A test of the alert, to the watch's own address only (body: { step:
// 'backup_test' }; night_schedule.sql's mog.backup_watch_test()).
async function runBackupTest(db, mail) {
  const data = await db.backupTest();
  if (!data || !data.ok) return { ok: false, error: (data && data.error) || 'no data' };
  const email = backupAlertEmail(data, true);
  let res;
  try {
    res = await mail.send({ name: RECAP_NAME, to: data.to, subject: email.subject, text: email.text, html: email.html });
  } catch (e) {
    res = { ok: false, error: message(e) };
  }
  const ok = !!(res && res.ok);
  await db.backupDone('test', ok, ok ? { sent: 1 } : { error: String((res && res.error) || 'failed').slice(0, 200) });
  return { ok, subject: email.subject, error: ok ? null : res && res.error };
}

// ---- The maintainer's alert (schema v31; audit #38) -----------------------
// A store whose close is still due an hour after its midnight, or whose
// recap gave up after 3 tries, and on a Sunday an unscanned-invoices email
// that gave up or waits on MarginEdge (schema v42): mog.night_due names { step: 'alert' }, and
// this claims every such problem at once and sends one email to the backup
// watch's address (mog.backup_watch.alert_to). Again once a day while a
// problem lasts, an hour after a send that failed.

export const SUPABASE_PROJECT = 'mnfwqmrstdeuczveyykv';
export const CLOSE_LOGS_URL = 'https://supabase.com/dashboard/project/' + SUPABASE_PROJECT + '/functions/close/logs';
export const SQL_EDITOR_URL = 'https://supabase.com/dashboard/project/' + SUPABASE_PROJECT + '/sql/new';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Tue Dec 1" of a 'YYYY-MM-DD'.
export function dayLabel(dateStr) {
  const d = new Date(String(dateStr) + 'T12:00:00Z');
  if (isNaN(d.getTime())) return String(dateStr || '');
  return DAYS[d.getUTCDay()] + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate();
}

// "Rosslyn BOH (rpr)": a store as the maintainer reads it.
function storeName(p) {
  return (p.location ? p.location + ' (' + p.slug + ')' : String(p.slug || ''));
}

// The alert (or, with test, a test of it) from mog.night_alert_claim's
// answer: { subject, text, html }. Every problem says what is wrong, its
// last try, and what to do.
export function nightAlertEmail(claim, test) {
  const problems = (claim && Array.isArray(claim.problems)) ? claim.problems : [];
  const closes = problems.filter(p => p.kind === 'close');
  const recaps = problems.filter(p => p.kind === 'recap');
  const sundays = problems.filter(p => p.kind === 'unscanned');   // schema v42
  const feeds = problems.filter(p => p.kind === 'feed');
  const where = list => list.map(p => p.location || p.slug).join(', ');
  const parts = [];
  if (closes.length) parts.push('close not run at ' + where(closes));
  if (recaps.length) parts.push('recap not sent for ' + where(recaps));
  if (sundays.length) parts.push('Sunday invoices email not sent for ' + where(sundays));
  if (feeds.length) parts.push('MarginEdge invoices behind at ' + where(feeds));
  const subject = (test ? '[TEST] ' : '') + 'MOG night: ' + (parts.join('; ') || 'nothing wrong');
  const lines = [];
  if (test) lines.push('This is a test of the MOG night alert. Nothing is wrong because of this email.');
  for (const p of closes) {
    const t = p.lastTry;
    lines.push(storeName(p) + ': the close of ' + dayLabel(p.cycle) + ' has not run. Its phones stay on that day until it closes.');
    lines.push(t && Number(p.failedTries) > 0
      ? 'Failed tries in the last 24 hours: ' + p.failedTries + '. The last, ' + nyTime(t.at) + ': ' + (t.error || 'no error kept') + '.'
      : 'No failed try is logged in the last 24 hours: the night run may not be reaching this store.');
    if (p.firstAlertAt) lines.push('First reported ' + nyTime(p.firstAlertAt) + '.');
  }
  for (const p of recaps) {
    const t = p.lastTry;
    lines.push(storeName(p) + ': the recap for ' + dayLabel(p.cycle) + ' gave up after ' + (p.tries || 3) +
               ' tries; nobody on its list got it. The order itself is in Order history.');
    if (t) lines.push('The last try, ' + nyTime(t.at) + ': ' + (t.error || 'no error kept') +
                      (t.failed != null ? ' (' + t.failed + ' failed, ' + (t.sent || 0) + ' sent).' : '.'));
    if (p.firstAlertAt) lines.push('First reported ' + nyTime(p.firstAlertAt) + '.');
  }
  for (const p of sundays) {
    const t = p.lastTry;
    lines.push(storeName(p) + ': the unscanned-invoices email of ' + dayLabel(p.cycle) + ' stopped after ' + (p.tries || 3) + ' tries; ' +
               (Number(p.sent) > 0 ? p.sent + ' of its GMs got it, not all.' : 'none of its GMs got it.'));
    lines.push(t ? 'The last try, ' + nyTime(t.at) + ': ' + (t.error || 'no error kept') + '.'
                 : 'No try is logged: each run ended before it could say how it went.');
  }
  for (const p of feeds) {
    lines.push(storeName(p) + ': its unscanned-invoices email of ' + dayLabel(p.cycle) + ' is waiting, because its newest MarginEdge invoice came in ' +
               (p.newestAt ? nyTime(p.newestAt) : 'never') + ', over 36 hours ago.');
  }
  if (sundays.length) {
    lines.push('To try an email 3 more times today (a GM who got it isn\'t sent it again), in the SQL Editor, ' + SQL_EDITOR_URL + ':');
    for (const p of sundays) {
      lines.push("update mog.unscanned_runs set state = null, tries = 0, next_at = null where slug = '" + p.slug +
                 "' and sunday = '" + p.cycle + "';");
    }
  }
  if (feeds.length) {
    lines.push('What to do: check that the evening MarginEdge run still works. If the invoices arrive before midnight, the waiting emails go out by themselves; after that, this week\'s are skipped.');
  }
  if (closes.length) {
    lines.push('A stuck close is tried again every 15 minutes. Why it fails: the close function\'s logs, ' + CLOSE_LOGS_URL +
               ', and the night log in the SQL Editor, ' + SQL_EDITOR_URL + ':');
    for (const p of closes) lines.push("select * from mog.night_log where slug = '" + p.slug + "' order by id desc limit 10;");
  }
  if (recaps.length) {
    lines.push('To try a recap 3 more times (the next run, within 15 minutes), in the SQL Editor, ' + SQL_EDITOR_URL + ':');
    for (const p of recaps) {
      lines.push("update mog.store_state set recap_tries = 0, recap_next_at = null where slug = '" + p.slug +
                 "' and recap_due = '" + p.cycle + "';");
    }
    lines.push('To stop the reminder without sending it, set recap_due = null instead.');
  }
  lines.push('This email comes again once a day while a problem lasts.');
  const text = lines.join('\n\n') + '\n';
  const link = s => s.split(escHtml(CLOSE_LOGS_URL)).join('<a href="' + CLOSE_LOGS_URL + '">' + escHtml(CLOSE_LOGS_URL) + '</a>')
                     .split(escHtml(SQL_EDITOR_URL)).join('<a href="' + SQL_EDITOR_URL + '">' + escHtml(SQL_EDITOR_URL) + '</a>');
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#1a1a1a">' +
    lines.map(l => /^(select|update) /.test(l)
      ? '<p style="font-family:Consolas,monospace;font-size:13px">' + escHtml(l) + '</p>'
      : '<p>' + link(escHtml(l)) + '</p>').join('') + '</div>';
  return { subject, text, html };
}

// The alert mog.night_due named: claimed first (so a second run doesn't send
// it too), sent with the claim's key (a run that died after the relay sent
// gets "duplicate" an hour later, not a second email), then its outcome kept.
async function runAlert(db, mail) {
  const claim = await db.alertClaim();
  if (!claim || !claim.due) return { step: 'alert', due: false };
  const problems = (claim.problems || []).map(p => p.slug + '/' + p.kind + '/' + p.cycle);
  let res;
  try {
    const email = nightAlertEmail(claim, false);
    res = await mail.send({ name: RECAP_NAME, to: claim.to, subject: email.subject, text: email.text, html: email.html,
                            idempotencyKey: String(claim.key || '') });
  } catch (e) {
    res = { ok: false, error: message(e) };
  }
  const ok = !!(res && res.ok);
  const error = ok ? null : String((res && res.error) || 'failed').slice(0, 200);
  await db.alertDone(claim.claimedAt, ok, ok ? { sent: 1, problems } : { error, problems });
  return { step: 'alert', sent: ok ? 1 : 0, problems, error };
}

// A test of the alert, to the watch's own address only (body: { step:
// 'alert_test' }; night_schedule.sql's mog.night_alert_test()): today's
// problems, or a made-up stuck close and recap when there are none.
// Records nothing.
export const ALERT_TEST_SAMPLE = [
  { slug: 'test', kind: 'close', cycle: '2026-12-01', location: 'Test store', failedTries: 4,
    lastTry: { at: '2026-12-02T05:45:00Z', ok: false, error: 'example: the database did not answer' } },
  { slug: 'test', kind: 'recap', cycle: '2026-12-01', location: 'Test store', tries: 3,
    lastTry: { at: '2026-12-02T05:30:00Z', ok: false, error: 'relay: example quota', sent: 0, failed: 2 } }
];
async function runAlertTest(db, mail) {
  const data = await db.alertTest();
  if (!data || !data.ok) return { ok: false, error: (data && data.error) || 'no data' };
  const problems = Array.isArray(data.problems) && data.problems.length ? data.problems : ALERT_TEST_SAMPLE;
  const email = nightAlertEmail({ problems }, true);
  let res;
  try {
    res = await mail.send({ name: RECAP_NAME, to: data.to, subject: email.subject, text: email.text, html: email.html });
  } catch (e) {
    res = { ok: false, error: message(e) };
  }
  const ok = !!(res && res.ok);
  return { ok, subject: email.subject, sample: problems === ALERT_TEST_SAMPLE, error: ok ? null : res && res.error };
}

// ---- The weekly unscanned-invoices email (schema v33) --------------------
// Sunday 8:00 AM New York, one email per active GM, for the orders from 8
// days before that Sunday through 2 days before it that MarginEdge has not
// scanned. The claim (mog.unscanned_claim) already decided who and what;
// this only draws the email and sends it. Styling follows the daily recap
// (RecapEmail.gs): one concept-coloured band, literal hexes, no stylesheet.

const UNSCANNED_INTRO = 'These orders from the past week do not have a matching scanned invoice in MarginEdge yet. Please check for paper or emailed invoices and upload them to MarginEdge.';
const UNSCANNED_FOOTER = 'Sent every Sunday at 8:00 AM ET to active GM recipients in Master Ordering Guide (using invoice data synced from MarginEdge at 6:00 PM ET). Orders placed within the last 48 hours are excluded so deliveries have time to be scanned. View full details in the Order History \u2192 Invoices tab.';

// Noon UTC, so the calendar day does not shift with the server's zone.
function ymdParts(iso) {
  const d = new Date(String(iso || '') + 'T12:00:00Z');
  return { y: d.getUTCFullYear(), m: MONTHS[d.getUTCMonth()], d: d.getUTCDate(), dow: DAYS[d.getUTCDay()] };
}

export function unscannedRange(from, to) {
  const a = ymdParts(from), b = ymdParts(to);
  const left = a.m + ' ' + a.d + (a.y === b.y ? '' : ', ' + a.y);
  return left + ' \u2013 ' + b.m + ' ' + b.d + ', ' + b.y;
}

function unscannedWhen(iso) {
  const a = ymdParts(iso);
  return a.dow + ', ' + a.m + ' ' + a.d;
}

function ntext(n, one, many) {
  return n + ' ' + (Number(n) === 1 ? one : many);
}

// A flagged invoice is still missing (it is not scanned). The line says which
// kind, so the store knows to upload it again. No note when the row has none.
function unscannedDeletedNote(row) {
  const d = row && row.deleted;
  if (!d || typeof d !== 'object') return '';
  const head = d.source === 'sweep' ? 'No longer in MarginEdge' : 'Deleted in MarginEdge';
  const num = d.number ? ' #' + d.number : '';
  const why = d.reason && d.reason !== head ? ' — ' + d.reason : '';
  const when = d.deleted ? ' (' + d.deleted + ')' : '';
  return head + num + why + when + '. Re-upload it to MarginEdge.';
}

// Sub-line colour that reads on the band, the same luminance pick as the recap.
function bandSubColor(bandBg, bandText) {
  let hex = String(bandBg || '').replace('#', '');
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  const lum = parseInt(hex.substr(0, 2), 16) * 0.299 + parseInt(hex.substr(2, 2), 16) * 0.587 + parseInt(hex.substr(4, 2), 16) * 0.114;
  if (lum > 150) return '#6b5f43';
  return String(bandText || '').toLowerCase() === '#ffffff' ? '#dcdce6' : '#cfcfcf';
}

// { subject, text, html } for one store's missing orders.
// claim: { slug, location, concept, from, to, missing: [{ date, vendor, items, days }] }
export function unscannedEmail(claim) {
  const c = claim || {};
  const slug = String(c.slug || '').toUpperCase();
  const location = String(c.location || '');
  const theme = conceptTheme_(c.concept);
  const missing = Array.isArray(c.missing) ? c.missing : [];
  const n = missing.length;
  const range = unscannedRange(c.from, c.to);
  const subject = '[' + slug + '] Unscanned Invoices (' + n + ' missing)';
  const bandBg = theme.accent, bandText = theme.bannerFont, ink = theme.ink;
  const bandSub = bandSubColor(bandBg, bandText);

  let text = 'WEEKLY UNSCANNED INVOICES\n=========================\n\n';
  text += UNSCANNED_INTRO + '\n\n';
  text += 'Location: ' + location + '\n';
  text += 'Orders:   ' + range + '\n';
  text += 'Missing:  ' + n + '\n\n';
  for (const row of missing) {
    const note = unscannedDeletedNote(row);
    text += '  ' + unscannedWhen(row.date) + '  ' + row.vendor + '  ' + ntext(row.items, 'item', 'items')
         + '  ' + ntext(row.days, 'day', 'days') + (note ? '  ' + note : '') + '\n';
  }
  text += '\n' + UNSCANNED_FOOTER + '\n';

  let html = '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:640px;margin:0 auto;color:#1f2937">';
  html += '<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 14px">';
  html += '<tr><td style="background:' + bandBg + ';padding:18px 20px;border-radius:8px">';
  html += '<div style="color:' + bandText + ';font-size:22px;font-weight:700;line-height:1.2">' + escHtml(location) + '</div>';
  html += '<div style="color:' + bandText + ';font-size:15px;font-weight:600;margin-top:4px">Weekly Unscanned Invoices</div>';
  html += '<div style="color:' + bandSub + ';font-size:12px;margin-top:6px">Orders ' + escHtml(range) + ' &middot; ' + ntext(n, 'missing invoice', 'missing invoices') + '</div>';
  html += '</td></tr></table>';
  html += '<p style="color:#444;font-size:13px;margin:0 0 18px;line-height:1.45">' + escHtml(UNSCANNED_INTRO) + '</p>';
  html += '<h3 style="color:' + ink + ';margin:20px 0 6px;font-size:16px;border-bottom:2px solid ' + ink + ';padding-bottom:6px">Missing Invoices (' + n + ')</h3>';
  html += '<table style="width:100%;border-collapse:collapse;font-size:14px">';
  html += '<tr style="background:#f4f5f7">';
  html += '<th style="padding:7px 8px;text-align:left;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#888">Order Date</th>';
  html += '<th style="padding:7px 8px;text-align:left;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#888">Vendor</th>';
  html += '<th style="padding:7px 8px;text-align:right;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#888">Items</th>';
  html += '<th style="padding:7px 8px;text-align:right;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#888">Days Waiting</th>';
  html += '</tr>';
  for (const row of missing) {
    const hot = Number(row.days) >= 5;
    const dayStyle = hot ? 'color:#c2410c;font-weight:700' : 'color:#9aa0a6;font-weight:400';
    html += '<tr>';
    html += '<td style="padding:9px 8px;border-bottom:1px solid #eef0f2;color:#1f2937">' + escHtml(unscannedWhen(row.date)) + '</td>';
    const note = unscannedDeletedNote(row);
    html += '<td style="padding:9px 8px;border-bottom:1px solid #eef0f2;color:#1f2937;font-weight:700">' + escHtml(row.vendor)
         + (note ? '<div style="color:#9b1c1c;font-size:12px;font-weight:600;margin-top:2px">' + escHtml(note) + '</div>' : '')
         + '</td>';
    html += '<td style="padding:9px 8px;border-bottom:1px solid #eef0f2;text-align:right;color:#1f2937">' + escHtml(ntext(row.items, 'item', 'items')) + '</td>';
    html += '<td style="padding:9px 8px;border-bottom:1px solid #eef0f2;text-align:right;' + dayStyle + '">' + escHtml(ntext(row.days, 'day', 'days')) + '</td>';
    html += '</tr>';
  }
  html += '</table>';
  html += '<p style="color:#888;font-size:12px;margin-top:22px;border-top:1px solid #e5e7eb;padding-top:12px">' + escHtml(UNSCANNED_FOOTER) + '</p>';
  html += '</div>';
  return { subject, text, html };
}

// The relay keeps a key 6 hours. Tries are 15 minutes apart, 3 at most, so a
// retry of someone already accepted is answered, not sent again.
export function unscannedIdempotencyKey(slug, sunday, email) {
  const who = String(email || '').trim().toLowerCase();
  return ('mog-unscanned/' + slug + '/' + sunday + '/' + who).slice(0, 256);
}

// One store's weekly email: claimed first, then one message per GM the claim
// still owes, then the outcome. A quiet week (nothing missing) sends nothing.
async function runUnscanned(db, mail, slug) {
  const claim = await db.unscannedClaim(slug);
  if (!claim || !claim.due) {
    return { slug, step: 'unscanned', due: false, quiet: !!(claim && claim.quiet), reason: (claim && claim.reason) || null };
  }
  const email = unscannedEmail(claim);
  const recipients = Array.isArray(claim.recipients) ? claim.recipients : [];
  let sent = 0, failed = 0;
  const sentTo = [], errors = [];
  for (const r of recipients) {
    let res;
    try {
      res = await mail.send({
        name: RECAP_NAME, to: r.email, subject: email.subject, text: email.text, html: email.html,
        idempotencyKey: unscannedIdempotencyKey(slug, claim.sunday, r.email) });
    } catch (e) {
      res = { ok: false, error: message(e) };
    }
    if (res && res.ok) { sent++; sentTo.push(String(r.email || '').trim().toLowerCase()); }
    else { failed++; if (errors.length < 5) errors.push(String((res && res.error) || 'failed').slice(0, 200)); }
  }
  await db.unscannedDone(slug, claim.sunday, sentTo, failed,
    Object.assign({ attempt: claim.attempt, recipients: recipients.length, missing: (claim.missing || []).length },
                  errors.length ? { errors } : {}));
  return { slug, step: 'unscanned', sunday: claim.sunday, sent, failed, missing: (claim.missing || []).length };
}

// One store's email to one address, so a maintainer can see it
// (body: { step: 'unscanned_test', slug, to }). Does not mark the week sent;
// the address is not logged.
async function runUnscannedTest(db, mail, body) {
  const slug = String(body.slug || ''), to = String(body.to || '').trim();
  if (!slug || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return { ok: false, error: 'a test needs slug and to' };
  }
  const data = await db.unscannedTest(slug);
  if (!data || !data.ok) return { ok: false, error: (data && data.error) || 'no data' };
  const email = unscannedEmail(data);
  let res;
  try {
    res = await mail.send({ name: RECAP_NAME, to, subject: email.subject, text: email.text, html: email.html,
                            idempotencyKey: ('mog-unscanned-test/' + slug + '/' + data.sunday + '/' + to.toLowerCase()).slice(0, 256) });
  } catch (e) {
    res = { ok: false, error: message(e) };
  }
  await db.note(slug, 'unscanned_test', data.sunday, !!(res && res.ok), res && res.ok ? { sent: 1 } : { error: String(res && res.error) });
  return { ok: !!(res && res.ok), subject: email.subject, error: res && res.ok ? null : res && res.error };
}

// The function's whole job. body.step 'test' sends a test email,
// 'backup_test' a test of the backup alert, 'alert_test' a test of the
// maintainer's alert and 'unscanned_test' a test of one store's weekly
// unscanned-invoices email; anything else does whatever
// mog.night_due names, closes first, one at a time, each in its own try so
// one store's failure leaves the others alone (and is logged; it's due again
// on the next tick).
//   opts.now()   the run's clock as a Date (tests set it)
//   opts.clock() milliseconds, for timings and the run's budget
export async function runNight(db, mail, body, opts) {
  opts = opts || {};
  const now = opts.now || (() => new Date());
  const clock = opts.clock || (() => Date.now());
  body = body || {};
  if (body.step === 'test') return runTest(db, mail, body);
  if (body.step === 'backup_test') return runBackupTest(db, mail);
  if (body.step === 'alert_test') return runAlertTest(db, mail);
  if (body.step === 'unscanned_test') return runUnscannedTest(db, mail, body);

  const started = clock();
  const due = (await db.due()) || [];
  const ran = [];
  for (const d of due) {
    if (clock() - started > RUN_BUDGET_MS) { ran.push({ slug: d.slug, step: d.step, skipped: 'out of time; due again next run' }); continue; }
    try {
      if (d.step === 'close') ran.push(await runClose(db, mail, d.slug, now().toISOString(), clock));
      else if (d.step === 'recap') ran.push(await runRecap(db, mail, d.slug));
      else if (d.step === 'shadow') ran.push(await runShadow(db, d.slug, clock));
      else if (d.step === 'backup') ran.push(await runBackup(db, mail));
      else if (d.step === 'alert') ran.push(await runAlert(db, mail));
      else if (d.step === 'unscanned') ran.push(await runUnscanned(db, mail, d.slug));
    } catch (e) {
      ran.push({ slug: d.slug, step: d.step, error: message(e) });
      try { await db.note(d.slug, d.step, null, false, { error: message(e) }); } catch (e2) { /* the run's answer still has it */ }
    }
  }
  return { ok: true, ran };
}
