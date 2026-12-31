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
| It leaves the dock and gets stuck. | Start unconfirmed after 25 seconds. The Cube reported a fault — Cube stuck (105). Open Checks to review the fault. | Start | It did leave the dock, but Sweep never saw it cleaning. The fault is still there. | Press Stop, free the Cube, put it on the dock. |
| It does not report its battery. | Command cancelled. Check robot status. | Nothing | Without a battery reading Sweep treats the whole status as unknown. Stop still works. | Wait a minute for the next status. If it stays like this, end the test and note it. |
| It does not say whether it is on the dock. | Dock status unavailable. Refresh before starting. | Nothing | Usually the button is grey already, with "Dock status unknown. Start and steering are unavailable." | Put it on the dock again and wait a minute for the next status. |
| It is already doing something else, for example washing the mop. | Robot status changed. Check the current job. | Nothing | Sweep starts only an idle Cube. | Wait until the status line says that it is charging or idle. |
| Start is pressed again within 25 seconds. | A start was already sent. Check the Cube before trying again. | Start | The second press sent nothing. Usually the button is grey during this time. | Wait until the first start has its result. |
| The page was open for more than 15 seconds without a new status. | Controls expired. Wait for a fresh status. | Nothing | Sweep does not start from an old view. | Wait for the next status and press again. |

## Stop

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| It stops. | Idle · 64% battery | Stop | The Cube itself reports that it is idle. | Go on with the plan. |
| It accepts the stop but still reports cleaning. | The Cube has not confirmed that it stopped. Press Stop again or use the button on the Cube. | Stop | An accepted stop is no proof. Sweep says this after about 8 seconds, as soon as new readings disagree. | Look at the Cube. If it still drives, use its power button at once. The test ends here. |
| It stands still but reports a paused job. | No matching status in 25 seconds. Check the Cube before trying again. | Stop | The Cube kept the job. A Resume would go on with it. | Press Stop once more. Note it. |
| It gives no answer. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Stop | Nobody knows whether the stop arrived. | If it still drives, use its power button. You can also press Stop again. |
| The Yeedi cloud answers with an error every time. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Stop | Stop from the phone does not work now. Every press sends one more stop. | Use the power button. The test ends here. |
| It refuses the stop (an error code in its answer). | No confirmation. Check the Cube before trying again. Use its power button if needed. | Stop | The Cube does not accept this command. | Use the power button. The test ends here. |
| It stops, but every status reading fails. | No matching status in 25 seconds. Check the Cube before trying again. | Stop | Stop goes out even without a status. Sweep cannot see what it did. | Look at the Cube. Wait for the status to come back before you go on. |
| Stop is pressed while Sweep still checks a start. | Charging · 64% battery | Stop | The start never went out. | Go on. |
| Stop is pressed while a start is on its way, and the start arrives last. | A Start may have reached the Cube after the last stop or pause. Watch the Cube and press Stop if it moves. | Start, then Stop | Sweep does not send a second stop by itself. | If it moves, press Stop again. |
| Stop is pressed twice. | Idle · 64% battery | Stop, then Stop | Two presses, two stops. That does no harm. | Go on. |
| Stop is pressed while a setting is being changed. | Cancelled. Nothing was sent. | Stop | Stop goes first. The setting was dropped. | Read the settings again and repeat the change if you still want it. |

## Pause, Resume, Dock

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| Pause: it pauses. | Paused · 64% battery | Pause | The Cube reports the pause. | Wait 5 seconds, then Resume. |
| Pause: it accepts it but goes on cleaning. | The Cube has not confirmed that it stopped. Press Stop again or use the button on the Cube. | Pause | The pause had no effect. | Press Stop. |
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
| It refuses the room. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Room 1 | The reviewed plan is used up. Nothing is sent again. | Wait 25 seconds, press Compare routes again and try once more. |
| Its room list changed after the review. | Map changed. Compare rooms again. | Nothing | Nothing was sent. | Press Compare routes again and check the rooms. |
| It is on another map than during the review. | Map changed. Compare rooms again. | Nothing | Nothing was sent. | Check in the Yeedi app which map is in use. |
| Its battery is at 19 percent. | Room cleaning requires an idle docked Cube with at least 20% battery and no pending room or zone job. | Nothing | Nothing was sent. | Let it charge. |

