# Ten minutes with the Cube: does it work without Yeedi's cloud?

> **Not run yet. It needs your yes first.** The cleanup problem from the [independent review](INDEPENDENCE-REVIEW.md) is fixed and was tested on a disposable Windows machine, without a hotspot, a restart or a robot. The first run on your PC is still a first run.

The proposed read-only experiment asks whether a peer can exchange messages with Sweep. A successful exchange alone cannot identify the physical Cube or prove that it will work permanently without Yeedi.

## Decide first

Your yes is needed for these. Nothing happens without it.

1. **How the Cube gets onto the PC's hotspot.** Way 1 is recommended, because nothing in the Cube changes. Way 2 is only for when way 1 is not possible:
   - **Way 1, same name (recommended).** For the test, the hotspot gets the same name and password as your home Wi-Fi. Nothing in the Cube changes, and it goes home by itself. A phone or another device near the PC may join the hotspot by mistake and have no internet for those minutes.
   - **Way 2, Yeedi app (fallback).** You change the Cube's Wi-Fi in the app and change it back later. The app uses your phone's Bluetooth and the QR code on the robot. To start it, press **SPOT and HOME together and let go at the first tone, after about 2 seconds**. **Never hold them for 5 seconds.** The same two buttons held that long are a factory reset, which can erase the map and more. This comes from [Yeedi's manual of the plain Cube](https://manuals.plus/yeedi/cube-robot-vacuum-and-mop-manual) and is not confirmed for the Cube Pro S1. If the Cube says or shows anything else, let go and stop. Whether the map survives a Wi-Fi change is not known. This way takes longer than ten minutes.
2. **One Windows permission** for a firewall rule. There are two rules. They are for Node.js on the hotspot only, and never survive a restart of Windows. For that time the PC also has a folder `C:\ProgramData\Sweep` and a scheduled task that puts everything back if the test is cut off. See [how the test ends](#how-the-test-ends).
3. **Only if Windows keeps port 53 for itself:** a change to the hosts file of the PC during the test. A copy is kept until it is taken back. If the lines of Sweep are not exactly as the test wrote them, or if another program changes the file at the same moment, nothing is thrown away and you are told what to do. That can need a few steps by hand in Notepad.

## Before you go to the Cube (5 minutes, any time)

| Do | You should see |
| --- | --- |
| Open Settings > Network & internet > Mobile hotspot > Edit. Set the band to 2.4 GHz. | The band is saved. If there is no Mobile hotspot, the PC has no Wi-Fi and the test cannot run. |
| Way 1 only: type the name and password of your home Wi-Fi there. Write down the old ones. | The new name is shown. Leave the hotspot off. |
| Open PowerShell in the Sweep folder and run the line below. | A list with `ok`, and at the end **READY** or what is missing. |

```powershell
powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1
```

If it says **NOT READY**, stop here. Send the list to Claude. It also says so when it could not turn the hotspot off again: turn it off in Settings, then run the check once more.

Use one PowerShell window at a time. A second one says `Another window of Sweep is at work on this PC` and does nothing.

If only port 53 is missing, the second way is to add `-Hosts` to the line in step 1 below.

## The test (10 minutes, beside the Cube)

Have the Cube on its dock, the dock close to the PC, and the Yeedi app open on your phone.

| Step | Do | You should see |
| --- | --- | --- |
| 1 | Run `powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Run` | The same `ok` list, then question A |
| 2 | Type `1`. Only as the fallback type `2`, and change the Wi-Fi in the app when it says so. | Windows asks for permission |
| 3 | Click **Yes** in the Windows window. | `Local mode. Yeedi's cloud is not used. Read only.` |
| 4 | Switch the Cube off with its power switch: **O is off, I is on**. Wait ten seconds. Switch it on. | Nothing for up to two minutes |
| 5 | Watch the window. | Lines 1 to 5, one after the other |
| 6 | After line 5, look at the page that opens. | Your Cube with its battery and "Read only" |
| 7 | Compare battery, dock and rooms with what you know. | They match |
| 8 | Press Enter in the window, then follow the next table. | At the very end: `Everything is as before.` |

If the window says `did not say that it is ready` or `The local server did not start`, the test stops by itself before step 4. Leave the Cube alone and read the last lines.

What the lines mean:

| Line | Meaning |
| --- | --- |
| 1. asked where its server is | A peer asked this PC for a service address |
| 2. is opening a secure connection | A peer reached your PC |
| 3. ACCEPTED the certificate | Application data arrived over TLS. Device identity is still unverified. |
| 4. signed in, 5. listens | A peer connected and subscribed. Confirming the device requires further evidence. |

### Stop here if you see STOP

- **`STOP. The Cube REFUSED the certificate`** or **`hung up three times`**: the reason may be uncertain. This route ends. There is no safe way around it, and Sweep will not try one. Press Enter and put the Cube back.
- **`no common encryption`**: the same. Press Enter and put the Cube back.
- **`Nothing has arrived for three minutes`**: repeat step 4 once. Still nothing? The Cube is not on the hotspot, or it ignores the PC. Press Enter and put the Cube back.
- Lines 1 to 3 appear but not 4: a peer sent application data without completing the expected sign-in. That is worth a second look. Press Enter and tell Claude.

## How the test ends

| What happens | What ends, and when |
| --- | --- |
| You press Enter | The local server at once, then the firewall rules and the hosts lines. |
| Nobody presses Enter | **25 minutes** after your Yes to Windows, the local server closes, and right after it the helper takes the rules and lines back. This is the normal end. The hotspot stays as it is, and the window still waits for Enter to finish. |
| The window is closed or crashes | The server and the helper notice it within seconds and do the same. |
| The helper itself is killed, or the PC crashes | Windows starts the recovery at the next start or sign-in, or **about 5 minutes after the 25 are over**, so about 30 minutes after the start. |

## Put everything back (2 minutes)

Do this only when the window shows `C. Put the Cube back.` If it shows `Recovery pending` instead, leave the Cube and its Wi-Fi alone and go to the end of this part.

| Way 1 | Way 2 |
| --- | --- |
| 1. After Enter, the hotspot goes off. | 1. After Enter, leave the hotspot on. |
| 2. Switch the Cube off, wait ten seconds, switch it on. | 2. Switch the Cube off, wait ten seconds, switch it on. |
| 3. Check that the Yeedi app shows it online. | 3. In the Yeedi app, change its Wi-Fi back to your home Wi-Fi. SPOT and HOME together for about 2 seconds, never 5. |
| 4. Give the hotspot its old name again. | 4. Press Enter. The hotspot goes off, unless it was on before the test. |

With way 1, if the hotspot was already on before the test, the window asks for Enter once more after step 4 and turns it on again.

`Everything is as before.` appears only after the window has checked four things itself: the local server has ended and its ports are closed, no firewall rule of Sweep, the hosts file with its permissions the same as before, the hotspot on or off as it was.

**If you see `Recovery pending`, the window closed, or the PC crashed:** wait one minute, then run this line and click **Yes**:

```powershell
powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Restore
```

It may be run more than once. If it says `Recovery pending` again, do what the list says or send the list to Claude. Nothing new starts until this is clean, and the backup of the hosts file stays until then. When the PC is clean, the same line tells you how to put the Cube back.

If you do nothing, Windows itself takes back the firewall rules and the hosts lines, at the times in the table above. It does not set the hotspot, so run the line anyway.

**Never hold SPOT and HOME for 5 seconds, do not remove the Cube from the Yeedi app, and do not install a firmware update during the test.**

## Afterwards

Keep the local report private. Some short labels supplied by a peer survive shortening. Share only the last numbered stage and a general outcome.

A command test is outside this procedure.
