# Final review of the supervised visit

**Hold the release and the visit.** The owner can lose access to Stop during recovery. A copied test record can contain private values. Keep recording off and do not circulate records. The hotspot test stays on hold.

Reviewed `545ee7210c1159c99148131862e6c2b280d31a4e`. Repeated the new checks on `8c234013da83101f8c12085ac9169aabc4eb5e65`, which changed fixtures and the guide. The application code and the failures were the same. Also checked the follow-up warning on `8c765c08410e0c3f3d18fe81fffe9abf34394cd8`. This branch adds tests and review notes only.

## What happened during the visit

All observations below use fake responses. A request leaving Sweep, the Cube acknowledging it and the Cube physically stopping are three different events.

| Situation | Can the owner stop? | What the owner sees and what to change |
| --- | --- | --- |
| Cold server, idle Cube, first Start and immediate Stop | Yes in the successful simulation. Session lookup recovered from one 503. Start and Stop each went out once, with or without recording. | The page waited for a new status before showing Idle. Keep retries limited to safe reads. |
| Phone locks and returns | On return with the same session, yes. Stop worked while the replacement reading was held open and the ticket was cleared. | The page said it was checking. This uses visibility events in Chromium. A locked device and real iOS suspension remain unverified. |
| Yeedi authorization expires during cleaning | **No guarantee.** A refused Stop gave a warning and no simulated stop. Even a second owner who had just signed in and selected successfully got HTTP 400 on Stop. | The second verified connection was discarded because the first still had a non-null sample. Both requests used the expired connection. In `hosted.cjs:709–717`, separate connection validity from the last sample. Retain a fresh verified path for this same account and Cube. Never resend a failed action automatically. |
| Two phones on one server | Stop cancelled a Start still checking status. A Start already on the wire could arrive last. Both phones got the late warning and a new, explicit Stop worked. | A different case left **Idle** from a prior Stop visible beside **Cleaning** and Pause after a new job began. Expire success text when a newer sample contradicts it, preserving unresolved warnings (`web-login.html:1965–1984`). |
| Server restarts during cleaning | A Stop with the old binding was rejected before dispatch. Remembered login, successful selection and a new press worked. Temporary or revoked login required sign-in. Missing battery data blocked selection even with a restored login. | A rejected Stop with expired Sweep login correctly pointed to the physical button. On an ordinary poll returning 401, both Stop buttons disappeared even after session and selection succeeded. On a visit read returning 401 the page required reload. On a lost Stop reply racing recovery the page returned to Cleaning with no warning. See below. |
| Old and new servers overlap | **No shared cancellation.** With the old host checking Start, the new host acknowledged Stop. Releasing the old check delivered Stop then Start. Retiring the old host before release prevented Start. | This reproduces the known overlap risk. Keep controls unavailable across the overlap, drain the old host, verify a single writer and keep the quiet window. A health check cannot establish this. |

### The eight-second warning can take much longer

On `8c765c0` the new warning appears with the 8.5-second reading supplied by `tests/stop_ignored_browser.py`. All four of its phone and desktop checks passed. The hosted server has a different clock. In both ignored Stop and ignored Pause tests, with instant replies and no intervening minute tick, these were the actual sample ages relative to the acknowledgement.

| Seconds after acknowledgement | 5 | 8 | 10 | 15 | 17 | 20 |
|---|---|---|---|---|---|---|
| Latest sample timestamp in seconds after acknowledgement | 0.85 | 6.5 | 6.5 | 6.5 | 17 | 17 |

The condition in `web-login.html:1980` on that commit needs a sample timestamp at least eight seconds after acknowledgement. The interrupt timers fire at 850, 6,500 and 17,000 ms (`remote.cjs:145`). With five-second polling aligned to the command, the first qualifying poll is at 20 seconds. An independent minute tick can change this. Add a status read at the intended deadline and give immediate physical fallback guidance while Stop is unconfirmed. Never repeat a command to get a reading. The new warning also needs a pending expectation, so it cannot resolve the lost-reply and stale-success cases below.

### Recovery needs a persistent warning

In `web-login.html:2274–2277,2304–2320,2356–2363,2436`, resetting the page hides both Stops. A recovering read still owns the reading flag, so the successful selection's nested refresh does nothing. The next ordinary poll runs on a five-second interval (`web-page.cjs:50`). A visit 401 takes the generic sign-in path instead. The serial change also drops a pending Stop error at `web-login.html:2030`.

Show the physical fallback immediately while control is unavailable. Preserve an unconfirmed Stop across view resets without bringing old account data into a new session. Finish a fresh read promptly after verified selection. Use the same recovery path for a visit read and refresh the recording indicator. Never infer that motion stopped, switch targets or replay the command. A fresh owner action after reconnection is a separate request.

## The private record

