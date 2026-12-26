# Porting PrankSite / PrankChat to Android (100% Free — \$0)

Your repo now includes full **Android PWA support** (`manifest.json`, `sw.js`, real `192×192`, `512×512`, and `maskable` PNG launcher icons) **and** a ready `capacitor.config.json`.

## Option 1 — Instant Install on Android (30 seconds, \$0)
1. Open **https://haa-fun.vercel.app/** in **Chrome** on Android.
2. Tap **Settings** inside PrankChat → **Install Android App**, OR tap Chrome's **⋮ menu → Add to Home screen / Install app**.
3. It installs as a standalone full-screen Android app with its own icon, splash screen, offline pranks, and notification support!

## Option 2 — Build a Real Downloadable `.apk` / `.aab` (2 minutes, No Coding Needed, \$0)
1. Open **https://www.pwabuilder.com/** on any computer or phone.
2. Paste **`https://haa-fun.vercel.app/`** and click **Start**.
3. Click **Package for Stores → Android** → **Download Package**.
4. You get a real signed **`.apk`** (to share/install directly on Android phones!) and **`.aab`** (for Google Play Store if you ever publish it later!).

## Option 3 — Full Native Android Studio Project (Capacitor, \$0)
On any PC with Node.js + Android Studio installed:
```bash
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
npx cap open android
```
Then click **Build → Build APK(s)** inside Android Studio.
*(Note: Because `capacitor.config.json` points to `https://haa-fun.vercel.app/`, every time we push an update to GitHub/Vercel, your Android app updates automatically without rebuilding the APK!)*
