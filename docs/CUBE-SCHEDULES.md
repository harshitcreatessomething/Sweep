# Cube schedules

The Cube starts by itself at the time on its clock, even with Sweep closed. Signing out, turning off the Sweep feature or pressing Stop during a clean does not remove a future schedule. Check the schedule on the Cube before relying on a change.

The optional panel is in **Clean → Schedules on your Cube**. It uses the owner’s open session. No background runner, saved sign-in or wake service is needed. The feature stays off by default. A separate weekly calendar reminder is available after comparing a route. That reminder never starts the Cube.

A one-time Yeedi schedule with all seven flags zero is shown read-only. It can coexist with a new weekly schedule. Check one-time jobs in the Yeedi app. For split rooms, the page shows both saved names and the schedule targets the entire original room.

## Host contract

1. Keep the switch off by default. Gate both the panel and every operation on `SWEEP_CUBE_SETTINGS === '1'`, the existing remote switch, a verified owner session, its tab binding and the selected Cube. A controller or viewer must never receive schedules. Keep this out of the demo. The container includes both `cube-schedule.cjs` and `web-schedule.js`.
2. Use the existing authenticated `/floor` handler with `op: 'cubeSchedule'`. Validate and strip `op` and `binding`. Accept only the fields below. Serialize schedule changes per Cube. Never put Stop behind a schedule request. Recheck session, selected client, active map, retirement and interrupts immediately before any write.
3. On list, call `read()` for the fixed command and pass the successful response's **data array** to `list(rows, map)`. The host treats a successful empty object as an empty list. A missing response, error or unfamiliar wrapper is unreadable. Do not turn it into an empty list. The host makes one exception for reading only: this Cube reported schedules as supported with nothing set and without a list. An empty object may show an empty list. No data at all shows a list without the Add button, because a failed reading can look the same. After a write neither proves anything, and the page then asks for another reading. Supply the current map as `{mid, revision, rooms: [{id, name}]}` with real room IDs as strings, including `"0"`. The current adapter supplies the active map ID and rooms. The module also accepts a stable revision or geometry digest if available. The page checks for changed Sweep room labels and floor versions before submitting. Use fresh active floor and room records, never a room number taken on trust from the page. Without a reliable map, pass null for a read-only list.
4. Keep the returned version fingerprint private in the current session, bound to that client and Cube. Replace it in the public view with a random one-use review token. Clear it on refresh, sign-out, device or account change. Consume it synchronously before any write attempt, including a rejected attempt. Reject a missing, wrong or used token. Never accept the fingerprint from the browser.
5. Read the schedules, active map and rooms again. Call `build(rows, map, {...change, version: savedFingerprint}, newId)`. For an add, generate `newId` on the server using `newSid(Date.now(), crypto.randomInt(10))`. The builder refuses duplicates and stale versions, including changes in hidden fields. On `STALE`, send no command and return a new list and token with `outcome: 'stale'`. Other validation errors also send nothing.
6. Send the returned `{name, data}` **once**. After any write attempt, even with a lost acknowledgement, read once and call `result(command, reportedRows, map)`. Use undefined if the read failed. Return its public fields with a fresh one-use token when a list exists. The page understands `confirmed`, `different`, `unknown` and `stale` as normal HTTP 200 results. An unknown result offers only another read. Discard replies after session changes. Never automatically resend a schedule change or undo it.

| do | Fields beyond do |
| --- | --- |
| list | None |
| add | version, confirm, time, days, rooms |
| edit | version, confirm, sid, time, days, rooms |
| toggle | version, confirm, sid, enabled |
| delete | version, confirm, sid |

`confirm` must be true. Times are 24-hour `HH:MM` on the Cube. Days are unique integers from Sunday 0 to Saturday 6. Whole home uses `rooms: null`. A room clean has 1 to 12 distinct string IDs in the selected order. Add explicitly turns the schedule on. Edit preserves its switch. Toggle takes a boolean.

The reference protocol has no conditional write against a list version. A different app can still change a schedule between the last read and the write. The preflight rejects detectable changes. Readback shows the actual list or warns if unavailable.

## Page

Mount a dedicated empty element only for an eligible owner. Inject the script into the hosted page once, then create the panel with the existing API function.

```js
const panel = window.SweepSchedule.mount(root, {api, language: () => document.documentElement.lang})
```

Call `panel.refresh()` when the owner opens schedules. Forward language changes to `panel.setLanguage(code)`. Call `panel.reset()` before any session or Cube switch and `panel.destroy()` on teardown. Mounting alone sends nothing. No raw plan, opaque device metadata or account secret belongs in the page.

## Verification

[The Bumper change](https://github.com/marvinformatics/bumper-app/pull/11) at `8b555a2` describes a disabled add, room and time edits, then deletion on a different robot. Its example stores the plan in a string and the weekdays in seven Sunday-first flags. Sweep's installed ecovacs-deebot read command uses type 1. Cube writes, clock behavior and actual unattended starts remain unverified. Keep writes off pending separate authorization and supervised verification.

Run with Node 24 and Python Playwright from the repository root. The browser test uses an intercepted page and an in-memory Cube. The simulated host in `tests/cube-schedule-fake.cjs` demonstrates token consumption and the one-write sequence.

```sh
node --test cube-settings-test.cjs tests/cube-schedule.cjs tests/cube-schedule-flow.cjs
python -B tests/cube_schedule_browser.py
python -B tests/schedule_page_browser.py
```
