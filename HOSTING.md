# Sweep for browsers

This is an operator test build for a single server. Once hosted, customers open one HTTPS address and sign in with their Yeedi account and two-letter region. They need no desktop helper, pairing code, VPN or installation. The hosted service handles credentials directly for sign-in. This is an unofficial integration. Never send a password to a tester or put one in configuration.

## What is included

A dedicated web endpoint supports login, optional verification, Cube selection, reported cleaning state, charging status, battery, map collection, and editing the Sweep copy. The browser uses a secure session cookie for up to seven days per renewal, capped at 30 days for new remembered sessions. Logging out ends that browser session. Server restart or upstream expiry can require another login. The last session ending stops collection. A running session can receive updates with every device asleep. Actual delivery depends on the broker, account and firmware.

The map uses room outlines supplied by the Cube. Tap a closed room, choose a divider direction, drag the dot and save. Estimates use millimetre coordinates, so overlapping or incomplete observations can skew the total. Undo and redo are scoped to the current view. A new map revision clears the history. Dividers are annotations and cannot independently target the vacuum. The default service is read-only. Firmware and saved Yeedi maps are never written.

## Operator setup after review

Use one always-on Linux host with Docker Compose v2, persistent volumes, a dedicated DNS name, HTTPS and outgoing access to Yeedi over TCP 443 and 8883. Point the hostname directly to this host. Publish only 80 and 443. Caddy terminates HTTPS and proxies to the service on loopback in a shared network namespace. Restrict the initial deployment to trusted testers. Do not expose the desktop controller.

1. For a source checkout place the verified public Yeedi CA in ca.pem beside compose.yaml. The private review archive includes it. The service checks the certificate fingerprint at startup. Never disable verification.
2. On the host create a private .env file with SWEEP_HOST set to the lowercase hostname without a scheme and SWEEP_KEY set to 64 random lowercase hex characters from a secrets manager. Keep the same key across deployments. Back it up separately from the encrypted floors volume. Never commit either.
3. Run the following in the deployment folder.

       docker compose config --quiet
       docker compose up --build -d
       docker compose ps

4. Verify /health through HTTPS. Check login, region, device selection, read-only status and a map from a normal owner-initiated run. Confirm a second browser can see a saved annotation and that another household cannot. Record only pass or fail and counts. Never log or publish credentials, addresses, session data, layouts or raw messages.
5. To stop, run docker compose down without removing volumes. Keep the encryption key and volume together across restores. Use one replica only. Sessions, rate counters and active receivers live in memory.

## Review boundaries

The service uses the password during sign-in. If enabled, a Secure HttpOnly cookie carries an encrypted Yeedi session for up to seven days per renewal, capped at 30 days for new remembered sessions. Map files use per-account and device derived keys and persist after sign-out. An operator with the server secret and data can decrypt them. Access controls, data retention and deletion, an independent security review, vendor permission for commercial use, real devices, Safari, normal cleanings and production load all need validation before customer rollout. Disabled debug logging is essential. A working health endpoint establishes process availability only. The demo uses fictional data and cannot accept credentials.

For offline review use Node 24 in the repository with npm ci --ignore-scripts and npm test. The dedicated hosted test uses synthetic accounts and a mock receiver. No Yeedi connection is required.

## Render personal test

Use the codex/render-pilot branch with render.yaml. One free Docker service, no paid disk or database, and no automatic code deploys. Set SWEEP_TEST_EMAIL to the one invited account email. Set SWEEP_CA_BASE64 to the single-line Base64 encoding of the verified public Yeedi app CA PEM file. Set SWEEP_KEY once to 64 random lowercase hexadecimal characters. Keep all three values in Render. No Yeedi password belongs in provider settings. Only the matching account may attempt authentication. The page itself is public.

The edge listens on Render's assigned port and forwards only the login/editor page and its session-bound API. The controller uses loopback. /health indicates process availability only. Verify the selected plan is free and that the workspace has free hours and no automatic overage charges before creating anything. A restart or idle spin-down clears server files. Sign in once with Stay signed in checked. The same browser can resume with a valid cookie and Yeedi session. Leave Safari visible during an observation. Do not rely on this pilot to capture unattended cleanings.

Run npm ci --ignore-scripts and npm test on Node 24. The mock test in render-test.cjs checks the proxy, origin, cookie, tester restriction and blocked movement without contacting Yeedi. After deployment, check /health, open the HTTPS root in Safari and verify account, battery and receiver status. Do not start a cleaning run or expose any logs or map data.

### Private phone pilot

Invited accounts can use the optional remote according to their household role. Set SWEEP_REMOTE_ENABLED to 1 to enable it. Remove the variable and redeploy to disable it. The inspect controller and MQTT receiver stay read-only. The remote is a separate path for real commands, including for remembered sessions on either hostname. Keep it disabled on shared devices. Stop and Pause interrupt pending checks. Acknowledgement does not prove motion or safe stopping. Never retry a missed command before checking the robot.

