# What the Cube may do, and what Sweep then says

Everything here was run against a simulated Cube only. The real Cube can answer in a way that is not in this list. The simulated answers follow what the code expects, not what a real Cube was seen to do.

- The plan of the visit is in [FIRST-RUN-TOGETHER.md](FIRST-RUN-TOGETHER.md). Use this list when something looks different.
- "Sent" is every command that left Sweep, in order. Sweep never repeated one by itself.
- After every row, Stop was pressed twice. Each press sent exactly one Stop, also where the Cube or the cloud then refused it. The one exception is a sign-in to Sweep that has ended.
- If the Cube drives and Stop does not work, use its power button.
- This page is written by `tests/first-visit.cjs`. Change the rows there.

## Start (Clean all)

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| It leaves the dock and cleans. | Cleaning started. | Start | The Cube itself reports the cleaning. | Press Stop and see it stop. |
| It accepts the start and leaves the dock after 10 seconds. | Cleaning started. | Start | Until then the page says "Checking for cleaning…". That is normal. | Wait. Do not press again. |
| It accepts the start but stays on the dock for 25 seconds. | The Cube did not start. It stayed idle on the dock. Check that the path off the dock is clear. | Start | The start arrived, but the Cube did nothing with it. | Look at the Cube and the Yeedi app for a fault. Then try once more. |
| It washes the mop first, for longer than 25 seconds. | Start unconfirmed after 25 seconds. It is washing the mop. Check the Cube in person. | Start | The Cube is probably getting ready. It can leave the dock at any moment. | Stay beside it and wait. Do not press Start again. |
| It reports cleaning but is still on the dock. | Start unconfirmed after 25 seconds. The Cube reports cleaning but is still on the dock. Check the Cube in person. | Start | Its two answers do not fit together. It may be about to leave. | Watch it. Press Stop if you do not want it to drive. |
| It gives no answer to the start. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Start | Nobody knows whether the start arrived. Sweep blocks another start for 25 seconds. | Watch the Cube for 25 seconds. Press Stop if it moves. |
| It starts, but its answer is lost. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Start | The Cube cleans although Sweep got no confirmation. The status line shows it a second later. | Press Stop. |
| The Yeedi cloud answers with an error. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Start | The start may or may not have arrived. | Watch the Cube for 25 seconds. Then try once more. |
| It refuses the start (an error code in its answer). | No confirmation. Check the Cube before trying again. Use its power button if needed. | Start | Sweep uses the same words as for a lost answer and does not show the code. | Wait 25 seconds, look for a fault in the Yeedi app, then try once more. |
| It stays on the dock and shows a fault for one second, just when Sweep looks. | The Cube did not start. It stayed idle on the dock. A brief fault cleared — dirty drop sensors (104). Open Checks to review the fault. | Start | Sweep looks about every four seconds after a start and remembers what it saw. | Clean what the fault names, then try once more. |
| The same fault, but between two looks. | The Cube did not start. It stayed idle on the dock. Check that the path off the dock is clear. | Start | Sweep did not see the fault. It does not say that there was none. | Listen to what the Cube says aloud and check the Yeedi app. |
| It leaves the dock and gets stuck. | The Cube did not start. The Cube reported a fault — Cube stuck (105). Open Checks to review the fault. | Start | The Cube reports a fault that is still there. | Press Stop, free the Cube, put it on the dock. |
| It does not report its battery. | Command cancelled. Check robot status. | Nothing | Without a battery reading Sweep treats the whole status as unknown. Stop still works. | Press Refresh. If it stays like this, end the test and note it. |
| It does not say whether it is on the dock. | Dock status unavailable. Refresh before starting. | Nothing | Usually the button is grey already, with "Dock status unknown. Start and steering are unavailable." | Put it on the dock again and refresh. |
| It is already doing something else, for example washing the mop. | Robot status changed. Check the current job. | Nothing | Sweep starts only an idle Cube. | Wait until the status line says that it is charging or idle. |
| Start is pressed again within 25 seconds. | A start was already sent. Check the Cube before trying again. | Start | The second press sent nothing. Usually the button is grey during this time. | Wait until the first start has its result. |
| The page was open for more than 15 seconds without a new status. | Controls expired. Wait for a fresh status. | Nothing | Sweep does not start from an old view. | Wait for the next status and press again. |

