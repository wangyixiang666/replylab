/* Independent check of the accepting schedule language. Linux gcc or WSL.
   Only builds the in-repository fixtures. No uploaded code is executed. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const C = require('../src/checker'), R = require('../src/repair'), target = require('../src/target');
process.chdir(path.resolve(__dirname, '..'));
const dir = 'out/oracle';
fs.mkdirSync(dir, { recursive: true });
function schedules(p) {
  const leaves = new Map();
  function dfs(s, seq, fault) {
    const end = fault || C.terminal(p, s);
    if (end) { leaves.set(seq, end.id); return; }
    for (const [a, t] of s.t.entries()) if (t.mode === 'ready') {
      const next = C.step(p, s, a);
      dfs(next.state, seq + a, next.fault);
    }
  }
  dfs(C.start(p), '', null);
  return leaves;
}
const fixtures = [];
const isMatrix = process.argv.includes('--matrix');
if (isMatrix) {
  for (const { id,src } of require('./matrix')()) {
    const p=C.parse(src);
    fixtures.push({id,p,result:C.explore(p)});
  }
} else for (const file of fs.readdirSync('examples').filter(n => n.endsWith('.c'))) {
  const src = fs.readFileSync('examples/' + file, 'utf8');
  const { p, result, fix } = R.analyze(src);
  const stem = file.slice(0, -2);
  fixtures.push({ id: stem, p, result });
  if (fix) fixtures.push({ id: stem + '_fixed', p: C.parse(fix.code), result: fix.check });
}
for (const { id, p } of fixtures) fs.writeFileSync(dir + '/' + id + '.c', target.emit(p));
const linux = process.platform !== 'win32';
const script = 'set -eu; export TMPDIR="$PWD/out/oracle"; for name in "$@"; do ' +
  'gcc -std=c11 -O2 -Wall -Wextra -Werror -Wno-unused-variable -Wno-unused-but-set-variable -DRL_HOST -Inative ' +
  '"out/oracle/$name.c" -o "out/oracle/$name"; timeout 12 "out/oracle/$name" > "out/oracle/$name.results"; done';
const args = ['sh', '-c', script, 'replylab', ...fixtures.map(f => f.id)];
const runner = linux ? args.shift() : 'wsl.exe';
if (!linux) args.unshift('-d', 'Ubuntu-22.04', '--exec');
const build = cp.spawnSync(runner, args, { encoding: 'utf8', timeout: 120000 });
if (build.status !== 0) throw new Error(build.error || build.stderr.replace(/\0/g, ''));
const totals = [];
for (const { id, p, result } of fixtures) {
  const lines = fs.readFileSync(dir + '/' + id + '.results', 'utf8').trimEnd().split('\n');
  const reference = schedules(p), observed = new Set();
  const mapping = { ok: 'P', RL02: 'Z', RL03: 'X', RL04: 'B', RL05: 'Q' };
  let passed = 0;
  for (const row of lines) {
    const [trace, outcome] = row.split(' ');
    let prefix = trace;
    while (prefix && !reference.has(prefix)) prefix = prefix.slice(0, -1);
    assert(reference.has(prefix), id + ' unexpected C trace ' + trace);
    const expected = reference.get(prefix);
    if (expected === 'RL01') assert.notEqual(outcome, 'P', 'lost obligation must not succeed');
    else {
      assert.equal(prefix, trace, id + ' different trace length');
      assert.equal(outcome, mapping[expected], id + ' ' + trace);
    }
    if (outcome === 'P') passed++;
    observed.add(prefix);
  }
  assert.deepEqual(observed, new Set(reference.keys()));
  assert.equal(String(passed), result.passed);
  assert.equal(String(reference.size), result.schedules);
  totals.push({ id, C_leaves: lines.length, model_leaves: reference.size, completed: passed, agreement: true });
}
if (isMatrix) {
  console.log('Compiled C mutation matrix | '+totals.length+' protocols | '+totals.reduce((n,r)=>n+r.C_leaves,0)+' C paths | all matched');
} else console.table(totals);
fs.writeFileSync(dir + (isMatrix?'/matrix.json':'/results.json'), JSON.stringify(totals, null, 2) + '\n');
