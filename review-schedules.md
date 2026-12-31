# Cube schedule review at 0cd3b76

Run `node --test review-schedules.cjs` with Node 24 after `npm ci --ignore-scripts`. Four passing controls and eight failing safety assertions on this commit. Each test starts its own loopback host using the project's fake transport, account and Cube. The tests simulate partial replies. They do not establish how often a physical Cube sends them.

## High priority • an enabled schedule can look deleted

S5 starts with two enabled schedules. The fake acknowledges a delete without applying it, then reports code 0 and `{}`. The host returns **confirmed** with no rows, even though both schedules remain active. The unrelated row also disappeared from the reply. That discrepancy is detectable. A single remaining job plus an ambiguous empty reply leaves even less evidence.

In `hosted.cjs` around lines 846–868 the read adapter converts `{}` to `[]`. The deletion path in `cube-schedule.cjs` checks only that the target ID is absent and there are no unsupported entries. Preserve the original response shape and check that unaffected IDs are still present. For an ambiguous deletion, say the Cube may still start and require independent verification.

## High priority • malformed preflight can authorize an enabled add

S7–S11 start from an explicit `{}` and inject missing data, null, false, zero or an empty string at preflight. Each permits one enabled write. The fallback in `server.cjs` line 50 collapses these five values into `{}` before the schedule adapter sees them. For schedules, keep the original type and reject malformed data. Retain support for the observed explicit empty object when listing an empty Cube.

## Incomplete confirmation and duplicate risk

S4 and S6 show what happens after one accepted add followed by an empty object. The host returns **different**, never **confirmed**, but supplies an empty editable view and a new version. If the owner confirms the same add again and the next preflight is empty, two enabled jobs are stored. This requires a second explicit action. There is no automatic retry. Return an unconfirmed warning without another writable version for an ambiguous readback, and ask the owner to verify before adding again.

S12 returns the newly added job but omits the previous job. The new row matches and is confirmed. The list silently loses the previous row. Treat the list as incomplete and warn about the missing schedule even when the new row matches.

## Passing controls

S1 confirms one enabled add after two explicit empty objects and a matching full readback. Reusing the original token sends nothing. S2 and S3 detect both directions of list change at preflight and send no write. S4 confirms the empty readback alone cannot verify an add.