## Stop

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| It stops. | Idle · 64% battery | Stop | The Cube itself reports that it is idle. | Go on with the plan. |
| It accepts the stop but still reports cleaning. | No matching status in 25 seconds. Check the Cube before trying again. | Stop | An accepted stop is no proof. The status line goes on saying "Cleaning". | Look at the Cube. If it still drives, use its power button at once. The test ends here. |
| It stands still but reports a paused job. | No matching status in 25 seconds. Check the Cube before trying again. | Stop | The Cube kept the job. A Resume would go on with it. | Press Stop once more. Note it. |
| It gives no answer. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Stop | Nobody knows whether the stop arrived. | If it still drives, use its power button. You can also press Stop again. |
| The Yeedi cloud answers with an error every time. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Stop | Stop from the phone does not work now. Every press sends one more stop. | Use the power button. The test ends here. |
| It refuses the stop (an error code in its answer). | No confirmation. Check the Cube before trying again. Use its power button if needed. | Stop | The Cube does not accept this command. | Use the power button. The test ends here. |
| It stops, but every status reading fails. | No matching status in 25 seconds. Check the Cube before trying again. | Stop | Stop goes out even without a status. Sweep cannot see what it did. | Look at the Cube. Wait for the status to come back before you go on. |
| Stop is pressed while Sweep still checks a start. | Charging · 64% battery | Stop | The start never went out. | Go on. |
| Stop is pressed while a start is on its way, and the start arrives last. | A Start may have reached the Cube after the last stop or pause. Watch the Cube and press Stop if it moves. | Start, then Stop | Sweep does not send a second stop by itself. | If it moves, press Stop again. |
| Stop is pressed twice. | Idle · 64% battery | Stop, then Stop | Two presses, two stops. That does no harm. | Go on. |

## Pause, Resume, Dock

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| Pause: it pauses. | Paused · 64% battery | Pause | The Cube reports the pause. | Wait 5 seconds, then Resume. |
| Pause: it accepts it but goes on cleaning. | No matching status in 25 seconds. Check the Cube before trying again. | Pause | The pause had no effect. | Press Stop. |
| Pause: the job has just ended. | No matching status in 25 seconds. Check the Cube before trying again. | Pause | There was nothing to pause. The status line says "Idle". | Nothing to do. Go on. |
| Pause: no answer. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Pause | Nobody knows whether the pause arrived. | Look at the Cube. Press Stop if it goes on. |
| Resume: it goes on. | Cleaning started. | Resume | The Cube reports cleaning again. | Press Stop. |
| Resume: it accepts it but stays paused. | The Cube did not start. The job is still paused. Review the paused job before starting another one. | Resume | The resume had no effect. | Press Stop. Carry it home if needed. |
| Resume: the job is already over. | Robot status changed. Check the current job. | Nothing | Nothing was sent, because no job is paused. | Start again if you want to clean. |
| Resume: no answer. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Resume | It may still start to drive. | Watch it for 25 seconds. Press Stop if it moves. |
| Dock: it drives home. | Returning to dock · 64% battery | Dock | The Cube reports the way home, not the arrival. | Wait until the status line says "Charging". |
| Dock: it accepts it but does not move. | No matching status in 25 seconds. Check the Cube before trying again. | Dock | The command had no effect. | Carry it home. |
| Dock: it is already on the dock. | Check the dock and robot status first. | Nothing | Nothing was sent. Usually the button is grey. | Nothing to do. |
| Dock: no answer. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Dock | It may still drive home. | Watch it. Then press Dock once more or carry it home. |

## One room

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| It cleans the chosen room. | Cleaning started. | Room 1 | The Cube names the same room that you chose. | Watch whether it really drives to that room. |
| It starts, but names another room. | Cleaning started. Different room order reported (room mismatch). Check the Cube now. | Room 1 | The room numbers of Sweep and the Cube do not fit. | Press Stop. Write down which room it cleaned. Room cleaning stays off. |
| It starts, but does not name a room. | Cleaning started. The Cube has not confirmed the rooms. Check the Cube now. | Room 1 | It may be cleaning the whole home. | Watch where it goes. Press Stop if it leaves the room. |
| It refuses the room. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Room 1 | The reviewed plan is used up. Nothing is sent again. | Wait 25 seconds, compare the route again and try once more. |
| Its room list changed after the review. | Map changed. Compare rooms again. | Nothing | Nothing was sent. | Press Compare again and check the rooms. |
| It is on another map than during the review. | Map changed. Compare rooms again. | Nothing | Nothing was sent. | Check in the Yeedi app which map is in use. |
| Its battery is at 19 percent. | Room cleaning requires an idle docked Cube with at least 20% battery and no pending room or zone job. | Nothing | Nothing was sent. | Let it charge. |
