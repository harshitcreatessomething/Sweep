# Hold no-go changes and destructive zone edits

Reviewed 0cd3b76 with synthetic positions, room boundaries and an in-memory Cube. Run `node --test review-zones.cjs`. Seven safety assertions fail and three controls pass. These are tests for the desired behavior. No physical behavior is established.

- Z1–Z2. A single diagonal spans the two walls beside the dock. Two overlapping perpendicular barriers close the same pocket. All new segments clear the dock by at least 700 mm. Both changes return saved. The editor measures distance to the proposed shape alone (zone-edit.cjs lines 87–90). Check a connected exit with the robot footprint against walls and the combined no-go set. A move also needs a safe intermediate state while both zones exist.
- Z3–Z4. Two missing positions allow a no-go area over the synthetic dock when the page sends dock=false. A Cube-only fix is advertised as a dock fix. Keep the two positions distinct and refuse unsafe changes when the dock cannot be located. The warning in web-zone-edit.js cannot establish clearance.
- Z5. A different shape takes over the same ID during the idle check. Delete removes the replacement and reports saved. Recheck map, list, selected geometry and cancellation after the asynchronous idle check, immediately before dispatch. A final read reduces the race. Only a conditional write or exclusive ownership would fully prevent a competing editor from changing it in flight.
- Z6–Z7. If another zone vanishes on add, or if rounding moves the replacement from 510 to 480 mm from the dock, Sweep deletes the original and reports saved. Require the exact expected delta, recheck clearance on the returned geometry and retain the original if evidence conflicts. Do not retry either write.

Z8–Z10 verify early stale-list rejection, ignored add, Stop between writes, direct overlap rejection and normal move. No-go restrictions should be independent of no-mop behavior.
