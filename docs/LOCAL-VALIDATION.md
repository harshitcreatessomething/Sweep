# Can the Cube run on Bumper without Yeedi cloud?

30 December 2026. Yeedi Cube Pro S1 black, class `delg6a`, model `CC_BLACK_INT`, firmware 6.2.7. Reviewed: PR #15 and PR #16, `main` at `bbad14a`. Bumper: `MVladislav/bumper` at `2d5c174d6c0d2179212896370de3afaf8dcb6f8d`.

**Answer: not shown, and it cannot be tested yet.** No local connection between this Cube and Bumper exists. Making one needs changes that the owner has ruled out for now. Sweep's side works against a real Bumper server with a made-up robot. That says nothing about the hardware.

No robot, Yeedi account or vendor server was contacted for this report. No router, DNS, certificate, pairing or robot setting was changed.

## 1. Windows test results

Owner's PC, Windows 11 build 26300, PowerShell 5.1, Node 24.22.1, Git 2.55. Run with `local-lab/windows-check.ps1`. The tests got an empty per-user folder, so the installed Sweep, its sign-in and its maps were out of reach.

| Check | `main` at `bbad14a` | This branch at `b7d3f35` |
| --- | --- | --- |
| `npm ci --ignore-scripts` | Pass | Pass |
| `npm run local:test` | 7 of 7 | 10 of 10 |
| `local-check.cjs` on the pinned Bumper | Pass | Pass |
| `npm test` | **Failed**: 99 passed, 1 failed, then it stopped | **Failed**, same test |

The fix for that test came after this run. **It is not confirmed on Windows yet.**

**The failure on `main`:** `floor-test.cjs`, "a study runs outside the main thread and sends nothing", `the server stays responsive`. The test wanted more than five ticks of a 5 ms timer. Windows timers fire about every 15 ms, and this PC finishes the study in about 0.1 s. The app is not at fault. Because `npm test` stops at the first failing suite, the ten suites behind it never ran on Windows either. This branch counts event loop turns instead. The new check still fails when the study is moved onto the main thread.

Linux, Node 24.24.0: `main` 138 of 138, this branch 141 of 141.

`local-check.cjs` against the pinned revision gives the same result on Windows and Linux: candidate, black Cube in the catalog, same layout as `6r6dbt`, **not** in the working table, hardware untested.

`npm run local:demo` was opened in Chrome on the PC: 4 rooms, robot, dock and 11 of 24 readings, all marked as sample.

## 2. Bumper compatibility

| Question | Finding | Basis |
| --- | --- | --- |
| Is the class known? | Yes, `delg6a` as `CC_BLACK_INT` in the product catalog | Source |
| Is any Yeedi model reported working? | None in Bumper's compatibility page | Source |
| Public reports for this class, good or bad | None found. GitHub issue titles and the web were searched. Bumper's discussions could not be read | Limited search |
| Does Sweep's listener work with real Bumper? | Yes: verified TLS, 13 kinds of reading, map, old messages refused, disconnect shown | **Simulated** |
| Does Bumper send anything to a robot by itself? | Nothing in over three minutes with forwarding and clock sync off. With `SYNC_TIMEZONE` on, it writes the robot's time and zone at connect | Simulated, and source |
| Does Bumper contact the internet with forwarding off? | No outside address in the traced runs | Simulated |
| Does Bumper use the Cube's map and position messages? | No. It stores cleaning totals only. Sweep has to decode the rest | Source |

The simulation ran Bumper directly on Linux, in a network with loopback only. **Bumper has not been run in Docker or on the owner's PC yet.** `local-lab/compose.yaml` passes `docker compose config`, but the image has not been built.

### Bumper has no access control

At this revision `USE_AUTH` is fixed to off (`bumper/utils/settings.py:110`), a client ID with an `@` skips the password file (`bumper/mqtt/server.py:237`), and the broker has no topic permissions. In the simulation an unknown user with a random password connected, read everything, and got a message through to the made-up robot's command topic.

- **A subscribe-only account cannot be made in stock Bumper.** Sweep is read-only because of its own code, not because the broker enforces it.
- Any device that reaches ports 443, 1883, 8007 or 8883 could drive a connected robot. Those ports must stay on loopback until there is isolation or a permission layer.
- Bumper does not prove who sent a reading.

## 3. Local connection availability

**None.** On the PC nothing listened on ports 443, 1883, 5223, 8007 or 8883, no broker process was running, and no Bumper folder was found in the places that could be listed. Docker Desktop and WSL 2 are installed. Docker Desktop was closed, so its stopped containers and images were not checked.

What a real connection needs, and why it stops here:

| Need | State |
| --- | --- |
| The robot's `ecouser` and `ecovacs` addresses lead to the PC | Needs DNS or router changes. Ruled out for now |
| The robot accepts Bumper's certificate | **Unknown.** Bumper's docs say that some firmware trusts only the vendor's. Their way around it means opening the robot and replacing files. Not attempted and not proposed |
| The right key type | Unknown. Several models need RSA, Bumper makes EC by default |
| Broker closed to everyone else | Not solved, see section 2 |
| Pairing | The robot has to keep its present credentials. Bumper cannot create new ones, so **do not factory reset it** |

