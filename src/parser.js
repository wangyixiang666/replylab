/* A deliberately small C front end. Every accepted statement has semantics.
   Anything outside the fragment is an error, including unrecognised arguments. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.RSParser = factory();
})(globalThis, function () {
  'use strict';
  const MAX_OPS = 256;
  class InputError extends Error {
    constructor(message, line = 1) {
      super(message);
      this.name = 'InputError';
      this.line = line;
    }
  }
  function lex(src) {
    if (typeof src !== 'string' || src.length > 65536) throw new InputError('Expected at most 64 KiB of C source.');
    const re = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|#include[ \t]+"replylab\.h"|"(?:[a-zA-Z0-9 ._-]*)"|[A-Za-z_]\w*|\d+|==|!=|>=|<=|\+\+|[;={},()&<>+\-]|./gy;
    const tokens = [];
    let line = 1;
    for (const m of src.matchAll(re)) {
      if (!/^(?:\s|\/\/|\/\*)/.test(m[0])) tokens.push({ v: m[0], line, start: m.index, end: m.index + m[0].length });
      line += m[0].split('\n').length - 1;
    }
    tokens.push({ v: '<end>', line, start: src.length, end: src.length });
    return tokens;
  }
  const reserved = new Set(('auto break case char const continue default do double else enum extern float for goto if int long register return short signed sizeof static struct switch typedef union unsigned void volatile while inline restrict _Bool NULL EOK EIO EINVAL EBUSY EAGAIN ETIMEDOUT ENOSYS ECANCELED ENOENT EPERM _pulse rcvid_t TASK CHANNEL main MsgSend MsgReceive MsgReply MsgError MsgSendPulse ChannelCreate ConnectAttach ConnectDetach ChannelDestroy pthread_create pthread_join alarm printf exit fprintf stderr errno getpid').split(' '));
  function parse(src) {
    if (typeof src !== 'string') throw new InputError('Expected C source text.');
    src = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (/\\\n|\?\?[\/]/.test(src)) throw new InputError('C line splicing is not supported.');
    const tokens = lex(src);
    const tasks = [], channels = [], globals = new Set();
    let i = 0, depth = 0, loops = 0, scopes = [], names = new Set();
    const peek = () => tokens[i].v;
    function fail(msg, t = tokens[i]) { throw new InputError(msg, t.line); }
    function take(v) {
      const t = tokens[i];
      if (t.v === '<end>' || (v && v !== t.v)) fail('Expected ' + (v || 'a statement') + ', found ' + t.v + '.');
      i++;
      return t.v;
    }
    function accept(v) { if (peek() !== v) return false; i++; return true; }
    function number(max) {
      if (!/^(?:0|[1-9]\d*)$/.test(peek()) || +peek() > max) fail('Expected a decimal integer from 0 to ' + max + '.');
      return +take();
    }
    function identifier() {
      if (!/^[a-zA-Z]\w{0,47}$/.test(peek()) || reserved.has(peek()) || /^(?:rl_|rlp_|replylab_)|^(?:__proto__|constructor|prototype)$/.test(peek())) fail('Use a plain, non-reserved C identifier here.');
      return take();
    }
    function declare(type) {
      const t = tokens[i], n = identifier();
      if (globals.has(n) || names.has(n)) fail('Name already in use in this task: ' + n, t);
      names.add(n);
      scopes.at(-1).set(n, type);
      return n;
    }
    function variable(type = 'rcvid') {
      const t = tokens[i], n = identifier();
      if (!scopes.some(s => s.get(n) === type)) fail('Expected a declared ' + type + ' variable, found ' + n + '.', t);
      return n;
    }
    function channel(suffix) {
      const c = channels.find(n => n + suffix === peek());
      if (!c) fail('Expected a declared channel ending in ' + suffix + '.');
      take();
      return c;
    }
    function sequence(...args) { for (const v of args) take(v); }
    function block() {
      if (++depth > 12) fail('More than twelve nested blocks.');
      const scope = new Map(), body = [];
      scopes.push(scope);
      take('{');
      while (peek() !== '}') body.push(statement());
      const end = tokens[i];
      take('}');
      scopes.pop();
      for (const name of scope.keys()) names.delete(name);
      depth--;
      return { body, clear: [...scope].filter(([, t]) => t === 'rcvid').map(([n]) => n), line: end.line };
    }
    function receive(dest) {
      // The C recording macro expands on the call, even when the declaration
      // and the function name are on separate lines.
      const line = tokens[i].line;
      sequence('MsgReceive', '(');
      const ch = channel('_ch');
      sequence(',', '&');
      const buf = variable('struct _pulse');
      sequence(',', 'sizeof');
      if (accept('(')) sequence(buf, ')'); else take(buf);
      sequence(',', 'NULL', ')');
      return { op: 'receive', ch, dest, line };
    }
    function statement() {
      const first = tokens[i];
      let s;
      if (accept('if')) {
        take('(');
        const v = variable(), cmp = peek();
        if (!['==', '!=', '>', '<=', '<', '>='].includes(cmp)) fail('Compare a receive ID against zero.');
        take(); sequence('0', ')');
        const yes = block(), no = accept('else') ? block() : null;
        s = { op: 'if', v, cmp, yes, no };
      } else if (accept('for')) {
        sequence('(', 'int');
        const n = declare('loop index');
        sequence('=', '0', ';', n, '<');
        const count = number(32);
        if (!count) fail('Use a positive trip count.');
        take(';');
        if (accept('++')) take(n); else sequence(n, '++');
        take(')');
        loops++;
        const body = block();
        loops--;
        names.delete(n);
        scopes.at(-1).delete(n);
        s = { op: 'for', count, body };
      } else {
        if (accept('struct')) {
          take('_pulse');
          declare('struct _pulse');
          s = { op: 'buffer' };
        } else if (accept('continue') || accept('break')) {
          if (!loops) fail('Loop control outside a loop.', first);
          s = { op: first.v };
        } else if (accept('return')) {
          s = { op: 'return' };
        } else if (accept('MsgSend')) {
          take('(');
          const ch = channel('_co');
          take(',');
          if (peek() === 'NULL') sequence('NULL', ',', '0');
          else {
            if (!/^"[a-zA-Z0-9 ._-]{0,6}"$/.test(peek())) fail('Use a short literal payload (up to six ASCII characters) or NULL, 0.');
            const payload = take();
            take(',');
            number(payload.length - 1);
          }
          sequence(',', 'NULL', ',', '0', ')');
          s = { op: 'send', ch };
        } else if (accept('MsgSendPulse')) {
          take('(');
          const ch = channel('_co');
          sequence(',', '-', '1', ',', '_PULSE_CODE_MINAVAIL', ',');
          const value = number(2147483647);
          take(')');
          s = { op: 'pulse', ch, value };
        } else if (accept('MsgReply')) {
          take('(');
          const v = variable();
          take(',');
          if (!accept('EOK')) take('0');
          sequence(',', 'NULL', ',', '0', ')');
          s = { op: 'reply', v };
        } else if (accept('MsgError')) {
          take('(');
          const v = variable();
          take(',');
          if (!/^(?:EIO|EINVAL|EAGAIN|EBUSY|ETIMEDOUT|ENOSYS|ECANCELED|ENOENT|EPERM)$/.test(peek())) fail('Expected a supported POSIX error constant.');
          const error = take();
          take(')');
          s = { op: 'error', v, error };
        } else if (peek() === 'rcvid_t' || names.has(peek())) {
          const decl = accept('rcvid_t');
          const dest = decl ? declare('rcvid') : variable();
          take('=');
          if (peek() === 'MsgReceive') s = receive(dest);
          else {
            const from = accept('0') ? null : variable();
            if (decl && from === dest) fail('A receive ID cannot initialize itself.', first);
            s = { op: 'assign', dest, from, decl };
          }
        } else fail('Unsupported statement "' + peek() + '". Extract a bounded IPC slice using the examples.');
        take(';');
      }
      return Object.assign(s, { line: s.line ?? first.line, start: first.start, end: tokens[i - 1].end });
    }
    if (!/^#include[ \t]+"replylab\.h"$/.test(peek())) fail('Start with #include "replylab.h".');
    const header = { start:tokens[i].start, end:tokens[i].end };
    if (tokens[i+1]?.line===tokens[i].line && tokens[i+1].v!=='<end>') fail('Keep #include on its own line.');
    take();
    while (accept('CHANNEL')) {
      take('(');
      const n = identifier();
      sequence(')', ';');
      if (channels.includes(n) || channels.length === 8) fail('Declare one to eight distinct channels.');
      channels.push(n);
      globals.add(n + '_ch'); globals.add(n + '_co');
    }
    if (!channels.length) fail('Declare at least one CHANNEL before the tasks.');
    while (peek() !== '<end>') {
      sequence('TASK', '(');
      const name = identifier();
      if (globals.has(name) || tasks.length === 8) fail('Declare up to eight distinct tasks.');
      globals.add(name);
      take(')');
      const ast = block();
      const code = compile(ast);
      tasks.push({ name, code, ast });
    }
    if (!tasks.length) fail('Declare one or more TASK blocks.');
    return { src, channels, tasks, header };
  }

  // Unroll finite loops. On every control transfer, drop exactly the locals
  // whose scope is left, including those in a branch containing a continue.
  function compile(ast) {
    const code = [];
    let budget = 1024;
    function emit(s) {
      if (code.length >= MAX_OPS) throw new InputError('Task exceeds 256 instructions after unrolling.', s.line);
      code.push(s);
      return code.length - 1;
    }
    function close(names, line) { if (names.length) emit({ op: 'scope', vars: names, line }); }
    function lower(b, context = null, active = []) {
      if (--budget < 0) throw new InputError('Too many expanded blocks.', b.line);
      const vars = active.concat(b.clear);
      for (const s of b.body) {
        if (s.op === 'buffer') continue;
        if (s.op === 'if') {
          const branch = emit({ op: 'branch', cmp: s.cmp, v: s.v, line: s.line });
          lower(s.yes, context, vars);
          const skip = s.no && emit({ op: 'jump', line: s.line });
          code[branch].target = code.length;
          if (s.no) { lower(s.no, context, vars); code[skip].target = code.length; }
        } else if (s.op === 'for') {
          const breaks = [];
          for (let j = 0; j < s.count; j++) {
            const next = [];
            lower(s.body, { next, breaks, base: vars.length }, vars);
            for (const pos of next) code[pos].target = code.length;
          }
          for (const pos of breaks) code[pos].target = code.length;
        } else if (s.op === 'continue' || s.op === 'break') {
          close(vars.slice(context.base), s.line);
          const list = s.op === 'continue' ? context.next : context.breaks;
          list.push(emit({ op: 'jump', line: s.line }));
        } else if (s.op === 'return') {
          close(vars, s.line);
          emit({ op: 'stop', line: s.line });
        } else emit(s);
      }
      close(b.clear, b.line);
    }
    lower(ast);
    emit({ op: 'stop', line: ast.line });
    return code;
  }

  return { parse, InputError };
});
