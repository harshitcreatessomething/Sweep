# Working without the Yeedi app

## What can be used without a server

After opening a saved floor in hosted Sweep, use **Checks → Map backups → Offline floor plan**. Save the PNG while the page is available. The image can then be opened independently of both Sweep and Yeedi. It contains the layout, measured wall segments, room sizes and optional labels. It has no live position and cannot restore a map. A previous floor is labelled accordingly.

The hosted app still needs its server to sign in and access encrypted backups. The table below includes features of the desktop installation.

## Today

| Need | Yeedi app | Yeedi cloud | Internet |
| --- | --- | --- | --- |
| First pairing, account, first map | Required | Required | Required |
| Live status, position, rooms | No | Required | Required |
| Start, pause, stop, dock, room jobs, settings | No | Required | Required |
| View saved floor plans | No | No | No |
| Learned floor, map history, comparison | No | To record. Not to view. | To record. Not to view. |
| Room study and cleaning simulation | No | No | No |

Sweep replaces the app for daily use. It does not replace the cloud: **every live reading and every command goes through Yeedi's servers.** If they are down, the saved map stays visible and the robot's own buttons still work.

## Is local control possible?

**Unverified for this Cube.** Two newer Bumper repositories list the black Cube in their catalogs. The MQTT attribute format matches. A working local connection and raw sensor access remain unconfirmed. See the [Sweep Local lab](SWEEP-LOCAL.md) for pinned source versions, an offline Windows test and the separate passive receiver.

The candidate examined here is Bumper, a self-hosted stand-in for the vendor cloud. It leaves the firmware alone, but it needs DNS redirection and works only if the robot accepts a certificate that is not from the vendor. The official app loses its normal connection while redirected. Its compatibility table names no Yeedi model. Another project reports a yeedi vac max on it, see [LOCAL-VALIDATION.md](LOCAL-VALIDATION.md), section 10.

It should stay a separate, reversible experiment on a spare network, and only if the owner asks for it.

### Evidence for the black Cube

The [Bumper model table](https://github.com/MVladislav/bumper/blob/2d5c174d6c0d2179212896370de3afaf8dcb6f8d/docs/reference/models.md) does not list the black Cube as working. Its product catalog includes the model. The two facts are compatible. Recognizing a model is only a prerequisite for a connection. The [network requirements](https://github.com/MVladislav/bumper/blob/2d5c174d6c0d2179212896370de3afaf8dcb6f8d/docs/getting_started/dns.md) also explain why deploying a replacement server alone leaves a stock robot contacting its original endpoint.

With no additional home server and no router changes, a supported direct path would need a documented robot endpoint setting or a compatible protocol built into this firmware. Neither was verified. Keep the broker private. Do not reset the Cube to test this. See [the validation report](LOCAL-VALIDATION.md) for the distinction between a simulation, a subscription and an actual device report.

## Steps

1. **Done in code, waiting for a supervised cleaning:** learned floor from positions.
2. **Built, not yet tried with the real server:** pushed outlines with a verified connection, in the read-only pilot. See [MAPPING-RESEARCH.md](MAPPING-RESEARCH.md).
3. **Then:** compare the learned floor with a measured outline, and measure how far off it is.
4. **Then:** suggest rooms or repeat jobs from missed floor. The owner confirms every start.
5. **Built and simulated, not tried with the Cube:** a local server on the PC's own hotspot. The [Windows experiment](LOCAL-TEN-MINUTES.md) waits for the owner's yes. Its [recovery checks](INDEPENDENCE-REVIEW.md) passed on a disposable Windows machine. See the [permanent server design](INDEPENDENCE-DESIGN.md).

## The same map, different sources

`adapters.cjs` gives every source the same shape: Yeedi cloud (live), saved maps (offline) and a made-up robot (simulation). A local or push source can be added without changing the map or the app. Only the cloud source calls itself live, and a simulated result can never carry that label.

## What Sweep plans, and what it does not

`coverage.cjs` and `study.cjs` calculate lanes, coverage, time and missed spots **in simulation**. The robot does not accept a path, so none is sent. It may accept one rectangle at a time, see [HARDWARE-CAPABILITIES.md](HARDWARE-CAPABILITIES.md). Missed spots from a study can be sent that way, each after a confirmation. With small obstacles the simulated overlap rises to 36–57%, and speeds are assumptions. Use the numbers to compare rooms, not to promise a result.

## No self-changing code

The installed app checks its files, restores the last good version, restarts after a crash and refuses unsigned updates. It does not edit its own code. This software starts a machine in a home, so each change needs tests and a review.
