# Test results

29 December 2026, branch `claude/v59-hardware-mapping`, Sweep 61 candidate. Live, Windows and made-up results are kept apart. A simulated result is never listed as a live one.

## 1. Physical robot, read only

Windows PC, Node 24.22, Yeedi Cube Pro S1 `delg6a`, firmware 6.2.7, idle on the dock. Tool: `inspect.cjs`. About 120 reads, no command, no movement, no setting changed. Battery, job state and dock state were the same before and after.

| Check | Result |
| --- | --- |
| Installed Sweep | Version 59, all files intact |
| Saved sign-in restored | Pass. The session file did not change. |
| Battery and status | Pass |
| 23 regular checks | 21 with data. Trace empty while idle. Drying state: no answer. |
| Rooms, centers, connections, room settings | Pass. The robot sent no room names. |
| Remaining part life | Pass, four parts |
| Current settings | Pass, five settings |
| Check map data | Map confirmed, **outline left out**. Tiles and older polygons: no answer. |
| Automatic outlines | **Not available through normal requests** |
| Push server, verified connection | Refused by the PC: `UNABLE_TO_VERIFY_LEAF_SIGNATURE` (private authority, no pinned certificate used) |

The report ran on an earlier build of this branch. The changes made because of it (learned floor, push join, faster loading) are **not yet tested on the robot**.

## 2. Not tested

- Fresh sign-in. The owner has to type the password. It may end the saved session, and error 0005 must not be retried.
- Pushed outlines with the pinned certificate.
- The learned floor, the position recorder and the trace. They need a supervised cleaning.
- Cleaning one area. The command is known from other Yeedi models only.
- Installing version 61 on Windows, and phone pairing.
- Any movement, station action or setting change.

## 3. Made-up robot

Node 24 on Linux.

| Suite | Result |
| --- | --- |
| Rooms, planner and controller (`map-test`) | 37 of 37 |
| Push feed (`push-test`) | 8 of 8 |
| Map editor (`studio-test`) | 5 of 5 |
| Area cleaning and push check (`zone-test`) | 9 of 9 |
| Floor engine, storage, recorder, survey, study (`floor-test`) | 41 of 41 |
| Coverage simulation (`coverage-test`) | 18 of 18 |
| Planner, sensors, cloud, recovery, interface, loopback | Pass |
| `npm audit` | 0 known vulnerabilities |
| Offline package | Builds, installs, refuses changed files, restores the previous version, then the original package |
| Chrome at 320, 390 and 1280 px | Floor plan, learned floor, cut outline, cleaning, zoom, drag, wheel, fit: no sideways scrolling, no script errors |

**Do the tests notice broken code?** 116 guards were removed or changed one at a time in the map, storage, recorder, survey, push, area and server code. 114 were caught. The other two are second safety nets behind a check that already stops the same case. The first round had missed 31 of 72, so nine tests were added.

## 4. Review of PR #5 and PR #6

| Finding | PR | Here |
| --- | --- | --- |
| Outlines were read as a keyed object. The documented form is a list of sections, so nothing was ever drawn. The tests used the same wrong form. | #5 | Fixed. PR #6 fixed it as well. |
| One incomplete room hid the whole plan | #5 | Each room is judged on its own |
| A ring counts as closed only if its last point equals its first. Documented rings end one 5 cm step earlier, so **no room closes and the editor stays empty** | #6 | At most 15 cm is joined, never in a cut text |
| Driving home was shown as cleaning | #5 | Fixed |
| A request that the robot ignores was shown as unavailable | #5 | Shown as not supported |
| The heading was read from a field that the robot does not send | main | Fixed. Heading confirmed live. |
| `setWashMop` is not in the pinned library | main | Not changed, not tested |
| Two Sweep windows with push use the same client ID and would disconnect each other | #6 | Open |

PR #6 keeps certificate checks on, pins one authority, subscribes to one topic and sends nothing. That is the right design. I could not check where its fingerprint comes from.

## 5. Improvement cycles

60 cycles, each with a finding, a change and a check. Repeated runs are not counted.

