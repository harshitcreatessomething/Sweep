![Sweep — Yeedi Cube Pro S1 controller](sweep.svg)

# Sweep

**[Sweep Local dashboard](docs/SWEEP-LOCAL.md#sweep-local-dashboard)** · View read-only Bumper reports and room outlines on the same PC. Try `npm run local:demo` with sample data. Cube hardware compatibility remains unverified.

Explore your Yeedi Cube floor plan, compare cleaning routes and check the robot’s reports. The private browser pilot supports optional controls and a separate map built from positions. The Windows controller offers more cleaning options.

**[Hosted browser pilot](HOSTING.md)** · Sign in from a phone, tablet or computer without installing anything. The invited tester can save a session and the latest map in that browser. Live recovery on the Cube still needs verification.

**[Try the read-only floor plan pilot](PILOT.md)** · Collect room outlines across cleanings, edit local names and dividers, or pair a phone or tablet. Requires a desktop host. Live Cube compatibility is under test.

**[iPhone and iPad project](ios/README.md)** · The native map can focus a room and show where the Cube was seen over the past five minutes. This is a development build. The hosted site remains the install-free option.

**[Compare cleaning paths](HOSTING.md#preview-a-room-without-starting-the-cube)** · On the hosted pilot, open **Route → Compare routes → Preview cleaning lanes**. Compare a simulated pass with and without edge cleaning using a room the Cube has outlined. The preview runs in your browser.

**Unofficial · No Home Assistant required**

[Try the demo](#try-the-demo) · [Connect a Cube](#connect-a-cube) · [Troubleshooting](#troubleshooting) · [Contribute](#contribute)

## Try the demo

1. [Download the source ZIP](https://github.com/harshitcreatessomething/Sweep/archive/refs/heads/main.zip) and select **Extract all**.
2. Open the extracted folder and double-click **index.html**.
3. Choose **Rooms**, tap two rooms and choose the room with the dock. Select **Optimize round trip** to compare the routes.

The demo uses a fictional home. You can try a whole cleaning cycle without an account, an installation or a connection to a robot.

## Connect a Cube

For live control you need a Cube already paired to your Yeedi account, an internet connection and [Node.js 24](https://nodejs.org/en/download). Sweep runs on your PC and sends live requests through Yeedi cloud.

> **Which ZIP do I have?** A Windows package includes `release.json` and `publisher.txt`. GitHub's **Download ZIP** gives you source code. Choose the matching instructions below.

### Windows package

1. While the Cube is idle, extract the **entire** Windows package. Run **Install.cmd** from that folder as your usual Windows user.
2. Open the **Sweep** desktop shortcut. The background service starts automatically when you sign in to Windows.
3. Enter your Yeedi account details and the two-letter country code you registered with, such as `CA`. Choose **Find my robot** and select your Cube.

### GitHub source

Open a terminal in the folder containing `package.json`. Run each command in order.

```sh
npm ci --ignore-scripts
npm test
npm start
```

Open the **full private link** printed in the terminal. Leave that window open while using Sweep. Press **Ctrl+C** to shut it down.

### Inspect a Cube without moving it

From the source folder, after installing dependencies and running the tests, use **`npm run inspect-robot`** instead of `npm start`. Use only the link from this terminal. Close any normal control tabs first. Check for **Read only** next to **Refresh status**.

This server rejects all robot commands, including Stop, Pause and Dock. It can read a saved session without replacing it. **Account → Test fresh sign-in** tries a new login without deleting the saved one. A numerical error code helps distinguish a rejected login from an empty map.

1. **Report → Check connection** reads battery, map status and rooms.
2. **Check map data** displays recognized field names and sizes for the active map, tile index and one verified room. Missing targets are skipped. This check never displays the response contents.
3. **Run checks** includes remaining brush, filter and mop life when available. Sweep offers no part resets.

For a complete written check, close Sweep's tabs and run **`npm run inspect-report`**. It uses the session already saved on this PC, sends about 120 reads and writes `sweep-report.json` next to the app folder. The file holds field names, types and sizes, with no map content, room names or account data. Read it before you share it.

### Your floor plan

Sweep draws the floor from robot data. It needs no screenshot and never invents a wall.

- **Measured** rooms have solid lines. They appear when the robot sends its outlines. The Cube we tested does not include them in its normal answer.
- **Learned** floor has flat color. While the robot cleans, Sweep follows its reported position and marks the floor its body covered. Each cleaning adds more. Room borders are a guess, and false patches fade after more cleanings.
- **Unknown** parts stay blank. Tap **i** on the map to see what is missing.

Keep Sweep running on the PC during a cleaning so that it can learn. The installed version saves plans encrypted on this PC. **View saved map** opens them without an internet connection, and a saved plan is always marked **Not live**.

### Your first connection

Check the robot name and battery. Open **Report → Check connection** while the Cube is docked. This reads status without starting a cleaning job.

Sweep accepts device classes `6r6dbt` and `delg6a`. The underlying library infers the second model. Confirm the selected device before using controls. Availability varies by firmware and account region.

| Tab | What you can do |
| --- | --- |
| **Clean** | Review suction, water level, passes and cleaning mode. Use whole-floor controls even when rooms are unavailable. |
| **Rooms** | Draw one area on the floor plan and clean only that. Choose up to 12 rooms, set the dock room and compare the estimated number of doorway crossings, including the return trip. |
| **Station** | Request dustbin emptying, mop washing or drying when supported. |
| **Report** | Run 23 read-only checks, including faults, position, charging, dock settings and lifetime cleaning totals. Some fields may be unavailable. |

After a normal start request, Sweep watches the reported state for about 25 seconds and warns if reported room IDs differ. A cloud acknowledgement alone cannot verify physical movement. A paused job on the dock has separate **Resume** and **End job** controls.

**How the map works** · Until there is a plan to draw, the live view shows how rooms connect. Sweep checks the floor and room list again before sending a room job. The Cube chooses its own path inside each room. Position samples cannot prove that every spot was cleaned. Sweep leaves firmware, safety sensors and saved Yeedi maps intact.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| The map freezes or rooms are missing | Check the battery reading first. Try **Report → Check connection**, then **Reload map** while docked. A working battery reading and a missing map can occur together. Keep your saved map. |
| The robot state is unknown | Use **Refresh**. **Stop** and **Dock** remain visible. Dock can move the robot and still requires a verified battery reading. |
| Stop or Pause has no confirmation | Check the robot directly. Cloud delivery can fail. Sweep never automatically retries a physical command. |
| Access denied or HTTP 403 | Reopen the desktop shortcut or use the complete link from the current terminal. Close older tabs. |
| Windows cannot find `manager.cjs` | Extract all files together. If your folder lacks `release.json`, follow the GitHub source steps above. |

## Privacy and recovery

- The controller listens only on this PC. Keep the launch link private. Use one controller tab at a time.
- **Keep me signed in** saves a session protected by your Windows user account. Yeedi can still expire that session. Choose **Account → Sign out and forget this PC** to remove it.
- The installed version can save encrypted favorite routes and trips, monitor status and repair damaged app files. Use **Sweep - Uninstall** in the Start menu to remove it.
- Standalone packages require a fresh install to upgrade. A public automatic update feed is not active.

## Contribute

Read [AGENTS.md](AGENTS.md) and [CLAUDE.md](CLAUDE.md) before editing. Use Node 24 and run `npm test`. The tests use synthetic data. Check Windows startup and real hardware separately.

Background: [what the hardware reports](docs/HARDWARE-CAPABILITIES.md) · [how mapping works](docs/MAPPING-RESEARCH.md) · [working without the Yeedi app](docs/INDEPENDENCE-ROADMAP.md) · [test results](docs/TEST-RESULTS.md) · [handoff](docs/AGENT-HANDOFF.md)

[Report an issue](https://github.com/harshitcreatessomething/Sweep/issues/new) with the Sweep version, tab, steps and expected result. **Keep credentials, device IDs, private links, logs, screenshots and home maps out of public issues.**

<details>
<summary>Build a Windows package</summary>

Install the dependencies with `npm ci --ignore-scripts`. On Linux or macOS add `--no-bin-links`, because the builder refuses links. Run `npm run build` in a clean checkout without an existing `dist` folder. Distribute the complete contents of `dist` only after review and Windows testing.

The builder uses a temporary signing key by default. For repeatable updates, set `SWEEP_SIGNING_KEY_PATH` to a protected Ed25519 private key outside the repository before the first build. Keep using that key. The installed supervisor checks `main/updates/release.json` while idle and charging. Publish only a reviewed, signed manifest with a higher version. Supervisor changes require reinstallation.

</details>
