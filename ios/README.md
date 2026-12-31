# Sweep for iPhone and iPad

Open Sweep.swiftpm in Xcode on a Mac with the iOS 17 SDK or newer. Select a development team and your own bundle identifier for a device build. No signing files are included.

The companion requires the hosted Sweep revision in this branch on sweep.harshitpatel.me. With older servers the existing website remains visible. Sign in only on the hosted page. The native map opens once the page sends a display frame. Open controls returns to that same page. Robot requests stay in the authenticated page. The Stop shortcut can invoke its existing Stop control.

If you leave a room edit unfinished, tap **Return to editor** to reopen the same page. Save or cancel there. The native map refreshes on the next reading. When the Cube has yet to confirm a saved map or only estimated coverage is available, use **View saved map** or **View coverage**. These buttons reveal the existing web view without saving edits or sending commands. No draft names or coverage grid are copied to the native map.

## Where the drawing comes from

- Wall strokes are the Cube's reported polylines. A break ends the stroke. Sweep does not join endpoints or turn the edges of coloured rooms into walls.
- The layers menu hides room fills and names. An empty wall layer means no reported walls are available. Walls can reflect earlier measurements of the same floor. They are not an architectural survey.
- The web page requests a snapshot about every five seconds while visible. Position samples are shared per active robot, including the existing cleaning recorder. Position age measures time since the read started, not a guaranteed capture timestamp from the robot.
- A reading turns grey at 15 seconds and disappears at two minutes. Sign-out clears the current view. A map change clears the last position. No background service or 24-hour tracking is included.
- Sign-in and robot controls use the existing hosted WebKit page. Native SwiftUI draws the map and status panel. The display bridge excludes account details, tickets and credentials. Floor data is private. Do not publish real frames or screenshots.

## Test without movement

Use the repository's npm test on Node 24. Validate the iOS build separately in Xcode. With the matching server, open the map while docked. Check only the layers and gestures. Verify sign-out clears the view. Never infer hardware support from the synthetic tests.

## Appearance

Open Map layers and appearance to choose Cloud blue or Warm clay. The native dashboard remembers your choice on this device. The hosted controls retain their existing design.

## Follow the Cube

Tap the location arrow to centre the map on new readings. Drag to explore, or tap Fit floor to reset. Following stops after 15 seconds without a fresh fix. A room name appears only when a fresh position falls clearly inside one reported or edited room. VoiceOver can adjust zoom on the floor plan and reads room sizes when available.

Recent positions shows up to 100 reported samples from the past five minutes of cleaning as fading dots. Gaps stay empty. The dots do not measure cleaned area. Hide them from Map layers and appearance. This preference stays on the device.

Run the offline checks on a machine with Swift 5.9 or newer from the repository root.

```sh
work="$(mktemp -d)"
cp ios/Sweep.swiftpm/SweepText.json "$work/"
swiftc ios/Sweep.swiftpm/{SweepLanguage,SweepLinks,FloorFrame}.swift ios/Tests/TrackingChecks.swift -o "$work/checks"
"$work/checks"
```

## Inspect a room

Tap the coloured area, including a small room with no visible label, to see its name and approximate floor area when available. Zoom in first for a more precise tap. Shared edges and overlapping shapes are deliberately left unselected. Tap again, tap outside or use Fit floor to dismiss. Changing floors or hiding room colours clears the selection. Inspecting a room only changes the view on this device.

Tap **Rooms** to search by name with the keyboard or VoiceOver. Selecting a result turns on room colours, stops following and fits that outline within the zoom limits. The list excludes rooms with missing or flat outlines. A floor change closes the directory. Use **Fit floor** to see the whole map again, or the location arrow to resume following a fresh robot position.

On a Mac with Xcode, run `bash ios/check.sh` from the repository root to run the map checks and link the iOS Simulator executable. This command leaves the app closed.

## Simulator layout check

Run `bash ios/layout-check.sh` on a Mac with Xcode and an available iOS 18 or newer simulator runtime. The script creates and removes a temporary simulator. It builds a separate test application from the map views and a synthetic room. The sign-in view, web bridge and network client are excluded. It checks room, background and action colours at four viewport sizes, including landscape. This catches empty or severely collapsed maps. It cannot judge readability, VoiceOver output or physical device gestures.

## Recent rooms

