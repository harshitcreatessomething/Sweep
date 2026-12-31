# Sweep PR 38 deletion review

Tested against `45c0d62d78468028e1df4af837ed9a7c31f9f382`. These ten regression tests assert the desired behavior. All ten failed on that revision, even though its existing suite passed.

## Run offline

From the root of an isolated Sweep checkout of PR 38, use Node 24 with dependencies installed via `npm ci --ignore-scripts`. The browser tests need Python Playwright with Chromium available. No sign-in, robot, archive credentials or running service are needed.

```sh
node --test tests/erase-review/erase-regressions.cjs
python tests/erase-review/erase_browser.py
```

Set `CHROMIUM_PATH` if the local Chromium executable is outside the Playwright installation. The Node tests import the checkout’s synthetic archive fixture, use loopback servers and temporary storage, and replace the robot transport. The browser tests intercept every request. The concurrency test sends a Start request only to the local mock. A nonzero exit is expected until the regressions are fixed.

## Fix order

1. **Scope consent to one owner.** Confirm on A, let a status read return 401 and restore B. The current UI allows one click to delete B. Clear the form on every account change and verify the confirmation belongs to the current session.
2. **Keep Stop reachable.** Switch the mock from idle to cleaning after the last read. The server still signs the user out. Pause deletion until fresh status confirms the Cube is safe. During deletion, reject new movement requests from every tab and keep stop controls available.
3. **Prevent data from returning.** When the deletion marker cannot be read, hold old copies until the check succeeds. Invalidate existing sessions on other servers and reject late writes from other tabs. Persist revocation across restarts, including without a cloud archive.
4. **Cover the whole account.** An inventory must include unpaired devices and inactive local floors. Report any remaining browser copy if local storage removal fails.

## Integration with PR 39

The separate history branch permits a floor with no outline and a timestamp of zero. Comparing only the map timestamp against a default zero marker discards valid runs. Apply a confirmed deletion marker to each retained run and prevent queued writes from reintroducing an erased floor. These integration checks are separate from the ten regressions above.
