# What a ReplyLab verdict means

A **pass** means that every path of the finite model reaches a clean end. Every task has returned, the queues are empty, each accepted request was settled once, and no task attempted to settle a pulse or a stale ID. A **failure** includes a concrete sequence of task choices. **Unknown** means a search limit was reached without a witness. If a witness exists when the search stops, the failure is real in the model and the counts are partial.

## Extract a protocol slice

Pick a short transaction boundary. Keep all sends, receives, pulse handling, ID copies, resets and replies that can occur within it. Make the number of iterations explicit. Create separate slices for application branches based on payloads. If shared memory, timeouts or external services determine progress, capture those interactions on target as well. A missing participant in a slice can itself create an artificial stall.

The source is compilable C with a small header and a restricted grammar. [The parser](../src/parser.js) accepts only the forms below. It never executes uploaded code.

| Construct | Accepted form |
| --- | --- |
| Preamble | `#include "replylab.h"` on its own line, followed by 1–8 `CHANNEL(name);` declarations |
| Tasks | 1–8 `TASK(name) { … }` blocks. Each corresponds to one thread in a single process |
| Locals | `struct _pulse packet;` and `rcvid_t id = 0;`. IDs may be initialized or reassigned from a receive, another in-scope ID or zero |
| Send | `MsgSend(name_co, "C", 2, NULL, 0);` or `MsgSend(name_co, NULL, 0, NULL, 0);`. Short literal payloads of up to six simple ASCII characters are opaque |
| Pulse | `MsgSendPulse(name_co, -1, _PULSE_CODE_MINAVAIL, 1);` with a nonnegative decimal value |
| Receive | `rcvid_t id = MsgReceive(name_ch, &packet, sizeof packet, NULL);` or assignment to an existing ID. Parenthesized sizeof is accepted |
| Settlement | `MsgReply(id, EOK, NULL, 0);` or `MsgError(id, EBUSY);` with a supported errno constant |
| Control flow | Braced if/else comparing an ID with zero, return without a value, break, continue, and `for (int i = 0; i < 3; ++i) { … }` with 1–32 iterations |

Use [the worker example](../examples/workers.c) to try a successful pair of receives in separate tasks. Each call site maps back to its source line. Variables are local to one thread. Use identifiers that avoid C library and QNX names. The browser displays UTF-8 source files up to 64 KiB. Each task is limited to 256 instructions after expansion and nesting is limited to twelve levels.

## Execution model

The initial state runs private local assignments up to each task's first kernel call. Each outgoing edge selects one ready task and executes one call. Deterministic private statements up to the next call are folded into the transition. On a handoff, the newly ready peer also advances through its private statements. No observable IPC operation is folded away.

| Call | Transition |
| --- | --- |
| MsgSend | Enter SEND if no receiver waits. Otherwise deliver immediately and enter REPLY |
| MsgReceive | Consume the oldest queued input, or enter RECEIVE. A message delivers a symbolic receive ID and puts the client in REPLY. A pulse delivers zero |
| MsgSendPulse | Queue a pulse or deliver to a waiting receiver without waiting for settlement |
| MsgReply, MsgError | Consume one live obligation and release the client. An error response also counts as a settlement |

A token identifies a specific send in its unrolled task. Assignments can copy tokens. On an overwrite or scope exit, the checker tests whether any other variable still names that live obligation. A reply through one alias consumes the obligation for every alias. The model distinguishes send generations even if the kernel would reuse a numeric ID.

| Finding | Witness |
| --- | --- |
| RL01 | The final local copy of an unsettled ID is lost |
| RL02 | A settlement uses zero, including the receive result for a pulse |
| RL03 | A settlement uses an ID from an already settled generation |
| RL04 | No task is ready and at least one finite participant is blocked |
| RL05 | All tasks return with an unconsumed pulse |

A polling service that intentionally waits forever needs a finite workload and transaction boundary. The drain rule is a test policy. QNX permits servers to wait and applications to leave queued notifications unconsumed.

## Exploration, compression and repair

1. The front end lexes the complete input, rejects unrecognized syntax, expands constant loops and emits scope exits on every control transfer.
2. Breadth-first search [builds a graph](../src/checker.js) keyed by task positions, local bindings, modes, ownership, pending inputs and receiver order. It keeps the first parent for shortest witnesses. Search defaults to 40,000 states and the CLI accepts up to 250,000.
3. The expanded graph is acyclic. A topological pass sums path multiplicities with arbitrary-precision integers. An execution stops at its first contract violation. Successes count full executions. Failures count prefixes. Neither is a frequency estimate.
4. [Contrast](../src/repair.js) swaps adjacent ready calls of a passing schedule and follows the same suffix until a fault or a disabled action. It tries a bounded number of candidates. A missing contrast is inconclusive. The separate Orders view queues each permutation of two to six single-call producers ahead of a single receiving service. The displayed condition must hold in both directions across that table.
5. Candidate edits can guard a pulse, keep an ID, remove a second settlement or move a reply before a nested send. An edit must close the new graph without failures. A control-flow check requires exactly the same per-task sequence of send, pulse and receive calls on every branch. The product search then replays every previously accepting actor schedule with matching API, channel, delivery endpoints, pulse/message kind, response recipient and error code. A divergent accepting path or an exhausted comparison budget rejects the suggestion.

For a program with no previous successes the last condition is vacuous. The UI reports this explicitly. Early acknowledgement may change what a response promises. Every patch requires application-level review.

## Boundaries

The model uses equal-priority FIFO queues and fixed-priority private channels. It freely interleaves runnable threads at call boundaries. It does not simulate a scheduler, CPU affinity, real time, priority inheritance, pulse pool exhaustion, disconnection, unblock pulses, signals, deadlines, cancellation, external actors, payload-dependent logic, return-value branches or shared-memory transfers of IDs. In particular the checker assumes successful transport calls and does not infer elapsed time from steps. A real service must handle kernel errors.

QNX allows another thread in the receiving process to reply. The finite fragment deliberately excludes shared variables. The [capture auditor](../src/audit.js) pairs IDs at process scope and supports cross-thread settlement. It cannot disambiguate missing events, uninstrumented call sites or reuse after an unobserved cancellation.

[QNX message passing references](../README.md#why-qnx-matters) · [ChannelCreate and fixed priority](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html)