Under **Clean**, choose **Set up first run** and review the preparation steps. **Start mapping clean** starts a real auto clean. Keep the browser open and awake. The new Sweep map starts with fresh positions, then grows over later cleans. Use **Save SVG** for an unencrypted drawing you can view offline. Keep it private. Remapping replaces the position drawing once new points arrive. Rooms and dividers stay on the separate room map. The Cube still uses its own navigation. Sweep needs cloud access, a floor ID and valid positions. It cannot force a visit to every space.

**Clean → Cleaning settings → Check settings on Cube** reads the mode, suction, water flow and pass count. Acknowledged setting changes trigger one readback. Sweep only marks reported values and warns about mismatches. Unknown values stay unselected. The summary clears after one minute, on disconnect, or when you leave the page. Room overrides may differ. The water setting describes mop flow, not the tank level.

Owners and controllers can read back settings with remote controls enabled. It allows up to 24 checks per Cube every ten minutes across tabs. Each check uses the existing read operations and may refresh battery status. It grants no control ticket. A command supersedes pending results. No setting is sent again automatically.

**Drive** is experimental. Supervise next to the idle robot on a level floor clear of hazards. Each directional tap schedules a separate stop request after 350 ms on the server. Delivery, order, stopping distance and model support are unverified. Be ready to stop the Cube physically. The direction pad locks after 30 seconds or when leaving the tab.

Open **Rooms** to rename or divide a complete outline. Splits only affect Sweep. The number in each pin matches the room list. If the Cube sends valid positions during an existing cleaning job, **Travelled floor** estimates the area it reached. This layer can also appear without outlines. Blank space means insufficient observations. The estimate cannot establish dirt removal, exact walls or cleaning quality.

**Route** compares round trips using room connections. Choose the start room and up to 12 targets. A shorter route means fewer doorway crossings. Comparing routes sends no command. An optional, separately confirmed room run can request only the numbered stops. **Checks** requests 23 reports in pairs. Missing data is inconclusive. The maintenance warning uses a Sweep threshold of 5% remaining. There are no resets.

The receiver checks for positions every three seconds during observed cleaning and rechecks job state every fifth sample. It drops mismatched floors. Position history shares the encrypted temporary storage used for room edits. Sign out on all devices to stop collection. Each browser stores the most recently synced floor, track and edits per robot as encrypted site data. A saved view stays locked until the active floor ID is confirmed. The copy survives sign-out so the same verified account can reopen it. Clearing site data, using private browsing, storage eviction or changing the server key can lose that copy. Without cloud map storage there is no automatic cross-device restore after server sleep. The server can decrypt the backup. Logout clears the cookie and ends the current session. With cloud map storage each sign-out is also recorded there, so a restarted server refuses copied cookies from that sign-in. Without it there is no persistent revocation list. Rotate the server key to invalidate all tickets and backups if compromised.

Run `npm test` on Node 24. To reproduce the synthetic regression sweep on a POSIX shell run `for seed in $(seq 20481 20500); do SWEEP_SEED=$seed node --test hosted-test.cjs travel-test.cjs render-test.cjs || exit 1; done`. These tests use fake cloud responses. Hardware and iOS Safari require separate verification.

### Optional second hostname

Add the exact subdomain in the Render dashboard, configure DNS and verify TLS. Set SWEEP_CUSTOM_HOST to the lowercase hostname only and deploy the tested pilot branch. Leave RENDER_EXTERNAL_HOSTNAME and SWEEP_KEY unchanged. Keep the original hostname enabled. Every POST must come from the exact same origin as its destination. Remove SWEEP_CUSTOM_HOST and redeploy to disable the alias.

Sign in separately on the two sites in either order. Open the browser with the original edits at least once while both sites are connected. The active server checks the backup against the account, robot and current floor. Separate room edits combine. A newer edit or reset takes precedence for a room. Ambiguous older edits, incompatible geometry or unreadable backups put replacement on hold. Check both maps and wait for the backup confirmation on each site. The sites keep separate cookies and encrypted backups. Changes only reach a browser when it is connected.

### Check the phone update

