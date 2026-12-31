# Stop on narrow screens

Reviewed `0cd3b76` in Linux Chromium with synthetic owner frames. The page runs with its hosted content policy. Playwright intercepts every request. The tests observe only whether the page requests Stop. They cannot confirm physical braking.

## High priority — a version notice can swallow a Stop tap

While cleaning, start a touch at the centre of Stop. Let a status refresh report a new build, then release the same finger without moving it. At 320 × 720 and 320 × 844 **no Stop request arrives** in the fake transport. With an unchanged build both controls send exactly one Stop.

`web-login.html` inserts `#newVersion` above `main`. Showing it moves the control deck down 107 CSS pixels. At 844 px tall the centre moves from y=680 to y=787. At 720 px tall the floating button takes over at y=679 after the touch began at y=621. A visible Stop after layout settles does not protect a press already in progress.

Keep the notice outside the control layout or defer layout changes until the gesture and click finish. A valid press should send one Stop. Do not retry commands.

## Secondary — idle with a change pending

At 320 × 568, keep a setting change or schedule toggle pending and scroll up to the update notice. The regular Stop begins at y=653 and the floating Stop is hidden. The latest frame says idle, but a pending write could still be cancelled before dispatch. `placeStop()` checks the main command's busy state, missing these panels' own waits. Apply the same exception used by the zone editor while a write is in flight. This case requires scrolling and is distinct from the lost tap during cleaning.

## Controls and reproduction

Run from the repository root with Node 24 and Python Playwright. Use the installed Playwright Chromium or set `CHROMIUM_PATH` to a compatible Chromium executable.

```sh
python tests/review_stop_panels.py --notice-only
python tests/review_stop_panels.py
```

The first command runs the four touch cases. The full command adds 64 settled-layout cases at 320 × 568 and 1366 × 768. It opens the settings, schedule, zone and cleaning log panels and the update notice. It holds reads or writes, checks the actual hit target, then taps by screen coordinates without scrolling Stop into view. The update notice has no save action, so the busy case holds a status read.

All 32 settled cleaning cases sent exactly one Stop. During idle, 28 of 32 sent one Stop. The two pending changes above fail the test. The remaining two offscreen observations were the notice alone and the notice during a read at idle, where the app deliberately hides floating Stop. The suite exits nonzero on the four regression cases. No Windows, WebKit, device or robot validation was performed here.
