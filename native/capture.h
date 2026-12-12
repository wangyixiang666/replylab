/* QNX 8.0 only. Gate producer admission in a single-channel, single-reader
 * litmus test. Advance only when the real MsgReceive returns. No sleeps. */
static _Thread_local int rl_id;
static pthread_mutex_t rl_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t rl_change = PTHREAD_COND_INITIALIZER;
static int rl_pos, rl_busy;

static void rl_admit(void) {
    pthread_mutex_lock(&rl_lock);
    while (rl_pos < rl_count && (rl_busy || rl_order[rl_pos] != rl_id))
        pthread_cond_wait(&rl_change, &rl_lock);
    if (rl_pos < rl_count) rl_busy = 1;
    pthread_mutex_unlock(&rl_lock);
}
static void rl_note(const char *op, int line, long long value) {
    fprintf(stderr, "RL %d %d %s %lld\n", rl_id, line, op, value);
}
static long rl_send(int c, const void *s, size_t n, void *r, size_t m, int line) {
    rl_admit();
    rl_note("send", line, c);
    errno = 0;
    long rc = MsgSend(c, s, n, r, m);
    int err = errno;
    rl_note("return", line, rc == -1 ? -err : rc);
    return rc;
}
static int rl_pulse(int co, int priority, int code, long value, int line) {
    rl_admit();
    rl_note("pulse", line, co);
    if (MsgSendPulse(co, priority, code, value) == -1) { perror("MsgSendPulse"); exit(2); }
    return 0;
}
static void rl_after_receive(void) {
    pthread_mutex_lock(&rl_lock);
    if (rl_pos < rl_count) {
        rl_pos++;
        rl_busy = 0;
        pthread_cond_broadcast(&rl_change);
    }
    pthread_mutex_unlock(&rl_lock);
}
#define REPLYLAB_IMPLEMENTATION
#define RLP_AFTER_RECEIVE rl_after_receive
#define MsgSend(...) rl_send(__VA_ARGS__, __LINE__)
#define MsgSendPulse(...) rl_pulse(__VA_ARGS__, __LINE__)
