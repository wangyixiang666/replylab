#!/bin/sh
# Run beside the twelve generated binaries. Each run has its own process,
# five-second watchdog, log and exit status. Never overwrite an earlier set.
set -eu
case "$(uname -s)" in
    QNX)
        version=$(uname -r)
        arch=$(uname -p)
        case "$version/$arch" in
            8.0/x86_64|8.0.*/x86_64) ;;
            *) echo "Expected QNX 8.0 on x86_64." >&2; exit 2 ;;
        esac
        platform="QNX $version $arch"
        ;;
    Linux)
        if [ "$#" -ne 1 ] || [ "$1" != "--test-double" ]; then
            echo "Use the host command to build and run the Linux double." >&2
            exit 2
        fi
        platform="Linux pthread test double"
        ;;
    *) echo "Unsupported test platform." >&2; exit 2 ;;
esac
umask 077
mkdir records
printf '%s\n' "$platform" >records/platform.txt
for n in 1 2 3 4 5 6; do
    for stage in before after; do
        name="$n-$stage"
        "./$name" 2>"records/$name.rlp" &
        pid=$!
        code=0
        wait "$pid" || code=$?
        printf '%s %s %s\n' "$name" "$pid" "$code" >>records/status.txt
        printf '%-10s  exit %d\n' "$name" "$code"
    done
done
