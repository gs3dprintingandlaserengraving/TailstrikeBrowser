# TailstrikeBrowser (WebOS Edition)

A futuristic, Opera GX-inspired desktop web browser built with **Electron 45** (`BrowserWindow` + modern `WebContentsView`) in an obsidian black, electric cobalt blue, and neon teal palette, with the **WebOS** desktop environment built in as the default homepage and new tab page.

## Highlights

- **WebOS Homepage**: Opens directly to `webos.html` on launch, `+`, or Home — keeping windows, files, notes, terminal, paint, calculator, calendar/timer, lock screen, command palette, live wallpapers, shortcuts, and logo intact.
- **Framing Header Toggle**: Ports WebOS's `declarativeNetRequest` rule to Electron's `session.defaultSession.webRequest.onHeadersReceived`, stripping `X-Frame-Options` / `CSP` headers only for `subFrame` requests initiated from WebOS. Toggleable under WebOS **Settings → Websites**.
- **Chrome-Style Tab Management**: Pin/unpin tabs (persisted across restarts), right-click tab context menu (Pin, Mute, Duplicate, Reload, Close Others, Close to the Right, Close), audio playing indicator & site muting, and reopen closed tab.
- **Browser Utilities**: Persistent bookmarks drawer & URL bar star button, inline Find in Page bar, zoom controls, downloads tracking drawer, animated neon loading bar, Neon Glow toggle, and DevTools toggle.

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+T` | New tab (WebOS) |
| `Ctrl+W` | Close active tab (skipped if pinned) |
| `Ctrl+Shift+T` | Reopen recently closed tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Switch next / previous tab |
| `Ctrl+L` | Focus URL bar |
| `Ctrl+R` / `F5` | Reload active tab |
| `Ctrl+F` | Find in page |
| `Ctrl++` / `Ctrl+=` | Zoom in |
| `Ctrl+-` | Zoom out |
| `Ctrl+0` | Reset zoom to 100% |
| `F12` | Toggle DevTools |

## Quick Start

1. Extract `TailstrikeBrowser.zip` and open a terminal inside `TailstrikeBrowser/` (`cd TailstrikeBrowser`).
2. Install dependencies (Node.js 20+):
   ```bash
   npm install
   ```
3. Launch the browser:
   ```bash
   npm start
   ```
4. Optional — build an installer/executable:
   ```bash
   npm run build
   ```

## Security Notes

- `devDependencies` includes only `electron@^45.8.2` (latest stable patched release).
- `electron-builder` was moved out of `devDependencies` to on-demand `npx --yes electron-builder` execution (`npm run build`) so `npm install` stays free of `electron-builder`'s build-time transitive advisories (`tar@^7.5.7`, `minimatch@^10.2.5`, etc.).

## New Toolbar Features
- **Downloads**: Quick-access download button in the top toolbar with an active download count badge.
- **Extensions (Chrome Web Store)**: Puzzle-piece button opens the Extensions drawer to browse the Chrome Web Store, install CRX packages by Web Store URL or 32-char ID, or load unpacked folders (`manifest.json`). Note: Manifest V3 / Chrome-only APIs may have partial support in Electron.
- **Media Player & 500% Volume Boost**: Speaker button opens the Media drawer with active tab controls (Jump, Play/Pause, Mute), a Web Audio 0%–500% volume booster (with presets and limiter), and a built-in local audio/video player.

Running `npm run build` produces the Windows NSIS installer (`TailstrikeBrowser-Setup-1.0.0.exe`) that registers cleanly in Windows Settings → Apps.

WebOS **Files** supports uploading both files and nested folders (with IndexedDB storage for audio, video, and large binaries), and audio/video files stored in WebOS can be played straight inside TailstrikeBrowser's Media Player drawer with 0%–500% boost via **From WebOS Files**.

## Set as Default Browser (Windows)

After installing `TailstrikeBrowser-Setup-1.0.0.exe`, open **Menu (≡) → Settings → Default Browser → Set as Default Browser** (or go to **Windows Settings → Apps → Default apps → TailstrikeBrowser**) to handle `http://`, `https://`, and `.html`/`.htm`/`.xhtml` files. Clicked links and local HTML files open directly in a new tab in TailstrikeBrowser.

## Browsing History

Press **`Ctrl+H`** (or open **Menu (≡) → History**) to search, filter by date, open in current or new tabs, remove individual entries, or clear browsing history for the active profile.

## PDF Studio, File Viewer & Mailto Links

- **PDF Studio**: Open `.pdf` files natively in Chromium with **Menu (≡) → PDF Studio / Edit PDF** to annotate (Pen, Highlighter, Text, Rect, Arrow, Eraser, Undo/Redo) and save a flattened PDF 1.4 copy.
- **Open File (`Menu (≡) → Open File...` or drag-and-drop)**: Opens `.html`/`.htm`/`.xhtml` in tabs, `.pdf` in the PDF viewer, audio/video in the Media Player drawer, and text/code/data files in `file-viewer.html`. Image files (`.jpg`, `.png`, `.gif`, `.webp`, `.svg`, etc.) are intentionally excluded and blocked.
- **`mailto:` links**: Intercepted and opened in the built-in Mail Composer tab with one-click handoff to Gmail, Outlook Web, Yahoo Mail, clipboard, or system mail app (with a self-loop guard).
