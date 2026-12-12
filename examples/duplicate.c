#include "replylab.h"

CHANNEL(cache);

TASK(request) {
    MsgSend(cache_co, "A", 2, NULL, 0);
}

TASK(storage) {
    struct _pulse evt;
    rcvid_t key = MsgReceive(cache_ch, &evt, sizeof evt, NULL);
    rcvid_t saved = key;
    MsgError(key, EBUSY);
    MsgReply(saved, EOK, NULL, 0);
}
