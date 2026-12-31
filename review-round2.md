# Second Cube review on 81462dc

These tests target Claude’s updated tree. The earlier review branch intentionally contains no runtime fixes. In a disposable checkout of 81462dc with Node 24 dependencies and Python Playwright, copy only the following tests from this review branch.

```sh
git restore --source=origin/codex/cube-review -- tests/recheck-pass.cjs tests/recheck-reach.cjs tests/recheck_press_browser.py tests/shared-cube.cjs
node --test tests/recheck-pass.cjs tests/recheck-reach.cjs tests/shared-cube.cjs
python tests/recheck_press_browser.py
```

All data is synthetic. Chromium requests are intercepted. Two-host tests use loopback, a simulated account, the mock transport and the archive Worker backed by in-memory SQLite. Failing assertions describe the desired safety behavior.

## Stop and one-use confirmations

- All five writes went out after Stop on the other host during a held check. Similarly, a move could delete the original after the other host acknowledged Stop between writes. The five healthy controls pass. Shared cancellation needs to protect the second write separately.
- Chromium at 320 and 1366 px sent Stop under a different binding if a held touch spanned a simulated reconnect to another selected Cube. A second finger elsewhere lost the primary Stop. Right and middle clicks each triggered an unwanted Stop. Track each pointer, use primary mouse buttons and bind both click and fallback to the originating session. Ten controls passed and eight assertions failed across the two sizes.
- The same pass never sent twice. Lost acknowledgements blocked replay. A previously issued pass delivered after Stop was still accepted for Wash, setting and reset. Missing read-back after an acknowledged setting or reset returned another pass. Two consecutive absent or null schedule replies authorized an add. Retain the explicit empty object exception only. Eight controls passed and seven assertions failed.

## Dock, floor and zone checks

All 12 previous zone checks passed. Six new cases failed, with two passing controls. A partition or narrow concave notch sealed a corner in the fixture but reach reported a way out. A walls-only floor with unknown reach still permitted a barrier. The floor could change with an identical list during the resting check and the original ID was deleted on the old floor. A corrected dock position did not invalidate clearance. A new barrier rounded down to 480 mm was reported saved. Check actual wall segments, original floor ID, latest dock position and stored shape before claiming success.
