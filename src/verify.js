/* The CLI and offline workbench check the same recorded events. This
   contract belongs only to the unmodified sensor pairing experiment. */
(function(root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../examples/pair.c'), 'utf8');
    module.exports = factory(require('./checker'), require('./repair'), require('./audit'), require('./align'), source);
  } else root.RSVerify = factory(root.ReplyLab, root.RSRepair, root.RSAudit, root.RSAlign,
    root.RSSamples.find(s => s.key === 'pair').src);
})(globalThis, function(checker, repair, auditor, alignment, source) {
  'use strict';
  const { parse } = checker, { analyze, orders } = repair;
  const { audit } = auditor, { align } = alignment;
  let models;
  const host = 'Linux pthread test double';
  const order = ['camera', 'timer', 'lidar'];
  const scope = 'Checks consistency of the supplied records only. Platform, binary provenance and permanent blocking remain unproven.';
  const normalize = text => text.replace(/\r\n/g, '\n').replace(/\n$/, '');

  function check(ok, reason) {
    if (!ok) throw new Error(reason);
  }

  function verifyRun(stage, pid, raw, requested = order) {
    check(stage === 'before' || stage === 'after', 'Expected before or after.');
    check(typeof pid === 'string' && /^[1-9]\d*$/.test(pid), 'Expected a positive PID string.');
    if (!models) {
      const sample = analyze(source);
      models = { before: sample.p, after: parse(sample.fix.code) };
    }
    const model = models[stage];
    const scenario = orders(model).rows.find(row => Array.isArray(requested) && requested.length === row.order.length &&
      row.order.every((actor, i) => model.tasks[actor].name === requested[i]));
    check(scenario, 'Expected one permutation of camera, timer and lidar.');
    const success = scenario.id === 'ok';
    check(success || scenario.id === 'RL01', 'Unexpected model outcome for the pairing experiment.');
    const lines = normalize(raw).split('\n');
    check(lines.at(-1) !== 'RL watchdog expired' || lines.includes('RL 3 0 done 0'),
      'The watchdog fired before fusion was recorded as finished. The timeout alone is inconclusive.');
    const log = audit(raw);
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

  // Only the pidin threads format from the generated, single-word task names.
  // A thread called "REPLY" is not necessarily blocked in that state.
  function pidinThreads(text,pid) {
    const rows = new Map();
    for (const line of (text || '').split(/\r?\n/)) {
      const [process,tid,exe,name,state,blocked=''] = line.trim().split(/\s+/);
      if (process !== pid || !/^[1-9]\d*$/.test(tid) || !state) continue;
      check(!rows.has(tid),'Duplicate thread in the pidin sample.');
      rows.set(tid,{tid,state,blocked});
    }
    return [...rows.values()];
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
    result.before.sampledReplyThreads = threads?.trim()
      ? pidinThreads(threads,exits[1]).filter(row=>row.state==='REPLY').length : null;
    return result;
  }

  // Preserve driver lines and real receive IDs. Remap process/thread identifiers
  // and shift clock origins for a publishable snapshot. Raw files stay local.
  function normalizeLog(log,pid,index) {
    const tids = new Map();
    let start;
    return log.replace(/^RLP1 (\d+) (\d+) (\d+) (\d+) /gm,(_,seq,processID,thread,ns)=>{
      check(processID===pid,'PID mismatch before normalization.');
      if(!tids.has(thread)) tids.set(thread,tids.size+1);
      start ??= BigInt(ns);
      return ['RLP1',seq,index+1,tids.get(thread),BigInt(ns)-start,''].join(' ');
    });
  }

  function checkPlatform(platform) {
    check(typeof platform === 'string' && platform.length <= 64 &&
      (platform === host || /^QNX 8\.0(?:\.\d+)* x86_64$/.test(platform)),
      'Unsupported recorded platform.');
  }

  // Hashes identify the reference sources. Logs alone cannot authenticate the binaries.
  function readRecords(plan, file) {
    check(plan.length === 12, 'Expected a six-order experiment.');
    const platform = file('platform.txt').trim();
    checkPlatform(platform);
    const status = file('status.txt').trim().split(/\r?\n/);
    check(status.length === plan.length, 'Incomplete or duplicated status records.');
    const records = plan.map(({ name, order, prediction, sourceHash }, index) => {
      const stage = index % 2 ? 'after' : 'before';
      const m = /^(\d+-(?:before|after)) ([1-9]\d*) (\d+)$/.exec(status[index]);
      check(m && m[1] === name, 'Invalid status for ' + name + '.');
      const raw = file(name + '.rlp').replace(/\r\n/g, '\n');
      const exit = Number(m[3]);
      try {
        const observed = verifyRun(stage, m[2], raw, order);
        check(observed.exit === exit, 'Exit status disagrees with the recorded events.');
      } catch (e) {
        const err = new Error(name + ': ' + e.message);
        err.run = name;
        throw err;
      }
      return { name, order, prediction, sourceHash, exit, pid: String(index + 1), log: normalizeLog(raw, m[2], index) };
    });
    return { format: 'replylab/order-study/1', platform, records };
  }
  return { verifyPair, verifyRun, readRecords, checkPlatform, host, pidinThreads };
});
