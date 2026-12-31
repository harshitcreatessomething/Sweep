# Sweep for iPhone and iPad

Open Sweep.swiftpm in Xcode on a Mac with the iOS 17 SDK or newer. Select a development team and your own bundle identifier for a device build. No signing files are included.

The companion requires the hosted Sweep revision in this branch on sweep.harshitpatel.me. With older servers the existing website remains visible. Sign in only on the hosted page. The native map opens once the page sends a display frame. Open controls returns to that same page. The native layer does not send robot actions.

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
