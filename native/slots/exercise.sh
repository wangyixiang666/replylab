#!/bin/sh
set -eu
cd /proc/boot
echo "SLOT-BEGIN"
toybox uname -s
toybox uname -r
toybox uname -p
for stage in before after; do
    rc=0
    "./slot-$stage" >/dev/shmem/client 2>/dev/shmem/log || rc=$?
    echo "SLOT-CASE $stage $rc"
    toybox cat /dev/shmem/client
    echo "SLOT-PROBE"
    toybox cat /dev/shmem/log
    echo "SLOT-ENDCASE"
done
echo "SLOT-END"
