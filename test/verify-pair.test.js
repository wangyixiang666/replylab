'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { verifyPair, verifyRun } = require('../scripts/verify-pair');

// Entirely synthetic, including the target name, process IDs and timestamps.
// The second reply completes after the first client has already returned.
function syntheticPair() {
  const prefix = pid => [
    'RLP1 1 ' + pid + ' 1 10 BEGIN 0 0 -',
    'RL 0 6 send 1073741825',
    'RLP1 2 ' + pid + ' 5 20 RECV 9007199254740992 21 slice.c',
    'RL 2 14 pulse 1073741825',
    'RLP1 3 ' + pid + ' 5 30 PULSE 0 21 slice.c',
    'RL 1 10 send 1073741825',
    'RLP1 4 ' + pid + ' 5 40 RECV 9007199254740993 21 slice.c'
  ];
  return {
    uname: 'QNX 8.0.0 x86pc x86_64\n',
    status: 'before 101 124\nafter 102 0\n',
    before: [...prefix(101), 'RL 3 0 done 0', 'RL 2 0 done 0', 'RL watchdog expired', ''].join('\n'),
    after: [...prefix(102),
      'RLP1 5 102 5 50 REPLY 9007199254740992 28 slice.c',
      'RL 0 6 return 0', 'RL 0 0 done 0',
      'RLP1 6 102 5 60 REPLY 9007199254740993 29 slice.c',
      'RL 1 10 return 0', 'RL 2 0 done 0', 'RL 3 0 done 0', 'RL 1 0 done 0',
      'RLP1 7 102 1 70 END 0 0 -', ''].join('\n')
  };
}

test('synthetic pair retains the incomplete before capture and full after match', () => {
  const input = syntheticPair();
  const result = verifyPair(input);
  assert.equal(result.before.audit, 'unknown');
  assert.equal(result.before.open, 2);
  assert.equal(result.before.alignment, 'prefix');
  assert.equal(result.before.matched, 2);
  assert.equal(result.before.events, 3);
  assert.equal(result.before.finishedTasks, 2);
  assert.equal(result.before.successfulReturns, 0);
  assert.equal(result.before.sampledReplyThreads, null);
  assert.equal(result.after.audit, 'balanced');
  assert.equal(result.after.settled, 2);
  assert.equal(result.after.alignment, 'full');
  assert.equal(result.after.finishedTasks, 4);
  assert.equal(result.after.successfulReturns, 2);
  assert.deepEqual(result.order, ['camera', 'timer', 'lidar']);
  input.threads = '101 2 before 10r REPLY 101\n101 3 before 10r REPLY 101\n102 4 after 10r REPLY 102';
  for (const key of Object.keys(input)) input[key] = input[key].replaceAll('\n', '\r\n');
  assert.equal(verifyPair(input).before.sampledReplyThreads, 2);
});

function rejectsChanges(mutations) {
  for (const [field, from, to] of mutations) {
    const input = syntheticPair();
    const changed = input[field].replace(from, to);
    assert.notEqual(changed, input[field]);
    assert.throws(() => verifyPair({ ...input, [field]: changed }), undefined, field + ' changing ' + from);
  }
}

test('target metadata and both exit statuses must agree with the logs', () => {
  rejectsChanges([
    ['uname', 'QNX', 'Linux'], ['uname', '8.0.0', '7.1.0'], ['uname', 'x86_64', 'aarch64'],
    ['status', '101', '103'], ['status', '102', '101'], ['status', '124', '0'], ['status', '102 0', '102 124']
  ]);
});

test('reject wrong gates, extra output, failed client returns and missing or premature completions', () => {
  rejectsChanges([
    ['before', '0 6 send', '1 10 send'], ['after', '14 pulse 1073741825', '14 pulse 1073741826'],
    ['before', 'RL 3 0 done 0', 'RL 1 0 done 0'], ['before', 'RL watchdog expired', ''],
    ['before', 'RL watchdog expired', 'RL 0 6 return 0\nRL watchdog expired'],
    ['after', 'RL 0 6 return 0', 'RL 0 6 return -5'], ['after', 'RL 1 0 done 0\n', ''],
    ['after', 'RL 2 0 done 0', 'RL 2 0 done 0\nRL 2 0 done 0'],
    ['after', 'RL 0 6 return 0\nRL 0 0 done 0', 'RL 0 0 done 0\nRL 0 6 return 0'],
    ['after', 'RLP1 7', 'RL watchdog expired\nRLP1 7'],
    ['after', /(RL 2 14 pulse .+\n)(RLP1 3 .+\n)(RL 1 10 send .+\n)/, '$1$3$2']
  ]);
});