## 4. Sensor availability

Three different things are kept apart here. **Cloud** is the earlier read-only test on the real robot, see [HARDWARE-CAPABILITIES.md](HARDWARE-CAPABILITIES.md). **Simulated** means that a made-up message went through real Bumper into Sweep. **Live local** means from the real Cube without the cloud.

| Reading | Cloud, real robot | Simulated through Bumper | Live local |
| --- | --- | --- | --- |
| Battery, charging | Yes | Yes | Not tested |
| Robot state, fault codes | Yes | Yes | Not tested |
| Robot and dock position, heading | Yes | Yes | Not tested |
| Localization | Yes | Yes | Not tested |
| Carpet, suction, water settings | Yes | Yes | Not tested |
| Station status | Yes | Yes | Not tested |
| Part life | Yes | Yes | Not tested |
| Current totals | Yes | Yes | Not tested |
| Lifetime totals, passes, pattern, resume, auto-empty, wash interval, drying time | Yes | Not sent by the made-up robot | Not tested |
| Drying state | No answer | Not sent | Not tested |
| List of past cleanings | Not checked | Not sent | Not tested |

All of these are processed readings, settings or counters. **No raw camera, laser, bumper, cliff or wheel data was found** in Bumper, in the client library or in the earlier live test. A reading that a docked robot does not send is not proof of a missing sensor.

The push names are partly guesses. Of the names Sweep listens for, only `onBattery`, `onChargeState`, `onCleanInfo`, `onStats`, `reportStats` and `onLastTimeStats` were found in Bumper. The made-up robot sends the names that Sweep expects, so the simulation cannot show whether the real Cube uses them.

## 5. Map availability

| Kind | State |
| --- | --- |
| Simulated | Works: outlines, walls, a changing outline, a new floor, robot trail and dock |
| Cached | Saved floor plans still open without a connection. They are not live |
| Live, through the cloud | Rooms, centers and connections. **Outlines were left out** |
| Live, local | Not tested |

Other projects report that Yeedi robots push outlines after a map request, mostly while cleaning. Sweep Local only listens and never asks. With the robot docked, expect no outline even over a working local connection.

## 6. Remaining cloud dependencies

- First pairing, the account and the first map.
- Every live reading and every command in Sweep today.
- The robot's clock, possibly. Bumper's source says that robots start with an unset clock and offers a sync, which is a write and stays off here. A wrong clock makes Sweep ignore every message.
- Firmware updates. Bumper also hands robots one fixed update address (`EcoUpdate` in `bumper/web/plugins/api/users.py`), which a DNS change alone would not catch.
- What else the robot contacts by itself is unknown.

Not dependent on the cloud: saved plans, the demo, the simulation and all tests.

## 7. Blockers to genuine offline operation, in order

1. **No path from the robot to a local server.** Needs an approved DNS or router change.
2. **Certificate trust is unknown.** If firmware 6.2.7 accepts only the vendor's certificate, this ends here, because the check will not be bypassed.
3. **Bumper lets anyone on the network command the robot.** Needs isolation or a permission layer first.
4. **The robot's clock without the cloud is unknown.**
5. **No evidence that the Cube pushes these readings to a local broker**, or any outline while docked.

### Current limits and next check

With no extra hardware, always-on host, DNS or router changes, there is no verified route for this firmware to reach Bumper. A guest network by itself does not change the destination. Do not expose Bumper publicly. Keep the Cube paired and avoid resets.

The next check within these limits is a Windows rerun of the simulator in section 9. Check the Linux and Windows results separately. A passing simulator shows only that the software processes reports. Hardware support needs separate evidence of a supported server selection method and a real connection.

## 8. Review of PR #15 and PR #16

No way was found for the listener or the dashboard to command the robot: it sends CONNECT and SUBSCRIBE only, uses a user identity, has no action routes, and the page needs its private link.

| Finding | State |
| --- | --- |
| A message with a wrong clock looked the same as a silent robot | Fixed here: counted and shown |
| A made-up robot on Bumper was shown as "Bumper connected · fresh reports" | Fixed here: a `SIMULATED` device has to be declared, and the page says so on every reading |
| Push names known to Bumper or the client library were not subscribed (`onPos`, `onCleanInfo`, `reportStats`, `onLastTimeStats`, `onMapTrace`) | Fixed here, 29 subscriptions for 24 readings |
| An outline still decoding at the end was lost | Fixed here |
| Listening was fixed at 90 s | Fixed here: `SWEEP_LOCAL_SECONDS`, up to 15 minutes |
| The docs asked for a subscribe-only Bumper account | Corrected here |
| The DNS and certificate needs, and "only if the owner asks", were removed from the roadmap | Restored here |
| `npm test` failed on Windows | Timing assertion changed. Windows rerun pending. |
| Tests did not check Sweep's client identity or the approval switch | Added here |
| Part life was never accepted, and cut outlines were dropped | Already fixed in PR #16 |
| The report claimed zero motion commands | The listener counts outgoing MQTT PUBLISH events and closes on any such event. This measures only this client. |
| Offline checks counted comments as evidence | The checker skips Python comments, documentation strings and Markdown examples. |
| Overlapping outlines were dropped | One active decode and three queued. Excess arrivals, duplicates and stale readings are rejected. |

