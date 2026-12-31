# Supervised visit decision for c67ab20

**No. Keep the release and physical visit on hold.** Tested `c67ab20ed3a7e0a484a7c84e76ca6b9f654dbb57` with fake transports, isolated loopback servers and intercepted Chromium requests. The review branch contains tests and notes. Apply only this follow-up's test diff to the candidate for the results below. Its application code stays unchanged.

## 1. A receiver swap can send a stale room selection to a different floor

**Block room runs.** Phone A sees Den on floor 7. A Stop gets no reply. Phone B signs into the same account after the simulated floor changes to floor 8, where that room number belongs to Studio. The old receiver closes and the replacement is live. Both clients independently produce the same floor revision, coverage revision and graph version (3, 3, 2).

Phone A's normal incremental read returns `same: true` and no new catalog. A new comparison with the old displayed room is accepted. I replayed those exact responses in a 390 px Chromium page. The review still said **Den** and enabled Start after consent. In the separate hosted test, confirming the newly issued plan sent one room command to the fake transport for the number now belonging to **Studio**. This did not require replaying an old plan.

At `hosted.cjs:711–720,782–801,939–950`, make replacement invalidate the previous map view for every peer. Bind incremental reads, selections, tickets and plans to a receiver generation as well as the floor. Force fresh outlines and catalog, then require reselection before comparison. Reject stale targeting server-side even if the numbers match. Check `travel.cjs:68,198` and `web-login.html:1096–1123,2386–2405`.

## 2. A successful new sign-in can still leave Stop on the expired connection

**Block movement.** On the ordinary failure path the new connection works. Three variants still fail.

- After a failed Stop, hold another control open on the expired client while a fresh owner selects the same Cube. Let the old request finish. A new explicit Stop from the second phone returns 400. The simulated Cube keeps cleaning.
- Hold the old client's minute poll instead. The fresh connection is again discarded, with the same outcome.
- Let authorization expire during Start's status preflight. No Start was dispatched. Simulate the Cube cleaning independently. A second owner sees the old Idle reading despite a successful selection against the cleaning Cube. Stop returns 400.

`hosted.cjs:716–720` discards the replacement when busy or pending. `remote.cjs:59–62,79–83` sets the failed flag around writes only. Preserve a verified same-account, same-Cube replacement until safe to adopt, recheck its session, and treat failed preflight status as stale. Keep the shared command gate, reject competing starts and never replay a physical action.

**Passed controls.** An in-flight Start was neither lost nor duplicated. The uncertain Start guard held through 24.9 seconds across a successful swap. A different account on the same physical Cube kept a separate receiver and could not take over the owner's connection, see its edits or read the visit. The 8.3-second status change supplied a qualifying reading by the simulated ten-second poll.

## 3. The immediate refresh can chain and leave no visible way to stop

A clean recovery returned Stop right away. With repeated 401s, fast recovery ended after two session requests before the next poll. At 4.1 seconds per successful session restore the same initiating read caused **five** session requests before the fixture cut it off. The clock advanced only during pending recovery. No control was sent. This demonstrates a chain without a per-incident bound, not an infinite CPU loop.

After a 401, successful session restore and selection, a second 401, 503 or dropped read left both Stop buttons unavailable and the physical fallback inside a hidden account panel. At `web-login.html:2326–2343,2380–2389,2423–2426,2443–2467`, allow one catch-up read per incident. On failure, surface a persistent fallback outside the replaced panels, keep the error visible and return to bounded polling. Never retry a command.

## Other visit constraints

- At this exact commit, `docs/FIRST-RUN-TOGETHER.md` still has the earlier owner steps. Only lines 50, 52 and 53 changed from 545ee72. Before movement verify the physical stop method and child lock, compare the intended floor and exclusions while stationary and end the test on uncertainty. Do not carry a Cube that could still move. Route requires **Start and finish**. After a verified Stop and fresh Idle, leave Route for **Clean** to enable Dock. Defer recurring schedules and zone edits. If separately authorized in future, reconcile schedules even after uncertain writes and confirm charging before zone edits.
- Keep copies private. The original privacy cases now pass. In a new synthetic schedule extension, numeric values under `rooms[].code` and `info.router` survive in both the read and write summaries. Match fields by command and path. This is a format risk. No real credentials or household information were involved.
- The known overlap between two active hosts remains excluded from the visit. The new failures occur on one host and do not depend on an overlapping deploy.

## Reproduce

Node 24 and Chromium 143 on Linux. The original candidate passed all 860 counted Node tests with outbound sockets blocked and the legacy TLS probe faked offline, plus all seven previous visit browser cases. The Route walkthrough reproduced the missing steps at 320, 390, 820 and 1366 px.

Run the following from a copy of the candidate with this follow-up's test changes. The two existing Node files only gain appended tests. Preserve the candidate's existing overlap exclusion. The failing assertions express the desired behavior.

```sh
node --test tests/final-visit-host.cjs tests/final-visit-record.cjs tests/final-swap-map.cjs
python -B tests/final_recovery_browser.py
```

The focused Node run had 32 passes and 5 failures out of 37. The browser run had 2 passing cases and 4 failing cases across 3 test methods. No hardware, live service, Windows helper, deployment or merge was used.
