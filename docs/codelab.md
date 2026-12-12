# Find a lost QNX reply before you boot a target

[Launch the interactive codelab](https://wangyixiang666.github.io/replylab/#codelab) · [Open the workbench](https://wangyixiang666.github.io/replylab/)

**Time** — About 12 minutes. **Prerequisites** — Basic C and a browser. For the optional final test, use QNX SDP 8.0 and a QNX 8.0 x86-64 target.

By the end you will be able to distinguish SEND from REPLY, diagnose a pulse-sensitive bug and produce a regression test that includes the bad arrival order.

Return to **Codelab** after each experiment. Your choices, thread selection and challenge code stay in this tab until you reload. After all six chapters have checkmarks, try **Frame slots** in the final lesson to follow a request across two processes.

## 1. Predict what the server owes

A camera posts a frame. A lidar posts another. The fusion server acknowledges a pair after receiving both. A timer also uses the same channel for a tick. The C slice represents each frame with a short opaque payload. It models the acknowledgement protocol and leaves out image processing.

Before running anything, look at [the server](../examples/pair.c#L17-L34). At which statement does the server become responsible for releasing a waiting client?

```c
rcvid_t id = MsgReceive(frames_ch, &packet, sizeof packet, NULL);
```

A positive receive ID identifies a request. The sender now waits for a reply. The server can settle the request exactly once with MsgReply or MsgError. A zero is a pulse and needs no reply. In production, handle a negative error result too. See the [QNX 8.0 receive contract](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceive.html).

## 2. Break a working order

Open **Sensor pairing**. Click **Swap 2 & 3** to put the timer last. Replay the passing trace. The two return arrows release both clients.

Swap back. Use the left and right arrow keys to stop after call 4. Click **fusion** above its lifeline. The variable `pending` refers to the camera. Click **camera** and read which task accepted the request. Advance one step.

![The same requests with the timer in a different position](../media/orders.png)

The pulse has receive ID zero. It enters the tick branch. That branch clears the previously saved ID. Inspect the camera again. The client has no way to manufacture its own reply.

**Checkpoint** — Open **Orders · 6**. Predict the second failing row. The first and third participants can exchange places. Either client can lose its reply when the timer is second.

## 3. Shrink the witness

Choose **Shortest**. The four calls are one sensor send, the pulse send and two receives. The other sensor has not run. Once the final ID disappears, no later statement in this fragment can use it. That is why a four-call prefix is enough.

Try moving the tick to the beginning. The server has no saved request at that point. Resetting an empty slot is harmless in this model.

## 4. Make one change

Select **Edit**. Delete only the assignment in the tick branch at line 23. Leave the reset after the two successful replies in place.

```c
if (id == 0) {
    continue;
}
```

Press **Check**. Expect 104 passing schedules and no failing prefixes. Open the orders table again. All six orders now settle both requests.

Select **camera → timer → lidar**. Choose **QNX run** to inspect the repaired program's recorded exit and both replies. Then select the original cell to its left. Which two clients are missing their replies? Use **Model replay** to step through the original order again.

For a second route, reopen the original sample, select **Review fix**, and compare the results. The candidate must preserve the six input and receive calls. Every one of the original 76 successful schedules must still deliver and settle the same requests in the same order.

**Design question** — What if a tick means the old frame expired? Retaining the old frame may violate your application contract. If the client must be notified, settle it explicitly with a suitable error before dropping the ID. Decide how the next unpaired frame will finish. A protocol checker cannot decide that policy for you.

## 5. Read a QNX thread snapshot

Open [On target](https://wangyixiang666.github.io/replylab/#codelab/target). A watchdog stopped the program after five seconds. A slow server could also cause a timeout. Use the state of each thread to decide whether the server was still working.

1. Select every thread waiting for a message reply, then choose **Check threads**. The last column changes meaning with the state. In the [QNX pidin reference](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/p/pidin.html), look up JOIN and REPLY.
2. Open **View log**. Find the first RECV row. Its fourth field is the receiver's thread ID. Find that thread in the snapshot. Can it still send the missing reply?
3. Choose **Compare repair**. Look for two distinct positive IDs and the pulse with ID zero. Confirm both client returns and the final exit status in **View log**.

<details>
<summary>Read the sample with me</summary>

T1 is waiting for T2 to finish. T2 and T3 are waiting for replies from PID 32773. The receiver in the probe records was T5. It was already DEAD when the sample was taken. The repaired process has a different PID. Both clients return zero, and all four tasks finish. The names in the comparison come from the experiment's sender records. A lone server log cannot assign these IDs to specific sensors.

</details>

## 6. Solve a different problem

Open the [display challenge](https://wangyixiang666.github.io/replylab/#codelab/challenge). A display receives one sensor request and one pulse. Edit the reply handling only. The exercise runs the checker against your source. It also verifies that the two receives remain and the sensor actually receives a successful response. Test your change before opening the hint.

<details>
<summary>Check your answer</summary>

```c
if (key > 0) {
    MsgReply(key, EOK, NULL, 0);
}
```

Both input orders should pass. A comparison against zero works here under the model's successful-receive assumption. A target service must handle receive errors separately.

</details>

## 7. Keep a regression test

With Node.js 22 or 24, run this from the project root. The first check intentionally exits 1. Keep the resulting files.

```sh
node cli.js check examples/pair.c --out out/lesson
node cli.js replay out/lesson/trace.json
node cli.js compare examples/pair.c out/lesson/patched.slice.c
```

The replay confirms the saved failing prefix. The comparison checks the proposed change. In **On target → Build & run**, download [both C experiments](target.md). Their hashes match the first two entries in the [source list](../evidence/qnx/source-sha256.txt). Use **View log → Download serial.txt** to save the original guest recording. Verify it with `node scripts/serial.js serial.txt` from the repository root.

For a stronger test, [repeat all six orders](order-study.md) using **Captures → 12 runs → Repeat**. Predict which two runs should time out before opening the records. Check whether the server finished in each case. If the watchdog fired before the server completed, a slow process is still a possible explanation.

**Next investigation** — Try [Nested callback](../examples/cycle.c). Identify which client is waiting for a reply when the server itself makes a synchronous send. Decide if an early acknowledgement is appropriate before accepting the reordering.
