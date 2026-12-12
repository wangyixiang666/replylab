(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    const read = f => require('node:fs').readFileSync(require('node:path').join(__dirname, '../native', f), 'utf8');
    module.exports = factory(require('./checker'), read('replylab.h'), read('capture.h'), read('replylab_probe.h'));
  } else root.RSTarget = factory(root.ReplyLab, root.RSNative.header, root.RSNative.capture, root.RSNative.probe);
})(globalThis, function (C, header, capture, probe) {
  'use strict';
  function deliveryOrder(p, schedule) {
    if (!schedule || p.channels.length !== 1) return [];
    const readers = p.tasks.filter(t => t.code.some(o => o.op === 'receive'));
    if (readers.length !== 1 || readers[0].code.some(o => ['send', 'pulse'].includes(o.op))) return [];
    return C.replay(p, schedule).trace.flatMap(f => f.event?.delivery ? [f.event.delivery.sender] : []);
  }
  function emit(p, schedule, forceOrder) {
    const order = forceOrder || deliveryOrder(p, schedule);
    const text = p.src.slice(0,p.header.start) + p.src.slice(p.header.end);
    const setup = p.channels.map((n, i) => '    ' + n + '_co = ' + n + '_ch = ' + i + ';');
    const run = p.channels.map(n => '    rl_open(&' + n + '_ch, &' + n + '_co);');
    const close = p.channels.map(n => '    ConnectDetach(' + n + '_co);\n    ChannelDestroy(' + n + '_ch);');
    return [
      '/* ReplyLab | QNX SDP 8.0 | qcc -Vgcc_ntox86_64 -std=gnu11 -o litmus litmus.c',
      ' * ' + (order.length ? 'Producer admission order: ' + order.map(i => p.tasks[i].name).join(' -> ') : 'Free-running test. No forced delivery order.'),
      ' * A 5 s watchdog bounds the experiment, not the kernel scheduling latency. */',
      header.trim(),
      '#ifndef RL_HOST',
      'static const int rl_count = ' + order.length + ';',
      'static const int rl_order[] = {' + (order.length ? order.join(', ') : '-1') + '};',
      capture.trim(),
      probe.trim(),
      '#endif',
      '#line 1 "slice.c"',
      text,
      '#line 1 "driver.c"',
      'static void (*rl_tasks[])(void) = {' + p.tasks.map(t => 'rl_body_' + t.name).join(', ') + '};',
      'enum { RL_NTASKS = ' + p.tasks.length + ' };',
      '#ifdef RL_HOST',
      'int main(void) {',
      ...setup,
      '    return rl_oracle(rl_tasks, RL_NTASKS);',
      '}',
      '#else',
      'static void rl_timeout(int sig) {',
      '    (void)sig;',
      '    static const char msg[] = "RL watchdog expired\\n";',
      '    ssize_t written = write(2, msg, sizeof(msg) - 1);',
      '    (void)written;',
      '    _exit(124);',
      '}',
      'static void rl_open(int *ch, int *co) {',
      '    *ch = ChannelCreate(_NTO_CHF_PRIVATE | _NTO_CHF_FIXED_PRIORITY);',
      '    if (*ch == -1) { perror("ChannelCreate"); exit(2); }',
      '    *co = ConnectAttach(0, 0, *ch, _NTO_SIDE_CHANNEL, 0);',
      '    if (*co == -1) { perror("ConnectAttach"); exit(2); }',
      '}',
      'static void *rl_task(void *arg) {',
      '    rl_id = *(int *)arg;',
      '    rl_tasks[rl_id]();',
      '    rl_note("done", 0, 0);',
      '    return NULL;',
      '}',
      'int main(void) {',
      '    int ids[RL_NTASKS];',
      '    pthread_t th[RL_NTASKS];',
      ...run,
      '    if (signal(SIGALRM, rl_timeout) == SIG_ERR) return 2;',
      '    replylab_begin();',
      '    alarm(5);',
      '    for (int i = 0; i < RL_NTASKS; ++i) {',
      '        ids[i] = i;',
      '        if (pthread_create(&th[i], NULL, rl_task, ids + i)) return 2;',
      '    }',
      '    for (int i = 0; i < RL_NTASKS; ++i) if (pthread_join(th[i], NULL)) return 2;',
      '    alarm(0);',
      '    replylab_end();',
      ...close,
      '    return 0;',
      '}',
      '#endif', ''
    ].join('\n');
  }
  return { emit, deliveryOrder };
});
