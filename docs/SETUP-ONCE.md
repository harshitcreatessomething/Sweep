# Can the Cube use Sweep after one Wi-Fi setup?

31 December 2026 · [Sweep Cloud plan, gate 2](https://github.com/harshitcreatessomething/Sweep/blob/4b35e92daf59fbfcdda97658143099d34fd81a90/docs/SWEEP-CLOUD.md)

**Unknown for the owner's Cube Pro S1 (delg6a, 6.2.7). Keep the working setup.**
I found no public evidence that this firmware accepts **or rules out** our own
server name in `lb`. The best precedent is a different robot using a private
address for discovery. A server that answers discovery can differ from the
server that carries commands. Neither role is established for this Cube.

> **Shown for the Cube YDAX11** · SPOT + HOME together for **2 seconds** enters network setup. Release at 2 seconds even if silent. **5 seconds restores defaults and deletes all robot usage data.** Never wait with the buttons down for a late tone. [Manual, p. 17](https://m.media-amazon.com/images/I/C1Vtk6oWv6L.pdf#page=17)

**Evidence labels.** *Shown for the Cube* means the
[North American Cube manual, model YDAX11, p. 32](https://m.media-amazon.com/images/I/C1Vtk6oWv6L.pdf#page=32).
*Shown for another model* identifies a public report and its limits.
*Unknown* includes proposed safeguards and everything still to prove on the
owner's exact variant. Confirm the label, matching guide and app prompts
before relying on a button instruction. If any differ, stop.

## Owner's plan

### Unknown — before any change

Leave the Cube paired. No button press, password or PC change is needed for
the simulation. The separate read-only hotspot test belongs to gate 1.
A successful drive through Yeedi says nothing about setup without Yeedi.

For a future supervised trial, first check access to the original account,
the app, the robot QR code and the original Wi-Fi. Keep the dock in place.
Privately record maps, room names, no-go and no-mop boundaries, schedules
and settings. Check for a usable map backup. A screenshot is only a reference.
Keep passwords, QR codes and home data out of Sweep logs, chat and Git.
Do not unpair, delete a map, update firmware or reset to troubleshoot.

| Evidence | What could change |
| --- | --- |
| Shown for the Cube | The manual warns of usage-data loss on restoring defaults. Its [backup map guidance, p. 30](https://m.media-amazon.com/images/I/C1Vtk6oWv6L.pdf#page=30) concerns docking trouble. |
| Unknown | Ordinary reconfiguration could leave the Cube offline or change its saved Wi-Fi, server, identity or account link. The old profile may be gone even after a failed attempt. |
| Unknown | Maps, boundaries, room IDs, schedules, preferences, history and sharing could disappear or become inaccessible. Existing schedules could also keep running. Do not rely on absent app data to mean a schedule stopped. |
| Unknown | Yeedi remote access, updates, voice integrations and cloud history may stop working. Returning to the app may need a working Yeedi service and may leave data missing. |

### Unknown — proposed one-time move to Sweep, blocked

Wait for the earlier gates, a verified setup method, a recovery rehearsal
and separate owner approval. Stay beside an idle, docked Cube with no job due.
Keep control disabled. Use a local setup screen only if it can verify the
selected robot and protect the Wi-Fi password. No such screen ships here.

1. **Shown for the Cube.** If the exact guide agrees, use **SPOT + HOME together for 2 seconds, release immediately. At 5 seconds it restores defaults and deletes usage data.** If there is no prompt, stop.
2. **Unknown.** The proposed local sender would pass the chosen network and Sweep's own server name once. The Wi-Fi password belongs only on the local setup path. Never send it to the internet server. Do not send another model's packet to the Cube.
3. **Unknown.** Check a fresh, authenticated read for that Cube. Require it to reconnect on its own after a supervised restart without a PC, hotspot, router changes or Yeedi services. Check fresh dock, battery and map information again. A setup acknowledgement alone proves none of this. Movement belongs to a separate gate.
4. **Unknown.** If interrupted, treat delivery as uncertain. Check which service actually has the Cube before deciding on another attempt. Never resend automatically. If the result is unclear, use the recovery plan below.

### Way back to the Yeedi app

> **Shown for the Cube** · **SPOT + HOME for 2 seconds only. Release even if silent. 5 seconds restores defaults and deletes usage data.** This warning applies on every attempt, including recovery.

1. **Unknown.** Keep the Cube idle and disable the Sweep writer, pending work and enrollment. Verify that old sessions cannot issue commands. Restore any separate test network changes. Windows cleanup cannot restore the Cube's profile. Use the original account and network. If the app already shows fresh status for the same Cube, skip to step 5.
2. **Shown for the Cube.** The normal [app setup, pp. 14–15](https://m.media-amazon.com/images/I/C1Vtk6oWv6L.pdf#page=15) starts with the robot on, Bluetooth and Wi-Fi on the phone, and a signed-in Yeedi app. Choose a visible network with 2.4 GHz available. A mixed network is supported. [Troubleshooting, p. 27](https://m.media-amazon.com/images/I/C1Vtk6oWv6L.pdf#page=27) lists IPv4, 802.11b/g/n, WPA/WPA2 and no VPN or proxy.
3. **Shown for the Cube.** Scan the robot QR code within the app. If prompted and the matching guide agrees, press **SPOT + HOME together for 2 seconds, then release. 5 seconds restores defaults and deletes usage data.** Listen for the setup tone. If absent, stop. Confirm the device and Wi-Fi, enter the password in the app and wait for its result. The manual offers alternate app methods if setup fails. Avoid any option requiring removal or a reset.
4. **Shown for the Cube.** Slow flashing white on the Wi-Fi indicator means waiting or disconnected, rapid flashing means joining, and steady white means joined to Wi-Fi. The light alone cannot confirm app access.
5. **Unknown.** The manual describes ordinary setup. It does not guarantee that it overwrites a custom server or restores an account link. Verify a fresh reading for the same device in the original account and that Sweep is inactive. Check maps, restrictions and schedules before allowing jobs. If the app is unavailable, status is stale, a different device appears or you cannot confirm Sweep is disabled, label it **Recovery pending**. Keep commands disabled and seek model-specific support. Never assume loss of connection stopped a job.

## What the public records establish

| Evidence | Source and observation | Limit |
| --- | --- | --- |
| Shown for the Cube | [Cube manual §§2.3–2.5 and troubleshooting](https://manuals.plus/yeedi/cube-robot-vacuum-and-mop-manual) describes QR, Bluetooth, Wi-Fi and app prompts. | It gives no server field, protocol or user-selectable server. Enabling Bluetooth does not identify which radio carries the credentials. |
| Shown for another model | [Deebot T10 1.7.2, captured app request](https://httpscolonforwardslashforwardslashwwwdotzoltanbalazsdotcom.com/2025/07/09/CVE-2025-44251.html) shows HTTP POST to `/rcp.do` on port 8888. `td` selects `SetApConfig`, `s` is the SSID, `p` the Wi-Fi password, `lb` a vendor hostname. Other fields are `u`, `sc`, `sck2` and `i`. The last contains region information. | Which fields are required remains unknown. No custom name was demonstrated. The report flags cleartext exposure. Do not use that transport with a real password. |
| Shown for another model | [eco-sunshine, OZMO 930 protocol notes](https://github.com/Dahrkael/eco-sunshine/blob/main/docs/protocol.md) distinguish boot-time discovery (`FindBest`, `EcoMsgNew`) from the later XMPP session. They cite the HTTP setup route under “Intel imported from external repos”. | The setup note is secondary. The captured boot sequence starts with a vendor name. |
| Shown for another model | [OZMO 930 project, Technical Overview](https://github.com/kushagharahi/ecovacs-privacy-control#technical-overview) reports a private **IP** in `lb`, setup over TCP 9876, discovery over HTTP 8007 and then XMPP over TLS 5223. | This differs from the HTTP setup note. It does not show that a Cube will accept a DNS name, speak MQTT directly to it or use Sweep's ports. |
| Shown for another model | [X1 Omni, MQTT and setup notes](https://github.com/itsjfx/ecovacs-hacking/blob/master/x1_omni.md#mqtt) describe a stored `lb`, an internal `todo` form of `SetApConfig`, and a provisioning-time MQTT endpoint on 443. | The override described uses a modified environment. Internal fields do not establish a stock Cube interface. |
| Shown for another model | [Yeedi vac max 1.2.9 field report](https://github.com/ciscouf-ops/ha-yeedi/pull/10) describes a working private broker with RSA 2048 and port 443. | The robot still addressed a vendor name. The test used local redirection. Changing Home Assistant's server does not provision the robot. |
| Shown for another model | [NEO 2.0, 10.0.6](https://github.com/bmartin5692/bumper/issues/160) reports a self-signed certificate rejected before MQTT. [Bumper's model table](https://github.com/MVladislav/bumper/blob/2d5c174d6c0d2179212896370de3afaf8dcb6f8d/docs/reference/models.md) puts T10 Plus 1.7.2 and 1.7.5 in different certificate categories. | A failed handshake alone cannot distinguish ordinary trust checks from pinning. Neither report establishes a Cube restriction. |

### Unknown — what would settle the question

- **Setup.** Does unmodified 6.2.7 accept a protected local setup message at all? The channel, request, required fields, replies, authorization and partial-write behavior remain unknown.
- **Address.** Does it accept, use and retain an owner hostname? It could ignore or replace `lb`, require vendor discovery, or need additional services. An accepted field or a successful hotspot connection cannot prove this.
- **Trust.** Does it verify the certificate for our name, and can Sweep verify the intended robot across restart and credential changes? If a vendor-only name, certificate or service is mandatory, **this approach cannot meet the goal**. Stop there. No impersonation, firmware changes or validation bypass.
- **Recovery.** The app flow above is the documented fallback to try. Successful restoration after a server change remains unverified. No live trial follows from simulation alone.

See the [server review](CUBE-SERVER-REVIEW.md) for the gaps before a supervised test.

## Offline rehearsal · unknown on hardware

From the repository root with Node 24, run these with **no arguments,
credentials or button presses**.

```sh
node local-lab/setup-once.cjs
node --test tests/setup-once.cjs
```

The [sender](../local-lab/setup-once.cjs) accepts only an in-memory session
created by the [simulator](../local-lab/setup-cube.cjs). It models the four
fields `td`, `s`, `p` and `lb` from the T10 example. The network is fictional.
`cube.sweep.test` stands in for Sweep's name. It is never looked up.
The throwaway password buffer is cleared after the check. Nothing is
serialized, written to disk or sent over a radio or network. The return
uses an opaque simulated app profile. The only saved state across a
simulated restart is in this process.

| Simulated situation | What the [tests](../tests/setup-once.cjs) require |
| --- | --- |
| Correct setup and restart | One profile change. The simulated service still matches Sweep after restart. |
| Wrong password, invalid inputs or refused address | No profile change. A failed attempt cannot be replayed. A deliberate new session can try again. |
| Interrupted after receipt, before applying | The sender sees `unknown`. The fake discards the pending change. A delayed completion cannot overwrite the next attempt. |
| Reply lost after applying | The sender also sees `unknown`. The fake already switched once. Check current state before doing anything else. |
| Address ignored, forgotten on restart or certificate refused | Even an `applied` reply cannot certify a working, persistent Sweep connection. |
| Return to the app | A failed or interrupted return can leave Sweep configured. Require current simulated app access and separate confirmation that the writer is inactive. Otherwise recovery stays pending. |

**Unknown on the Cube.** The fake assumes a failed write leaves the previous
profile intact. Its restart, trust decision, app availability and writer
confirmation are test inputs or model behavior. This exercises no real
pairing protocol, radio, TLS, broker, map restore or account recovery.
