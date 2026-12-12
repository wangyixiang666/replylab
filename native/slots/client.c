/* Separate process. No instrumentation or ReplyLab headers. */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/neutrino.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    alarm(6);
    int channel = atoi(argv[1]);
    int co = ConnectAttach(0, getppid(), channel, _NTO_SIDE_CHANNEL, 0);
    if (co == -1) { perror("ConnectAttach"); return 2; }
    int request = 7, assigned = -1;
    if (MsgSend(co, &request, sizeof request, &assigned, sizeof assigned) != 0 ||
        assigned != request) return 2;
    puts("CLAIM accepted");
    errno = 0;
    long result = MsgSend(co, &request, sizeof request, &assigned, sizeof assigned);
    int error = errno;
    (void)ConnectDetach(co);
    if (result == -1 && error == EBUSY) { puts("DUPLICATE EBUSY"); return 0; }
    if (result == -1 && error == ESRCH) { puts("DUPLICATE ESRCH"); return 1; }
    printf("Unexpected client result %ld errno %d\n", result, error);
    return 2;
}