## Settings on the Cube

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| Child lock: it saves it. | Saved. Confirmed by your Cube | Child lock | Sweep read the value again after the change. | Compare it in the Yeedi app, then set it back. |
| Child lock: it reports values as text ("1" and not 1). | Saved. Confirmed by your Cube | Child lock | Sweep understands both forms. | Compare it in the Yeedi app, then set it back. |
| Child lock: it does not know this setting. | Your Cube does not report every setting. Only the ones it reported are shown. | Nothing | The setting is not on the page. Nothing can be sent for it. | Note it and use the Yeedi app for it. |
| Child lock: it accepts the change, but the value stays. | The Cube did not confirm the change. Read again before you try again. | Child lock | Accepted is not saved. The page shows the old value. | Stop with settings here and note it. |
| Child lock: it refuses the change. | No confirmation. Read the settings again before you try again. | Child lock | Sweep does not know what the Cube holds and wants a new reading first. | Press Read again. Note the setting. |
| Child lock: it saves it, but the answer is lost. | No confirmation. Read the settings again before you try again. | Child lock | The change may be there. The next reading shows it. | Press Read again before anything else. |
| Child lock: it was changed in the Yeedi app in the meantime. | This was changed somewhere else. Here is what the Cube reports now. | Nothing | Nothing was sent. The page shows the new value. | Close the Yeedi app, then set it again if you still want to. |
| Voice volume: it saves it. | Saved. Confirmed by your Cube | Voice volume | Sweep read the value again after the change. | Compare it in the Yeedi app, then set it back. |
| Voice volume: it reports values as text ("1" and not 1). | Saved. Confirmed by your Cube | Voice volume | Sweep understands both forms. | Compare it in the Yeedi app, then set it back. |
| Voice volume: it does not know this setting. | Your Cube does not report every setting. Only the ones it reported are shown. | Nothing | The setting is not on the page. Nothing can be sent for it. | Note it and use the Yeedi app for it. |
| Voice volume: it accepts the change, but the value stays. | The Cube did not confirm the change. Read again before you try again. | Voice volume | Accepted is not saved. The page shows the old value. | Stop with settings here and note it. |
| Voice volume: it refuses the change. | No confirmation. Read the settings again before you try again. | Voice volume | Sweep does not know what the Cube holds and wants a new reading first. | Press Read again. Note the setting. |
| Voice volume: it saves it, but the answer is lost. | No confirmation. Read the settings again before you try again. | Voice volume | The change may be there. The next reading shows it. | Press Read again before anything else. |
| Voice volume: it was changed in the Yeedi app in the meantime. | This was changed somewhere else. Here is what the Cube reports now. | Nothing | Nothing was sent. The page shows the new value. | Close the Yeedi app, then set it again if you still want to. |
| Do Not Disturb: it saves it. | Saved. Confirmed by your Cube | Do Not Disturb | Sweep read the value again after the change. | Compare it in the Yeedi app, then set it back. |
| Do Not Disturb: it reports values as text ("1" and not 1). | Saved. Confirmed by your Cube | Do Not Disturb | Sweep understands both forms. | Compare it in the Yeedi app, then set it back. |
| Do Not Disturb: it does not know this setting. | Your Cube does not report every setting. Only the ones it reported are shown. | Nothing | The setting is not on the page. Nothing can be sent for it. | Note it and use the Yeedi app for it. |
| Do Not Disturb: it accepts the change, but the value stays. | The Cube did not confirm the change. Read again before you try again. | Do Not Disturb | Accepted is not saved. The page shows the old value. | Stop with settings here and note it. |
| Do Not Disturb: it refuses the change. | No confirmation. Read the settings again before you try again. | Do Not Disturb | Sweep does not know what the Cube holds and wants a new reading first. | Press Read again. Note the setting. |
| Do Not Disturb: it saves it, but the answer is lost. | No confirmation. Read the settings again before you try again. | Do Not Disturb | The change may be there. The next reading shows it. | Press Read again before anything else. |
| Do Not Disturb: it was changed in the Yeedi app in the meantime. | This was changed somewhere else. Here is what the Cube reports now. | Nothing | Nothing was sent. The page shows the new value. | Close the Yeedi app, then set it again if you still want to. |
| Do Not Disturb: it reports the times with seconds (22:00:00). | The Cube did not confirm the change. Read again before you try again. | Do Not Disturb | Sweep cannot read this form of time. The times on the page are then only a suggestion. | Check the times in the Yeedi app and note their form. |
| It reports none of the settings. | Your Cube did not report any of these settings. | Nothing | The Cube is online but knows none of these requests. | Skip the settings today. |
| Wash the mop: it washes. | The Cube accepted it. The station should wash the mop. | Wash the mop | Accepted, not proven. Sweep does not check whether water runs. | Listen to the station. |
| Wash the mop: it accepts it and does nothing. | The Cube accepted it. The station should wash the mop. | Wash the mop | Sweep cannot see the difference. That is why it says "should". | If the station stays silent for a minute, note it. |
| Wash the mop: it does not know this command, or gives no answer. | No confirmation. Check the Cube before trying again. | Wash the mop | It may still start. | Listen for a minute. Then press Read again before the next step. |
| Wash the mop: it refuses. | No confirmation. Check the Cube before trying again. | Wash the mop | The answer does not say why. A water tank may be empty, full or missing. | Check both tanks. Then press Read again and try once more. |
| Wash the mop: it is not idle on its dock. | The Cube has to be idle on its dock for this. Nothing was sent. | Nothing | Nothing was sent. | Dock it first. |
| Part reset: the counter starts again. | Saved. Confirmed by your Cube | Reset part | The Cube reports 100% again. | Only do this after a new part. It cannot be undone. |
| Part reset: it reports the counter as text. | Saved. Confirmed by your Cube | Reset part | Sweep understands both forms. | Only do this after a new part. It cannot be undone. |
| Part reset: it does not report this part. | Your Cube does not report this part. Nothing was sent. | Nothing | Usually the part is not on the page at all. | Use the Yeedi app for it. |
| Part reset: it accepts it, but the counter stays. | The Cube did not confirm the change. Read again before you try again. | Reset part | The counter was not reset. | Reset it in the Yeedi app. |
| Part reset: it refuses. | No confirmation. Read the settings again before you try again. | Reset part | The counter is most likely unchanged. | Press Read again and look at the percentage. |
| Part reset: the counter starts again, but the answer is lost. | No confirmation. Read the settings again before you try again. | Reset part | The reset may have worked. | Press Read again and look at the percentage. |
| Part reset: it was reset in the Yeedi app in the meantime. | This was changed somewhere else. Here is what the Cube reports now. | Nothing | Nothing was sent. | Nothing to do. |