- **Rooms** lets you move a divider in 1% steps. **Balance areas** compares valid cuts in the chosen direction and selects the closest match by area. **Preview balanced split** compares both directions, preferring a shorter divider for equally balanced results. Enter a target size in **Left (m²)** or **Top (m²)** and tap **Preview** to see the nearest connected split on the 1% grid. Check the actual sizes before saving. Undo or redo up to 40 draft moves before saving. Drag the divider to snap to a nearby connected split. Escape or an interrupted gesture restores the previous position. Use **Swap names** to exchange the two labels without moving the divider. Undoing a swap keeps later typing. Dividers affect only the Sweep copy.
- **Route** compares up to 12 connected rooms. Choose a priority room to reach it earlier among routes tied for the fewest doorway crossings. **Clean first** and **Clean last** reserve specific cleaning stops. Sweep compares the result with the shortest round trip through the same allowed rooms. The route may pass through that room earlier. **Avoid rooms** leaves unselected rooms out of every leg, including the return. If that cuts off the route, reopen a passage or change the stops. This affects the preview only. **Doorway directions** separates cleaning stops from transit rooms. If all selected rooms have usable outlines and the grid has observations, Sweep can suggest the room with the lowest estimated track coverage. It compares 10 cm grid cells inside the outlines across recorded runs, or since the latest remap. Furniture and missing readings can leave gaps. The suggestion is optional. Preview and undo the order without sending a command. Start, Resume and Dock are disabled on the Route tab.
- **5 min trail** shows up to 100 recent positions during cleaning, starting with two distinct readings. The active receiver keeps them in memory across tab reloads. Pausing, ending the job, changing floor, remapping or ending the receiver clears them. Gaps remain unknown. If the server sleeps or restarts, the trail is lost. The separate accumulated coverage map uses the existing backup system.
- If the server is waking, Sweep retries a session check once after a network failure or gateway error. **Try again** repeats the check. Robot commands never use this retry. If the browser cannot read its backup, restore browser storage and reload before editing.

For a synthetic check run `npm test` with Node 24. The hosted, travel, divider, trail and sleep tests cover these changes without contacting a robot.

## Durable map storage on Cloudflare D1

The hosted pilot runs without D1 until configured. **Checks → Map backups** reports cloud status. Export an encrypted file before switching hosts. The same Sweep key, canonical origin, account, Cube and confirmed floor are needed to restore it. Keep an independent private copy of the existing SWEEP_KEY in your password manager. Changing or losing it makes old encrypted backups unreadable.

1. On the Workers Free plan create an empty D1 database dedicated to Sweep. Apply [the schema](cloud/schema.sql) in D1, or with Wrangler using `npx wrangler d1 execute sweep-maps --remote --file=cloud/schema.sql` from the repository root. Keep the table and trigger definitions together.
2. Deploy [the standalone Worker](cloud/worker.mjs) on a dedicated workers.dev address. Bind the database as DB. Add a Worker secret ARCHIVE_TOKEN containing 32 random bytes encoded as 64 lowercase hex characters. Use a password manager. The Worker requires no account API token, Sweep key or Yeedi credentials. Keep request bodies and authorization headers out of logs.
3. In Render set SWEEP_ARCHIVE_URL to the HTTPS workers.dev origin with no trailing slash, and SWEEP_ARCHIVE_TOKEN to the same random value. Keep SWEEP_KEY and the existing service hostname unchanged. Redeploy once. Never commit credentials.
4. Open the browser with your latest map, wait for the Cube to confirm the floor and check for **Saved to Sweep cloud**. Verify in another browser with the same account after a cold start. A healthy website alone cannot confirm a cloud backup.

Each account, robot and floor has a separate opaque key. The Worker stores sealed map data and opaque sign-out records. An archive outage can delay remembered sign-in until the service recovers. Conditional writes refuse stale versions. The first change on a later UTC day retains the prior active day's last row in sweep_previous for operator recovery. Reapply cloud/schema.sql to enable the additional history trigger. It retains up to 14 prior active UTC days per floor for operator recovery. Only the current row is read automatically. Room edits request immediate sync. Track updates are coalesced for up to a minute while connected. During conflicts or outages use **Save file**. Revoke the Worker credential on both services if compromised. Signing out removes the browser session, while map backups persist. **Checks → Delete my Sweep data** erases them.

### Recover a cloud map that stays on hold

### Deleting an account's data

**Checks → Delete my Sweep data** erases every floor that Sweep saved for the signed-in Yeedi account: its rows in sweep_floors, sweep_previous and sweep_history, the files on this server and this browser's copy. It ends every session of that account and refuses older remembered logins. It never touches the Cube, its own map or the Yeedi account.

- **Update the Worker first.** Deploy the current `cloud/worker.mjs` to the existing Worker. It needs no schema change and no new secret. With an older Worker, Sweep reports that it could not confirm the deletion and changes nothing.
- One sealed index row per account names its saved floors, so that a deletion also finds Cubes that left the account and floors a Cube no longer reports. A floor is listed when it is saved, or when an existing row is first opened after this update. A floor saved by an earlier version that was never opened again needs an operator.
- One sealed row with the time of the deletion stays. It keeps older browser copies and remembered logins from bringing the data back. It holds no account or home data.
- While the archive is unreachable, nobody can tell whether a browser copy is from before a deletion. Sweep then holds that copy back, shows the map without its names and edits, and merges it once the archive answers.
- A second server that still has the account open ends its sessions at its next save, and does not save.
- Cloudflare's own point-in-time recovery (Time Travel) can still restore the database for 7 days on the Workers Free plan and 30 days on the paid plan. An operator must not restore a point from before a deletion without deleting again.
- A deletion is refused while the Cube is cleaning or returning, because signing out would take Stop away.

