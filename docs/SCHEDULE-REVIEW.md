# Second review of draft #55

Keep schedules disabled and outside the release. These tests target `270f467e94e0255672badea8c42d6f07847e1fe7`. They use synthetic accounts, loopback servers, a fake Cube, a simulated clock and an in-memory SQLite archive. No service settings or external accounts are needed.

Run from the repository root with Node 24.

```sh
npm ci --ignore-scripts
node --test tests/schedule-review.cjs
```

[The 22 checks](../tests/schedule-review.cjs) assert the desired behavior. On the reviewed revision the command exits nonzero with **14 failures and 8 passes**. They run separately from the existing S1–S12 checks. To isolate a case, use `node --test --test-name-pattern='^R7 ' tests/schedule-review.cjs`.

## Failures to reproduce

| Cases | Interleaving | Observed result |
| --- | --- | --- |
| R1 | Hold the write lifting a previous Stop. A second server records another Stop. Release the old write. | The old request clears the new hold and a Start follows. |
| R3 × 2 | Hold the first plan read of an incoming save. Complete Off or logout elsewhere. | The pending save restores a sign-in and allows a scheduled Start. |
| R4 | Hold the final scheduled write reply. Turn everything off, then press Stop on a second server. | Start follows Stop without a late Start warning. |
| R7 | Fail one read of the account deletion marker after saving a schedule. | The plan, sign-ins and Stop hold disappear without a deletion request. A newly saved schedule starts a minute after Stop. |
| M1, M2 | Stop on B immediately before A’s manual Start write, or after the write while the reply is held. | The first case sends a cancelled Start. The second sends Start without warning B. |
| R2, R2b, R5 | Delay a sign-in erase during Off, a single pause or a competing save. Let a newer save finish. | A schedule appears on, but its sign-in is missing or no longer matches it. |
| T1, T2 | After an unconfirmed scheduled attempt, issue manual Start or Pause, then restart. | A second schedule tries again after one minute, inside the ten-minute interval. |
| T3, T4 | Delay the final archive reply by 1.9 or 2 seconds. | Scheduled attempts are 598.1 seconds apart. A manual attempt is followed by a scheduled attempt after 23 seconds. |

The eight controls cover an orderly release followed by Stop, three expiry boundaries, three late-window boundaries and 40 duplicate wake requests with a restart and clock rewind. The last case produces one attempt.

## Reading the failures

Start with the shared cancellation logic and cleanup in [schedule-runner.cjs](../schedule-runner.cjs). A release should refer to the hold the user saw. A save should retain the cancellation version it began with. An unavailable deletion marker cannot establish deletion. Cleanup must apply only to the sign-in version it owns.

Keep uncertainty visible when a dispatch may already have been committed. A later Off must preserve that information for Stop. Check the two independent cooldowns against dispatch time. A manual action must not shorten the interval between scheduled runs.

If the storage protocol changes, check that each barrier still catches the intended operation. A missed barrier, timeout or unexpected setup failure is not evidence that the original race survived.
