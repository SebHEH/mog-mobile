#!/usr/bin/env node
'use strict';
// The store app on a phone screen, past the PIN, against a stand-in database
// (drive.js: no PIN, count or read reaches the real one). live_boot.js stops at
// the PIN screen; this goes past it.
//
//   node .claude/skills/mog-deploy-workflow/scripts/live_signed_in.js [rprfo or rpr] [an address, or a build's folder]
//
// Its one case, audit #111 (2026-12-22): a count saved with no signal at one side
// of a location goes to that side once the phone signs in at the other.
// A change it doesn't cover: add a case here, or run a list of your own (drive.js).
// A passing run ends "live_signed_in: OK (4 checks)", in a few seconds.
const { run, sleep, DAY } = require('./drive.js');

run('live_signed_in', [async (open, say) => {
  const T = await open({ phone: true }), here = T.s, there = T.sb.stores.get(T.sib);
  there.pins.pin = '1111';   // each side its own PIN: the count goes with the one typed here
  await T.goto(T.sib + '/');
  const ns = await T.page.evaluate(k => localStorage.getItem(k), 'mog_ns_' + T.sib);
  await T.page.evaluate(([ns, sib, slug, day]) => {
    localStorage.setItem('mog_name_' + sib, 'Ana');
    localStorage.setItem('mog_name_' + slug, 'Bo');
    localStorage.setItem('mog_' + ns + '_save_queue', JSON.stringify(
      [{ id: 'q1', vendor: 'Elpis Wholesale', items: [{ id: 'ITEM-0042', onHand: 4 }], cycleDate: day, queuedAt: Date.now() }]));
  }, [ns, T.sib, T.slug, DAY]);
  await T.goto(T.slug + '/');
  await T.signIn('2222');
  let notice = null;
  for (let i = 0; i < 40 && !notice; i++) {
    notice = await T.page.evaluate(() => (/Offline counts from \w+ synced/.exec(document.body.innerText) || [null])[0]);
    if (!notice) await sleep(150);
  }
  await sleep(1500);
  const counts = s => Array.from(T.sb.countsIn(s, DAY).values()).map(c => c.vendor + ' ' + c.id + '=' + c.onHand + ' by ' + c.countedBy).join();
  const left = await T.page.evaluate(k => localStorage.getItem(k), 'mog_' + ns + '_save_queue');
  say(notice === 'Offline counts from ' + there.side + ' synced', 'the phone says whose offline counts went', notice || 'nothing');
  say(counts(there) === 'Elpis Wholesale ITEM-0042=4 by Ana', 'they are in the other side\'s day, under the name used there', counts(there) || 'none');
  say(!counts(here), 'and not in this side\'s', counts(here) || 'none');
  say(!!ns && left === null, 'nothing is left waiting on the phone', left || '');
}]);
