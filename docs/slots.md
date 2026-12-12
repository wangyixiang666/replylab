# Who replies when a frame slot is busy?

A camera client asks for slot 7 twice. The service accepts the first request. The slot is still occupied when the second request arrives. What does the caller learn?

Open the [original run](https://wangyixiang666.github.io/replylab/#slots) and follow the second receive ID. Select **After** and follow it again. The line at the right tells you which part of the service answered. Select **Inspect fix** to see the change and **View records** to check each side independently. Offline, open `index.html` and choose **Captures → Get probe → Explore a two-process QNX service**.

| QNX OS 8.0.0 in QEMU | Server at the end of the probe session | Client on its second call | Program exit |
| --- | --- | --- | --- |
| [Before](https://wangyixiang666.github.io/replylab/#slots) | 1 reply, 1 open request | `ESRCH` at channel teardown | 1 |
| [After](https://wangyixiang666.github.io/replylab/#slots/after) | 1 reply, 1 explicit rejection | `EBUSY` from the worker | 0 |

## Read both sides

1. [server.c](../native/slots/server.c#L27) receives the request on T1. It gives the ID to a worker in the same process. QNX allows a [different thread to reply](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreply.html) once for that receive. The server joins each worker before accepting another request. T2 appears twice in the repaired log because the thread ID can be reused.
2. [worker.c](../native/slots/worker.c#L8) returns immediately on a duplicate when built with `DROP_BUSY`. The service calls `replylab_end()` before [destroying the channel](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channeldestroy.html). The open ID tells us the application had left a request unanswered at that boundary. Teardown releases the caller in this experiment.
3. The repaired branch calls [MsgError](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgerror.html) with `EBUSY`. The probe's `ERROR` event means this call succeeded. A failed call would produce `ERROR_ERR`. In a [separate executable](../native/slots/client.c), the caller reads `errno` after [MsgSend](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsend.html) returns. That observation supplies the error code.

**Try the boundary yourself.** Download **Get C kit**, extract it and import `after.rlp` through **Open log**. Choose **Thread handoffs**. You can recover the response at `worker.c:13` and match the full receive ID. Can you recover `EBUSY`? The probe omits that value. Look in `recording.txt` for the client output.

## Reproduce it

From the repository root, verify the [serial excerpt](../evidence/qnx/slots.txt) with Node.js. To prepare a fresh source kit, pick a directory that does not exist.

```sh
node scripts/slots.js verify evidence/qnx/slots.txt
node scripts/slots.js prepare frame-lab
```

In a QNX SDP 8.0 environment, enter `frame-lab` and follow [the build and boot recipe](../native/slots/README.txt). The Windows build uses `build.cmd`. On Linux use `sh build.sh`. The example uses a [public channel](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html). Use an isolated disposable test guest where the server has `PROCMGR_AID_PUBLIC_CHANNEL`. The provided QEMU command disables network devices. Keep the boot image private.

After the complete `SLOT-END` line, the guest idles until the outer timeout. Its exit code of 124 is separate from both program exits. Back in the repository root, run the following against the new serial output.

```sh
node scripts/slots.js verify frame-lab/slots.txt
```

The check covers the platform label, client and server process IDs, client outcomes, exit codes, request accounting, call sites and thread handoffs. Compare the [seven build input digests](../evidence/qnx/slots-sha256.txt) with the files used to build your image. Neither the recording nor its checks authenticate a particular machine.

For the **browser download**, the ZIP also contains two extracted logs. From the repository root, if you extracted it into `frame-kit`, run each command separately.

```sh
node cli.js audit frame-kit/before.rlp
node cli.js audit frame-kit/after.rlp
```

Expect exit 1 for the open request and exit 0 for the balanced session. This example uses ordinary C across multiple files and processes. It exercises the [recording probe](../native/replylab_probe.h) independently of the single-server order matcher and the bounded model. No claim about buffer lifetimes, throughput or worst-case timing follows from these captures.
