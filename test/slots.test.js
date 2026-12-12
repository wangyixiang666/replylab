'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {kitFiles,verify}=require('../scripts/slots');
const {audit}=require('../src/audit');
const evidence=f=>fs.readFileSync(path.join(__dirname,'../evidence/qnx',f),'utf8').replace(/\r\n/g,'\n');
const serial=evidence('slots.txt');

test('the frame service pairs each worker response with a receive across threads',()=>{
  const {platform,runs}=verify('startup\n'+serial.replaceAll('\n','\r\r\n'));
  assert.equal(platform,'QNX 8.0.0 x86_64');
  const {before,after}=runs;
  for(const run of [before,after]){
    const a=audit(run.log);
    assert.notEqual(run.server,run.client);
    assert.equal(a.pid,run.server);
    assert.equal(a.errors,0);
    assert.equal(a.received,2);
    assert.equal(a.rows[0].receive.thread,'1');
    assert.equal(a.rows[0].settle.thread,'2');
    assert.equal(a.rows[0].receive.id,'4611686022722355201');
    assert.equal(a.rows[1].receive.id,'4611967497699065857');
    assert.ok(!run.log.includes(run.result));
    assert.equal(run.output,'CLAIM accepted\nDUPLICATE '+run.result);
  }
  assert.equal(audit(before.log).open,1);
  assert.deepEqual([before.result,before.exit],['ESRCH',1]);
  assert.deepEqual([after.result,after.exit],['EBUSY',0]);
  assert.equal(audit(after.log).open,0);
  assert.equal(audit(after.log).rows[1].settle.op,'ERROR');
});

test('slot checks reject missing evidence, wrong processes, false handoffs and failed calls',()=>{
  for(const [search,replacement] of [
    ['SLOT-END\n',''],['SLOT-CASE before 1','SLOT-CASE before 0'],
    ['SLOT-CASE after 0','SLOT-CASE after 1'],['DUPLICATE ESRCH','DUPLICATE EBUSY'],
    ['DUPLICATE EBUSY',''],['SERVER 24581','SERVER 70000'],['CLIENT 28678','CLIENT 24581'],
    [' ERROR ',' ERROR_ERR '],[' ERROR ',' REPLY '],['53253 2 ','53253 1 '],
    ['24581 2 ','24581 1 '],['ERROR 4611967497699065857','ERROR 4611967497699065858'],
    ['server.c','worker.c'],['16 worker.c','13 worker.c'],['27 server.c','29 server.c'],
    ['RLP1 5 24581','RLP1 6 24581'],['8.0.0','7.1.0']
  ]){
    const changed=serial.replace(search,replacement);
    assert.notEqual(changed,serial);
    assert.throws(()=>verify(changed),search);
  }
  assert.throws(()=>verify(serial+serial));
  assert.throws(()=>verify(serial.slice(0,serial.indexOf('SLOT-PROBE'))));
});

test('the standalone kit reproduces the QNX build inputs and recorded call sites',()=>{
  const files=kitFiles();
  const inputs=evidence('slots-sha256.txt').trim().split('\n');
  assert.equal(inputs.length,7);
  for(const line of inputs){
    const [digest,name]=line.split('  ');
    assert.equal(createHash('sha256').update(files[name]).digest('hex'),digest,name);
  }
  const {runs}=verify(serial);
  const expected={RECV:'MsgReceive(',REPLY:'MsgReply(',ERROR:'MsgError('};
  for(const {receive,settle} of audit(runs.after.log).rows){
    for(const e of [receive,settle])assert.ok(files[e.file].split('\n')[e.line-1].includes(expected[e.op]));
  }
  assert.ok(!files['client.c'].includes('replylab_probe.h'));
  for(const file of ['build.sh','build.cmd']){
    assert.match(files[file],/-o slot-client client.c/);
    assert.match(files[file],/-DDROP_BUSY -o slot-before server.c worker.c/);
    assert.match(files[file],/-o slot-after server.c worker.c/);
  }
});
