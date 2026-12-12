#!/bin/sh
set -eu
cd /proc/boot
echo 'RL-SERIAL-BEGIN'
echo "RL-PLATFORM $(toybox uname -s) $(toybox uname -r) $(toybox uname -m) $(toybox uname -p)"
for n in before after 1-before 1-after 2-before 2-after 3-before 3-after 4-before 4-after 5-before 5-after 6-before 6-after; do
    echo "RL-START $n"
    ./$n 2>&1 &
    p=$!
    status=0
    if [ "$n" = before ]; then
        toybox sleep 1
        pidin -p "$p" threads >/dev/shmem/snapshot 2>/dev/null || :
    fi
    wait "$p" || status=$?
    echo "RL-EXIT $n $p $status"
    if [ "$n" = before ] && [ -s /dev/shmem/snapshot ]; then
        echo 'RL-TIDS'
        toybox cat /dev/shmem/snapshot
        echo 'RL-ENDTIDS'
    fi
done
echo 'RL-SERIAL-END'
