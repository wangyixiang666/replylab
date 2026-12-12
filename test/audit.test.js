'use strict';
const { test }=require('node:test');
const A=require('node:assert/strict');
const { audit }=require('../src/audit');
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'../evidence/'+file+'.rlp'),'utf8');
const records=(...items)=>['BEGIN 0',...items,'END 0'].map((s,i)=>'RLP1 '+(i+1)+' 42 '+(i+2)+' '+(9007199254740993n+BigInt(i))+' '+s+' 10 service.c').join('\n');
test('recordings from pthread lab distinguish open from settled, no fake verdict on timeout',()=>{
  const bad=audit(read('before')),good=audit(read('after'));
  A.equal(bad.status,'unknown');
  A.equal(bad.open,2);
  A.equal(good.status,'balanced');
  A.equal(good.settled,2);
  A.equal(good.pulses,1);
});
test('ID reuse after settlement and cross-thread replies are legal',()=>{
  const r=audit(records('RECV 912345678901234567','REPLY 912345678901234567','RECV 912345678901234567','ERROR 912345678901234567'));
  A.equal(r.status,'balanced');
  A.equal(r.rows[0].elapsedNs,'1');
  A.notEqual(r.rows[0].receive.thread,r.rows[0].settle.thread);
  A.equal(r.rows[1].status,'error');
});
test('receive IDs must fit in the positive range of a signed 64-bit rcvid_t',()=>{
  const check=id=>audit(records('RECV '+id,'REPLY '+id)).status;
  A.equal(check('9223372036854775807'),'balanced');
  A.equal(check('9223372036854775808'),'unknown');
  A.equal(check('-1'),'unknown');
});
test('handle open IDs, failed calls and pulses at explicit boundaries',()=>{
  const r=audit(records('RECV 1','PULSE 0','REPLY_ERR 1','RECV_ERR 14'));
  A.equal(r.status,'review');
  A.equal(r.received,1);
  A.equal(r.open,1);
  A.equal(r.pulses,1);
  A.equal(r.errors,2);
});
test('malformed records, dropped events and late starts never pass',()=>{
  for (const src of [
    records('RECV 1','REPLY 1').replace('RLP1 2','RLP1 8'),
    records('RECV 3','ERROR 3').split('\n').slice(1).join('\n'),
    records('RECV 1','RECV 1','ERROR 1'),
    records('REPLY 77'),records('PULSE 2'), records('RECV 0'),
    records('BAD -1'),records('RECV 1').replace('9007199254740994','10')
  ]) A.equal(audit(src).status,'unknown');
  A.throws(()=>audit('none'),/No ReplyLab/);
  A.throws(()=>audit(records()+'\n'+records()),/single process/);
  A.throws(()=>audit(records().replace('1 42','1 56')),/single process/);
});
