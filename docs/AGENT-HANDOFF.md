# Handoff for Codex and Claude

## State

- `main` is version 59. PR #5 and PR #6 (Codex) build on it.
- `claude/v59-hardware-mapping` contains both, plus the floor engine. It is a version 61 candidate. **Review it instead of merging #5 and #6 separately**, or merge those first and this one last.
- Nothing here has moved the robot.

## Who reads what

| File | Job |
| --- | --- |
| `map-engine.cjs` | Decodes, builds the model, learns floor, compares. No network, no files. |
| `map-feed.cjs`, `geometry.cjs` | Verified push receiver and its decoder (Codex) |
| `floor-book.cjs`, `studio.*`, `model.cjs` | Read-only pilot: map editor and pairing (Codex) |
| `recorder.cjs` | Follows positions during a cleaning |
| `zone.cjs` | Checks one rectangle and builds its command |
| `push-check.cjs` | Read-only test of the push channel, `npm run inspect-push` |
| `map-store.cjs` | Encrypted versions and the driven-floor record |
| `floor.js` | Draws. Solid is measured, flat color is learned, dashed is incomplete. |
| `capabilities.cjs`, `inspect.cjs` | Read-only survey and report |
| `coverage.cjs`, `study.cjs` | Simulation only |
| `local-link.cjs`, `local-broker.cjs`, `local-server.cjs`, `local-cert.cjs` | Robot on this PC's own server, `server.cjs --local`. Simulated only |

## Facts from the physical robot

- `getMapInfo_V2` answers without `info`. Do not call that "received".
- `getMajorMap`, `getMinorMap`, `getMapSet`, `getMapSubSet` get no answer after five seconds. Keep them out of the waiting path.
- Position, dock, heading, rooms, connections and room settings work.
- The robot may have no room names.

## Rules that must survive

- Label every part measured, learned (inferred) or unknown. A saved map is never live.
- Never close an outline by more than 15 cm. Never close a cut one.
- Reads never delay Stop or Pause. Physical commands are never repeated by themselves.
- Certificate checks stay on. The library's push session turns them off by default, so do not use it as it is.
- Reports hold names, types and sizes. No values from a home.
- Keep local mode free of cloud fallback. The broker restricts request direction. Device identity and Windows recovery are unresolved. See the [review](INDEPENDENCE-REVIEW.md) before considering hardware.

## Open work

1. **Fresh sign-in** with the owner at the keyboard. One attempt.
2. **Push test**: put `ca.pem` next to the app folder and run `npm run inspect-push` while the robot is docked. Repeat it during a cleaning if nothing arrives.
3. **Supervised cleaning** of one room with version 61 installed. Steps below.
4. Two windows with push use one client ID. Decide which one listens.
5. Join the map editor's names with the floor plan. They are stored separately today.
6. `setWashMop` is unverified.
7. Room outlines from the learned floor as real polygons, so that the study can use them.

## Supervised movement test

Only after the owner says so, in the room with the robot, with children, pets and cables out of the way.

1. Confirm battery above 50%, no fault, dock state charging.
2. Start **one room** in Sweep. Watch it. Press **Stop** after ten seconds and confirm by eye that the robot stopped.
3. Start the same room again and let it finish. Keep Sweep open.
4. Compare the learned floor with the real room: size, borders, false patches.
5. Read the trace and the outline status during the drive. Note only whether data arrived.
6. Repeat the room once. Check that the plan grows and does not jump.
7. Under Rooms, choose **Clean an area** and draw about 1.5 by 1.5 m on open floor. Check that the robot goes there and nowhere else.
8. Press **Dock**. Confirm by eye.

Stop the test at any unexpected movement, fault or wrong floor. Use the button on the robot if Stop does not work.