- **Confirmed disclosure.** A normal owner schedule listing with synthetic room data copied a map ID used as an object key and a label from a JSON-shaped room name. An accepted schedule extension retained owner, room, network and numeric metadata on both read and write. An irrelevant request field also reached the Stop line. `visit.cjs:7–27,52–54` accepts arbitrary keys and short values, parses untrusted text as JSON and copies page labels and error strings. Replace this with explicit per-command field paths, enumerated states and fixed outcome labels. Skip unknown keys and avoid decoding free text. Actual Cube reply shapes remain unverified.
- **Controls that passed.** Viewer and controller tickets were denied start, read and end. Both could still Stop, and their actions stayed out of the separate owner's record. Ordinary position coordinates, room strings, network values, sign-in canaries and transport errors did not appear. No real sign-in or network data was used.
- **Timing.** The recording hooks run inline at `server.cjs:26–33`. A held settings read did not block Stop. A malformed reply did not throw through the recorder or mutate the Stop payload. But even a full record still formats replies. A 100,000-element flat array was scanned to its last entry. With 3,999 ms simulated preflight and 2 ms charged only for that full scan, Start succeeded without recording and safely cancelled with recording. Stop went through in both. The 2 ms is a modeled cost. Keep the four-second freshness limit in `remote.cjs:74–82`. Bound the work before traversing data and skip it entirely once full or expired.
- **Renewal.** Once the old sample became null the new connection worked. Two Stops reached the simulated Cube, with two page acknowledgements but only one recorded outgoing Stop. The replacement client lacks the hook until the next read (`hosted.cjs:713–716,755–766`). Attach the live recorder on swap. A process restart loses the in-memory record even with a remembered login. Report that loss honestly.
- **Lifetime and deletion.** The owner read clears an expired record, but the recorder itself still accepts pending answers and commands after two hours without that read. The timer and early control path skip the expiry check. At 60 visit operations in ten minutes, Delete returned 429 and the record was still available later. Let the validated owner end it independently of the reading quota. Enforce expiry at every hook, clear retained summaries and detach promptly. The 400-line limit also means a copy can be incomplete.

## Corrections to FIRST-RUN-TOGETHER.md

These are prerequisites for a future separately authorized visit. The review does not authorize a release or a physical test.

1. **Before any movement, lines 9–19.** Compare with Yeedi while stationary, then close it on all phones. Verify the intended Cube, child lock off, the documented physical stop method available, no pending job or automatic start, correct floor, room correspondence and both types of exclusion. Sweep's saved names can differ. Do not continue on ambiguous safety information, unreadable barriers or a mismatch. Use one unlocked phone, one page, one person beside the Cube. Remove the recording and copying step until privacy is fixed.
2. **First controls, lines 20–22.** Require observed standstill and matching fresh status after Stop and Pause before advancing. A timer or acknowledgement cannot substitute. On uncertainty, use the verified physical fallback immediately and end the visit. Do not carry a Cube that may still move or receive a delayed Dock.
3. **One room, lines 23–25.** Skip this step unless remote and room runs are already authorized and enabled. Start idle and charging. Choose the original room, set **Start and finish**, clear avoidance, compare and check the target and profiles. Confirm supervision within one minute. The route is a preview. Stop on any discrepancy. After a verified stop and fresh Idle, leave Route for **Clean** to enable Dock. Wait for Charging. The dot can age or vanish. Replay depends on observed samples, and unobserved space does not prove a missed cleaning. See `web-login.html:954–960,1083,1870–1877,2061–2063` and `hosted.cjs:944–948`.
4. **Second visit, lines 31–41.** Check baselines and restore one supported change at a time. Skip volume up at maximum. A failed child-lock reversal ends movement testing. Wait for each station operation to finish before starting another conflicting job. Acceptance alone does not prove completion.
5. **Schedules and zones, lines 42–44.** Defer schedule writes pending separate approval. Today's weekday repeats weekly on the Cube's clock. Stop, logout and turning a feature off do not remove it. If later authorized, check the day and clock first and reconcile deletion in Yeedi even after an uncertain save, missed start or failed delete. Never leave an unresolved schedule. Confirm idle and charging again before any zone edit. Compare the entire list before and after, including cleanup. Do not repeat uncertain writes. See `docs/CUBE-SCHEDULES.md` and `zone-edit.cjs:135`.
6. **Release instructions, lines 50–58.** Separate operator work from the owner visit. Require Harshit's exact commit authorization, verify the effective remote and room switches first, and keep optional writes off. `SWEEP_CUBE_SETTINGS` also gates on-Cube schedules and zone editing (`render-edge.cjs:66–67`, `hosted.cjs:815,864`). The later guide corrects the “change no setting” wording and defers the Worker. If deferred, say that deletion is unavailable. Verify the exact release through deployment metadata. The page label is a keyed hash of page content and `/health` is liveness only. Avoid rollback to `2ad3b6f` after a deletion. A pre-deletion session can restore old map data. A missing history entry does not guarantee stored replay data is gone. See `HOSTING.md:123–126`.

## Reproduce

Run from the repository root with Node 24, dependencies installed without install scripts, Python Playwright and local Chromium. Set `CHROMIUM_PATH` if needed. The review files run separately from the release suite. Failing assertions describe the intended safe behavior. Do not count them as distinct incidents.

```sh
node --test tests/first-visit.cjs visit-test.cjs
node --test tests/final-visit-host.cjs tests/final-visit-record.cjs
python -B tests/final_visit_browser.py
python -B tests/final_route_guide_browser.py
python -B tests/visit_browser.py
```

| Check | Result |
|---|---|
| Release Node suite on 545ee72 | 832 counted tests passed, plus the closing scripted checks. Outbound sockets were blocked and the legacy floor test's TLS probe was simulated offline. An initial network guard exception and one timing miss were followed by a clean full run. |
| Original visit scenarios | 139 rehearsals, the document comparison and 4 original recorder checks passed (144 total). |
| New host and recorder checks on all three commits | 14 passed, 15 failed, including two checks of whether the host supports the later eight-second warning. |
| New 390 px Chromium checks on all three commits | 3 passed, 4 failed. |
| Route walkthrough on all three commits | 320, 390, 820 and 1366 px reproduced the missing steps. |
| Original recorder page on 545ee72 | Passed at 320, 390 and 1366 px. |

No real accounts, network devices, physical Cube, iOS hardware, Windows, WebKit, deployment or merge were involved.
