# Sweep 57

An unofficial Windows web controller for the Yeedi Cube Pro S1. Open index.html for a simulated home. The demo never signs in or sends robot commands. The controller runs on this PC and needs Yeedi cloud for live data.

## Windows package

1. Install Node.js 24 LTS. Extract the whole Windows ZIP into one folder.
2. Run Install.cmd once as your ordinary Windows user while the robot is idle. This installs to LocalAppData, creates the Sweep desktop shortcut and starts the supervisor at sign-in. Use Sweep - Uninstall in Start to remove it.
3. Open Sweep from the shortcut. Sign in locally using the country of your Yeedi account. Optional saved sessions use Windows user encryption. Account → Sign out and forget this PC clears the login. Keep the launch link private.
4. Verify the robot name and battery. Select Report → Check connection for a read-only check. If the room list fails, try Reload map while docked. Use Clean for whole-floor control. Review current settings before starting. Keep the floor clear and supervise initial tests.

## Source checkout

Use Node 24. From the project root run

    npm ci --ignore-scripts
    npm test
    npm start

Open the full private link in the terminal. Ctrl+C stops this development server. The managed Windows installation also enables encrypted favorite routes, trip storage, background monitoring and restart recovery. Use one active controller tab. Selecting a robot again invalidates earlier tabs.

## Planning

Select rooms in order, set the room with the dock, then optimize. Sweep compares estimated doorway crossings including the return and prioritizes assigned rooms on equal routes. Saved routes are scoped to a robot and map. Live room links are schematic. Inspect position samples and recent trips from Report. Keep the controller visible to collect samples. The robot chooses the path within each room. No automatic map deletion, firmware replacement or sensor modification.

## Recovery and updates

The supervisor validates local files and can restore its baseline. The release builder uses an ephemeral key by default. These standalone packages need a new installation for upgrades. For repeatable signed updates, set SWEEP_SIGNING_KEY_PATH to a protected external Ed25519 private key file before the first production build and keep using that key. Run npm run build in a clean tree with no existing dist folder. The installed manager checks main/updates/release.json while idle and charging. Publish only a reviewed signed manifest with a higher version. Test on Windows before distribution. Supervisor changes require reinstalling. No public production feed is active yet.

## Development

Read AGENTS.md and CLAUDE.md. Tests use synthetic responses and a minimal DOM harness. Verify actual rendering, Windows startup and physical commands separately. Never post raw logs, credentials, device IDs, floor plans, screenshots, recordings or private launch links. Include only sanitized reproduction steps. The upstream dependency may warn about dynamic identification of a Cube variant. Confirm the device class and model before use.
