'use strict';
// GATE: the hub opens a place with BOH and FOH on one side (schema v41; hub
// cache v14; Blueprint R15d). The hub's own code (index.html's onSiteTap_,
// sliced), with the BOH / FOH screen and opening a store as stubs. Checks:
//   - a place with BOH and FOH opens the side this phone used last
//     (localStorage mog_last_side, which the app keeps), else BOH, and never
//     shows the BOH / FOH screen
//   - a place with one store opens it; one with any other set of areas still
//     shows the screen
// Each has a planted-defect control. The switch inside the app is gate
// side_switch.
//
// Run bare: node tests/hub_side.test.js. A passing run ends with "hub_side: ALL PASS".

const vm = require('vm');
const F = require('./fake_apps_script.js');
const { slices } = require('./slice_js.js');

function problems(hub) {
  const out = [];
  const bad = s => { if (out.length < 8) out.push(s); };
  const run = (last, stores) => {
    const opened = [];
    const el = () => ({ textContent: '', innerHTML: '', appendChild: () => {}, querySelector: () => ({}), addEventListener: () => {} });
    const ctx = { localStorage: { getItem: k => (k === 'mog_last_side' ? last : null) },
      onLocationTap_: s => opened.push(s.slug),
      document: { getElementById: el, createElement: el },
      showScreen: id => opened.push('screen:' + id) };
    vm.createContext(ctx);
    vm.runInContext(slices(hub, ['onSiteTap_']), ctx);
    ctx.onSiteTap_({ site: 'Rosslyn', stores });
    return opened.join(',');
  };
  const pair = [{ slug: 'rpr', _area: 'BOH' }, { slug: 'rprfo', _area: 'FOH' }];
  if (run('FOH', pair) !== 'rprfo') bad('last side FOH opens ' + run('FOH', pair));
  if (run('BOH', pair) !== 'rpr') bad('last side BOH opens ' + run('BOH', pair));
  if (run(null, pair.slice().reverse()) !== 'rpr') bad('no last side opens ' + run(null, pair.slice().reverse()) + ', not BOH');
  if (run('FOH', [{ slug: 'leidtysonsf', _area: 'FOH' }]) !== 'leidtysonsf') bad('one store does not open straight away');
  const three = pair.concat([{ slug: 'rprx', _area: 'BAR' }]);
  if (run('FOH', three).indexOf('screen:screen-area') < 0) bad('three areas skip the screen: ' + run('FOH', three));
  return out;
}

const CONTROLS = [
  { name: 'the hub always opens BOH', find: "      onLocationTap_(last === 'FOH' ? foh : boh);", replace: '      onLocationTap_(boh);' },
  { name: 'the BOH / FOH screen again', find: '    if (siteGroup.stores.length === 2 && boh && foh) {', replace: '    if (false) {' },
  { name: 'any two stores skip the screen', find: '    if (siteGroup.stores.length === 2 && boh && foh) {', replace: '    if (siteGroup.stores.length >= 2) {' }
];

try {
  const hub = F.source(null, 'index.html');
  const fails = problems(hub);
  if (fails.length) {
    console.log('FAIL  ' + fails.length + ' problem(s):');
    for (const f of fails) console.log('  ' + f);
    process.exitCode = 1;
  } else {
    console.log('PASS  a place with BOH and FOH opens the side used last, else BOH; other places as before');
    let missed = 0;
    for (const c of CONTROLS) {
      let caught;
      try { caught = problems(F.plant(hub, c.find, c.replace)).length > 0; } catch (e) { caught = true; }
      if (!caught) { missed++; console.log('FAIL  control not caught: ' + c.name); }
    }
    if (missed) process.exitCode = 1;
    else {
      console.log('PASS  all ' + CONTROLS.length + ' planted defects caught');
      console.log('hub_side: ALL PASS');
    }
  }
} catch (e) {
  console.log('FAIL  ' + (e.stack || e));
  process.exitCode = 1;
}
