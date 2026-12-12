#!/bin/sh
# Run on the target, in the directory containing both exported executables.
set -eu
if [ "$#" -gt 1 ]; then
    echo "Usage: sh run-pair.sh [NEW_DIR]" >&2
    exit 2
fi
out=${1:-pair-run}
case "$out" in -*) out=./$out ;; esac
if [ ! -x ./before ] || [ ! -x ./after ]; then
    echo "Expected executable files ./before and ./after." >&2
    exit 2
fi

system=$(uname -s)
release=$(uname -r)
machine=$(uname -m)
processor=$(uname -p)
case "$system/$release/$processor" in
    QNX/8.0/x86_64|QNX/8.0.*/x86_64) ;;
    *) echo "Expected QNX 8.0 on x86_64, got $system $release $processor." >&2; exit 2 ;;
esac
umask 077
mkdir "$out" || exit 2
printf '%s %s %s %s\n' "$system" "$release" "$machine" "$processor" >"$out/uname.txt"

./before 2>"$out/before.rlp" &
pid=$!
# This optional snapshot samples the wait. Only the C driver gates delivery.
if command -v pidin >/dev/null 2>&1; then
    (sleep 1 && pidin -p "$pid" threads) >"$out/before.threads" ||
        echo "No usable pidin snapshot. Continuing with the raw logs." >&2
fi
before=0
wait "$pid" || before=$?
printf 'before %s %s\n' "$pid" "$before" >"$out/status.txt"

./after 2>"$out/after.rlp" &
pid=$!
after=0
wait "$pid" || after=$?
printf 'after %s %s\n' "$pid" "$after" >>"$out/status.txt"
printf 'Captured %s (before %s, after %s). Verify the directory on the host.\n' "$out" "$before" "$after"
[ "$before" -eq 124 ] && [ "$after" -eq 0 ]
