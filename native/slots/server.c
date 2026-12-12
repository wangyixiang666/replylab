/* QNX OS 8.0 lab. Run on an isolated test target with public channel support.
 * The server starts a client process. Only the server loads the probe.
 * One request at a time keeps the worker handoff independent of timing. */
#include <errno.h>
#include <process.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
#include "service.h"

#define REPLYLAB_IMPLEMENTATION
#include "replylab_probe.h"

static int fail(const char *what) {
    perror(what);
    return 2;
}

static int serve(int channel, pid_t client) {
    int held = -1;
    for (int n = 0; n < 2; ) {
        union { int slot; struct _pulse pulse; } request;
        struct _msg_info info;
        rcvid_t id = MsgReceive(channel, &request, sizeof request, &info);
        if (id == -1) return fail("MsgReceive");
        if (id == 0) continue;
        if (info.pid != client || info.srcmsglen != sizeof request.slot) {
            if (MsgError(id, EINVAL) == -1) return fail("MsgError");
            continue;
        }
        struct job job = {id, request.slot, held == request.slot, 0};
        pthread_t worker;
        int err = pthread_create(&worker, NULL, reserve_frame, &job);
        if (err) { errno = err; return fail("pthread_create"); }
        err = pthread_join(worker, NULL);
        if (err) { errno = err; return fail("pthread_join"); }
        if (job.result != 0) return 2;
        held = request.slot;
        ++n;
    }
    return 0;
}

int main(void) {
    alarm(8);
    int channel = ChannelCreate(_NTO_CHF_FIXED_PRIORITY);
    if (channel == -1) return fail("ChannelCreate");
    char number[32];
    snprintf(number, sizeof number, "%d", channel);
    pid_t client = spawnl(P_NOWAIT, "./slot-client", "slot-client", number, (char *)NULL);
    if (client == -1) return fail("spawnl");
    printf("SERVER %ld CLIENT %ld\n", (long)getpid(), (long)client);
    fflush(stdout);
    replylab_begin();
    int rc = serve(channel, client);
    replylab_end();
    /* End the measurement before teardown. A dropped request will be
       released by channel destruction, not by an application response. */
    if (ChannelDestroy(channel) == -1) return fail("ChannelDestroy");
    int child;
    if (waitpid(client, &child, 0) == -1) return fail("waitpid");
    if (rc || !WIFEXITED(child)) return 2;
    return WEXITSTATUS(child);
}
