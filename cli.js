#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const C = require('./src/checker');
const R = require('./src/repair');
const T = require('./src/target');
const build = require('./scripts/build');
const json = obj => JSON.stringify(obj, null, 2) + '\n';
const hash = src => crypto.createHash('sha256').update(src).digest('hex');
const usage = [
  'ReplyLab | QNX 8.0 protocol checker',
  '',
  'node cli.js check SLICE.c [--limit N] [--json] [--out NEW_DIR]',
  'node cli.js replay TRACE.json',
  'node cli.js audit CAPTURE.log [--json]',
  'node cli.js align SLICE.c CAPTURE.log [--json]',
  'node cli.js compare BEFORE.c AFTER.c [--limit N]',
  '',
  'check emits a verdict. --out creates an offline report, SARIF, replay',
  'input and native QNX test(s). Only existing, empty output folders are reused.',
  'Exit codes: 0 pass, 1 protocol finding, 2 invalid input, 3 incomplete.'
].join('\n');
function sarif(file, p, r) {
  const uri = file.split(/[\\/]/).map(encodeURIComponent).join('/');
  const place = line => ({ artifactLocation: { uri }, region: { startLine: line } });
  const results = r.findings.map(f => {
    const replay = C.replay(p,f.schedule);
    const locations = replay.trace.slice(1).map(({event:e}, i) => ({ location: {
      physicalLocation: place(e.line),
      message: { text: p.tasks[e.actor].name + ' calls ' + e.api }
    }, executionOrder: i+1 }));
    return { ruleId: f.id, level:'error', message:{ text:f.message },
      locations:[{ physicalLocation:place(f.line) }], codeFlows:[{ threadFlows:[{ locations }] }] };
  });
  if (!r.complete) results.push({ ruleId:'LIMIT',level:'warning',message:{text:'Search incomplete. Increase the state limit.'},locations:[{physicalLocation:place(1)}] });
  const rules = Object.entries({...C.rules, LIMIT:'Search incomplete'}).map(([id,text])=>({id,shortDescription:{text}}));
  return { $schema:'https://json.schemastore.org/sarif-2.1.0.json',version:'2.1.0',
    runs:[{tool:{driver:{name:'ReplyLab',version:'1.0.0',rules}},results}] };
}
function writeReport(input, dir, analysis) {
  const { p, result:r, twin, fix, orders } = analysis;
  const name = path.basename(input);
  const schedule = twin?.bad ?? r.findings[0]?.schedule ?? r.success?.schedule ?? [];
  const witness = C.replay(p,schedule);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error('Choose a new or empty output directory.');
  fs.mkdirSync(dir,{recursive:true});
  const write = (f,content) => fs.writeFileSync(path.join(dir,f),content,{flag:'wx'});
  const manifest = {source:name,sha256:hash(p.src),result:r,contrast:twin,orders,repair:fix};
  write('analysis.json',json(manifest));
  write('results.sarif',json(sarif(path.relative(process.cwd(),input),p,r)));
  write('trace.json',json({format:'replylab/1',source:p.src,sha256:hash(p.src),schedule,...witness}));
  write('index.html',build({name,src:p.src,limit:r.limit}));
  const order = T.deliveryOrder(p,schedule);
  write('before.c',T.emit(p,schedule));
  if (fix) {
    write('patched.slice.c',fix.code);
    write('after.c',T.emit(C.parse(fix.code),null,order));
  }
}
function verify(trace) {
  if (trace.format !== 'replylab/1' || !Array.isArray(trace.schedule) || !Array.isArray(trace.trace)) throw new Error('Invalid replay format.');
  if (trace.sha256 && hash(trace.source) !== trace.sha256) throw new Error('Source checksum mismatch.');
  const p = C.parse(trace.source);
  const replay = C.replay(p,trace.schedule);
  if (!require('node:util').isDeepStrictEqual(replay.trace,trace.trace) ||
      !require('node:util').isDeepStrictEqual(replay.outcome,trace.outcome)) throw new Error('Replay diverged from the exported trace.');
  for (const [i,f] of replay.trace.entries()) if(f.event) {
    const e = f.event;
    console.log(i, p.tasks[e.actor].name, e.api, 'L'+e.line, '|', f.state.t.map(t=>t.mode.toUpperCase()).join(' '));
  }
  if(!replay.outcome) { console.log('Incomplete trace');return 3; }
  console.log('Replay verified:',replay.outcome.id, replay.outcome.message || '');
  return 0;
}
function main(argv) {
  if (!argv.length || argv.includes('--help')) { console.log(usage);return 0; }
  const [cmd,input,...args]=argv;
  if (!input || !['check','compare','replay','audit','align'].includes(cmd)) throw new Error(usage);
  const data = fs.readFileSync(input,'utf8');
  if (cmd==='align') {
    if (!args[0] || args[0].startsWith('--') || args.length>2 || (args[1] && args[1]!=='--json')) throw new Error(usage);
    const r=require('./src/align').align(C.parse(data),fs.readFileSync(args[0],'utf8'));
    if (args[1]) console.log(json(r));
    else {
      console.log(r.status.toUpperCase(),r.message);
      for (const m of r.matches) console.log(' ',m.order.join(' → '),'|',m.matched+'/'+r.events,'events',m.extent,'| model:',m.outcome);
    }
    return r.status==='unknown' || r.status==='prefix' ? 3 : r.matches.length ? 0 : 1;
  }
  if (cmd==='audit') {
    const info=require('./src/audit').audit(data);
    if(args.includes('--json')) console.log(json(info));
    else {
      console.log(info.status.toUpperCase(),info.received+' requests, '+info.settled+' settled, '+info.pulses+' pulses, '+info.open+' open, '+info.errors+' call errors');
      if (!info.complete) console.log('  Capture incomplete or inconsistent. Open IDs alone do not prove a hang.');
      for (const problem of info.problems) console.log('  log:'+problem.line, problem.reason);
      for (const row of info.rows.filter(r=>!r.settle && r.status!=='pulse')) console.log('  '+row.receive.file+':'+row.receive.line, row.status, 'value '+row.receive.id);
    }
    return info.status==='balanced'?0:info.status==='unknown'?3:1;
  }
  if (cmd==='replay') return verify(JSON.parse(data));
  const target = cmd==='compare' ? args.shift() : undefined;
  let limit, out, machine=false;
  while(args.length) {
    const arg = args.shift();
    if(arg==='--json') machine = true;
    else if(arg==='--limit') limit = Number(args.shift());
    else if(arg==='--out' && args[0] && cmd==='check') out=args.shift();
    else throw new Error('Unknown or incomplete flag '+arg);
  }
  if (cmd==='compare') {
    if(!target) throw new Error('Pass two C files.');
    const p = C.parse(data), q = C.parse(fs.readFileSync(target,'utf8'));
    const before = C.explore(p,{limit}), after = C.explore(q,{limit});
    if (!before.complete || !after.complete) {console.log('Incomplete comparison');return 3;}
    const evidence = R.preserve(p,q,before.limit);
    const accepted = !!evidence && after.status==='pass';
    console.log(json({ accepted, before, after, evidence }));
    return accepted ? 0 : 1;
  }
  const analysis = R.analyze(data,{limit});
  const { p,result:r,fix,orders,twin }=analysis;
  if(out) writeReport(input,out,analysis);
  if(machine) console.log(json({source:path.basename(input),sha256:hash(p.src),result:r,contrast:twin,orders,repair:fix}));
  else {
    console.log(r.status.toUpperCase()+'  '+input+'  '+r.states+' states, '+r.edges+' edges');
    console.log('  '+r.passed+' successful schedules, '+r.failed+' failing prefixes'+(r.complete?'':' (partial search)'));
    if(orders?.condition) console.log('  '+orders.condition);
    if(twin) console.log('  Swap steps '+(twin.index+1)+' and '+(twin.index+2)+' to flip a passing trace.');
    for(const f of r.findings) {
      console.log('  '+input+':'+f.line+'  '+f.id+'  '+f.message);
      console.log('    '+f.schedule.map(i=>p.tasks[i].name).join(' -> '));
    }
    if(fix)console.log('  Candidate: '+fix.title+' | '+fix.check.passed+' pass, '+fix.evidence.retained+' preserved.');
    if(out) console.log('  Evidence: '+path.resolve(out));
  }
  return r.status==='fail' ? 1 : r.complete ? 0 : 3;
}
if (require.main === module) {
  try { process.exitCode=main(process.argv.slice(2)); }
  catch(e) {
    console.error((e.line?'Line '+e.line+' | ':'')+e.message);
    process.exitCode=2;
  }
}
module.exports={ main,sarif,verify };
