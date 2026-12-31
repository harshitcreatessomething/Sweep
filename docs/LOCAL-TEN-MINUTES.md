# Ten minutes with the Cube: does it work without Yeedi's cloud?

> **On hold. Do not run this procedure.** The [independent review](INDEPENDENCE-REVIEW.md) found that an interruption can leave Windows changes behind and a later cleanup can delete unrelated hosts entries. The proposed steps below are preserved for review. Use only the simulated tests until recovery is verified and the owner separately approves a hardware test.

The proposed read-only experiment asks whether a peer can exchange messages with Sweep. A successful exchange alone cannot identify the physical Cube or prove that it will work permanently without Yeedi.

## Decide first

Your yes is needed for these. Nothing happens without it.

1. **How the Cube gets onto the PC's hotspot.** Pick one:
   - **Way 1, same name.** For the test, the hotspot gets the same name and password as your home Wi-Fi. Nothing in the Cube changes, and it goes home by itself. A phone or another device near the PC may join the hotspot by mistake and have no internet for those minutes.
   - **Way 2, Yeedi app.** You change the Cube's Wi-Fi in the app and change it back later. Yeedi's help says this starts with a short press on the reset button. **Never hold that button.** Holding it can erase the Cube, and it could not be set up again without Yeedi. Whether the map survives a Wi-Fi change is not known. This way takes longer than ten minutes.
2. **One Windows permission** for a firewall rule. The helper attempts to remove both rules when it exits. Recovery after interruption is unverified.
3. **Only if Windows keeps port 53 for itself:** a change to the hosts file of the PC during the test. Automatic removal can fail.

## Before you go to the Cube (5 minutes, any time)

| Do | You should see |
| --- | --- |
| Open Settings > Network & internet > Mobile hotspot > Edit. Set the band to 2.4 GHz. | The band is saved. If there is no Mobile hotspot, the PC has no Wi-Fi and the test cannot run. |
| Way 1 only: type the name and password of your home Wi-Fi there. Write down the old ones. | The new name is shown. Leave the hotspot off. |
| Open PowerShell in the Sweep folder and run the line below. | A list with `ok`, and at the end **READY** or what is missing. |

```powershell
powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1
```

If it says **NOT READY**, stop here. Send the list to Claude.

If only port 53 is missing, the second way is to add `-Hosts` to the line in step 1 below.

## The test (10 minutes, beside the Cube)

Have the Cube on its dock, the dock close to the PC, and the Yeedi app open on your phone.

| Step | Do | You should see |
| --- | --- | --- |
| 1 | Run `powershell -ExecutionPolicy RemoteSigned -File local-lab\ready.ps1 -Run` | The same `ok` list, then question A |
| 2 | Type `1` or `2`. With `2`, change the Wi-Fi in the app when it says so. | Windows asks for permission |
| 3 | Click **Yes** in the Windows window. | `Local mode. Yeedi's cloud is not used. Read only.` |
| 4 | Switch the Cube off with its power switch. Wait ten seconds. Switch it on. | Nothing for up to two minutes |
| 5 | Watch the window. | Lines 1 to 5, one after the other |
| 6 | After line 5, look at the page that opens. | Your Cube with its battery and "Read only" |
| 7 | Compare battery, dock and rooms with what you know. | They match |
| 8 | Press Enter in the window. | `The firewall rule is gone.` |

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

## Put everything back (2 minutes)

| Way 1 | Way 2 |
| --- | --- |
| 1. Press Enter in the window. It turns the hotspot off. | 1. Press Enter in the window. Leave the hotspot on. |
| 2. Switch the Cube off, wait ten seconds, switch it on. | 2. Switch the Cube off, wait ten seconds, switch it on. |
| 3. Check that the Yeedi app shows it online. | 3. In the Yeedi app, change its Wi-Fi back to your home Wi-Fi. |
| 4. Give the hotspot its old name again. | 4. Press Enter. The hotspot goes off. |

**If the window closes or the PC crashes, treat recovery as pending.** The restore launcher does not verify completion. Do not repeat the test or assume it is safe to retry an incomplete hosts edit. See the [recovery findings](INDEPENDENCE-REVIEW.md).

**Do not hold the reset button, do not remove the Cube from the Yeedi app, and do not install a firmware update during the test.**

## Afterwards

Keep the local report private. Some short labels supplied by a peer survive shortening. Share only the last numbered stage and a general outcome.

A command test is outside this procedure.