When the five-minute trail is visible, tap the blue history button beside **Rooms**. Each row shows the latest sampled position inside a distinct room outline. Tap to focus that room. Shared edges, overlapping rooms and missing positions are omitted. No movement is inferred between samples. The list follows the current map, expires on screen and stays in memory. It sends no extra requests and saves no coordinates.

## Cleaning history

On **My home**, open the layers menu and choose **Cleaning history**. The list works without room outlines. It shows up to 30 runs for the current floor, newest first, with the local date and time Sweep first saw each run. Runs during server sleep are missing. **Partial record** means Sweep missed part of the run.

Reported minutes and area come from the last available Cube readings. Observed minutes include only intervals when Sweep saw the Cube cleaning. The room numbers are the original IDs reported for the job. Unknown values stay unknown. Signing out clears the native display. History comes from the existing encrypted floor data, with no extra robot requests or native file storage.

## 3D home and replay

Tap **3D** on a confirmed map. Drag to rotate or pinch to zoom. The buttons rotate, fit and zoom without gestures. Open **Rooms** to focus an outline. **2D** returns to the flat plan. Only reported wall segments rise above the floor. Their height is illustrative. The position follows the flat map’s freshness rules.

Choose **Cleaning history → Replay** on an available run. Only the identifiers of up to six recordings arrive with the map. Opening one makes a single read through the signed-in page. The native view keeps the result in memory. Changing floors, losing the session or leaving the app clears the replay. An old host can still show history without replay buttons.

Play at 10× or move through the samples with the slider or VoiceOver. A hollow marker means a gap in readings. Long gaps are compressed. The map uses today’s outlines. The dots show positions the Cube reported and cannot establish which areas were cleaned.

For offline checks run `python tests/native_replay_browser.py` with Chromium and Playwright. On a Mac run `bash ios/check.sh` and `bash ios/layout-check.sh`. These use synthetic frames and never open the hosted app.

## First launch and connection changes

Choose **Language** on the welcome screen or in the map layers menu. Sweep uses the first supported device language until you make a choice, with English as the fallback. The app and its embedded controls share a preference for English, French, Spanish, German, Hindi or Gujarati. Changing language leaves the current page open. Room names stay as entered.

The shared `SweepText.json` resource maps English text to translations in French, Spanish, German, Hindi and Gujarati, in that order. The simulator fixture defines 108 cases. It keeps 48 English cases and adds 60 narrow-phone checks across the other five languages for the dashboard, 3D and replay in both appearances and two text sizes.

On first launch, Sweep explains sign-in, the map and supervision before loading the hosted page. Continue opens the page once. Only the onboarding preference is stored by this step.

**Offline** means iOS has no available network path. **Reconnecting** means the page lost a status read, stopped supplying frames for 15 seconds, or is loading after a manual retry. The last map can remain visible. Battery and status also age out if a fresh page contains a Cube reading older than 75 seconds. A temporary failure leaves the current web view in place so a draft survives and the Stop control remains reachable. If navigation fails or WebKit exits, **Try again** opens a new session view. It never replays a command. Use the physical button if the app cannot reach the Cube.

The native map, welcome screen and connection notices follow system appearance and text size. The embedded sign-in and controls use the hosted page’s own styling. In VoiceOver, use **Rooms** to find an outline and swipe up or down on the map to zoom. The offline layout fixture checks both appearances with normal and accessibility text sizes. VoiceOver speech, network transitions on a device and real gestures need separate verification.

## Store assets and privacy

The app uses its own icon and a system launch screen. Privacy and support open as public pages outside the account web view. The Swift package includes a privacy manifest for the hosted companion and app-only preferences. Review the declarations whenever a data flow or SDK changes.

Run `python3 ios/Tests/store_resources.py` for the source checks and `bash ios/check.sh` on a Mac to compile the catalog and simulator program. Also pass the path of a built Sweep.app to `python3 ios/Tests/store_resources.py` to check the merged launch settings, icon and bundled privacy file. Confirm the archive privacy report in Xcode before submitting. See [the listing draft and owner checklist](APP-STORE.md).

## Siri and Shortcuts

After signing in and selecting a Cube, unlock the iPhone and try these phrases. Shortcuts open Sweep and use the same WebKit session. No credentials, tickets or room index are saved by the intents.

