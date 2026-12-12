# Does the timer really have to arrive second?

[Open the twelve runs](https://wangyixiang666.github.io/replylab/#runs/2-before). Start with **camera → timer → lidar**. The original process exited through its five-second watchdog with two open requests. Select **2 replies** to its right. The repaired program saw the same inputs and both clients returned zero.

Reverse the two sensors. Then move the timer to either end. This gives six orders for each of two source versions. Each cell in the table comes from a separate invocation of a compiled C program.

![Select a run to compare the recorded requests to the model](../media/runs.png)

The default study ran on QNX OS 8.0.0 x86-64 under QEMU. The [serial transcript](../evidence/qnx/serial.txt) starts with a separate test pair, followed by twelve runs for the table. [Rebuild the guest](serial.md) to collect all fourteen. Use the platform selector to inspect the same row in the independent [Linux pthread study](../evidence/order-study.json).

## Examine one result

In [the workbench](https://wangyixiang666.github.io/replylab/), select **QNX run** beside the schedule counts. Swap the timer and lidar, or pick an order under **Orders · 6**, and try it again. The outlined row marks the current order. The shortcut requires the recorded source version and a matching three-producer schedule. A shorter prefix or a different source cannot claim the recording. An imported study stays separate.

- **View log** opens the driver and server records. Every positive receive ID in a completed run has a successful reply. The timer appears as a pulse with ID zero.
- **Model replay** selects the corresponding C slice and arrival order. The model queues the producers first. The experiment gates their deliveries. The replay describes the same order without claiming that the kernel scheduled every thread the same way.
- **C pair** downloads both standalone programs for this row. The SHA-256 digests of the two sources match those in **All records**. The trace in the ZIP describes the original program.
- **All records** downloads the selected study, which defaults to the [QNX results](../evidence/qnx/order-study.json). Save it in the checkout and run `node scripts/order-study.js verify study.json` to repeat the consistency checks.

## Run on Linux

With Node.js 22 or 24, GCC and pthreads, run the following from the repository. Choose a new output directory. On Windows the host command uses the Ubuntu-22.04 WSL distribution.

```sh
node scripts/order-study.js host out/study
node scripts/order-study.js verify out/study/study.json
```

The host command compiles all twelve test programs, runs each in its own process and reads the original logs. The two expected watchdog expirations take about ten seconds in total. A missing log, unexpected outcome or inconsistent record makes verification fail. Inspect the files in `records/` when a comparison fails.

## Repeat on a QNX 8.0 target

### From the workbench

1. Open **Captures → 12 runs → Repeat** and choose **Download QNX kit**. Extract the ZIP into an empty directory. It contains the same twelve C sources and scripts as the command-line kit.
2. Review the sources. Build with QNX SDP 8.0 using `sh build.sh` on Linux or `build.cmd` on Windows. Copy the twelve executables and `run-study.sh` into a writable, executable directory on a disposable QNX 8.0 x86-64 target.
3. On the target run `chmod +x [1-6]-before [1-6]-after` and then `sh run-study.sh`. Copy the new `records` directory back to the host.
4. Select **Repeat → Choose files**. Select the twelve logs together with `platform.txt` and `status.txt`. ReplyLab reads the files locally. If the evidence disagrees with a prediction, the dialog identifies the first conflicting run and lets you inspect its log. A failed import leaves the sample intact.
5. **From files** identifies a consistent import. **All records** saves its normalized report. **Use sample** or reloading the page clears the import. Keep your original files. Process and thread identifiers and the clock origin are normalized for display and export. The reported platform comes from the supplied text file, and the source hashes identify the expected programs. Retain the binaries and build transcript separately to document what ran.

### From the command line

1. Generate a fresh set with `node scripts/order-study.js prepare out/target-study`. Each file contains its full three-producer admission order. Review the sources and `orders.txt` before building.
2. Enter that directory in a [QNX SDP 8.0 environment](target.md). Run `sh build.sh` on Linux or `build.cmd` in a Windows command prompt. These invoke qcc for x86-64 and do not include the Linux double. Keep the compiler transcript with your raw results.
3. Copy the twelve executables and `run-study.sh` to a writable, executable directory on a disposable QNX OS 8.0 x86-64 target. From that directory run `chmod +x [1-6]-before [1-6]-after`, then `sh run-study.sh`. This refuses to overwrite a prior `records` directory.
4. Copy the entire `records` directory back into `out/target-study` beside the generated sources. From the repository root run `node scripts/order-study.js collect out/target-study`. A successful check creates `out/target-study/study.json`. The host and target paths have distinct platform labels.
5. Preserve the original source revision, build transcript, binary hashes and raw records. The verifier can check internal consistency and source hashes. A report cannot authenticate a platform or prove which binaries ran.

## How to read the evidence

The two **RL** sender lines for requests and one for the pulse identify the producers. Each admission follows the previous receive. The server records under **RLP1** have only receive IDs and call sites. This explains why the combined study can identify a particular input order while **Find orders** in the separate server-only ledger can return two equally good matches.

The failure prediction is loss of the last saved ID. The model stops there, after two server events. The compiled process can still receive the remaining message. To accept the failed case the verifier checks the third delivery, both open requests, absence of client returns, completion of both timer and fusion, watchdog marker and exit 124. A lone timeout is inconclusive. Completed cases must have two successful replies, two successful client returns, all four tasks finished, a closed record and exit zero.

These runs measure six controlled arrival orders. The independent [compiled oracle](../evidence/README.md) checks 104 scheduler paths for the same example under the bounded model. Neither count estimates failure frequency on deployed hardware.
