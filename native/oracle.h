/* Test-only Linux oracle. Each coroutine is an actual compiled C task.
 * No parser, symbolic aliases, instruction graph or JS scheduling here.
 * A prefix is replayed from fresh stacks on every DFS branch. */
#ifndef REPLYLAB_ORACLE_H
#define REPLYLAB_ORACLE_H
#include <ucontext.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <assert.h>
#define EOK 0
#define _PULSE_CODE_MINAVAIL 1
typedef int rcvid_t;
struct _pulse { unsigned char bytes[32]; };
enum { RL_MAX = 8, RL_DEPTH = 2048, RL_STACK = 65536 };
enum rl_mode { RUN, SEND, RECV, REPLY, FINISHED };
enum rl_action { PUSH, TAKE, PULSE, RELEASE, REJECT };
struct rl_thread {
    ucontext_t ctx;
    void (*run)(void);
    enum rl_mode mode;
    enum rl_action action;
    int channel, token, result;
};
struct rl_slot { int actor, id; };
struct rl_fifo { struct rl_slot data[RL_DEPTH]; int start, len; };
static struct rl_fifo rl_queue[RL_MAX], rl_waiters[RL_MAX];
static struct rl_thread rl_t[RL_MAX];
static ucontext_t rl_dispatch;
static unsigned char rl_stack[RL_MAX][RL_STACK];
static int rl_actor, rl_sequence, rl_n, rl_max_runs, rl_runs;
static char rl_path[RL_DEPTH + 1];

static void rl_push(struct rl_fifo *q, int actor, int id) {
    assert(q->start + q->len < RL_DEPTH);
    q->data[q->start + q->len++] = (struct rl_slot){actor,id};
}
static struct rl_slot rl_pop(struct rl_fifo *q) {
    assert(q->len > 0);
    q->len--;
    return q->data[q->start++];
}
static void rl_resume(int actor) {
    rl_actor = actor;
    rl_t[actor].mode = RUN;
    if (swapcontext(&rl_dispatch, &rl_t[actor].ctx)) abort();
}
static int rl_call(enum rl_action action, int channel, int token) {
    struct rl_thread *t = &rl_t[rl_actor];
    t->action = action;
    t->channel = channel;
    t->token = token;
    if (swapcontext(&t->ctx, &rl_dispatch)) abort();
    return t->result;
}
/* Inline definitions keep empty-API slices warning free. No payload data
 * is inspected by the fragment. The compiler still typechecks every call. */
static inline long MsgSend(int co, const void *s, size_t n, void *r, size_t m) {
    (void)s; (void)n; (void)r; (void)m;
    return rl_call(PUSH, co, 0);
}
static inline int MsgSendPulse(int co, int priority, int code, long value) {
    (void)priority; (void)code; (void)value;
    return rl_call(PULSE, co, 0);
}
static inline rcvid_t MsgReceive(int ch, void *r, size_t n, void *info) {
    (void)r; (void)n; (void)info;
    return rl_call(TAKE, ch, 0);
}
static inline int MsgReply(rcvid_t id, long status, const void *p, size_t n) {
    (void)status; (void)p; (void)n;
    return rl_call(RELEASE, 0, id);
}
static inline int MsgError(rcvid_t id, int err) {
    (void)err;
    return rl_call(REJECT, 0, id);
}
static void rl_enter(void) {
    struct rl_thread *t = &rl_t[rl_actor];
    t->run();
    t->mode = FINISHED;
}
static void rl_init(int i) {
    struct rl_thread *t = &rl_t[i];
    if (getcontext(&t->ctx)) abort();
    t->ctx.uc_stack.ss_sp = rl_stack[i];
    t->ctx.uc_stack.ss_size = sizeof(rl_stack[i]);
    t->ctx.uc_link = &rl_dispatch;
    makecontext(&t->ctx, rl_enter, 0);
    rl_resume(i);
}
static void rl_receive(int dest, struct rl_slot slot) {
    if (slot.id) rl_t[slot.actor].mode = REPLY;
    rl_t[dest].result = slot.id;
    rl_resume(dest);
}
static int rl_run_step(int a) {
    struct rl_thread *t = &rl_t[a];
    struct rl_fifo *q = &rl_queue[t->channel];
    struct rl_fifo *w = &rl_waiters[t->channel];
    assert(t->mode == RUN);
    if (t->action == TAKE) {
        if (q->len) rl_receive(a, rl_pop(q));
        else { rl_push(w, a, 0); t->mode = RECV; }
    } else if (t->action == PUSH || t->action == PULSE) {
        int id = t->action == PUSH ? ++rl_sequence : 0;
        if (id) { t->mode = SEND; t->token = id; }
        if (w->len) rl_receive(rl_pop(w).actor, (struct rl_slot){a,id});
        else rl_push(q, a, id);
        if (!id) rl_resume(a);
    } else {
        if (!t->token) return 'Z';
        int sender = 0;
        while (sender < rl_n && (rl_t[sender].mode != REPLY || rl_t[sender].token != t->token)) sender++;
        if (sender == rl_n) return 'X';
        rl_t[sender].result = t->action == REJECT ? -1 : 0;
        rl_resume(sender);
        rl_resume(a);
    }
    return 0;
}
static void rl_walk(int length) {
    assert(length <= RL_DEPTH);
    if (++rl_runs > rl_max_runs) { fputs("oracle budget reached\n", stderr); exit(3); }
    rl_sequence = 0;
    memset(rl_queue, 0, sizeof(rl_queue));
    memset(rl_waiters, 0, sizeof(rl_waiters));
    for (int i = 0; i < rl_n; i++) rl_init(i);
    int error = 0;
    for (int j = 0; j < length; j++) {
        error = rl_run_step(rl_path[j] - '0');
        if (error) break;
    }
    rl_path[length] = '\0';
    if (error) { printf("%s %c\n", rl_path, error); return; }
    int ready = 0, blocked = 0, queued = 0;
    for (int i = 0; i < rl_n; i++) {
        if (rl_t[i].mode == RUN) ready |= 1 << i;
        else if (rl_t[i].mode != FINISHED) blocked++;
    }
    for (int i = 0; i < RL_MAX; i++) queued += rl_queue[i].len;
    if (!ready) {
        printf("%s %c\n", rl_path, blocked ? 'B' : queued ? 'Q' : 'P');
        return;
    }
    assert(length < RL_DEPTH);
    for (int i = 0; i < rl_n; i++) if (ready & (1 << i)) {
        rl_path[length] = (char)('0' + i);
        rl_walk(length + 1);
    }
}
static int rl_oracle(void (**tasks)(void), int count) {
    rl_n = count;
    for (int i = 0; i < count; i++) rl_t[i].run = tasks[i];
    rl_max_runs = 200000;
    rl_walk(0);
    return 0;
}
#endif
