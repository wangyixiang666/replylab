'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {prepare,checkReport,collect}=require('../scripts/order-study');
const {readRecords}=require('../src/verify');
const snapshot=()=>JSON.parse(fs.readFileSync(path.join(__dirname,'../evidence/order-study.json'),'utf8'));
test('six sensor orders have two driver-verified baselines that hit the watchdog and six clean repairs',()=>{
  const {records}=checkReport(snapshot());
  assert.equal(new Set(records.map(r=>r.order.join())).size,6);
  assert.deepEqual(records.filter(r=>r.exit===124).map(r=>r.name),['2-before','4-before']);
  assert.equal(records.filter(r=>r.exit===0 && r.name.endsWith('-after')).length,6);
  assert.equal(records.filter(r=>r.exit===0 && r.name.endsWith('-before')).length,4);
});
test('changing evidence, order, source, model or process result invalidates a published comparison',()=>{
  for(const change of [
    s=>s.records.pop(),
    s=>s.records.reverse(),
    s=>s.records[0].order.reverse(),
    s=>s.records[0].order=[s.records[0].order.join()],
    s=>s.records[1].sourceHash='0'.repeat(64),
    s=>s.records[1].log=s.records[5].log.replaceAll(/^(RLP1 \d+) 6 /gm,'$1 2 '),
    s=>s.records[2].exit=0,
    s=>s.records[2].prediction='ok',
    s=>s.records[3].log=s.records[3].log.replace('return 0','return -1'),
    s=>s.records[4].pid='99',
    s=>s.platform='unknown'
  ]){
    const study=snapshot();
    change(study);
    assert.throws(()=>checkReport(study));
  }
});
test('raw imports check the actual events, reject a timeout without evidence and preserve the example',()=>{
  const original=snapshot(), plan=original.records;
  const files={
    'platform.txt':original.platform+'\n',
    'status.txt':plan.map(r=>[r.name,r.pid,r.exit].join(' ')).join('\r\n')+'\r\n'
  };
  for(const r of plan)files[r.name+'.rlp']=r.log.replace(/\n/g,'\r\n');
  const verify=changes=>readRecords(plan,key=>changes[key]??files[key]);
  assert.deepEqual(verify({}),original);
  const lost=files['2-before.rlp'];
  for(const before of [
    'RL watchdog expired\n',
    lost.replace('RL 3 0 done 0\r\n',''),
    lost.replace(/RLP1 4 .+\r\n/,''),
    lost.replace('RL 2 0 done 0','RL 1 0 done 0')
  ]) assert.throws(()=>verify({'2-before.rlp':before}),e=>e.run==='2-before');
  assert.throws(()=>verify({'status.txt':files['status.txt'].replace('2-before 3 124','2-before 3 0')}),/2-before.*Exit status/);
  assert.throws(()=>verify({'platform.txt':'QNX 8.0 <unsupported>'}),/Unsupported/);
  assert.deepEqual(original,snapshot());
});
test('generate matching QNX inputs and recheck a recorded study without requiring qcc',t=>{
  const out=path.resolve(__dirname,'../out');
  fs.mkdirSync(out,{recursive:true});
  const dir=fs.mkdtempSync(path.join(out,'study-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const plan=prepare(dir);
  assert.throws(()=>prepare(dir),/empty/);
  for(const run of plan){
    assert.match(run.source,/ChannelCreate/);
    assert.ok(run.source.includes('Producer admission order: '+run.order.join(' -> ')));
    assert.ok(run.source.includes('static const int rl_count = 3;'));
  }
  const original=snapshot();
  const base=path.join(dir,'records');
  fs.mkdirSync(base);
  const put=(name,text)=>fs.writeFileSync(path.join(base,name),text);
  put('platform.txt',original.platform+'\n');
  put('status.txt',original.records.map(r=>[r.name,r.pid,r.exit].join(' ')).join('\n')+'\n');
  for(const rec of original.records) put(rec.name+'.rlp',rec.log);
  assert.deepEqual(collect(dir),original);
  fs.appendFileSync(path.join(dir,'2-before.c'),'\n');
  assert.throws(()=>collect(dir),/source differs/);
});
