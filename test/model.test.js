'use strict';
const { test } = require('node:test');
const A = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/checker');
const R = require('../src/repair');
const target = require('../src/target');
const fixture = file => fs.readFileSync(path.join(__dirname,'../examples',file+'.c'),'utf8').replace(/\r\n/g,'\n');
const base = fixture('pair');
const head = '#include "replylab.h"\nCHANNEL(q);\n';
const send = 'MsgSend(q_co, NULL, 0, NULL, 0);';
const receive = 'rcvid_t id = MsgReceive(q_ch, &m, sizeof(m), NULL);';
const reply = 'MsgReply(id, EOK, NULL, 0);';
const pulse = 'MsgSendPulse(q_co, -1, _PULSE_CODE_MINAVAIL, 0);';
const slice = (body,client=send) => head+'TASK(client){'+client+'}\nTASK(worker){struct _pulse m;'+body+'}\n';

test('one send has two schedules, including direct handoff',()=>{
  const p=C.parse(slice(receive+reply));
  const r=C.explore(p);
  A.equal(r.passed,'2');
  A.equal(r.status,'pass');
  A.equal(C.replay(p,[0]).trace[1].state.t[0].mode,'send');
  A.equal(C.replay(p,[1]).trace[1].state.t[1].mode,'receive');
  const direct=C.replay(p,[1,0]);
  A.equal(direct.trace.at(-1).state.t[0].mode,'reply');
  A.equal(direct.trace.at(-1).state.t[1].mode,'ready');
  A.equal(C.replay(p,[1,0,1]).outcome.id,'ok');
});
test('a replay never allows a blocked task or calls after termination',()=>{
  const text=slice(receive+reply);
  A.throws(()=>C.replay(text,[0,0]),/not ready/);
  A.throws(()=>C.replay(text,[0,1,1,1]),/terminal/);
  A.throws(()=>C.replay(text,[-1]),/not ready/);
  A.throws(()=>C.replay(text,['0']),/numeric/);
});
test('one alias can outlive its origin, both settlement APIs discharge it',()=>{
  for(const settle of ['MsgReply(saved,0,NULL,0);','MsgError(saved,EAGAIN);']){
    const body=receive+'rcvid_t saved=id; id=0;'+settle;
    A.equal(C.explore(slice(body)).status,'pass');
  }
});
test('losing the last alias through scope exit, return or overwrite is detected',()=>{
  for (const statement of ['','return;','id=0;','if(id>0){return;}']){
    const r=C.explore(slice(receive+statement));
    A.equal(r.findings[0].id,'RL01');
    A.equal(r.findings[0].client,0);
  }
});
test('second receive can destroy the only live ID',()=>{
  const r=C.explore(slice(receive+receive.replace('rcvid_t ','')+reply, send)+ 'TASK(second){'+send+'}');
  A.equal(r.status,'fail');
  A.equal(r.findings[0].cause,'receive');
});
test('a pulse does not create a reply obligation',()=>{
  A.equal(C.explore(slice(receive,pulse)).status,'pass');
  A.equal(C.explore(slice(receive+reply,pulse)).findings[0].id,'RL02');
  A.equal(C.explore(slice('',pulse)).findings[0].id,'RL05');
});
test('receivers already waiting are selected FIFO in the model',()=>{
  const p=C.parse(fixture('workers'));
  const r=C.replay(p,[2,1,0]);
  A.equal(r.trace.at(-1).event.delivery.receiver,2);
  A.equal(r.trace.at(-1).state.t[1].mode,'receive');
});
test('bounded loops clean up variables on break and continue',()=>{
  const loop=body=>'for(int k=0;k<2;k++){'+body+'}';
  A.equal(C.explore(slice(loop(receive+reply+'continue;'),send+send)).status,'pass');
  A.equal(C.explore(slice(loop(receive+reply+'break;'))).status,'pass');
  A.equal(C.explore(slice(loop(receive+'if(id>0){continue;}'+reply))).findings[0].id,'RL01');
  A.equal(C.explore(slice(loop(receive+'break;'))).findings[0].id,'RL01');
});
test('fresh obligations distinguish two sends from the same task',()=>{
  const src=slice(receive+'rcvid_t old=id;'+reply+receive.replace('rcvid_t ','')+'MsgReply(old,0,NULL,0);',send+send);
  A.equal(C.explore(src).findings[0].id,'RL03');
});
test('an idle system is only successful if all finite tasks returned',()=>{
  A.equal(C.explore(slice('')).findings[0].id,'RL04');
  A.equal(C.explore(slice(receive,'')).findings[0].id,'RL04');
  A.equal(C.explore(slice('','')).status,'pass');
});
test('the shortest pairing loss takes four calls, with both symmetric victims',()=>{
  const a=R.analyze(base);
  A.deepEqual(a.result.findings.map(x=>x.client),[0,1]);
  for(const f of a.result.findings) {
    A.equal(f.schedule.length,4);
    A.equal(f.line,23);
    A.equal(C.replay(a.p,f.schedule).outcome.id,'RL01');
  }
  A.equal(a.result.failed,'18');
  A.equal(a.result.passed,'76');
  A.equal(a.fix.check.passed,'104');
  A.equal(a.fix.evidence.retained,'76');
  A.equal(a.fix.evidence.calls,6);
  A.equal(a.fix.before,'pending = 0;');
  A.equal(a.fix.after,'');
});
test('the counterfactual swaps two adjacent enabled actors only',()=>{
  const {p,twin}=R.analyze(base);
  const alt=twin.ok.slice(),k=twin.index;
  [alt[k],alt[k+1]]=[alt[k+1],alt[k]];
  A.deepEqual(alt.slice(0,twin.bad.length),twin.bad);
  A.equal(C.replay(p,twin.ok).outcome.id,'ok');
  A.equal(C.replay(p,twin.bad).outcome.id,'RL01');
});
test('all six input orders are real executable witnesses',()=>{
  const a=R.analyze(base);
  A.equal(a.orders.rows.length,6);
  A.equal(a.orders.failures,2);
  A.match(a.orders.condition,/timer arrives second/);
  for(const row of a.orders.rows) {
    A.equal(row.id,C.replay(a.p,row.schedule).outcome.id);
    A.equal(row.id==='ok',row.order[1]!==2);
  }
  A.equal(R.orders(C.parse(a.fix.code)).failures,0);
  A.equal(R.orders(C.parse(fixture('workers'))),null);
});
test('partial search refuses a clean verdict and refuses a repair',()=>{
  const a=R.analyze(base,{limit:2});
  A.equal(a.result.complete,false);
  A.equal(a.result.status,'unknown');
  A.equal(a.result.states,2);
  A.equal(a.fix,null);
  const b=R.analyze(base,{limit:50});
  A.equal(b.result.complete,false);
  A.equal(b.result.status,'fail');
  A.equal(b.fix,null);
  for (const limit of [0,-1,1.1,250001,NaN]) A.throws(()=>C.explore(base,{limit}));
});
test('large path counts remain exact above the integer precision of Number',()=>{
  const count=28;
  const pair=n=>'TASK(tx'+n+'){for(int i=0;i<'+count+';++i){MsgSend(x'+n+'_co,NULL,0,NULL,0);}}'+
    'TASK(rx'+n+'){struct _pulse m;for(int i=0;i<'+count+';++i){rcvid_t id=MsgReceive(x'+n+'_ch,&m,sizeof m,NULL);'+reply+'}}';
  const src='#include "replylab.h"\nCHANNEL(x1);CHANNEL(x2);'+pair(1)+pair(2);
  const report=C.explore(src);
  let paths=1n;
  for (let i=1n;i<=84n;i++) paths=paths*(84n+i)/i;
  paths*=2n**56n;
  A.equal(report.status,'pass');
  A.equal(report.passed,String(paths));
});
test('unrelated names, harmless formatting and comments cannot key a fix',()=>{
  const src=base.replaceAll('pending','bank').replaceAll('camera','first').replaceAll('timer','tick')
    .replaceAll('frames','group').replaceAll('fusion','listen').replaceAll('id == 0','id==0 /* a */').replaceAll('\n','\r\n');
  const a=R.analyze(src);
  A.equal(a.fix.check.status,'pass');
  A.equal(a.orders.condition,'Failure occurs exactly when tick arrives second.');
  A.match(a.fix.title,/bank/);
});
test('structural and dynamic checks reject vacuous changes and altered outcomes',()=>{
  const p=C.parse(slice(receive+reply));
  const empty=C.parse(slice('',''));
  A.equal(C.explore(empty).status,'pass');
  A.equal(R.preserve(p,empty,100),null);
  const error=C.parse(slice(receive+'MsgError(id,EINVAL);'));
  A.equal(C.explore(error).status,'pass');
  A.equal(R.preserve(p,error,100),null);
  A.equal(R.preserve(p,p,1),null);
  const conditional=C.parse(slice(receive+'if (id == 0) {'+send+'}'+reply));
  A.equal(R.workload(conditional),null);
});
test('repair candidates recheck to closure in every broken sample',()=>{
  for (const [key,id] of Object.entries({duplicate:'RL03',pulse:'RL02',cycle:'RL04',pair:'RL01'})){
    const a=R.analyze(fixture(key));
    A.equal(a.result.findings[0].id,id);
    A.equal(a.fix.check.status,'pass');
    A.equal(R.analyze(a.fix.code).fix,null);
  }
});
test('QNX test export uses private fixed-priority channels and a gated delivery prefix',()=>{
  const a=R.analyze(base),c=target.emit(a.p,a.twin.bad);
  A.match(c,/ChannelCreate\(_NTO_CHF_PRIVATE \| _NTO_CHF_FIXED_PRIORITY\)/);
  A.match(c,/ConnectAttach\(0, 0, \*ch, _NTO_SIDE_CHANNEL, 0\)/);
  A.deepEqual(target.deliveryOrder(a.p,a.twin.bad),[0,2]);
  A.match(c,/rl_order\[\] = \{0, 2\}/);
  A.match(c,/rcvid_t id = MsgReceive/);
  A.match(c,/replylab_begin\(\);/);
  A.match(c,/alarm\(5\)/);
  A.deepEqual(target.deliveryOrder(C.parse(fixture('cycle')),[0,1,0]),[]);
});
test('the parser rejects uncontrolled C instead of skipping it',()=>{
  for (const bad of ['sleep(5);','do {} while(1);','if (id == 0) return;','goto fail;','int a = 0;',
    'rcvid_t x=x;','rcvid_t x=y;','rcvid_t a=0; rcvid_t a=0;','continue;','break;',
    'for(int j=0;j<33;j++){}','MsgReply(id,EOK,NULL,0);','MsgSend(z_co,NULL,0,NULL,0);',
    'MsgSend(q_co,"a",4,NULL,0);','MsgSendPulse(q_co,4,_PULSE_CODE_MINAVAIL,1);',
    'rcvid_t id=MsgReceive(q_ch,&m,1,NULL);','rcvid_t id=MsgReceive(q_ch,&m,sizeof m,NULL);if(id>0){TASK(b){}}',
    '#include "other.h"','/* open','&','return 1;']) {
    A.throws(()=>C.parse(slice(bad)),C.InputError,bad);
  }
  A.throws(()=>C.parse(slice('return;').repeat(4000)),C.InputError);
  A.throws(()=>C.parse(''),C.InputError);
});
