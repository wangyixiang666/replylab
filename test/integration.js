'use strict';
/* Compile the exact exported experiments against a POSIX test double.
 * A separate ucontext oracle checks the exhaustive model. */
const fs = require('node:fs');
const cp = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');
const C = require('../src/checker'), R = require('../src/repair');
const { emit, deliveryOrder } = require('../src/target');
const { audit } = require('../src/audit');
process.chdir(path.resolve(__dirname,'..'));
const dir='out/pthread/';
fs.mkdirSync(dir,{recursive:true});
const p=R.analyze(fs.readFileSync('examples/pair.c','utf8'));
const order=deliveryOrder(p.p,p.twin.bad);
fs.writeFileSync(dir+'before.c',emit(p.p,null,order));
fs.writeFileSync(dir+'after.c',emit(C.parse(p.fix.code),null,order));
for (const file of ['workers','duplicate','cycle','pulse']) {
  const a=R.analyze(fs.readFileSync('examples/'+file+'.c','utf8'));
  fs.writeFileSync(dir+file+'.c',emit(a.p,a.result.findings[0]?.schedule));
}
const shell = [
  'set -eu',
  'export TMPDIR="$PWD/out/pthread"',
  'cd out/pthread',
  'for n in before after workers duplicate cycle pulse; do',
  '  gcc -DREPLYLAB_LINUX_TEST -I../../test/posix -std=gnu11 -O2 -Wall -Wextra -Wno-unused-function -Werror -pthread "$n.c" -o "$n"',
  'done',
  'rc=0; timeout 9 ./before 2>before.log || rc=$?; test "$rc" -eq 124',
  'for n in after workers duplicate pulse; do timeout 8 "./$n" 2>"$n.log"; done',
  'for n in $(seq 1 40); do timeout 8 ./after 2>"round-$n.log"; done'
].join('\n');
const result=process.platform==='win32'
  ? cp.spawnSync('wsl.exe',['-d','Ubuntu-22.04','--exec','sh','-c',shell],{encoding:'utf8',timeout:55000})
  : cp.spawnSync('sh',['-c',shell],{encoding:'utf8',timeout:55000});
if (result.status!==0) throw new Error(result.error || result.stderr.replace(/\0/g,''));
function get(key) {return audit(fs.readFileSync(dir+key+'.log','utf8'));}
const before=get('before'), after=get('after');
assert.equal(before.status,'unknown');
assert.equal(before.open,2);
assert.equal(before.pulses,1);
assert.equal(after.status,'balanced');
assert.equal(after.settled,2);
assert.equal(after.pulses,1);
assert.equal(get('workers').status,'balanced');
assert.equal(get('duplicate').errors,1);
assert.equal(get('pulse').errors,1);
for(let i=1;i<=40;i++) {
  const r=get('round-'+i);
  assert.equal(r.status,'balanced');
  assert.equal(r.settled,2);
  assert.deepEqual(r.rows.map(x=>x.receive.op),['RECV','PULSE','RECV']);
}
console.log('POSIX test double | before: watchdog, two open IDs | after: 41/41 balanced');
console.log('POSIX test double | worker handoff, stale ID, pulse misuse: matched');
