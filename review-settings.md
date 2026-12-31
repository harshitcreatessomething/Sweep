# Cube settings check at 0cd3b76

Run `node --test review-settings.cjs` with Node 24, the project dependencies, Python Playwright and Chromium. Set `CHROMIUM_PATH` if using an existing Chromium installation. The assertions describe the expected protections. On this commit **6 fail and 4 pass**. The test uses two independent loopback host instances and the project’s synthetic cloud. The browser check loads the real panel with intercepted answers and no network access.

## Findings in priority order

1. **S1 · Pending Wash and child lock can be sent after Stop on another host.** Hold the first host’s final charging check or child lock read, wait for the second host to acknowledge Stop on the same fake Cube, then release the read. The fake transport records Stop followed by `setWashMop` or `setChildLock`. Both controls on one host pass. The gate in `hosted.cjs` is local to each `create()`. Keep writes disabled across overlapping hosts until a shared per-Cube cancellation check covers these dispatches. The separate shared-stop branch was outside this test.
2. **S4 · Duplicate delivery can send Wash twice.** Lose the first reply, then deliver the identical confirmed request again. Both reach the station transport. This takes two requests. I saw no automatic retry from one request. Use a single-use confirmation tied to the Cube and action, consumed before dispatch. Require a new deliberate confirmation after an uncertain result.
3. **S6 · The panel confirms a reset that did not happen.** The mock acknowledges a brush reset but still reports 990 of 1,000 units. Chromium displays “Saved. Confirmed by your Cube” because `web-cube.js` accepts any read-back at or above 99%. Compare the underlying counters before rounding and report an unchanged reading as unconfirmed.
4. **S5 · Null volume and quiet start both reach the transport.** In `cube-settings.cjs` an invalid value normalizes to null and then passes equality against null. Enforce a numeric volume and string clock fields before normalization.

S2 denied both viewer and controller access to settings, a station job and a part reset. S3 verified one write per request with a refused value, silent acknowledgement and missing read-back. No physical Cube, external account, Windows run or WebKit test was involved.
