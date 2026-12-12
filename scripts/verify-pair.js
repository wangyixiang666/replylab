#!/usr/bin/env node
'use strict';
// This contract belongs to the CLI's examples/pair.c experiment only.
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('../src/checker');
const { analyze, orders } = require('../src/repair');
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

function verifyRun(stage, pid, raw, requested = order) {
  check(stage === 'before' || stage === 'after', 'Expected before or after.');
  check(typeof pid === 'string' && /^[1-9]\d*$/.test(pid), 'Expected a positive PID string.');
  const model = models[stage];
  const scenario = orders(model).rows.find(row => Array.isArray(requested) && requested.length === row.order.length &&
    row.order.every((actor, i) => model.tasks[actor].name === requested[i]));
  check(scenario, 'Expected one permutation of camera, timer and lidar.');
  const success = scenario.id === 'ok';
  check(success || scenario.id === 'RL01', 'Unexpected model outcome for the pairing experiment.');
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
  check(log.received === 2 && log.pulses === 1 && log.settled === (success ? 2 : 0) &&
    log.open === (success ? 0 : 2) && log.complete === success && log.status === (success ? 'balanced' : 'unknown'),
    'Unexpected receives, settlements or capture boundaries.');

  const calls = model.tasks.map(t => t.code.find(o => ['send', 'pulse', 'receive'].includes(o.op)));
  const ids = log.rows.filter(r => r.receive.op === 'RECV').map(r => r.receive.id);
  check(ids.every(id => BigInt(id) > 0n && BigInt(id) <= 9223372036854775807n) &&
    ids[0] !== ids[1], 'Expected two distinct positive rcvid_t values.');
  const alignment = align(model, raw);
  const expected = alignment.matches.find(m => m.order.every((name, i) => name === requested[i]));
  check(expected && expected.outcome === scenario.id &&
    expected.extent === (success ? 'full' : 'prefix') && expected.matched === (success ? 5 : 2),
    'Server records diverge from the pairing model.');

  // A failing model stops at the reset. Check all three deliveries, including the unmodeled suffix.
  const begin = /^RLP1 1 \d+ ([1-9]\d*) \d+ BEGIN 0 0 -$/.exec(lines[0]);
  check(begin && begin[1] !== log.rows[0].receive.thread, 'Expected BEGIN from the driver and a separate receiver.');
  check(log.rows.every(r => r.receive.file === 'slice.c' && r.receive.line === calls[3].line),
    'Wrong receive location.');
  const last = lines.at(-1);
  check(success ? /^RLP1 7 \d+ \d+ \d+ END 0 0 -$/.test(last) && last.split(' ')[3] === begin[1]
    : last === 'RL watchdog expired', 'Wrong final marker or driver thread.');

  const connection = /^RL \d+ \d+ (?:send|pulse) ([1-9]\d*)$/.exec(lines[1])?.[1];
  check(connection && Number(connection) <= 2147483647, 'Expected a producer admission on the shared connection.');
  function at(record) {
    const line = lines.indexOf(record);
    check(line >= 0, 'Missing driver record "' + record + '".');
    return line + 1; // audit() also uses one-based log lines.
  }
  function sequence(...positions) {
    check(positions.every((n, i) => !i || positions[i - 1] < n), 'Driver and probe events are out of order.');
  }
  // Admission waits for the previous receive, independent of server replies and client completion.
  let previous = 1;
  for (const [i, actor] of scenario.order.entries()) {
    const { line, op } = calls[actor];
    const { receive, settle } = log.rows[i];
    check(receive.op === (op === 'pulse' ? 'PULSE' : 'RECV'), 'Wrong delivery kind.');
    const start = 'RL ' + actor + ' ' + line + ' ';
    const admission = at(start + op + ' ' + connection);
    const done = 'RL ' + actor + ' 0 done 0';
    sequence(previous, admission, receive.logLine);
    previous = receive.logLine;
    if (op === 'pulse') sequence(admission, at(done));
    // The probe holds stderr's lock across each reply. Clients may finish in either order.
    else if (success) sequence(settle.logLine, at(start + 'return 0'), at(done));
  }
  const lastCall = Math.max(...log.rows.map(r => (r.settle || r.receive).logLine));
  sequence(lastCall, at('RL 3 0 done 0'));
  check(lines.length === (success ? 16 : 10), 'Unexpected extra output or duplicate records.');
  return { pid, exit: success ? 0 : 124, audit: log.status, open: log.open, settled: log.settled,
    successfulReturns: success ? 2 : 0, finishedTasks: success ? 4 : 2,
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
module.exports = { verifyPair, verifyRun };