Sweep never overwrites a cloud row that it cannot read. **Cloud copies differ** that persists after a save file and a reload means that the row needs an operator. First confirm that SWEEP_KEY has not changed, because a wrong key looks the same and the row is still good. Then use the D1 console:

1. Run `SELECT id, length(value), datetime(updated,'unixepoch') FROM sweep_floors`. Map rows are long. Short rows are sign-out records and must stay.
2. Run `SELECT day, length(value), datetime(updated,'unixepoch') FROM sweep_history WHERE id='ID'` and choose a day.
3. Put that day back with the statement below. Sweep merges it with the copy in the browser within a minute.

```sql
UPDATE sweep_floors SET value=h.value, version=h.version, updated=unixepoch()
FROM sweep_history AS h WHERE sweep_floors.id='ID' AND h.id=sweep_floors.id AND h.day=DAY;
```

Run `node --test cloud-store-test.cjs archive-test.cjs session-test.cjs backup-file-test.cjs` with Node 24 for a local SQLite-backed Worker simulation and synthetic restart tests. These tests do not access Cloudflare, Render or Yeedi.

### Commands while two servers overlap

Keep a single server. During a cutover the replacement can begin handling traffic before the original server receives `SIGTERM`. With the previous release, tests on two simulated servers showed an old Start going out after a Stop on the replacement.

- Deploy and roll back only with an idle, docked Cube and every Sweep page closed. Wait two minutes after the host reports the new version live. Keep the Cube’s power button in reach. Older servers do not understand shared cancellation.
- A server that receives `SIGTERM` drops motion still being checked and refuses new motion. It continues to forward Stop, Pause and Brake.
- Hosted Start, Resume, room and zone runs, Dock and steering require the configured shared archive. All overlapping servers need the same archive, origin and sealing key. Missing or unreadable storage, a conflicting reservation or an unconfirmed save prevents dispatch. A standalone controller with no archive has only its process-local lock.
- The archive stores one sealed record per physical Cube under an opaque key. It contains a random version, action category and hold deadline. It contains no account, sign-in, floor, room, position or device name. This interlock is shared across accounts, so deleting one account keeps the safety record. It uses the existing conditional writes and needs no schema change.
- The server binds each ticket and reviewed plan to the version it saw. It reserves that version once, then checks it again just before sending. Two servers cannot use the same version to start twice. A fresh ticket cannot revive a room or zone plan reviewed before a Stop. Deletion also reserves the Cube for up to 30 seconds to avoid removing access to Stop during a pending start.
- Stop is sent to the Cube first, as are both parts of Stop all. Neither the physical command nor its response waits for an archive reply. Sweep can retry the cancellation record only. A later Stop or storage recovery preserves any existing motion hold. There is no automatic repeat of Stop, Dock, steering or cleaning.
- The Cube cannot enforce a server version. A command that has passed its final archive check may still arrive after Stop. If a reservation could be in flight, or the cancellation is unconfirmed, Sweep warns even when the Cube acknowledges Stop. Check the Cube in person. An idle reading alone cannot resolve that uncertainty. A disconnected server cannot cancel work on another server until its write reaches their shared archive.

The same shared record protects changes to Cube settings, station jobs, part resets, zones and Cube schedules. The version is captured when the panel reads its data. Each write reserves that version, checks for account deletion and verifies the reservation again before dispatch. A zone move renews its own reservation before deleting the original. If an interrupt or unavailable storage prevents that second step, both zones can remain. Read the zones again before deciding what to do.

A change reserves up to 11 seconds for the final checks and transport. An unconfirmed change can hold that slot until it expires. A confirmed change releases only its own version. If the version changed or a pass was lost, reopen or refresh the panel and verify what the Cube kept. Never automatically repeat the change. The shared record cannot cancel a job already stored on the Cube or a command that passed the final check.

Run `node --test tests/stop-overlap.cjs tests/shared-stop.cjs tests/shared-cube.cjs tests/recheck-pass.cjs` with Node 24 and `python -B tests/stop_warning_browser.py` with Playwright. The tests use synthetic accounts, an in-memory archive and fake transport only.

### Rolling back to a version before cleaning history

In a rehearsal with `2ad3b6f`, remembered logins, room names, dividers, multiple areas and accumulated coverage survived rollback and the next upgrade. The old editor cannot display a split into more than two areas. Leave those rooms untouched until the upgrade. Two losses matter.

