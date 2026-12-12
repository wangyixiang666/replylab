#include "replylab.h"

CHANNEL(jobs);

TASK(producer) {
    for (int j = 0; j < 2; ++j) {
        MsgSend(jobs_co, "X", 2, NULL, 0);
    }
}

TASK(worker_a) {
    struct _pulse p;
    rcvid_t id = MsgReceive(jobs_ch, &p, sizeof p, NULL);
    MsgReply(id, EOK, NULL, 0);
}

TASK(worker_b) {
    struct _pulse p;
    rcvid_t id = MsgReceive(jobs_ch, &p, sizeof p, NULL);
    MsgError(id, EAGAIN);
}
