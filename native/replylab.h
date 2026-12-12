#ifndef REPLYLAB_H
#define REPLYLAB_H
#include <errno.h>
#include <stddef.h>
#ifdef RL_HOST
#include "oracle.h"
#else
#include <sys/neutrino.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <signal.h>
#include <stdint.h>
#endif

#define CHANNEL(n) static int n##_ch, n##_co
#define TASK(n) static void rl_body_##n(void)
#endif