- **Cleaning history and replay access disappear.** The old version merges the cloud and browser copies without the run list. After upgrading again, Replay has no entry for that cleaning. The recorded path can still be in both copies and retrievable by run ID. Recording a new cleaning under the old version also drops those stored paths. Save a map file before rolling back, or restore an earlier day with the statement above.
- **A deletion does not hold.** The old version ignores the deletion record. It can accept a second device’s pre-deletion remembered login and restore its old map to the cloud. Upgrading again rejects that login but can leave the restored map visible after a fresh sign-in. Avoid rolling back after a deletion. If it happened, upgrade, open Sweep once on every device and delete again.

Reload every open page after a rollback or a deploy.

Run `python tests/upgrade_rehearsal.py` from the repository root with Node 24, `npm ci --ignore-scripts`, Playwright Chromium and the Git history containing `2ad3b6f`. It loads the old release from Git and the candidate from the checkout. It uses two isolated browser profiles, fresh server directories, a single simulated Cube and the current Worker on local SQLite. The test also keeps an old page open during the upgrade and checks that its Save button cannot overwrite a newer split. No live account or deployment is involved.

### Repeat the touch and route checks

With Node 24 dependencies, Python Playwright and Chromium available, run `python tests/browser_checks.py` from the repository root. Optionally set `CHROMIUM_PATH` to an existing Chromium binary. The checks intercept browser requests, serve a synthetic floor and call the planner in a local Node process. They exercise drag cancellation, snapping, edit recovery, both stop constraints and blocked corridors at 320, 390, 820 and 1366 px. These checks require no account or connected robot. With the Playwright WebKit runtime installed, run `python tests/browser_checks.py --webkit` for the controls, routing, calendar and path preview subset. The full Chromium run also tests drag and held presses through CDP. Neither engine replaces testing on an iPhone.

### Control and diagnostic checks

- The hosted control panel still requires the existing private pilot configuration. With the remote disabled, no account can send a command. With it enabled, everyone who can see the Cube can press Stop. Stop, Pause and Brake remain available during normal command locks. Pause, Stop and Brake each send one command. Stop all on the Drive screen sends a brake and a stop, because the last status cannot tell a manual move from a cleaning. The centre Brake only ends a manual move. A button acts on what it said when the press began. If the Cube’s status changes before release, nothing is sent. Pause is cancelled only if its job ended, not because the Cube left the dock or a reading was missed. Stop and Brake always go through. Steering requires an idle Cube off the dock and a visible, armed page. Leaving Drive, losing focus or an expired control ticket clears the checkbox.
- Start and Resume require a known dock state. Acknowledgement alone leaves the page waiting for a fresh matching reading. For 25 seconds after dispatch the server rejects another Start or Resume across tabs, even if the first reply was lost. An acknowledged Stop or Pause clears the local hold. The shared reservation still protects a potentially delayed command until its deadline. Sweep never automatically retries a movement, a pause or a stop. Each steering tap sends a move and a brake. Before steering, the operator must explicitly allow one extra brake for late moves during the 30-second arming window. Older pages cannot steer. If the move is still unanswered when the brake leaves, that extra brake fires as soon as the move settles, even on timeout. A failed brake alone never triggers another command. If a Start, Resume or Dock may have reached the Cube after a stop, the page asks the owner to check and press Stop again. The page and the server must be the same version for Stop all on the Drive screen. Reload open pages after a deploy or a rollback, and do neither while the Cube is moving.
- **Checks** groups the same 23 read operations into reported values, warnings and missing readings. Missing data is inconclusive. The snapshot can contain settings and estimated part life. It cannot establish that a physical sensor works.
- **Checks → Map backups → Offline floor plan** saves a PNG. It has no credentials, position trail or live controls. The room-name option starts off. Keep the image private because the layout is visible. Use the separate encrypted backup for restoring edits.
- The browser regression script now also checks mock command timeouts, interruption availability, dock status, alert filters and PNG export. Its control requests are intercepted in the browser and answered by a synthetic fixture.

### Household access in the Render pilot

The owner can open **Checks → Household access** after selecting a Cube. Choose View only or Can control and set access for 1 hour, 1 day or 7 days. The clock starts immediately. Sweep sends no email. Tell the person to sign in. Each person signs in with their own Yeedi account and region. They see only Cubes already visible to that account in Yeedi. To use the same Cube, family members need access there first. Never share a password or a browser session.

| Role | Server setting | Permissions when the remote is enabled |
| --- | --- | --- |
| Owner | `SWEEP_TEST_EMAIL` | All enabled features, including editing and restoring maps, mapping, Drive, and separately enabled room and spot runs |
| Can control | `SWEEP_CONTROLLER_EMAILS` | Start, Resume, Pause, Stop, Dock and cleaning preferences |
| View only | `SWEEP_GUEST_EMAILS` | Status, map, history, Checks, route previews and Stop |

