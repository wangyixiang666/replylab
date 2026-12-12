#ifndef REPLYLAB_SLOT_SERVICE_H
#define REPLYLAB_SLOT_SERVICE_H
#include <sys/neutrino.h>

struct job {
    rcvid_t id;
    int slot;
    int busy;
    int result;
};

void *reserve_frame(void *arg);

#endif
