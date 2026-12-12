#!/usr/bin/env node
'use strict';
// Standalone QNX example. Only the receiver and worker include the probe.
const fs=require('node:fs');
const path=require('node:path');
const {audit}=require('../src/audit');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const stages=['before','after'];
const check=(ok,message)=>{ if(!ok) throw Error(message); };

function kitFiles() {
  const source=['client.c','server.c','worker.c','service.h','exercise.sh','README.txt'];
  const files=Object.fromEntries(source.map(name=>[name,read('native/slots/'+name)]));
  files['replylab_probe.h']=read('native/replylab_probe.h');
  files.LICENSE=read('LICENSE');
  const cmd=['-o slot-client client.c','-DDROP_BUSY -o slot-before server.c worker.c',
    '-o slot-after server.c worker.c'].map(line=>'qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -Werror '+line);
  files['build.sh']='#!/bin/sh\nset -eu\n'+cmd.join('\n')+'\n';
  files['build.cmd']='@echo off\r\n'+cmd.map(l=>l+' || exit /b 1').join('\r\n')+'\r\n';
  const base=read('native/serial.build').split('[perms=0555] before=')[0];
  check(base.endsWith('[perms=0555] exercise.sh=./exercise.sh\n'),'Unexpected boot recipe.');
  files['slots.build']=base+['client',...stages].map(n=>'[perms=0555] slot-'+n+'=./slot-'+n+'\n').join('');
  return files;
}

function verify(text) {
  check(typeof text==='string' && text.length<=1024*1024,'Expected a serial recording under 1 MiB.');
  const lines=text.replace(/\r+\n/g,'\n').split('\n');
  let at=lines.indexOf('SLOT-BEGIN');
  check(at>=0 && lines.lastIndexOf('SLOT-BEGIN')===at && lines.indexOf('SLOT-END')===lines.lastIndexOf('SLOT-END'),
    'Expected one session.');
  const platform=lines.slice(at+1,at+4).join(' ');
  at+=4;
  check(/^QNX 8\.0(\.\d+)* x86_64$/.test(platform),'Expected a QNX 8 x86-64 guest.');
  const server=read('native/slots/server.c').split('\n');
  const worker=read('native/slots/worker.c').split('\n');
  const runs={};
  for(const stage of stages){
    const fixed=stage==='after', result=fixed?'EBUSY':'ESRCH', exit=fixed?0:1;
    check(lines[at++]==='SLOT-CASE '+stage+' '+exit,'Unexpected exit or stage.');
    const actors=/^SERVER ([1-9]\d*) CLIENT ([1-9]\d*)$/.exec(lines[at++]);
    check(actors && actors[1]!==actors[2],'Expected two distinct processes.');
    const output=lines.slice(at,at+2).join('\n');
    check(lines[at++]==='CLAIM accepted' && lines[at++]==='DUPLICATE '+result,'Unexpected client outcome.');
    check(lines[at++]==='SLOT-PROBE','Missing probe data.');
    const start=at;
    while(at<lines.length&&lines[at].startsWith('RLP1 '))at++;
    const log=lines.slice(start,at).join('\n')+'\n';
    check(lines[at++]==='SLOT-ENDCASE','Unexpected output in the probe.');
    const a=audit(log), [first,second]=a.rows;
    check(a.pid===actors[1] && a.complete && a.received===2 && a.rows.length===2 && !a.errors &&
      a.status===(fixed?'balanced':'review') && first.status==='reply' && second.status===(fixed?'error':'open') &&
      a.open===(fixed?0:1),'Unexpected request accounting.');
    for(const {receive,settle} of a.rows){
      check(receive.thread===first.receive.thread && receive.file==='server.c' &&
        server[receive.line-1]?.includes('MsgReceive('),
        'Expected a single receiver in server.c.');
      if(settle){
        check(receive.thread!==settle.thread && settle.file==='worker.c','Missing worker handoff.');
        check(worker[settle.line-1]?.includes(settle.op==='ERROR'?'MsgError(':'MsgReply('),
          'Unexpected call site in worker.c.');
      }
    }
    check(first.settle.sequence<second.receive.sequence,'Second claim preceded the first reply.');
    runs[stage]={server:actors[1],client:actors[2],result,exit,log,output};
  }
  check(lines[at]==='SLOT-END','Missing session end.');
  return {platform,runs};
}

if(require.main===module) {
  try{
    const [action,dir,...extra]=process.argv.slice(2);
    check(dir&&!extra.length&&['prepare','verify'].includes(action),
      'Usage: node scripts/slots.js prepare NEW_DIR | verify SERIAL_FILE');
    if(action==='prepare'){
      const files=kitFiles();
      fs.mkdirSync(dir);
      for(const [name,data] of Object.entries(files))fs.writeFileSync(path.join(dir,name),data,{flag:'wx'});
      console.log('Prepared the frame slot example in',dir);
    }else{
      const {platform,runs}=verify(fs.readFileSync(dir,'utf8'));
      console.log(platform,'| separate client and server processes');
      for(const stage of stages){
        const r=runs[stage], a=audit(r.log);
        console.log(stage,'|',r.result,'|',a.settled,'settled,',a.open,'open |',a.status);
      }
      console.log('Checked the recorded calls and client outcomes. The recording cannot authenticate the guest.');
    }
  }catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={kitFiles,verify};
