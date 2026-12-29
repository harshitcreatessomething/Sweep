# What this Cube can tell Sweep

Checked on 29 December 2026 against one physical Yeedi Cube Pro S1 (black, class `delg6a`, firmware 6.2.7) with `npm run inspect-report`. The robot was idle on its dock. Every request was a read. Nothing moved and no setting changed. Values, names, positions and identifiers are left out here.

**How to read the result column**

| Result | Meaning |
| --- | --- |
| Confirmed working | The robot answered with usable data. |
| Supported, nothing now | The robot answered, but the content was empty or left out. |
| No answer | The cloud reported "ok" without a response, about five seconds after asking. The robot most likely does not know the request. Asked once in this run. Newer reports ask twice. |
| Needs a movement test | The answer can only hold data while the robot drives. |

A missing answer is not a broken sensor. A positive answer is not proof of a physical result.

## Live results

| Area | Confirmed working | Supported, nothing now | No answer |
| --- | --- | --- | --- |
| Status | Battery, charging, job state (both versions), faults, sleep, current and lifetime totals, firmware, network, time zone | | `getWorkState` |
| Map | Map state, relocation state, map list, rooms, no-go lines, no-mop zones | **`getMapInfo_V2`: confirms the map and leaves the outline out** (all four variants) | `getMajorMap`, `getMinorMap`, `getMapSet`, `getMapSubSet`, `getAIMap`, `getMultiMapState` |
| Position | Robot and dock position with heading (both versions) | | `getMapTrace` |
| Settings | Suction, water, mode, passes, cleaning pattern, carpet handling, room preferences, resume, child lock, do-not-disturb, volume | Schedules (none set) | `getCustomAreaMode`, `getSweepMode`, `getTrueDetect`, `getRecognization`, `getBorderSpin`, `getMoveupWarning`, `getSafeProtect`, `getSched`, `getQuickCommand`, `getVoiceAssistantState` |
| Station | Station state, station info, auto-empty, wash interval, drying duration | | `getWashInfo`, `getAirDring` (drying state) |
| Parts | Remaining life of main brush, side brush, filter and mop pad, mop reminder | | `getThreeModuleStatus`, `getDrivingWheel` |

`getMapTrace_V2` answered with nothing while idle. It needs a movement test.

Of Sweep's 23 regular checks, 21 returned fields, the trace was empty while idle and the drying state got no answer.

## Sensors and parts

No request returns raw camera, laser, cliff, bumper, wheel or motion-sensor data. Sweep sees processed results only.

| Item | On the robot | What Sweep can read |
| --- | --- | --- |
| Navigation camera, front laser sensor | Named in the Yeedi Cube manual. The manual does not state the laser type. | Processed position, heading and localization state |
| Edge and anti-drop sensors | Named in the manual | A fault code at most |
| Carpet detection, mop lift | Reported by reviews and a shop listing | The carpet setting, not the detection |
| Main brush, side brush, filter, mop pad | Yes | A usage counter. It is not a wear measurement. |
| Battery | Yes | Charge level, low flag, charging state |
| Station tanks, dust bag, sink | Named in the manual | Station state and fault codes. No water level was seen. |
| Bumper, wheel encoders, gyroscope, accelerometer, ultrasonic sensor, wheel load, motor feedback, brush status, water flow | Not found in any source we could open | Nothing |

The public fault-code list covers all Ecovacs models, so a code in that list does not prove that this robot has the part. The manual we found is for the Yeedi Cube, not specifically the Pro S1.

## Limits that software cannot remove

- Sweep cannot steer wheels, choose lanes or slow the robot down. It can start whole-floor or room jobs. The robot picks its own path.
- An unreadable sensor stays unreadable without firmware changes, which this project does not make.
- All of these reads go through Yeedi cloud.

## Repeat the check

`npm run inspect-report` uses the saved Windows session, sends reads only and writes `sweep-report.json` beside the app folder. It holds names, types and sizes, not values. Read it before sharing it anyway.
