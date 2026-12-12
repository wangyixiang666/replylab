/* Contrast neighbouring schedules. Synthesize a local edit only if the
   patched graph closes and it preserves a fixed per-task IPC workload. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./checker'));
  else root.RSRepair = factory(root.ReplyLab);
})(globalThis, function (C) {
  'use strict';
  const isFault = x => x && x.id !== 'ok';
  function contrast(p, result, attempts = 800) {
    if (!result.success || !result.findings.length) return null;
    const wanted = result.findings[0].id;
    let trials = 0;
    function trySwap(ok) {
      const base = C.replay(p, ok);
      for (let i = 0; i + 1 < ok.length && trials < attempts; i++) {
        const a = ok[i], b = ok[i + 1];
        if (a === b || base.trace[i].state.t[b].mode !== 'ready') continue;
        trials++;
        const swapped = ok.slice();
        [swapped[i], swapped[i + 1]] = [b, a];
        let state = base.trace[i].state;
        for (let j = i; j < swapped.length; j++) {
          if (state.t[swapped[j]].mode !== 'ready') break;
          const next = C.step(p, state, swapped[j]);
          state = next.state;
          const end = next.fault || C.terminal(p, state);
          if (end) {
            if (j > i && end.id === wanted) {
              return { index: i, ok, bad: swapped.slice(0, j + 1), fault: end };
            }
            break;
          }
        }
      }
      return null;
    }
    // Bounded search for a human-readable pair, independent of the verdict.
    const hit = trySwap(result.success.schedule);
    if (hit) return hit;
    let visits = 0;
    function walk(s, path) {
      if (++visits > 2500 || trials >= attempts || path.length > 200) return null;
      const end = C.terminal(p, s);
      if (end) return end.id === 'ok' ? trySwap(path) : null;
      for (let a = 0; a < s.t.length; a++) {
        if (s.t[a].mode !== 'ready') continue;
        const n = C.step(p, s, a);
        if (n.fault) continue;
        const h = walk(n.state, path.concat(a));
        if (h) return h;
      }
      return null;
    }
    return walk(C.start(p), []);
  }

  // A fixed workload must be the same on *both* arms of every branch.
  // Do not suggest edits if a data-dependent branch changes requests, pulses
  // or receive slots. Exact call text also protects payloads and destinations.
  function workload(p) {
    const rows = [];
    for (const task of p.tasks) {
      const suffix = [];
      for (let pc = task.code.length - 1; pc >= 0; pc--) {
        const o = task.code[pc];
        let rest = suffix[pc + 1];
        if (o.op === 'stop') rest = [];
        if (o.op === 'jump') rest = suffix[o.target];
        if (o.op === 'branch' && JSON.stringify(rest) !== JSON.stringify(suffix[o.target])) rest = null;
        if (rest && ['send', 'pulse', 'receive'].includes(o.op)) rest = [p.src.slice(o.start, o.end), ...rest];
        suffix[pc] = rest;
      }
      if (!suffix[0]) return null;
      rows.push({ name: task.name, calls: suffix[0] });
    }
    return rows;
  }

  // Every accepting schedule of the original must still run, with the same
  // sends, delivery order, client identities and response statuses. Only
  // local variable changes are invisible. This is directional refinement.
  function preserve(p, q, limit) {
    const w = workload(p);
    if (!w || JSON.stringify(w) !== JSON.stringify(workload(q))) return null;
    const seen = new Set(), todo = [[C.start(p), C.start(q)]];
    const signature = event => {
      const d = event.delivery;
      return JSON.stringify([event.op, event.ch, event.client, event.error, d?.sender, d?.receiver, d?.token === 0]);
    };
    while (todo.length) {
      const [old, patched] = todo.pop();
      const key = JSON.stringify([old, patched]);
      if (seen.has(key)) continue;
      if (seen.size >= limit) return null;
      seen.add(key);
      const end = C.terminal(p, old);
      if (isFault(end)) continue;
      if (end?.id === 'ok') {
        if (!patched || C.terminal(q, patched)?.id !== 'ok') return null;
        continue;
      }
      for (const [a, t] of old.t.entries()) {
        if (t.mode !== 'ready') continue;
        const original = C.step(p, old, a);
        if (original.fault) continue;
        let next = null;
        if (patched?.t[a].mode === 'ready') {
          const modified = C.step(q, patched, a);
          if (!modified.fault && signature(original.event) === signature(modified.event)) next = modified.state;
        }
        todo.push([original.state, next]);
      }
    }
    return { calls: w.reduce((n, t) => n + t.calls.length, 0), pairs: seen.size };
  }
  function edits(p, issue) {
    const list = [], src = p.src;
    function visit(block) {
      for (const [i, o] of block.body.entries()) {
        if (o.op === 'if') { visit(o.yes); if (o.no) visit(o.no); }
        if (o.op === 'for') visit(o.body);
        if (o.line !== issue.line) continue;
        const old = src.slice(o.start, o.end);
        const indent = src.slice(src.lastIndexOf('\n', o.start) + 1, o.start).match(/^\s*/)[0];
        function add(title, why, replacement, end = o.end) {
          const before = src.slice(0, o.start), after = src.slice(end);
          const code = !replacement && before.endsWith('\n' + indent) && /^[ \t]*\n/.test(after)
            ? before.slice(0, before.length - indent.length) + after.replace(/^[ \t]*\n/, '')
            : before + replacement + after;
          list.push({ title, why, line: o.line, before: src.slice(o.start, end), after: replacement, code });
        }
        if (issue.id === 'RL01' && o.op === 'assign' && !o.from && !o.decl && o.dest === issue.variable) {
          add('Keep ' + o.dest + ' alive', 'Remove the reset so the next settlement can still use the saved receive ID.', '');
        }
        if (issue.id === 'RL02' && ['reply', 'error'].includes(o.op)) {
          add('Guard the reply', 'Only positive receive IDs represent synchronous messages.',
            'if (' + o.v + ' > 0) {\n' + indent + '    ' + old + '\n' + indent + '}');
        }
        if (issue.id === 'RL03' && ['reply', 'error'].includes(o.op)) {
          add('Remove the second settlement', 'The first reply or error already released the client.', '');
        }
        if (issue.id === 'RL04' && o.op === 'send') {
          const next = block.body[i + 1];
          if (next && ['reply', 'error'].includes(next.op) && !src.slice(o.end, next.start).trim()) {
            add('Release the caller first', 'Move the settlement ahead of the nested send. Review whether an early response fits your service contract.',
              src.slice(next.start, next.end) + src.slice(o.end, next.start) + old, next.end);
          }
        }
      }
    }
    visit(p.tasks[issue.actor].ast);
    return list;
  }
  function repair(p, report) {
    if (!report.complete || !report.findings.length || !workload(p)) return null;
    const tried = new Set();
    for (const issue of report.findings) {
      for (const edit of edits(p, issue)) {
        if (tried.has(edit.code)) continue;
        if (tried.size >= 6) return null;
        tried.add(edit.code);
        const q = C.parse(edit.code);
        const check = C.explore(q, { limit: report.limit });
        if (check.status !== 'pass') continue;
        const evidence = preserve(p, q, report.limit);
        if (evidence) return { ...edit, check, evidence: { ...evidence, retained: report.passed } };
      }
    }
    return null;
  }
  function analyze(src, options) {
    const p = C.parse(src), result = C.explore(p, options);
    return { p, result, twin: contrast(p, result), fix: repair(p, result), orders: orders(p) };
  }
  // A single receive-only service and one-shot producers admit a useful
  // projection. Queue all inputs in each possible order before dispatching
  // the service. These are concrete traces, not counts of scheduler paths.
  function orders(p) {
    if (p.channels.length !== 1 || p.tasks.length < 3 || p.tasks.length > 7) return null;
    const start = C.start(p), producers = [];
    let service = null;
    for (const [a,t] of p.tasks.entries()) {
      const calls = t.code.filter(o => C.api[o.op]);
      if (calls.some(o => o.op === 'receive')) {
        if (service !== null || calls.some(o => ['send','pulse'].includes(o.op))) return null;
        service = a;
      } else if (calls.length === 1 && ['send','pulse'].includes(calls[0].op) && start.t[a].mode === 'ready') {
        producers.push(a);
      } else return null;
    }
    if (service === null) return null;
    const rows = [];
    function visit(s, list, remaining) {
      if (remaining.length) {
        for (const x of remaining) visit(C.step(p,s,x).state, list.concat(x), remaining.filter(n => n !== x));
        return;
      }
      const schedule = list.slice();
      let end = C.terminal(p,s);
      while (!end) {
        const next = C.step(p,s,service);
        schedule.push(service);
        s = next.state;
        end = next.fault || C.terminal(p,s);
      }
      rows.push({ order: list, schedule, id: end.id });
    }
    visit(start, [], producers);
    const bad = rows.filter(r => r.id !== 'ok');
    let condition = '';
    if (bad.length && bad.length < rows.length) {
      for (const actor of producers) {
        const pos = bad[0].order.indexOf(actor);
        const exact = rows.every(row => (row.id !== 'ok') === (row.order[pos] === actor));
        if (exact) {
          const ordinal = ['first','second','third','fourth','fifth','sixth'][pos];
          condition = 'Failure occurs exactly when ' + p.tasks[actor].name + ' arrives ' + ordinal + '.';
          break;
        }
      }
    }
    return { rows, failures: bad.length, condition };
  }
  return { contrast, workload, preserve, repair, analyze, orders };
});
