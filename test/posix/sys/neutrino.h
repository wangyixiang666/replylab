/* Test double only. Deliberately isolated from every QNX build.
   Exercises generated pthread control flow with real blocking on Linux.
   Does not model kernel ABI, priorities, copying or return-code details. */
#ifndef RL_POSIX_DOUBLE
#define RL_POSIX_DOUBLE
#ifndef REPLYLAB_LINUX_TEST
#error "Use only with the ReplyLab Linux integration test"
#endif
#include <assert.h>
#include <pthread.h>
#include <errno.h>
#include <stddef.h>
#define EOK 0
#define _NTO_CHF_PRIVATE 1
#define _NTO_CHF_FIXED_PRIORITY 2
#define _NTO_SIDE_CHANNEL 4
#define _PULSE_CODE_MINAVAIL 1
typedef long long rcvid_t;
struct _pulse { char bytes[32]; };
struct _msg_info { int unused; };
enum { MAX_CALLS=2048 };
static pthread_mutex_t sim_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t sim_change = PTHREAD_COND_INITIALIZER;
static int sim_nch, sim_nid;
static int sim_read[8], sim_write[8], sim_ids[8][MAX_CALLS];
static int sim_received[MAX_CALLS+1], sim_finished[MAX_CALLS+1];
static inline int ChannelCreate(unsigned flags) {
    assert(flags==3 && sim_nch<8); return ++sim_nch;
}
static inline int ConnectAttach(int nd,int pid,int ch,int index,int flags) {
    assert(!nd && !pid && ch>0 && index==4 && !flags); return ch;
}
static inline int ChannelDestroy(int ch) { return ch>0 ? 0 : -1; }
static inline int ConnectDetach(int co) { return co>0 ? 0 : -1; }
static inline int sim_enqueue(int channel,int pulse) {
    pthread_mutex_lock(&sim_lock);
    int ch=channel-1, id=pulse ? 0 : ++sim_nid;
    assert(ch>=0 && ch<8 && id<=MAX_CALLS && sim_write[ch]<MAX_CALLS);
    sim_ids[ch][sim_write[ch]++]=id;
    pthread_cond_broadcast(&sim_change);
    while (id && !sim_finished[id]) pthread_cond_wait(&sim_change,&sim_lock);
    int error=sim_finished[id]>1 ? sim_finished[id]-1 : 0;
    pthread_mutex_unlock(&sim_lock);
    if (error) { errno=error;return -1; }
    return 0;
}
static inline long MsgSend(int c,const void *s,size_t n,void *r,size_t m) {
    (void)s;(void)n;(void)r;(void)m;
    return sim_enqueue(c,0);
}
static inline int MsgSendPulse(int c,int pri,int code,long val) {
    (void)pri;(void)code;(void)val;
    return sim_enqueue(c,1);
}
static inline rcvid_t MsgReceive(int channel,void *buf,size_t n,struct _msg_info *info) {
    assert(buf && n>=sizeof(struct _pulse)); (void)info;
    pthread_mutex_lock(&sim_lock);
    int ch=channel-1;
    while (sim_read[ch]==sim_write[ch]) pthread_cond_wait(&sim_change,&sim_lock);
    int id=sim_ids[ch][sim_read[ch]++];
    sim_received[id]=1;
    pthread_mutex_unlock(&sim_lock);
    return id;
}
static inline int sim_finish(rcvid_t id,int err) {
    pthread_mutex_lock(&sim_lock);
    if (id<1 || id>sim_nid || !sim_received[id] || sim_finished[id]) {
        pthread_mutex_unlock(&sim_lock);
        errno=ESRCH;
        return -1;
    }
    sim_finished[id]=1+err;
    pthread_cond_broadcast(&sim_change);
    pthread_mutex_unlock(&sim_lock);
    return 0;
}
static inline int MsgReply(rcvid_t id,long status,const void *msg,size_t n) {
    (void)status;(void)msg;(void)n;
    return sim_finish(id,0);
}
static inline int MsgError(rcvid_t id,int error) { return sim_finish(id,error); }
#endif
