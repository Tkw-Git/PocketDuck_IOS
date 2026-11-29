# PocketDuck on iPhone: install guide (SideStore)

**You need:**
- An iPhone on **iOS 16.4 or newer**, with a passcode set
- A 64-bit **Windows PC**, used once
- A USB cable and **Wi-Fi**
- An **Apple Account (Apple ID)**. A spare one is safer, but your normal one works.

**PocketDuck download:** https://github.com/Tkw-Git/PocketDuck_IOS/releases (newest `PocketDuck-v…-ios-unsigned.ipa`)

---

## Part 1: Set up the PC (one time)

1. Install **iTunes from Apple**, not the Microsoft Store version: https://www.apple.com/itunes/download/win64
   Run `iTunes64Setup.exe` and wait until it says **Finish**. If it closes early, run it again with right-click → **Run as administrator**.
2. **Restart the PC.**
3. Check that Apple's USB service is running. In PowerShell, run:
   ```powershell
   Get-Service -DisplayName "*Apple Mobile Device*"
   ```
   It must say **Running**. If you see "Failed to connect to usbmuxd" in iloader, this service is missing.
4. Install **iloader** from https://iloader.app. The Windows `.msi` is the recommended download.

## Part 2: Set up the iPhone (one time)

5. From the App Store, install **LocalDevVPN**: https://apps.apple.com/app/localdevvpn/id6755608044
6. Open LocalDevVPN, tap **Connect**, and allow the VPN.

## Part 3: Install SideStore (one time)

7. Plug the iPhone into the PC and unlock it. Open **iTunes** once. On the iPhone, tap **Trust** and enter your passcode. Then close iTunes.
8. Open **iloader** and sign in with your Apple Account. The email is case-sensitive.
9. Select your iPhone, then click **Install SideStore (Stable)** and wait until it's done.
10. Tap the **SideStore** icon on the iPhone. It shows **"Developer Mode Required"**. That's expected: tap **OK**.
11. Turn on Developer Mode. Go to **Settings → Privacy & Security**, scroll to the **very bottom**, and turn on **Developer Mode**. You can also search "Developer Mode" in Settings. Tap **Restart**. After the restart, tap **Turn On** and enter your passcode.
12. Trust the profile. Go to **Settings → General → VPN & Device Management**, tap your Apple Account under **Developer App**, tap **Trust**, then **Trust** again.
13. Place the pairing file. In **iloader**, click **Manage Pairing File**, then click **Place** next to **SideStore**.
    If it fails, click **Delete Stored Pairing**, tap **Trust** on the iPhone, and repeat.

You can unplug the iPhone now.

## Part 4: Fix the "ADI Error" before signing in

SideStore's default sign-in currently fails with an **ADI Error**. These settings fix it. Keep **LocalDevVPN Connected** and stay on **Wi-Fi** for every step.

The settings are inside **Settings → User Customizations**, not at the top level of Settings.

14. **Turn off On-Device Anisette.** Go to **Settings → User Customizations → On-Device Anisette** and turn it **OFF**. Swipe SideStore closed and open it again.
15. **Change the anisette server.** Go to **Settings → Anisette Servers** and choose or enter:
    ```
    https://mac-ani.jkcoxson.com
    ```
16. **Fetch the client settings.** Go to **User Customizations → Anisette Client Configuration**, tap **Remote Server Sync**, then **Fetch**, then **Save as Overrides**.
17. **Fix the Client Info line.** On the same screen, change only the **Client Info** line to:
    ```
    <MacBookPro13,3> <Mac OS X;26.6;25F84> <com.apple.AuthKit/1 (com.apple.akd/1.0)>
    ```
    Leave **User Agent** as it is, then tap **Save Overrides**.
18. **Reset and sign in again.** Go to **User Customizations → Reset adi.pb**, keep **keep headers** ticked, and tap **Reset & Sign Out**. Swipe SideStore closed, open it again, and **sign in** with the same Apple Account you used in iloader.

> **Warnings:**
> - Never tap **Reset to Defaults** in Anisette Client Configuration. It brings the error back.
> - If SideStore offers to **revoke certificates**, tap **No**.

## Part 5: Install PocketDuck

19. Refresh SideStore itself. In SideStore, go to **My Apps** and tap the **7 DAYS** button next to SideStore.
20. On the iPhone, open **Safari** and go to https://github.com/Tkw-Git/PocketDuck_IOS/releases
    Tap the newest **`PocketDuck-v…-ios-unsigned.ipa`**, then **Download**. It saves to **Files → Downloads**.
21. In SideStore, go to **My Apps**, tap **+**, and pick the `.ipa` from **Downloads**.
22. Wait for it to finish. **PocketDuck** appears on the home screen. Open it.

## Part 6: Keep it working (every 7 days)

- A free Apple Account signs apps for **7 days**. To refresh, connect **LocalDevVPN**, open **SideStore**, go to **My Apps**, and tap **Refresh All**. No PC is needed.
- If PocketDuck expires, it won't open, but **its data is kept**. Refreshing brings it back.
- **Updating PocketDuck:** download the new `.ipa` and add it the same way (**My Apps → +**). It installs over the old version and keeps the data.
- **Free account limits:** at most 3 sideloaded apps, and SideStore counts as one. You can also register at most 10 new app IDs per week.
- **After an iOS update or iPhone reset,** the pairing file can stop working. Redo step 13 with the PC.
- If the **ADI Error** comes back, redo Part 4. Never use **Reset to Defaults**.

## Moving data from Android

1. On Android, open PocketDuck and tap **Settings → Back up now**. Save or send the file.
2. Get the file onto the iPhone, for example through iCloud Drive, Google Drive, or by emailing it to yourself.
3. On the iPhone, open PocketDuck and tap **Settings → Restore from backup**, then pick the file.

## What's different on iPhone

| Feature | iPhone |
|---|---|
| Receipt scanning, on-phone text reading, AI check | Works |
| Accounts, budgets, CSV/Excel import, backup and restore | Works |
| Face ID lock | Works |
| Reading bank payment notifications | **Not possible.** iOS blocks it for all apps. |
| "Share to PocketDuck" from other apps, PDF receipts | Not yet |
| Auto-crop document scanner | Android only. iPhone uses the normal camera. |

## If something goes wrong

| Problem | Fix |
|---|---|
| iloader: "Failed to connect to usbmuxd" | Install iTunes from Apple and restart the PC (Part 1). Unlock the iPhone. |
| No Developer Mode in Settings | Open SideStore once first (step 10), then look again or search Settings |
| "Developer Mode Required" | Turn on Developer Mode (step 11) |
| "Untrusted Developer" | Trust the profile (step 12) |
| ADI Error | Part 4 |
| SideStore can't install or refresh | Connect LocalDevVPN, use Wi-Fi, redo step 13 |
| "Maximum number of apps" | Remove another sideloaded app. Free accounts are limited to 3. |

Full SideStore docs: https://docs.sidestore.io

---

## For the developer: building the .ipa

GitHub builds it on a Mac runner, using `.github/workflows/ios-ipa.yml`. Push a new tag such as `v2.5.3` to build, and the `.ipa` gets attached to that tag's Release. You can also start it from **Actions → "iOS IPA (unsigned, for SideStore)" → Run workflow**.
