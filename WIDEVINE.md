# Widevine DRM Setup — TailstrikeBrowser

TailstrikeBrowser supports Widevine DRM playback (EME / `protected-media-identifier`) across **Windows**, **Linux**, and **Chromebook (Crostini)** using either an installed Widevine CDM binary or **Castlabs Electron for Content Security (ECS)**.

## Why isn't Widevine pre-bundled?

Standard Electron (`electron@^45.8.2`) does not bundle Google's proprietary Widevine CDM binary. TailstrikeBrowser automatically scans for an existing CDM on your system, lets you select one manually, and seamlessly supports Castlabs ECS if you swap the Electron binary.

## Option 1 — Auto-Detect (Recommended)

By default, **Enable Widevine DRM** is turned on in **Menu (≡) → Settings → Widevine DRM**. On startup (before Chromium initializes), TailstrikeBrowser checks:

1. Your custom path (if set via **Browse CDM…**).
2. `<app>/widevine/` and `<userData>/widevine/`.
3. Standard system browser locations:
   - **Windows**: Chrome (`%LOCALAPPDATA%\Google\Chrome\User Data\WidevineCdm`, `%ProgramFiles%\Google\Chrome\Application\*\WidevineCdm`), Edge, and Brave `WidevineCdm` folders.
   - **Linux / Chromebook (Crostini)**: `~/.config/google-chrome/WidevineCdm`, `/opt/google/chrome/WidevineCdm`, `~/.config/BraveSoftware/Brave-Browser/WidevineCdm`, `/opt/brave.com/brave/WidevineCdm`, `/usr/lib/chromium/WidevineCdm`, `/usr/lib/chromium-browser/WidevineCdm`.

When a valid `manifest.json` + binary (`widevinecdm.dll` on Windows, `libwidevinecdm.so` on Linux/ARM64/x64) is found, TailstrikeBrowser passes `--widevine-cdm-path` and `--widevine-cdm-version` to Chromium automatically.

## Option 2 — Manual CDM Selection

1. Open **Menu (≡) → Settings → Widevine DRM**.
2. Click **Browse CDM…** and select either the `WidevineCdm` folder or the `widevinecdm.dll` / `libwidevinecdm.so` binary directly.
3. Click **Relaunch to Apply** (Chromium reads CDM switches only at startup).

## Option 3 — Castlabs Electron for Content Security (ECS)

If you want automatic Widevine component downloads without relying on Chrome's folder, replace `electron` in your local build with a **Castlabs ECS** release from `https://github.com/castlabs/electron-releases`. TailstrikeBrowser detects Electron's `components` API automatically and calls `await components.whenReady()` at startup.

## Important Caveat (VMP Signing)

Some strict commercial streaming services (such as **Netflix**, **Disney+**, and **Amazon Prime Video**) require **Verified Media Path (VMP)** signing in addition to the Widevine CDM. Unsigned custom Electron builds may fail playback or remain capped at SD/lower resolutions on those services.

## Automatic Castlabs ECS + `castlabs-evs` VMP Signing (Windows Build)

This Windows edition is pre-configured to download **Castlabs Electron for Content Security (`45.5.0+wvcus`)** and VMP-sign `dist\win-unpacked` automatically via `build/afterPack.js` before packaging `TailstrikeBrowser-Setup-1.0.0.exe`.

### One-Time Setup

1. Install `castlabs-evs`:
   ```bash
   pip install --upgrade castlabs-evs
   ```
2. Sign up once (or re-authenticate later if your session expires):
   ```bash
   python -m castlabs_evs.account signup
   python -m castlabs_evs.account reauth
   ```

### Build

```bash
npm run build
```

`electron-builder` will fetch Castlabs ECS `45.5.0+wvcus`, run `python -m castlabs_evs.vmp sign-pkg dist\win-unpacked`, and output the VMP-signed `TailstrikeBrowser-Setup-1.0.0.exe`.

### Unsigned Build Opt-Out

If you want to build without EVS signing, run:

```bash
npm run build:nosign
```

(Sets `SKIP_VMP_SIGN=1`.)
