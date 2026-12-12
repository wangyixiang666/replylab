#include "replylab.h"

CHANNEL(data);

TASK(sensor) {
    MsgSend(data_co, "A", 2, NULL, 0);
}

TASK(clock_tick) {
    MsgSendPulse(data_co, -1, _PULSE_CODE_MINAVAIL, 7);
}

TASK(display) {
    struct _pulse evt;
    for (int n = 0; n < 2; ++n) {
        rcvid_t key = MsgReceive(data_ch, &evt, sizeof evt, NULL);
        MsgReply(key, EOK, NULL, 0);
    }
}