Everyone can see the same kinds of readings, download their own backup, sign out and delete their own Sweep data. Maps, histories, sign-ins and backups remain separate by account. The server never hands another family member the owner’s credentials or control ticket. An invitation applies to all supported Cubes already available to that Yeedi account.

Both optional server lists default to empty and use comma-separated addresses. They have no automatic expiry. An address in both prevents startup. Allow up to ten people across the two lists and in-app invitations. To change access in the app, remove the old invitation before issuing a new one. Removing someone ends their sessions on this server immediately. Other processes can reuse a confirmed membership for up to 20 seconds for ordinary polling. A new start always needs a fresh check. A new invitation never renews an earlier in-app login. Previously issued guest cookies require a fresh sign-in on upgrade.

Keep the existing encrypted archive enabled on hosts with temporary disks. Without an archive the roster uses this server’s local data directory. Losing that directory drops temporary grants and restores the configured list, so also remove revoked addresses from deployment settings. A storage outage blocks new access and starts. A failed check leaves an existing session signed in. On a server with an open, unexpired session, Stop and authorized Pause remain available without waiting for storage, even before that server learns of a removal elsewhere. Expired invitations grant no access and are omitted when the roster is next written. Deleting the owner’s Sweep data removes their in-app invitations. It does not delete another person’s records.

`SWEEP_REMOTE_ENABLED=1` is still required for every physical command, including Stop. Stop needs a signed-in, verified session and a selected Cube. It can interrupt a pending check without a fresh ticket. Accounts on this server that see the same Cube share one command lock. An interrupt invalidates outstanding tickets and reviewed plans across accounts. Commands already in transit may still reach the Cube. Check the robot after an uncertain reply. Sweep never resends Stop automatically.

To check permissions offline, run `node --test --test-name-pattern='family|household' remote-test.cjs session-test.cjs` and `python tests/household_browser.py`. These use simulated accounts and intercepted requests.

### Optional pilot features

Room runs default to off.

- `SWEEP_ROOM_RUNS=1` requires existing owner controls. Leave it unset until supervised testing. Compare a route with no avoided rooms, review the numbered cleaning stops, confirm supervision and start within one minute. A split in Sweep still addresses one full original robot room. The robot determines transit and cleaning order. Never depend on a preview as a virtual boundary.
- A room request uses one server-selected list. An out-of-date map revision can still produce a comparison, but it cannot arm room cleaning. After a failed check, refresh the map and compare again. The server checks the account session, device, current graph, freshly reported room data, idle state, dock, battery and recent controls. The 20% threshold is a Sweep pilot precaution. A map change or interrupted preflight cancels the request. If the robot reports a different order or no room IDs, inspect the job before doing anything else. No automatic retry.
- Open **Review room cleaning → Saved room settings** to see suction, water flow and passes for each original stop. These come from the usual room list. **Not reported** means the Cube did not provide a recognized combination. Overall cleaning settings can differ. Sweep sends only the stop list and leaves saved settings unchanged. If a selected profile changes, appears or disappears at the final check, compare again and review it before starting.
- A weekly reminder downloads a calendar file with room numbers, the Sweep origin and a local time. The calendar may sync these details. The file includes no sign-in token or robot commands. It opens Sweep for review and never schedules physical movement.
- Each map read can wait up to 450 ms for a shared location update. Server sleep still interrupts recording. Do not infer cleaned areas from missing samples.

Before testing movement in person, confirm the physical stop button works, the route is clear and the Cube is visible. On a separate supervised run, check a single original room against the reported job and actual room visited. Test two rooms only after the single-room check. Test rectangular zones separately in the desktop controller. Log only outcomes, never real room names or geometry.

### Preview a room without starting the Cube

1. In **Route**, select your starting room and the rooms you want to compare. Choose **Compare routes**.
2. Open **Preview cleaning lanes**. Choose an original room with a complete outline. Toggle **Add an edge pass** to compare simulated distance, turns and swept area.
3. Blue lines are a proposed path. Dark segments come from the reported walls. The Cube navigates independently. No preview path, coordinates or simulation settings are sent to it.

The browser works on a 5 cm grid, with a modelled 34 cm body and 20 cm brush. It starts in the largest connected area that fits that body. Unknown spaces, narrow gaps, unobserved obstacles and inaccessible sections can affect the result. Only the original room shape is used, even after a split in Sweep. The preview has a six-second limit and clears on remapping, a changed selection or sign-out.

A room preview uses an isolated browser worker bundled in the page. The service allows blob workers while retaining the same script and connection restrictions. If the browser blocks the worker, the rest of Route stays available. The preview never represents a finished cleaning.

### Check a cleaning start

