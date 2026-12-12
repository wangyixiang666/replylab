# Reproduce a delivery order on QNX 8.0

The host workbench runs on Windows or Linux without a target. This optional experiment requires a licensed **QNX SDP 8.0** development environment and a **QNX OS 8.0 x86-64** target on supported hardware or in a VM. The target path has been exercised against the Linux test double. Native compilation and execution remain unverified.

## Generate a pair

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

Expected behavior for this example, subject to native validation:

* The camera arrives first. The gate advances after the actual receive returns. The timer enters next. The remaining producer is free to send after the second receive. Both binaries use the same gated prefix.
* The original is expected to hit a five-second watchdog and exit 124. Inspect the two positive receive IDs, the intervening pulse and any missing replies. A watchdog expiry alone cannot diagnose a deadlock.
* The patched binary should record two positive IDs, the same zero, two successful replies, an END marker and exit 0. Verify every client return and the absence of API failures.

The generator uses [ChannelCreate](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html) with private and fixed-priority flags. [ConnectAttach](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/connectattach.html) uses a local side channel. The producer gate applies only to a single channel with one receiver that never sends. Other examples run freely. The gate constrains delivery order and cannot reproduce all scheduler decisions.

## Read the logs on the host

Copy one process session per file back to the host. Open **Captures → Open log**, or run the following commands individually.

```sh
node cli.js audit before.rlp
node cli.js audit after.rlp --json
```

A log with a missing END marker is **unknown**. A closed stream with open requests or failed calls needs review. A balanced capture covers only observed requests.

## Add the probe to an existing C service

The [recording header](../native/replylab_probe.h) is independent of the C fragment parser. In each participating translation unit, include it after platform headers and before the instrumented calls. Define REPLYLAB_IMPLEMENTATION in exactly one translation unit.

```c
#include <sys/neutrino.h>
#define REPLYLAB_IMPLEMENTATION
#include "replylab_probe.h"
```

Call `replylab_begin()` once before starting the workers and `replylab_end()` once after joining them. Redirect stderr to a file for one process session. The probe wraps direct calls to MsgReceive, MsgReply and MsgError. It does not intercept vector variants, already compiled libraries or function pointers. Never infer a full accounting if your service uses other routes.

Each RLP1 record carries a sequence number, process and thread IDs, monotonic timestamp in nanoseconds, operation, value, line and source basename. The value is the receive ID except for a failed receive, where it is errno. Payloads are never read for tracing. Treat logs as diagnostic data. Inspect them before sharing. The stream lock and writes perturb scheduling. Use the probe only in lab builds, away from deadline-critical operation.
