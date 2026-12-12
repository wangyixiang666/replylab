'use strict';
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const inline = x => JSON.stringify(x).replace(/</g, '\\u003c');
const asset = (name,type) => 'data:'+type+';base64,'+
  fs.readFileSync(path.resolve(__dirname,'../ui/parts',name)).toString('base64');
function build(file = null) {
  const slots=require('./slots');
  const recording=read('evidence/qnx/slots.txt');
  const serial='evidence/qnx/serial.txt';
  let target=null;
  if(fs.existsSync(path.resolve(__dirname,'..',serial))) {
    const {pair,study,comparison}=require('./serial').parseSerial(read(serial));
    // Keep the single-server view separate from the driver. Including sender
    // names there would give a misleading answer to "Which sensor was first?".
    const server=log=>log.trimEnd().split('\n').filter(l=>l.startsWith('RLP1 ')||l==='RL watchdog expired').join('\n')+'\n';
    const threads=require('../src/verify').pidinThreads(pair.threads,comparison.before.pid);
    const receiver=require('../src/audit').audit(pair.before).rows[0].receive.thread;
    if(threads.length!==5 || comparison.before.sampledReplyThreads!==2 ||
       !threads.some(row=>row.tid===receiver && row.state==='DEAD') ||
       threads.some(row=>row.state==='REPLY' && row.blocked!==comparison.before.pid))
      throw Error('The target lesson requires the recorded pidin sample with two clients and a finished receiver.');
    const transcript=read(serial);
    target={study,captures:{before:server(pair.before),after:server(pair.after)},
      lesson:{comparison,threads,receiver,transcript}};
  }
  const samples = [
    ['pair', 'Sensor pairing'], ['cycle', 'Nested callback'], ['pulse', 'Pulse handling'],
    ['duplicate', 'Stale alias'], ['workers', 'Shared workers']
  ].map(([key, label]) => ({ key, label, file: key + '.c', src: read('examples/' + key + '.c') }));
  if (file) samples.unshift({ key: 'input', label: file.name, file: file.name, src: file.src, limit: file.limit });
  const scripts = [
    'globalThis.RSArtwork='+inline(Object.fromEntries(['camera','lidar','timer','chip'].map(name=>
      [name,asset(name+'.webp','image/webp')])))+';',
    'globalThis.RSSamples=' + inline(samples) + ';',
    'globalThis.RSCaptures=' + inline({before:read('evidence/before.rlp'),after:read('evidence/after.rlp')}) + ';',
    'globalThis.RSStudy=' + inline(require('./order-study').checkReport(JSON.parse(read('evidence/order-study.json')))) + ';',
    'globalThis.RSGuest=' + inline(target) + ';',
    'globalThis.RSSlots=' + inline({...slots.verify(recording),files:slots.kitFiles(),recording}) + ';',
    'globalThis.RSNative=' + inline({ header: read('native/replylab.h'), capture: read('native/capture.h'), probe: read('native/replylab_probe.h'), license:read('LICENSE') }) + ';',
    'globalThis.RSStudyKit=' + inline(require('./order-study').kitFiles()) + ';',
    ...['src/parser.js','src/checker.js','src/repair.js','src/target.js','src/audit.js','src/align.js','src/verify.js','ui/kit.js','ui/flow.js','ui/app.js'].map(read)
  ];
  const design='/* '+read('ui/parts/OFL.txt')+' */\n'+
    '@font-face{font-family:Manrope;font-weight:200 800;font-display:swap;src:url('+asset('manrope.woff2','font/woff2')+') format("woff2")}\n';
  return read('ui/shell.html').replace('/*STYLE*/', () => design+read('ui/palette.css')+read('ui/style.css'))
    .replace('/*APP*/', () => scripts.join('\n').replace(/<\/script/gi, '<\\/script'));
}
if (require.main === module) {
  fs.writeFileSync(path.resolve(__dirname, '../index.html'), build());
  console.log('Built index.html (offline)');
}
module.exports = build;
