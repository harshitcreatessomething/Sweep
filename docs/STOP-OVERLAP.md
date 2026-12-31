# Stop during a server handoff · draft #54

On `e9c06916e21b2bce83da21d7ba330ab828ea5acb`, two independent Sweep servers can acknowledge Stop and then send a previously requested Start. The first server was still waiting for status when the second acknowledged Stop. No Start had gone to the simulated Cube at that point.

## Reproduce offline

From the repository root, use Node 24 and run the following commands. The regression file is separate from the ordinary suite.

```sh
npm ci --ignore-scripts
node --test tests/stop-overlap.cjs
```

[The test](../tests/stop-overlap.cjs) boots the actual hosted handlers on loopback. They share a synthetic Cube and SQLite archive but have separate session and command state. A barrier holds the next battery response during Start. A second browser presses Stop, waits for acknowledgement and checks that Stop is the only command so far. Only then does the test release the battery response.

| Scenario | Observed commands | Expected |
| --- | --- | --- |
| Two browsers on A | Stop | Stop |
| First on A, second already signed in on B | Stop, Start | Stop |
| Both initially on A, second reconnects to B | Stop, Start | Stop |

The two failing cases also return a Start acknowledgement to the first browser. The second browser receives no late Start warning. The command order is measured at the fake transport. Neither an acknowledgement nor this test establishes physical movement.

## How one configured instance could overlap

[Render’s zero-downtime deploy sequence](https://render.com/docs/deploys#zero-downtime-deploys) switches incoming traffic to a ready replacement, then waits 60 seconds before sending the retiring instance `SIGTERM`. A request already in progress on A can therefore finish after a new request reaches B. This does not require simultaneous load balancing. Render disables that sequence on services with a persistent disk. The test models a possible ordering, without inspecting a live service.

1. A accepts a fresh Start ticket just before the switch. A slow status read is still inside its four-second limit.
2. Traffic switches to B. An old browser binding alone cannot issue Stop there. The cutover case verifies a 401 and zero writes, restores the remembered session, selects the Cube, and sends **one new, explicit Stop**. There is no automatic command retry. Reconnection and the new press must complete inside A’s remaining check window for this case to occur.
3. B acknowledges Stop. A finishes its read and still considers its ticket valid. Each call to `create()` in [hosted.cjs](../hosted.cjs) owns a separate `gates` map. The epoch checked by [remote.cjs](../remote.cjs) changed only on B. A shared map archive does not share this cancellation.

## Smallest safe change for the pilot

**Keep a single command writer through the handoff.** Before cutover, while the Cube is verified idle, prevent new movement on A, invalidate its tickets and pending checks, and drain any dispatch already in progress. Keep authenticated Stop available. B should refuse movement until it has positive confirmation that A can no longer send, followed by a fresh status read and a new ticket. If that handoff cannot be enforced, keep movement disabled during the transition. Starting a timer on B or waiting for A’s termination signal alone leaves the demonstrated race open.

If both servers must accept controls, the smallest shared safeguard for this particular failure is a cancellation version **per physical Cube**, across all accounts.

- Bind the observed version to a fresh ticket before slow checks. After the checks, conditionally reserve the single dispatch against that same version in shared storage. Reject conflicts, stale replies and unavailable storage. Never retry a stale Start against a newer version.
- Stop must invalidate local work and go to the Cube immediately, independently of storage. Advance the shared cancellation version in parallel. If persistence is uncertain or a dispatch was already reserved, warn that movement may still follow and require an in-person check.
- A conditional write cannot recall a command or make a network send atomic. Treat the interval after reservation as uncertain. Do not automatically resend any command. A mixed deployment with an old writer that ignores the version still needs the single-writer handoff.

After a fix, all three cases should send only Stop. Also test an unavailable archive, a conflicting write, and a Stop after reservation with a delayed reply. Confirm that Stop never waits on storage to be sent and that an uncertain dispatch is visible to the person who pressed Stop.
