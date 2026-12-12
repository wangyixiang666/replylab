#!/usr/bin/env node
'use strict';
// This contract belongs to the CLI's examples/pair.c experiment only.
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('../src/checker');
const { analyze } = require('../src/repair');
const { audit } = require('../src/audit');
const { align } = require('../src/align');

const sample = analyze(fs.readFileSync(path.join(__dirname, '../examples/pair.c'), 'utf8'));
const models = { before: sample.p, after: parse(sample.fix.code) };
const order = ['camera', 'timer', 'lidar'];
const scope = 'Checks consistency of the supplied records only. Platform, binary provenance and permanent blocking remain unproven.';
const normalize = text => text.replace(/\r\n/g, '\n').replace(/\n$/, '');

function check(ok, reason) {
  if (!ok) throw new Error(reason);
}

function verifyRun(stage, pid, raw) {
  const fixed = stage === 'after';
  const model = models[stage];
  const log = audit(raw);
  const lines = normalize(raw).split('\n');
  check(log.pid === pid, 'PID disagrees with status.txt.');
  check(log.started && !log.problems.length && !log.errors, 'Invalid session, sequence, timestamp or IPC call.');
  for (const line of lines) {
    if (!line.startsWith('RLP1 ')) continue;
    const [, , , tid, ns] = line.split(' ');
    check(/^[1-9]\d*$/.test(tid) && BigInt(tid) <= 0xffffffffffffffffn && BigInt(ns) <= 0xffffffffffffffffn,
      'Invalid probe thread ID or timestamp.');
  }
  check(log.received === 2 && log.pulses === 1 && log.settled === (fixed ? 2 : 0) &&
    log.status === (fixed ? 'balanced' : 'unknown'), 'Unexpected receives, settlements or capture boundaries.');

  const [camera, tick, lidar] = log.rows;
  const [cam, laser, timer, fusion] = model.tasks.map(t => t.code.find(o => ['send', 'pulse', 'receive'].includes(o.op)).line);
  const ids = [camera.receive.id, lidar.receive.id];
  check(ids.every(id => BigInt(id) > 0n && BigInt(id) <= 9223372036854775807n) &&
    ids[0] !== ids[1] && tick.receive.op === 'PULSE', 'Expected two distinct positive rcvid_t values around a pulse.');
  const alignment = align(model, raw);
  const expected = alignment.matches.find(m => m.order.join() === order.join());
  check(expected && expected.outcome === (fixed ? 'ok' : 'RL01') &&
    expected.extent === (fixed ? 'full' : 'prefix') && expected.matched === (fixed ? 5 : 2),
    'Server records diverge from the pairing model.');

  // The model stops at the reset. Check the third receive and driver records separately.
  const begin = /^RLP1 1 \d+ ([1-9]\d*) \d+ BEGIN 0 0 -$/.exec(lines[0]);
  check(begin && begin[1] !== camera.receive.thread, 'Expected BEGIN from the driver and a separate receiver.');
  check(log.rows.every(r => r.receive.file === 'slice.c' && r.receive.line === fusion),
    'Wrong receive location.');
  const last = lines.at(-1);
  check(fixed ? /^RLP1 7 \d+ \d+ \d+ END 0 0 -$/.test(last) && last.split(' ')[3] === begin[1]
    : last === 'RL watchdog expired', 'Wrong final marker or driver thread.');

  const connection = /^RL 0 \d+ send ([1-9]\d*)$/.exec(lines[1])?.[1];
  check(connection && Number(connection) <= 2147483647, 'Expected the camera to enter first.');
  function at(record) {
    const line = lines.indexOf(record);
    check(line >= 0, 'Missing driver record "' + record + '".');
    return line + 1; // audit() also uses one-based log lines.
  }
  function sequence(...positions) {
    check(positions.every((n, i) => !i || positions[i - 1] < n), 'Driver and probe events are out of order.');
  }
  const pulse = at('RL 2 ' + timer + ' pulse ' + connection);
  sequence(at('RL 0 ' + cam + ' send ' + connection), camera.receive.logLine,
    pulse, tick.receive.logLine, at('RL 1 ' + laser + ' send ' + connection), lidar.receive.logLine);
  sequence(pulse, at('RL 2 0 done 0'));
  const finished = at('RL 3 0 done 0');
  if (fixed) {
    sequence(lidar.receive.logLine, camera.settle.logLine, lidar.settle.logLine, finished);
    // The probe holds stderr's lock across each reply. Other threads may finish in either order.
    sequence(camera.settle.logLine, at('RL 0 ' + cam + ' return 0'), at('RL 0 0 done 0'));
    sequence(lidar.settle.logLine, at('RL 1 ' + laser + ' return 0'), at('RL 1 0 done 0'));
  } else sequence(lidar.receive.logLine, finished);
  check(lines.length === (fixed ? 16 : 10), 'Unexpected extra output or duplicate records.');
  return { pid, exit: fixed ? 0 : 124, audit: log.status, open: log.open, settled: log.settled,
    successfulReturns: fixed ? 2 : 0, finishedTasks: fixed ? 4 : 2,
    pulses: log.pulses, alignment: expected.extent, matched: expected.matched, events: alignment.events };
}

function verifyPair({ uname, status, before, after, threads }) {
  const target = normalize(uname);
  check(/^QNX 8\.0(?:\.\d+)* \S+ x86_64$/.test(target), 'Expected QNX 8.0 and processor x86_64 in uname.txt.');
  const exits = /^before ([1-9]\d*) 124\nafter ([1-9]\d*) 0$/.exec(normalize(status));
  check(exits, 'Expected both PIDs and exit codes 124 (before) and 0 (after) in status.txt.');
  const result = { target, order, scope };
  for (const [stage, pid, text] of [['before', exits[1], before], ['after', exits[2], after]]) {
    try { result[stage] = verifyRun(stage, pid, text); }
    catch (err) { throw new Error(stage + '.rlp: ' + err.message); }
  }
  // pidin availability, permissions and the sampling instant vary across target images.
  const tids = new Set();
  for (const line of (threads || '').split(/\r?\n/)) {
    const [pid, tid, ...fields] = line.trim().split(/\s+/);
    if (pid === exits[1] && /^\d+$/.test(tid) && fields.includes('REPLY')) tids.add(tid);
  }
  result.before.sampledReplyThreads = threads?.trim() ? tids.size : null;
  return result;
}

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
      console.log('CONSISTENT | reported', result.target, '|', order.join(' -> '));
      console.log('Before | exit 124, watchdog, audit unknown, 2 open requests, model prefix 2/3');
      console.log('After  | exit 0, balanced, 2 replies, both clients returned 0, all tasks finished, full match 5/5');
      const n = result.before.sampledReplyThreads;
      if (n !== null) console.log('Optional pidin snapshot |', n, 'REPLY thread(s) for PID', result.before.pid);
      console.log(scope);
    }
    return 0;
  } catch (err) {
    if (json) console.log(JSON.stringify({ consistent: false, error: err.message }));
    else console.error(err.message);
    return input ? 1 : 2;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { verifyPair };