After an acknowledged Start, Resume or room request, Sweep checks for up to 25 seconds. It reports active cleaning, a Cube still idle on its dock, or an earlier paused job. Missing or contradictory readings leave the start unconfirmed. Keep the page open. If a fault clears between page refreshes, Sweep keeps any code it sampled during this check. The code descriptions come from the adapter’s cross-model list and may differ by model. A fault between samples can be missed. Sweep never repeats a start automatically.

### Cleaning history

Open **Checks → Cleaning history** or the layers menu in the iOS dashboard. Sweep keeps the latest 30 observations per floor in the encrypted floor backup, including on a confirmed floor without an outline. The date marks the first observation. A room number is an original target the Cube reported. It does not prove that the room was fully cleaned.

Sweep reuses job status and any coverage readings already requested in Checks. Area and reported time are the last observed totals, which may precede the end of cleaning. When no duration was reported, observed time includes only intervals between consecutive cleaning readings. Missing values stay unknown. Pauses add no time. A gap longer than 75 seconds, a lost status or shutdown can leave a partial record. Runs entirely during server sleep are missing. Signing out leaves encrypted backups in place. **Delete my Sweep data** removes the history with the maps.

### Spot cleaning pilot

Spot cleaning is off by default. The hosted owner needs both the existing remote switch and a separate `SWEEP_ZONE_RUNS=1` setting. It works independently of the room-run switch. Guests cannot plan or start a spot.

In **Clean**, choose **Draw a spot**. Drag or tap two opposite corners on a confirmed room map. Each side must be 1 to 10 metres. The rectangle must stay inside one original room and clear of its boundary and reported walls. A short drag is never enlarged. Review the selected rectangle and dimensions before confirming supervision. A spot is a cleaning target. The Cube may travel outside it. It does not create a physical barrier.

A single-use plan expires in one minute and requires a fresh control ticket. Sweep rechecks the selected floor, room data, idle state, dock and battery before a single send. A new plan replaces the old one. Stop and Pause remain available. A missing or different reported area warrants a check of the Cube. The feature is tested only against synthetic devices.

Run `node --test remote-test.cjs web-zone-test.cjs` and `python tests/zone_browser.py` from the root with the normal test dependencies. The browser fixture intercepts every request.

### Settings, schedules and the cleaning log on the Cube

`SWEEP_CUBE_SETTINGS=1` gives the hosted owner the **Cube settings**, schedules that the Cube keeps, station jobs and part counters. It needs the remote switch too. It is off by default, and guests never get it. The write formats come from the pinned `ecovacs-deebot` library and, for schedules, from an open project for another model. None has been tried on a real Cube. See `docs/FIRST-RUN-TOGETHER.md` for the order of a supervised test.

Each change reads the present value, refuses if it is not the one the page showed, sends one write and reads again. The page shows what the Cube reports. A lost answer is reported as unconfirmed and never sent again. A Stop, sign-out or newer command drops a change that was not sent yet. Station jobs and turning on automatic firmware updates need an idle Cube on its dock.

Zones are added with one write and deleted with one. A move adds the new zone, reads the zones again and deletes the old one only when the new one is there. Sweep refuses a no-go zone within 50 cm of the reported dock or Cube, and one that would leave less than 2 m² of reachable floor around them. That check knows room outlines, not doors or furniture.

**A schedule starts the Cube by itself.** It stays on the Cube after signing out, after turning this switch off and after a rollback. Delete schedules in Sweep or in the Yeedi app before you stop using either.

The cleaning log needs no switch. It reads the last cleanings that Yeedi keeps, without rooms, IDs or picture addresses, when the owner opens **Cleaning history**.

Every page carries a label of its own version. An open page that sees another label in a reading offers **Update now**. It never reloads by itself, so Stop stays on the screen.

Run `node --test cube-settings-test.cjs zone-edit-test.cjs tests/cube-schedule.cjs tests/cube-schedule-flow.cjs`, `python tests/cube_browser.py`, `python tests/schedule_page_browser.py` and `python tests/zone_edit_browser.py`.

### Public introduction, demo, help and privacy

The hosted service and Render edge serve `/about`, `/privacy` and `/support` before sign-in. These pages use the saved language choice or the browser language. They load no external assets. Privacy and support use no scripts. Verify their links and contact details while signed out.

On `/about`, **Try demo** fetches the plain text at `/demo` once, without credentials, and opens it in the same isolated frame as sign-in. The sample cannot access the network or a saved account. **Exit demo** discards the sample and returns to `/about`. **Sign in** opens the regular app. To test with intercepted browser requests, run `python3 tests/about_browser.py` with Playwright and Chromium installed.

Set `SWEEP_SUPPORT_EMAIL` only to an approved, monitored public mailbox. Never reuse a pilot invitation address as an automatic fallback. An unconfigured contact is acceptable only for the private pilot. Before App Store submission, confirm the actual hosting and archive configuration, recovery and access-log policies and legacy deletion process with the operator. See `ios/APP-STORE.md`.