| # | Found | Changed | Checked by |
| --- | --- | --- | --- |
| 1 | Outline form read wrongly | List-of-sections reader | Documented example |
| 2 | One bad room hid all rooms | Quality per room | Cut-outline test |
| 3 | Cut ring would be closed | Open, dashed, no area | Drawing test |
| 4 | Tests used an invented form | Made-up home in the documented form | Both decoders |
| 5 | `lzma` package damages tiles | Own bounded reader | 120 round trips against the reference encoder |
| 6 | The package reads past a cut packet | Stops at the end of the input | Every cut length |
| 7 | A small packet could unpack without limit | 2 MB limit | Oversized packet |
| 8 | Tile order unclear | Column order, y up | Off-diagonal tile |
| 9 | Doorways not located | Found from wall gaps, marked inferred | Known door |
| 10 | Any wall gap became a door | 0.4 to 3 m only | Three widths |
| 11 | Parts of another floor could mix in | Floor ID checked per part | Changed ID |
| 12 | Wrong heading field | `a` | Live |
| 13 | Driving home shown as cleaning | Own state | State test |
| 14 | Ignored request looked like an outage | "Not supported" | Silent-request test |
| 15 | Far-off position drawn on the map | Dropped | Position 60 m away |
| 16 | Maps were lost on restart | Encrypted history | Reopen test |
| 17 | Unchanged maps piled up | Fingerprint | Version count |
| 18 | History could grow forever | 12 versions, 600 KB | Size test |
| 19 | A damaged file blocked saving | Set aside, new file | Damage test |
| 20 | Read-only session called its map saved | Honest label | Empty folder test |
| 21 | Outline missing for a day emptied the map | Older outline with its own date | Reuse test |
| 22 | A moved room could get its old outline | Center compared | Moved-room test |
| 23 | Changes were invisible | Comparison in the app | Seven kinds of change |
| 24 | Screenshot still needed | Feature removed | Interface test |
| 25 | No view without a connection | View saved map | Offline test |
| 26 | Fixed small drawing | Vector plan with zoom and drag | Chrome |
| 27 | Dragging could select a room | Press that moves is not a tap | Chrome |
| 28 | Details button covered the map | Moved to the toolbar | Screenshots |
| 29 | Caption cut on phones | Shorter text | 320 px |
| 30 | Room names became numbers | Better width estimate | Screenshot |
| 31 | Robot and dock marks overlapped | One mark on the dock | Drawing test |
| 32 | Running job showed "Room 2" | Name updates after loading | Chrome |
| 33 | Long calculation could delay Stop | Own thread | Responsiveness test |
| 34 | Study could use an incomplete room | Refused | Cut-outline test |
| 35 | Report could leak values | Names, types and sizes only | Leak test |
| 36 | New files missing from the package | Added, with a check | Package test |
| 37 | **Live:** answer without an outline counted as working | "Supported, nothing now" | Survey test |
| 38 | **Live:** ignored requests took 10 of 13 seconds | Asked in the background, once an hour | Request count |
| 39 | **Live:** one lost message would mean "unsupported" | Asked twice | Survey test |
| 40 | **Live:** no outline, so no plan | Floor learned from positions | Two rooms within 10% |
| 41 | An unvisited hall took floor through a wall | A room needs driven floor of its own | Printed grid |
| 42 | The kitchen grew through its door | Narrow places filled last | Border on the doorway |
| 43 | Furniture on a room center lost the room | Floor on three sides is enough | Table test |
| 44 | Unvisited rooms punched holes into others | Only behind a narrow place | Chrome |
| 45 | "Reused outline" shown without one | Checked first | Reuse test |
| 46 | Selected learned room painted solid | Own style | Chrome |
| 47 | Connecting during a cleaning showed no map | Loads at once | Chrome |
| 48 | False floor would stay forever | Fades, returns if seen again | Self-correction test |
| 49 | Saved batches left gaps | Last point carried over | Batch test |
| 50 | 31 guards had no test | Nine tests | Second round |
| 51 | **PR #6:** no ring closes | Joins the last 5 cm step | Both decoders |
| 52 | Own ring rule too generous for corner-only outlines | 15 cm limit | Corner test |
| 53 | A cut text can lose digits of its last number | Last point dropped | Cut-text test |
| 54 | Two separate map paths | Pushed outline feeds the floor plan | Push-to-plan test |
| 55 | The documents said that nothing can steer the robot | Corrected, with evidence for each way | Library and two projects |
| 56 | No control finer than a room | Draw one rectangle and clean it | Chrome at three sizes, exact corners |
| 57 | An area could lie off the map | Must cover known floor | Refusal tests |
| 58 | No way to test the push channel alone | `npm run inspect-push` | Made-up server |
| 59 | Pushed outlines worked in the pilot only | The installed app waits for them and saves them | Reopen test |
| 60 | Four rooms could be read as a rectangle, and other messages as outlines | Two tests for those guards | Broken on purpose |