## Schedules on the Cube

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| It answers without a list ({}). The real Cube did this before. | The Cube reports no schedules. | Nothing | Sweep takes it as no schedules. | Check that the Yeedi app shows none either. |
| It answers with an empty list. | The Cube reports no schedules. | Nothing | No schedules. | Go on. |
| It answers without any data (null). | The Cube did not say whether it has schedules. Add the first one in the Yeedi app, then read again. | Nothing | Sweep offers no new schedule, because it could not check the result. | Do what the page says, or skip schedules today. |
| It packs the list into something else, such as {schedules:[…]}. | Sweep can’t read the schedules on this Cube. Nothing was changed. | Nothing | This model uses another form. Sweep has to learn it first. | Skip schedules today and note the words. |
| One schedule has an unknown form. | Sweep can’t show every schedule. Check the Yeedi app for the others. | Nothing | Sweep hides what it does not understand and does not add anything next to it. | Use the Yeedi app for schedules. |
| It gives no answer to the question. | No answer from your Cube. Check that it is online. | Nothing | Offline, or it does not know the question. | If everything else works, skip schedules today. |
| Add: it saves the schedule. | The Cube reports the change. | Add schedule | Sweep found it in a new reading. | Compare it in the Yeedi app. Stay beside the Cube at that time. |
| Add: it saves its first schedule. | The Cube reports the change. | Add schedule | Sweep found it in a new reading. | Compare it in the Yeedi app. Stay beside the Cube at that time. |
| Add: it saves it and reports the map as a number and not as text. | The Cube reports the change. | Add schedule | The same map in another form. | Compare it in the Yeedi app. Stay beside the Cube at that time. |
| Add: it saves it, but leaves out a technical field. | The Cube reports something different. Check the schedules below. | Add schedule | Sweep confirms only what matches in full. The schedule can still be right, and the Cube will start. | Compare time, days and rooms with the Yeedi app. Do not add it again. |
| Add: it saves another time, for example in another time zone. | The Cube reports something different. Check the schedules below. | Add schedule | The list shows the time that the Cube holds. | Delete it and use the Yeedi app for schedules. |
| Add: it saves it under another number. | The Cube reports something different. Check the schedules below. | Add schedule | The schedule is there and the Cube will start. Sweep does not recognise it as its own. | Look at the list below the words. Do not add it again. |
| Add: it refuses. | The Cube reports something different. Check the schedules below. | Add schedule | The new schedule is not in the list. | Note it and use the Yeedi app. |
| Add: it accepts it, but does not list it. | The Cube reports something different. Check the schedules below. | Add schedule | Accepted is not saved. | Press Check Cube once. Then look in the Yeedi app. |
| Add: it refuses its first schedule and still answers without a list. | Change unconfirmed. The Cube may still start. Check the Cube before making another change. | Add schedule | Without a list nobody can tell. | Press Check Cube and look in the Yeedi app. |
| Add: it saves it, but the answer is lost. | The Cube reports the change. | Add schedule | The new reading shows it, so the lost answer does not matter. | Compare it in the Yeedi app. Stay beside the Cube at that time. |
| Add: afterwards it does not answer. | Change unconfirmed. The Cube may still start. Check the Cube before making another change. | Add schedule | The schedule may exist. | Press Check Cube. Do not add it again before that. |
| It was changed in the Yeedi app in the meantime. | The schedule or map changed. Nothing was sent. Check the Cube again. | Nothing | Nothing was sent. | Press Check Cube and start over. |
| Delete: it removes it, others remain. | The Cube reports the change. | Delete schedule | It is gone from the new reading. | Check in the Yeedi app too. |
| Delete: it removes the last one and then answers without a list. | Change unconfirmed. The Cube may still start. Check the Cube before making another change. | Delete schedule | This is likely on this Cube. The next reading says "The Cube reports no schedules." | Press Check Cube. Then check in the Yeedi app that it is gone. |
| Delete: it refuses, or accepts it and keeps it. | The Cube reports something different. Check the schedules below. | Delete schedule | The schedule is still there and will start the Cube. | Delete it in the Yeedi app now. |

