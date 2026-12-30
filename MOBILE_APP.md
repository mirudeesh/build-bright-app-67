# Liqueno Mobile App (Android & iOS)

Liqueno ships in **two** ready-to-use mobile forms from this same repository:

## 1. Instant Mobile App (PWA — Works Today, Free)
Open **https://liqueno.cloud.run** on your phone:
- **Android (Chrome):** Tap **⋮ → Install app** (or go to **Settings → Mobile App → Install Liqueno App**).
- **iPhone / iPad (Safari):** Tap **Share → Add to Home Screen → Add**.

Features included: standalone full-screen mode, `#1d2021` splash & status bar, custom app icons (`180×180`, `192×192`, `512×512`, maskable), offline fallback screen, and full support for Google Sign-In, Nemotron AI models, Studio Neural voices, mic input, and shared links.

## 2. Native Android & iOS Projects (Capacitor)
The native **`android/`** and **`ios/`** projects are configured in [`capacitor.config.ts`](./capacitor.config.ts) (`appId: run.cloud.liqueno`).

### Build an Android `.apk` (free via GitHub Actions)
1. Open your GitHub repo **Actions → Build Android APK → Run workflow**.
2. Download the **`liqueno-android-debug-apk`** artifact (`app-debug.apk`) and install it on Android.

### Build locally (Android Studio)
```bash
bun install
bun run build
bun x cap sync android
bun x cap open android
```

### Build locally for iOS (requires macOS + Xcode)
```bash
bun install
bun run build
bun x cap sync ios
bun x cap open ios
```

> **Google Sign-In note for native store APKs/IPAs:** Google blocks OAuth inside plain embedded WebViews (`disallowed_useragent`). For Play Store / App Store submission, add native auth (e.g. `@capacitor-firebase/authentication`) or system-browser OAuth (`@capacitor/browser`). The **PWA** has no WebView restriction and works with Google Sign-In right now.
