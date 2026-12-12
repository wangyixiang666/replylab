#include "replylab.h"

CHANNEL(catalog);
CHANNEL(preview);

TASK(indexer) {
    struct _pulse packet;
    rcvid_t job = MsgReceive(catalog_ch, &packet, sizeof packet, NULL);
    MsgSend(preview_co, "A", 2, NULL, 0);
    MsgReply(job, EOK, NULL, 0);
}

TASK(renderer) {
    struct _pulse packet;
    MsgSend(catalog_co, "B", 2, NULL, 0);
    rcvid_t thumb = MsgReceive(preview_ch, &packet, sizeof packet, NULL);
    MsgReply(thumb, EOK, NULL, 0);
}
