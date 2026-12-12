/* Normalize the two live examples without publishing machine identifiers.
   Run after test/integration.js. Elapsed times belong to a POSIX test double. */
const fs = require('node:fs');
const { audit } = require('../src/audit');
fs.mkdirSync('evidence',{recursive:true});
for (const stage of ['before','after']) {
  const raw = fs.readFileSync('out/pthread/'+stage+'.log','utf8');
  const threads = new Map();
  let origin;
  const rows = raw.trim().split(/\r?\n/).filter(l=>l.startsWith('RLP1 ')||l==='RL watchdog expired').map(line=>{
    if(!line.startsWith('RLP1')) return line;
    const fields = line.split(' ');
    if(!threads.has(fields[3])) threads.set(fields[3],String(threads.size+1));
    if(origin===undefined) origin=BigInt(fields[4]);
    fields[2]='1'; fields[3]=threads.get(fields[3]); fields[4]=String(BigInt(fields[4])-origin);
    return fields.join(' ');
  });
  const text = '# ReplyLab Linux pthread test double. Normalized PID, TIDs, time origin.\n'+rows.join('\n')+'\n';
  const run = audit(text);
  if(run.status !== (stage==='before'?'unknown':'balanced')) throw new Error('Unexpected capture');
  fs.writeFileSync('evidence/'+stage+'.rlp',text);
}
