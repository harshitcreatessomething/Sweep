# What owners dislike about the stock app, and what Sweep does about it

Public store and press reviews read on 31 December 2026. Counts are separate reviews or articles seen, so they are approximate. Many reviews are about other Yeedi models or are several years old. Reddit and Amazon were not covered.

| Complaint | Seen | Sweep today | Being built |
|---|---|---|---|
| Rooms missed, or an open home shown as one room | about 14 | Names, one divide per room, coverage map | Up to 6 named areas per room (`claude/areas`) |
| Offline and time-out errors with no reason | about 8 | Shows the age of a reading, never resends | Connection doctor (`claude/doctor`) |
| Updates break or remove things | about 8 | Tests on Windows, Safari's engine and the iOS build before a release | One tested candidate per release |
| Maps, rooms or schedules lost | about 7 | Encrypted backups, export, merge between devices | |
| Crashes, freezes, ignored commands | about 6 | Says when the Cube did not confirm | |
| Only one map (mostly 2021 to 2023) | 6 | Floors kept separately | |
| Robot position wrong or lost | 3 | Reported position with its age | 3D view, replay (`claude/view3d`, `claude/replay`) |
| Sign-in trouble | 3 | Saved session, code step | Connection doctor |
| Second phone signs out the first | 1 | Invited guests | Household roles (`codex/household`) |
| No history per run | 1 | Up to 30 runs per floor | Replay and week summary |
| Wrong room cleaned | 1 | Warns when the Cube reports other rooms | |
| Advertising at launch | 1 | None | |

Owners like the quick setup, simple layout, room cleaning, no-go zones, per-room settings, schedules, Do Not Disturb, station controls, wear tracking and voice control. Sweep must not be worse at these.

## Where Sweep stands against the stock app

"Built" means tested with a simulated Cube only. Everything marked with a switch is off until the owner has tried it beside the Cube.

| Stock app | Sweep | Switch |
|---|---|---|
| Schedules that run by themselves | Built. The Cube keeps them and starts by itself, so Sweep may sleep and stores no sign-in | `SWEEP_CUBE_SETTINGS` |
| No-go and no-mop zones: add, move, delete | Built: draw, move, delete, with a check that no zone closes in the dock. The older command it needs may not work on this Cube | `SWEEP_CUBE_SETTINGS` |
| Do Not Disturb, child lock, volume, resume after charging, more suction on carpet | Built | `SWEEP_CUBE_SETTINGS` |
| Auto-empty, mop wash interval, drying time, wash, dry and empty now | Built | `SWEEP_CUBE_SETTINGS` |
| Find the robot, reset a part counter | Built | `SWEEP_CUBE_SETTINGS` |
| Firmware | Version, newer version offered, switch for automatic updates. No "install now": no documented command | `SWEEP_CUBE_SETTINGS` |
| Cleaning log of the last runs | Built, read only, joined with Sweep's own history and replay | None |
| Notices when the app is closed | Built for browsers and the iPhone Home Screen app | `SWEEP_NOTICES` |
| Siri | Built in the iPhone app | None |
| Alexa and Google Assistant | Missing. Needs a skill and account linking that both companies have to approve | |
| Rename, merge or split rooms in the Cube's own map | Missing on purpose. A wrong write can damage the map. Sweep keeps its own names and up to 6 areas per room | |
| Choose between saved floors, voice language | Missing. No confirmed command for this model | |
| Pairing and Wi-Fi setup, new account | Needs the Yeedi app | |

Only in Sweep: 3D home, replay of a cleaning, "Not seen here", up to 6 areas per room, room order by doorways, time estimates, connection doctor with a reason, export and encrypted backup, access for guests that ends by itself, deletion of all data.

Main sources: the App Store pages of `id1509407909` in eight countries, Google Play `com.yeedi.app`, Best Buy, TechRadar, Top Ten Reviews, 9to5Google, Trusted Reviews and The Ambient.
