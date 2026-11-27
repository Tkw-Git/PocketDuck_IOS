# PocketDuck on iPhone (SideStore)

An iOS app can only be built on a Mac. This repo builds it on a GitHub macOS runner instead, so a Windows PC is enough.
The result is an **unsigned** `.ipa`. SideStore signs it on the iPhone with the user's own Apple ID, so no paid Apple Developer account is needed.

## 1. Build the .ipa

1. Push this `app/` folder to a GitHub repository (private is fine).
2. On GitHub, open **Actions → "iOS IPA (unsigned, for SideStore)" → Run workflow**.
3. Wait about 20–40 minutes. Open the finished run and download `PocketDuck-v<version>-ios-unsigned.ipa` under **Artifacts**. GitHub wraps it in a `.zip`, so unzip it first.

Or push a version tag (for example `git tag v2.4.6 && git push origin v2.4.6`). The same build runs and attaches the `.ipa` to a GitHub **Release**, which is easier to download on the iPhone.

Free GitHub plan: macOS minutes count much faster than Linux ones, so a private repo gets only a handful of iOS builds a month. Public repos build free.

## 2. Install on the iPhone

1. Install SideStore by following https://docs.sidestore.io. It needs a computer once, for the pairing file.
2. Get the `.ipa` onto the iPhone (Safari download from the Release, or Files / iCloud Drive).
3. In SideStore, go to **My Apps → +** and pick the `.ipa`. Sign in with the Apple ID when SideStore asks.
4. On the iPhone, open **Settings → General → VPN & Device Management** and trust the developer profile if iOS asks.

With a free Apple ID, apps expire after **7 days**. Open SideStore and press **Refresh** before then. The data inside PocketDuck is kept. A free Apple ID can have at most 3 sideloaded apps, and SideStore counts as one of them.

## What's different on iPhone

| Feature | iPhone |
|---|---|
| Scan receipts, on-phone text reading (ML Kit), AI check | Works |
| Accounts, budgets, Excel/CSV import, backup and restore | Works |
| Face ID app lock | Works |
| Reading bank payment notifications | **Not possible.** iOS does not let apps read other apps' notifications. Hidden on iPhone. |
| "Share to PocketDuck" from other apps, PDF receipts | Not yet. The share extension is off for iOS. |
| Auto-crop document scanner | Android only. iPhone uses the normal camera, then reads the text. |

To move data from the Android phone, press **Settings → Back up now** on Android, get the file onto the iPhone, then press **Restore from backup** there.
