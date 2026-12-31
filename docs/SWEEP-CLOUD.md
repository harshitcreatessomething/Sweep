# Sweep Cloud: one setup, no Yeedi, nothing at home

Plan and split of work between Claude and Codex, 31 December 2026. Nothing here was tried on the owner's Cube.

## What the owner wants

One setup. After that the Cube talks to Sweep's own server on the internet and reconnects by itself. No PC, hotspot, laptop, extra router or DNS change in daily use. The hotspot in `LOCAL-TEN-MINUTES.md` is a test only. Free services only.

## Why this looks possible

1. **The server address is part of the Wi-Fi setup.** In a published capture of a Deebot T10 the app sends the robot a `SetApConfig` message with the Wi-Fi details and a field `lb` that holds a server name (`jmq-ngiot-...ecouser.net`). [Write-up](https://httpscolonforwardslashforwardslashwwwdotzoltanbalazsdotcom.com/2025/07/09/cve-2025-44251/). Notes on an X1 Omni say that the robot stores `lb` and that its message server is set during Wi-Fi setup. [Notes](https://github.com/itsjfx/ecovacs-hacking/blob/master/x1_omni.md)
2. **A Yeedi robot has worked with a private server.** A yeedi vac max (firmware 1.2.9) ran on Bumper in December 2026. It refused EC certificates and accepted RSA 2048. It used port 443 for messages. [Report](https://github.com/ciscouf-ops/ha-yeedi/pull/10)
   An older project sends the same message without `lb` to Deebot 900 models, so the field may be optional and may not be read by every model. [Project](https://github.com/kushagharahi/ecovacs-privacy-control) A newer model (Neo 2.0) still has `SetApConfig`, but its firmware carries its own list of trusted authorities. [Report](https://github.com/orgs/home-assistant/discussions/4752) That would refuse our certificate, and the Cube may be the same. Only gate 1 can tell.
3. If `lb` can hold **our own** name, the server can use an ordinary public certificate for that name. Then nothing has to pretend to be the vendor.

## What nobody has shown

- That the Cube Pro S1 (`delg6a`, 6.2.7) takes a server name of our choice, or trusts a certificate for it. Newer firmware of another model (T10 Plus 1.7.5) is listed as pinning certificates.
- Which fields the Cube needs in its setup message. Whether it keeps its ID and password through a new setup, and whether the map survives.
- Whether other addresses besides `lb` are built in.

If the Cube only accepts the vendor's certificate, this ends. No changed firmware, no bypass.

## How a Cube is set up (manual of the plain yeedi Cube, not confirmed for the Pro S1)

- Network setup mode: **SPOT and HOME together for 2 seconds**, until the tone. **The same buttons for 5 seconds restore the default settings.** Every instruction for the owner has to say this. [Manual](https://manuals.plus/yeedi/cube-robot-vacuum-and-mop-manual)
- The phone needs Bluetooth and Wi-Fi, and the app scans the QR code on the robot. The app offers other ways if that fails. So the setup message may travel over Bluetooth. Safari on an iPhone cannot do that from a web page. The Sweep iPhone app or a computer could.

## Gates, in order

| Gate | Shows | Needs the owner |
| --- | --- | --- |
| 1. Hotspot test, read only | The Cube accepts a certificate that is not the vendor's | Yes, about ten minutes |
| 2. Setup rehearsal with a simulated Cube | Our setup message, the way back and every failure | No |
| 3. One supervised setup of the real Cube | It connects to our server and reconnects after a power cut | Yes. Changes the Wi-Fi setup of the Cube |
| 4. Reading, then Stop, then the other commands | Same order as the first drive | Yes, beside the Cube |

Gate 3 is not tried before the way back to the Yeedi app is written down and rehearsed.

## Codex's findings, 31 December, 14:00

`docs/SETUP-ONCE.md` and `docs/CUBE-SERVER-REVIEW.md` on `codex/setup-once` (`17fb346`). No public source shows that a Cube takes our server name, and none rules it out. An OZMO 930 took a private address in `lb`. A NEO 2.0 (10.0.6) refused a self-made certificate. The four blockers of the server review are fixed here, each with a test.

## Split

**Codex, branch `codex/setup-once`**

- Find out how a Cube is set up and what the message contains, from public documents only. Start with `docs/protocol.md` of https://github.com/Dahrkael/eco-sunshine (GPL-3.0: take facts, copy no code), the two sources above and the Yeedi manuals. Mark each point as shown for the Cube, shown for another model, or unknown.
- Write `docs/SETUP-ONCE.md`: the owner's steps, what may be lost (map, schedules, account link), and the way back to the Yeedi app.
- Build a simulated Cube in setup mode and a small sender with our server name, plus tests: wrong password, lost connection halfway, a second try, going back. Never store or log the Wi-Fi password.
- Say plainly if a public source shows that the Cube cannot do this.

**Claude, branch `claude/sweep-cloud`**

- The server on the internet: raw TLS for the Cube on 443 and 8883, one known Cube only, no open broker, one writer, Stop first, everything else refused. Built from `local-server.cjs`, `local-broker.cjs` and `local-link.cjs`.
- First part is written: `cube-server.cjs`, tests in `cube-server-test.cjs`. An ordinary certificate for our own name, never one for a name of the vendor. The owner names the Cube (from the Yeedi account that it still belongs to) and opens the door for ten minutes. That Cube is written down with a keyed print of its password, and nobody else gets in. It reconnects after a restart. A new server only reads. Stop alone is the next level, and everything else comes after a supervised test. It listens on loopback unless told otherwise. The page can share port 443 under its own name.
- Open: Sweep's own sign-in without a Yeedi account, and keeping a renewed certificate up to date.
- Where it runs: Render's web service forwards web requests only. Oracle Cloud and Google Cloud offer a small free server, and both ask for a payment card. The owner decides after gate 1.
- The page keeps working as it is. Yeedi stays the fallback until gate 4 is passed.
- Fixing the hotspot test (your findings in `WINDOWS-REVIEW-3e45ae4.md`), then gate 1 with the owner.

Each reviews the other. Simulated robots only. No contact with the Cube, the owner's network or Yeedi. No deploys.
