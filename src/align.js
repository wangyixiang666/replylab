/* Project FIFO arrival orders onto one server's observable call stream.
   Preserve all ties. Kernel receive IDs are opaque and never name a client. */
(function(root,factory) {
  if (typeof module!=='undefined' && module.exports)
    module.exports=factory(require('./checker'),require('./repair'),require('./audit'));
  else root.RSAlign=factory(root.ReplyLab,root.RSRepair,root.RSAudit);
})(globalThis,function(C,R,A) {
  'use strict';
  function align(p,text) {
    const log=A.audit(text);
    const unknown=message=>({status:'unknown',message,matches:[]});
    if (!log.started || log.problems.length || log.errors || !log.rows.length)
      return unknown('Use a log starting at BEGIN, with at least one delivery, uninterrupted records and no call errors.');
    const records=log.rows.flatMap(r=>r.settle?[r.receive,r.settle]:[r.receive]).sort((a,b)=>a.sequence-b.sequence);
    if (records.some(r=>r.thread!==records[0].thread || r.file!==records[0].file))
      return unknown('Matching requires a single receiving thread and one instrumented source file.');
    const orders=R.orders(p);
    if (!orders) return unknown('Choose one channel with one server and two to six producers that each send once.');
    const matches=[];
    for (const [index,row] of orders.rows.entries()) {
      const {trace}=C.replay(p,row.schedule);
      const ids=new Map();
      let cursor=0, mismatch=false, ranOut=false;
      for (const {event:e} of trace) {
        if (!e || !(e.delivery || e.op==='reply' || e.op==='error')) continue;
        // An invalid settlement cannot produce a successful probe record.
        if (!e.delivery && e.client===undefined) break;
        const rec=records[cursor];
        if (!rec) { ranOut=true;break; }
        const d=e.delivery;
        const kind=d ? d.token?'RECV':'PULSE' : e.op.toUpperCase();
        if (rec.op!==kind || rec.line!==(d?d.line:e.line)) {mismatch=true;break;}
        if (d) {
          if (d.token) ids.set(d.token,rec.id);
        } else if (ids.get(e.token)!==rec.id) {mismatch=true;break;}
        cursor++;
      }
      if (mismatch || !cursor || (ranOut && log.complete)) continue;
      // An early fault has no model suffix. Never treat that as a full match.
      if (cursor<records.length && row.id==='ok') continue;
      const extent=ranOut || !log.complete || cursor<records.length || row.id!=='ok' ? 'prefix':'full';
      matches.push({index,order:row.order.map(a=>p.tasks[a].name),matched:cursor,extent,outcome:row.id});
    }
    const status=!matches.length?'mismatch':matches.some(m=>m.extent==='prefix')?'prefix':'compatible';
    const message=status==='mismatch'?'No matching order. Check the slice, source line numbers and recording boundaries.':
      status==='prefix'?'Only a prefix is comparable. Replay ends at the first modeled fault or completion. The log alone cannot prove a hang.':
      matches.length>1?'The log records receive IDs without sender names. These orders produce the same recorded calls.':
      'One order fits the recorded calls under the selected model assumptions.';
    return {status,message,events:records.length,tested:orders.rows.length,matches};
  }
  return {align};
});
