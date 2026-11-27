# PocketDuck on iPhone: install guide (SideStore)

**You need:**
- An iPhone on **iOS 16.4 or newer**, with a passcode set
- A 64-bit **Windows PC**, used once
- A USB cable and **Wi-Fi**
- An **Apple Account (Apple ID)**. A spare one is safer, but your normal one works.

**Download PocketDuck:** https://github.com/Tkw-Git/PocketDuck_IOS/releases (latest `PocketDuck-v…-ios-unsigned.ipa`)

---

## Part 1: Set up the PC (one time)

1. Install **iTunes** from Apple: https://www.apple.com/itunes/download/win64
   If that doesn't work, install the **Apple Devices** app from the Microsoft Store instead.
2. Install **iloader** from https://iloader.app. The Windows `.msi` is the recommended download.

## Part 2: Set up the iPhone (one time)

3. From the App Store, install **LocalDevVPN**.
4. Open LocalDevVPN, tap **Connect**, and allow the VPN configuration.

## Part 3: Install SideStore (one time)

5. Plug the iPhone into the PC with the cable. On the iPhone, tap **Trust** and enter your passcode.
6. Open **iloader** on the PC and sign in with your Apple Account. The email is case-sensitive.
7. Select your iPhone, then click **Install SideStore (Stable)**. Wait until it finishes.
8. On the iPhone, go to **Settings → General → VPN & Device Management**. Under **Developer App**, tap your Apple Account, tap **Trust "…"**, then **Trust** again.
9. Go to **Settings → Privacy & Security**, scroll to the bottom, and turn **Developer Mode** on. The iPhone restarts. After it restarts, tap **Turn On** and enter your passcode.
10. Install the pairing file. In iloader, click **Manage Pairing File**, then click **Place** next to SideStore.
    If it fails, click **Delete Stored Pairing**, tap **Trust** on the iPhone again, and repeat.
11. Make sure LocalDevVPN shows **Connected**. Open **SideStore** and sign in with the **same** Apple Account.
12. In SideStore, open **My Apps** and tap the **7 DAYS** button next to SideStore. If it asks to revoke or create a certificate, tap **Yes** or **Refresh Now**.

You can unplug the iPhone now. The PC is no longer needed.

## Part 4: Install PocketDuck

13. On the iPhone, open **Safari** and go to https://github.com/Tkw-Git/PocketDuck_IOS/releases
14. Under the newest release, tap **`PocketDuck-v…-ios-unsigned.ipa`**, then **Download**. It saves to **Files → Downloads**.
15. Make sure LocalDevVPN is **Connected** and you're on Wi-Fi.
16. Open **SideStore**, go to **My Apps**, tap **+** at the top, and pick the `.ipa` from Downloads.
17. Wait while SideStore signs and installs it. **PocketDuck** appears on the home screen.

## Part 5: Keep it working

- **Refresh every 7 days.** Connect LocalDevVPN, open SideStore, go to **My Apps**, and tap **Refresh All**. SideStore also tries to do this in the background.
  If an app expires, it won't open, but its data is kept. Refreshing brings it back.
- **Updating PocketDuck:** download the new `.ipa` and add it the same way (**My Apps → +**). It installs over the old version and keeps the data.
- **Limits of a free Apple Account:** at most 3 sideloaded apps at once, and SideStore counts as one. You can also register at most 10 new app IDs per week.
- **After an iOS update or iPhone reset,** the pairing file can stop working. Repeat step 10 with the PC.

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

- **"Unable to verify app" or the app won't open:** check steps 8 and 9 (Trust and Developer Mode).
- **SideStore can't install or refresh:** LocalDevVPN must be **Connected** and the phone must be on **Wi-Fi**. If it still fails, redo step 10.
- **"Maximum number of apps":** remove another sideloaded app in SideStore. Free accounts are limited to 3.
- Full SideStore docs: https://docs.sidestore.io

---

## For the developer: building the .ipa

GitHub builds it on a Mac runner, using `.github/workflows/ios-ipa.yml`. Push a new tag such as `v2.4.7` to build, and the `.ipa` gets attached to that tag's Release. You can also start it from **Actions → "iOS IPA (unsigned, for SideStore)" → Run workflow**.
