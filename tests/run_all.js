'use strict';
// Runs every gate in tests/: each *.test.js, plus the slicer's own self-test.
// Registration is by existence, so there's no list to forget to update. Any
// OTHER .js here must be a helper named in HELPERS with its reason; a new
// script that is neither fails the run, so nothing can sit here unrun.
//
// Run from anywhere: node tests/run_all.js
// A passing run ends with "run_all: ALL PASS (N gates)".
// On a computer up to six gates run side by side, each listed as it ends; on
// GitHub (CI is set there) one at a time, its machines being small. Side by side
// is safe because a gate that writes does so in a temp folder of its own.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const JOBS = process.env.CI ? 1 : Math.max(1, Math.min(6, os.availableParallelism() >> 1));

const HELPERS = {
  'run_all.js': 'this runner',
  'slice_js.js': 'library: slices one function out of .gs source',
  'fake_apps_script.js': 'library: fake Sheets/services + loaders',
  'mog_fixture.js': 'library: seeded randomized stores',
  'fake_supabase.js': 'library: in-memory mog_sync_* + fake UrlFetchApp/ScriptApp',
  'phone_harness.js': 'library: the phone (api() + the DIRECT CLIENT block) in its own context',
  'preview_server.js': 'tool: serves the built app, editor and HQ against fake_supabase.js (preview_start "mog-preview")'
};

const dir = __dirname;
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort();
const gates = files.filter(f => f.endsWith('.test.js') || f === 'slice_js_selftest.js');
const strays = files.filter(f => !gates.includes(f) && !HELPERS[f]);

let failed = 0;
function run(g) {
  const t0 = Date.now(), p = spawn(process.execPath, [path.join(dir, g)]);
  let stdout = '', stderr = '';
  p.stdout.setEncoding('utf8').on('data', d => { stdout += d; });
  p.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
  return new Promise(done => p.on('close', status => { judge(g, status, stdout, stderr, ((Date.now() - t0) / 1000).toFixed(1)); done(); }));
}
function judge(g, status, stdout, stderr, secs) {
  const last = stdout.trim().split('\n').pop();   // not stderr's: a Node warning there isn't the gate's last word (audit #141)
  // Exit 0 alone isn't a pass: a gate whose async main awaits a promise that
  // never settles stops with no output and exit 0 (found writing
  // manage_today, 2026-11-20). Every gate ends with "<name>: ALL PASS".
  if (status === 0 && /: ALL PASS/.test(last)) {
    console.log(`PASS  ${g} (${secs}s): ${last}`);
  } else if (status === 0) {
    failed++;
    console.log(`FAIL  ${g} (${secs}s): exited 0 without its "ALL PASS" line, so it stopped early (last line: ${JSON.stringify(last.slice(0, 120))})`);
  } else {
    failed++;
    console.log(`FAIL  ${g} (${secs}s, exit ${status}):`);
    console.log((stdout + stderr).split('\n').filter(l => /FAIL|Error|at /.test(l)).slice(0, 20).map(l => '      ' + l).join('\n'));
  }
}

(async () => {
  const queue = gates.slice();
  await Promise.all(Array.from({ length: JOBS }, async () => { while (queue.length) await run(queue.shift()); }));
  for (const s of strays) {
    failed++;
    console.log(`FAIL  ${s} is neither a gate (*.test.js) nor a listed helper: make it a gate or list it in HELPERS`);
  }
  console.log(failed ? `run_all: ${failed} FAILED` : `run_all: ALL PASS (${gates.length} gates)`);
  process.exit(failed ? 1 : 0);
})();
