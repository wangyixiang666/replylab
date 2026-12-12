#!/usr/bin/env node
'use strict';
// Read a marked serial capture from one isolated VM. Treat it as data.
// A consistent log describes a run but cannot authenticate the VM or binary.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { cases, checkReport } = require('./order-study');
const { verifyPair, readRecords } = require('../src/verify');
const { analyze } = require('../src/repair');
const { parse } = require('../src/checker');
const { deliveryOrder, emit } = require('../src/target');
const hash = data => createHash('sha256').update(data).digest('hex');
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

function check(ok, message) {
  if (!ok) throw Error(message);
}

function programs() {
  const src = read(path.join(__dirname,'../examples/pair.c'));
  const { p, twin, fix } = analyze(src);
  const order = deliveryOrder(p, twin.bad);
  const pair = [
    { name:'before', source:emit(p, twin.bad) },
    { name:'after', source:emit(parse(fix.code), null, order) }
  ];
  return [...pair, ...cases()].map(r => ({ ...r, sourceHash:hash(r.source) }));
}

// Create only the project-owned inputs. mkifs gets system files from the
// developer's own SDP, and the resulting private image stays outside git.
function prepare(dir) {
  const plan=programs();
  fs.mkdirSync(dir);
  const write=(name,value)=>fs.writeFileSync(path.join(dir,name),value,{flag:'wx'});
  const build=[];
  for(const {name,source} of plan){
    write(name+'.c',source);
    build.push('qcc -Vgcc_ntox86_64 -std=gnu11 -o '+name+' '+name+'.c');
  }
  for(const name of ['serial.build','exercise.sh']){
    write(name,read(path.join(__dirname,'../native',name)));
  }
  build.push('mkifs -v serial.build replay.ifs');
  write('build.sh','#!/bin/sh\nset -eu\n'+build.join('\n')+'\n');
  write('build.cmd','@echo off\r\n'+build.map(line=>line+' || exit /b 1').join('\r\n')+'\r\n');
  write('source-sha256.txt',plan.map(p=>p.sourceHash+'  '+p.name+'.c\n').join(''));
  console.log('Prepared',plan.length,'C sources and the boot recipe in',dir);
}

function parseSerial(input) {
  check(typeof input==='string' && input.length<=1024*1024,'Expected a serial log under 1 MiB.');
  const lines=input.replace(/\r+\n/g,'\n').split('\n');
  const start=lines.indexOf('RL-SERIAL-BEGIN'), end=lines.indexOf('RL-SERIAL-END');
  check(start>=0 && end>start && lines.lastIndexOf('RL-SERIAL-BEGIN')===start &&
    lines.lastIndexOf('RL-SERIAL-END')===end,'Expected a single complete serial capture.');
  let at=start+1;
  const platform=/^RL-PLATFORM (QNX (8\.0(?:\.\d+)*) [A-Za-z0-9_.-]+ x86_64)$/.exec(lines[at++]);
  check(platform,'Expected the four uname fields for a QNX 8.0 x86-64 guest.');
  const plan=programs(), files={'platform.txt':'QNX '+platform[2]+' x86_64','status.txt':''};
  const pair={uname:platform[1],status:''};
  for(const [i,{name}] of plan.entries()){
    check(lines[at++]==='RL-START '+name,'Missing or out-of-order run '+name+'.');
    const first=at;
    while(at<end && !lines[at].startsWith('RL-EXIT '))at++;
    const log=lines.slice(first,at).join('\n')+'\n';
    const status=/^RL-EXIT ([\w-]+) ([1-9]\d*) (\d+)$/.exec(lines[at++]);
    check(status && status[1]===name,'Missing or mismatched exit for '+name+'.');
    const exit=name+' '+status[2]+' '+status[3]+'\n';
    if(i<2) {
      pair.status+=exit;
      pair[name]=log;
    } else {
      files['status.txt']+=exit;
      files[name+'.rlp']=log;
    }
    if(i===0 && lines[at]==='RL-TIDS'){
      const first=++at;
      while(at<end && lines[at]!=='RL-ENDTIDS')at++;
      check(at<end,'Incomplete pidin sample.');
      pair.threads=lines.slice(first,at++).join('\n')+'\n';
    }
  }
  check(at===end,'Unexpected data after the last run.');
  const comparison=verifyPair(pair);
  const study=checkReport(readRecords(plan.slice(2),name=>files[name]));
  return { pair, comparison, study, files, sourceHashes:Object.fromEntries(plan.map(r=>[r.name+'.c', r.sourceHash])) };
}

function verify(input, dir) {
  const result=parseSerial(read(input));
  if(dir){
    fs.mkdirSync(dir);
    const write=(name,value)=>fs.writeFileSync(path.join(dir,name),value,{flag:'wx'});
    fs.mkdirSync(path.join(dir,'pair-run'));
    for(const [key,file] of Object.entries({uname:'uname.txt',status:'status.txt',before:'before.rlp',after:'after.rlp',threads:'before.threads'})){
      if(result.pair[key]) write('pair-run/'+file,result.pair[key]);
    }
    fs.mkdirSync(path.join(dir,'records'));
    for(const [name,data] of Object.entries(result.files))write('records/'+name,data);
    write('study.json',JSON.stringify(result.study,null,2)+'\n');
    write('source-sha256.txt',Object.entries(result.sourceHashes).map(([f,h])=>h+'  '+f+'\n').join(''));
  }
  const {comparison:c,study}=result;
  console.log('Recorded target |',c.target);
  console.log('Pair |',c.before.open,'open before,',c.after.successfulReturns,'successful client returns after');
  if(c.before.sampledReplyThreads!==null)console.log('pidin sample |',c.before.sampledReplyThreads,'threads in REPLY');
  console.log('Six orders |',study.records.filter((r,i)=>i%2===0 && r.exit===0).length,
    'completed before,',study.records.filter((r,i)=>i%2===1 && r.exit===0).length,'after');
  console.log('14/14 captures consistent.',c.scope);
}

if(require.main===module) {
  try {
    const [input,dir,...extra]=process.argv.slice(2);
    check(input && !input.startsWith('-') && !extra.length && (input!=='prepare'||dir),
      'Usage: node scripts/serial.js prepare NEW_DIR | SERIAL.txt [NEW_DIR]');
    if(input==='prepare')prepare(dir);
    else verify(input,dir);
  } catch(e) { console.error(e.message);process.exitCode=1; }
}
module.exports={programs,parseSerial,prepare,verify};
