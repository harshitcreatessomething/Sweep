# How Sweep builds a floor plan by itself

No screenshots, no hand-entered coordinates, no invented walls.

## What the robot gives

Tested live on `delg6a`, firmware 6.2.7, idle:

| Source | Live result | Use |
| --- | --- | --- |
| Rooms with center, connections and settings | Works | Room list, room jobs, visiting order |
| Dock and robot position with heading | Works | Markers and the learned floor |
| No-go lines and no-mop zones | Works | Drawn when present |
| Room outlines and walls (`getMapInfo_V2`) | Answered, outline left out | Drawn as soon as they arrive |
| Map tiles, older room polygons | No answer | Decoders are ready and tested with made-up data |
| Cleaning trace | Empty while idle | Needs a movement test |

ha-yeedi reports that Yeedi robots never put the outline into the answer. They push it as a separate `onMapInfo_V2` message after each `getMapInfo_V2` request, now and then, mostly while cleaning. That fits this result. `npm run inspect-push` checks it on this robot. It only listens and reads.

## Three levels, always labeled

1. **Measured**: outlines and walls sent by the robot. Solid lines.
2. **Learned**: floor that the robot's body has covered, from its reported positions. Flat color, no border line, caption "Learned by driving".
3. **Unknown**: listed under "Not reported". Never drawn.

A room outline that the robot cut short stays open and dashed. Its area is not calculated.

## The learned floor

`recorder.cjs` reads the position every three seconds while the robot reports a cleaning. It only reads, runs beside other requests and never delays Stop. It ends when the robot is idle, after five failed reads or after four hours.

`footprint` in `map-engine.cjs` stores visited 10 cm cells with the number of drives. Two positions are joined only when they are at most 20 seconds and 1.5 m apart. `learn` then:

1. Adds the cells beside each visited one, because the robot is about 33 cm wide.
2. Grows each room from its reported center. Narrow passages are filled last, so borders fall on doorways.
3. Leaves floor unassigned when it lies behind a narrow passage and nearer to a room without driven floor of its own.
4. **Corrects itself.** Cells that were seen in fewer than a quarter of a room's drives fade. This removes false floor after the robot was lifted or lost its place. The record keeps them, so they return when seen again.

On the made-up test home, two driven rooms came out at 16.8 of 18 m² and 7.1 of 7.8 m², with the border on the doorway.

**Not proven yet.** No learned floor from the physical robot exists. The first supervised cleaning has to show position accuracy, the real reading rate and whether the split fits a real home.

**Known weak spots**
- Room borders are inferred. An open-plan space has no narrow passage, so its split is a guess.
- Furniture that blocks floor is indistinguishable from a wall.
- Floor that became blocked recently fades only after many drives.
- Straight joins between readings can cut a corner.
- Sweep must be running during the cleaning.

## Outlines by push: security first

The push server `mq-*.ecouser.net:8883` uses a certificate from a private Ecovacs authority. A verified connection from the test PC failed with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. The pinned `ecovacs-deebot` library avoids this by **not verifying the server at all** (`rejectUnauthorized` defaults to `false`). Its login then sends the account token to whoever answers.

Sweep does not use that session. `map-feed.cjs` (PR #6) opens its own connection with verification on and trusts one pinned Ecovacs authority. The certificate file is not in this repository. Without it the receiver stays off. The receiver subscribes to one topic and sends no command. The installed app uses it only when its owner has put `ca.pem` into Sweep's `Controller` folder. It has not been tested with the real server.

A pushed outline goes through the same engine as any other source. If the normal answer has no outline, the pushed one for the same floor completes the plan.

## Data formats

Facts from public documentation, implemented independently:

- `info`: base64, then LZMA with a 9-byte header or Zstandard, then a JSON **list of sections** `[["1", "id;x,y,kind;…"], ["2", "id;x,y;…"]]`. Section 2 holds room outlines, section 1 walls, where kind `3-1-0` marks a gap.
- Tiles: 8 by 8 pieces of 100 by 100 cells, 50 mm each, stored column by column from the bottom left.
- Trace: 5-byte records with x and y in centimeters and a jump flag.

Sweep has its own LZMA reader. The `lzma` package turns tiles and traces into text, which damages them, and reads past the end of a cut-off packet.

## Ideas reviewed

Nav2, Fields2Cover and the IPA coverage planners expect direct wheel control or a complete sensor map, so they cannot drive this robot. Only general ideas are used: grids, room splitting by passage width and visiting order. OpenCV for JavaScript would add about 15 MB for steps that take a few lines here. Valetudo does not list any Ecovacs or Yeedi model.
