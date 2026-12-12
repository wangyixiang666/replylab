/* Check only what is observable in one capture. Never turn a truncated
   trace into a proof of a permanent hang or of successful execution. */
(function (root,factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.RSAudit = factory();
})(globalThis, function () {
  'use strict';
  function audit(text) {
    if (text.length > 16*1024*1024) throw new Error('Split the capture into sessions under 16 MiB.');
    const live = new Map(), rows = [], problems = [];
    const seenKinds = new Set(['BEGIN','END','RECV','PULSE','REPLY','ERROR','RECV_ERR','REPLY_ERR','ERROR_ERR']);
    let first, last, pid, ns, pulses=0, received=0, settled=0, errors=0, previous=0;
    function warn(line, reason) { problems.push({line, reason}); }
    const lines = text.replace(/^\uFEFF/,'').split(/\r?\n/);
    for (const [i,line] of lines.entries()) {
      if (!line.startsWith('RLP1')) continue;
      const match = /^RLP1 (\d{1,10}) (\d{1,20}) (\d{1,20}) (\d{1,20}) ([A-Z_]+) (-?\d{1,20}) (\d{1,10}) (.{1,1024})$/.exec(line);
      if (!match || !seenKinds.has(match[5])) { warn(i+1,'Malformed event'); continue; }
      const [,seq,process,thread,time,op,raw,location,file] = match;
      const id = String(BigInt(raw));
      const event = { sequence:+seq, thread, ns:time, op, id, file, line:+location, logLine:i+1 };
      if (pid === undefined) pid=process;
      if (pid !== process || (first && op==='BEGIN') || last?.op==='END') throw new Error('Select a single process and one BEGIN/END session.');
      if (+seq!==previous+1) warn(i+1,'Gap or duplicate in sequence numbers');
      if (ns !== undefined && BigInt(time)<ns) warn(i+1,'Clock moved backwards');
      ns=BigInt(time);
      previous=+seq;
      first=first || event;
      last=event;
      if (op==='BEGIN'||op==='END') {
        if(id!=='0') warn(i+1,'Invalid boundary event');
        continue;
      }
      if (op==='PULSE') {
        if (id!=='0') warn(i+1,'Nonzero pulse ID');
        pulses++;
        rows.push({ receive:event, status:'pulse' });
      } else if (op==='RECV') {
        if (BigInt(id)<=0n || BigInt(id)>0x7fffffffffffffffn) {warn(i+1,'Invalid receive ID');continue;}
        if (live.has(id)) {
          warn(i+1,'ID reused before recorded settlement');
          live.get(id).status='uncertain';
        }
        const row={receive:event,status:'open'};
        rows.push(row);live.set(id,row);received++;
      } else if (op.endsWith('_ERR')) {
        errors++;
        rows.push({receive:event,status:'call error'});
      } else {
        const row=live.get(id);
        if (!row) {
          warn(i+1,'Settlement without a matching receive');
          rows.push({receive:event,status:'unmatched'});
        } else {
          row.settle=event;
          row.status=op==='ERROR'?'error':'reply';
          row.elapsedNs=String(BigInt(event.ns)-BigInt(row.receive.ns));
          settled++;
          live.delete(id);
        }
      }
    }
    if (!first) throw new Error('No ReplyLab RLP1 records found.');
    const bounded = first.op==='BEGIN' && last.op==='END';
    const complete = bounded && !problems.length;
    const status = !complete ? 'unknown' : errors || live.size ? 'review' : 'balanced';
    return {status, complete, bounded, started:first.op==='BEGIN', pid, received, settled, pulses, errors, open:live.size, problems, rows};
  }
  return { audit };
});