## No-go and no-mop zones

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| It lists its zones. | Choose a zone to move or delete it, or add one. | Nothing | Sweep understands the form. | Compare every zone with the Yeedi app before you change one. |
| It does not answer the question for zones. | Some zones could not be read. Only the kinds that were read can be changed. | Nothing | None could be read, so the page offers nothing to change. | Edit zones only in the Yeedi app. |
| It writes the points in another form ("3000,2000;4000,3000"). | Some zones could not be read. Only the kinds that were read can be changed. | Nothing | Sweep does not guess. It changes no zone of this kind. | Edit these zones only in the Yeedi app. No spot or area cleaning today. |
| Add: it saves the zone. | Saved. Confirmed by your Cube | Add zone | Sweep found it in a new reading. | Compare it in the Yeedi app. |
| Add: it moves the corners by 3 cm. | Saved. Confirmed by your Cube | Add zone | Up to 5 cm count as the same zone. The map shows what the Cube holds. | Go on. |
| Add: it saves the zone 40 cm away. | The Cube did not confirm the change. Read again before you try again. | Add zone | There is a new zone, but not where you drew it. | Delete it. Edit zones only in the Yeedi app. |
| Add a no-go zone just outside 50 cm: it rounds it closer to the dock. | The Cube saved this zone closer to the dock than planned. Delete it, or make sure that the Cube can still leave its dock. | Add zone | The zone is there. | Delete it and draw it further away. |
| Add: it accepts it, but does not list it. | The Cube did not confirm the change. Read again before you try again. | Add zone | This can happen. This Cube never answered the older command. | Press Read again once. Then edit zones only in the Yeedi app. |
| Add: it refuses or gives no answer. | The Cube did not confirm the change. Read again before you try again. | Add zone | The zone is not in the new reading. | Press Read again once. Then edit zones only in the Yeedi app. |
| Add: it saves it, but the answer is lost. | Saved. Confirmed by your Cube | Add zone | The new reading shows it. | Compare it in the Yeedi app. |
| Delete: it removes the zone. | Deleted. Confirmed by your Cube | Delete zone | It is gone from the new reading. | Check that all other zones are unchanged. |
| Delete: it refuses. | The Cube did not confirm the change. Read again before you try again. | Delete zone | The zone is still there. | Delete it in the Yeedi app. |
| Move: it adds the new zone but keeps the old one. | The new zone is on the Cube, but the old one is still there too. Choose the old one to delete it. | Add zone, then Delete zone | A move is two commands. The second had no effect. | Delete the old one in the Yeedi app. |
| A zone was changed in the Yeedi app in the meantime. | This was changed somewhere else. Here is what the Cube reports now. | Nothing | Nothing was sent. | Close the Yeedi app and draw it again. |
| It switched to another map in the meantime. | The map changed. Read the zones again. Nothing was sent. | Nothing | Nothing was sent. | Check in the Yeedi app which map is in use. |
| Add a no-go zone: it does not say where its dock is. | The position of the dock could not be read. Read the zones again. Nothing was sent. | Nothing | Sweep cannot tell whether the zone would trap the Cube. No-mop areas still work. | Put it on the dock, wait a minute, press Read again. |
| Add a no-go zone right next to the dock. | This is too close to the dock or the Cube and could trap it. Keep at least 50 cm away. Nothing was sent. | Nothing | Nothing was sent. | Draw it further away. |
| It has not sent an outline of the rooms yet. | Wait for a confirmed room outline. | Nothing | Nothing was sent. | Wait until the map shows the rooms. Then read the zones again. |

