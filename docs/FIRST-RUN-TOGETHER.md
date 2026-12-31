# Ten minutes with the real Cube

What each unexpected answer means, and what to do then, is in [VISIT-SCENARIOS.md](VISIT-SCENARIOS.md).

Everything in this release was tested with simulated robots. This is the first check with the real one. Harshit stands next to the Cube the whole time. Nobody starts anything from another place.

## Before

- The Cube is on its dock, above 50 percent, with nothing paused. The floor is clear.
- You can reach its power button. The Yeedi app is closed on every phone.
- One phone, one open Sweep page, freshly loaded.
- In **Checks**, **Record a test**, press **Start recording**. Copy the record at the end. It shows how the Cube answered each command, without names, places or the sign-in.
- Stop the test at once if Sweep shows something that the Cube is not doing.

## The test

| Minutes | Do | You should see | If not |
|---|---|---|---|
| 0 to 1 | Compare the page with the Yeedi app: battery, rooms, names, no-go zones. | The same. "Zones could not be read" is possible, because nobody has seen the format of this model yet. | Note it and go on. Wrong zones: no spot or area cleaning today. |
| 1 to 2 | **Clean all**, wait until it leaves the dock, press **Stop**. | It starts once and stops within a few seconds. | Press the power button on the Cube. The test ends here. |
| 2 to 3 | **Clean all** again, **Pause**, wait 5 seconds, **Resume**, **Stop**. | Each press does one thing. The page says what the Cube reports, not what was pressed. | Press Stop, then the power button. The test ends here. |
| 3 | **Dock**. | It drives home and charges. | Carry it home. |
| 4 to 8 | **Route**, pick one small room, compare, review, start. Watch where it goes. | It cleans that room only. The dot follows it, a few seconds late. | Stop. Write down which room it cleaned. Room cleaning stays off. |
| 8 to 9 | **Stop**, **Dock**. | As before. | As before. |
| 9 to 10 | **Checks**, **Cleaning history**, **Replay**. | The last run with its path. "Not seen here" shows the rest of the room. | Not a safety problem. Note it. |

Leave for another day: **Drive**, spot and area cleaning, and the settings below.

## Second visit: settings on the Cube, ten minutes

Needs `SWEEP_CUBE_SETTINGS=1`. The first test passed. The Cube is on its dock and idle. After each step compare with the Yeedi app, then close it again. If a value differs or Sweep says that the Cube did not confirm, stop there and note the step. Sweep never sends a change twice.

| Step | Do in **Checks**, **Cube settings** | You should see |
|---|---|---|
| 1 | Only open it. | The same values as in the Yeedi app. Settings that the Cube does not report are missing. |
| 2 | **Voice volume** one step up, then back. | "Saved. Confirmed by your Cube", and the same number in the Yeedi app. |
| 3 | **Find my Cube**. | A sound. |
| 4 | **Do Not Disturb** on for one hour, then as before. | Both times arrive exactly. |
| 5 | **Child lock**, **Continue cleaning after charging**, **More suction on carpet**, each once and back. While the child lock is on, the button on the Cube may not react: turn it off again before anything drives. | As in step 2. |
| 6 | **Empty the dust bin**. It is loud. | The station empties once. |
| 7 | **Wash the mop**, **Dry the mop**, **Stop drying**. | The station does each one once. |
| 8 | **Clean**, schedules: add one small room five minutes from now, only on today’s weekday. Stay beside the Cube. | It is in the Yeedi app too, and the Cube starts by itself at that time. Press **Stop**, then delete the schedule and check in the Yeedi app that it is gone. |
| 9 | **Rooms**, **Edit zones**: add one small no-mop area far from the dock. | The same area in the Yeedi app. "Not confirmed" is possible, because this Cube never answered the older command. Then edit zones only in the Yeedi app. |
| 10 | Delete that area again. | It is gone in both apps, and all other zones are unchanged. |

Leave **Automatic firmware updates** as it is until everything else works. New firmware can change what works in Sweep and cannot be undone. Reset a part counter only after changing the part.

## Going live: the order

1. Harshit says yes to this release.
2. Check that the Cube is idle on its dock. Close Sweep on every device. **Nobody uses Sweep during the deploy and for two minutes after Render reports it live.** Old and new server run side by side for about a minute and do not know of each other’s commands. If the Cube has to stop in that time, use its power button.
3. The Cloudflare Worker can wait for another day. Until `cloud/worker.mjs` is deployed there, **Delete my Sweep data** refuses and changes nothing. Everything else works with both versions. Note the D1 recovery bookmark before that update.
4. Merge the release into `main`, move `codex/render-pilot` to the same commit, deploy once in Render. Change no setting, apart from step 5.
5. If both visits happen on one day, set `SWEEP_CUBE_SETTINGS=1` with this same deploy. It saves a second restart next to the Cube, and it sends nothing until the owner presses a button. Leave these switches off: `SWEEP_ZONE_RUNS`, `SWEEP_NOTICES`, `SWEEP_NOTICE_READS`, and all schedule settings.
6. Check without any command: `/health` on both addresses, the page equals the commit, the login is still there, the map and all room names are there, the position arrives.
7. Reload every open Sweep page.

**Going back:** deploy `2ad3b6f`, with the same two minutes without Sweep. Room names, dividers and areas survive. Cleaning history and replays from the time in between are lost. A deletion made in between has to be repeated after going forward again.
