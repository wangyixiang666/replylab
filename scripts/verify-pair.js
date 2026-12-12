#!/usr/bin/env node
'use strict';
// This contract belongs to the CLI's examples/pair.c experiment only.
const fs = require('node:fs');
const path = require('node:path');
const { verifyPair, verifyRun } = require('../src/verify');

function main(args) {
  const usage = 'Usage: node scripts/verify-pair.js CAPTURE_DIR [--json]';
  const [dir, flag] = args;
  if (dir === '--help') { console.log(usage); return 0; }
  const json = flag === '--json';
  let input;
  try {
    if (!dir || dir.startsWith('--') || args.length > 2 || (flag && !json)) throw new Error(usage);
    const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
    input = { uname: read('uname.txt'), status: read('status.txt'),
      before: read('before.rlp'), after: read('after.rlp'),
      threads: fs.existsSync(path.join(dir, 'before.threads')) ? read('before.threads') : undefined };
    const result = verifyPair(input);
    if (json) console.log(JSON.stringify({ consistent: true, ...result }, null, 2));
    else {
      console.log('CONSISTENT | reported', result.target, '|', result.order.join(' -> '));
      console.log('Before | exit 124, watchdog, audit unknown, 2 open requests, model prefix 2/3');
      console.log('After  | exit 0, balanced, 2 replies, both clients returned 0, all tasks finished, full match 5/5');
      const n = result.before.sampledReplyThreads;
      if (n !== null) console.log('Optional pidin snapshot |', n, 'REPLY thread(s) for PID', result.before.pid);
      console.log(result.scope);
    }
    return 0;
  } catch (err) {
    if (json) console.log(JSON.stringify({ consistent: false, error: err.message }));
    else console.error(err.message);
    return input ? 1 : 2;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { verifyPair, verifyRun };