## 9. Repeat it

On Windows, `powershell -ExecutionPolicy RemoteSigned -File local-lab\windows-check.ps1`. It works inside `local-lab`, tests this branch and `main`, and opens the demo. When Docker Desktop is running it also builds the pinned Bumper, connects the made-up robot, and removes the containers and their data again.

## 10. Update, 31 December 2026: Sweep's own local server

Software and simulation only. No robot, account or vendor server was contacted. The [hotspot procedure](LOCAL-TEN-MINUTES.md) is on hold. See the [independent review](INDEPENDENCE-REVIEW.md) and [new panel matrix](INDEPENDENCE-DESIGN.md#which-features-can-use-the-link).

### New public evidence

- **A Yeedi robot has worked with Bumper.** [ha-yeedi](https://github.com/ciscouf-ops/ha-yeedi/pull/10) reports a yeedi vac max (class `04z443`, firmware 1.2.9) on two setups. It refused EC certificates and accepted RSA ones, sent its messages to port **443**, and asked for `mq-ww.ecouser.net` or names such as `jmq-ngiot-fr.area.ww.ecouser.net`. Section 2 said that no Yeedi model was reported. That was true for Bumper's own page only.
- The same project had a yeedi cube tested by a user, but only through the cloud. **No report of any Cube on a local server was found.**
- Against it: the vendor closed a gap in certificate checks for several Deebot X1, X2, X5 and T10 models ([advisory](https://www.ecovacs.com/global/userhelp/dsa20241217001)). Yeedi is not named there. Bumper lists the T10 Plus as working on 1.7.2 and as needing changed files on the robot on 1.7.5. A Cube on 6.2.7 may have the same fix.

### What exists now

| Part | File |
| --- | --- |
| Transport: the controller talks to the cloud or to the local link. `--local` chooses, the cloud is the default | `server.cjs`, `local-link.cjs` |
| Broker for one claimed robot. Only Sweep’s internal operator stream forwards requests. The loopback browser has a separate control API | `local-broker.cjs` |
| Address, certificate, name and time service on the hotspot address only | `local-server.cjs`, `local-cert.cjs` |
| Simulated Cube, also through the real Bumper | `local-lab/cube.cjs`, `local-lab/bumper-link.cjs` |
| Check and test for Windows | `local-lab/ready.ps1`, `ready-admin.ps1`, `ready-test.ps1`, `recovery-windows.ps1` (disposable Windows only) |

Bumper is used for comparison only. Its open command access (section 2) is why a real Cube never connects to it.

### The five blockers

| Blocker | Now |
| --- | --- |
| 1. No path to a local server | A possible path without router or hardware: the PC's hotspot. **Untested.** Windows may keep port 53, see below |
| 2. Certificate | Still unknown. The test answers it first |
| 3. Anyone can command the robot | The broker checks direction. Independent device authentication remains open |
| 4. Clock | The local server offers the time if the Cube asks. Sweep also measures the Cube's clock from its answers, so a wrong clock no longer hides map messages. Nothing is written to the robot |
| 5. What the Cube pushes locally | Still unknown. The report of the test counts the message names |

### Over the simulated local link

The earlier comparison covered status, faults, rooms, map outline, saved maps, positions, trips, 23 checks, settings, routines, every button, room and rectangle jobs, Drive with its automatic brake, Stop, Pause, room routes, history. The test compares every answer and every command with the cloud path.

Not the same, or not there:

- Yeedi sign-in, email code and "keep me signed in". Local mode has no account.
- Firmware updates. The server never names an update server, so the Cube cannot find one while it is local.
- The Yeedi app, its notifications and voice assistants, while the Cube is local.
- Drive is only on the hosted page. `--local` opens the desktop page, which has no Drive. The hosted page was tested over the link, but there is no ready start for it.
- The read-only test page refuses Stop like every other command. The Cube stands on its dock then.
- Installed releases do not contain local mode. It needs the repository folder.

### Known limits

- **Port 53.** Windows runs a name service for its hotspot. Whether a second program may use the hotspot address next to it differs between reports and was not tried. The check finds out. The hosts file is the second way, and whether the hotspot uses it is checked before the Cube is touched.
- The name service leads all vendor names to the PC and answers nothing else. With the hosts file, names that are missing from the list still lead to Yeedi.
- The hotspot shares the internet. A fixed number address inside the firmware would still reach the outside.
- A robot's own password cannot be checked, because only the vendor knows it. The hotspot password is what keeps strangers out. A stranger could pretend to be the Cube and show wrong readings, but could not command it.
- A start that was not answered may have reached the Cube. If the Cube then stays silent for ten seconds, the connection is cut so that the start cannot arrive later. If it still talks, the connection stays open for Stop.

### Repeat it

`npm run local:test`, `npm run local:simulate` for the page with a simulated Cube, and `pwsh -NoProfile -File local-lab/ready-test.ps1` for the decisions of the Windows script.
