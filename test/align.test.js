'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const C=require('../src/checker');
const R=require('../src/repair');
const {align}=require('../src/align');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8').replace(/\r/g,'');
const pair=C.parse(read('examples/pair.c'));
const repaired=C.parse(R.analyze(pair.src).fix.code);
const before=read('evidence/before.rlp'), after=read('evidence/after.rlp');
test('ambiguous capture preserves both possible orders and opaque IDs',()=>{
  const log=after.replaceAll('RECV 1 ','RECV 9007199254740997 ').replace('REPLY 1 ','REPLY 9007199254740997 ');
  const r=align(repaired,log);
  assert.equal(r.status,'compatible');
  assert.deepEqual(r.matches.map(m=>m.order),[['camera','timer','lidar'],['lidar','timer','camera']]);
  assert.ok(r.matches.every(m=>m.matched===5 && m.extent==='full'));
  assert.deepEqual(r.matches.map(m=>m.index),[1,3]);
});
test('multiline receive locations agree with the probe macro and keep the declaration span',()=>{
  const p=C.parse(repaired.src.replace('= MsgReceive(', '=\n            MsgReceive('));
  const log=after.replaceAll('21 slice.c','22 slice.c').replace('29 slice.c','30 slice.c').replace('28 slice.c','29 slice.c');
  assert.equal(align(p,log).status,'compatible');
  assert.equal(align(p,after).status,'mismatch');
  const recv=p.tasks[3].code.find(op=>op.op==='receive');
  assert.equal(recv.line,22);
  assert.match(p.src.slice(recv.start,recv.end),/^rcvid_t id =\s+MsgReceive\(.*\);$/);
});
test('incomplete logs and early faults never become full matches',()=>{
  const r=align(pair,before);
  assert.equal(r.status,'prefix');
  assert.equal(r.events,3);
  assert.ok(r.matches.length===2 && r.matches.every(m=>m.matched===2 && m.outcome==='RL01'));
  assert.equal(align(repaired,before).status,'prefix');
  assert.equal(align(pair,after).status,'prefix');
  assert.equal(align(repaired,before.replace('RL watchdog expired','RLP1 5 1 1 960001 END 0 0 -')).status,'mismatch');
});
test('server identity, sequence and session boundaries constrain comparison',()=>{
  for (const log of [after.replace('1 2 960033','1 3 960033'),after.replace('REPLY 1 28 slice.c','REPLY 1 28 b.c'),
      after.replace('RLP1 1','OTHER 1'),after.replace('RLP1 4','RLP1 5'),after.replace('REPLY 1','REPLY_ERR 1')])
    assert.equal(align(repaired,log).status,'unknown');
  assert.equal(align(C.parse(read('examples/workers.c')),after).status,'unknown');
});
test('swapping opaque IDs, changing settlement kind or moving a call site prevents a match',()=>{
  for(const log of [after.replace('REPLY 1','REPLY 0').replace('REPLY 2','REPLY 1').replace('REPLY 0','REPLY 2'),
      after.replace('REPLY 1','ERROR 1'),after.replace('RECV 1 21','RECV 1 22'),after.replace('REPLY 2 29','REPLY 2 30')])
    assert.equal(align(repaired,log).status,'mismatch');
});