test('reject damaged sessions, impossible IDs, wrong suffix calls and mismatched settlements', () => {
  rejectsChanges([
    ['after', 'RLP1 3', 'RLP1 4'], ['after', '102 1 70 END', '102 5 70 END'],
    ['before', '9007199254740993', '9223372036854775808'], ['before', '9007199254740993', '9007199254740992'],
    ['before', '9007199254740993 21', '9007199254740993 22'], ['before', 'PULSE 0', 'PULSE 1'],
    ['after', '1 70 END', '1 18446744073709551616 END'], ['before', /101 5 /g, '101 0 '],
    ['before', '5 30 PULSE', '5 15 PULSE'], ['after', '5 50 REPLY', '6 50 REPLY'],
    ['after', 'REPLY 9007199254740992', 'REPLY 9007199254740993'],
    ['after', 'REPLY', 'REPLY_ERR'], ['after', 'REPLY', 'ERROR'], ['after', '29 slice.c', '30 slice.c']
  ]);
});

// A separate synthetic fixture exercises every order without using the model to build a log.
function syntheticRun(stage, names, lateTimer = false) {
  const log = [], clients = [];
  const stalled = stage === 'before' && names[1] === 'timer';
  let seq = 0;
  function probe(event, thread = 5) {
    log.push('RLP1 ' + ++seq + ' 201 ' + thread + ' ' + seq * 10 + ' ' + event);
  }
  function reply() {
    clients.forEach(({ actor, line, id }, i) => {
      probe('REPLY ' + id + ' ' + ((stage === 'before' ? 29 : 28) + i) + ' slice.c');
      log.push('RL ' + actor + ' ' + line + ' return 0', 'RL ' + actor + ' 0 done 0');
    });
  }
  probe('BEGIN 0 0 -', 1);
  for (const name of names) {
    if (name === 'timer') {
      if (clients.length === 2 && lateTimer) reply();
      log.push('RL 2 14 pulse 17', 'RL 2 0 done 0');
      if (clients.length === 2 && !lateTimer) reply();
      probe('PULSE 0 21 slice.c');
    } else {
      const [actor, line] = name === 'camera' ? [0, 6] : [1, 10];
      const id = 80 + clients.length;
      clients.push({ actor, line, id });
      log.push('RL ' + actor + ' ' + line + ' send 17');
      probe('RECV ' + id + ' 21 slice.c');
    }
  }
  if (names[2] !== 'timer' && !stalled) reply();
  log.push('RL 3 0 done 0');
  if (stalled) log.push('RL watchdog expired');
  else probe('END 0 0 -', 1);
  return log.join('\n') + '\n';
}

test('all six producer orders before and after require matching admissions and modeled outcomes', () => {
  for (const stage of ['before', 'after']) {
    for (const sensors of [['camera', 'lidar'], ['lidar', 'camera']]) {
      for (const position of [0, 1, 2]) {
        const names = sensors.slice();
        names.splice(position, 0, 'timer');
        const raw = syntheticRun(stage, names);
        const run = verifyRun(stage, '201', raw, names);
        const failed = stage === 'before' && position === 1;
        assert.equal(run.exit, failed ? 124 : 0);
        assert.equal(run.open, failed ? 2 : 0);
        assert.equal(run.matched, failed ? 2 : 5);
        assert.equal(run.events, failed ? 3 : 5);
        assert.equal(run.finishedTasks, failed ? 2 : 4);
        assert.equal(run.alignment, failed ? 'prefix' : 'full');
        const swapped = names.map(n => n === 'timer' ? n : n === 'camera' ? 'lidar' : 'camera');
        assert.throws(() => verifyRun(stage, '201', raw, swapped));
        assert.throws(() => verifyRun(stage === 'before' ? 'after' : 'before', '201', raw, names));
        if (position === 2) {
          const late = syntheticRun(stage, names, true);
          assert.deepEqual(verifyRun(stage, '201', late, names), run);
        }
      }
    }
  }
});

test('reject premature client returns, unexpected timer timing and invalid run selectors', () => {
  const names = ['lidar', 'camera', 'timer'];
  const raw = syntheticRun('before', names, true);
  const verify = log => verifyRun('before', '201', log, names);
  assert.throws(() => verify(raw.replace(/RL 1 10 return 0\n/, '').replace('RLP1 4', 'RL 1 10 return 0\nRLP1 4')));
  assert.throws(() => verify(raw.replace('RL 3 0 done 0\n', '').replace('RLP1 6', 'RL 3 0 done 0\nRLP1 6')));
  assert.throws(() => verify(raw.replace('REPLY 81 30', 'PULSE 0 21').replace('60 PULSE 0 21', '60 REPLY 81 30')));
  assert.throws(() => verifyRun('unknown', '201', raw, names));
  assert.throws(() => verifyRun('before', 201, raw, names));
  for (const bad of [null, [], 'lidar,camera,timer', ['camera', 'camera', 'timer'], [...names, 'fusion']])
    assert.throws(() => verifyRun('before', '201', raw, bad));
  assert.deepEqual(verifyRun('before', '101', syntheticPair().before),
    verifyRun('before', '101', syntheticPair().before, ['camera', 'timer', 'lidar']));
});
