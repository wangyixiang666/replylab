![ReplyLab. One pulse. One lost reply.](media/banner.png)

# ReplyLab

**Which message order strands a QNX 8.0 client?** ReplyLab is an offline host tool for developers who write message-passing services. It explores a finite C protocol, shows a shortest failure beside the source, tests local edits and exports paired C experiments for the target.

[Open ReplyLab](https://wangyixiang666.github.io/replylab/) · [Watch the 2-minute QNX demo](https://youtu.be/O4CIzK4C6cM) · [MIT license](LICENSE) · [Interactive codelab](https://wangyixiang666.github.io/replylab/#codelab) · [Tutorial](docs/codelab.md) · [Model](docs/model.md) · [Evidence](evidence/README.md) · [QNX target guide](docs/target.md)

## A bug you can see in a minute

Download the repository and double-click **[index.html](index.html)**. The complete workbench runs in a browser with no installation, server, credentials, QNX license or network requests.

1. In **Sensor pairing**, two clients send frames to a fusion task. A timer pulse lands between them. The highlighted assignment erases the only saved receive ID for the first client.
2. Click **Swap 2 & 3**. The same source now finishes. Open **Orders · 6** to see exactly which two orders fail.
3. Select a failing order. Click **camera → 0** or **lidar → 0** on line 23 to inspect the saved receive ID just before the reset. Close the inspector and try **Shortest**. Four calls suffice to lose the ID.
4. Open **Review fix**. Each column compares a single order before and after the edit. Select one and choose **Apply & replay**. Both clients get a reply. The checker also verifies the other orders and the previously successful schedules.
5. Select **QNX run** to see what the same source and arrival order did on QNX OS 8.0.0. The selected cell opens on the original or repaired side. Choose **Model replay** to return to that order.
6. Choose **Export → QNX test pair**. A single ZIP holds both source slices, two standalone C tests, a replayable trace and build instructions. Changing the selected order updates both C tests, including after a repair.

![ReplyLab showing the failing C assignment and the blocked camera](media/workbench.png)

A green trace says something about one execution. **All paths pass** requires closing the reachable state graph under the [stated assumptions](docs/model.md). The checker rejects unsupported syntax. A state limit never yields a passing result.

## Try to disprove the diagnosis

Move the timer to the first or last slot. Then reverse the order of the sensors. [Inspect all twelve runs](https://wangyixiang666.github.io/replylab/#runs/2-before) to see which clients returned in each compiled experiment. The unmodified service finished in four of six orders. Both timeouts put the pulse in the middle. With the reset removed, both sensors received replies in every order.

**Recorded on QNX OS 8.0.0 in QEMU.** [Read the thread snapshot](https://wangyixiang666.github.io/replylab/#codelab/target) from the [separate test pair](evidence/qnx/serial.txt). Select the clients still waiting after the server finished. Compare their wait with the repaired run, where both sends returned zero. [Rebuild the image](docs/serial.md) or check the original transcript with `node scripts/serial.js evidence/qnx/serial.txt`.

Each cell links to the recorded events, a model replay and the exact C sources. Use the platform selector to compare the [Linux pthread recordings](https://wangyixiang666.github.io/replylab/#host-runs/2-before) for the same order. [Repeat the study](docs/order-study.md) with your own runs.

**Bring your own results.** In the table, select **Repeat → Download QNX kit**. Build the twelve programs with QNX SDP 8.0 and run the included shell script on a QNX 8.0 x86-64 target. Select the 14 files from its `records` folder together. ReplyLab checks sender order, replies, client returns and process exits locally. If a run differs, inspect that log before drawing a conclusion.

## Trace a service across threads

[A camera client asks for the same slot twice.](https://wangyixiang666.github.io/replylab/#slots) Its second request reaches a worker in another source file. Before the fix the caller gets `ESRCH` only when the server destroys the channel. [After the fix](https://wangyixiang666.github.io/replylab/#slots/after) the worker sends `EBUSY` directly. Choose **Inspect fix** to see the C change or **Get C kit** to [repeat the two-process experiment](docs/slots.md) on QNX 8.0. The separate client uses no ReplyLab headers.

## What runs where

| Component | Runtime | Purpose |
| --- | --- | --- |
| Workbench | Modern desktop browser | Edit a [bounded C slice](examples/pair.c), inspect schedules, compare a proposed fix and inspect captures |
| CLI | Node.js 22 or 24, built-ins only | Gate a build, export SARIF, reproduce a trace and compare two versions |
| C oracle | Linux with GCC and glibc | Independently enumerate executions of compiled C with an IPC test double |
| Recording header | QNX 8.0 C service | Instrument direct MsgReceive, MsgReply and MsgError calls in an existing codebase |
| Exported experiment | QNX SDP 8.0, x86-64 QNX OS target | Exercise the real kernel calls with a generated pthread driver |

For sensor pairing, we built 14 C programs with QNX SDP 8.0 `qcc` for x86-64 and ran them in a two-CPU QNX guest. The frame slot experiment adds a separate client and two server builds. The six arrival orders exercise kernel IPC. The 104 schedules below belong to the bounded host model and compiled Linux oracle. This repository contains only project code, assets and results. The SDK and boot image stay on the developer’s machine.

## CLI and build

Use a terminal in the repository. The first command below **intentionally exits 1** to demonstrate the bug. Choose a new output directory each time.

```sh
node cli.js check examples/pair.c --out out/incident
node cli.js replay out/incident/trace.json
node cli.js check out/incident/patched.slice.c
node cli.js compare examples/pair.c out/incident/patched.slice.c
node cli.js audit evidence/after.rlp
node cli.js align out/incident/patched.slice.c evidence/after.rlp
```

**Which sensor sent first?** In **Captures → After → Find orders**, both camera → timer → lidar and lidar → timer → camera explain the same five logged calls. Pick a row to replay its source. An opaque receive ID alone does not identify a sensor.

For a local log, open the corresponding C slice in the workbench first. Use its original call-site line numbers and one instrumented file. Matching enumerates FIFO delivery orders for a single server and two to six one-shot producers. It checks call kinds, lines and the association of each reply or error with its receive. It ignores file names, message contents and timing. A truncated log or early model fault can explain only a prefix. Gaps, call errors and multiple server threads give an inconclusive result. Compare with `align SLICE.c CAPTURE.log --json` for machine-readable matches.

The bundle includes an offline HTML report, the state counts and proposed edit in JSON, a replayable schedule, SARIF 2.1.0 diagnostics, a patched slice if a candidate passes, and standalone target experiments. The CLI reads source as data. It does not execute input C.

| Exit | Meaning |
| --- | --- |
| 0 | Check passed, comparison accepted, trace reproduced, capture balanced or full match found |
| 1 | Protocol finding, rejected comparison, closed capture needing review or no matching order |
| 2 | Invalid input or command error |
| 3 | No definitive verdict within the search limit, incomplete capture, prefix or inconclusive match |

A successful **replay** confirms reproduction, even when the reproduced event is a fault. Use **check** to gate CI. Add `--limit 80000` for a larger graph, or `--json` for machine-readable output.

```sh
node scripts/build.js
npm test
```

The build regenerates the single-file workbench from the source, examples, target templates and recorded fixtures. There is no dependency installation step. For optional compiled checks and the browser test, see [reproduction instructions](evidence/README.md).

## Why QNX matters

A QNX client can be **SEND**-blocked before delivery and **REPLY**-blocked afterwards. A waiting receiver allows direct delivery. A pulse shares the same channel but returns zero to the receiver. That combination makes it possible to discard the only reference to a waiting client while handling an unrelated timer notification.

* [The transition system](src/checker.js) implements queued and immediate delivery, per-request obligations, aliases, settlement and finite quiescence.
* [The contrast and repair search](src/repair.js) changes the order of two enabled calls and rejects candidate edits that alter the fixed input workload or any previously successful observable schedule.
* [The QNX driver](src/target.js) creates private, fixed-priority channels and side-channel connections. [Its admission gate](native/capture.h) can reproduce an observed delivery prefix without guessed sleep intervals.
* [The probe](native/replylab_probe.h) and [capture reader](src/audit.js) provide a path for services outside the finite fragment. No message payloads are recorded.

For the kernel contracts, see the QNX 8.0 references for [MsgSend](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsend.html), [MsgReceive](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceive.html), [MsgSendPulse](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsendpulse.html), [MsgReply](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreply.html) and [MsgError](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgerror.html).

## Scope and license

The protocol model abstracts timing, data and kernel errors. Use it for protocol review and regression testing. A passing check cannot establish deadlines, payload correctness or production safety.

[MIT](LICENSE). This independent tool was developed with AI coding assistance. The finite model, generated code and measurements are available for inspection.

The four original component illustrations are included in [ui/parts](ui/parts). The embedded Latin subset of [Manrope](https://github.com/googlefonts/manrope) is distributed under the [SIL Open Font License](ui/parts/OFL.txt). Its copyright notice and license travel with each offline build.
