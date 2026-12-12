ReplyLab | One frame slot, two requests

Use a disposable QNX OS 8.0 x86-64 test target. The server creates a public
channel for its own child process, so it requires the public channel ability.
Run in an isolated lab. The eight-second alarm only bounds this example.

Build in a QNX SDP 8.0 environment in this directory. Run build.cmd from
a Windows command prompt or sh build.sh on a Linux development host.

On an existing target, put slot-client, slot-before and slot-after together
in a writable executable directory. Run these commands from that directory.

chmod +x slot-client slot-before slot-after
./slot-before 2>my-before.rlp
echo $?
./slot-after 2>my-after.rlp
echo $?

The first run exits 1 deliberately. The worker drops the duplicate request
and the client is released at channel teardown with ESRCH. The second run
exits 0. MsgError completes the duplicate with EBUSY. Open each .rlp file in
Captures. The first request succeeds in both runs. The included before.rlp
and after.rlp are reference logs extracted from recording.txt.

For a standalone QEMU guest run this in the SDP environment after building.

mkifs -v slots.build slots.ifs

Keep the resulting image private. From Linux in the same directory, use a
fresh output filename for each run.

timeout 20 qemu-system-x86_64 -machine q35,accel=tcg -cpu max -smp 2 -m 768M -display none -nic none -monitor none -no-reboot -serial file:slots.txt -kernel slots.ifs

Wait for SLOT-END. The outer timeout ends the idle guest with code 124.
From a ReplyLab checkout, run node scripts/slots.js verify PATH_TO_SLOTS_TXT
to compare both probe streams with the client results.

The recording tracks IPC completion, not buffer lifetime, message payloads
or deadlines. See https://github.com/wangyixiang666/replylab/blob/main/docs/slots.md
