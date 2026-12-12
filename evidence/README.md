# Reproducible evidence

## QNX OS 8.0.0 in QEMU

The [serial excerpt](qnx/serial.txt) preserves the standalone pair, its thread sample and all twelve runs in the [order study](qnx/order-study.json). In the first run, threads 2 and 3 were REPLY-blocked and the server thread was DEAD. After the edit both sends returned zero. For the six orders the original completed four runs, the repaired program all six.

Run `node scripts/serial.js evidence/qnx/serial.txt` to check the excerpt without an SDK. The test suite also regenerates the [source digests](qnx/source-sha256.txt). [Repeat the QEMU experiment](../docs/serial.md) with a local SDP installation to check the result independently. These controlled runs show which requests completed. Failure rates and worst-case latencies remain unknown.

The [frame slot recording](qnx/slots.txt) comes from a separate two-process QNX guest experiment. Run `node scripts/slots.js verify evidence/qnx/slots.txt` to check the worker handoffs and the duplicate request's outcome. The [build input hashes](qnx/slots-sha256.txt) cover the client, service, probe, guest script and boot recipe. [Run the example](../docs/slots.md) or [inspect the two recordings](https://wangyixiang666.github.io/replylab/#slots).

## Host environment

The host checks used Windows with Node.js 24.16.0 and Chrome 159, plus Ubuntu 22.04 under WSL2 with GCC 11.4.0.

## Run the checks

From a fresh checkout, run the following with Node.js 22 or 24. There are no npm dependencies.

```sh
node scripts/build.js
npm test
node test/differential.js
node test/differential.js --matrix
node test/integration.js
```

The last three commands require Linux, GCC, glibc, pthreads and coreutils. On Windows they use the WSL distribution named Ubuntu-22.04. Only the repository's trusted fixtures and generated tests are compiled. Run those commands only after reviewing the checkout. The oracle is a test-only compatibility layer.

| Evidence | How to reproduce | Result |
| --- | --- | --- |
| Parser, engine, comparison, captures, CLI | npm test | See [automated checks](../test) |
| [Nine example versions](oracle.json) | node test/differential.js | 256 C terminal paths |
| [Generated matrix](matrix.json) | node test/differential.js --matrix | 100 protocols and 4,886 C terminal paths |
| [Before](before.rlp) and [after](after.rlp) | node test/integration.js | One watchdog expiry before the edit. 41 balanced logs in 41 post-edit runs |
| [Twelve Linux process captures](order-study.json) | node scripts/order-study.js host out/study | 4 of 6 completed before the edit, 6 of 6 after it |

The [Linux order study](../docs/order-study.md) preserves both the server and driver lines. Its released JSON renumbers PIDs and thread IDs and shifts the clock origin for each run. The unmodified channel and receive IDs, exit codes and C source hashes remain available for comparison. The verifier checks all twelve recordings against the generated programs and the model at build time.

To refresh the Linux capture examples, run `node scripts/snapshot.js` after the integration test, then rebuild the HTML. The script removes non-probe chatter, renumbers process and thread IDs and shifts the monotonic time origin. Times in these examples are incidental. The generated graph totals should match the checked-in JSON. Thread IDs, timings and thread scheduling in a live test can vary.

## Why two failure counts are correct

In the pairing fixture, the model detects 18 distinct scheduling prefixes where the final usable receive ID disappears. The compiled C oracle continues past that assignment until no runnable task remains. Those prefixes extend to 28 stalled C executions. There are 76 successful executions in both implementations. After the edit, both implementations find 104 successes. These numbers count scheduling choices, not occurrence rates in deployed systems.

The [C oracle](../native/oracle.h) compiles the task bodies with GCC. It swaps user contexts at IPC boundaries and explores every runnable choice using fresh C stacks for each prefix. It does not read the JavaScript control-flow graph or track C aliases symbolically. [The comparison](../test/differential.js) checks the exact successful schedule language, the other first-fault outcomes and coverage of every model prefix. For RL01 it requires all C extensions of a lost-ID prefix to fail. The two implementations share assumptions about synchronous messages and equal-priority FIFO queues. Agreement does not prove that the abstraction captures all QNX behavior.

The [matrix](../test/matrix.js) crosses ten message treatments with five pulse policies and one or two synchronous producers. Eight protocols always finish, 11 have both passing and failing schedules, and 81 always fail. This is a deterministic test set, not a sample of real-world bug prevalence.

The [pthread integration test](../test/integration.js) instead runs the generated driver with actual host threads and [a blocking POSIX test double](../test/posix/sys/neutrino.h). The double is isolated by an include path and a dedicated build define. It is never supplied to qcc. The test checks probe records, cleanup, the delivery gate and the watchdog. It makes no claims about the QNX ABI or timing.

## Browser test

Install Python Playwright and its Chromium runtime in a test environment, or set RL_CHROMIUM to the path of a local Chrome executable. Then run `python test/browser.py`. The test exercises editing, replay, branch contrast, all six arrival orders, patch review, capture import, target and JSON export, the [thread exercise](https://wangyixiang666.github.io/replylab/#codelab/target), the codelab challenge, keyboard menus and seven viewport sizes down to 320 pixels. For every order before and after the repair, it checks that **QNX run** opens the corresponding recording. It compares the C downloads with the original build hashes, checks lesson progress across sections and verifies the downloaded serial transcript. To check a fresh recording too, set `RL_STUDY_DIR` to a folder containing `records/` and its corresponding `study.json`. The browser imports the 14 files and compares its result with the CLI report. It fails on a page exception or a network request from the offline flow.
