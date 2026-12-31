# Hold no-go changes and destructive zone edits

Reviewed 0cd3b76 with synthetic positions, room boundaries and an in-memory Cube. Run `node --test review-zones.cjs`. On this baseline Z1–Z7 and Z11–Z12 fail, and three controls pass. These are tests for the desired behavior. No physical behavior is established.

- Z1–Z2. A single diagonal spans the two walls beside the dock. Two overlapping perpendicular barriers close the same pocket. All new segments clear the dock by at least 700 mm. Both changes return saved. The editor measures distance to the proposed shape alone (zone-edit.cjs lines 87–90). Check a connected exit with the robot footprint against walls and the combined no-go set. A move also needs a safe intermediate state while both zones exist.
- Z3–Z4. Two missing positions allow a no-go area over the synthetic dock when the page sends dock=false. A Cube-only fix is advertised as a dock fix. Keep the two positions distinct and refuse unsafe changes when the dock cannot be located. The warning in web-zone-edit.js cannot establish clearance.
- Z5. A different shape takes over the same ID during the idle check. Delete removes the replacement and reports saved. Recheck map, list, selected geometry and cancellation after the asynchronous idle check, immediately before dispatch. A final read reduces the race. Only a conditional write or exclusive ownership would fully prevent a competing editor from changing it in flight.
- Z6–Z7. If another zone vanishes on add, or if rounding moves the replacement from 510 to 480 mm from the dock, Sweep deletes the original and reports saved. Require the exact expected delta, recheck clearance on the returned geometry and retain the original if evidence conflicts. Do not retry either write.

Z8–Z10 verify early stale-list rejection, ignored add, Stop between writes, direct overlap rejection and normal move. No-go restrictions should be independent of no-mop behavior.

## Follow-up at 5f87332

Z1 and Z2 now pass. Z3–Z7 still fail. Two additional checks fail on both revisions.

- Z11. Moving the vertical barrier to the horizontal position can leave both active if Stop arrives after add. Sweep returns both. The new reach check excludes the old segment before the first write. Check both the intermediate and the final geometry. Do not send a cleanup command after Stop.
- Z12. A 250 mm hole between the end of a barrier and the outside wall counts as an exit. Using the 175 mm body radius from the new guard, the Cube needs at least 350 mm. Account for clearance from the perimeter as well as zones. Where geometry is unknown, do not promise the dock is accessible.

Run `python tests/review_zone_order.py` with Playwright and Chromium from the repository root. At 320 and 1366 px a cached map numbers the left area 1, but the fresh editor list is reversed. Selecting “No-go area 1” and confirming sends the ID for the right area. The browser test intercepts the request. It does not apply a delete. The selected outline is a visual cue, but the accessible labels disagree. Bind map numbers and editor numbers to the same snapshot and invalidate confirmation when they disagree. The browser case was run against 0cd3b76. The relevant page code is unchanged in 5f87332.