- **What is my Cube doing in Sweep?** reads the status and battery. The page sample must be under 15 seconds old and the underlying Cube reading under 75 seconds old.
- **Which rooms are due in Sweep?** reads the Today list. It uses the page’s own rule, so a spot never counts for a room. If the history is missing, or an ID no longer matches this floor, Siri reports that the list is unavailable. A missing list and an empty list are different.
- **Plan the kitchen in Sweep** or **Plan a room in Sweep** opens a comparison using the named room as both endpoints. This does not infer the dock location. A duplicate or split name needs a manual choice. Only the regular room review, an explicit supervision check and a separate press can start a run.
- **Stop my Cube in Sweep** requests Stop once using the same control as the page, including Stop all while steering. Acknowledgement alone cannot confirm motion ended. If a stop is unconfirmed, check the Cube and use its physical button.

A request cannot wait through sign-in or a changed session. On a cold launch, the shortcut allows up to four seconds for the existing session to open. It never repeats a command. A locked, signed-out or unreachable phone cannot be relied upon for stopping.

For offline verification run `bash ios/check.sh` on a Mac and `python tests/shortcut_browser.py` from the repository root with Playwright Chromium. The tests use a fake portal and intercepted requests. Verify spoken discovery and authentication on a signed device separately.

## Home Screen, Lock Screen and Dynamic Island

For widgets, open **Sweep.xcodeproj** and choose the **Sweep** scheme. The existing Swift playground remains available for the app alone. The Xcode project embeds **SweepWidgets.appex**. Both targets must use the same provisioned App Group. The preview group is `group.me.harshitpatel.sweep.preview`. No signing team or credentials are stored in this project.

1. In Sweep, sign in and open the map’s layers menu. Turn on **Widgets and Live Activity** only if the Cube’s status, battery level and last recorded run may appear on this phone’s Lock Screen.
2. Add **Cube report** from the system widget gallery. Small and medium Home Screen widgets and rectangular, inline and circular Lock Screen widgets are available. The wider views include the last run when Sweep has one. Timestamps refer to the Cube reading or the first observed point in that run. A partial run may have gaps.
3. An observed cleaning can start a Live Activity while the app is active. The Lock Screen and Dynamic Island follow the same incoming frames. There is no background robot service, push token or additional polling. A return to the dock, idle state or washing ends the activity. If iOS disallows Live Activities, the widgets still work.
4. A reading ages out after 15 seconds without frames or 75 seconds since the Cube reading, whichever happens first. A disconnect marks it old immediately. iOS controls widget refresh timing, so check the printed time and reopen Sweep to see the newest report. A missing reading never means the Cube stopped.

One protected, backup-excluded file in the App Group carries a fixed state label, optional battery, reading and expiry times, and the optional last-run date, minutes and partial flag. No room IDs, map, names, positions, access tokens or commands enter that file. A spot cleaning is never shown as the last run. Turning the setting off, signing out or deleting your Sweep data removes it, and the last two also turn the setting off. A lost session or a sleeping server removes the file and keeps the setting. Each of these also requests removal of the Live Activity and a widget refresh. iOS may retain a rendered view until it refreshes.

Run `bash ios/widget-check.sh --check-source` for portable project checks. On a Mac with Xcode, `bash ios/check.sh` exercises fabricated frames and `bash ios/widget-check.sh` builds an unsigned simulator app with the embedded extension. Neither command opens the hosted site. Signed App Group access, widget refresh timing and Lock Screen privacy settings need a separate physical-device check.

## App Store screenshots

The offline Mac workflow produces the **sweep-store** artifact for review. It contains three portrait JPEGs per language and device, 36 pictures in total. The phone uses 1320 × 2868 pixels and the tablet uses 2064 × 2752 pixels. See [Apple’s screenshot sizes](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/). No App Store submission takes place.

The first and last screens come from the sandboxed demo in offline Chromium with the product drawing removed. The middle screen uses the SwiftUI dashboard with 3D selected in fresh simulators. Both use a fictional four-room floor. Only the final RGB pictures leave the temporary directory. The artifact expires after seven days. Compare the results with the approved release build before submitting.

Run from the repository root on a Mac with Xcode, an iOS 18 or newer runtime, Node 24 and Python 3.12 in a virtual environment.

```sh
npm ci --ignore-scripts
python -m pip install playwright==1.56.0 Pillow==12.2.0
python -m playwright install chromium --only-shell
python ios/Tests/store_shots.py "$(mktemp -d)/sweep-store"
```

The destination must be new and outside the checkout. For a browser-only check, append `--web-only` and optionally `--chromium /path/to/chromium`. This skips the 12 native screenshots and is never used for the artifact.
