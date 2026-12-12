#include "replylab.h"

CHANNEL(frames);

TASK(camera) {
    MsgSend(frames_co, "C", 2, NULL, 0);
}

TASK(lidar) {
    MsgSend(frames_co, "L", 2, NULL, 0);
}

TASK(timer) {
    MsgSendPulse(frames_co, -1, _PULSE_CODE_MINAVAIL, 1);
}

TASK(fusion) {
    struct _pulse packet;
    rcvid_t pending = 0;
    for (int i = 0; i < 3; ++i) {
        rcvid_t id = MsgReceive(frames_ch, &packet, sizeof packet, NULL);
        if (id == 0) {
            pending = 0;
            continue;
        }
        if (pending == 0) {
            pending = id;
        } else {
            MsgReply(pending, EOK, NULL, 0);
            MsgReply(id, EOK, NULL, 0);
            pending = 0;
        }
    }
}
