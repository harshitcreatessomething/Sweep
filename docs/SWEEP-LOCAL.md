# Sweep Local · read-only compatibility lab

The black Cube is a **candidate**. There is no verified offline connection for this hardware in Sweep. A catalog match, accepted subscription or cached map alone cannot establish compatibility.

## Findings from source

| Bumper snapshot | Product data | Evidence |
| --- | --- | --- |
| [Original](https://github.com/bmartin5692/bumper/tree/df36bdd29d7293e5f3b2c9a08ef14434526dba59) | No matching class found | Older implementation |
| [DeebotUniverse](https://github.com/DeebotUniverse/bumper/tree/9d24c3f71f303ac679c87f7addbafd3bb33e022b) | Both Cube classes | Matching attribute topic format |
| [MVladislav](https://github.com/MVladislav/bumper/tree/2d5c174d6c0d2179212896370de3afaf8dcb6f8d) | Both Cube classes | Matching attribute topic format. No black Cube in the reported working list |

The [product catalog](https://github.com/MVladislav/bumper/blob/2d5c174d6c0d2179212896370de3afaf8dcb6f8d/bumper/web/static_api/productIotMap.json#L2829-L2844) lists delg6a as CC_BLACK_INT with the same UI logic as 6r6dbt. The [compatibility table](https://github.com/MVladislav/bumper/blob/2d5c174d6c0d2179212896370de3afaf8dcb6f8d/docs/reference/models.md) is separate. The [MQTT helper](https://github.com/MVladislav/bumper/blob/2d5c174d6c0d2179212896370de3afaf8dcb6f8d/bumper/mqtt/helper_bot.py#L500-L533) listens for attribute messages and processes selected stats. Generic subscription does not guarantee map handling. Sweep has its own decoder.

## Windows test for Claude

Work in a fresh temporary directory in PowerShell. Use Node 24. Stop on any failed command or revision mismatch. No account or robot is required. Do not run Bumper code, the live listener, the main app or any Yeedi tools.

~~~powershell
$ErrorActionPreference = 'Stop'
$work = Join-Path ([IO.Path]::GetTempPath()) ("SweepLab-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
Set-Location $work
git clone --single-branch --branch codex/local-compat https://github.com/harshitcreatessomething/Sweep.git Sweep
if ($LASTEXITCODE) { throw 'Sweep checkout failed' }
git clone --no-checkout https://github.com/MVladislav/bumper.git Bumper
if ($LASTEXITCODE) { throw 'Bumper checkout failed' }
$rev = '2d5c174d6c0d2179212896370de3afaf8dcb6f8d'
git -C Bumper checkout --detach $rev
if ($LASTEXITCODE -or (git -C Bumper rev-parse HEAD) -ne $rev) { throw 'Unexpected Bumper revision' }
Set-Location Sweep
if ((node -p "process.versions.node.split('.')[0]") -ne '24') { throw 'Use Node 24' }
npm.cmd ci --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Install failed' }
npm.cmd run local:test
if ($LASTEXITCODE) { throw 'Synthetic test failed' }
node local-check.cjs ../Bumper
if ($LASTEXITCODE) { throw 'Source check failed' }
~~~

The test broker is a memory stream. No TCP listener, DNS changes, pairing, app login, device polling or hardware writes. Git and npm need internet for fetching source and dependencies. Report the check results and whether a local deployment already exists. Do not upload configuration, account, map or device details.

## Optional passive observation for an existing installation

Separate from the Windows test. Use only an already authorized, independently configured, direct local broker with the Cube already connected. Verify cloud forwarding, automatic time writes, schedules and other automation are off before observation. Bumper's [settings](https://github.com/MVladislav/bumper/blob/2d5c174d6c0d2179212896370de3afaf8dcb6f8d/docs/configuration/environment.md) include BUMPER_PROXY_WEB, BUMPER_PROXY_MQTT and SYNC_TIMEZONE. Source defaults do not verify runtime settings. Do not reconfigure a robot for this test.

The standalone local-listen.cjs accepts process-only SWEEP_LOCAL_ variables with suffixes USER and PASSWORD for a dedicated subscribe-only broker account, CA for a public CA file, NAME for the broker certificate name, DID and RESOURCE for one device and APPROVED set to readonly-no-forwarding. Never supply Yeedi credentials. The endpoint is fixed to loopback on TLS port 8883 with certificate checks. Only run if those prerequisites already exist. No automatic reconnection. No debug logging. Stop on certificate or authorization errors.

The 90-second observation prints only category names. It rejects retained, duplicate, stale, untimestamped or unexpected messages. The 24 exact subscriptions are hypotheses derived from Sweep's checks and known outline topic. Missing pushes while docked are inconclusive. The tool does not write or replace saved maps, issue robot requests, or prove offline operation. No evidence yet for raw sensor streams.

**Hardware acceptance** requires fresh device-originated data from the correct Cube with both broker and robot already isolated from vendor services and no relay or simulators. Confirm independent robot connection in the authorized local dashboard and timestamped battery or dock data. Report separately whether outlines arrived. Do not start a job to obtain them. If no approved local connection exists, report hardware untested.

## Sweep Local dashboard

With Node 24 and dependencies installed, use `npm run local:demo` to preview synthetic data without a broker. Stop with Ctrl+C. For real data, only after checking the passive observation prerequisites above, use `npm run local:dashboard` with the same process variables as local-listen.cjs. Open the complete private link in the terminal on this PC. Do not share the link. No Yeedi sign-in is used.

The local browser checks Sweep every two seconds. Sweep subscribes to 24 exact candidate attributes on the loopback TLS broker and never publishes. The dashboard has no action endpoints. Data stays in memory until exit. Unlike the 90-second diagnostic, the dashboard listens until stopped or disconnected. After disconnect, check the broker and restart the dashboard. The hosted pilot is separate and does not receive these readings.

**Bumper connected** means subscriptions succeeded. Fresh reports require an accepted timestamp less than a minute old. **Received** includes older readings with age labels. **Waiting** means no accepted report this session. Some devices may send only when a value changes. The subscription names are candidates, not a claim that the Cube pushes all of them.

The map uses locally pushed outlines and position samples. Numbers are robot room IDs. A circle marks the robot and a square marks the dock. Gray indicates an older robot position. Drag after zooming and choose Fit to recenter. Open boundaries stay open. Position overlays require a matching floor ID. When outlines are unavailable, the view can still show recent positions. If the robot stays silent, leave it stationary and report the missing messages. No screenshot, saved cloud map, or movement is needed for the demo.
