# Sweep contributors

Use the same repository for Claude and Codex. Fetch main before starting. Check active pull requests and issues for overlaps. Use a separate branch per change, such as claude/map-decoder or codex/controller. Reference the issue in the PR and give the other contributor a reproducible test case. Preserve concurrent changes.

Use Node 24. Run npm ci --ignore-scripts, npm test and check the mobile and desktop layouts. Report mocked, Windows and physical robot checks separately. Tests must never send live commands. Keep the server on loopback. Never retry a physical action automatically. Recheck the map before sending room IDs.

Only commit generic source and synthetic fixtures. Keep accounts, keys, private links, screenshots, logs, maps, routes, sensor dumps and app binaries out of Git and issue text. Do not publish signing keys or ship a release from an unreviewed branch.