### Replay a cleaning

A run with a **Replay** button in **Checks → Cleaning history** keeps its reported positions. Sweep stores up to six of the latest runs per floor, at most 600 points each, inside the encrypted travel record. The oldest replay goes first if the backup would become too large. Names, edits and coverage are never dropped for it. Runs from before this version have no replay. An older Sweep reads the new record, but it stops keeping replays for that floor once it records again.

The dots are reported positions. Sweep joins only readings that follow each other closely and never draws across a gap. Longer silences show as "No readings for 2 minutes". **Not seen here** shades floor more than about 15 cm from the reported path. It can be furniture or a missed reading, and it does not measure dirt. **Plan these rooms again** opens **Route** with rooms that are at least 30% not seen. It sends no command.

**Save report picture** makes a PNG on the device. Room names are off by default. Paths leave the server only when a replay is opened, up to 60 times per Cube in ten minutes. **Delete my Sweep data** also deletes them.

### Notices when the page is closed

Off by default. Set `SWEEP_NOTICES=1` and redeploy to offer them, and remove the variable to stop. While it is off, the page, its content policy and the public files are the same as before. No other service, account, secret or package is needed. **Checks → Notices** then turns them on per browser, for up to five devices per Yeedi account.

A notice is sent when a cleaning ends, on a fault, when the battery is below 20% as the Cube stops, when a start from Sweep did not work, and when a part has 5% or less left. Each event is written to the encrypted storage before it is sent, so a crash can lose a notice and does not repeat one. An event older than ten minutes, or one between two readings more than five minutes apart, is not sent.

- **The server must be awake.** A free Render service sleeps after about 15 minutes without a visitor. Then no cleaning is watched and nothing is sent. An open Sweep page that is on screen keeps it awake. After a restart, open Sweep once.
- **Reading.** Notices use the status that Sweep already reads once a minute while a session is active. By itself that status holds no fault number, and part life is only read by **Run checks**. `SWEEP_NOTICE_READS=1` allows two more reads per event: the fault number once when a fault begins, and part life once after a cleaning, at most every 20 hours. It is off by default.
- **Key.** The VAPID signing key is derived with HKDF-SHA256 from SWEEP_KEY and the label `sweep/web-push/vapid-p256/v1`. It is the same after each restart. A new SWEEP_KEY ends every subscription, and each device must turn notices on again. The hostname is sent to the push services as the contact address.
- **Outgoing traffic.** The server needs outgoing TCP 443 to `fcm.googleapis.com`, `*.push.apple.com`, `*.push.services.mozilla.com` and `*.notify.windows.com`. Every other address, private IP addresses and redirects are refused.
- **Storage.** With cloud map storage, each account can have five sealed device rows and one sealed row with what the Cube was last seen doing and which notices were sent. The Worker needs no change. Without it, they are in the server's data directory. On Render without cloud map storage a restart loses them, and a browser that had them on registers again when Sweep is opened.
- **Removal.** Turning off, signing out on that device, a 404 or 410 from the push service and **Delete my Sweep data** remove the rows and their recovery copies. Switching the server off leaves the sealed rows in place until then.
- **iPhone and iPad.** Web Push needs iOS 16.4 or later and Sweep on the Home Screen. The Sweep iOS app does not show these notices.

Run `node --test web-push-test.cjs notices-test.cjs` and `python tests/notice_browser.py`. The push services, the archive and the Cube are simulated. A real push service, a real iPhone and a real Cube need a separate check.

### Languages

The header language selector switches English, French, Spanish, German, Hindi and Gujarati without reloading the form or starting a new session. The browser remembers the code in local storage and a language-only cookie for the public help pages. A first visit uses the browser’s preferred supported language. The edge forwards only a validated language on public routes. Sign-in and control values stay unchanged. Names supplied by a household stay in the original language.

Each browser subscription records the language selected when notices are enabled or their room-name setting is saved. Push events and test notices use that device’s sealed preference, including after a server restart. Unrecognized or legacy codes use English. With notices disabled there is no subscription prompt or worker registration.

The shared source is `ios/Sweep.swiftpm/SweepText.json`. English is the key. Each row contains French, Spanish, German, Hindi and Gujarati in that order. Keep numbered placeholders intact. The browser uses Intl.PluralRules. The iOS app selects the corresponding integer forms. Unknown firmware fields or messages that Sweep does not recognize retain their original text.

Run `python tests/language_browser.py` with Playwright Chromium and `node --test public-language-test.cjs safety-language-test.cjs notices-test.cjs`. The browser check covers a 320 × 568 phone and desktop, including the sign-in form, all five tabs, review consent and room editing. The iOS workflow checks localized resources and an offline simulator matrix.
