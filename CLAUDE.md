Read AGENTS.md first. The working baseline is the existing Sweep controller, originally recovered from a version 56 Windows bundle. Do not scaffold over it.

## Shared engineering handoff

Target Yeedi Cube Pro S1, black variant. Model classes delg6a and 6r6dbt are accepted. The library dynamically identifies delg6a, so confirm the class before extending compatibility. No Home Assistant required. Keep private Windows installs distinct from the static demo.

- Node 24, ecovacs-deebot and lzma pinned in package-lock.json. Run npm ci --ignore-scripts then npm test. No account required. Never use a real device in automated tests.
- server.cjs owns the loopback-only HTTP server, ephemeral URL, origin and session checks, account restore, verification, device selection, status, station, profile and command handling. It talks to Yeedi cloud. vault.cjs uses Windows DPAPI. Never log launch URLs, auth material or home data.
- planner.cjs resolves map metadata via getMapInfo_V2, getCachedMapInfo and getPos_V2. It validates getMapSet_V2 room packets and decodes bounded LZMA, Zstandard or JSON. IDs are strings scoped to the active map. A change in mid or room signature invalidates a request. Preserve the server check immediately before room cleaning. The planner orders up to 12 rooms by doorway crossings. The robot controls its own path.
- map-engine.cjs decodes and builds Sweep's own floor model, adapters.cjs supplies sources, map-store.cjs keeps encrypted versions, recorder.cjs follows reported positions during a cleaning, floor.js draws. capabilities.cjs and inspect.cjs write the read-only report. coverage.cjs and study.cjs are simulation only. Label every part measured, inferred or unknown. Read docs/AGENT-HANDOFF.md first.
- A real Cube (firmware 6.2.7) confirms getMapInfo_V2 without an outline and does not answer tile or polygon requests. Do not add waits for them to the map view.
- sensors.cjs limits read-only diagnostics to known fields. Room connections are schematic. Position samples do not prove coverage. No verified wall extraction or firmware modification. Never reset maps automatically.
- index.html, style.css and app.js serve an offline demo with synthetic rooms. Only the loopback server enables live mode. Version 57 adds a bounded room lookup, diagnostic recovery, and manual settings refresh. Test a working status endpoint with unavailable rooms. Whole-floor controls must remain reachable.
- Earlier builds have evidence of a live whole-floor clean and route samples. Version 59 still needs Windows and real-device verification. Verify cold start, saved login after restart, idle, missing maps and dock state before any supervised movement.

## Review handoff for PR #2

Run `node --test map-test.cjs` and `node ui-test.cjs`. The synthetic regressions are mandatory. Stop and Pause can interrupt foreground reads and background monitoring for the selected session. Keep Dock behind verification. An interrupt invalidates pending movement checks. A cloud acknowledgement does not establish that the physical robot has stopped.

The client is pinned to 1.0.0-alpha.26. It performs the Yeedi password conversion internally. The mock in test.cjs exercises the real client conversion with synthetic input and replaces the outbound methods. Keep map-mock.cjs test-only. Next, verify Windows startup and account restoration with the owner, then compare the 23 read-only checks against the device. Never post those private responses.

## Read-only Cube checks

Run npm ci --ignore-scripts, npm test, then npm run inspect-robot. Verify the Read only label before entering account details. Check saved session restoration before trying a single fresh login. Do not retry 0005 or change the advertised version without separate verification. Report only sanitized field sizes and availability. No physical actions, map edits, resets or station tests. Check the affected PC's local results privately. MQTT push-only delivery remains unverified. Never disable TLS validation.

## Read-only floor plan pilot

See [PILOT.md](PILOT.md). Use a separate checkout. Run npm test before npm run inspect-robot. Report only receiver status, count of outlines and whether edits persist. No robot actions, account details or map samples.

## Hosted browser work

Read HOSTING.md. Run node hosted-test.cjs for synthetic tenant and session checks. Do not use personal credentials or launch the desktop controller for these tests. The private demo is synthetic and accepts no credentials.
