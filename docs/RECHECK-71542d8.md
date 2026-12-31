# One-phone visit at 71542d8

**No. Hold the visit.** The phone can lose both Stop and instructions for using the physical button. A touch that started on the map can also send Stop without the owner asking. Either result is sufficient for this decision.

I ran the hosted page and server at `71542d8cde90f24491c5aec92ecb8b4fe9e1786a` with a single Chromium page, one loopback server, recording on and a simulated Cube. The tests compare HTTP results with actions delivered to the simulated Cube.

## What blocks the visit

| Test | Observed result |
| --- | --- |
| Clean all is accepted. Lose the first status request, reload, and delay the session reply. | Over 15 seconds into the lookup there was no Stop and no button instruction. Releasing the reply restored Stop and showed Cleaning. Only Start arrived. |
| Clean all, Stop, wait for Idle, then Dock. Lose the first return status and reload as above. | The same gap occurred while the Cube was returning. Start, Stop and Dock each arrived once. |
| Fill the disposable browser origin's storage, confirm Cleaning, then reload with a delayed session. | The timestamp could not be saved. The owner again had neither Stop nor guidance. With free storage and a confirmed run, the existing test passed. |
| While cleaning, reload, hold the first read and touch the map where Stop will appear. Omit the cookie on just that read. Let the same server return 401 and recover, then lift the stationary finger. | Both pointer events began and ended outside the controls. Chromium targeted its click at the restored Stop. The server accepted it and the simulated Cube received Start and Stop. With the cookie present the identical gesture sent only Start. |

In `web-login.html`, `updateRemote` records movement only after a status report. A movement command can already have taken effect while the last report still says Idle. Treat possible motion as unresolved from dispatch through confirmation. Keep the physical-button instruction available during recovery even if the timestamp cannot be read or saved.

During the 401, `promptUser` calls `$('dismiss').click()`. The document click handler then clears `gesture` while the real finger is still down. The resulting Stop click passes `intended`. Tie a pointer click to its own press across recovery. Preserve genuine keyboard and assistive activation.

## Additional observations

- If Dock takes effect, its reply is delayed and an acknowledged Stop is ignored, the late Dock notice overwrites the physical-button warning. The Cube still reported returning after ten seconds. Stop stayed tappable. The normal ignored-Stop test passed.
- With touch alone, the original delayed-click test now delivered one Stop. I reproduced a duplicate only with mixed input. Hold a finger on Stop, press Enter while the page body has focus, then lift. One trusted Stop click produced two accepted requests and two simulated Stops. Keep keyboard and pointer press records independent.

## Reproduce

In a disposable checkout of the candidate, apply only the tests from this review. The review branch carries older application code. Use Node 24, Python Playwright and Chromium.

```sh
git diff 10e7f2a3ce4500c30cc7df9d2b7ba7dfede1af7f origin/codex/final-review -- tests/ | git apply -
npm ci --ignore-scripts
python -B tests/one_phone_browser.py FirstReading Phone.test_stop_appears_under_an_unrelated_touch_after_401 LateDock MixedInput
python -B tests/one_phone_browser.py
```

The Node suite passed 890/890 on rerun. The six new checks assert the desired outcomes. All six failed on this candidate. The original ten one-phone tests passed, including the sequence Clean all → Stop → Clean all → Pause → wait five seconds → Resume → Stop → Dock. The bar (5), recovery (3) and visit (7) checks also passed.

## Later

- The large-floor timing check in `zone-edit-test.cjs` missed its 1.5-second limit during the initial concurrent run and passed on rerun. It did not affect the decision.
- Other phones, overlapping servers, room and zone jobs, steering, schedules and settings are outside this review.

Linux simulation only. No Windows helper, physical phone, robot, live cloud, deployment or merge.
