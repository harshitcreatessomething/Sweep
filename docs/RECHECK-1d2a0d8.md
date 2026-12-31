# Supervised visit decision for 1d2a0d8

**No. Hold the whole-home visit.** At `1d2a0d8ee99683fa22d4cbde35ec5b1e28165411`, a single phone can lose both Stop and the visible instructions for stopping the Cube. Three separate connection handoffs also left an explicit Stop on failed authorization. These reproductions use one server. None depends on two hosts overlapping during deployment.

## What the owner sees

In intercepted Chromium, tap Clean all and show confirmed Cleaning off the dock. Refuse the next Stop with HTTP 401. Restore the session, select the Cube and hold the first status reply. The command was refused. The owner sees “Checking Cube…” with neither a reachable Stop nor visible physical-button guidance. The same gap occurs if opening Record a test caused the 401. The fallback appears once that read returns 503.

A fresh page load while cleaning also has no fallback while waiting **or after** that first read fails. An ordinary read-triggered 401 does show the bar. On a 320 × 568 screen, scrolling to the bottom moves the entire 70 px warning above the viewport. A later successful read restored Stop and cleared the bar in each recovery check. No control was replayed.

In `web-login.html`, `promptUser()` hides the controls, then `boot()` hides the account warning and opens the main view before awaiting status. Only the end of `sync()` updates the bar, and `couldStop` starts false on reload. Show the fallback before switching views whenever Stop is unavailable and movement is possible. Keep it within the viewport through delays, failed reads and scrolling. Preserve the refused Stop message independently of the hidden control panel. Clear guidance when a usable Stop returns or the situation is resolved.

## Three ways a fresh sign-in loses Stop

| Order in the simulation | Result | Where to start |
|---|---|---|
| Deliver Start, hold only its answer, expire the connection, fail Stop, select a fresh owner connection, then return Start success. | The late Start warning survives, but the next explicit Stop returns 400. Only Start reached the simulated Cube. If Start answers first, Stop on the new connection works. | `remote.cjs` in `send()` clears `r.failed` on the older success. Track outcomes in command order per connection so an older answer cannot clear a newer failure. |
| Hold A’s failing Stop. B and C both sign in successfully. C signs out before A settles. | B’s Stop goes through A and fails with 400. Neither Stop arrived. With C still signed in, B can Stop. | `hosted.cjs` in `select` drops B's spare as soon as C arrives. `renewed()` then discards closed C. Retain a bounded fallback for a still-authorized session and release superseded feeds exactly once. |
| The last owner signs out while the final archive read is held. Expire that old authorization. The same owner signs back in before the save drains. | Stop uses the signed-out connection and returns 400. The same owner can still see the old recording. Without the delayed archive path, Stop uses the new connection and recording is off. | `forget()` leaves a zero-user entry in `active` until the final save completes. Separate cleanup from the connection offered to new sessions. Do not wait on the archive to Stop. |

These are new presses. Never retry a control automatically. The recording observation involves the same owner. No guest obtained it.

## Map and history

With a fake Stop outstanding, a second receiver opens. A room rename returns 200 with `saved: true` and both phones see it. If the second receiver takes over, the edit vanishes immediately and stays missing on fresh sign-in. If the waiting receiver gets a drawing and is then discarded following a successful Stop, the first phone still shows the edit but a fresh sign-in loses it. These cases use local storage without a browser or cloud copy to restore from.

An observed whole-home run and an observed room run each survive ordinary logout as partial history. Both disappear on replacement. In `hosted.cjs`, `renewed()` disconnects the old client without finishing its history. In `server.cjs`, each receiver already has a writable book and `disconnect()` drops that book. Keep a single writer per account, Cube and floor. Preserve current edits and bounded partial history when switching receivers. Keep the new revision separation.

## Passed checks and scope

- Recording on, one owner, Clean all → Stop after one simulated second → Clean all → Pause → Resume → Stop → Dock. Each action arrived once. The status distinguished returning from charging.
- The 25-second Start guard held through 24.9 seconds. The prior in-flight Start, failed preflight, minute read, stale room selection and record-field regressions passed. An old floor choice produced no new plan or room command.
- All phones leaving without an archive closed both feeds. Erase was refused during a pending command and closed both sessions afterward. A departed spare was never used. A separate viewer and controller could Stop without reading the owner's record or taking over its connection.
- Before reconsidering the visit, rerun these cases and keep the single-phone checklist limited to the sequence above. End the visit on uncertainty. The guide's Dock failure instruction should explicitly require verified standstill before handling the Cube.

## Reproduction

Apply only this review commit's test diff to a disposable copy of the exact candidate. The review branch carries older application code. Keep the candidate's existing exclusion for overlapping hosts without retirement. From that copy with Node 24 dependencies installed and a local Chromium available to Playwright, run

```sh
git diff 003884be18b35d404ea135d4c9bf2fbc12274d7a origin/codex/final-review -- tests/ | git apply -
node --test --test-concurrency=1 tests/recheck-spare-life.cjs tests/recheck-swap-data.cjs tests/final-visit-host.cjs tests/final-swap-map.cjs tests/final-visit-record.cjs
python -B tests/recheck_bar_browser.py
```

The candidate's existing npm suite passed 869 of 869 counted tests. The five focused Node files passed 49 of 56 including 12 of 19 new checks. The new browser file reproduced five failing assertions in four of five methods. Failures assert the desired behavior. Existing recovery and visit browser tests passed 10 of 10, plus ignored Stop and Pause at 320 and 1366 px and the Route walkthrough at 320, 390, 820 and 1366 px.

Linux simulation only. All data and transports were synthetic. Node used loopback with outbound sockets blocked and the legacy TLS probe simulated offline. Chromium requests were intercepted. No live service, robot, Windows helper, physical phone, WebKit, merge or deployment was used.
