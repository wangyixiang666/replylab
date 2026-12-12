/* ReplyLab diagnostic probe for QNX 8.0.
 * In one C translation unit: #define REPLYLAB_IMPLEMENTATION
 * In every monitored C unit: include this file after the system headers.
 * Call replylab_begin() before starting work and replylab_end() after joins.
 * For lab tests only. Synchronous tracing perturbs timing. */
#ifndef REPLYLAB_PROBE_H
#define REPLYLAB_PROBE_H
#include <sys/neutrino.h>
#include <time.h>
#include <stdint.h>
#include <errno.h>
#include <pthread.h>
#include <stdio.h>
#include <unistd.h>

void replylab_begin(void);
void replylab_end(void);
rcvid_t rlp_take(int, void *, size_t, struct _msg_info *, const char *, int);
int rlp_send_reply(rcvid_t, long, const void *, size_t, const char *, int);
int rlp_send_error(rcvid_t, int, const char *, int);

#ifdef REPLYLAB_IMPLEMENTATION
static unsigned long long rlp_seq;

/* stderr's stream lock orders completion records with later ID reuse.
 * Never hold the lock across MsgReceive. No client data is read or logged. */
static void rlp_log(const char *op, long long value, const char *file, int line) {
    struct timespec ts = {0, 0};
    const char *base = file;
    for (const char *c = file; *c; ++c)
        if (*c == '/' || *c == '\\') base = c + 1;
    (void)clock_gettime(CLOCK_MONOTONIC, &ts);
    fprintf(stderr, "RLP1 %llu %ld %llu %llu %s %lld %d %s\n",
            ++rlp_seq, (long)getpid(), (unsigned long long)(uintptr_t)pthread_self(),
            (unsigned long long)ts.tv_sec * 1000000000ULL + (unsigned long long)ts.tv_nsec,
            op, value, line, base);
}
void replylab_begin(void) {
    int e = errno;
    flockfile(stderr);
    rlp_seq = 0;
    rlp_log("BEGIN", 0, "-", 0);
    funlockfile(stderr);
    errno = e;
}
void replylab_end(void) {
    int e = errno;
    flockfile(stderr);
    rlp_log("END", 0, "-", 0);
    funlockfile(stderr);
    errno = e;
}
rcvid_t rlp_take(int ch, void *p, size_t n, struct _msg_info *info,
                 const char *file, int line) {
    rcvid_t id = MsgReceive(ch, p, n, info);
    int e = errno;
    flockfile(stderr);
    if (id == -1) rlp_log("RECV_ERR", e, file, line);
    else rlp_log(id ? "RECV" : "PULSE", (long long)id, file, line);
    funlockfile(stderr);
#ifdef RLP_AFTER_RECEIVE
    if (id != -1) RLP_AFTER_RECEIVE();
#endif
    errno = e;
    return id;
}
int rlp_send_reply(rcvid_t id, long status, const void *p, size_t n,
                   const char *file, int line) {
    int old = errno;
    flockfile(stderr);
    errno = old;
    int rc = MsgReply(id, status, p, n);
    int e = errno;
    rlp_log(rc == -1 ? "REPLY_ERR" : "REPLY", (long long)id, file, line);
    funlockfile(stderr);
    errno = e;
    return rc;
}
int rlp_send_error(rcvid_t id, int error, const char *file, int line) {
    int old = errno;
    flockfile(stderr);
    errno = old;
    int rc = MsgError(id, error);
    int e = errno;
    rlp_log(rc == -1 ? "ERROR_ERR" : "ERROR", (long long)id, file, line);
    funlockfile(stderr);
    errno = e;
    return rc;
}
#endif
#define MsgReceive(...) rlp_take(__VA_ARGS__, __FILE__, __LINE__)
#define MsgReply(...) rlp_send_reply(__VA_ARGS__, __FILE__, __LINE__)
#define MsgError(...) rlp_send_error(__VA_ARGS__, __FILE__, __LINE__)
#endif
