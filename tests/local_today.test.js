'use strict';
// GATE: the phone's "today" is its own calendar day, not the UTC date
// (audit 2026-12-02, item #48; app v0.39.0). The app's own code (todayStr_,
// daysAgoStr_, getCutoffUrgency, formatHistoryDate, isFreshDashboard_,
// isFreshRecap_), sliced from template/index.html and run in New York time
// with the clock held at fixed moments. Checks:
//   - at 8:30 PM EST on 12-01 (01:30 UTC on 12-02) today is 12-01, a 9 PM
//     cutoff is "approaching", an 8 PM one "missed", tonight's cached
//     Today list and recap are still fresh, History says Today for 12-01
//     and Yesterday for 11-30;
//   - the same at 9:30 PM EDT in summer (07-01), and at 12:05 AM the next
//     day today moves on;
//   - Yesterday is the calendar day before across a daylight-saving change
//     (12:30 AM on 03-09, after the 23-hour 03-08): 03-08.
// Each has a planted-defect control.
//
// Run bare: node tests/local_today.test.js. A passing run ends with "local_today: ALL PASS".

process.env.TZ = 'America/New_York';   // before any Date is made

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

const T = 'template/index.html';
const RealDate = Date;

function app(template, isoNow) {
  const fixed = new RealDate(isoNow).getTime();
  class FixedDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(fixed); }
    static now() { return fixed; }
  }
  const ctx = { Date: FixedDate, String, state: { lang: 'en' }, t: k => k, shortDate: d => d };
  vm.createContext(ctx);
  vm.runInContext(slices(template, ['localYmd_', 'todayStr_', 'daysAgoStr_', 'getCutoffUrgency', 'formatHistoryDate',
                                    'isFreshDashboard_', 'isFreshRecap_']), ctx);
  return ctx;
}

function problems(template) {
  const out = [];
  const bad = s => { if (out.length < 8) out.push(s); };
  let c;
  try { c = app(template, '2026-12-02T01:30:00Z'); } catch (e) { return ['the code did not load: ' + e.message]; }

  // Winter, 8:30 PM EST on 12-01 = 01:30 UTC on 12-02.
  if (c.todayStr_() !== '2026-12-01') bad('8:30 PM EST: today is ' + c.todayStr_() + ', not 2026-12-01');
  if (c.getCutoffUrgency('21:00', '2026-12-01') !== 'approaching') bad('8:30 PM EST: a 9 PM cutoff is ' + c.getCutoffUrgency('21:00', '2026-12-01') + ', not approaching');
  if (c.getCutoffUrgency('20:00', '2026-12-01') !== 'missed') bad('8:30 PM EST: an 8 PM cutoff is ' + c.getCutoffUrgency('20:00', '2026-12-01') + ', not missed');
  if (!c.isFreshDashboard_({ data: { date: '2026-12-01' } })) bad("8:30 PM EST: tonight's cached Today list counts as stale");
  if (!c.isFreshRecap_({ data: {}, date: '2026-12-01' })) bad("8:30 PM EST: tonight's cached recap counts as stale");
  if (c.formatHistoryDate('2026-12-01').indexOf('today') !== 0) bad('8:30 PM EST: History does not say Today for 12-01: ' + c.formatHistoryDate('2026-12-01'));
  if (c.formatHistoryDate('2026-11-30').indexOf('Yesterday') !== 0) bad('8:30 PM EST: History does not say Yesterday for 11-30: ' + c.formatHistoryDate('2026-11-30'));
  if (c.daysAgoStr_(30) !== '2026-11-01') bad('8:30 PM EST: 30 days ago is ' + c.daysAgoStr_(30) + ', not 2026-11-01');

  // Summer, 9:30 PM EDT on 07-01 = 01:30 UTC on 07-02.
  c = app(template, '2026-07-02T01:30:00Z');
  if (c.todayStr_() !== '2026-07-01' || c.getCutoffUrgency('22:00', '2026-07-01') !== 'approaching') bad('9:30 PM EDT: today ' + c.todayStr_() + ', a 10 PM cutoff ' + c.getCutoffUrgency('22:00', '2026-07-01'));

  // 12:05 AM EST on 12-02: today moves on.
  c = app(template, '2026-12-02T05:05:00Z');
  if (c.todayStr_() !== '2026-12-02' || c.isFreshDashboard_({ data: { date: '2026-12-01' } })) bad("12:05 AM: today didn't move to 12-02, or yesterday's list still counts as fresh");

  // After the 23-hour day (spring forward on 03-08): 12:30 AM EDT on 03-09 = 04:30 UTC.
  c = app(template, '2026-03-09T04:30:00Z');
  if (c.formatHistoryDate('2026-03-08').indexOf('Yesterday') !== 0) bad('12:30 AM on 03-09: 03-08 is not Yesterday: ' + c.formatHistoryDate('2026-03-08'));
  return out;
}

const CONTROLS = [
  { name: 'today is the UTC date again', find: '  function todayStr_() { return localYmd_(new Date()); }', replace: '  function todayStr_() { return new Date().toISOString().slice(0, 10); }' },
  { name: 'the cutoff compares with the UTC date', find: '    const now   = new Date();\n    const today = todayStr_();', replace: '    const now   = new Date();\n    const today = now.toISOString().slice(0, 10);' },
  { name: 'yesterday is 24 hours ago', find: '    d.setDate(d.getDate() - n);\n    return localYmd_(d);', replace: '    return localYmd_(new Date(d.getTime() - n * 86400000));' },
  { name: 'History compares with the UTC date', find: '    const todayStr = todayStr_();\n    const yesterdayStr = daysAgoStr_(1);', replace: "    const todayStr = new Date().toISOString().slice(0, 10);\n    const yesterdayStr = daysAgoStr_(1);" }
];

try {
  const template = F.source(null, T);
  const fails = problems(template);
  if (fails.length) {
    console.log('FAIL  ' + fails.length + ' problem(s):');
    for (const f of fails) console.log('  ' + f);
    process.exitCode = 1;
  } else {
    console.log('PASS  today, the cutoff warning, the cached list and History use the phone\'s own day (8:30 PM EST, 9:30 PM EDT, midnight, a daylight-saving day)');
    let missed = 0;
    for (const c of CONTROLS) {
      if (!problems(F.plant(template, c.find, c.replace)).length) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) process.exitCode = 1;
    else {
      console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
      console.log('local_today: ALL PASS');
    }
  }
} catch (e) {
  console.log('FAIL  ' + (e.stack || e));
  process.exitCode = 1;
}
