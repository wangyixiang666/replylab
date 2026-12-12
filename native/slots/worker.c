/* A reservation handler in a second translation unit and a separate thread. */
#include <errno.h>
#include "service.h"
#include "replylab_probe.h"

void *reserve_frame(void *arg) {
    struct job *job = arg;
    if (job->busy) {
#ifdef DROP_BUSY
        /* Deliberate defect. The handler returned, but the client did not. */
        return NULL;
#else
        job->result = MsgError(job->id, EBUSY);
#endif
    } else {
        job->result = MsgReply(job->id, EOK, &job->slot, sizeof job->slot);
    }
    return NULL;
}
