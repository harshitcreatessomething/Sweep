# Sweep • Map pilot

This is a read-only test for a paired Yeedi Cube. The desktop reads your Yeedi cloud account. Only the map editor is available on paired browsers. The computer must stay awake. No screenshot is needed.

## Open on Windows or Mac

Install Node.js 24 from https://nodejs.org/ if needed. Extract the whole private test folder. On Windows open Start-Windows.cmd. On Mac open Terminal in that folder and run `bash Start-Mac.command`. Keep the window open. Stop with Ctrl+C.

For a GitHub checkout, run `npm ci --ignore-scripts`, then `npm run inspect-robot`. The GitHub checkout excludes ca.pem. For MQTT, use the verified public certificate from the private test folder beside server.cjs or set SWEEP_MQTT_CA to its absolute path. Sweep checks the pinned fingerprint from the Yeedi 1.5.0 app and the broker hostname. If verification fails, the editor can still receive ordinary map responses. Never disable TLS checks. Regular controller mode outside this pilot permits robot commands.

1. Use the complete private address opened by Sweep. The port alone returns 403. Sign in on the computer with your Yeedi region and select the Cube.
2. Open **Report → Automatic floor plan → Edit my floor → Open map editor**. Leave the desktop report open. A docked Cube may send nothing.
3. Observe during your next normal cleaning runs. Sweep never starts a run. It keeps earlier outlines for this floor and joins partial paths when their endpoints match. Identical or missing observations cannot fill gaps. The count reflects observed state changes and can miss runs. A complete plan after three runs is possible only if the device supplies enough geometry.
4. Select a closed room to rename it or place one horizontal or vertical divider. Save or undo in the editor. The two areas remain one cleaning target for the Cube. Recheck edits after a remap.

## Optional private access on iPhone or iPad

Use a trusted private Tailscale network with access restricted to your devices. Install Tailscale on both devices. On the computer run `tailscale serve 46173` in a separate terminal if that port and Serve site are unused. Follow https://tailscale.com/kb/1312/serve for setup. Use only the map port. Never share the controller address, use Funnel or forward router ports.

Copy the resulting HTTPS origin without a trailing slash. Before launching Sweep, set the origin in the same terminal that starts the pilot. Replace the example with your own hostname.

Windows PowerShell

    $env:SWEEP_STUDIO_ORIGIN='https://machine.example.ts.net'
    node server.cjs --inspect-robot

Mac Terminal

    export SWEEP_STUDIO_ORIGIN=https://machine.example.ts.net
    node server.cjs --inspect-robot

Choose **Report → Pair a device**. Open the displayed address in Safari and enter the eight digits within two minutes. The code works once with five attempts. A paired browser can see and edit your home layout for up to 24 hours. Use **Revoke editor access** to end all sessions. Stop the foreground Serve command when finished.

## Local data and troubleshooting

The pilot uses a saved Windows session if available. It does not replace it or store a new password. Cached plans and edits use AES-GCM. Windows protects the key with DPAPI. Mac stores a user-only key beside the files, so protect your account and disk. To permanently remove all local plans and edits, quit Sweep and delete only the Floors folder under %LOCALAPPDATA%\Sweep on Windows or ~/Library/Application Support/Sweep on Mac. This does not change the robot.

If the map stays empty, record the receiver status and number of outlines only. A successful battery read does not establish map support. Avoid resetting the robot. Keep codes, addresses, maps and device identifiers private. Hardware, broker, Windows, Mac and Safari validation are pending.
