'use strict';
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const inline = x => JSON.stringify(x).replace(/</g, '\\u003c');
function build(file = null) {
  const samples = [
    ['pair', 'Sensor pairing'], ['cycle', 'Nested callback'], ['pulse', 'Pulse handling'],
    ['duplicate', 'Stale alias'], ['workers', 'Shared workers']
  ].map(([key, label]) => ({ key, label, file: key + '.c', src: read('examples/' + key + '.c') }));
  if (file) samples.unshift({ key: 'input', label: file.name, file: file.name, src: file.src, limit: file.limit });
  const scripts = [
    'globalThis.RSSamples=' + inline(samples) + ';',
    'globalThis.RSCaptures=' + inline({before:read('evidence/before.rlp'),after:read('evidence/after.rlp')}) + ';',
    'globalThis.RSNative=' + inline({ header: read('native/replylab.h'), capture: read('native/capture.h'), probe: read('native/replylab_probe.h') }) + ';',
    ...['src/parser.js','src/checker.js','src/repair.js','src/target.js','src/audit.js','src/align.js','ui/flow.js','ui/app.js'].map(read)
  ];
  return read('ui/shell.html').replace('/*STYLE*/', () => read('ui/style.css'))
    .replace('/*APP*/', () => scripts.join('\n').replace(/<\/script/gi, '<\\/script'));
}
if (require.main === module) {
  fs.writeFileSync(path.resolve(__dirname, '../index.html'), build());
  console.log('Built index.html (offline)');
}
module.exports = build;
