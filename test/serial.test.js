'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {parseSerial,programs,prepare}=require('../scripts/serial');
const {pidinThreads}=require('../src/verify');
const os=require('node:os');

test('pidin thread names cannot be mistaken for states or repeated for one process',()=>{
  const sample='101 2 ./before REPLY JOIN 3\n101 3 ./before 3 REPLY 101\n102 3 ./after 3 REPLY 102\n101 5 ./before 5 DEAD\n';
  assert.deepEqual(pidinThreads(sample,'101'),[
    {tid:'2',state:'JOIN',blocked:'3'},
    {tid:'3',state:'REPLY',blocked:'101'},
    {tid:'5',state:'DEAD',blocked:''}
  ]);
  assert.throws(()=>pidinThreads(sample+'101 2 ./before REPLY DEAD\n','101'),/Duplicate/);
});

test('the QNX serial excerpt reproduces the published study and the two REPLY threads',t=>{
  const dir=path.join(__dirname,'../evidence/qnx');
  const read=f=>fs.readFileSync(path.join(dir,f),'utf8').replace(/\r\n/g,'\n');
  const {comparison,study}=parseSerial(read('serial.txt'));
  assert.equal(comparison.target,'QNX 8.0.0 x86pc x86_64');
  assert.equal(comparison.before.sampledReplyThreads,2);
  assert.equal(comparison.after.successfulReturns,2);
  assert.deepEqual(study,JSON.parse(read('order-study.json')));
  assert.deepEqual(study.records.filter(r=>r.exit!==0).map(r=>r.name),['2-before','4-before']);
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'replylab-serial-'));
  t.after(()=>fs.rmSync(scratch,{recursive:true,force:true}));
  const kit=path.join(scratch,'kit');
  prepare(kit);
  assert.throws(()=>prepare(kit));
  const generated=f=>fs.readFileSync(path.join(kit,f),'utf8');
  assert.equal(generated('source-sha256.txt'),read('source-sha256.txt'));
  const plan=programs();
  assert.equal(generated('exercise.sh').split('for n in ')[1].split(';')[0],plan.map(p=>p.name).join(' '));
  for(const p of plan){
    assert.equal(generated(p.name+'.c'),p.source);
    assert.ok(generated('serial.build').includes(' '+p.name+'=./'+p.name+'\n'));
  }
});

// The serial envelope and uname line here are synthetic. Reuse the Linux
// recordings to test parsing on CI. This fixture is never released as a run.
const host=JSON.parse(fs.readFileSync(path.join(__dirname,'../evidence/order-study.json'),'utf8'));
function envelope(){
  const lines=['RL-SERIAL-BEGIN','RL-PLATFORM QNX 8.0.0 synthetic x86_64'];
  const records=[{...host.records[2],name:'before'},{...host.records[3],name:'after'},...host.records];
  for(const r of records)lines.push('RL-START '+r.name,r.log.trimEnd(),'RL-EXIT '+r.name+' '+r.pid+' '+r.exit);
  lines.push('RL-SERIAL-END','');
  return lines.join('\n');
}
test('capture framing keeps the standalone pair distinct from twelve controlled runs',()=>{
  const serial=envelope().replaceAll('\n','\r\n');
  const result=parseSerial(serial);
  assert.equal(programs().length,14);
  assert.equal(Object.keys(result.files).length,14);
  assert.deepEqual(result.study.records,host.records);
  assert.equal(result.comparison.before.open,2);
  assert.equal(result.comparison.after.successfulReturns,2);
  assert.equal(result.comparison.before.sampledReplyThreads,null);
  assert.notEqual(result.sourceHashes['before.c'],result.sourceHashes['2-before.c']);
  for(const r of host.records)assert.equal(result.sourceHashes[r.name+'.c'],r.sourceHash);
});
test('truncation, reordered boundaries, stale deliveries and status mismatches are not a verified study',()=>{
  const serial=envelope();
  assert.throws(()=>parseSerial(serial+serial));
  for(const [from,to] of [
    ['QNX 8.0.0','Linux 6'],['RL-SERIAL-END',''],['RL-START 2-before','RL-START 2-after'],
    ['RL-EXIT after','RL-EXIT before'],['RL-EXIT 4-before 7 124','RL-EXIT 4-before 7 0'],
    ['RL-START after','RL-TIDS\nRL-START after'],['RL watchdog expired',''],
    ['RL 3 0 done 0\n',''],['RL-SERIAL-END','noise\nRL-SERIAL-END']
  ]) {
    const altered=serial.replace(from,to);
    assert.notEqual(altered,serial);
    assert.throws(()=>parseSerial(altered),undefined,from);
  }
});