## Connection

| The Cube does | Sweep says | Sent | What it means | Do next |
|---|---|---|---|---|
| It is offline. Start is pressed. | Command cancelled. Check robot status. | Nothing | Nothing was sent. The status line says "Cube unavailable". | Check the Wi-Fi of the Cube. |
| It goes offline while it cleans. Stop is pressed. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Stop | The stop left Sweep but did not reach the Cube. | Use the power button if it drives. The test ends here. |
| It is offline. The settings are opened. | No answer from your Cube. Check that it is online. | Nothing | Nothing could be read. | Check the Wi-Fi of the Cube. |
| It goes offline before a setting is changed. | No answer from your Cube. Check that it is online. | Nothing | Nothing was sent. | Check the Wi-Fi, then press Read again. |
| It goes offline before a part is reset. | No answer from your Cube. Check that it is online. | Nothing | Nothing was sent. | Check the Wi-Fi, then press Read again. |
| It is offline. The schedules are opened. | No answer from your Cube. Check that it is online. | Nothing | Nothing could be read. | Check the Wi-Fi of the Cube. |
| It is offline. The zones are opened. | Yeedi did not return one active map ID. Try again while docked. Your saved map is unchanged. | Nothing | Without an answer Sweep does not know which map is in use. | Check the Wi-Fi of the Cube. |
| The Yeedi sign-in expires while a start is sent. | No confirmation. Check the Cube before trying again. Use its power button if needed. | Start | Sweep does not say that the sign-in is the reason. Stop does not work either. | Use the power button if it drives. Sign out of Sweep, sign in again and check the status. |
| The Yeedi sign-in expires while a setting is changed. | No confirmation. Read the settings again before you try again. | Voice volume | The change most likely did not arrive. | Sign out, sign in again, then read the settings. |
| The sign-in to Sweep itself has ended. Stop is pressed. | Stop was not sent. Use the button on the Cube. | Nothing | The sign-in form covers the controls. Nothing left Sweep. | Use the power button, then sign in again. |
| The phone itself loses its connection. Stop is pressed. | Connection lost. Check the Cube now. | Nothing | Nobody knows whether the stop left the phone. | Use the power button if it drives. |
| The phone loses its connection while a setting is changed. | No confirmation. Read the settings again before you try again. | Voice volume | The Cube may have saved it. | Get the phone online and press Read again. |
| The phone loses its connection while a zone is changed. | Connection lost. Read the zones again before you try again. | Add zone | The Cube may have saved it. | Get the phone online and press Read again. |
| Every status answer takes 6 seconds. Start is pressed. | Command cancelled. Check robot status. | Nothing | Nothing was sent. Sweep starts only if the status check takes at most 4 seconds. | Go closer to the router or wait. Starting is not possible until answers are faster. |
| Only the answer to the start takes 6 seconds. | Cleaning started. | Start | The page says "Sending…" until then. | Wait. Do not press again. Stop works during this time. |
| Every answer takes 6 seconds. Stop is pressed. | Idle · 64% battery | Stop | Stop goes out at once. Only its confirmation is late. | Look at the Cube, not at the page. |
| Every answer takes 6 seconds. A setting is changed. | Saved. Confirmed by your Cube | Voice volume | The change takes about 20 seconds. | Wait. Do not reload the page. |
| Every answer takes 6 seconds. A zone is added. | Connection lost. Read the zones again before you try again. | Add zone | The page gives up after 35 seconds. The zone may still arrive. | Press Read again before you draw it a second time. |
