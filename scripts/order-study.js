#!/usr/bin/env node
'use strict';
/* Compile the original and repaired sensor pairing fixture with each possible
   arrival gate. Compare observed IPC calls against real model traces. */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { createHash } = require('node:crypto');
const { parse } = require('../src/checker');
const R = require('../src/repair');
const { emit } = require('../src/target');
const { verifyRun, readRecords, checkPlatform, host } = require('../src/verify');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const sha = s => createHash('sha256').update(s).digest('hex');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function cases() {
  const sample = R.analyze(read(path.join(__dirname,'../examples/pair.c')));
  const fixed = parse(sample.fix.code);
  const after = R.orders(fixed).rows;
  return sample.orders.rows.flatMap((row,i) => ['before','after'].map(stage => {
    const p = stage === 'before' ? sample.p : fixed;
    const order = row.order.map(a=>p.tasks[a].name);
    const model = stage === 'before' ? row : after[i];
    check(model.order.join() === row.order.join(), 'Producer ordering changed across the edit.');
    return { name:(i+1)+'-'+stage, stage, order, prediction:model.id, source:emit(p,null,row.order) };
  }));
}

function kitFiles(plan = cases()) {
  const commands = plan.map(run=>'qcc -Vgcc_ntox86_64 -std=gnu11 -o '+run.name+' '+run.name+'.c');
  return {
    'build.sh': '#!/bin/sh\nset -eu\n'+commands.join('\n')+'\n',
    'build.cmd': '@echo off\r\n'+commands.map(line=>line+' || exit /b 1').join('\r\n')+'\r\n',
    'run-study.sh': read(path.join(__dirname,'run-study.sh')),
    'orders.txt': plan.map(r=>[r.name,r.order.join(' -> '),r.prediction,sha(r.source)].join('\t')).join('\n')+'\n'
  };
}

function prepare(dir) {
  const plan = cases();
  fs.mkdirSync(dir, { recursive:true });
  check(!fs.readdirSync(dir).length, 'Choose a new or empty experiment directory.');
  const write = (name, text) => fs.writeFileSync(path.join(dir,name),text,{flag:'wx'});
  for (const run of plan) write(run.name+'.c',run.source);
  for (const [name,text] of Object.entries(kitFiles(plan))) write(name,text);
  return plan;
}

function exerciseHost(dir) {
  const plan = prepare(dir);
  fs.mkdirSync(path.join(dir,'test-double','sys'),{recursive:true});
  fs.copyFileSync(path.join(__dirname,'../test/posix/sys/neutrino.h'),path.join(dir,'test-double/sys/neutrino.h'));
  const commands = plan.map(r=>'gcc -DREPLYLAB_LINUX_TEST -Itest-double -std=gnu11 -O2 -pthread -Wall -Wextra -Werror -Wno-unused-function -o '+r.name+' '+r.name+'.c');
  const shell = ['set -eu','export TMPDIR="$PWD"',...commands,'sh run-study.sh --test-double'].join('\n');
  const options = {cwd:dir,encoding:'utf8',timeout:90000};
  const result = process.platform === 'win32'
    ? cp.spawnSync('wsl.exe',['-d','Ubuntu-22.04','--exec','sh','-c',shell],options)
    : cp.spawnSync('sh',['-c',shell],options);
  check(result.status===0,result.error?.message || result.stderr?.replace(/\0/g,'') || 'Host build or run failed.');
}

function compare(plan,platform,records) {
  checkPlatform(platform);
  check(Array.isArray(records) && records.length===12 && plan.length===12,'Expected twelve separate records.');
  for(const [index,run] of plan.entries()) {
    const row=records[index];
    check(row.name===run.name && row.sourceHash===sha(run.source),run.name+': unexpected source or row order.');
    check(Array.isArray(row.order) && row.order.length===run.order.length &&
      row.order.every((actor,i)=>actor===run.order[i]) && row.prediction===run.prediction,run.name+': stale prediction.');
    check(row.pid===String(index+1),run.name+': bad normalized process number.');
    const seen=verifyRun(run.stage,row.pid,row.log,run.order);
    check(seen.exit===row.exit,run.name+': observed exit disagrees with the capture.');
  }
  return {format:'replylab/order-study/1',platform,records};
}

function checkReport(report) {
  check(report.format==='replylab/order-study/1','Unknown study format.');
  return compare(cases(),report.platform,report.records);
}

function collect(dir) {
  const plan = cases();
  const reference = plan.map(run => {
    const src = read(path.join(dir,run.name+'.c'));
    check(src===run.source,run.name+': generated source differs from current fixture.');
    return {...run, sourceHash:sha(src)};
  });
  const report = readRecords(reference, name => read(path.join(dir,'records',name)));
  return compare(plan,report.platform,report.records);
}

function print(report) {
  console.log(report.platform);
  for (let n=0;n<report.records.length;n+=2) {
    const [a,b]=report.records.slice(n,n+2);
    console.log(a.order.join(' -> ').padEnd(30),a.prediction.padEnd(5),'| original exit',a.exit,'| repaired exit',b.exit);
  }
  console.log('12/12 captures consistent. This checks the records, not platform or binary provenance.');
}

function main(args) {
  const [op,input]=args;
  if(args.length!==2 || !['prepare','host','collect','verify'].includes(op))
    throw new Error('Usage: node scripts/order-study.js prepare|host|collect DIR  or  verify REPORT.json');
  if(op==='prepare') {prepare(input);console.log('Wrote 12 C programs, order list and build/run scripts.');return;}
  if(op==='verify') {print(checkReport(JSON.parse(read(input))));return;}
  if(op==='host') exerciseHost(input);
  const study=collect(input);
  if(op==='host') check(study.platform===host,'Unexpected test platform.');
  fs.writeFileSync(path.join(input,'study.json'),JSON.stringify(study,null,2)+'\n',{flag:'wx'});
  print(study);
}
if(require.main===module) {
  try {main(process.argv.slice(2));}
  catch(e) {console.error(e.message);process.exitCode=1;}
}
module.exports={cases,prepare,collect,checkReport,kitFiles};
