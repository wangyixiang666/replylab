# Reproduce a delivery order on QNX 8.0

The host workbench runs on Windows or Linux without a target. This optional experiment requires a licensed **QNX SDP 8.0** development environment and a **QNX OS 8.0 x86-64** target on supported hardware or in a VM. We compiled the pairing example with `qcc` and ran it on QNX OS 8.0.0 in QEMU. The [serial guide](serial.md) reproduces this exact experiment in a self-contained boot image. The steps below also work with an existing target that has a writable filesystem.

## Generate a pair

In **Sensor pairing**, choose **Export → QNX test pair**. Extract the ZIP into a new folder. The archive contains two standalone programs, two editable slices, a JSON replay and build instructions. Use the filenames from the ZIP when compiling in the extracted directory.

For the six recorded orders, both C files match the current row of the [order study](order-study.md), even if you change rows after **Apply & replay**. Open **QNX run** to check the selected cell. Each row specifies all three producers.

The separate [thread experiment](https://wangyixiang666.github.io/replylab/#codelab/target) uses the default failing prefix. Choose **Build & run** there or use the CLI below. It gates the camera and timer, leaving only the lidar to send. The resulting order matches row 2, with a distinct pair of source hashes.

Run the first command separately. Exit 1 is the expected diagnostic for the original slice. Use a fresh directory.

```sh
node cli.js check examples/pair.c --out out/incident
```

The two exported files already contain the C tasks, private channel setup, admission gate, recording header, pthread driver and watchdog. They take no dependencies on the test directory when built for QNX.

## Build on the development host

Activate the SDP using its environment script. On Linux the typical command is `source ~/qnx800/qnxsdp-env.sh`. On Windows run the installed `qnxsdp-env.bat` in a command prompt. Check your installed compiler targets with `qcc -V`.

```sh
qcc -Vgcc_ntox86_64 -std=gnu11 -o before out/incident/before.c
qcc -Vgcc_ntox86_64 -std=gnu11 -o after out/incident/after.c
```

Do not define RL_HOST or REPLYLAB_LINUX_TEST. Never add the Linux double's include directory to a native build. Review the source before compiling a test from another person.

[QNX development setup](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxsdp.quickstart/topic/install_host.html) · [qcc reference](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html) · [VM options and supported hosts](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkqnximage.html)

## Run on a disposable test target

Transfer both binaries to a writable, executable directory on your QNX target using your usual deployment mechanism. Run them separately.

```sh
./before 2>before.rlp
echo $?
./after 2>after.rlp
echo $?
```

### Observations from the QNX OS 8.0.0 guest

* The camera arrives first. The gate advances after the actual receive returns. The timer enters next. The remaining producer is free to send after the second receive. Both binaries use the same gated prefix.
* The original hit its five-second watchdog and exited with 124. Inspect the two positive receive IDs, the intervening pulse and the missing replies. A watchdog expiry alone cannot diagnose a deadlock. The [thread exercise](https://wangyixiang666.github.io/replylab/#codelab/target) shows the separate sample of thread states.
* The patched binary recorded two positive IDs, the same zero, two successful replies, an END marker and exit 0. Verify every client return and the absence of API failures in your own run.

The generator uses [ChannelCreate](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html) with private and fixed-priority flags. [ConnectAttach](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/connectattach.html) uses a local side channel. The producer gate applies only to a single channel with one receiver that never sends. Other examples run freely. The gate constrains delivery order and cannot reproduce all scheduler decisions.

## Collect and check the default pairing experiment

For the unmodified pairing example with the camera first and the timer second, copy [run-pair.sh](../scripts/run-pair.sh) alongside both executables on the target. The script checks the system, release and processor reported by [uname](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/u/uname-target.html). It creates a new directory and saves both logs, process IDs and exit codes. When available, [pidin](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/p/pidin.html) takes an extra snapshot during the first run.

~~~sh
chmod +x before after
sh run-pair.sh pair-run
~~~

Copy the resulting directory back to the repository root on the host. Check the records together.

~~~sh
node scripts/verify-pair.js pair-run --json
~~~

| Observation | Original | Repaired |
| --- | --- | --- |
| Driver exit | 124 with watchdog marker | 0 with END marker |
| Successful client returns | 0 | 2 |
| Tasks finished | Timer and fusion only | All four |
| Server capture | Two open requests, incomplete session | Two replies, balanced session |
| Model comparison | First 2 of 3 events before the model stops at the reset | All 5 events |

The [pair verifier](../scripts/verify-pair.js) checks the actual sender admission records alongside the server events. The general capture reader sees only the server events, so the same receive IDs can fit two possible sensor orders. A consistent record cannot authenticate the platform or the binaries. Retain the source revision, build transcript and original logs with any reported measurements.

## Read the logs on the host

Copy one process session per file back to the host. Open **Captures → Open log**, or run the following commands individually.

```sh
node cli.js audit before.rlp
node cli.js audit after.rlp --json
```

A log with a missing END marker is **unknown**. A closed stream with open requests or failed calls needs review. A balanced capture covers only observed requests.

## Add the probe to an existing C service

[Follow a request across two C files](slots.md) in a working example. Compare the [QNX recording](https://wangyixiang666.github.io/replylab/#slots) with the output of a separate client, then download the source kit. Open a local probe log and choose **Thread handoffs** when a different thread answered a recorded receive.

The [recording header](../native/replylab_probe.h) is independent of the C fragment parser. In each participating translation unit, include it after platform headers and before the instrumented calls. Define REPLYLAB_IMPLEMENTATION in exactly one translation unit.

```c
#include <sys/neutrino.h>
#define REPLYLAB_IMPLEMENTATION
#include "replylab_probe.h"
```

Call `replylab_begin()` once before starting the workers and `replylab_end()` once after joining them. Redirect stderr to a file for one process session. The probe wraps direct calls to MsgReceive, MsgReply and MsgError. It does not intercept vector variants, already compiled libraries or function pointers. Never infer a full accounting if your service uses other routes.

Each RLP1 record carries a sequence number, process and thread IDs, monotonic timestamp in nanoseconds, operation, value, line and source basename. The value is the receive ID except for a failed receive, where it is errno. Payloads are never read for tracing. Treat logs as diagnostic data. Inspect them before sharing. The stream lock and writes perturb scheduling. Use the probe only in lab builds, away from deadline-critical operation.
