# Whole-home visit at 2765cf4

**No. Hold the visit.** Can the owner lose Stop without seeing a direction to use the Cube button? **Yes.** Can one gesture send two commands or an unrequested command? **Yes.** Both reproduced commands were Stop.

One simulated owner, one open Chromium page and one loopback Sweep server per case. The application under test was `2765cf4223276f21a20e2408fb61933dc3113588`. The fixture replaces sign-in, device discovery, readings and the Cube transport. It counts the actions delivered to that transport separately from browser requests.

## Two input failures

- **One tap, two Stops.** With Cleaning confirmed, stall the browser main thread for 1.1 seconds just after Sweep handles pointer release. Chromium records one trusted down, up and click with one pointer ID. Both Stop requests receive HTTP 200. The simulated Cube receives `start, stop, stop`. With no stall the same gesture sends one Stop. In `web-login.html`, `endPress` schedules a fallback after 60 ms. In `operate` the check for an already sent Stop expires after 1,000 ms. Consume that gesture once, even if its click is late. Keep separate presses independent.
- **No Stop press, one Stop.** Reload during cleaning and hold the first status read. Put a finger down outside all controls. Release the read while the finger is still. Stop appears there. Both pointer events belong to the original non-control, but Chromium directs the click to Stop. Sweep accepts it and the simulated Cube receives `start, stop`. In `intended`, require a matching Stop press for a pointer click. Preserve keyboard and assistive activation, and the fallback when a genuine Stop press loses its target.

I saw no duplicate or unrequested Clean all, Pause, Resume or Dock in the phone simulations. No request replay was injected for either input failure.

## When the phone cannot stop the Cube

| Simulated failure after confirmed Cleaning | What was visible |
| --- | --- |
| Reload and hold the session request for over 15 seconds | Opening Sweep, then a server wake-up message. No Stop or physical-button guidance. Stop returned after the reply. |
| Reload without the temporary session | The sign-in form had no Stop or guidance. |
| Status returns 401, session recovery offers one Cube, automatic selection returns a generic 400 | Choose your Cube and an account error. No Stop or guidance after 8.5 seconds. |
| Stop gets 401 after losing the session | At 844 × 390 the sign-in screen put the instructions below the viewport. At 390 × 844 the owner could see the instruction. Only Start reached the simulated Cube in both cases. |
| Drop just the Stop request before delivery, let readings succeed | Stop stayed tappable. The page said “Connection lost. Check the Cube now.” It still reported Cleaning with no physical-button instruction after 8.5 seconds. |
| Acknowledge Stop on the way home but keep reporting the return trip | Stop stayed tappable. A renewed reading after 9.5 seconds still showed “Returning to dock” and “Sent. Checking robot status…” with no physical-button instruction. |

The fixed bar works while the main view waits for its first reading. `fallbackBar` hides it on account screens. Keep the advice visible through session lookup, sign-in and selection failures. Keep an unconfirmed Stop warning independent of successful status requests. The disagreement check in `updateRemote` recognizes cleaning but misses the return trip. Do not resend a command automatically.

## Reproduction and controls

The review branch carries older application code. In a disposable checkout of the exact candidate, apply only this review's test changes. Use Node 24, Python Playwright and local Chromium.

```sh
git diff 9e00d156e3ab504da950fb2b0bbc673e10f70175 origin/codex/final-review -- tests/ | git apply -
npm ci --ignore-scripts
python -B tests/one_phone_browser.py
python -B tests/recheck_bar_browser.py
python -B tests/final_recovery_browser.py
```

The candidate's Node suite passed 890/890. The existing bar checks passed 5/5 and visit checks passed 7/7. The older recovery check missed the bar after it moved outside main. The review updates that selector and checks opacity after the CSS delay. All three recovery checks then passed.

The new tests assert the desired behavior. Ordinary Stop and portrait refusal passed. The other eight checks exposed the failures above. With recording on, Clean all → Stop → Clean all → Pause → wait five seconds → Resume → Stop → Dock sent one command per press. The extra Stop on the return trip was deliberate in that test.

## Later, outside this decision

- Check replay protection for externally duplicated HTTP requests separately. A forced repeat of the same Pause or Stop request was accepted twice. The phone did not automatically retry a dropped request.
- Multiple phones, overlapping servers, room or zone cleaning, steering, schedules, settings and history remain outside this review.

Linux simulation only. No physical phone, Windows helper, robot, live cloud, deployment or merge.
