/* Finite QNX IPC model. One edge = one thread entering a kernel call.
   All local operations up to the next call are deterministic and private. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./parser'));
  else root.ReplyLab = factory(root.RSParser);
})(globalThis, function (parser) {
  'use strict';
  const rules = {
    RL01: 'Lost reply',
    RL02: 'Reply to zero',
    RL03: 'Stale reply',
    RL04: 'Blocked protocol',
    RL05: 'Unconsumed pulse'
  };
  const api = { send: 'MsgSend', pulse: 'MsgSendPulse', receive: 'MsgReceive', reply: 'MsgReply', error: 'MsgError' };
  const condition = {
    '==': x => x === 0, '!=': x => x !== 0, '>': x => x > 0,
    '<': x => x < 0, '<=': x => x <= 0, '>=': x => x >= 0
  };
  const source = token => Math.floor((token - 1) / 256);
  const current = (p, s, a) => p.tasks[a].code[s.t[a].pc];
  const name = (p, a) => p.tasks[a].name;
  const initial = p => ({
    t: p.tasks.map(() => ({ pc: 0, mode: 'ready', vars: {}, owner: -1 })),
    queues: p.channels.map(() => []),
    wait: p.channels.map(() => [])
  });
  function copy(s) {
    return {
      t: s.t.map(t => ({ ...t, vars: { ...t.vars } })),
      queues: s.queues.map(q => q.slice()), wait: s.wait.map(q => q.slice())
    };
  }
  function issue(id, actor, line, message, extra) {
    return { id, title: rules[id], actor, line, message, ...extra };
  }
  // Each unrolled send site gets an independent obligation even if the kernel
  // reuses the same numeric receive ID during a later transaction.
  function live(s, token) {
    const n = source(token), t = s.t[n];
    return t && t.mode === 'reply' && n * 256 + t.pc + 1 === token;
  }
  function assign(p, s, a, v, value, op, event) {
    const t = s.t[a], old = t.vars[v];
    if (value === undefined) delete t.vars[v];
    else t.vars[v] = value;
    if (!old || !live(s, old) || Object.values(t.vars).includes(old)) return null;
    const client = source(old);
    const action = value === undefined ? ' leaves scope' : ' is overwritten';
    return issue('RL01', a, op.line, v + action + ' in ' + name(p, a) +
      '. The last ID for ' + name(p, client) + ' is gone. Its MsgSend stays REPLY-blocked.',
      { client, token: old, variable: v, cause: op.op, sendLine: current(p, s, client).line, trigger: event.line });
  }
  function locals(p, s, a, event) {
    const t = s.t[a];
    while (t.mode === 'ready') {
      const o = current(p, s, a);
      if (api[o.op]) break;
      if (o.op === 'stop') { t.mode = 'done'; break; }
      t.pc++;
      if (o.op === 'jump') t.pc = o.target;
      if (o.op === 'branch') {
        const taken = condition[o.cmp](t.vars[o.v]);
        event.local.push({ actor: a, line: o.line, test: o.v + ' ' + o.cmp + ' 0', taken });
        if (!taken) t.pc = o.target;
      }
      if (o.op === 'assign') {
        const val = o.from ? t.vars[o.from] : 0;
        event.local.push({ actor: a, line: o.line, variable: o.dest, value: val });
        const fault = assign(p, s, a, o.dest, val, o, event);
        if (fault) return fault;
      }
      if (o.op === 'scope') {
        for (const v of o.vars) {
          const fault = assign(p, s, a, v, undefined, o, event);
          if (fault) return fault;
        }
      }
    }
    return null;
  }
  function start(p) {
    const s = initial(p);
    p.tasks.forEach((_, a) => locals(p, s, a, { local: [] }));
    return s;
  }
  function deliver(p, s, receiver, item, event) {
    const r = s.t[receiver], op = current(p, s, receiver);
    const { sender, token } = item;
    event.delivery = { sender, receiver, token, line: op.line, variable: op.dest, ch: op.ch };
    if (token) {
      const client = s.t[sender];
      client.mode = 'reply';
      client.owner = receiver;
    }
    r.mode = 'ready';
    r.pc++;
    const fault = assign(p, s, receiver, op.dest, token, op, event);
    return fault || locals(p, s, receiver, event);
  }
  function step(p, state, a) {
    if (state.t[a]?.mode !== 'ready') throw new Error('Invalid schedule. Task ' + a + ' is not ready.');
    const s = copy(state), t = s.t[a], o = current(p, s, a);
    const ch = p.channels.indexOf(o.ch);
    const event = { actor: a, op: o.op, line: o.line, api: api[o.op], local: [] };
    let fault = null;
    if (o.ch) event.ch = o.ch;
    if (o.op === 'send' || o.op === 'pulse') {
      const token = o.op === 'send' ? a * 256 + t.pc + 1 : 0;
      const item = { sender: a, token, line: o.line };
      event.token = token;
      if (token) t.mode = 'send';
      else { event.value = o.value; t.pc++; }
      if (s.wait[ch].length) fault = deliver(p, s, s.wait[ch].shift(), item, event);
      else s.queues[ch].push(item);
    } else if (o.op === 'receive') {
      if (s.queues[ch].length) fault = deliver(p, s, a, s.queues[ch].shift(), event);
      else { t.mode = 'receive'; s.wait[ch].push(a); }
    } else {
      const token = t.vars[o.v];
      event.token = token;
      event.variable = o.v;
      if (o.error) event.error = o.error;
      if (token === 0) {
        fault = issue('RL02', a, o.line, api[o.op] + ' uses ' + o.v +
          ' = 0. A pulse creates no reply obligation.', { variable: o.v });
      } else if (!live(s, token)) {
        fault = issue('RL03', a, o.line, o.v + ' refers to an already settled request from ' +
          name(p, source(token)) + '. Each receive permits just one reply or error.', { variable: o.v, token, client: source(token) });
      } else {
        const n = source(token), client = s.t[n];
        event.client = n;
        event.ch = current(p, s, n).ch;
        client.mode = 'ready';
        client.owner = -1;
        client.pc++;
        t.pc++;
        fault = locals(p, s, n, event);
      }
    }
    if (!fault && o.op !== 'receive') fault = locals(p, s, a, event);
    return { state: s, event, fault };
  }
  function terminal(p, s) {
    if (s.t.some(t => t.mode === 'ready')) return null;
    const blocked = [];
    for (const [i, t] of s.t.entries()) {
      if (t.mode === 'done') continue;
      const op = current(p, s, i);
      const why = t.mode === 'reply' ? 'awaits a reply held by ' + name(p, t.owner) :
        (t.mode === 'send' ? 'awaits a receiver on ' : 'awaits input on ') + op.ch;
      blocked.push({ actor: i, line: op.line, mode: t.mode, why, channel: op.ch, owner: t.owner });
    }
    if (blocked.length) {
      const first = blocked.find(b => b.mode === 'send') || blocked[0];
      return issue('RL04', first.actor, first.line, 'No task can run. ' +
        blocked.map(b => name(p, b.actor) + ' ' + b.why).join('. ') + '.', { blocked });
    }
    for (const [ch, queue] of s.queues.entries()) {
      if (queue.length) return issue('RL05', queue[0].sender, queue[0].line,
        'Every task returned with a pulse still queued on ' + p.channels[ch] + '.');
    }
    return { id: 'ok' };
  }
  // Use exact keys. We do not trade correctness for a small hash. Local keys
  // have deterministic declaration order inside each unrolled instruction.
  function key(s) {
    // A queue entry's call site and sender determine its entire payload
    // in this model. Preserve pulse source lines for stranded-pulse reports.
    return JSON.stringify([
      s.t.map(t=>[t.pc,t.mode,t.owner,t.vars]),
      s.queues.map(q=>q.map(m=>m.token || -(m.line * 8 + m.sender))),
      s.wait
    ]);
  }
  function bound(n) {
    if (n === undefined) return 40000;
    if (!Number.isInteger(n) || n < 1 || n > 250000) throw new Error('State limit must be an integer in [1, 250000].');
    return n;
  }
  function replay(program, schedule) {
    const p = typeof program === 'string' ? parser.parse(program) : program;
    let s = start(p), end = terminal(p, s);
    const trace = [{ state: s, event: null }];
    for (const actor of schedule) {
      if (end) throw new Error('Schedule continues after a terminal outcome.');
      if (!Number.isInteger(actor)) throw new Error('Expected a numeric task index.');
      const next = step(p, s, actor);
      s = next.state;
      trace.push({ event: next.event, state: s });
      end = next.fault || terminal(p, s);
    }
    return { trace, outcome: end };
  }
  function explore(program, options = {}) {
    const p = typeof program === 'string' ? parser.parse(program) : program;
    const limit = bound(options.limit);
    const seen = new Map(), nodes = [], ends = new Map();
    let edges = 0, cut = false;
    function add(s, parent, actor, fault) {
      const end = fault || terminal(p, s);
      const k = (end && end.id !== 'ok' ? JSON.stringify(end) : '') + key(s);
      if (seen.has(k)) return seen.get(k);
      if (nodes.length === limit) { cut = true; return -1; }
      const id = nodes.length;
      seen.set(k, id);
      const node = { s, parent, actor, next: [], in: 0, ways: 0n, end };
      nodes.push(node);
      if (end) {
        const k = [end.id, end.actor, end.line, end.client].join('/');
        if (!ends.has(k)) ends.set(k, { ...end, node: id, count: 0n });
        node.bucket = ends.get(k);
      }
      return id;
    }
    add(start(p), -1, -1, null);
    graph: for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.end) { n.s = null; continue; }
      for (let a = 0; a < n.s.t.length; a++) {
        if (n.s.t[a].mode !== 'ready') continue;
        const { state, fault } = step(p, n.s, a);
        const dest = add(state, i, a, fault);
        if (cut) break graph;
        n.next.push(dest);
        nodes[dest].in++;
        edges++;
      }
      n.s = null;
    }
    // Path multiplicities are exact, even when branches rejoin at different
    // depths. Breadth-first order alone would undercount those cases.
    const ready = [0];
    nodes[0].ways = 1n;
    let passed = 0n, failed = 0n;
    for (let j = 0; j < ready.length; j++) {
      const n = nodes[ready[j]];
      if (n.end) {
        n.bucket.count += n.ways;
        if (n.end.id === 'ok') passed += n.ways; else failed += n.ways;
      }
      for (const id of n.next) {
        const d = nodes[id];
        d.ways += n.ways;
        if (--d.in === 0) ready.push(id);
      }
    }
    if (ready.length !== nodes.length) throw new Error('Unexpected cycle in the bounded program.');
    function witness({ node, count, ...issue }) {
      const path = [];
      for (let i = node; i > 0; i = nodes[i].parent) path.push(nodes[i].actor);
      return { ...issue, count: String(count), schedule: path.reverse() };
    }
    const cases = [...ends.values()].map(witness);
    const findings = cases.filter(e => e.id !== 'ok');
    const success = cases.find(e => e.id === 'ok') || null;
    const result = {
      status: failed ? 'fail' : cut ? 'unknown' : 'pass',
      complete: !cut, limit, states: nodes.length, edges,
      passed: String(passed), failed: String(failed), schedules: String(passed + failed),
      findings, success
    };
    if (options.graph) result.graph = nodes.map(n => ({ next: n.next, end: n.end?.id || null }));
    return result;
  }
  return { ...parser, rules, api, start, current, source, step, terminal, replay, explore };
});
