# GitHub Repo & Auto-Updater Setup Guide

Follow these 4 quick steps to publish **TailstrikeBrowser** to GitHub with automatic Releases and in-app updates via `updater.js`.

## 1. Create an empty GitHub repository
1. Sign in at [github.com](https://github.com) and click **New repository**.
2. Name it `TailstrikeBrowser` (leave **README**, **.gitignore**, and **License** unchecked).
3. Click **Create repository**.

## 2. Configure your repo name
In `package.json`, replace `"gs3dprintingandlaserengraving/TailstrikeBrowser"` under `tailstrike.githubRepo` with your real GitHub username/repo:

```json
"tailstrike": {
  "githubRepo": "gs3dprintingandlaserengraving/TailstrikeBrowser"
}
```

You can also change this live inside TailstrikeBrowser under **Settings → Updates**.

## 3. Push the code
Open a terminal inside the extracted `TailstrikeBrowser/` folder and run:

```bash
git init
git add .
git commit -m "Initial TailstrikeBrowser release"
git branch -M main
git remote add origin https://github.com/gs3dprintingandlaserengraving/TailstrikeBrowser.git
git push -u origin main
```

*(Prefer a GUI? Open **GitHub Desktop → File → Add local repository**, select this folder, commit, and click **Publish repository**.)*

## 4. Trigger your first automated build & release
Bump `"version"` in `package.json` (e.g. `1.0.1`), commit, and push a `v*` tag:

```bash
git tag v1.0.1
git push origin v1.0.1
```

GitHub Actions (`.github/workflows/release.yml`) will automatically build:
- Windows installer (`TailstrikeBrowser-Setup-*.exe`) — runs `npm run build:nosign` out of the box if Castlabs secrets aren't set.
- Linux `.AppImage` and `.deb`.

To enable optional Castlabs VMP Widevine signing in CI, add repository secrets **`EVS_EMAIL`** and **`EVS_PASSWORD`** under **Settings → Secrets and variables → Actions**.

A weekly workflow (`.github/workflows/check-electron.yml`) also checks for newer Electron and Castlabs `+wvcus` releases and posts workflow notices.
