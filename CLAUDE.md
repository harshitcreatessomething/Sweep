Read AGENTS.md first. The working baseline is the existing Sweep controller, originally recovered from a version 56 Windows bundle. Do not scaffold over it.

## Shared engineering handoff

Target Yeedi Cube Pro S1, black variant. Model classes delg6a and 6r6dbt are accepted. The library dynamically identifies delg6a, so confirm the class before extending compatibility. No Home Assistant required. Keep private Windows installs distinct from the static demo.

- Node 24, ecovacs-deebot and lzma pinned in package-lock.json. Run npm ci --ignore-scripts then npm test. No account required. Never use a real device in automated tests.
- server.cjs owns the loopback-only HTTP server, ephemeral URL, origin and session checks, account restore, verification, device selection, status, station, profile and command handling. It talks to Yeedi cloud. vault.cjs uses Windows DPAPI. Never log launch URLs, auth material or home data.
- planner.cjs resolves map metadata via getMapInfo_V2, getCachedMapInfo and getPos_V2. It validates getMapSet_V2 room packets and decodes LZMA or JSON. IDs are strings scoped to the active map. A change in mid or room signature invalidates a request. Preserve the server check immediately before room cleaning. The planner orders up to 12 rooms by doorway crossings. The robot controls its own path.
- sensors.cjs limits read-only diagnostics to known fields. Room connections are schematic. Position samples do not prove coverage. No verified wall extraction or firmware modification. Never reset maps automatically.
- index.html, style.css and app.js serve an offline demo with synthetic rooms. Only the loopback server enables live mode. Version 57 adds a bounded room lookup, diagnostic recovery, and manual settings refresh. Test a working status endpoint with unavailable rooms. Whole-floor controls must remain reachable.
- Earlier builds have evidence of a live whole-floor clean and route samples. Version 57 still needs Windows and real-device verification. Verify cold start, saved login after restart, idle, missing maps and dock state before any supervised movement.

## Suggested Claude work

Branch from the latest controller commit into claude/map-tests. Add synthetic tests in a separate file for incomplete and duplicate packets, stale room IDs, changing floors, missing map with working basic commands, and unknown sensor states. Review the planner against brute force for small connected maps. Report defects and reproduction steps in a PR. Coordinate before editing the UI, supervisor or installer, which Codex is working on. Use synthetic examples only.
