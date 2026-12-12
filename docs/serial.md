# Rebuild the QNX experiment

The [recording](../evidence/qnx/serial.txt) comes from QNX OS 8.0.0 on an emulated x86-64 PC. All 14 programs used QNX kernel IPC. No hardware sensors are required. The camera, timer and lidar are tasks in the generated C.

## Check the recording without an SDK

From a checkout with Node.js 22 or 24, choose a fresh output folder.

```sh
node scripts/serial.js evidence/qnx/serial.txt replay-results
node scripts/verify-pair.js replay-results/pair-run
node scripts/order-study.js verify replay-results/study.json
```

For a quick inspection, open the [thread exercise](https://wangyixiang666.github.io/replylab/#codelab/target). **View log** shows the first two processes. Its download contains all 14 runs and is identical to `evidence/qnx/serial.txt`.

Open [Captures](https://wangyixiang666.github.io/replylab/#runs/2-before) and compare the two cells for **camera → timer → lidar**. To inspect your own capture, select **Repeat → Choose files** and select all 14 files in `replay-results/records`. The separate pair in `pair-run` can also be checked in the reply ledger, one .rlp file at a time.

## Read the sample

* Get the first two programs from **Codelab → On target → Build & run**. The gate holds the timer until the camera receive returns, then releases the lidar after the pulse. The server finishes after a receive, a pulse and another receive. Both sends are still outstanding.
* Look between `RL-TIDS` and `RL-ENDTIDS`. A sample taken one second into the first run caught threads 2 and 3 in REPLY with thread 5 already DEAD. The script prints this saved sample after the process exits. The five-second watchdog accounts for exit 124.
* After the edit, the server replies to both positive receive IDs. Both clients log `return 0`, all four tasks finish and the process exits normally. The pulse requires no reply.
* The next twelve programs come from the [six-order study](order-study.md). Only `2-before` and `4-before` time out. Their two sensor orders differ. Their timer position is the same.

The recording starts at `RL-SERIAL-BEGIN` and ends at `RL-SERIAL-END`. Line endings and trailing column padding are normalized. The VM's process IDs, thread IDs, receive IDs and timestamps are intact. Each ID belongs to its own run. The [source hashes](../evidence/qnx/source-sha256.txt) identify the inputs compiled in this experiment. The verifier checks internal consistency, including driver completion. Authenticating a binary or proving a permanent hang requires additional evidence.

## Build a fresh guest

Use a licensed [QNX SDP 8.0 environment](target.md) with the x86-64 target files, Node.js and QEMU with x86 system emulation. The recorded build used a Windows SDP and QEMU 6.2 in Ubuntu 22.04 under WSL2. Start from the repository root.

```sh
node scripts/serial.js prepare qnx-lab
cd qnx-lab
```

Review the 14 generated C files, the [boot recipe](../native/serial.build) and the [guest runner](../native/exercise.sh). Compare `source-sha256.txt` with the committed list. Activate the SDP's `qnxsdp-env.bat` in a Windows command prompt and run `build.cmd` from the generated directory. On a Linux development host, source the SDP's environment script and run `sh build.sh`. Both scripts use `qcc -Vgcc_ntox86_64 -std=gnu11` and [mkifs](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkifs.html). Keep `replay.ifs` private because it contains QNX system files.

From a Linux shell in the same directory, run the following command once. Choose a fresh filename for each recording.

```sh
timeout 50 qemu-system-x86_64 -machine q35,accel=tcg -cpu max \
  -smp 2 -m 768M -display none -nic none -monitor none -no-reboot \
  -serial file:serial.txt -kernel replay.ifs
```

The guest has no disk or network adapter. It stays up after the last marker. The outer `timeout` stops the VM and returns 124 independently of the recorded process exits. On a slower host, increase the outer limit if the final marker is missing. Preserve the guest watchdog threshold when comparing runs.

Return to the repository root and extract the recording into another new directory.

```sh
node scripts/serial.js qnx-lab/serial.txt my-results
node scripts/verify-pair.js my-results/pair-run
node scripts/order-study.js verify my-results/study.json
```

Compare the outcomes, arrival orders and client returns. IDs, interleaved driver lines, sample state and timestamps can vary. A missing event or a differing result deserves investigation. Check the original serial text before repeating the run. These six input orders are separate from the [104 schedules](../evidence/README.md) exercised by the Linux oracle.
