const { app, BrowserWindow, WebContentsView, ipcMain, Menu, session, shell, dialog, clipboard, screen, components, safeStorage } = require('electron');
const { shouldBlockUrl, extractHost } = require('./adblock.js');
const { checkForUpdates, downloadReleaseAsset } = require('./updater.js');
const cybercloud = require('./cybercloud.js');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const zlib = require('zlib');
const { pathToFileURL } = require('url');

// Layout constants — keep strictly synced with index.html CSS
const TOP_HEIGHT_WITH_BM = 113; // 36px tab/title bar + 44px nav bar + 30px bookmarks bar + 3px progress bar
const TOP_HEIGHT_NO_BM = 83;    // 36px tab/title bar + 44px nav bar + 3px progress bar
const FIND_BAR_HEIGHT = 38;     // Inline find-in-page bar height when open
const SIDEBAR_WIDTH = 0;        // Left sidebar removed — full-width WebContentsView
const DRAWER_WIDTH = 272;       // Slide-out Bookmarks / Downloads / Extensions / Media / Settings drawer width
const SEARCH_ENGINES = {
  google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  duckduckgo: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  brave: (q) => `https://search.brave.com/search?q=${encodeURIComponent(q)}`,
  bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`
};

const ICON_PATH = path.join(__dirname, 'icons', '256.png');
const WEBOS_PATH = path.join(__dirname, 'webos.html');
const WEBOS_URL = pathToFileURL(WEBOS_PATH).toString();
const WEBOS_URL_LOWER = WEBOS_URL.toLowerCase();
const PDF_EDITOR_URL = pathToFileURL(path.join(__dirname, 'pdf-editor.html')).toString();
const FILE_VIEWER_URL = pathToFileURL(path.join(__dirname, 'file-viewer.html')).toString();
const MAILTO_URL = pathToFileURL(path.join(__dirname, 'mailto.html')).toString();
const PASSWORDS_URL = pathToFileURL(path.join(__dirname, 'passwords.html')).toString();

const BLOCKED_IMAGE_EXTS = new Set([
  '.jpg', '.jpeg', '.png', '.avif', '.gif', '.webp', '.bmp', '.ico', '.tiff', '.tif', '.svg', '.heic', '.heif'
]);
const HTML_EXTS = new Set(['.html', '.htm', '.xhtml']);
const MEDIA_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.mp4', '.webm', '.mov', '.mkv']);
const TEXT_EXTS = new Set([
  '.txt', '.md', '.json', '.xml', '.csv', '.log', '.js', '.ts', '.css', '.py', '.c', '.cpp', '.h',
  '.java', '.rs', '.go', '.sh', '.bat', '.ini', '.yaml', '.yml', '.sql', '.toml', '.env'
]);

function isBlockedImagePath(rawPathOrUrl) {
  if (!rawPathOrUrl || typeof rawPathOrUrl !== 'string') return false;
  let clean = rawPathOrUrl.trim().split(/[?#]/)[0];
  if (/^file:\/\//i.test(clean)) {
    try { clean = decodeURIComponent(clean); } catch {}
  }
  const ext = path.extname(clean).toLowerCase();
  return BLOCKED_IMAGE_EXTS.has(ext);
}

function isToolPageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const base = url.toLowerCase().split(/[?#]/)[0];
  return (
    base.endsWith('/pdf-editor.html') ||
    base.endsWith('/file-viewer.html') ||
    base.endsWith('/mailto.html') ||
    base.endsWith('/passwords.html') ||
    base.endsWith('/error.html')
  );
}

const ERROR_PAGE_URL = pathToFileURL(path.join(__dirname, 'error.html')).toString();
const HTTP_ERROR_CODES = new Set([403, 404, 500, 502, 503, 504]);

function isErrorPageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return url.toLowerCase().split(/[?#]/)[0].endsWith('/error.html');
}

function describeHttpError(statusCode) {
  switch (statusCode) {
    case 403: return { title: 'Access Denied', message: 'The server refused to serve this page (403 Forbidden).', tip: 'Verify you have permission to view this resource or sign in first.' };
    case 404: return { title: 'Page Not Found', message: 'The requested page does not exist on this server (404 Not Found).', tip: 'Check the URL spelling or return to the site homepage.' };
    case 500: return { title: 'Server Error', message: 'The website encountered an internal error (500 Internal Server Error).', tip: 'Wait a moment and try reloading the page.' };
    case 502: return { title: 'Bad Gateway', message: 'The server received an invalid response from an upstream host (502 Bad Gateway).', tip: 'The site may be restarting or overloaded. Try again shortly.' };
    case 503: return { title: 'Service Unavailable', message: 'The server is temporarily unable to handle this request (503 Service Unavailable).', tip: 'The site may be down for maintenance. Try again in a few minutes.' };
    case 504: return { title: 'Gateway Timeout', message: 'The server took too long to respond (504 Gateway Timeout).', tip: 'Try reloading the page in a moment.' };
    default: return { title: `HTTP Error ${statusCode}`, message: `The server returned status code ${statusCode}.`, tip: 'Try reloading the page.' };
  }
}

function describeNetworkError(errorCode, errorDescription) {
  const desc = String(errorDescription || 'ERR_FAILED');
  if (errorCode === -105 || desc.includes('NAME_NOT_RESOLVED')) {
    return { title: 'Site Not Found', message: 'The domain name could not be resolved.', tip: 'Check the address spelling or verify your internet connection.' };
  }
  if (errorCode === -106 || desc.includes('INTERNET_DISCONNECTED')) {
    return { title: 'No Internet Connection', message: 'TailstrikeBrowser could not reach the network.', tip: 'Check Wi-Fi, Ethernet, or proxy settings and try again.' };
  }
  if (errorCode === -102 || desc.includes('CONNECTION_REFUSED')) {
    return { title: 'Connection Refused', message: 'The server actively refused the connection.', tip: 'Confirm the server is running and accepts connections on this port.' };
  }
  if (errorCode === -118 || desc.includes('TIMED_OUT')) {
    return { title: 'Connection Timed Out', message: 'The server took too long to respond.', tip: 'Check your connection speed or try again later.' };
  }
  if (errorCode === -200 || errorCode === -201 || errorCode === -202 || errorCode === -207 || desc.includes('CERT')) {
    return { kind: 'ssl', title: 'Connection Is Not Private', message: `TailstrikeBrowser blocked this page due to a certificate issue (${desc}).`, tip: 'Only visit trusted sites with valid HTTPS certificates.' };
  }
  return { title: 'This page could not be reached', message: `Failed to load the page (${desc}).`, tip: 'Check your connection, verify the URL spelling, or try again.' };
}

function buildErrorPageUrl({ kind = 'network', code = 'ERR_FAILED', label = '', title = '', message = '', url = '', tip = '' }) {
  const params = new URLSearchParams({
    kind: String(kind || 'network'),
    code: String(code || 'ERR_FAILED'),
    title: String(title || 'This page could not be reached'),
    message: String(message || 'TailstrikeBrowser could not load this page.'),
    url: String(url || ''),
    tip: String(tip || 'Try again in a moment.')
  });
  if (label) params.set('label', String(label));
  return `${ERROR_PAGE_URL}?${params.toString()}`;
}

function showTabErrorPage(tab, wc, info) {
  if (!tab || !wc || wc.isDestroyed()) return;
  const failUrl = info.url || tab.url || '';
  if (failUrl && !isErrorPageUrl(failUrl)) {
    tab.errorDisplayUrl = failUrl;
    tab.url = failUrl;
  }
  tab.loading = false;
  tab.title = info.title || 'Error';
  const errUrl = buildErrorPageUrl({ ...info, url: failUrl });
  wc.loadURL(errUrl).catch(() => {});
  emitState();
}

let splashWindow = null;
let splashDone = false;
let splashFailsafeTimer = null;

function closeSplashAndRevealMain() {
  if (splashDone) return;
  splashDone = true;
  if (splashFailsafeTimer) {
    clearTimeout(splashFailsafeTimer);
    splashFailsafeTimer = null;
  }
  if (splashWindow && !splashWindow.isDestroyed()) {
    try { splashWindow.close(); } catch {}
  }
  splashWindow = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (splashDone || !splashWindow) mainWindow.show();
    mainWindow.focus();
    if (!startupComplete) finishStartup();
  }
}


function getGifDurationMs(filePath) {
  const FALLBACK_MS = 3000;
  try {
    if (!filePath || !fs.existsSync(filePath)) return FALLBACK_MS;
    const stat = fs.statSync(filePath);
    if (stat.size < 14) return FALLBACK_MS;
    const maxBytes = 64 * 1024 * 1024;
    const buf = stat.size <= maxBytes
      ? fs.readFileSync(filePath)
      : (() => {
          const fd = fs.openSync(filePath, 'r');
          try {
            const b = Buffer.allocUnsafe(maxBytes);
            fs.readSync(fd, b, 0, maxBytes, 0);
            return b;
          } finally {
            fs.closeSync(fd);
          }
        })();

    const header = buf.toString('ascii', 0, 6);
    if (header !== 'GIF87a' && header !== 'GIF89a') return FALLBACK_MS;

    let offset = 10;
    const packed = buf[offset];
    offset += 3; // packed + bg color index + pixel aspect ratio
    if (packed & 0x80) {
      const gctSize = 3 * (1 << ((packed & 0x07) + 1));
      offset += gctSize;
    }

    let totalMs = 0;
    let frameCount = 0;
    let pendingDelayMs = 100;

    const skipSubBlocks = () => {
      while (offset < buf.length) {
        const size = buf[offset++];
        if (size === 0) break;
        offset += size;
      }
    };

    while (offset < buf.length) {
      const blockId = buf[offset++];
      if (blockId === 0x3b) break; // Trailer

      if (blockId === 0x21) {
        // Extension block
        if (offset >= buf.length) break;
        const label = buf[offset++];
        if (label === 0xf9 && offset + 5 <= buf.length) {
          const blockSize = buf[offset++];
          if (blockSize === 4) {
            const delayCs = buf.readUInt16LE(offset + 1);
            const rawMs = delayCs * 10;
            pendingDelayMs = rawMs < 20 ? 100 : rawMs;
            offset += 4;
            if (offset < buf.length && buf[offset] === 0) offset++;
            else skipSubBlocks();
          } else {
            offset += blockSize;
            skipSubBlocks();
          }
        } else {
          skipSubBlocks();
        }
      } else if (blockId === 0x2c) {
        // Image Descriptor
        if (offset + 9 > buf.length) break;
        const imgPacked = buf[offset + 8];
        offset += 9;
        if (imgPacked & 0x80) {
          const lctSize = 3 * (1 << ((imgPacked & 0x07) + 1));
          offset += lctSize;
        }
        if (offset >= buf.length) break;
        offset += 1; // LZW minimum code size
        skipSubBlocks();
        totalMs += pendingDelayMs;
        frameCount++;
        pendingDelayMs = 100;
      } else {
        break;
      }
    }

    if (frameCount === 0 || totalMs <= 0) return FALLBACK_MS;
    return Math.min(15000, Math.max(800, totalMs));
  } catch {
    return FALLBACK_MS;
  }
}

function resolveSplashGifInfo() {
  const candidates = [
    path.join(__dirname, 'icons', 'splash.gif'),
    process.resourcesPath ? path.join(process.resourcesPath, 'icons', 'splash.gif') : '',
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'icons', 'splash.gif') : '',
    process.execPath ? path.join(path.dirname(process.execPath), 'icons', 'splash.gif') : '',
    process.execPath ? path.join(path.dirname(process.execPath), 'splash.gif') : ''
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).size > 0) {
        return {
          path: p,
          url: pathToFileURL(p).toString(),
          durationMs: getGifDurationMs(p)
        };
      }
    } catch {}
  }
  return { path: null, url: null, durationMs: 3000 };
}

function resolveSplashGifUrl() {
  return resolveSplashGifInfo().url;
}

function createSplashWindow() {
  splashDone = false;
  splashWindow = new BrowserWindow({
    width: 640,
    height: 440,
    frame: false,
    transparent: false,
    resizable: false,
    movable: false,
    center: true,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#03080d',
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, 'splash-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  const gifInfo = resolveSplashGifInfo();
  const query = {};
  if (gifInfo.url) query.gif = gifInfo.url;
  query.dur = String(gifInfo.durationMs || 3000);
  splashWindow.loadFile(path.join(__dirname, 'splash.html'), { query });
  splashWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.show();
  });
  splashWindow.on('closed', () => {
    splashWindow = null;
    if (!splashDone) closeSplashAndRevealMain();
  });
  splashFailsafeTimer = setTimeout(closeSplashAndRevealMain, Math.max(2500, (gifInfo.durationMs || 3000) + 1400));
}


function showToast(msg) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('ui:toast', String(msg || ''));
  }
}

function fileUrlToLocalPath(fileUrl) {
  try {
    const { fileURLToPath } = require('url');
    return fileURLToPath(fileUrl);
  } catch {
    return null;
  }
}

function buildMailtoTabUrl(rawMailto) {
  return `${MAILTO_URL}?url=${encodeURIComponent(String(rawMailto || ''))}`;
}

function buildPdfStudioUrl(pdfUrl, mode) {
  const qs = new URLSearchParams();
  if (pdfUrl) qs.set('src', String(pdfUrl));
  if (mode) qs.set('mode', String(mode));
  const q = qs.toString();
  return `${PDF_EDITOR_URL}${q ? '?' + q : ''}`;
}

function buildFileViewerUrl(filePath) {
  return `${FILE_VIEWER_URL}?path=${encodeURIComponent(String(filePath || ''))}`;
}

function openLocalFileRouted(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return { ok: false, error: 'Invalid path' };
  const filePath = /^file:\/\//i.test(rawPath) ? fileUrlToLocalPath(rawPath) : path.resolve(rawPath.trim().replace(/^["']|["']$/g, ''));
  if (!filePath || !fs.existsSync(filePath)) {
    return { ok: false, error: 'File not found' };
  }
  const ext = path.extname(filePath).toLowerCase();
  if (BLOCKED_IMAGE_EXTS.has(ext)) {
    showToast('Image files are not opened by TailstrikeBrowser');
    return { ok: false, blocked: true, error: 'Image files are not opened by TailstrikeBrowser' };
  }
  const fileUrl = pathToFileURL(filePath).toString();
  if (HTML_EXTS.has(ext)) {
    createTab(fileUrl, { active: true });
    return { ok: true, kind: 'html' };
  }
  if (ext === '.pdf') {
    createTab(fileUrl, { active: true, title: path.basename(filePath) });
    return { ok: true, kind: 'pdf' };
  }
  if (MEDIA_EXTS.has(ext)) {
    activeDrawer = 'media';
    layoutActiveView();
    emitState();
    const mimeMap = {
      '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
      '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.aac': 'audio/aac',
      '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska'
    };
    const isVideo = ['.mp4', '.webm', '.mov', '.mkv'].includes(ext);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('media:load-webos-file', {
        name: path.basename(filePath),
        mimeType: mimeMap[ext] || (isVideo ? 'video/mp4' : 'audio/mpeg'),
        isVideo,
        url: fileUrl,
        filePath
      });
    }
    return { ok: true, kind: 'media' };
  }
  createTab(buildFileViewerUrl(filePath), { active: true, title: path.basename(filePath) });
  return { ok: true, kind: 'text' };
}

const DEFAULT_BOOKMARKS = [
  { title: 'GitHub', url: 'https://github.com', tag: 'CODE' },
  { title: 'YouTube', url: 'https://www.youtube.com', tag: 'MEDIA' },
  { title: 'Wikipedia', url: 'https://www.wikipedia.org', tag: 'WIKI' },
  { title: 'Reddit', url: 'https://www.reddit.com', tag: 'FEED' },
  { title: 'DuckDuckGo', url: 'https://duckduckgo.com', tag: 'SEARCH' },
  { title: 'MDN Docs', url: 'https://developer.mozilla.org', tag: 'DOCS' }
];

const PROFILE_COLORS = ['#00f5d4', '#00d4c8', '#14b8a6', '#2563eb', '#3b82f6'];

const MAX_CLOSED_TABS = 20;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 3.0;
const ZOOM_STEP = 0.1;

let mainWindow = null;
const detachedWindows = new Set();
let profilePopupWindow = null;
let adblockPopupWindow = null;
let memoryPopupWindow = null;
let savePasswordPopupWindow = null;
let pendingPasswordOffer = null;
let contextMenuWindow = null;
let contextMenuActions = new Map();
let tabs = [];
let activeTabId = null;

// ---- Multi-Window Registry (supports multiple independent full BrowserWindows) ----
const browserWindowRegistry = new Map(); // winId -> { id, win, tabs, activeTabId, closedTabs, splitTabId, findBarOpen, activeDrawer, omniboxPopupWindow, omniboxState }
let activeWinCtxId = null;

function saveCurrentWindowContext() {
  if (activeWinCtxId == null) return;
  const ctx = browserWindowRegistry.get(activeWinCtxId);
  if (!ctx) return;
  ctx.win = mainWindow;
  ctx.tabs = tabs;
  ctx.activeTabId = activeTabId;
  ctx.closedTabs = closedTabs;
  ctx.splitTabId = splitTabId;
  ctx.findBarOpen = findBarOpen;
  ctx.activeDrawer = activeDrawer;
  ctx.omniboxPopupWindow = omniboxPopupWindow;
  ctx.omniboxState = omniboxState;
}

function activateWindowContext(winId) {
  if (winId == null || !browserWindowRegistry.has(winId)) return false;
  if (activeWinCtxId === winId) return true;
  saveCurrentWindowContext();
  const ctx = browserWindowRegistry.get(winId);
  activeWinCtxId = winId;
  mainWindow = ctx.win;
  tabs = ctx.tabs;
  activeTabId = ctx.activeTabId;
  closedTabs = ctx.closedTabs;
  splitTabId = ctx.splitTabId;
  findBarOpen = ctx.findBarOpen;
  activeDrawer = ctx.activeDrawer;
  omniboxPopupWindow = ctx.omniboxPopupWindow;
  omniboxState = ctx.omniboxState;
  return true;
}

function activateContextForSender(sender) {
  if (!sender || typeof sender.id !== 'number') return false;
  for (const [id, ctx] of browserWindowRegistry.entries()) {
    if (ctx.win && !ctx.win.isDestroyed()) {
      if (ctx.win.webContents && !ctx.win.webContents.isDestroyed() && ctx.win.webContents.id === sender.id) {
        return activateWindowContext(id);
      }
      if (ctx.omniboxPopupWindow && !ctx.omniboxPopupWindow.isDestroyed() && ctx.omniboxPopupWindow.webContents && ctx.omniboxPopupWindow.webContents.id === sender.id) {
        return activateWindowContext(id);
      }
    }
  }
  return false;
}

function broadcastSettingsToAllWindows() {
  const prevId = activeWinCtxId;
  for (const [id, ctx] of browserWindowRegistry.entries()) {
    if (ctx.win && !ctx.win.isDestroyed() && !ctx.win.webContents.isDestroyed()) {
      activateWindowContext(id);
      layoutActiveView();
      emitState();
    }
  }
  if (prevId != null && browserWindowRegistry.has(prevId)) activateWindowContext(prevId);
}

// Wrap ipcMain.handle / ipcMain.on to route each window's IPC to its own BrowserWindow context
const _origIpcHandle = ipcMain.handle.bind(ipcMain);
const _origIpcOn = ipcMain.on.bind(ipcMain);
ipcMain.handle = (channel, listener) => _origIpcHandle(channel, (event, ...args) => {
  activateContextForSender(event && event.sender);
  return listener(event, ...args);
});
ipcMain.on = (channel, listener) => _origIpcOn(channel, (event, ...args) => {
  activateContextForSender(event && event.sender);
  return listener(event, ...args);
});

let nextTabId = 1;
let activeDrawer = null; // null | 'bookmarks' | 'history' | 'downloads' | 'extensions' | 'media' | 'settings'
let startupComplete = false;
let startupFallbackTimer = null;
let findBarOpen = false;
let findResult = { activeMatchOrdinal: 0, matches: 0 };
let closedTabs = []; // Stack of { url, title }
let downloads = [];  // Array of tracked download metadata
let downloadItems = new Map();
let nextDownloadId = 1;
let webosStripFrames = true;
let settings = {
  showBookmarksBar: true,
  lowGlow: false,
  colorEmphasis: 'balanced', // 'balanced' | 'teal' | 'cobalt'
  searchEngine: 'google',    // 'google' | 'duckduckgo' | 'brave' | 'bing'
  startupMode: 'newtab',     // 'newtab' | 'restore'
  webosStripFrames: true,
  widevineEnabled: true,
  widevineCdmPath: '',
  adblockEnabled: true,
  adblockWhitelist: [],
  hibernateIdleMinutes: 0,
  updateRepo: '',
  autoCheckUpdates: false,
  neverSaveSites: [],
  googleSignInCompat: true,
  toolbarItems: {
    adblock: false,
    ram: false,
    split: false,
    reader: false,
    capture: false,
    passwords: false,
    media: false,
    extensions: false,
    downloads: false
  }
};

function getTopHeight() {
  return settings.showBookmarksBar ? TOP_HEIGHT_WITH_BM : TOP_HEIGHT_NO_BM;
}

// Extensions state (persisted in userData/extensions.json)
let extensionsList = []; // [{ id, name, version, path, enabled, source, loadedId }]
const configuredSessionObjects = new Map(); // partitionKey -> Electron.Session

// Media boost state (0–500%)
let activeBoostPercent = 100;
const webosMediaByProfile = new Map(); // profileId -> [{ path, name, mimeType, isVideo }]

// Profiles state (each profile uses its own isolated persist:profile-<id> partition)
let profiles = [];
let activeProfileId = 'default';
const configuredSessions = new Set();

function dataFile(name) {
  return path.join(app.getPath('userData'), name);
}

function readJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch {
    // Ignore read/parse errors
  }
  return fallback;
}

function writeJson(filePath, value) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
  } catch {
    // Ignore persistence failures on read-only environments
  }
}

function getActiveProfile() {
  return profiles.find((p) => p.id === activeProfileId) || profiles[0] || null;
}

function loadSettings() {
  const legacy = readJson(dataFile('gx-settings.json'), {});
  const cfg = readJson(dataFile('settings.json'), {});
  const merged = { ...legacy, ...cfg };
  if (typeof merged.showBookmarksBar === 'boolean') settings.showBookmarksBar = merged.showBookmarksBar;
  if (typeof merged.lowGlow === 'boolean') settings.lowGlow = merged.lowGlow;
  if (['balanced', 'teal', 'cobalt'].includes(merged.colorEmphasis)) settings.colorEmphasis = merged.colorEmphasis;
  if (Object.prototype.hasOwnProperty.call(SEARCH_ENGINES, merged.searchEngine)) settings.searchEngine = merged.searchEngine;
  if (['newtab', 'restore'].includes(merged.startupMode)) settings.startupMode = merged.startupMode;
  if (typeof merged.widevineEnabled === 'boolean') settings.widevineEnabled = merged.widevineEnabled;
  if (typeof merged.widevineCdmPath === 'string') settings.widevineCdmPath = merged.widevineCdmPath;
  if (typeof merged.adblockEnabled === 'boolean') settings.adblockEnabled = merged.adblockEnabled;
  if (Array.isArray(merged.adblockWhitelist)) settings.adblockWhitelist = merged.adblockWhitelist.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);
  if (typeof merged.hibernateIdleMinutes === 'number' && Number.isFinite(merged.hibernateIdleMinutes)) settings.hibernateIdleMinutes = merged.hibernateIdleMinutes;
  if (typeof merged.updateRepo === 'string') settings.updateRepo = merged.updateRepo.trim();
  if (typeof merged.autoCheckUpdates === 'boolean') settings.autoCheckUpdates = merged.autoCheckUpdates;
  if (Array.isArray(merged.neverSaveSites)) settings.neverSaveSites = merged.neverSaveSites.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);
  if (typeof merged.webosStripFrames === 'boolean') {
    settings.webosStripFrames = merged.webosStripFrames;
    webosStripFrames = merged.webosStripFrames;
  }
}

function saveSettings() {
  settings.webosStripFrames = webosStripFrames;
  writeJson(dataFile('settings.json'), settings);
}

// =========================================================
// Per-profile Browsing History (userData/history-<profileId>.json)
// =========================================================
const MAX_HISTORY_ENTRIES = 1000;
const HISTORY_DEDUP_MS = 10000;
const historyByProfile = new Map(); // profileId -> [{ id, url, title, favicon, visitedAt }]

function safeHistoryProfileId(profileId) {
  return String(profileId || 'default').replace(/[^a-z0-9_-]/gi, '_');
}

function historyFilePath(profileId) {
  return dataFile(`history-${safeHistoryProfileId(profileId)}.json`);
}

function isRecordableHistoryUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (isWebOSUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeHistoryFavicon(fav) {
  if (!fav || typeof fav !== 'string') return null;
  if (/^https?:\/\//i.test(fav) || /^data:image\//i.test(fav)) {
    return fav.length < 32768 ? fav : null;
  }
  return null;
}

function loadProfileHistory(profileId) {
  const pid = profileId || activeProfileId || 'default';
  if (historyByProfile.has(pid)) return historyByProfile.get(pid);
  const loaded = readJson(historyFilePath(pid), []);
  const list = Array.isArray(loaded)
    ? loaded.filter((e) => e && typeof e.url === 'string' && isRecordableHistoryUrl(e.url)).slice(0, MAX_HISTORY_ENTRIES)
    : [];
  historyByProfile.set(pid, list);
  return list;
}

function saveProfileHistory(profileId) {
  const pid = profileId || activeProfileId || 'default';
  const list = loadProfileHistory(pid);
  writeJson(historyFilePath(pid), list);
}

function deleteProfileHistoryFile(profileId) {
  const pid = profileId || 'default';
  historyByProfile.delete(pid);
  try {
    const fp = historyFilePath(pid);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
  } catch {
    // Ignore file unlink errors
  }
}

function emitHistoryUpdated() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
  mainWindow.webContents.send('history:updated', loadProfileHistory(activeProfileId));
}

function recordHistoryVisit(url, title, favicon) {
  if (!isRecordableHistoryUrl(url)) return;
  const pid = activeProfileId || 'default';
  const list = loadProfileHistory(pid);
  const now = Date.now();
  const cleanTitle = (title && String(title).trim()) || url;
  const cleanFav = sanitizeHistoryFavicon(favicon);

  if (list.length > 0 && list[0].url === url && (now - (list[0].visitedAt || 0)) < HISTORY_DEDUP_MS) {
    list[0].visitedAt = now;
    if (cleanTitle && cleanTitle !== url) list[0].title = cleanTitle;
    if (cleanFav) list[0].favicon = cleanFav;
  } else {
    list.unshift({
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      url,
      title: cleanTitle,
      favicon: cleanFav,
      visitedAt: now
    });
    if (list.length > MAX_HISTORY_ENTRIES) {
      list.length = MAX_HISTORY_ENTRIES;
    }
  }
  saveProfileHistory(pid);
  emitHistoryUpdated();
}

function updateLatestHistoryMeta(url, { title, favicon } = {}) {
  if (!isRecordableHistoryUrl(url)) return;
  const pid = activeProfileId || 'default';
  const list = loadProfileHistory(pid);
  if (!list.length || list[0].url !== url) return;
  let changed = false;
  if (title && String(title).trim() && list[0].title !== String(title).trim()) {
    list[0].title = String(title).trim();
    changed = true;
  }
  const cleanFav = sanitizeHistoryFavicon(favicon);
  if (cleanFav && list[0].favicon !== cleanFav) {
    list[0].favicon = cleanFav;
    changed = true;
  }
  if (changed) {
    saveProfileHistory(pid);
    emitHistoryUpdated();
  }
}

// =========================================================
// Chrome Web Store CRX Download, Pure-Node ZIP Extractor & Loader
// =========================================================
const EXT_ID_RE = /^[a-p]{32}$/i;
const MAX_CRX_BYTES = 80 * 1024 * 1024; // 80 MB safety cap

function extensionsRootDir() {
  const dir = path.join(app.getPath('userData'), 'extensions');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function loadExtensionsMetadata() {
  const parsed = readJson(dataFile('extensions.json'), []);
  if (!Array.isArray(parsed)) {
    extensionsList = [];
    return;
  }
  extensionsList = parsed
    .filter((e) => e && typeof e.id === 'string' && typeof e.path === 'string')
    .map((e) => ({
      id: e.id,
      name: typeof e.name === 'string' && e.name.trim() ? e.name.trim() : e.id,
      version: typeof e.version === 'string' ? e.version : '0.0.0',
      path: e.path,
      enabled: e.enabled !== false,
      source: e.source === 'unpacked' ? 'unpacked' : 'store',
      loadedId: null
    }));
}

function saveExtensionsMetadata() {
  const clean = extensionsList.map(({ id, name, version, path: extPath, enabled, source }) => ({
    id,
    name,
    version,
    path: extPath,
    enabled: Boolean(enabled),
    source
  }));
  writeJson(dataFile('extensions.json'), clean);
}

function extractExtensionId(rawInput) {
  const s = String(rawInput || '').trim();
  if (!s) return null;
  if (EXT_ID_RE.test(s)) return s.toLowerCase();
  try {
    const u = new URL(s);
    const parts = u.pathname.split('/').filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) {
      if (EXT_ID_RE.test(parts[i])) return parts[i].toLowerCase();
    }
    const idParam = u.searchParams.get('id');
    if (idParam && EXT_ID_RE.test(idParam)) return idParam.toLowerCase();
  } catch {
    const match = s.match(/([a-p]{32})/i);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

function downloadBuffer(url, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    if (redirectsLeft < 0) {
      reject(new Error('Too many redirects while downloading CRX.'));
      return;
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error('Invalid download URL.'));
      return;
    }
    const mod = parsed.protocol === 'http:' ? http : https;
    const req = mod.get(
      parsed,
      { headers: { 'User-Agent': 'Mozilla/5.0 TailstrikeBrowser' }, timeout: 25000 },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          downloadBuffer(nextUrl, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Google CRX endpoint returned HTTP ${res.statusCode}.`));
          return;
        }
        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > MAX_CRX_BYTES) {
            req.destroy(new Error('Extension package exceeds 80 MB limit.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }
    );
    req.on('timeout', () => req.destroy(new Error('Download timed out.')));
    req.on('error', reject);
  });
}

function stripCrxHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) {
    throw new Error('Downloaded file is empty or truncated.');
  }
  // Already a raw ZIP
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    return buf;
  }
  const magic = buf.toString('ascii', 0, 4);
  if (magic !== 'Cr24') {
    throw new Error('Invalid CRX header (expected Cr24).');
  }
  const version = buf.readUInt32LE(4);
  let headerLen = 0;
  if (version === 2) {
    const pubKeyLen = buf.readUInt32LE(8);
    const sigLen = buf.readUInt32LE(12);
    headerLen = 16 + pubKeyLen + sigLen;
  } else if (version === 3) {
    const protoLen = buf.readUInt32LE(8);
    headerLen = 12 + protoLen;
  } else {
    throw new Error(`Unsupported CRX version: ${version}.`);
  }
  if (headerLen >= buf.length) {
    throw new Error('Corrupt CRX header length.');
  }
  return buf.subarray(headerLen);
}

function extractZipToDir(zipBuf, destDir) {
  // Locate End of Central Directory (0x06054b50)
  const minPos = Math.max(0, zipBuf.length - 65558);
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= minPos; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP payload: End of Central Directory not found.');
  }
  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  const resolvedDest = path.resolve(destDir);

  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > zipBuf.length || zipBuf.readUInt32LE(pos) !== 0x02014b50) {
      break;
    }
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(pos + 42);
    const entryName = zipBuf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    // Prevent Zip Slip traversal
    const targetPath = path.resolve(resolvedDest, entryName);
    if (!targetPath.startsWith(resolvedDest + path.sep) && targetPath !== resolvedDest) {
      continue;
    }
    if (entryName.endsWith('/')) {
      fs.mkdirSync(targetPath, { recursive: true });
      continue;
    }

    if (localHeaderOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);

    let outData;
    if (method === 0) {
      outData = compData;
    } else if (method === 8) {
      outData = zlib.inflateRawSync(compData);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) in ${entryName}.`);
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, outData);
  }
}

async function loadExtIntoSession(ses, extPath) {
  if (ses.extensions && typeof ses.extensions.loadExtension === 'function') {
    return ses.extensions.loadExtension(extPath, { allowFileAccess: true });
  }
  if (typeof ses.loadExtension === 'function') {
    return ses.loadExtension(extPath, { allowFileAccess: true });
  }
  throw new Error('This Electron build does not expose loadExtension.');
}

function removeExtFromSession(ses, loadedId) {
  if (!loadedId) return;
  try {
    if (ses.extensions && typeof ses.extensions.removeExtension === 'function') {
      ses.extensions.removeExtension(loadedId);
    } else if (typeof ses.removeExtension === 'function') {
      ses.removeExtension(loadedId);
    }
  } catch {
    // Ignore if already removed
  }
}

async function loadEnabledExtensionsIntoSession(ses) {
  for (const ext of extensionsList) {
    if (!ext.enabled || !fs.existsSync(ext.path)) continue;
    try {
      const loaded = await loadExtIntoSession(ses, ext.path);
      if (loaded && loaded.id) ext.loadedId = loaded.id;
    } catch {
      // Partial MV3/API incompatibilities won't crash startup
    }
  }
}

function readManifestInfo(extPath, fallbackId) {
  const manifestPath = path.join(extPath, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('manifest.json not found in extension folder.');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const rawName = typeof manifest.name === 'string' && manifest.name.trim()
    ? manifest.name.trim()
    : fallbackId;
  const name = rawName.startsWith('__MSG_') ? fallbackId : rawName;
  const version = typeof manifest.version === 'string' ? manifest.version : '1.0.0';
  return { name, version };
}

// =========================================================
// Web Audio 500% Volume Boost Injection
// =========================================================
function buildBoostScript(percent) {
  const level = Math.max(0, Math.min(5, Number(percent) / 100));
  return `(() => {
    try {
      const TARGET_LEVEL = ${level.toFixed(3)};
      const DRM_HOSTS = [
        'open.spotify.com',
        'netflix.com',
        'disneyplus.com',
        'hulu.com',
        'primevideo.com',
        'max.com',
        'music.apple.com'
      ];
      const host = (window.location && window.location.hostname ? window.location.hostname : '').toLowerCase();
      const isDrmHost = DRM_HOSTS.some((d) => host === d || host.endsWith('.' + d));

      const collectMedia = (root, out) => {
        if (!root) return;
        try {
          if (root.querySelectorAll) {
            root.querySelectorAll('audio, video').forEach((el) => out.push(el));
            root.querySelectorAll('*').forEach((node) => {
              if (node && node.shadowRoot) collectMedia(node.shadowRoot, out);
            });
          }
        } catch (_) {}
      };

      if (!window.__cyberAudioBooster) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const state = {
          ctx: null,
          gain: null,
          comp: null,
          level: TARGET_LEVEL,
          hooked: new WeakMap(),
          drmElements: new WeakSet(),
          drmProtected: isDrmHost,
          count: 0,
          ensureCtx: () => {
            if (state.ctx || !AudioCtx) return state.ctx;
            const ctx = new AudioCtx();
            const gainNode = ctx.createGain();
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -1;
            comp.knee.value = 0;
            comp.ratio.value = 20;
            comp.attack.value = 0.003;
            comp.release.value = 0.1;
            gainNode.connect(comp);
            comp.connect(ctx.destination);
            state.ctx = ctx;
            state.gain = gainNode;
            state.comp = comp;
            return ctx;
          },
          resumeCtx: () => {
            if (state.ctx && state.ctx.state === 'suspended') {
              try {
                const p = state.ctx.resume();
                if (p && typeof p.catch === 'function') p.catch(() => {});
              } catch (_) {}
            }
          },
          isElementDrm: (el) => {
            if (isDrmHost || state.drmElements.has(el)) return true;
            try {
              if (el && el.mediaKeys) return true;
            } catch (_) {}
            return false;
          },
          applyGain: () => {
            const lvl = state.level;
            const gVal = lvl > 1 ? lvl : 1;
            if (state.gain) {
              try {
                state.gain.gain.setValueAtTime(gVal, state.ctx.currentTime || 0);
              } catch (_) {
                state.gain.gain.value = gVal;
              }
            }
          },
          scan: () => {
            const list = [];
            collectMedia(document, list);
            let drmSeen = isDrmHost;
            const lvl = state.level;
            const nativeVol = Math.min(1, Math.max(0, lvl));

            for (const el of list) {
              if (!el) continue;

              // CRITICAL: never call createMediaElementSource on DRM/Widevine EME elements
              if (state.isElementDrm(el)) {
                drmSeen = true;
                try { el.volume = nativeVol; } catch (_) {}
                continue;
              }

              // For non-DRM elements: <=100% uses native volume + gain 1.0; >100% uses volume 1.0 + gain level
              try { el.volume = lvl > 1 ? 1.0 : nativeVol; } catch (_) {}

              if (state.hooked.has(el)) continue;

              // Only create AudioContext & Web Audio graph when we actually have a non-DRM element to hook
              const ctx = state.ensureCtx();
              if (!ctx || !state.gain) continue;
              try {
                const src = ctx.createMediaElementSource(el);
                src.connect(state.gain);
                state.hooked.set(el, src);
                state.count += 1;
              } catch (_) {
                // Element already connected or cross-origin CORS-restricted; keep safe native volume
              }
            }

            state.drmProtected = drmSeen;
            state.applyGain();
            return {
              hookedCount: state.count,
              totalMedia: list.length,
              drmProtected: drmSeen
            };
          }
        };

        window.__cyberAudioBooster = state;

        // Track any element that fires EME 'encrypted' so we never mute it
        document.addEventListener('encrypted', (e) => {
          if (e && e.target) state.drmElements.add(e.target);
          state.drmProtected = true;
        }, true);

        const wakeAndScan = () => {
          state.scan();
          state.resumeCtx();
        };

        document.addEventListener('play', wakeAndScan, true);
        document.addEventListener('pointerdown', wakeAndScan, true);
        document.addEventListener('keydown', wakeAndScan, true);

        if (typeof MutationObserver === 'function' && document.documentElement) {
          const obs = new MutationObserver(() => state.scan());
          obs.observe(document.documentElement, { childList: true, subtree: true });
        }
      }

      const b = window.__cyberAudioBooster;
      b.level = TARGET_LEVEL;
      const res = b.scan();
      b.resumeCtx();
      return res;
    } catch (_) {
      return { hookedCount: 0, totalMedia: 0, drmProtected: false };
    }
  })();`;
}

async function applyBoostToTab(tab, percent) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) {
    return { hookedCount: 0, totalMedia: 0, drmProtected: false };
  }
  const clamped = Math.max(0, Math.min(500, Math.round(Number(percent) || 0)));
  tab.boostPercent = clamped;
  if (clamped === 100 && !tab._boostInjected) {
    tab.boostInfo = { hookedCount: 0, totalMedia: 0, drmProtected: false };
    return tab.boostInfo;
  }
  tab._boostInjected = true;
  const code = buildBoostScript(clamped);
  let totalHooked = 0;
  let totalMedia = 0;
  let drmProtected = false;

  const wc = tab.view.webContents;
  const frames =
    wc.mainFrame && Array.isArray(wc.mainFrame.framesInSubtree)
      ? wc.mainFrame.framesInSubtree
      : [];

  if (frames.length > 0) {
    for (const frame of frames) {
      try {
        const res = await frame.executeJavaScript(code, true);
        if (res && typeof res === 'object') {
          totalHooked += Number(res.hookedCount) || 0;
          totalMedia += Number(res.totalMedia) || 0;
          if (res.drmProtected) drmProtected = true;
        }
      } catch {
        // Cross-origin or tearing-down frame
      }
    }
  } else {
    try {
      const res = await wc.executeJavaScript(code, true);
      if (res && typeof res === 'object') {
        totalHooked += Number(res.hookedCount) || 0;
        totalMedia += Number(res.totalMedia) || 0;
        if (res.drmProtected) drmProtected = true;
      }
    } catch {
      // Ignore execution errors
    }
  }

  tab.boostInfo = { hookedCount: totalHooked, totalMedia, drmProtected };
  emitState();
  return tab.boostInfo;
}

function loadProfiles() {
  const parsed = readJson(dataFile('profiles.json'), null);
  if (parsed && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
    profiles = parsed.profiles.map((p, idx) => ({
      id: typeof p.id === 'string' && p.id ? p.id : `profile-${idx + 1}`,
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `Profile ${idx + 1}`,
      color: typeof p.color === 'string' && p.color ? p.color : PROFILE_COLORS[idx % PROFILE_COLORS.length],
      bookmarks: Array.isArray(p.bookmarks) ? p.bookmarks : DEFAULT_BOOKMARKS.map((b) => ({ ...b })),
      pinnedTabs: Array.isArray(p.pinnedTabs) ? p.pinnedTabs : [],
      openTabs: Array.isArray(p.openTabs) ? p.openTabs : []
    }));
    activeProfileId = profiles.some((p) => p.id === parsed.activeProfileId)
      ? parsed.activeProfileId
      : profiles[0].id;
    return;
  }

  // Migrate any legacy bookmarks/pinned tabs into the default profile
  const legacyBookmarks = readJson(dataFile('gx-bookmarks.json'), null);
  const legacyPinned = readJson(dataFile('gx-pinned-tabs.json'), []);
  profiles = [
    {
      id: 'default',
      name: 'Main',
      color: '#00d4c8',
      bookmarks: Array.isArray(legacyBookmarks)
        ? legacyBookmarks
        : DEFAULT_BOOKMARKS.map((b) => ({ ...b })),
      pinnedTabs: Array.isArray(legacyPinned) ? legacyPinned : [],
      openTabs: []
    }
  ];
  activeProfileId = 'default';
  saveProfiles();
}

function saveProfiles() {
  writeJson(dataFile('profiles.json'), {
    activeProfileId,
    profiles
  });
}

function snapshotCurrentProfileTabs() {
  const profile = getActiveProfile();
  if (!profile) return;
  profile.pinnedTabs = tabs
    .filter((t) => t.pinned)
    .map((t) => ({ url: t.url || WEBOS_URL, title: isWebOSUrl(t.url) ? 'New Tab' : (t.title || 'New Tab') }));
  profile.openTabs = tabs
    .filter((t) => !t.pinned)
    .map((t) => ({ url: t.url || WEBOS_URL, title: isWebOSUrl(t.url) ? 'New Tab' : (t.title || 'New Tab') }));
  saveProfiles();
}

function isWebOSUrl(url) {
  if (!url) return false;
  const lower = String(url).toLowerCase();
  return (
    lower === 'gx://newtab' ||
    lower === 'about:newtab' ||
    lower === WEBOS_URL_LOWER ||
    lower.startsWith(WEBOS_URL_LOWER + '#') ||
    lower.startsWith(WEBOS_URL_LOWER + '?') ||
    (lower.startsWith('file://') && lower.split(/[?#]/)[0].endsWith('/webos.html'))
  );
}

function normalizeUrl(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input || input === 'gx://newtab' || input === 'about:newtab' || input === 'gx://webos') {
    return WEBOS_URL;
  }

  if (/^mailto:/i.test(input)) {
    return buildMailtoTabUrl(input);
  }

  if (/^(https?|file|ftp):\/\//i.test(input)) {
    return input;
  }

  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/.*)?$/i.test(input)) {
    return `http://${input}`;
  }

  if (!/\s/.test(input) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(input)) {
    return `https://${input}`;
  }

  const builder = SEARCH_ENGINES[settings.searchEngine] || SEARCH_ENGINES.google;
  return builder(input);
}

function sortTabsPinnedFirst() {
  const pinned = tabs.filter((t) => t.pinned);
  const unpinned = tabs.filter((t) => !t.pinned);
  tabs = [...pinned, ...unpinned];
}

function getActiveTab() {
  return tabs.find((t) => t.id === activeTabId) || null;
}

function finishStartup() {
  if (startupComplete) return;
  startupComplete = true;
  setTimeout(focusAddressBar, 60);
  if (startupFallbackTimer) {
    clearTimeout(startupFallbackTimer);
    startupFallbackTimer = null;
  }
  const tab = getActiveTab();
  if (tab && mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.contentView.addChildView(tab.view);
    } catch {
      // Already attached
    }
  }
  layoutActiveView();
  emitState();
}


// =========================================================
// Feature Pack: AdBlock, Hibernation, Split View, Groups,
// Workspaces, Encrypted Passwords, Reader Mode, Capture, Updater
// =========================================================
const GROUP_COLORS = {
  teal: '#00f5d4',
  cobalt: '#3b82f6',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
  violet: '#8b5cf6'
};
const WORKSPACE_DEFS = [
  { id: 'default', name: 'Default' },
  { id: 'work', name: 'Work' },
  { id: 'media', name: 'Media' }
];
const SPLIT_DIVIDER_PX = 6;

let totalAdsBlocked = 0;
let adblockEmitTimer = null;
let hibernateTimer = null;
let splitTabId = null;
let splitRatio = 0.5;
let tabGroups = []; // [{ id, name, color, collapsed }]
let nextGroupId = 1;
let activeWorkspaceId = 'default';
let updaterState = {
  status: 'idle',
  currentVersion: '1.0.0',
  latestVersion: '',
  updateAvailable: false,
  configured: false,
  message: 'Ready to check for updates',
  downloadUrl: '',
  notes: ''
};

function scheduleAdblockEmit() {
  if (adblockEmitTimer) return;
  adblockEmitTimer = setTimeout(() => {
    adblockEmitTimer = null;
    emitState();
  }, 400);
}

function getTabById(tabId) {
  return tabs.find((t) => t.id === tabId) || null;
}

function ensureGroup(name, color = 'teal') {
  const safeColor = Object.prototype.hasOwnProperty.call(GROUP_COLORS, color) ? color : 'teal';
  const id = `grp-${nextGroupId++}`;
  const group = { id, name: String(name || safeColor.charAt(0).toUpperCase() + safeColor.slice(1)), color: safeColor, collapsed: false };
  tabGroups.push(group);
  return group;
}

function pruneEmptyGroups() {
  const used = new Set(tabs.map((t) => t.groupId).filter(Boolean));
  tabGroups = tabGroups.filter((g) => used.has(g.id));
}

function detachViewSafe(view) {
  if (!mainWindow || mainWindow.isDestroyed() || !view) return;
  try { mainWindow.contentView.removeChildView(view); } catch {}
}

function attachViewSafe(view) {
  if (!mainWindow || mainWindow.isDestroyed() || !view) return;
  try { mainWindow.contentView.addChildView(view); } catch {}
}

function hibernateTab(tabId, { force = false } = {}) {
  const tab = getTabById(tabId);
  if (!tab || tab.sleeping) return { ok: false };
  if (tab.id === activeTabId || tab.id === splitTabId) return { ok: false, error: 'Cannot hibernate visible tab' };
  if (!force && tab.pinned) return { ok: false, error: 'Pinned tab skipped' };
  const wc = tab.view && tab.view.webContents;
  if (!wc || wc.isDestroyed()) return { ok: false };
  const curUrl = wc.getURL() || tab.url;
  if (!curUrl || curUrl === 'about:blank' || isWebOSUrl(curUrl) || isToolPageUrl(curUrl)) return { ok: false };

  tab.savedUrl = curUrl;
  tab.savedTitle = tab.title || 'Tab';
  tab.savedFavicon = tab.favicon || null;
  tab.sleeping = true;
  tab.audible = false;
  tab.loading = false;
  try {
    wc.executeJavaScript('window.scrollY || 0', true).then((y) => {
      if (typeof y === 'number' && Number.isFinite(y)) tab.savedScrollY = y;
    }).catch(() => {});
  } catch {}
  wc.loadURL('about:blank').catch(() => {});
  emitState();
  return { ok: true };
}

function wakeTab(tabId) {
  const tab = getTabById(tabId);
  if (!tab || !tab.sleeping) return { ok: false };
  const wc = tab.view && tab.view.webContents;
  if (!wc || wc.isDestroyed()) return { ok: false };
  const restoreUrl = tab.savedUrl || tab.url || WEBOS_URL;
  const restoreScrollY = tab.savedScrollY || 0;
  tab.sleeping = false;
  tab.url = restoreUrl;
  tab.title = tab.savedTitle || tab.title || 'Tab';
  tab.favicon = tab.savedFavicon || tab.favicon || null;
  tab.lastActiveAt = Date.now();
  if (restoreScrollY > 0) {
    wc.once('did-finish-load', () => {
      if (!wc.isDestroyed()) {
        wc.executeJavaScript(`window.scrollTo(0, ${Math.round(restoreScrollY)});`, true).catch(() => {});
      }
    });
  }
  wc.loadURL(restoreUrl).catch(() => {});
  emitState();
  return { ok: true };
}

function sleepIdleTabs({ force = false } = {}) {
  const idleMs = force ? 0 : (Number(settings.hibernateIdleMinutes) || 0) * 60 * 1000;
  if (!force && idleMs <= 0) return { ok: true, count: 0 };
  const now = Date.now();
  let count = 0;
  for (const t of tabs) {
    if (t.id === activeTabId || t.id === splitTabId || t.pinned || t.sleeping || t.audible) continue;
    const last = t.lastActiveAt || now;
    if (force || now - last >= idleMs) {
      const res = hibernateTab(t.id, { force: false });
      if (res.ok) count++;
    }
  }
  return { ok: true, count };
}

function startHibernationLoop() {
  if (hibernateTimer) clearInterval(hibernateTimer);
  hibernateTimer = setInterval(() => {
    try { sleepIdleTabs({ force: false }); } catch {}
  }, 60 * 1000);
}

function getRamMetrics() {
  let totalMb = 0;
  const byPid = new Map();
  try {
    if (typeof app.getAppMetrics === 'function') {
      const metrics = app.getAppMetrics() || [];
      for (const m of metrics) {
        const kb = m && m.memory && typeof m.memory.workingSetSize === 'number' ? m.memory.workingSetSize : 0;
        totalMb += kb / 1024;
        if (m && typeof m.pid === 'number') byPid.set(m.pid, Math.round(kb / 1024));
      }
    }
  } catch {}
  if (totalMb <= 0) {
    try {
      const mem = process.memoryUsage();
      totalMb = (mem && mem.rss ? mem.rss : 0) / (1024 * 1024);
    } catch {}
  }
  const tabMetrics = tabs.map((t) => {
    let mb = t.sleeping ? 2 : 0;
    try {
      if (!t.sleeping && t.view && t.view.webContents && !t.view.webContents.isDestroyed() && typeof t.view.webContents.getOSProcessId === 'function') {
        const pid = t.view.webContents.getOSProcessId();
        mb = byPid.get(pid) || 45;
      }
    } catch {}
    return {
      id: t.id,
      title: isWebOSUrl(t.url) ? 'New Tab' : (t.title || 'Tab'),
      sleeping: Boolean(t.sleeping),
      pinned: Boolean(t.pinned),
      mb: Math.round(mb)
    };
  }).sort((a, b) => b.mb - a.mb);

  return {
    totalMb: Math.round(totalMb),
    sleepingCount: tabs.filter((t) => t.sleeping).length,
    tabCount: tabs.length,
    tabs: tabMetrics.slice(0, 8)
  };
}

// Workspaces persistence per profile
function workspaceFilePath(profileId) {
  return dataFile(`workspaces-${safeHistoryProfileId(profileId)}.json`);
}

function loadWorkspacesData(profileId) {
  const data = readJson(workspaceFilePath(profileId), {});
  return data && typeof data === 'object' ? data : {};
}

function saveCurrentWorkspaceSnapshot() {
  const data = loadWorkspacesData(activeProfileId);
  data[activeWorkspaceId] = {
    tabs: tabs.map((t) => ({
      url: t.sleeping ? (t.savedUrl || WEBOS_URL) : (t.url || WEBOS_URL),
      title: t.sleeping ? (t.savedTitle || t.title || 'New Tab') : (t.title || 'New Tab'),
      pinned: Boolean(t.pinned),
      groupId: t.groupId || null
    })),
    groups: tabGroups.map((g) => ({ ...g }))
  };
  writeJson(workspaceFilePath(activeProfileId), data);
}

function switchWorkspace(targetId) {
  if (!WORKSPACE_DEFS.some((w) => w.id === targetId)) return { ok: false, error: 'Unknown workspace' };
  if (targetId === activeWorkspaceId) return { ok: true, workspaceId: activeWorkspaceId };
  saveCurrentWorkspaceSnapshot();
  const data = loadWorkspacesData(activeProfileId);
  const next = data[targetId] || null;

  // Tear down current tabs cleanly without recording closed history
  splitTabId = null;
  for (const t of [...tabs]) {
    detachViewSafe(t.view);
    if (t.view && t.view.webContents && !t.view.webContents.isDestroyed()) {
      t.view.webContents.close();
    }
  }
  tabs = [];
  activeTabId = null;
  tabGroups = next && Array.isArray(next.groups) ? next.groups.map((g) => ({ ...g })) : [];
  activeWorkspaceId = targetId;

  if (next && Array.isArray(next.tabs) && next.tabs.length > 0) {
    next.tabs.forEach((st, idx) => {
      const created = createTab(st.url || WEBOS_URL, { active: idx === 0, pinned: Boolean(st.pinned), title: st.title || null });
      if (created && st.groupId) created.groupId = st.groupId;
    });
  } else {
    createTab(WEBOS_URL, { active: true });
  }
  pruneEmptyGroups();
  layoutActiveView();
  emitState();
  return { ok: true, workspaceId: activeWorkspaceId };
}

// Local Encrypted Password Manager (safeStorage)
function passwordFilePath(profileId) {
  return dataFile(`passwords-${safeHistoryProfileId(profileId)}.json`);
}

function isSafeStorageReady() {
  try {
    return Boolean(safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable());
  } catch {
    return false;
  }
}

function readPasswordsVault() {
  const fp = passwordFilePath(activeProfileId);
  const raw = readJson(fp, null);
  const canEncrypt = isSafeStorageReady();
  if (!raw || !raw.data) return { encrypted: canEncrypt, entries: [] };
  try {
    const buf = Buffer.from(raw.data, 'base64');
    const jsonStr = raw.encrypted && canEncrypt ? safeStorage.decryptString(buf) : buf.toString('utf8');
    const entries = JSON.parse(jsonStr);
    return { encrypted: Boolean(raw.encrypted && canEncrypt), entries: Array.isArray(entries) ? entries : [] };
  } catch {
    return { encrypted: canEncrypt, entries: [] };
  }
}

function writePasswordsVault(entries) {
  const canEncrypt = isSafeStorageReady();
  const payload = JSON.stringify(entries);
  const buf = canEncrypt ? safeStorage.encryptString(payload) : Buffer.from(payload, 'utf8');
  writeJson(passwordFilePath(activeProfileId), {
    encrypted: canEncrypt,
    updatedAt: Date.now(),
    data: buf.toString('base64')
  });
  return canEncrypt;
}

function isAuthorizedPasswordSender(event) {
  if (!event || !event.sender) return false;
  if (mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents) return true;
  return checkToolSender(event);
}

// Reader Mode overlay script
async function toggleReaderModeOnActiveTab() {
  const tab = getActiveTab();
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false };
  const script = `(() => {
    const existing = document.getElementById('cb-reader-overlay');
    if (existing) { existing.remove(); document.body.style.overflow = ''; return { active: false }; }
    const pickRoot = () => document.querySelector('article') || document.querySelector('main') || document.body;
    const root = pickRoot();
    const title = (document.querySelector('h1')?.innerText || document.title || 'Reader View').trim();
    const blocks = [];
    root.querySelectorAll('h1,h2,h3,p,blockquote,li').forEach((el) => {
      if (el.closest('nav,footer,header,aside,script,style')) return;
      const txt = (el.innerText || '').trim();
      if (txt.length < 20 && el.tagName === 'P') return;
      if (!txt) return;
      const tag = ['H1','H2','H3','BLOCKQUOTE'].includes(el.tagName) ? el.tagName.toLowerCase() : 'p';
      blocks.push({ tag, txt });
    });
    const ov = document.createElement('div');
    ov.id = 'cb-reader-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:#070c16;color:#e6eef8;overflow-y:auto;padding:28px 20px 80px;font-family:"Exo 2",system-ui,sans-serif;';
    ov.innerHTML = \`
      <style>
        #cb-reader-overlay.sepia { background:#f4ecd8 !important; color:#3b2f1e !important; }
        #cb-reader-overlay.light { background:#f8fafc !important; color:#0f172a !important; }
        #cb-reader-overlay.serif .cb-reader-body { font-family: Georgia, "Times New Roman", serif !important; }
        #cb-reader-bar { position:sticky;top:0;max-width:760px;margin:0 auto 28px;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:10px;background:rgba(13,22,40,0.92);border:1px solid rgba(0,245,212,0.35);color:#e6eef8;font-family:system-ui,sans-serif;font-size:12px;backdrop-filter:blur(8px); }
        #cb-reader-bar button { background:#111d34;color:#e6eef8;border:1px solid rgba(0,245,212,0.35);border-radius:6px;padding:5px 10px;cursor:pointer;font-size:12px; }
        #cb-reader-bar button:hover { background:#1c3158; }
        .cb-reader-body { max-width:720px;margin:0 auto;line-height:1.72;font-size:18px; }
        .cb-reader-body h1 { font-size:1.9em;line-height:1.25;margin-bottom:18px;color:#00f5d4; }
        #cb-reader-overlay.sepia .cb-reader-body h1, #cb-reader-overlay.light .cb-reader-body h1 { color:#0f766e; }
        .cb-reader-body p { margin:0 0 16px; }
        .cb-reader-body blockquote { border-left:3px solid #00f5d4;padding-left:14px;opacity:0.9;margin:18px 0; }
      </style>
      <div id="cb-reader-bar">
        <strong style="color:#00f5d4;margin-right:auto;">Reader Mode</strong>
        <button data-theme="">Dark</button>
        <button data-theme="sepia">Sepia</button>
        <button data-theme="light">Light</button>
        <button id="cb-reader-font">Serif</button>
        <input id="cb-reader-size" type="range" min="14" max="26" value="18" title="Font size" />
        <button id="cb-reader-exit">Exit</button>
      </div>
      <div class="cb-reader-body" id="cb-reader-content"></div>
    \`;
    const body = ov.querySelector('#cb-reader-content');
    const h1 = document.createElement('h1');
    h1.textContent = title;
    body.appendChild(h1);
    const items = blocks.length ? blocks : [{ tag: 'p', txt: (root.innerText || 'No article text found.').slice(0, 4000) }];
    items.slice(0, 200).forEach(({ tag, txt }) => {
      const el = document.createElement(tag === 'h1' ? 'h2' : tag);
      el.textContent = txt;
      body.appendChild(el);
    });
    ov.querySelectorAll('[data-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ov.classList.remove('sepia', 'light');
        if (btn.dataset.theme) ov.classList.add(btn.dataset.theme);
      });
    });
    const fontBtn = ov.querySelector('#cb-reader-font');
    fontBtn.addEventListener('click', () => {
      const isSerif = ov.classList.toggle('serif');
      fontBtn.textContent = isSerif ? 'Sans' : 'Serif';
    });
    ov.querySelector('#cb-reader-size').addEventListener('input', (e) => {
      body.style.fontSize = e.target.value + 'px';
    });
    ov.querySelector('#cb-reader-exit').addEventListener('click', () => {
      ov.remove();
      document.body.style.overflow = '';
    });
    document.body.style.overflow = 'hidden';
    document.body.appendChild(ov);
    return { active: true };
  })();`;
  try {
    const res = await tab.view.webContents.executeJavaScript(script, true);
    return { ok: true, active: Boolean(res && res.active) };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Unable to enable Reader Mode' };
  }
}

async function runUpdateCheck() {
  updaterState = {
    ...updaterState,
    currentVersion: (app.getVersion && app.getVersion()) || '1.0.0',
    status: 'checking',
    message: 'Checking for updates...'
  };
  emitState();
  let fallbackRepo = '';
  try {
    const pkgData = readJson(path.join(__dirname, 'package.json'), {});
    if (pkgData && pkgData.tailstrike && typeof pkgData.tailstrike.githubRepo === 'string') {
      fallbackRepo = pkgData.tailstrike.githubRepo.trim();
    }
  } catch {}
  const res = await checkForUpdates({
    repoOrUrl: settings.updateRepo || '',
    fallbackRepo,
    currentVersion: updaterState.currentVersion,
    platform: process.platform,
    arch: process.arch
  });
  updaterState = {
    ...updaterState,
    ...res
  };
  emitState();
  return updaterState;
}


// =========================================================
// CyberCloud E2E Sync & Send Tab (per-profile persistence)
// =========================================================
let cloudState = {
  status: 'offline', // 'offline' | 'connected' | 'syncing'
  connected: false,
  serverUrl: '',
  deviceName: '',
  username: '',
  deviceId: '',
  autoSync: true,
  autoOpenTabs: false,
  lastSyncedAt: null,
  version: 0,
  devices: [],
  error: '',
  hasPassphrase: false
};
let cloudSecrets = { token: '', passphrase: '' };
let cloudSseHandle = null;
let cloudAutoSyncTimer = null;

function cybercloudConfigPath(profileId) {
  return dataFile(`cybercloud-${safeHistoryProfileId(profileId)}.json`);
}

function encryptSecretValue(val) {
  const s = String(val || '');
  if (!s) return { encrypted: false, data: '' };
  if (isSafeStorageReady()) {
    return { encrypted: true, data: safeStorage.encryptString(s).toString('base64') };
  }
  return { encrypted: false, data: Buffer.from(s, 'utf8').toString('base64') };
}

function decryptSecretValue(obj) {
  if (!obj || !obj.data) return '';
  try {
    const buf = Buffer.from(obj.data, 'base64');
    return obj.encrypted && isSafeStorageReady() ? safeStorage.decryptString(buf) : buf.toString('utf8');
  } catch {
    return '';
  }
}

function saveCyberCloudConfig() {
  writeJson(cybercloudConfigPath(activeProfileId), {
    serverUrl: cloudState.serverUrl || '',
    deviceName: cloudState.deviceName || '',
    username: cloudState.username || '',
    deviceId: cloudState.deviceId || '',
    autoSync: Boolean(cloudState.autoSync),
    autoOpenTabs: Boolean(cloudState.autoOpenTabs),
    lastSyncedAt: cloudState.lastSyncedAt || null,
    version: Number(cloudState.version) || 0,
    token: encryptSecretValue(cloudSecrets.token),
    passphrase: encryptSecretValue(cloudSecrets.passphrase)
  });
}

function loadCyberCloudConfig() {
  const raw = readJson(cybercloudConfigPath(activeProfileId), {}) || {};
  cloudState.serverUrl = typeof raw.serverUrl === 'string' ? raw.serverUrl : '';
  cloudState.deviceName = typeof raw.deviceName === 'string' && raw.deviceName
    ? raw.deviceName
    : `TailstrikeBrowser-${process.platform}`;
  cloudState.username = typeof raw.username === 'string' ? raw.username : '';
  cloudState.deviceId = typeof raw.deviceId === 'string' ? raw.deviceId : '';
  cloudState.autoSync = typeof raw.autoSync === 'boolean' ? raw.autoSync : true;
  cloudState.autoOpenTabs = Boolean(raw.autoOpenTabs);
  cloudState.lastSyncedAt = raw.lastSyncedAt || null;
  cloudState.version = Number(raw.version) || 0;
  cloudSecrets.token = decryptSecretValue(raw.token);
  cloudSecrets.passphrase = decryptSecretValue(raw.passphrase);
  cloudState.hasPassphrase = Boolean(cloudSecrets.passphrase);
  cloudState.connected = Boolean(cloudState.serverUrl && cloudSecrets.token);
  cloudState.status = cloudState.connected ? 'connected' : 'offline';
  if (cloudState.connected) {
    startCyberCloudListeners();
  }
}

function stopCyberCloudListeners() {
  if (cloudSseHandle) {
    try { cloudSseHandle.close(); } catch {}
    cloudSseHandle = null;
  }
  if (cloudAutoSyncTimer) {
    clearInterval(cloudAutoSyncTimer);
    cloudAutoSyncTimer = null;
  }
}

async function handleIncomingCloudTabs() {
  if (!cloudState.serverUrl || !cloudSecrets.token) return;
  const res = await cybercloud.getInbox(cloudState.serverUrl, cloudSecrets.token);
  if (!res.ok || !res.data) return;
  const items = Array.isArray(res.data.tabs) ? res.data.tabs : (Array.isArray(res.data) ? res.data : []);
  for (const item of items) {
    if (!item || !item.url) continue;
    const fromLabel = item.fromDeviceName || item.sender || 'another device';
    if (cloudState.autoOpenTabs) {
      createTab(item.url, { active: true, title: item.title || null });
      showToast(`Opened tab from ${fromLabel}: ${item.title || item.url}`);
    } else {
      showToast(`Tab from ${fromLabel}: ${item.title || item.url}`);
      createTab(item.url, { active: false, title: item.title || null });
    }
    if (item.id !== undefined) {
      cybercloud.ackTab(cloudState.serverUrl, cloudSecrets.token, item.id).catch(() => {});
    }
  }
}

function startCyberCloudListeners() {
  stopCyberCloudListeners();
  if (!cloudState.serverUrl || !cloudSecrets.token) return;

  cloudSseHandle = cybercloud.subscribeEvents(cloudState.serverUrl, cloudSecrets.token, {
    onStatus: (st) => {
      cloudState.status = st;
      cloudState.connected = st === 'connected';
      emitState();
    },
    onEvent: (eventName, payload) => {
      if (eventName === 'tab.received') {
        handleIncomingCloudTabs().catch(() => {});
      } else if (eventName === 'sync.updated' && cloudState.autoSync && cloudSecrets.passphrase) {
        if (!payload || payload.version !== cloudState.version) {
          performCyberCloudSync().catch(() => {});
        }
      }
    }
  });

  handleIncomingCloudTabs().catch(() => {});
  refreshCyberCloudDevices().catch(() => {});

  cloudAutoSyncTimer = setInterval(() => {
    if (cloudState.connected && cloudState.autoSync && cloudSecrets.passphrase) {
      performCyberCloudSync().catch(() => {});
    }
  }, 5 * 60 * 1000);
}

async function refreshCyberCloudDevices() {
  if (!cloudState.serverUrl || !cloudSecrets.token) {
    cloudState.devices = [];
    return [];
  }
  const res = await cybercloud.listDevices(cloudState.serverUrl, cloudSecrets.token);
  if (res.ok && res.data) {
    const list = Array.isArray(res.data.devices) ? res.data.devices : (Array.isArray(res.data) ? res.data : []);
    cloudState.devices = list;
    emitState();
    return list;
  }
  return cloudState.devices;
}

function buildLocalSyncPayload() {
  const profile = getActiveProfile();
  const hist = (historyByProfile.get(activeProfileId) || []).slice(0, 500);
  const workspaces = loadWorkspacesData(activeProfileId);
  return {
    updatedAt: Date.now(),
    bookmarks: profile ? profile.bookmarks : [],
    history: hist,
    workspaces,
    settings: {
      searchEngine: settings.searchEngine,
      showBookmarksBar: settings.showBookmarksBar,
      colorEmphasis: settings.colorEmphasis,
      adblockEnabled: settings.adblockEnabled,
      adblockWhitelist: settings.adblockWhitelist,
      hibernateIdleMinutes: settings.hibernateIdleMinutes
    }
  };
}

function mergeRemoteSyncPayload(remote) {
  if (!remote || typeof remote !== 'object') return;
  const profile = getActiveProfile();
  if (profile && Array.isArray(remote.bookmarks) && remote.bookmarks.length > 0) {
    const existing = new Set(profile.bookmarks.map((b) => b.url));
    for (const bm of remote.bookmarks) {
      if (bm && bm.url && !existing.has(bm.url)) {
        profile.bookmarks.push(bm);
        existing.add(bm.url);
      }
    }
    if (typeof saveProfiles === 'function') saveProfiles();
  }
  if (Array.isArray(remote.history) && remote.history.length > 0) {
    const cur = historyByProfile.get(activeProfileId) || [];
    const seen = new Set(cur.map((h) => `${h.url}|${h.visitedAt}`));
    for (const item of remote.history) {
      const k = `${item.url}|${item.visitedAt}`;
      if (item && item.url && !seen.has(k)) {
        cur.push(item);
        seen.add(k);
      }
    }
    cur.sort((a, b) => (b.visitedAt || 0) - (a.visitedAt || 0));
    historyByProfile.set(activeProfileId, cur.slice(0, 500));
  }
  if (remote.workspaces && typeof remote.workspaces === 'object') {
    const curWs = loadWorkspacesData(activeProfileId);
    writeJson(workspaceFilePath(activeProfileId), { ...remote.workspaces, ...curWs });
  }
}

async function performCyberCloudSync(isRetry = false) {
  if (!cloudState.serverUrl || !cloudSecrets.token) {
    cloudState.error = 'Sign in to CyberCloud first.';
    emitState();
    return { ok: false, error: cloudState.error };
  }
  if (!cloudSecrets.passphrase) {
    cloudState.error = 'Enter your Sync Passphrase first.';
    emitState();
    return { ok: false, error: cloudState.error };
  }
  cloudState.status = 'syncing';
  cloudState.error = '';
  emitState();

  const pulled = await cybercloud.pullSync(cloudState.serverUrl, cloudSecrets.token);
  let baseVersion = 0;
  if (pulled.ok && pulled.data) {
    baseVersion = Number(pulled.data.version) || 0;
    const remoteBlob = pulled.data.blob || pulled.data.encryptedBlob;
    if (remoteBlob) {
      try {
        const decrypted = cybercloud.decryptBundle(remoteBlob, cloudSecrets.passphrase);
        mergeRemoteSyncPayload(decrypted);
      } catch {
        cloudState.status = 'connected';
        cloudState.error = 'Could not decrypt remote sync data — check your Sync Passphrase.';
        emitState();
        return { ok: false, error: cloudState.error };
      }
    }
  } else if (!pulled.ok && pulled.status !== 404) {
    cloudState.status = 'offline';
    cloudState.error = pulled.error || 'Unable to pull sync data';
    emitState();
    return { ok: false, error: cloudState.error };
  }

  let encryptedBlob;
  try {
    encryptedBlob = cybercloud.encryptBundle(buildLocalSyncPayload(), cloudSecrets.passphrase);
  } catch (err) {
    cloudState.status = 'connected';
    cloudState.error = err.message;
    emitState();
    return { ok: false, error: cloudState.error };
  }

  const pushed = await cybercloud.pushSync(cloudState.serverUrl, cloudSecrets.token, {
    version: baseVersion,
    encryptedBlob
  });

  if (pushed.status === 409 && !isRetry) {
    return performCyberCloudSync(true);
  }
  if (!pushed.ok) {
    cloudState.status = pushed.status === 0 ? 'offline' : 'connected';
    cloudState.error = pushed.error || 'Sync upload failed';
    emitState();
    return { ok: false, error: cloudState.error };
  }

  cloudState.version = (pushed.data && Number(pushed.data.version)) || (baseVersion + 1);
  cloudState.lastSyncedAt = Date.now();
  cloudState.status = 'connected';
  cloudState.connected = true;
  cloudState.error = '';
  saveCyberCloudConfig();
  emitState();
  return { ok: true, version: cloudState.version, lastSyncedAt: cloudState.lastSyncedAt };
}

function layoutActiveView() {
  if (!mainWindow || mainWindow.isDestroyed() || !startupComplete) return;
  const tab = getActiveTab();
  if (!tab || tab.view.webContents.isDestroyed()) return;

  const [winWidth, winHeight] = mainWindow.getContentSize();
  const leftOffset = SIDEBAR_WIDTH + (activeDrawer ? DRAWER_WIDTH : 0);
  const topOffset = getTopHeight() + (findBarOpen ? FIND_BAR_HEIGHT : 0);
  const viewWidth = Math.max(0, winWidth - leftOffset);
  const viewHeight = Math.max(0, winHeight - topOffset);

  const splitTab = splitTabId && splitTabId !== tab.id ? getTabById(splitTabId) : null;
  if (splitTab && splitTab.view && !splitTab.view.webContents.isDestroyed()) {
    const leftW = Math.max(120, Math.round((viewWidth - SPLIT_DIVIDER_PX) * splitRatio));
    const rightW = Math.max(120, viewWidth - SPLIT_DIVIDER_PX - leftW);
    attachViewSafe(splitTab.view);
    tab.view.setBounds({ x: leftOffset, y: topOffset, width: leftW, height: viewHeight });
    splitTab.view.setBounds({ x: leftOffset + leftW + SPLIT_DIVIDER_PX, y: topOffset, width: rightW, height: viewHeight });
  } else {
    tab.view.setBounds({ x: leftOffset, y: topOffset, width: viewWidth, height: viewHeight });
  }
}

function attachSessionHooks(ses, partitionKey) {
  if (configuredSessions.has(partitionKey)) return;
  configuredSessions.add(partitionKey);
  configuredSessionObjects.set(partitionKey, ses);
  applyCleanUserAgent(ses);
  attachWidevinePermissions(ses);
  loadEnabledExtensionsIntoSession(ses).catch(() => {});

  // Built-in Ad & Tracker Blocker (DRM/Widevine/streaming safe)
  if (ses.webRequest && typeof ses.webRequest.onBeforeRequest === 'function') {
    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      if (details.resourceType === 'mainFrame') {
        callback({ cancel: false });
        return;
      }
      let pageUrl = '';
      let ownerTab = null;
      try {
        if (details.webContents && !details.webContents.isDestroyed()) {
          pageUrl = details.webContents.getURL() || '';
          ownerTab = tabs.find((t) => t.view && t.view.webContents && !t.view.webContents.isDestroyed() && t.view.webContents.id === details.webContents.id) || null;
        }
      } catch {}
      const blocked = shouldBlockUrl(details.url, pageUrl || details.referrer || '', settings.adblockWhitelist, settings.adblockEnabled);
      if (blocked) {
        totalAdsBlocked++;
        if (ownerTab) ownerTab.blockedCount = (ownerTab.blockedCount || 0) + 1;
        scheduleAdblockEmit();
        callback({ cancel: true });
        return;
      }
      callback({ cancel: false });
    });
  }


  if (ses.webRequest && typeof ses.webRequest.onCompleted === 'function') {
    ses.webRequest.onCompleted({ urls: ['http://*/*', 'https://*/*'] }, (details) => {
      if (details.resourceType !== 'mainFrame') return;
      if (!HTTP_ERROR_CODES.has(details.statusCode)) return;
      if (isErrorPageUrl(details.url) || isToolPageUrl(details.url)) return;
      const ownerTab = details.webContentsId
        ? tabs.find((t) => t.view && t.view.webContents && !t.view.webContents.isDestroyed() && t.view.webContents.id === details.webContentsId)
        : null;
      if (!ownerTab) return;
      const desc = describeHttpError(details.statusCode);
      showTabErrorPage(ownerTab, ownerTab.view.webContents, {
        kind: 'http',
        code: String(details.statusCode),
        label: `HTTP ${details.statusCode}`,
        title: desc.title,
        message: desc.message,
        url: details.url,
        tip: desc.tip
      });
    });
  }

  // Strip framing/CSP headers ONLY for subFrame requests initiated from WebOS.
  ses.webRequest.onHeadersReceived((details, callback) => {
    if (!webosStripFrames || details.resourceType !== 'subFrame') {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }

    let fromReferrer = false;
    let fromTopFrame = false;
    let fromWebContents = false;
    try {
      fromReferrer = isWebOSUrl(details.referrer || '');
      fromTopFrame = Boolean(details.frame && details.frame.top && isWebOSUrl(details.frame.top.url));
      fromWebContents = Boolean(
        details.webContents && !details.webContents.isDestroyed() && isWebOSUrl(details.webContents.getURL())
      );
    } catch {
      // Frame or webContents may be tearing down during rapid navigation
    }

    if (fromReferrer || fromTopFrame || fromWebContents) {
      const responseHeaders = { ...details.responseHeaders };
      for (const key of Object.keys(responseHeaders)) {
        const lower = key.toLowerCase();
        if (
          lower === 'x-frame-options' ||
          lower === 'content-security-policy' ||
          lower === 'content-security-policy-report-only'
        ) {
          delete responseHeaders[key];
        }
      }
      callback({ responseHeaders });
      return;
    }

    callback({ responseHeaders: details.responseHeaders });
  });

  // Track downloads across every profile session
  ses.on('will-download', (_event, item) => {
    const id = nextDownloadId++;
    const record = {
      id,
      filename: item.getFilename(),
      receivedBytes: item.getReceivedBytes(),
      totalBytes: item.getTotalBytes(),
      state: 'progressing',
      savePath: item.getSavePath() || '',
      startedAt: Date.now()
    };

    downloads.unshift(record);
    downloadItems.set(id, item);
    emitState();

    item.on('updated', (_e, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes();
      record.savePath = item.getSavePath() || record.savePath;
      record.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      emitState();
    });

    item.once('done', (_e, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes();
      record.savePath = item.getSavePath() || record.savePath;
      record.state = state;
      downloadItems.delete(id);
      emitState();
    });
  });
}

function getProfileSession(profileId) {
  const partition = `persist:profile-${profileId}`;
  const ses = session.fromPartition(partition);
  attachSessionHooks(ses, partition);
  return { ses, partition };
}

function buildStatePayload() {
  const profile = getActiveProfile();
  const activeTab = getActiveTab();
  const wc = activeTab && !activeTab.view.webContents.isDestroyed() ? activeTab.view.webContents : null;
  const navHistory = wc ? wc.navigationHistory : null;

  const canGoBack = navHistory ? navHistory.canGoBack() : false;
  const canGoForward = navHistory ? navHistory.canGoForward() : false;
  const activeIsHome = activeTab ? isWebOSUrl(activeTab.url) : true;

  return {
    activeTabId,
    tabs: tabs.map((t) => {
      const home = isWebOSUrl(t.url);
      return {
        id: t.id,
        title: home ? 'New Tab' : (t.title || 'New Tab'),
        url: home ? '' : t.url,
        isHome: home,
        favicon: home ? null : (t.favicon || null),
        loading: Boolean(t.loading),
        pinned: Boolean(t.pinned),
        audible: Boolean(t.audible),
        muted: Boolean(t.muted),
        boostPercent: typeof t.boostPercent === 'number' ? t.boostPercent : 100,
        boostInfo: t.boostInfo || { hookedCount: 0, totalMedia: 0 },
        blockedCount: t.blockedCount || 0,
        sleeping: Boolean(t.sleeping),
        groupId: t.groupId || null
      };
    }),
    activeUrl: activeTab && !activeIsHome ? activeTab.url : '',
    activeTitle: activeTab && !activeIsHome ? activeTab.title : 'New Tab',
    isHome: activeIsHome,
    loading: activeTab ? Boolean(activeTab.loading) : false,
    canGoBack,
    canGoForward,
    zoomFactor: activeTab ? activeTab.zoomFactor : 1.0,
    canReopenClosed: closedTabs.length > 0,
    isMaximized: mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false,
    activeDrawer,
    findBarOpen,
    findResult,
    bookmarks: profile ? profile.bookmarks : [],
    downloads: downloads.slice(0, 50),
    activeDownloadsCount: downloads.filter((d) => d.state === 'progressing').length,
    profiles: profiles.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color
    })),
    activeProfileId: profile ? profile.id : 'default',
    webosStripFrames,
    settings: { ...settings },
    extensions: extensionsList.map(({ id, name, version, enabled, source }) => ({
      id, name, version, enabled: Boolean(enabled), source
    })),
    activeBoostPercent: activeTab && typeof activeTab.boostPercent === 'number' ? activeTab.boostPercent : activeBoostPercent,
    activeBoostInfo: activeTab && activeTab.boostInfo ? activeTab.boostInfo : { hookedCount: 0, totalMedia: 0 },
    anyAudioPlaying: tabs.some((t) => Boolean(t.audible)),
    webosMediaFiles: webosMediaByProfile.get(profile ? profile.id : 'default') || [],
    adblockEnabled: Boolean(settings.adblockEnabled),
    adblockTotalBlocked: totalAdsBlocked,
    adblockActiveBlocked: activeTab ? (activeTab.blockedCount || 0) : 0,
    adblockWhitelist: Array.isArray(settings.adblockWhitelist) ? settings.adblockWhitelist : [],
    splitTabId,
    splitRatio,
    tabGroups,
    workspaces: WORKSPACE_DEFS,
    activeWorkspaceId,
    updaterState,
    cybercloud: { ...cloudState }
  };
}

function emitState() {
  const payload = buildStatePayload();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('browser:state', payload);
  }
  if (profilePopupWindow && !profilePopupWindow.isDestroyed() && !profilePopupWindow.webContents.isDestroyed()) {
    profilePopupWindow.webContents.send('browser:state', payload);
  }
  if (adblockPopupWindow && !adblockPopupWindow.isDestroyed() && !adblockPopupWindow.webContents.isDestroyed()) {
    adblockPopupWindow.webContents.send('browser:state', payload);
  }
  if (memoryPopupWindow && !memoryPopupWindow.isDestroyed() && !memoryPopupWindow.webContents.isDestroyed()) {
    memoryPopupWindow.webContents.send('browser:state', payload);
  }
}

function closeProfilePopup() {
  if (profilePopupWindow && !profilePopupWindow.isDestroyed()) {
    profilePopupWindow.close();
  }
  profilePopupWindow = null;
}

function positionProfilePopup() {
  if (!mainWindow || mainWindow.isDestroyed() || !profilePopupWindow || profilePopupWindow.isDestroyed()) return;
  const popupW = 304;
  const popupH = 388;
  const [winX, winY] = mainWindow.getPosition();
  const [winW] = mainWindow.getContentSize();
  // Anchor directly underneath the top-right Profile icon (left of window controls)
  const x = Math.round(winX + winW - popupW - 118);
  const y = Math.round(winY + 38);
  profilePopupWindow.setBounds({ x: Math.max(winX + 8, x), y: Math.max(winY + 8, y), width: popupW, height: popupH });
}


function closeChildPopup(winRefName) {
  const map = {
    adblock: adblockPopupWindow,
    memory: memoryPopupWindow,
    savePassword: savePasswordPopupWindow,
    profile: profilePopupWindow
  };
  const win = map[winRefName];
  if (win && !win.isDestroyed()) {
    try { win.close(); } catch {}
  }
  if (winRefName === 'adblock') adblockPopupWindow = null;
  if (winRefName === 'memory') memoryPopupWindow = null;
  if (winRefName === 'savePassword') savePasswordPopupWindow = null;
  if (winRefName === 'profile') profilePopupWindow = null;
}

function closeAllToolbarPopups(except = null) {
  if (except !== 'adblock') closeChildPopup('adblock');
  if (except !== 'memory') closeChildPopup('memory');
  if (except !== 'profile') closeChildPopup('profile');
  if (except !== 'menu' && typeof closeContextMenu === 'function') closeContextMenu();
}

function computeAnchorPos(anchorRect, popupW, popupH, fallbackRightOffset = 140) {
  const [winX, winY] = mainWindow.getPosition();
  const [winW] = mainWindow.getContentSize();
  let x;
  let y = Math.round(winY + 78);
  if (anchorRect && typeof anchorRect.right === 'number') {
    x = Math.round(winX + anchorRect.right - popupW + 8);
    if (typeof anchorRect.bottom === 'number') {
      y = Math.round(winY + anchorRect.bottom + 6);
    }
  } else {
    x = Math.round(winX + winW - popupW - fallbackRightOffset);
  }
  x = Math.max(winX + 8, Math.min(winX + winW - popupW - 8, x));
  return { x, y, width: popupW, height: popupH };
}

function createToolbarPopup(htmlFile, width, height, anchorRect, fallbackRightOffset, onClosed) {
  const win = new BrowserWindow({
    width,
    height,
    parent: mainWindow,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'popup-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setBounds(computeAnchorPos(anchorRect, width, height, fallbackRightOffset));
  win.loadFile(path.join(__dirname, htmlFile));
  win.once('ready-to-show', () => {
    if (win && !win.isDestroyed()) {
      win.show();
      win.focus();
      win.webContents.send('browser:state', buildStatePayload());
    }
  });
  win.on('blur', () => {
    if (win && !win.isDestroyed()) win.close();
  });
  win.on('closed', () => {
    if (typeof onClosed === 'function') onClosed();
  });
  return win;
}


// ---- Live Omnibox Suggestions Popup (floating focusable:false child BrowserWindow) ----
let omniboxPopupWindow = null;
let omniboxState = { query: '', items: [], selectedIndex: -1 };
let omniboxFetchSeq = 0;

function focusAddressBar() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
  try {
    mainWindow.webContents.focus();
    mainWindow.webContents.send('ui:focus-url');
  } catch {}
}

function hideOmniboxPopup() {
  omniboxState = { query: '', items: [], selectedIndex: -1 };
  if (omniboxPopupWindow && !omniboxPopupWindow.isDestroyed()) {
    try { omniboxPopupWindow.hide(); } catch {}
  }
}

function ensureOmniboxPopupWindow() {
  if (omniboxPopupWindow && !omniboxPopupWindow.isDestroyed()) return omniboxPopupWindow;
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  omniboxPopupWindow = new BrowserWindow({
    parent: mainWindow,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    focusable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'popup-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  omniboxPopupWindow.loadFile(path.join(__dirname, 'omnibox-popup.html'));
  omniboxPopupWindow.on('closed', () => {
    omniboxPopupWindow = null;
  });
  return omniboxPopupWindow;
}

function positionAndShowOmniboxPopup(anchorRect) {
  const win = ensureOmniboxPopupWindow();
  if (!win || win.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) return;
  if (!omniboxState.items.length) {
    hideOmniboxPopup();
    return;
  }
  const mb = mainWindow.getBounds();
  const rect = anchorRect && typeof anchorRect.width === 'number'
    ? anchorRect
    : { left: 160, top: 44, width: Math.min(720, Math.max(420, mb.width - 360)), height: 34 };
  const width = Math.round(Math.max(360, Math.min(rect.width + 8, mb.width - 24)));
  const rowH = 36;
  const height = Math.round(Math.min(340, 14 + omniboxState.items.length * rowH));
  const x = Math.round(mb.x + Math.max(12, Math.min(rect.left - 4, mb.width - width - 12)));
  const y = Math.round(mb.y + rect.top + rect.height + 3);
  win.setBounds({ x, y, width, height });
  if (!win.isVisible()) win.showInactive();
  win.webContents.send('omnibox:data', omniboxState);
}

function looksLikeDirectUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || /\s/.test(s)) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^localhost(:\d+)?(\/|$)/i.test(s)) return true;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s);
}

function getLocalOmniboxMatches(rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return [];
  const results = [];
  const seen = new Set();

  const profile = getActiveProfile();
  const bookmarks = (profile && Array.isArray(profile.bookmarks)) ? profile.bookmarks : [];
  for (const bm of bookmarks) {
    if (!bm || !bm.url) continue;
    const title = String(bm.title || '').trim();
    const url = String(bm.url || '').trim();
    if (title.toLowerCase().includes(q) || url.toLowerCase().includes(q)) {
      const key = url.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ kind: 'bookmark', title: title || url, subtitle: url, value: url, badge: 'Bookmark' });
      if (results.length >= 4) return results;
    }
  }

  const hist = loadProfileHistory(activeProfileId);
  if (Array.isArray(hist)) {
    for (const h of hist) {
      if (!h || !h.url) continue;
      const title = String(h.title || '').trim();
      const url = String(h.url || '').trim();
      if (title.toLowerCase().includes(q) || url.toLowerCase().includes(q)) {
        const key = url.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({ kind: 'history', title: title || url, subtitle: url, value: url, badge: 'History' });
        if (results.length >= 4) return results;
      }
    }
  }
  return results;
}

function fetchGoogleSuggestions(rawQuery) {
  return new Promise((resolve) => {
    const q = String(rawQuery || '').trim();
    if (!q || looksLikeDirectUrl(q)) { resolve([]); return; }
    let settled = false;
    const done = (arr) => { if (!settled) { settled = true; resolve(arr); } };
    try {
      const https = require('https');
      const reqUrl = `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(q)}`;
      const req = https.get(reqUrl, { timeout: 2000 }, (res) => {
        if (res.statusCode !== 200) { res.resume(); done([]); return; }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; if (body.length > 32768) req.destroy(); });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            const list = Array.isArray(parsed) && Array.isArray(parsed[1]) ? parsed[1] : [];
            done(list.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 5));
          } catch {
            done([]);
          }
        });
      });
      req.on('timeout', () => { req.destroy(); done([]); });
      req.on('error', () => done([]));
    } catch {
      done([]);
    }
  });
}

function buildOmniboxItems(rawQuery, localMatches, webSuggestions) {
  const q = String(rawQuery || '').trim();
  const items = [];
  if (!q) return items;

  if (looksLikeDirectUrl(q)) {
    const urlVal = /^https?:\/\//i.test(q) ? q : `https://${q}`;
    items.push({ kind: 'url', title: `Go to ${q}`, subtitle: urlVal, value: urlVal, badge: 'Go to' });
  } else {
    items.push({ kind: 'search', title: `Search Google for "${q}"`, subtitle: '', value: q, badge: 'Search' });
  }

  for (const lm of localMatches) items.push(lm);

  const seenLower = new Set(items.map((x) => String(x.value || '').toLowerCase()));
  for (const s of webSuggestions) {
    const key = s.toLowerCase();
    if (seenLower.has(key)) continue;
    seenLower.add(key);
    items.push({ kind: 'search', title: s, subtitle: '', value: s, badge: 'Search' });
    if (items.length >= 8) break;
  }
  return items.slice(0, 8);
}

function toggleAdblockPopup(anchorRect) {
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
  if (adblockPopupWindow && !adblockPopupWindow.isDestroyed()) {
    closeChildPopup('adblock');
    return { ok: true, open: false };
  }
  closeAllToolbarPopups('adblock');
  adblockPopupWindow = createToolbarPopup('adblock-popup.html', 278, 258, anchorRect, 260, () => {
    adblockPopupWindow = null;
  });
  return { ok: true, open: true };
}

function toggleMemoryPopup(anchorRect) {
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
  if (memoryPopupWindow && !memoryPopupWindow.isDestroyed()) {
    closeChildPopup('memory');
    return { ok: true, open: false };
  }
  closeAllToolbarPopups('memory');
  memoryPopupWindow = createToolbarPopup('memory-popup.html', 284, 300, anchorRect, 210, () => {
    memoryPopupWindow = null;
  });
  return { ok: true, open: true };
}

function normalizeOriginKey(rawOriginOrUrl) {
  if (!rawOriginOrUrl || typeof rawOriginOrUrl !== 'string') return '';
  try {
    const parsed = new URL(rawOriginOrUrl);
    if (!/^https?:$/i.test(parsed.protocol)) return '';
    return parsed.origin.toLowerCase();
  } catch {
    return String(rawOriginOrUrl).trim().toLowerCase();
  }
}

function handlePasswordDetected(payload = {}) {
  const origin = normalizeOriginKey(payload.origin || payload.url || '');
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');
  if (!origin || !password) return { ok: false, skipped: 'invalid' };

  const neverList = Array.isArray(settings.neverSaveSites) ? settings.neverSaveSites : [];
  if (neverList.includes(origin)) return { ok: true, skipped: 'never-save' };

  const vault = readPasswordsVault();
  const exactMatch = vault.entries.find(
    (e) => normalizeOriginKey(e.site) === origin && (e.username || '') === username && e.password === password
  );
  if (exactMatch) return { ok: true, skipped: 'already-saved' };

  const existingSameUser = vault.entries.find(
    (e) => normalizeOriginKey(e.site) === origin && (e.username || '') === username
  );

  pendingPasswordOffer = {
    origin,
    site: origin,
    username,
    password,
    existingId: existingSameUser ? existingSameUser.id : null,
    isUpdate: Boolean(existingSameUser)
  };

  if (!mainWindow || mainWindow.isDestroyed()) return { ok: true, queued: true };

  if (savePasswordPopupWindow && !savePasswordPopupWindow.isDestroyed()) {
    if (!savePasswordPopupWindow.webContents.isDestroyed()) {
      savePasswordPopupWindow.webContents.send('passwords:pending-data', pendingPasswordOffer);
    }
    return { ok: true, prompted: true, updated: true };
  }

  const width = 304;
  const height = 258;
  const win = new BrowserWindow({
    width,
    height,
    parent: mainWindow,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'popup-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setBounds(computeAnchorPos(null, width, height, 18));
  win.loadFile(path.join(__dirname, 'save-password-popup.html'));
  win.once('ready-to-show', () => {
    if (win && !win.isDestroyed()) {
      win.show();
      win.webContents.send('passwords:pending-data', pendingPasswordOffer);
    }
  });
  win.on('closed', () => {
    savePasswordPopupWindow = null;
  });
  savePasswordPopupWindow = win;
  return { ok: true, prompted: true };
}

function toggleProfilePopup() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (profilePopupWindow && !profilePopupWindow.isDestroyed()) {
    closeProfilePopup();
    closeContextMenu();
    return;
  }
  profilePopupWindow = new BrowserWindow({
    width: 304,
    height: 388,
    parent: mainWindow,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'profiles-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  positionProfilePopup();
  profilePopupWindow.loadFile(path.join(__dirname, 'profiles-popup.html'));
  profilePopupWindow.once('ready-to-show', () => {
    if (profilePopupWindow && !profilePopupWindow.isDestroyed()) {
      profilePopupWindow.show();
      profilePopupWindow.focus();
      profilePopupWindow.webContents.send('browser:state', buildStatePayload());
    }
  });
  profilePopupWindow.on('blur', () => {
    closeProfilePopup();
  });
  profilePopupWindow.on('closed', () => {
    profilePopupWindow = null;
  });
}

function closeContextMenu() {
  contextMenuActions.clear();
  if (contextMenuWindow && !contextMenuWindow.isDestroyed()) {
    contextMenuWindow.close();
  }
  contextMenuWindow = null;
}

function showCustomContextMenu(rawItems, opts = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  closeContextMenu();
  closeProfilePopup();

  const items = Array.isArray(rawItems) ? rawItems.filter(Boolean) : [];
  if (!items.length) return;

  const actions = new Map();
  const serializable = [];
  let rowCount = 0;
  let sepCount = 0;
  let seq = 1;

  for (const item of items) {
    if (item.type === 'separator') {
      serializable.push({ type: 'separator' });
      sepCount++;
      continue;
    }
    const id = `act_${seq++}`;
    if (typeof item.click === 'function' && item.enabled !== false) {
      actions.set(id, item.click);
    }
    serializable.push({
      id,
      label: String(item.label || ''),
      shortcut: item.shortcut ? String(item.shortcut) : '',
      checked: typeof item.checked === 'boolean' ? item.checked : undefined,
      enabled: item.enabled !== false,
      danger: Boolean(item.danger)
    });
    rowCount++;
  }

  contextMenuActions = actions;

  const popupW = Math.max(196, Math.min(300, opts.width || 236));
  const popupH = Math.max(56, 22 + rowCount * 32 + sepCount * 9);

  const cursor = screen.getCursorScreenPoint();
  let x = typeof opts.x === 'number' ? Math.round(opts.x) : cursor.x;
  let y = typeof opts.y === 'number' ? Math.round(opts.y) : cursor.y;

  const display = screen.getDisplayNearestPoint({ x, y });
  const wa = display.workArea;
  if (x + popupW > wa.x + wa.width - 4) x = wa.x + wa.width - popupW - 4;
  if (y + popupH > wa.y + wa.height - 4) y = wa.y + wa.height - popupH - 4;
  if (x < wa.x + 4) x = wa.x + 4;
  if (y < wa.y + 4) y = wa.y + 4;

  contextMenuWindow = new BrowserWindow({
    width: popupW,
    height: popupH,
    x,
    y,
    parent: mainWindow,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'context-menu-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  contextMenuWindow.loadFile(path.join(__dirname, 'context-menu.html'));
  contextMenuWindow.once('ready-to-show', () => {
    if (contextMenuWindow && !contextMenuWindow.isDestroyed()) {
      contextMenuWindow.webContents.send('context-menu:items', { items: serializable });
      contextMenuWindow.show();
      contextMenuWindow.focus();
    }
  });
  contextMenuWindow.on('blur', () => {
    closeContextMenu();
  });
  contextMenuWindow.on('closed', () => {
    contextMenuWindow = null;
    contextMenuActions.clear();
  });
}

function showWebContentsContextMenu(wc, params) {
  if (!wc || wc.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) return;
  const items = [];
  const hasLink = Boolean(params.linkURL);
  const selText = String(params.selectionText || '').trim();
  const isImage = params.mediaType === 'image' && Boolean(params.srcURL);

  items.push(
    {
      label: 'Back',
      shortcut: 'Alt+←',
      enabled: wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack(),
      click: () => { if (!wc.isDestroyed()) wc.goBack(); }
    },
    {
      label: 'Forward',
      shortcut: 'Alt+→',
      enabled: wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward(),
      click: () => { if (!wc.isDestroyed()) wc.goForward(); }
    },
    {
      label: 'Reload',
      shortcut: 'Ctrl+R',
      click: () => { if (!wc.isDestroyed()) wc.reload(); }
    }
  );

  if (hasLink) {
    items.push(
      { type: 'separator' },
      {
        label: 'Open Link in New Tab',
        click: () => createTab(normalizeUrl(params.linkURL), { active: true })
      },
      {
        label: 'Copy Link Address',
        click: () => clipboard.writeText(params.linkURL)
      }
    );
  }

  if (isImage) {
    items.push(
      { type: 'separator' },
      {
        label: 'Save Image As...',
        click: () => { if (!wc.isDestroyed()) wc.downloadURL(params.srcURL); }
      },
      {
        label: 'Copy Image Address',
        click: () => clipboard.writeText(params.srcURL)
      }
    );
  }

  if (params.isEditable) {
    items.push(
      { type: 'separator' },
      { label: 'Cut', shortcut: 'Ctrl+X', enabled: Boolean(selText), click: () => { if (!wc.isDestroyed()) wc.cut(); } },
      { label: 'Copy', shortcut: 'Ctrl+C', enabled: Boolean(selText), click: () => { if (!wc.isDestroyed()) wc.copy(); } },
      { label: 'Paste', shortcut: 'Ctrl+V', click: () => { if (!wc.isDestroyed()) wc.paste(); } },
      { label: 'Select All', shortcut: 'Ctrl+A', click: () => { if (!wc.isDestroyed()) wc.selectAll(); } }
    );
  } else if (selText) {
    const snippet = selText.length > 22 ? selText.slice(0, 22) + '…' : selText;
    items.push(
      { type: 'separator' },
      { label: 'Copy', shortcut: 'Ctrl+C', click: () => { if (!wc.isDestroyed()) wc.copy(); } },
      {
        label: `Search for "${snippet}"`,
        click: () => {
          const builder = SEARCH_ENGINES[settings.searchEngine] || SEARCH_ENGINES.google;
          createTab(builder(selText), { active: true });
        }
      }
    );
  }

  items.push(
    { type: 'separator' },
    {
      label: 'Inspect Element',
      shortcut: 'F12',
      click: () => {
        if (!wc.isDestroyed()) {
          wc.inspectElement(params.x, params.y);
          if (!wc.isDevToolsOpened()) wc.openDevTools({ mode: 'detach' });
        }
      }
    }
  );

  showCustomContextMenu(items, { width: 244 });
}

function showMainMenu() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [winX, winY] = mainWindow.getPosition();
  const [winW] = mainWindow.getContentSize();
  const isFull = mainWindow.isFullScreen();
  const menuW = 248;
  const items = [
    {
      label: 'New Tab',
      shortcut: 'Ctrl+T',
      click: () => createTab(WEBOS_URL, { active: true })
    },
    {
      label: 'New Window',
      shortcut: 'Ctrl+N',
      click: () => createMainWindow(WEBOS_URL)
    },
    {
      label: 'Open File...',
      click: async () => {
        const res = await dialog.showOpenDialog(mainWindow, {
          title: 'Open File in TailstrikeBrowser',
          properties: ['openFile'],
          filters: [
            { name: 'Supported Files', extensions: ['pdf', 'html', 'htm', 'xhtml', 'txt', 'md', 'json', 'xml', 'csv', 'log', 'js', 'ts', 'css', 'py', 'c', 'cpp', 'h', 'java', 'rs', 'go', 'sh', 'bat', 'ini', 'yaml', 'yml', 'sql', 'toml', 'env', 'mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'mp4', 'webm', 'mov', 'mkv'] }
          ]
        });
        if (!res.canceled && res.filePaths && res.filePaths[0]) {
          openLocalFileRouted(res.filePaths[0]);
        }
      }
    },
    (() => {
      const t = getActiveTab();
      const isPdf = t && typeof t.url === 'string' && /\.pdf([?#]|$)/i.test(t.url);
      return {
        label: isPdf ? 'Edit PDF (PDF Studio)' : 'PDF Studio',
        click: () => createTab(buildPdfStudioUrl(isPdf ? t.url : '', isPdf ? 'edit' : 'native'), { active: true, title: 'PDF Studio' })
      };
    })(),
    { type: 'separator' },
    {
      label: 'Bookmarks',
      click: () => {
        activeDrawer = activeDrawer === 'bookmarks' ? null : 'bookmarks';
        layoutActiveView();
        emitState();
      }
    },
    {
      label: 'History',
      shortcut: 'Ctrl+H',
      click: () => {
        activeDrawer = activeDrawer === 'history' ? null : 'history';
        layoutActiveView();
        emitState();
      }
    },
    {
      label: 'Show Bookmarks Bar',
      checked: Boolean(settings.showBookmarksBar),
      click: () => {
        settings.showBookmarksBar = !settings.showBookmarksBar;
        saveSettings();
        broadcastSettingsToAllWindows();
      }
    },
    {
      label: 'Show Memory / RAM in Toolbar',
      checked: Boolean(settings.toolbarItems && settings.toolbarItems.ram),
      click: () => {
        settings.toolbarItems = { ...(settings.toolbarItems || {}), ram: !(settings.toolbarItems && settings.toolbarItems.ram) };
        saveSettings();
        broadcastSettingsToAllWindows();
      }
    },
    {
      label: 'Open Page in Default Browser',
      click: () => {
        const t = getActiveTab();
        if (t && t.url && /^https?:\/\//i.test(t.url)) {
          shell.openExternal(t.url).catch(() => {});
        }
      }
    },
    {
      label: 'Google Sign-In Compatibility Mode',
      checked: settings.googleSignInCompat !== false,
      click: () => {
        settings.googleSignInCompat = settings.googleSignInCompat === false;
        saveSettings();
        broadcastSettingsToAllWindows();
        showToast(settings.googleSignInCompat ? 'Google Sign-In Compatibility Mode enabled' : 'Google Sign-In Compatibility Mode disabled');
      }
    },
    {
      label: 'Show Ad Blocker in Toolbar',
      checked: Boolean(settings.toolbarItems && settings.toolbarItems.adblock),
      click: () => {
        settings.toolbarItems = { ...(settings.toolbarItems || {}), adblock: !(settings.toolbarItems && settings.toolbarItems.adblock) };
        saveSettings();
        broadcastSettingsToAllWindows();
      }
    },
    {
      label: 'Downloads',
      shortcut: 'Ctrl+J',
      click: () => {
        activeDrawer = activeDrawer === 'downloads' ? null : 'downloads';
        layoutActiveView();
        emitState();
      }
    },
    {
      label: 'Extensions',
      click: () => {
        activeDrawer = activeDrawer === 'extensions' ? null : 'extensions';
        layoutActiveView();
        emitState();
      }
    },
    {
      label: 'Password Vault',
      click: () => createTab(PASSWORDS_URL, { active: true, title: 'Password Vault' })
    },
    {
      label: 'Reader Mode',
      shortcut: 'Ctrl+Alt+R',
      click: () => toggleReaderModeOnActiveTab()
    },
    {
      label: 'Capture Screenshot (PNG)',
      click: async () => {
        const t = getActiveTab();
        if (!t || !t.view || t.view.webContents.isDestroyed()) return;
        const img = await t.view.webContents.capturePage();
        const res = await dialog.showSaveDialog(mainWindow, { defaultPath: `tailstrikebrowser-capture-${Date.now()}.png`, filters: [{ name: 'PNG Image', extensions: ['png'] }] });
        if (!res.canceled && res.filePath) { fs.writeFileSync(res.filePath, img.toPNG()); showToast(`Saved ${path.basename(res.filePath)}`); }
      }
    },
    {
      label: 'Media Player (500% Boost)',
      click: () => {
        activeDrawer = activeDrawer === 'media' ? null : 'media';
        layoutActiveView();
        emitState();
      }
    },
    {
      label: 'Profiles',
      click: () => toggleProfilePopup()
    },
    { type: 'separator' },
    {
      label: 'Find in Page',
      shortcut: 'Ctrl+F',
      click: () => {
        findBarOpen = true;
        layoutActiveView();
        emitState();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.focus();
          mainWindow.webContents.send('ui:open-find');
        }
      }
    },
    {
      label: 'Zoom In',
      shortcut: 'Ctrl++',
      click: () => { const t = getActiveTab(); if (t) setZoom(t, t.zoomFactor + ZOOM_STEP); }
    },
    {
      label: 'Zoom Out',
      shortcut: 'Ctrl+-',
      click: () => { const t = getActiveTab(); if (t) setZoom(t, t.zoomFactor - ZOOM_STEP); }
    },
    {
      label: 'Reset Zoom (100%)',
      shortcut: 'Ctrl+0',
      click: () => { const t = getActiveTab(); if (t) setZoom(t, 1.0); }
    },
    {
      label: isFull ? 'Exit Fullscreen' : 'Toggle Fullscreen',
      shortcut: 'F11',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setFullScreen(!mainWindow.isFullScreen());
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Settings',
      click: () => {
        activeDrawer = activeDrawer === 'settings' ? null : 'settings';
        layoutActiveView();
        emitState();
      }
    }
  ];
  showCustomContextMenu(items, {
    x: winX + winW - menuW - 8,
    y: winY + 78,
    width: menuW
  });
}

function switchTab(tabId) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const target = tabs.find((t) => t.id === tabId);
  if (!target) return;

  const current = getActiveTab();
  if (current && current.id !== target.id) {
    current.lastActiveAt = Date.now();
    if (findBarOpen) {
      findResult = { activeMatchOrdinal: 0, matches: 0 };
      if (!current.view.webContents.isDestroyed()) {
        current.view.webContents.stopFindInPage('clearSelection');
      }
    }
    if (current.id !== splitTabId) {
      detachViewSafe(current.view);
    }
  }

  if (target.id === splitTabId) {
    splitTabId = null;
  }
  activeTabId = target.id;
  target.lastActiveAt = Date.now();
  if (target.sleeping) {
    wakeTab(target.id);
  }
  if (startupComplete) {
    try {
      mainWindow.contentView.addChildView(target.view);
    } catch {
      // Already attached
    }
    layoutActiveView();
  }
  emitState();
}

function cycleTab(direction = 1) {
  if (tabs.length <= 1) return;
  const idx = tabs.findIndex((t) => t.id === activeTabId);
  const nextIdx = (idx + direction + tabs.length) % tabs.length;
  switchTab(tabs[nextIdx].id);
}

function setZoom(tab, factor) {
  if (!tab || tab.view.webContents.isDestroyed()) return;
  const clamped = Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, factor)) * 100) / 100;
  tab.zoomFactor = clamped;
  tab.view.webContents.setZoomFactor(clamped);
  emitState();
}

function toggleDevTools() {
  const tab = getActiveTab();
  if (!tab || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  if (wc.isDevToolsOpened()) {
    wc.closeDevTools();
  } else {
    wc.openDevTools({ mode: 'detach' });
  }
}

function handleKeyboardShortcut(input) {
  if (!input || input.type !== 'keyDown') return false;

  const ctrl = input.control || input.meta;
  const shift = input.shift;
  const key = (input.key || '').toLowerCase();

  if (input.key === 'F5') {
    const tab = getActiveTab();
    if (tab && !tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
    return true;
  }

  if (input.key === 'F11') {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
    return true;
  }

  if (input.key === 'F12') {
    toggleDevTools();
    return true;
  }

  if (input.alt && !ctrl && key === 'd' && !shift) {
    focusAddressBar();
    return true;
  }
  if (!ctrl) return false;

  if (key === 'n' && !shift) {
    createMainWindow(WEBOS_URL);
    return true;
  }
  if (key === 't' && !shift) {
    createTab(WEBOS_URL, { active: true });
    return true;
  }
  if (key === 't' && shift) {
    reopenClosedTab();
    return true;
  }
  if (key === 'w' && !shift) {
    const tab = getActiveTab();
    if (tab) closeTab(tab.id);
    return true;
  }
  if (input.alt && key === 'd' && !shift) {
    focusAddressBar();
    return true;
  }
  if (key === 'l' && !shift) {
    focusAddressBar();
    return true;
  }
  if (key === 'r' && !shift && input.alt) {
    toggleReaderModeOnActiveTab();
    return true;
  }
  if (key === 'r' && !shift) {
    const tab = getActiveTab();
    if (tab && !tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
    return true;
  }
  if (key === 'h' && !shift) {
    activeDrawer = activeDrawer === 'history' ? null : 'history';
    layoutActiveView();
    emitState();
    return true;
  }
  if (key === 'j' && !shift) {
    activeDrawer = activeDrawer === 'downloads' ? null : 'downloads';
    layoutActiveView();
    emitState();
    return true;
  }
  if (key === 'f' && !shift) {
    findBarOpen = true;
    layoutActiveView();
    emitState();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.focus();
      mainWindow.webContents.send('ui:open-find');
    }
    return true;
  }
  if (input.key === 'Tab') {
    cycleTab(shift ? -1 : 1);
    return true;
  }
  if (key === '=' || key === '+') {
    const tab = getActiveTab();
    if (tab) setZoom(tab, tab.zoomFactor + ZOOM_STEP);
    return true;
  }
  if (key === '-' || key === '_') {
    const tab = getActiveTab();
    if (tab) setZoom(tab, tab.zoomFactor - ZOOM_STEP);
    return true;
  }
  if (key === '0') {
    const tab = getActiveTab();
    if (tab) setZoom(tab, 1.0);
    return true;
  }

  return false;
}

function createTab(initialUrl = WEBOS_URL, { active = true, pinned = false, title = null } = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return null;

  const normalized = normalizeUrl(initialUrl);
  const { partition } = getProfileSession(activeProfileId);
  const id = nextTabId++;
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, isToolPageUrl(normalized) ? 'tool-preload.js' : 'webos-preload.js'),
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      plugins: true,
      spellcheck: true
    }
  });

  view.setBackgroundColor('#05080f');
  const home = isWebOSUrl(normalized);
  const tab = {
    id,
    view,
    title: home ? 'New Tab' : (title || 'New Tab'),
    url: normalized,
    favicon: null,
    loading: false,
    pinned: Boolean(pinned),
    audible: false,
    muted: false,
    zoomFactor: 1.0,
    boostPercent: 100,
    boostInfo: { hookedCount: 0, totalMedia: 0 },
    _boostInjected: false,
    blockedCount: 0,
    sleeping: false,
    savedUrl: null,
    savedTitle: null,
    savedFavicon: null,
    savedScrollY: 0,
    lastActiveAt: Date.now(),
    groupId: null
  };

  const wc = view.webContents;

  wc.on('before-input-event', (event, input) => {
    if (handleKeyboardShortcut(input)) {
      event.preventDefault();
    }
  });

  const isLive = () => !wc.isDestroyed() && tabs.includes(tab);

  wc.on('context-menu', (_event, params) => {
    if (!isLive()) return;
    showWebContentsContextMenu(wc, params);
  });

  wc.on('did-start-loading', () => {
    if (!isLive()) return;
    tab.loading = true;
    emitState();
  });

  wc.on('did-stop-loading', () => {
    if (!isLive()) return;
    tab.loading = false;
    const stopUrl = wc.getURL() || tab.url;
    tab.url = (isErrorPageUrl(stopUrl) && tab.errorDisplayUrl) ? tab.errorDisplayUrl : stopUrl;
    if (!isErrorPageUrl(stopUrl)) tab.errorDisplayUrl = null;
    if (isWebOSUrl(tab.url)) {
      tab.title = 'New Tab';
      tab.favicon = null;
    }
    if (tab.pinned) snapshotCurrentProfileTabs();
    if (tab.boostPercent && tab.boostPercent !== 100) {
      applyBoostToTab(tab, tab.boostPercent);
    }
    emitState();
  });

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isLive() || !isMainFrame || errorCode === -3) return;
    if (isErrorPageUrl(validatedURL)) return;
    const info = describeNetworkError(errorCode, errorDescription);
    showTabErrorPage(tab, wc, {
      kind: info.kind || 'network',
      code: String(errorDescription || errorCode || 'ERR_FAILED'),
      title: info.title,
      message: info.message,
      url: validatedURL || tab.url,
      tip: info.tip
    });
  });

  wc.on('did-fail-provisional-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isLive() || !isMainFrame || errorCode === -3) return;
    if (isErrorPageUrl(validatedURL)) return;
    const info = describeNetworkError(errorCode, errorDescription);
    showTabErrorPage(tab, wc, {
      kind: info.kind || 'network',
      code: String(errorDescription || errorCode || 'ERR_FAILED'),
      title: info.title,
      message: info.message,
      url: validatedURL || tab.url,
      tip: info.tip
    });
  });

  wc.on('render-process-gone', (_event, details) => {
    if (!isLive()) return;
    const reason = details && details.reason ? details.reason : 'crashed';
    if (reason === 'clean-exit') return;
    showTabErrorPage(tab, wc, {
      kind: 'crash',
      code: reason.toUpperCase(),
      label: 'Tab Crashed',
      title: 'This tab ran into a problem',
      message: `The tab process stopped unexpectedly (${reason}).`,
      url: tab.errorDisplayUrl || tab.url || '',
      tip: 'Click Try Again to reload this page in a fresh process.'
    });
  });

  wc.on('page-title-updated', (_event, pageTitle) => {
    if (!isLive()) return;
    if (isWebOSUrl(wc.getURL())) {
      tab.title = 'New Tab';
    } else {
      tab.title = pageTitle || 'Untitled';
    }
    if (!isWebOSUrl(wc.getURL())) {
      updateLatestHistoryMeta(wc.getURL(), { title: tab.title });
    }
    if (tab.pinned) snapshotCurrentProfileTabs();
    emitState();
  });

  wc.on('did-navigate', (_event, url) => {
    if (!isLive()) return;
    if (isErrorPageUrl(url) && tab.errorDisplayUrl) {
      tab.url = tab.errorDisplayUrl;
    } else {
      tab.errorDisplayUrl = null;
      tab.url = url;
    }
    if (isWebOSUrl(url)) {
      tab.title = 'New Tab';
      tab.favicon = null;
    } else {
      recordHistoryVisit(url, tab.title, tab.favicon);
    }
    if (tab.pinned) snapshotCurrentProfileTabs();
    emitState();
  });

  wc.on('did-finish-load', () => {
    if (!isLive()) return;
    if (tab.boostPercent && tab.boostPercent !== 100) {
      applyBoostToTab(tab, tab.boostPercent);
    }
  });

  wc.on('did-navigate-in-page', (_event, url) => {
    if (!isLive()) return;
    tab.url = url;
    if (tab.pinned) snapshotCurrentProfileTabs();
    if (tab.boostPercent && tab.boostPercent !== 100) {
      applyBoostToTab(tab, tab.boostPercent);
    }
    if (!isWebOSUrl(url)) recordHistoryVisit(url, tab.title, tab.favicon);
    emitState();
  });

  wc.on('page-favicon-updated', (_event, favicons) => {
    if (!isLive()) return;
    if (Array.isArray(favicons) && favicons.length > 0 && !isWebOSUrl(wc.getURL())) {
      tab.favicon = favicons[0];
      updateLatestHistoryMeta(wc.getURL(), { favicon: tab.favicon });
      emitState();
    }
  });

  wc.on('media-started-playing', () => {
    if (!isLive()) return;
    tab.audible = true;
    emitState();
  });

  wc.on('media-paused', () => {
    if (!isLive()) return;
    tab.audible = false;
    emitState();
  });

  wc.on('found-in-page', (_event, result) => {
    if (!isLive()) return;
    if (tab.id === activeTabId) {
      findResult = {
        activeMatchOrdinal: result.activeMatchOrdinal || 0,
        matches: result.matches || 0
      };
      emitState();
    }
  });

  wc.on('will-navigate', (event, targetUrl) => {
    if (!isLive()) return;
    if (/^mailto:/i.test(targetUrl)) {
      event.preventDefault();
      createTab(buildMailtoTabUrl(targetUrl), { active: true, title: 'Compose Mail' });
      return;
    }
    if (/^file:\/\//i.test(targetUrl) && !isToolPageUrl(targetUrl) && isBlockedImagePath(targetUrl)) {
      event.preventDefault();
      showToast('Image files are not opened by TailstrikeBrowser');
    }
  });

  wc.setWindowOpenHandler(({ url }) => {
    if (/^mailto:/i.test(url)) {
      createTab(buildMailtoTabUrl(url), { active: true, title: 'Compose Mail' });
      return { action: 'deny' };
    }
    if (/^file:\/\//i.test(url) && !isToolPageUrl(url) && isBlockedImagePath(url)) {
      showToast('Image files are not opened by TailstrikeBrowser');
      return { action: 'deny' };
    }
    if (isOAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: '#05080f',
          icon: ICON_PATH,
          webPreferences: {
            partition,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true
          }
        }
      };
    }
    if (url && /^(https?|file):\/\//i.test(url)) {
      createTab(url, { active: true });
    }
    return { action: 'deny' };
  });

  tabs.push(tab);
  sortTabsPinnedFirst();

  wc.loadURL(normalized).catch(() => {
    tab.loading = false;
    emitState();
  });

  if (active || activeTabId === null) {
    switchTab(id);
  } else {
    emitState();
  }

  return tab;
}

function closeTab(tabId, { recordClosed = true } = {}) {
  const index = tabs.findIndex((t) => t.id === tabId);
  if (index === -1) return;

  const [removed] = tabs.splice(index, 1);
  if (splitTabId === tabId) splitTabId = null;
  pruneEmptyGroups();

  if (recordClosed && removed.url) {
    closedTabs.push({
      url: removed.url,
      title: isWebOSUrl(removed.url) ? 'New Tab' : (removed.title || 'New Tab')
    });
    if (closedTabs.length > MAX_CLOSED_TABS) closedTabs.shift();
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.contentView.removeChildView(removed.view);
    } catch {
      // Already detached
    }
  }

  if (!removed.view.webContents.isDestroyed()) {
    removed.view.webContents.close();
  }

  snapshotCurrentProfileTabs();

  if (tabs.length === 0) {
    activeTabId = null;
    createTab(WEBOS_URL, { active: true });
    return;
  }

  if (activeTabId === tabId) {
    const nextTab = tabs[Math.max(0, Math.min(index, tabs.length - 1))];
    switchTab(nextTab.id);
  } else {
    emitState();
  }
}

function clearAllViews() {
  for (const t of tabs) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.contentView.removeChildView(t.view);
      } catch {
        // Ignore
      }
    }
    if (!t.view.webContents.isDestroyed()) {
      t.view.webContents.close();
    }
  }
  tabs = [];
  activeTabId = null;
}

function restoreProfileTabs(profile) {
  const pinned = Array.isArray(profile.pinnedTabs) ? profile.pinnedTabs : [];
  const open = Array.isArray(profile.openTabs) ? profile.openTabs : [];

  for (const p of pinned) {
    createTab(p.url || WEBOS_URL, { active: false, pinned: true, title: p.title });
  }

  if (open.length > 0) {
    open.forEach((o, i) => {
      createTab(o.url || WEBOS_URL, { active: i === open.length - 1, pinned: false, title: o.title });
    });
  } else {
    createTab(WEBOS_URL, { active: true, title: 'New Tab' });
  }
}

function switchProfile(targetProfileId) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (targetProfileId === activeProfileId) return;
  const target = profiles.find((p) => p.id === targetProfileId);
  if (!target) return;

  snapshotCurrentProfileTabs();
  clearAllViews();
  closedTabs = [];
  findBarOpen = false;
  findResult = { activeMatchOrdinal: 0, matches: 0 };

  activeProfileId = target.id;
  saveProfiles();

  restoreProfileTabs(target);
  emitState();
}

function reopenClosedTab() {
  if (closedTabs.length === 0) return;
  const last = closedTabs.pop();
  createTab(last.url || WEBOS_URL, { active: true, title: last.title });
}

function togglePinTab(tabId) {
  const tab = tabs.find((t) => t.id === tabId);
  if (!tab) return;
  tab.pinned = !tab.pinned;
  sortTabsPinnedFirst();
  snapshotCurrentProfileTabs();
  emitState();
}

function toggleMuteTab(tabId) {
  const tab = tabs.find((t) => t.id === tabId);
  if (!tab || tab.view.webContents.isDestroyed()) return;
  tab.muted = !tab.muted;
  tab.view.webContents.setAudioMuted(tab.muted);
  emitState();
}

function duplicateTab(tabId) {
  const tab = tabs.find((t) => t.id === tabId);
  if (!tab) return;
  createTab(tab.url || WEBOS_URL, { active: true, title: tab.title });
}

function closeOtherTabs(keepTabId) {
  const toClose = tabs.filter((t) => t.id !== keepTabId && !t.pinned).map((t) => t.id);
  for (const id of toClose) {
    closeTab(id, { recordClosed: true });
  }
}

function closeTabsToRight(fromTabId) {
  const idx = tabs.findIndex((t) => t.id === fromTabId);
  if (idx === -1) return;
  const toClose = tabs
    .slice(idx + 1)
    .filter((t) => !t.pinned)
    .map((t) => t.id);
  for (const id of toClose) {
    closeTab(id, { recordClosed: true });
  }
}


function reorderTabsInPlace(tabId, targetTabId, position = 'before') {
  const fromIdx = tabs.findIndex((t) => t.id === tabId);
  if (fromIdx === -1) return { ok: false, error: 'Tab not found' };
  const moving = tabs[fromIdx];

  if (targetTabId === tabId) return { ok: true, moved: false };
  const targetIdx = tabs.findIndex((t) => t.id === targetTabId);
  if (targetIdx === -1) return { ok: false, error: 'Target tab not found' };

  const target = tabs[targetIdx];
  // Remove moving tab first
  tabs.splice(fromIdx, 1);

  // Compute safe insertion index keeping pinned tabs grouped at the front
  let insertIdx;
  if (moving.pinned !== target.pinned) {
    // Clamp to boundary of moving tab's own section (pinned vs unpinned)
    const lastPinnedIdx = tabs.reduce((acc, t, idx) => (t.pinned ? idx : acc), -1);
    insertIdx = moving.pinned ? lastPinnedIdx + 1 : lastPinnedIdx + 1;
  } else {
    const newTargetIdx = tabs.findIndex((t) => t.id === targetTabId);
    insertIdx = position === 'after' ? newTargetIdx + 1 : newTargetIdx;
  }

  insertIdx = Math.max(0, Math.min(tabs.length, insertIdx));
  tabs.splice(insertIdx, 0, moving);
  if (moving.pinned) snapshotCurrentProfileTabs();
  emitState();
  return { ok: true, moved: true, index: insertIdx };
}

function detachTabToNewWindow({ tabId, screenX, screenY } = {}) {
  const tab = getTabById(tabId);
  if (!tab) return { ok: false, error: 'Tab not found' };
  if (tabs.length <= 1) {
    showToast('Cannot tear off the only open tab');
    return { ok: false, reason: 'last-tab' };
  }

  const targetUrl = tab.sleeping ? (tab.savedUrl || WEBOS_URL) : (tab.url || WEBOS_URL);
  const title = tab.sleeping ? (tab.savedTitle || tab.title || 'TailstrikeBrowser') : (tab.title || 'TailstrikeBrowser');
  const { partition } = getProfileSession(activeProfileId);

  const winW = 1120;
  const winH = 740;
  let posX;
  let posY;
  try {
    const ptX = Number.isFinite(Number(screenX)) ? Math.round(Number(screenX)) : 160;
    const ptY = Number.isFinite(Number(screenY)) ? Math.round(Number(screenY)) : 120;
    const disp = screen && typeof screen.getDisplayNearestPoint === 'function'
      ? screen.getDisplayNearestPoint({ x: ptX, y: ptY })
      : null;
    const wa = disp && disp.workArea ? disp.workArea : { x: 0, y: 0, width: 1440, height: 900 };
    posX = Math.max(wa.x, Math.min(wa.x + Math.max(0, wa.width - winW), ptX - 180));
    posY = Math.max(wa.y, Math.min(wa.y + Math.max(0, wa.height - winH), ptY - 24));
  } catch {
    posX = undefined;
    posY = undefined;
  }

  const opts = {
    width: winW,
    height: winH,
    minWidth: 520,
    minHeight: 360,
    title: `${title} — TailstrikeBrowser`,
    backgroundColor: '#05080f',
    icon: ICON_PATH,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, isToolPageUrl(targetUrl) ? 'tool-preload.js' : 'webos-preload.js'),
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      plugins: true,
      spellcheck: true
    }
  };
  if (typeof posX === 'number' && typeof posY === 'number') {
    opts.x = posX;
    opts.y = posY;
  }

  const childWin = new BrowserWindow(opts);
  detachedWindows.add(childWin);

  const wc = childWin.webContents;
  if (wc && typeof wc.on === 'function') {
    wc.on('before-input-event', (event, input) => {
      if (!input || input.type !== 'keyDown') return;
      const ctrl = input.control || input.meta;
      if (input.key === 'F11') {
        childWin.setFullScreen(!childWin.isFullScreen());
        event.preventDefault();
      } else if (input.key === 'F12') {
        if (wc.isDevToolsOpened()) wc.closeDevTools();
        else wc.openDevTools({ mode: 'detach' });
        event.preventDefault();
      } else if (ctrl && (input.key || '').toLowerCase() === 'w') {
        childWin.close();
        event.preventDefault();
      }
    });
    wc.on('page-title-updated', (_e, newTitle) => {
      if (!childWin.isDestroyed() && newTitle) {
        childWin.setTitle(`${newTitle} — TailstrikeBrowser`);
      }
    });
    if (typeof wc.setWindowOpenHandler === 'function') {
      wc.setWindowOpenHandler(({ url }) => {
        if (/^mailto:/i.test(url)) {
          createTab(buildMailtoTabUrl(url), { active: true, title: 'Compose Mail' });
          return { action: 'deny' };
        }
        if (/^file:\/\//i.test(url) && !isToolPageUrl(url) && isBlockedImagePath(url)) {
          showToast('Image files are not opened by TailstrikeBrowser');
          return { action: 'deny' };
        }
        if (url && /^(https?|file):\/\//i.test(url)) {
          createTab(url, { active: true });
        }
        return { action: 'deny' };
      });
    }
  }

  childWin.on('closed', () => {
    detachedWindows.delete(childWin);
  });

  if (typeof childWin.loadURL === 'function') {
    childWin.loadURL(targetUrl).catch(() => {});
  }

  closeTab(tabId, { recordClosed: false });
  return { ok: true, url: targetUrl };
}

function showTabContextMenu(tabId) {
  const tab = tabs.find((t) => t.id === tabId);
  if (!tab || !mainWindow || mainWindow.isDestroyed()) return;

  const idx = tabs.findIndex((t) => t.id === tabId);
  const hasClosableOthers = tabs.some((t) => t.id !== tabId && !t.pinned);
  const hasClosableRight = tabs.slice(idx + 1).some((t) => !t.pinned);

  showCustomContextMenu([
    {
      label: tab.pinned ? 'Unpin tab' : 'Pin tab',
      click: () => togglePinTab(tabId)
    },
    {
      label: tab.muted ? 'Unmute site' : 'Mute site',
      click: () => toggleMuteTab(tabId)
    },
    {
      label: 'Duplicate tab',
      click: () => duplicateTab(tabId)
    },
    ...(cloudState.connected ? [
      {
        label: 'Send to All Devices',
        click: () => {
          const url = tab.sleeping ? tab.savedUrl : tab.url;
          cybercloud.sendTab(cloudState.serverUrl, cloudSecrets.token, { targetDeviceId: 'all', url, title: tab.title })
            .then((r) => showToast(r.ok ? 'Sent tab to all devices' : (r.error || 'Send failed')));
        }
      },
      ...((cloudState.devices || []).slice(0, 4).map((d) => ({
        label: `Send to ${d.name || d.deviceName || 'Device'}`,
        click: () => {
          const url = tab.sleeping ? tab.savedUrl : tab.url;
          cybercloud.sendTab(cloudState.serverUrl, cloudSecrets.token, { targetDeviceId: d.id, url, title: tab.title })
            .then((r) => showToast(r.ok ? `Sent tab to ${d.name || d.deviceName || 'Device'}` : (r.error || 'Send failed')));
        }
      })))
    ] : []),
    {
      label: splitTabId === tabId ? 'Close split view' : 'Open in split view',
      click: () => {
        if (splitTabId === tabId) {
          detachViewSafe(tab.view);
          splitTabId = null;
        } else {
          if (tabId === activeTabId) {
            const other = tabs.find((t) => t.id !== tabId);
            splitTabId = other ? other.id : null;
          } else {
            if (splitTabId !== null) {
              const old = getTabById(splitTabId);
              if (old) detachViewSafe(old.view);
            }
            if (tab.sleeping) wakeTab(tab.id);
            splitTabId = tabId;
          }
        }
        layoutActiveView();
        emitState();
      }
    },
    {
      label: tab.sleeping ? 'Wake tab' : 'Sleep / Hibernate tab',
      enabled: tab.sleeping || (tab.id !== activeTabId && tab.id !== splitTabId),
      click: () => {
        if (tab.sleeping) wakeTab(tabId);
        else hibernateTab(tabId, { force: true });
      }
    },
    {
      label: tab.groupId ? 'Remove from group' : 'Add to Teal group',
      click: () => {
        if (tab.groupId) {
          tab.groupId = null;
        } else {
          const g = tabGroups.find((x) => x.color === 'teal') || ensureGroup('Teal', 'teal');
          tab.groupId = g.id;
        }
        pruneEmptyGroups();
        emitState();
      }
    },
    {
      label: 'Add to Cobalt group',
      click: () => {
        const g = tabGroups.find((x) => x.color === 'cobalt') || ensureGroup('Cobalt', 'cobalt');
        tab.groupId = g.id;
        emitState();
      }
    },
    {
      label: 'Reload tab',
      shortcut: 'Ctrl+R',
      click: () => {
        if (!tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
      }
    },
    { type: 'separator' },
    {
      label: 'Close other tabs',
      enabled: hasClosableOthers,
      click: () => closeOtherTabs(tabId)
    },
    {
      label: 'Close tabs to the right',
      enabled: hasClosableRight,
      click: () => closeTabsToRight(tabId)
    },
    {
      label: 'Close tab',
      shortcut: 'Ctrl+W',
      danger: true,
      click: () => closeTab(tabId)
    }
  ], { width: 224 });
}

function registerIpcHandlers() {
  ipcMain.handle('browser:get-state', () => buildStatePayload());

  // Safe WebOS framing toggle (double-gated by preload + sender URL check)
  ipcMain.on('webos:set-frames', (event, enabled) => {
    const senderUrl = (event.senderFrame && event.senderFrame.url) || (event.sender && event.sender.getURL()) || '';
    if (!isWebOSUrl(senderUrl)) return;
    webosStripFrames = Boolean(enabled);
    saveSettings();
    emitState();
  });

  // WebOS media index sync (double-gated by sender URL)
  ipcMain.on('webos:media-index', (event, files) => {
    const senderUrl = (event.senderFrame && event.senderFrame.url) || (event.sender && event.sender.getURL()) || '';
    if (!isWebOSUrl(senderUrl)) return;
    if (!Array.isArray(files)) return;
    const clean = files
      .filter((f) => f && typeof f.path === 'string' && typeof f.name === 'string')
      .slice(0, 500)
      .map((f) => ({
        path: String(f.path),
        name: String(f.name),
        mimeType: typeof f.mimeType === 'string' ? f.mimeType : 'application/octet-stream',
        isVideo: Boolean(f.isVideo)
      }));
    webosMediaByProfile.set(activeProfileId, clean);
    emitState();
  });

  // Play a WebOS media file directly in TailstrikeBrowser's Media Player drawer
  ipcMain.on('webos:play-media', (event, payload) => {
    const senderUrl = (event.senderFrame && event.senderFrame.url) || (event.sender && event.sender.getURL()) || '';
    if (!isWebOSUrl(senderUrl) || !payload || typeof payload !== 'object') return;
    const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : 'WebOS Media';
    const mimeType = typeof payload.mimeType === 'string' ? payload.mimeType : 'audio/mpeg';
    const isVideo = Boolean(payload.isVideo) || mimeType.startsWith('video/');
    activeDrawer = 'media';
    layoutActiveView();
    emitState();
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('media:load-webos-file', {
        name,
        mimeType,
        isVideo,
        path: typeof payload.path === 'string' ? payload.path : '',
        enqueue: Boolean(payload.enqueue),
        autoplay: payload.autoplay !== false,
        buffer: payload.buffer || null,
        dataUrl: typeof payload.dataUrl === 'string' ? payload.dataUrl : null
      });
    }
  });

  ipcMain.handle('webos:list-media', () => {
    return webosMediaByProfile.get(activeProfileId) || [];
  });

  ipcMain.handle('webos:play-file', async (_event, filePathOrPayload) => {
    const filePath = typeof filePathOrPayload === 'string'
      ? filePathOrPayload
      : (filePathOrPayload && typeof filePathOrPayload.path === 'string' ? filePathOrPayload.path : '');
    const enqueue = Boolean(filePathOrPayload && typeof filePathOrPayload === 'object' && filePathOrPayload.enqueue);
    const autoplay = !(filePathOrPayload && typeof filePathOrPayload === 'object' && filePathOrPayload.autoplay === false);
    if (!filePath.trim()) {
      return { ok: false, message: 'Invalid file path.' };
    }
    const existingTab = tabs.find((t) => isWebOSUrl(t.url) && !t.view.webContents.isDestroyed());
    if (existingTab) {
      existingTab.view.webContents.send('webos:request-media', { path: filePath, enqueue, autoplay });
      return { ok: true };
    }

    // No WebOS tab is currently open — load WebOS briefly offscreen under the active profile session
    const { partition } = getProfileSession(activeProfileId);
    const tempView = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'webos-preload.js'),
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    const tempWc = tempView.webContents;
    try {
      await tempWc.loadURL(WEBOS_URL);
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (!tempWc.isDestroyed()) {
        tempWc.send('webos:request-media', { path: filePath, enqueue, autoplay });
      }
      // Give WebOS a moment to read IndexedDB & send the IPC buffer back
      setTimeout(() => {
        if (!tempWc.isDestroyed()) tempWc.close();
      }, 2500);
      return { ok: true };
    } catch {
      if (!tempWc.isDestroyed()) tempWc.close();
      return { ok: false, message: 'Could not open WebOS storage.' };
    }
  });

  ipcMain.handle('nav:go', (_event, input) => {
    const tab = getActiveTab();
    if (!tab || tab.view.webContents.isDestroyed()) return;
    const rawStr = String(input || '').trim();
    if (/^file:\/\//i.test(rawStr) && isBlockedImagePath(rawStr)) {
      showToast('Image files are not opened by TailstrikeBrowser');
      return;
    }
    if (/^mailto:/i.test(rawStr)) {
      createTab(buildMailtoTabUrl(rawStr), { active: true, title: 'Compose Mail' });
      return;
    }
    const targetUrl = normalizeUrl(input);
    tab.url = targetUrl;
    if (isWebOSUrl(targetUrl)) {
      tab.title = 'New Tab';
      tab.favicon = null;
    }
    tab.view.webContents.loadURL(targetUrl).catch(() => {
      tab.loading = false;
      emitState();
    });
    emitState();
  });

  ipcMain.handle('nav:back', () => {
    const tab = getActiveTab();
    if (!tab || tab.view.webContents.isDestroyed()) return;
    const nav = tab.view.webContents.navigationHistory;
    if (nav && nav.canGoBack()) nav.goBack();
  });

  ipcMain.handle('nav:forward', () => {
    const tab = getActiveTab();
    if (!tab || tab.view.webContents.isDestroyed()) return;
    const nav = tab.view.webContents.navigationHistory;
    if (nav && nav.canGoForward()) nav.goForward();
  });

  ipcMain.handle('nav:reload', () => {
    const tab = getActiveTab();
    if (!tab || tab.view.webContents.isDestroyed()) return;
    tab.view.webContents.reload();
  });

  ipcMain.handle('nav:stop', () => {
    const tab = getActiveTab();
    if (!tab || tab.view.webContents.isDestroyed()) return;
    tab.view.webContents.stop();
  });

  ipcMain.handle('nav:home', () => {
    const tab = getActiveTab();
    if (!tab || tab.view.webContents.isDestroyed()) return;
    tab.url = WEBOS_URL;
    tab.title = 'New Tab';
    tab.favicon = null;
    tab.view.webContents.loadURL(WEBOS_URL).catch(() => {});
    emitState();
  });

  ipcMain.handle('tab:new', (_event, url) => {
    createTab(url ? normalizeUrl(url) : WEBOS_URL, { active: true });
  });

  ipcMain.handle('tab:switch', (_event, tabId) => switchTab(tabId));
  ipcMain.handle('tab:close', (_event, tabId) => closeTab(tabId));
  ipcMain.handle('tab:toggle-pin', (_event, tabId) => togglePinTab(tabId));
  ipcMain.handle('tab:toggle-mute', (_event, tabId) => toggleMuteTab(tabId));
  ipcMain.handle('tab:reopen-closed', () => reopenClosedTab());
  ipcMain.handle('tab:context-menu', (_event, tabId) => showTabContextMenu(tabId));
  ipcMain.handle('tabs:reorder', (_event, payload = {}) => reorderTabsInPlace(payload.tabId, payload.targetTabId, payload.position));
  ipcMain.handle('tabs:detach-to-window', (_event, payload = {}) => detachTabToNewWindow(payload));

  // Profiles
  ipcMain.handle('profile:switch', (_event, profileId) => {
    switchProfile(profileId);
    emitHistoryUpdated();
    return buildStatePayload();
  });

  ipcMain.handle('profile:create', (_event, payload = {}) => {
    const name = String(payload.name || '').trim() || `Profile ${profiles.length + 1}`;
    const color = PROFILE_COLORS.includes(payload.color)
      ? payload.color
      : PROFILE_COLORS[profiles.length % PROFILE_COLORS.length];
    const id = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    profiles.push({
      id,
      name,
      color,
      bookmarks: DEFAULT_BOOKMARKS.map((b) => ({ ...b })),
      pinnedTabs: [],
      openTabs: []
    });
    saveProfiles();
    switchProfile(id);
    return buildStatePayload();
  });

  ipcMain.handle('profile:rename', (_event, payload = {}) => {
    const target = profiles.find((p) => p.id === payload.id);
    const name = String(payload.name || '').trim();
    if (target && name) {
      target.name = name;
      saveProfiles();
      emitState();
    }
    return buildStatePayload();
  });

  ipcMain.handle('profile:delete', (_event, profileId) => {
    if (profiles.length <= 1) return buildStatePayload();
    const idx = profiles.findIndex((p) => p.id === profileId);
    if (idx === -1) return buildStatePayload();

    const deletingActive = activeProfileId === profileId;
    profiles.splice(idx, 1);
    deleteProfileHistoryFile(profileId);

    if (deletingActive) {
      clearAllViews();
      closedTabs = [];
      activeProfileId = profiles[Math.max(0, idx - 1)].id;
      saveProfiles();
      restoreProfileTabs(getActiveProfile());
    } else {
      saveProfiles();
    }
    emitHistoryUpdated();
    emitState();
    return buildStatePayload();
  });

  ipcMain.handle('zoom:in', () => {
    const tab = getActiveTab();
    if (tab) setZoom(tab, tab.zoomFactor + ZOOM_STEP);
  });

  ipcMain.handle('zoom:out', () => {
    const tab = getActiveTab();
    if (tab) setZoom(tab, tab.zoomFactor - ZOOM_STEP);
  });

  ipcMain.handle('zoom:reset', () => {
    const tab = getActiveTab();
    if (tab) setZoom(tab, 1.0);
  });

  ipcMain.handle('ui:drawer', (_event, name) => {
    const allowed = ['bookmarks', 'history', 'downloads', 'extensions', 'media', 'settings'];
    activeDrawer = allowed.includes(name) ? name : null;
    layoutActiveView();
    emitState();
  });

  ipcMain.handle('profile:toggle-popup', () => toggleProfilePopup());
  ipcMain.on('profile:popup-close', () => closeProfilePopup());
  ipcMain.handle('window:new', (_e, url) => { createMainWindow(url || WEBOS_URL); return { ok: true }; });
  ipcMain.handle('menu:show-main', () => showMainMenu());
  ipcMain.on('context-menu:select', (_event, actionId) => {
    const fn = contextMenuActions.get(actionId);
    closeContextMenu();
    if (typeof fn === 'function') {
      try { fn(); } catch {}
    }
  });
  ipcMain.on('context-menu:close', () => closeContextMenu());

  ipcMain.handle('settings:update', (_event, partial = {}) => {
    if (partial && typeof partial === 'object') {
      if (typeof partial.showBookmarksBar === 'boolean') settings.showBookmarksBar = partial.showBookmarksBar;
      if (typeof partial.lowGlow === 'boolean') settings.lowGlow = partial.lowGlow;
      if (typeof partial.googleSignInCompat === 'boolean') settings.googleSignInCompat = partial.googleSignInCompat;
      if (['balanced', 'teal', 'cobalt'].includes(partial.colorEmphasis)) settings.colorEmphasis = partial.colorEmphasis;
      if (Object.prototype.hasOwnProperty.call(SEARCH_ENGINES, partial.searchEngine)) settings.searchEngine = partial.searchEngine;
      if (['newtab', 'restore'].includes(partial.startupMode)) settings.startupMode = partial.startupMode;
      if (typeof partial.webosStripFrames === 'boolean') {
        settings.webosStripFrames = partial.webosStripFrames;
        webosStripFrames = partial.webosStripFrames;
      }
      if (partial.toolbarItems && typeof partial.toolbarItems === 'object') {
        settings.toolbarItems = {
          adblock: false, ram: false, split: false, reader: false, capture: false,
          passwords: false, media: false, extensions: false, downloads: false,
          ...(settings.toolbarItems || {}),
          ...partial.toolbarItems
        };
      }
      saveSettings();
      broadcastSettingsToAllWindows();
    }
    return buildStatePayload();
  });

  ipcMain.handle('privacy:clear-profile', async () => {
    const profile = getActiveProfile();
    if (!profile) return { ok: false, error: 'No active profile' };
    try {
      const ses = getProfileSession(profile.id);
      await ses.clearCache();
      await ses.clearStorageData();
      return { ok: true, profileName: profile.name };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Clear failed' };
    }
  });

  ipcMain.handle('app:info', () => ({
    name: 'TailstrikeBrowser',
    version: app.getVersion() || '1.0.0',
    electron: process.versions.electron || '',
    chrome: process.versions.chrome || '',
    node: process.versions.node || '',
    platform: process.platform
  }));

  ipcMain.handle('browser:isDefault', () => ({
    isDefault: Boolean(app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https'))
  }));

  ipcMain.handle('browser:setDefault', async () => {
    try {
      const httpOk = app.setAsDefaultProtocolClient('http');
      const httpsOk = app.setAsDefaultProtocolClient('https');
      if (process.platform === 'win32') {
        await shell.openExternal('ms-settings:defaultapps');
      }
      return {
        ok: Boolean(httpOk || httpsOk || process.platform === 'win32'),
        isDefault: Boolean(app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https')),
        openedSettings: process.platform === 'win32'
      };
    } catch (err) {
      return { ok: false, isDefault: false, error: err && err.message ? err.message : 'Unable to update default browser' };
    }
  });

  // Widevine DRM IPC handlers
  ipcMain.handle('widevine:status', () => ({ ...widevineState }));

  ipcMain.handle('widevine:set-enabled', (_event, enabled) => {
    settings.widevineEnabled = Boolean(enabled);
    saveSettings();
    widevineState.enabled = settings.widevineEnabled;
    widevineState.requiresRestart = true;
    return { ...widevineState };
  });

  ipcMain.handle('widevine:reset-path', () => {
    settings.widevineCdmPath = '';
    saveSettings();
    widevineState.customPath = '';
    widevineState.requiresRestart = true;
    if (hasCastlabsEcs) {
      widevineState.found = false;
      widevineState.binaryPath = '';
      widevineState.version = '';
      widevineState.source = 'ecs';
    } else {
      const hit = detectWidevineCdm();
      widevineState.found = Boolean(hit);
      widevineState.binaryPath = hit ? hit.binaryPath : '';
      widevineState.version = hit ? hit.version : '';
      widevineState.source = hit ? hit.source : '';
    }
    return { ...widevineState };
  });

  ipcMain.handle('widevine:pick-cdm', async () => {
    const ext = process.platform === 'win32' ? ['dll'] : (process.platform === 'darwin' ? ['dylib'] : ['so']);
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select WidevineCdm folder or CDM binary',
      properties: ['openFile', 'openDirectory'],
      filters: [
        { name: 'Widevine CDM Binary', extensions: ext },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) {
      return { canceled: true, ...widevineState };
    }
    const chosen = res.filePaths[0];
    const hit = searchWidevineInDir(chosen, 4);
    if (!hit) {
      return {
        canceled: false,
        ok: false,
        error: `Could not find ${widevineBinaryName()} in selected path.`,
        ...widevineState
      };
    }
    settings.widevineCdmPath = chosen;
    saveSettings();
    widevineState.customPath = chosen;
    widevineState.found = true;
    widevineState.binaryPath = hit.binaryPath;
    widevineState.version = hit.version;
    widevineState.source = 'custom';
    widevineState.requiresRestart = true;
    return { canceled: false, ok: true, ...widevineState };
  });

  ipcMain.on('app:relaunch', () => {
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('file:open-dialog', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Open File in TailstrikeBrowser',
      properties: ['openFile'],
      filters: [
        { name: 'Supported Files', extensions: ['pdf', 'html', 'htm', 'xhtml', 'txt', 'md', 'json', 'xml', 'csv', 'log', 'js', 'ts', 'css', 'py', 'c', 'cpp', 'h', 'java', 'rs', 'go', 'sh', 'bat', 'ini', 'yaml', 'yml', 'sql', 'toml', 'env', 'mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'mp4', 'webm', 'mov', 'mkv'] }
      ]
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
    return openLocalFileRouted(res.filePaths[0]);
  });

  ipcMain.handle('file:open-path', (_event, filePath) => {
    return openLocalFileRouted(filePath);
  });

  ipcMain.handle('pdf:open-studio', (_event, pdfUrl) => {
    createTab(buildPdfStudioUrl(pdfUrl || '', pdfUrl ? 'edit' : 'native'), { active: true, title: 'PDF Studio' });
    return { ok: true };
  });

  // Safe tool-page IPCs (gated strictly to built-in tool pages)
  const checkToolSender = (event) => {
    const senderUrl = (event.senderFrame && event.senderFrame.url) || (event.sender && event.sender.getURL()) || '';
    return isToolPageUrl(senderUrl);
  };

  ipcMain.handle('tool:read-file', (event, filePath) => {
    if (!checkToolSender(event)) return { ok: false, error: 'Unauthorized' };
    if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) return { ok: false, error: 'File not found' };
    if (isBlockedImagePath(filePath)) return { ok: false, error: 'Image files are not opened by TailstrikeBrowser' };
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > 15 * 1024 * 1024) return { ok: false, error: 'File exceeds 15 MB viewer limit' };
      return { ok: true, filePath, fileName: path.basename(filePath), content: fs.readFileSync(filePath, 'utf8') };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Read error' };
    }
  });

  ipcMain.handle('tool:save-file', (event, payload = {}) => {
    if (!checkToolSender(event)) return { ok: false, error: 'Unauthorized' };
    const fp = payload.filePath;
    if (!fp || typeof fp !== 'string' || isBlockedImagePath(fp)) return { ok: false, error: 'Invalid path' };
    try {
      fs.writeFileSync(fp, String(payload.content ?? ''), 'utf8');
      return { ok: true, filePath: fp, fileName: path.basename(fp) };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Save error' };
    }
  });

  ipcMain.handle('tool:save-file-as', async (event, payload = {}) => {
    if (!checkToolSender(event)) return { ok: false, error: 'Unauthorized' };
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: payload.defaultName || 'untitled.txt'
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(res.filePath, String(payload.content ?? ''), 'utf8');
      return { ok: true, filePath: res.filePath, fileName: path.basename(res.filePath) };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Save error' };
    }
  });

  ipcMain.handle('tool:save-pdf', async (event, payload = {}) => {
    if (!checkToolSender(event)) return { ok: false, error: 'Unauthorized' };
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: payload.defaultName || 'annotated.pdf',
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    try {
      const buf = Buffer.from(Uint8Array.from(payload.bytes || []));
      fs.writeFileSync(res.filePath, buf);
      return { ok: true, filePath: res.filePath, fileName: path.basename(res.filePath) };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Save error' };
    }
  });

  ipcMain.handle('tool:open-pdf', async (event) => {
    if (!checkToolSender(event)) return { ok: false, error: 'Unauthorized' };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Open PDF',
      properties: ['openFile'],
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
    const fp = res.filePaths[0];
    return { ok: true, url: pathToFileURL(fp).toString(), name: path.basename(fp) };
  });

  ipcMain.handle('tool:open-url', (event, targetUrl) => {
    if (!checkToolSender(event)) return { ok: false };
    if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
      createTab(targetUrl, { active: true });
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('tool:open-system-mail', async (event, mailtoUrl) => {
    if (!checkToolSender(event)) return { ok: false, error: 'Unauthorized' };
    if (!mailtoUrl || !/^mailto:/i.test(mailtoUrl)) return { ok: false, error: 'Invalid mailto URL' };
    if (app.isDefaultProtocolClient('mailto')) {
      return { ok: false, error: 'TailstrikeBrowser is currently the default mailto handler. Use Gmail, Outlook Web, or Yahoo Mail above, or change your default Mail app in Windows Settings.' };
    }
    try {
      await shell.openExternal(mailtoUrl);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Failed to open system mail app' };
    }
  });

  ipcMain.handle('tool:copy-text', (event, text) => {
    if (!checkToolSender(event)) return { ok: false };
    clipboard.writeText(String(text ?? ''));
    return { ok: true };
  });

  // Built-in Ad & Tracker Blocker
  ipcMain.handle('adblock:toggle', (_event, enabled) => {
    settings.adblockEnabled = typeof enabled === 'boolean' ? enabled : !settings.adblockEnabled;
    saveSettings();
    emitState();
    return { ok: true, enabled: settings.adblockEnabled };
  });

  ipcMain.handle('adblock:whitelist-toggle', (_event, rawHost) => {
    const host = extractHost(rawHost && /^https?:\/\//i.test(rawHost) ? rawHost : `https://${rawHost || ''}`) || String(rawHost || '').toLowerCase().replace(/^www\./, '').trim();
    if (!host) return { ok: false };
    const list = Array.isArray(settings.adblockWhitelist) ? [...settings.adblockWhitelist] : [];
    const idx = list.indexOf(host);
    if (idx === -1) {
      list.push(host);
      showToast(`Ad blocker paused on ${host}`);
    } else {
      list.splice(idx, 1);
      showToast(`Ad blocker resumed on ${host}`);
    }
    settings.adblockWhitelist = list;
    saveSettings();
    emitState();
    return { ok: true, whitelisted: idx === -1, whitelist: list };
  });


  ipcMain.handle('adblock:popup', (_event, anchorRect) => toggleAdblockPopup(anchorRect));
  ipcMain.handle('memory:popup', (_event, anchorRect) => toggleMemoryPopup(anchorRect));
  ipcMain.on('popup:close', (_event, kind) => {
    if (!kind || kind === 'all') closeAllToolbarPopups(null);
    else closeChildPopup(kind);
  });

  ipcMain.on('passwords:detected', (_event, payload) => {
    handlePasswordDetected(payload);
  });
  ipcMain.handle('passwords:pending-get', () => pendingPasswordOffer);
  ipcMain.handle('passwords:pending-save', (_event, payload = {}) => {
    if (!pendingPasswordOffer) return { ok: false };
    const vault = readPasswordsVault();
    const id = pendingPasswordOffer.existingId || `pw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const record = {
      id,
      site: pendingPasswordOffer.origin,
      username: String(payload.username !== undefined ? payload.username : pendingPasswordOffer.username).trim(),
      password: String(payload.password !== undefined ? payload.password : pendingPasswordOffer.password),
      notes: '',
      updatedAt: Date.now()
    };
    const idx = vault.entries.findIndex((x) => x.id === id);
    if (idx >= 0) vault.entries[idx] = record;
    else vault.entries.unshift(record);
    const encrypted = writePasswordsVault(vault.entries);
    const wasUpdate = pendingPasswordOffer.isUpdate;
    pendingPasswordOffer = null;
    closeChildPopup('savePassword');
    showToast(wasUpdate ? 'Password updated in Vault' : 'Password saved to Vault');
    return { ok: true, encrypted };
  });
  ipcMain.handle('passwords:pending-dismiss', () => {
    pendingPasswordOffer = null;
    closeChildPopup('savePassword');
    return { ok: true };
  });
  ipcMain.handle('passwords:pending-never', (_event, origin) => {
    const key = normalizeOriginKey(origin || (pendingPasswordOffer && pendingPasswordOffer.origin) || '');
    if (key) {
      const list = Array.isArray(settings.neverSaveSites) ? [...settings.neverSaveSites] : [];
      if (!list.includes(key)) list.push(key);
      settings.neverSaveSites = list;
      saveSettings();
      showToast(`Won't ask to save passwords for ${key}`);
    }
    pendingPasswordOffer = null;
    closeChildPopup('savePassword');
    return { ok: true };
  });

  ipcMain.handle('adblock:stats', () => {
    const tab = getActiveTab();
    return {
      enabled: Boolean(settings.adblockEnabled),
      tabBlocked: tab ? (tab.blockedCount || 0) : 0,
      totalBlocked: totalAdsBlocked,
      whitelist: Array.isArray(settings.adblockWhitelist) ? settings.adblockWhitelist : []
    };
  });

  // Tab Hibernation & RAM Meter
  ipcMain.handle('tabs:hibernate', (_event, tabId) => hibernateTab(tabId, { force: true }));
  ipcMain.handle('tabs:wake', (_event, tabId) => wakeTab(tabId));
  ipcMain.handle('tabs:sleep-idle', () => {
    const res = sleepIdleTabs({ force: true });
    showToast(res.count > 0 ? `Slept ${res.count} idle tab(s)` : 'No idle tabs to sleep');
    return res;
  });
  ipcMain.handle('metrics:ram', () => getRamMetrics());

  // Split-Screen Tabs
  ipcMain.handle('split:toggle', (_event, tabId) => {
    const target = tabId ? getTabById(tabId) : tabs.find((t) => t.id !== activeTabId);
    if (!target || target.id === activeTabId) {
      if (splitTabId !== null) {
        const old = getTabById(splitTabId);
        if (old) detachViewSafe(old.view);
        splitTabId = null;
        layoutActiveView();
        emitState();
        return { ok: true, splitTabId: null };
      }
      const created = createTab(WEBOS_URL, { active: false, title: 'New Tab' });
      if (!created) return { ok: false };
      splitTabId = created.id;
    } else if (splitTabId === target.id) {
      detachViewSafe(target.view);
      splitTabId = null;
    } else {
      if (splitTabId !== null) {
        const old = getTabById(splitTabId);
        if (old) detachViewSafe(old.view);
      }
      if (target.sleeping) wakeTab(target.id);
      splitTabId = target.id;
    }
    if (splitTabId !== null) {
      const s = getTabById(splitTabId);
      if (s && startupComplete) attachViewSafe(s.view);
    }
    layoutActiveView();
    emitState();
    return { ok: true, splitTabId };
  });

  ipcMain.handle('split:close', () => {
    if (splitTabId !== null) {
      const old = getTabById(splitTabId);
      if (old) detachViewSafe(old.view);
      splitTabId = null;
    }
    layoutActiveView();
    emitState();
    return { ok: true };
  });

  ipcMain.handle('split:resize', (_event, ratio) => {
    const num = Number(ratio);
    if (Number.isFinite(num)) {
      splitRatio = Math.min(0.8, Math.max(0.2, num));
      layoutActiveView();
    }
    return { ok: true, splitRatio };
  });

  // Tab Groups & Workspaces
  ipcMain.handle('group:assign', (_event, payload = {}) => {
    const tab = getTabById(payload.tabId);
    if (!tab) return { ok: false };
    if (payload.groupId) {
      tab.groupId = payload.groupId;
    } else if (payload.create) {
      const g = ensureGroup(payload.name, payload.color || 'teal');
      tab.groupId = g.id;
    } else {
      tab.groupId = null;
    }
    pruneEmptyGroups();
    emitState();
    return { ok: true };
  });

  ipcMain.handle('group:toggle-collapse', (_event, groupId) => {
    const g = tabGroups.find((x) => x.id === groupId);
    if (!g) return { ok: false };
    g.collapsed = !g.collapsed;
    emitState();
    return { ok: true, collapsed: g.collapsed };
  });

  ipcMain.handle('group:ungroup', (_event, groupId) => {
    for (const t of tabs) {
      if (t.groupId === groupId) t.groupId = null;
    }
    pruneEmptyGroups();
    emitState();
    return { ok: true };
  });

  ipcMain.handle('group:close', (_event, groupId) => {
    const ids = tabs.filter((t) => t.groupId === groupId).map((t) => t.id);
    for (const id of ids) closeTab(id);
    pruneEmptyGroups();
    emitState();
    return { ok: true };
  });

  ipcMain.handle('workspace:switch', (_event, workspaceId) => switchWorkspace(workspaceId));

  // Encrypted Password Manager
  ipcMain.handle('passwords:open', () => {
    createTab(PASSWORDS_URL, { active: true, title: 'Password Vault' });
    return { ok: true };
  });

  ipcMain.handle('passwords:list', (event) => {
    if (!isAuthorizedPasswordSender(event)) return { ok: false, error: 'Unauthorized', entries: [] };
    const vault = readPasswordsVault();
    return { ok: true, encrypted: vault.encrypted, entries: vault.entries };
  });

  ipcMain.handle('passwords:save', (event, entry = {}) => {
    if (!isAuthorizedPasswordSender(event)) return { ok: false, error: 'Unauthorized' };
    const vault = readPasswordsVault();
    const id = entry.id || `pw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const record = {
      id,
      site: String(entry.site || '').trim(),
      username: String(entry.username || '').trim(),
      password: String(entry.password || ''),
      notes: String(entry.notes || '').trim(),
      updatedAt: Date.now()
    };
    const idx = vault.entries.findIndex((x) => x.id === id);
    if (idx >= 0) vault.entries[idx] = record;
    else vault.entries.unshift(record);
    const encrypted = writePasswordsVault(vault.entries);
    return { ok: true, encrypted, entry: record };
  });

  ipcMain.handle('passwords:delete', (event, id) => {
    if (!isAuthorizedPasswordSender(event)) return { ok: false, error: 'Unauthorized' };
    const vault = readPasswordsVault();
    const next = vault.entries.filter((x) => x.id !== id);
    const encrypted = writePasswordsVault(next);
    return { ok: true, encrypted };
  });

  ipcMain.handle('passwords:autofill', async (_event, id) => {
    const tab = getActiveTab();
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false, error: 'No active tab' };
    const vault = readPasswordsVault();
    const entry = vault.entries.find((x) => x.id === id);
    if (!entry) return { ok: false, error: 'Entry not found' };
    const userJson = JSON.stringify(entry.username || '');
    const passJson = JSON.stringify(entry.password || '');
    const js = `(() => {
      const setVal = (el, val) => {
        if (!el) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(el, val); else el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      const pw = document.querySelector('input[type="password"]:not([disabled])');
      const user = document.querySelector('input[type="email"], input[name*="user" i], input[name*="email" i], input[autocomplete="username"], input[type="text"]:not([disabled])');
      if (user) setVal(user, ${userJson});
      if (pw) setVal(pw, ${passJson});
      return Boolean(user || pw);
    })();`;
    try {
      const filled = await tab.view.webContents.executeJavaScript(js, true);
      showToast(filled ? 'Credentials autofilled (not submitted)' : 'No login fields found on this page');
      return { ok: true, filled: Boolean(filled) };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Autofill failed' };
    }
  });

  // Reader Mode & Web Capture
  ipcMain.handle('reader:toggle', () => toggleReaderModeOnActiveTab());

  ipcMain.handle('capture:visible', async (_event, mode = 'save') => {
    const tab = getActiveTab();
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false, error: 'No active tab' };
    try {
      const img = await tab.view.webContents.capturePage();
      if (mode === 'copy') {
        clipboard.writeImage(img);
        showToast('Screenshot copied to clipboard');
        return { ok: true, mode: 'copy' };
      }
      const res = await dialog.showSaveDialog(mainWindow, {
        defaultPath: `tailstrikebrowser-capture-${Date.now()}.png`,
        filters: [{ name: 'PNG Image', extensions: ['png'] }]
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(res.filePath, img.toPNG());
      showToast(`Saved screenshot: ${path.basename(res.filePath)}`);
      return { ok: true, mode: 'save', filePath: res.filePath };
    } catch (err) {
      showToast('Screenshot failed');
      return { ok: false, error: err && err.message ? err.message : 'Capture failed' };
    }
  });


  // CyberCloud Sync & Send Tab IPC
  ipcMain.handle('cybercloud:test', async (_event, serverUrl) => {
    const target = serverUrl || cloudState.serverUrl;
    const res = await cybercloud.healthCheck(target);
    return { ok: res.ok, status: res.status, data: res.data, error: res.error };
  });

  ipcMain.handle('cybercloud:save-config', (_event, payload = {}) => {
    if (typeof payload.serverUrl === 'string') cloudState.serverUrl = cybercloud.normalizeBaseUrl(payload.serverUrl);
    if (typeof payload.deviceName === 'string') cloudState.deviceName = payload.deviceName.trim();
    if (typeof payload.autoSync === 'boolean') cloudState.autoSync = payload.autoSync;
    if (typeof payload.autoOpenTabs === 'boolean') cloudState.autoOpenTabs = payload.autoOpenTabs;
    if (typeof payload.passphrase === 'string' && payload.passphrase.length > 0) {
      cloudSecrets.passphrase = payload.passphrase;
      cloudState.hasPassphrase = true;
    }
    saveCyberCloudConfig();
    emitState();
    return { ok: true };
  });

  ipcMain.handle('cybercloud:register', async (_event, payload = {}) => {
    const serverUrl = cybercloud.normalizeBaseUrl(payload.serverUrl || cloudState.serverUrl);
    const deviceName = String(payload.deviceName || cloudState.deviceName || `TailstrikeBrowser-${process.platform}`).trim();
    const res = await cybercloud.register(serverUrl, {
      username: String(payload.username || '').trim(),
      password: String(payload.password || ''),
      deviceName,
      inviteCode: String(payload.inviteCode || '').trim()
    });
    if (!res.ok || !res.data || !res.data.token) {
      cloudState.error = res.error || 'Registration failed';
      emitState();
      return { ok: false, error: cloudState.error };
    }
    cloudState.serverUrl = serverUrl;
    cloudState.deviceName = deviceName;
    cloudState.username = (res.data.user && res.data.user.username) || String(payload.username || '').trim();
    cloudState.deviceId = (res.data.device && res.data.device.id) || '';
    cloudSecrets.token = res.data.token;
    if (payload.passphrase) {
      cloudSecrets.passphrase = String(payload.passphrase);
      cloudState.hasPassphrase = true;
    }
    cloudState.connected = true;
    cloudState.status = 'connected';
    cloudState.error = '';
    saveCyberCloudConfig();
    startCyberCloudListeners();
    emitState();
    showToast(`CyberCloud account created (${cloudState.username})`);
    return { ok: true };
  });

  ipcMain.handle('cybercloud:login', async (_event, payload = {}) => {
    const serverUrl = cybercloud.normalizeBaseUrl(payload.serverUrl || cloudState.serverUrl);
    const deviceName = String(payload.deviceName || cloudState.deviceName || `TailstrikeBrowser-${process.platform}`).trim();
    const res = await cybercloud.login(serverUrl, {
      username: String(payload.username || '').trim(),
      password: String(payload.password || ''),
      deviceName
    });
    if (!res.ok || !res.data || !res.data.token) {
      cloudState.error = res.error || 'Sign in failed';
      emitState();
      return { ok: false, error: cloudState.error };
    }
    cloudState.serverUrl = serverUrl;
    cloudState.deviceName = deviceName;
    cloudState.username = (res.data.user && res.data.user.username) || String(payload.username || '').trim();
    cloudState.deviceId = (res.data.device && res.data.device.id) || '';
    cloudSecrets.token = res.data.token;
    if (payload.passphrase) {
      cloudSecrets.passphrase = String(payload.passphrase);
      cloudState.hasPassphrase = true;
    }
    cloudState.connected = true;
    cloudState.status = 'connected';
    cloudState.error = '';
    saveCyberCloudConfig();
    startCyberCloudListeners();
    emitState();
    showToast(`Signed in to CyberCloud (${cloudState.username})`);
    return { ok: true };
  });

  ipcMain.handle('cybercloud:logout', async () => {
    if (cloudState.serverUrl && cloudSecrets.token) {
      cybercloud.logout(cloudState.serverUrl, cloudSecrets.token).catch(() => {});
    }
    stopCyberCloudListeners();
    cloudSecrets.token = '';
    cloudState.connected = false;
    cloudState.status = 'offline';
    cloudState.devices = [];
    cloudState.error = '';
    saveCyberCloudConfig();
    emitState();
    showToast('Signed out of CyberCloud');
    return { ok: true };
  });

  ipcMain.handle('cybercloud:sync-now', () => performCyberCloudSync());
  ipcMain.handle('cybercloud:devices', () => refreshCyberCloudDevices());

  ipcMain.handle('cybercloud:send-tab', async (_event, payload = {}) => {
    if (!cloudState.serverUrl || !cloudSecrets.token) {
      showToast('Sign in to CyberCloud first');
      return { ok: false, error: 'Not signed in' };
    }
    const tab = payload.tabId ? getTabById(payload.tabId) : getActiveTab();
    const url = payload.url || (tab ? (tab.sleeping ? tab.savedUrl : tab.url) : '');
    const title = payload.title || (tab ? tab.title : 'Tab');
    if (!url || !/^https?:\/\//i.test(url)) {
      showToast('Only http/https tabs can be sent');
      return { ok: false, error: 'Invalid URL' };
    }
    const res = await cybercloud.sendTab(cloudState.serverUrl, cloudSecrets.token, {
      targetDeviceId: payload.targetDeviceId || 'all',
      url,
      title
    });
    if (res.ok) showToast(`Sent tab to ${payload.targetName || 'CyberCloud device(s)'}`);
    else showToast(res.error || 'Failed to send tab');
    return res;
  });

  // Auto-Updater
  ipcMain.handle('updater:check', () => runUpdateCheck());
  ipcMain.handle('updater:set-config', (_event, payload = {}) => {
    if (typeof payload.updateRepo === 'string') settings.updateRepo = payload.updateRepo.trim();
    if (typeof payload.autoCheckUpdates === 'boolean') settings.autoCheckUpdates = payload.autoCheckUpdates;
    saveSettings();
    emitState();
    return { ok: true, updateRepo: settings.updateRepo, autoCheckUpdates: settings.autoCheckUpdates };
  });
  ipcMain.handle('updater:download', async () => {
    const asset = updaterState && updaterState.asset;
    if (!asset || !asset.url || !asset.name) {
      return { ok: false, error: 'No downloadable release asset found for this platform.' };
    }
    try {
      const safeName = path.basename(asset.name);
      const destPath = path.join(app.getPath('downloads'), safeName);
      updaterState = { ...updaterState, status: 'downloading', message: `Downloading ${safeName}...`, downloadProgress: 0 };
      emitState();
      const result = await downloadReleaseAsset({
        url: asset.url,
        destPath,
        onProgress: ({ percent }) => {
          if (percent !== null) {
            updaterState = { ...updaterState, downloadProgress: percent };
            emitState();
          }
        }
      });
      updaterState = { ...updaterState, status: 'downloaded', message: `Downloaded ${safeName}`, downloadedPath: result.filePath, downloadProgress: 100 };
      emitState();
      return { ok: true, filePath: result.filePath };
    } catch (err) {
      updaterState = { ...updaterState, status: 'error', message: err && err.message ? err.message : 'Download failed' };
      emitState();
      return { ok: false, error: updaterState.message };
    }
  });

  ipcMain.handle('updater:launch', async () => {
    const fp = updaterState && updaterState.downloadedPath;
    if (!fp || !fs.existsSync(fp)) return { ok: false, error: 'No downloaded update file found.' };
    try {
      if (process.platform === 'win32' && fp.toLowerCase().endsWith('.exe')) {
        await shell.openPath(fp);
      } else {
        shell.showItemInFolder(fp);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Failed to open installer.' };
    }
  });

  ipcMain.handle('updater:open-url', async (_event, targetUrl) => {
    if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
      await shell.openExternal(targetUrl);
      return { ok: true };
    }
    return { ok: false };
  });


  ipcMain.handle('ui:find-bar', (_event, isOpen) => {
    findBarOpen = Boolean(isOpen);
    if (!findBarOpen) {
      findResult = { activeMatchOrdinal: 0, matches: 0 };
      const tab = getActiveTab();
      if (tab && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.stopFindInPage('clearSelection');
      }
    }
    layoutActiveView();
    emitState();
  });

  ipcMain.handle('find:query', (_event, text, options = {}) => {
    const tab = getActiveTab();
    if (!tab || tab.view.webContents.isDestroyed()) return;
    const query = String(text || '');
    if (!query) {
      findResult = { activeMatchOrdinal: 0, matches: 0 };
      tab.view.webContents.stopFindInPage('clearSelection');
      emitState();
      return;
    }
    tab.view.webContents.findInPage(query, {
      forward: options.forward !== false,
      findNext: Boolean(options.findNext)
    });
  });

  ipcMain.handle('find:stop', () => {
    findResult = { activeMatchOrdinal: 0, matches: 0 };
    const tab = getActiveTab();
    if (tab && !tab.view.webContents.isDestroyed()) {
      tab.view.webContents.stopFindInPage('clearSelection');
    }
    emitState();
  });

  ipcMain.handle('ui:devtools', () => {
    toggleDevTools();
  });

  ipcMain.handle('bookmarks:add', (_event, item) => {
    const profile = getActiveProfile();
    if (!profile || !item || typeof item.url !== 'string') return buildStatePayload();
    const url = item.url.trim();
    if (!url || isWebOSUrl(url)) return buildStatePayload();
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return buildStatePayload();
      }
    } catch {
      return buildStatePayload();
    }

    if (!profile.bookmarks.some((b) => b.url === url)) {
      let tag = 'WEB';
      try {
        const host = new URL(url).hostname.replace(/^www\./, '');
        tag = host.split('.')[0].slice(0, 6).toUpperCase() || 'WEB';
      } catch {
        tag = 'WEB';
      }
      profile.bookmarks.unshift({
        title: (item.title && String(item.title).trim()) || url,
        url,
        tag
      });
      saveProfiles();
      emitState();
    }
    return buildStatePayload();
  });

  ipcMain.handle('bookmarks:remove', (_event, url) => {
    const profile = getActiveProfile();
    if (!profile) return buildStatePayload();
    profile.bookmarks = profile.bookmarks.filter((b) => b.url !== url);
    saveProfiles();
    emitState();
    return buildStatePayload();
  });

  ipcMain.handle('bookmarks:context-menu', (_event, bm) => {
    if (!mainWindow || mainWindow.isDestroyed() || !bm || !bm.url) return;
    showCustomContextMenu([
      {
        label: 'Open in New Tab',
        click: () => createTab(normalizeUrl(bm.url), { active: true })
      },
      {
        label: 'Copy URL',
        click: () => clipboard.writeText(String(bm.url))
      },
      { type: 'separator' },
      {
        label: 'Delete Bookmark',
        danger: true,
        click: () => {
          const profile = getActiveProfile();
          if (!profile) return;
          profile.bookmarks = profile.bookmarks.filter((b) => b.url !== bm.url);
          saveProfiles();
          emitState();
        }
      }
    ], { width: 208 });
  });

  // Per-profile Browsing History IPC
  ipcMain.handle('history:list', () => loadProfileHistory(activeProfileId));

  ipcMain.handle('history:delete', (_event, entryId) => {
    const pid = activeProfileId || 'default';
    const list = loadProfileHistory(pid);
    const filtered = list.filter((e) => e.id !== entryId);
    historyByProfile.set(pid, filtered);
    saveProfileHistory(pid);
    emitHistoryUpdated();
    return filtered;
  });

  ipcMain.handle('history:clear', () => {
    const pid = activeProfileId || 'default';
    historyByProfile.set(pid, []);
    saveProfileHistory(pid);
    emitHistoryUpdated();
    return [];
  });

  ipcMain.handle('downloads:show', (_event, id) => {
    const rec = downloads.find((d) => d.id === id);
    if (rec && rec.savePath) {
      shell.showItemInFolder(rec.savePath);
    }
  });

  ipcMain.handle('downloads:clear', () => {
    downloads = downloads.filter((d) => d.state === 'progressing');
    emitState();
    return buildStatePayload();
  });

  ipcMain.handle('downloads:open-folder', async () => {
    try {
      await shell.openPath(app.getPath('downloads'));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Unable to open folder' };
    }
  });

  // Extensions IPC
  ipcMain.handle('ext:open-store', () => {
    createTab('https://chromewebstore.google.com/', { active: true });
    return { ok: true };
  });

  ipcMain.handle('ext:install-store', async (_event, rawInput) => {
    const extId = extractExtensionId(rawInput);
    if (!extId) {
      return { ok: false, message: 'Enter a valid 32-character extension ID or Chrome Web Store URL.' };
    }
    try {
      const crxUrl = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=130.0&acceptformat=crx2,crx3&x=id%3D${extId}%26uc`;
      const crxBuf = await downloadBuffer(crxUrl);
      const zipBuf = stripCrxHeader(crxBuf);
      const destDir = path.join(extensionsRootDir(), extId);
      extractZipToDir(zipBuf, destDir);
      const { name, version } = readManifestInfo(destDir, extId);

      // Remove existing entry if reinstalling
      const existing = extensionsList.find((e) => e.id === extId);
      if (existing) {
        for (const ses of configuredSessionObjects.values()) {
          removeExtFromSession(ses, existing.loadedId);
        }
        extensionsList = extensionsList.filter((e) => e.id !== extId);
      }

      const record = { id: extId, name, version, path: destDir, enabled: true, source: 'store', loadedId: null };
      for (const ses of configuredSessionObjects.values()) {
        try {
          const loaded = await loadExtIntoSession(ses, destDir);
          if (loaded && loaded.id) record.loadedId = loaded.id;
        } catch {
          // Record still saved even if partial MV3 API fails
        }
      }
      extensionsList.unshift(record);
      saveExtensionsMetadata();
      emitState();
      return { ok: true, message: `Installed "${name}" v${version}.`, state: buildStatePayload() };
    } catch (err) {
      return { ok: false, message: err && err.message ? err.message : 'Failed to install extension.' };
    }
  });

  ipcMain.handle('ext:load-unpacked', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, message: 'Window unavailable.' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Unpacked Extension Folder',
      properties: ['openDirectory']
    });
    if (result.canceled || !result.filePaths || !result.filePaths.length) {
      return { ok: false, canceled: true };
    }
    const extPath = result.filePaths[0];
    try {
      const folderId = `unpacked-${Date.now().toString(36)}`;
      const { name, version } = readManifestInfo(extPath, folderId);
      const existing = extensionsList.find((e) => e.path === extPath);
      if (existing) {
        return { ok: false, message: `"${existing.name}" is already loaded.` };
      }
      const record = { id: folderId, name, version, path: extPath, enabled: true, source: 'unpacked', loadedId: null };
      for (const ses of configuredSessionObjects.values()) {
        try {
          const loaded = await loadExtIntoSession(ses, extPath);
          if (loaded && loaded.id) record.loadedId = loaded.id;
        } catch (err) {
          return { ok: false, message: `Electron could not load extension: ${err.message}` };
        }
      }
      extensionsList.unshift(record);
      saveExtensionsMetadata();
      emitState();
      return { ok: true, message: `Loaded "${name}" v${version}.`, state: buildStatePayload() };
    } catch (err) {
      return { ok: false, message: err && err.message ? err.message : 'Invalid extension folder.' };
    }
  });

  ipcMain.handle('ext:toggle', async (_event, extId) => {
    const ext = extensionsList.find((e) => e.id === extId);
    if (!ext) return buildStatePayload();
    ext.enabled = !ext.enabled;
    for (const ses of configuredSessionObjects.values()) {
      if (ext.enabled && fs.existsSync(ext.path)) {
        try {
          const loaded = await loadExtIntoSession(ses, ext.path);
          if (loaded && loaded.id) ext.loadedId = loaded.id;
        } catch {
          // Ignore partial API incompatibility
        }
      } else {
        removeExtFromSession(ses, ext.loadedId);
      }
    }
    if (!ext.enabled) ext.loadedId = null;
    saveExtensionsMetadata();
    emitState();
    return buildStatePayload();
  });

  ipcMain.handle('ext:remove', (_event, extId) => {
    const idx = extensionsList.findIndex((e) => e.id === extId);
    if (idx === -1) return buildStatePayload();
    const [removed] = extensionsList.splice(idx, 1);
    for (const ses of configuredSessionObjects.values()) {
      removeExtFromSession(ses, removed.loadedId);
    }
    if (removed.source === 'store' && removed.path.startsWith(extensionsRootDir())) {
      try {
        fs.rmSync(removed.path, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    }
    saveExtensionsMetadata();
    emitState();
    return buildStatePayload();
  });

  // Media Player / 500% Volume Boost IPC
  ipcMain.handle('media:set-boost', async (_event, payload = {}) => {
    const percent = Math.max(0, Math.min(500, Math.round(Number(payload.percent) || 0)));
    if (payload.applyAll) {
      activeBoostPercent = percent;
      await Promise.all(tabs.map((t) => applyBoostToTab(t, percent)));
    } else {
      const target = payload.tabId
        ? tabs.find((t) => t.id === payload.tabId)
        : getActiveTab();
      if (target) {
        await applyBoostToTab(target, percent);
        if (target.id === activeTabId) activeBoostPercent = percent;
      }
    }
    emitState();
    return buildStatePayload();
  });

  ipcMain.handle('media:toggle-play', (_event, tabId) => {
    const target = tabId ? tabs.find((t) => t.id === tabId) : getActiveTab();
    if (!target || target.view.webContents.isDestroyed()) return;
    target.view.webContents.executeJavaScript(`(() => {
      const els = [...document.querySelectorAll('video, audio')];
      if (!els.length) return;
      const playing = els.find((el) => !el.paused && !el.ended);
      if (playing) { playing.pause(); }
      else { els[0].play().catch(() => {}); }
    })();`, true).catch(() => {});
  });

  ipcMain.on('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });

  ipcMain.on('window:maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    emitState();
  });

  ipcMain.on('window:close', () => {
    snapshotCurrentProfileTabs();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });

  ipcMain.handle('splash:get-gif', () => {
    const info = resolveSplashGifInfo();
    return { url: info.url, durationMs: info.durationMs };
  });

  ipcMain.on('splash:set-bg', (_event, hex) => {
    if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) && splashWindow && !splashWindow.isDestroyed()) {
      try { splashWindow.setBackgroundColor(hex); } catch {}
    }
  });

  ipcMain.on('splash:done', () => {
    closeSplashAndRevealMain();
  });

  ipcMain.handle('omnibox:suggest', async (_event, rawQuery, anchorRect) => {
    const q = String(rawQuery || '').trim();
    const seq = ++omniboxFetchSeq;
    if (!q) {
      hideOmniboxPopup();
      return { ok: true, items: [] };
    }
    const localMatches = getLocalOmniboxMatches(q);
    omniboxState = {
      query: q,
      items: buildOmniboxItems(q, localMatches, []),
      selectedIndex: -1
    };
    positionAndShowOmniboxPopup(anchorRect);

    const webSuggestions = await fetchGoogleSuggestions(q);
    if (seq !== omniboxFetchSeq) return { ok: true, stale: true, items: omniboxState.items };
    omniboxState = {
      query: q,
      items: buildOmniboxItems(q, localMatches, webSuggestions),
      selectedIndex: -1
    };
    positionAndShowOmniboxPopup(anchorRect);
    return { ok: true, items: omniboxState.items };
  });

  ipcMain.on('omnibox:move', (_event, delta) => {
    const len = omniboxState.items.length;
    if (!len) return;
    let next = omniboxState.selectedIndex + (delta > 0 ? 1 : -1);
    if (next >= len) next = -1;
    if (next < -1) next = len - 1;
    omniboxState.selectedIndex = next;
    if (omniboxPopupWindow && !omniboxPopupWindow.isDestroyed()) {
      omniboxPopupWindow.webContents.send('omnibox:data', omniboxState);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      const preview = next >= 0 ? omniboxState.items[next].value : omniboxState.query;
      mainWindow.webContents.send('omnibox:preview', preview);
    }
  });

  ipcMain.handle('omnibox:pick-selected', (_event, fallbackQuery) => {
    const idx = omniboxState.selectedIndex;
    const item = idx >= 0 && idx < omniboxState.items.length ? omniboxState.items[idx] : null;
    const target = item ? item.value : String(fallbackQuery || omniboxState.query || '').trim();
    hideOmniboxPopup();
    if (target) {
      const tab = getActiveTab();
      if (tab && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.loadURL(normalizeUrl(target));
      }
    }
    return { ok: true, target };
  });

  ipcMain.on('omnibox:select', (_event, item) => {
    const target = item && item.value ? String(item.value).trim() : '';
    hideOmniboxPopup();
    if (target) {
      const tab = getActiveTab();
      if (tab && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.loadURL(normalizeUrl(target));
      }
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('omnibox:blur');
    }
  });

  ipcMain.on('omnibox:hide', () => {
    hideOmniboxPopup();
  });


  ipcMain.on('startup:done', () => {
    finishStartup();
  });
}

function createMainWindow(initialUrl = null) {
  Menu.setApplicationMenu(null);
  saveCurrentWindowContext();

  const existingCount = browserWindowRegistry.size;
  const offset = (existingCount % 8) * 28;
  const refBounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : null;

  const win = new BrowserWindow({
    title: 'TailstrikeBrowser',
    x: refBounds ? refBounds.x + offset : undefined,
    y: refBounds ? refBounds.y + offset : undefined,
    width: 1360,
    height: 860,
    minWidth: 800,
    minHeight: 540,
    frame: false,
    icon: ICON_PATH,
    backgroundColor: '#05080f',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const winId = win.id;
  win.webContents.on('before-input-event', (event, input) => {
    activateWindowContext(winId);
    if (handleKeyboardShortcut(input)) {
      event.preventDefault();
    }
  });
  const newCtx = {
    id: winId,
    win,
    tabs: [],
    activeTabId: null,
    closedTabs: [],
    splitTabId: null,
    findBarOpen: false,
    activeDrawer: null,
    omniboxPopupWindow: null,
    omniboxState: { query: '', items: [], selectedIndex: -1 }
  };
  browserWindowRegistry.set(winId, newCtx);
  activeWinCtxId = winId;
  mainWindow = win;
  tabs = newCtx.tabs;
  activeTabId = null;
  closedTabs = newCtx.closedTabs;
  splitTabId = null;
  findBarOpen = false;
  activeDrawer = null;
  omniboxPopupWindow = null;
  omniboxState = newCtx.omniboxState;

  win.on('focus', () => {
    activateWindowContext(winId);
  });

  win.loadFile(path.join(__dirname, 'index.html'));

  win.on('resize', () => {
    activateWindowContext(winId);
    closeContextMenu();
    hideOmniboxPopup();
    layoutActiveView();
  });
  win.on('move', () => { activateWindowContext(winId); closeContextMenu(); hideOmniboxPopup(); });
  win.on('maximize', () => {
    activateWindowContext(winId);
    layoutActiveView();
    emitState();
  });
  win.on('unmaximize', () => {
    activateWindowContext(winId);
    layoutActiveView();
    emitState();
  });
  win.on('enter-full-screen', () => {
    activateWindowContext(winId);
    layoutActiveView();
    emitState();
  });
  win.on('leave-full-screen', () => {
    activateWindowContext(winId);
    layoutActiveView();
    emitState();
  });

  win.on('close', () => {
    activateWindowContext(winId);
    snapshotCurrentProfileTabs();
  });

  win.once('ready-to-show', () => {
    activateWindowContext(winId);
    if (existingCount === 0) startupComplete = false;
    if (existingCount > 0 || splashDone || !splashWindow) win.show();
    const profile = getActiveProfile();
    if (initialUrl) {
      createTab(normalizeUrl(initialUrl), { active: true });
    } else if (existingCount === 0 && profile && settings.startupMode === 'restore') {
      restoreProfileTabs(profile);
    } else {
      createTab(WEBOS_URL, { active: true, title: 'New Tab' });
    }
    if (pendingExternalUrl) {
      const extUrl = pendingExternalUrl;
      pendingExternalUrl = null;
      openExternalUrlInTab(extUrl);
    }
    // Safe fallback so active tab is ALWAYS revealed even if animations are reduced/blocked
    startupFallbackTimer = setTimeout(finishStartup, 5500);
  });

  win.on('closed', () => {
    const ctx = browserWindowRegistry.get(winId);
    browserWindowRegistry.delete(winId);
    if (ctx) {
      if (ctx.omniboxPopupWindow && !ctx.omniboxPopupWindow.isDestroyed()) {
        try { ctx.omniboxPopupWindow.close(); } catch {}
      }
      for (const t of ctx.tabs) {
        if (t.view && t.view.webContents && !t.view.webContents.isDestroyed()) {
          try { t.view.webContents.close(); } catch {}
        }
      }
    }
    if (activeWinCtxId === winId) {
      activeWinCtxId = null;
      const next = browserWindowRegistry.values().next();
      if (!next.done) {
        activateWindowContext(next.value.id);
      } else {
        tabs = [];
        activeTabId = null;
        mainWindow = null;
      }
    }
  });
}

app.setName('TailstrikeBrowser');

app.on('certificate-error', (event, webContents, url, error, _certificate, callback) => {
  event.preventDefault();
  callback(false);
  if (webContents && !webContents.isDestroyed()) {
    const ownerTab = tabs.find((t) => t.view && t.view.webContents && !t.view.webContents.isDestroyed() && t.view.webContents.id === webContents.id);
    if (ownerTab && !isErrorPageUrl(url)) {
      showTabErrorPage(ownerTab, webContents, {
        kind: 'ssl',
        code: String(error || 'ERR_CERT_AUTHORITY_INVALID'),
        label: 'Security Warning',
        title: 'Connection Is Not Private',
        message: `TailstrikeBrowser blocked this page because its SSL certificate is invalid (${error || 'certificate error'}).`,
        url,
        tip: 'Verify your system clock is correct or avoid entering sensitive info on this site.'
      });
    }
  }
});
if (process.platform === 'win32') {
  app.setAppUserModelId('com.tailstrikebrowser.app');
}

function extractLaunchUrlFromArgv(argv) {
  if (!Array.isArray(argv)) return null;
  const startIdx = app.isPackaged ? 1 : 2;
  for (let i = startIdx; i < argv.length; i++) {
    const raw = String(argv[i] || '').trim().replace(/^["']|["']$/g, '');
    if (!raw || raw.startsWith('-')) continue;
    if (/^https?:\/\//i.test(raw) || /^mailto:/i.test(raw)) return raw;
    if (/^file:\/\//i.test(raw)) return raw;
    if (fs.existsSync(raw)) return raw;
  }
  return null;
}

let pendingExternalUrl = extractLaunchUrlFromArgv(process.argv);

function openExternalUrlInTab(urlOrPath) {
  if (!urlOrPath) return;
  const raw = String(urlOrPath).trim();
  if (/^mailto:/i.test(raw)) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      createTab(buildMailtoTabUrl(raw), { active: true, title: 'Compose Mail' });
      if (!startupComplete) finishStartup();
    } else {
      pendingExternalUrl = raw;
    }
    return;
  }
  if (/^file:\/\//i.test(raw) || (!/^https?:\/\//i.test(raw) && fs.existsSync(raw))) {
    if (isBlockedImagePath(raw)) {
      if (mainWindow && !mainWindow.isDestroyed()) showToast('Image files are not opened by TailstrikeBrowser');
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      openLocalFileRouted(raw);
      if (!startupComplete) finishStartup();
    } else {
      pendingExternalUrl = raw;
    }
    return;
  }
  const target = normalizeUrl(raw);
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    createTab(target, { active: true });
    if (!startupComplete) finishStartup();
  } else {
    pendingExternalUrl = target;
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const incomingUrl = extractLaunchUrlFromArgv(commandLine);
    createMainWindow(incomingUrl || WEBOS_URL);
  });
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  if (/^(https?|mailto):/i.test(url)) {
    openExternalUrlInTab(url);
  }
});


// =========================================================
// Widevine DRM CDM Detection & Castlabs ECS Support
// =========================================================
const widevineState = {
  enabled: true,
  found: false,
  ecsAvailable: Boolean(components && typeof components.whenReady === 'function'),
  ecsReady: false,
  binaryPath: '',
  version: '',
  source: '',
  customPath: '',
  requiresRestart: false
};

function widevineBinaryName() {
  if (process.platform === 'win32') return 'widevinecdm.dll';
  if (process.platform === 'darwin') return 'libwidevinecdm.dylib';
  return 'libwidevinecdm.so';
}

function searchWidevineInDir(rootDir, maxDepth = 4) {
  if (!rootDir || !fs.existsSync(rootDir)) return null;
  const binName = widevineBinaryName().toLowerCase();
  const candidates = [];

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    let hasBin = null;
    for (const ent of entries) {
      if (ent.isFile() && ent.name.toLowerCase() === binName) {
        hasBin = path.join(dir, ent.name);
      }
    }
    if (hasBin) {
      // Find nearest manifest.json in same dir or up to 2 parents
      let ver = '';
      let checkDir = dir;
      for (let up = 0; up < 3; up++) {
        const mf = path.join(checkDir, 'manifest.json');
        if (fs.existsSync(mf)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(mf, 'utf8'));
            if (parsed && parsed.version) {
              ver = String(parsed.version).trim();
              break;
            }
          } catch {}
        }
        const parent = path.dirname(checkDir);
        if (parent === checkDir) break;
        checkDir = parent;
      }
      candidates.push({ binaryPath: hasBin, version: ver || '4.10.2830.0' });
      return;
    }
    for (const ent of entries) {
      if (ent.isDirectory()) walk(path.join(dir, ent.name), depth + 1);
    }
  }

  try {
    const st = fs.statSync(rootDir);
    if (st.isFile()) {
      if (path.basename(rootDir).toLowerCase() === binName) {
        const dir = path.dirname(rootDir);
        let ver = '';
        let checkDir = dir;
        for (let up = 0; up < 3; up++) {
          const mf = path.join(checkDir, 'manifest.json');
          if (fs.existsSync(mf)) {
            try {
              const parsed = JSON.parse(fs.readFileSync(mf, 'utf8'));
              if (parsed && parsed.version) { ver = String(parsed.version).trim(); break; }
            } catch {}
          }
          const parent = path.dirname(checkDir);
          if (parent === checkDir) break;
          checkDir = parent;
        }
        return { binaryPath: rootDir, version: ver || '4.10.2830.0' };
      }
      return null;
    }
  } catch {
    return null;
  }

  walk(rootDir, 0);
  if (!candidates.length) return null;
  // Pick highest version lexicographically / numerically
  candidates.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  return candidates[0];
}

function getSystemWidevineSearchDirs() {
  const dirs = [];
  const home = process.env.HOME || process.env.USERPROFILE || '';
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || '';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pfx86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    if (localApp) {
      dirs.push(path.join(localApp, 'Google', 'Chrome', 'User Data', 'WidevineCdm'));
      dirs.push(path.join(localApp, 'Microsoft', 'Edge', 'User Data', 'WidevineCdm'));
      dirs.push(path.join(localApp, 'BraveSoftware', 'Brave-Browser', 'User Data', 'WidevineCdm'));
    }
    for (const root of [pf, pfx86]) {
      for (const appSub of [
        ['Google', 'Chrome', 'Application'],
        ['Microsoft', 'Edge', 'Application'],
        ['BraveSoftware', 'Brave-Browser', 'Application']
      ]) {
        const baseDir = path.join(root, ...appSub);
        if (fs.existsSync(baseDir)) {
          try {
            for (const sub of fs.readdirSync(baseDir)) {
              const wc = path.join(baseDir, sub, 'WidevineCdm');
              if (fs.existsSync(wc)) dirs.push(wc);
            }
          } catch {}
        }
      }
    }
  } else if (process.platform === 'linux') {
    if (home) {
      dirs.push(path.join(home, '.config', 'google-chrome', 'WidevineCdm'));
      dirs.push(path.join(home, '.config', 'BraveSoftware', 'Brave-Browser', 'WidevineCdm'));
      dirs.push(path.join(home, '.config', 'microsoft-edge', 'WidevineCdm'));
      dirs.push(path.join(home, '.config', 'chromium', 'WidevineCdm'));
    }
    dirs.push(
      '/opt/google/chrome/WidevineCdm',
      '/opt/brave.com/brave/WidevineCdm',
      '/opt/microsoft/msedge/WidevineCdm',
      '/usr/lib/chromium/WidevineCdm',
      '/usr/lib/chromium-browser/WidevineCdm',
      '/usr/lib64/chromium/WidevineCdm'
    );
  }
  return dirs;
}

function detectWidevineCdm() {
  const custom = (settings.widevineCdmPath || '').trim();
  if (custom) {
    const hit = searchWidevineInDir(custom, 4);
    if (hit) return { ...hit, source: 'custom' };
  }
  const appWidevine = path.join(app.getAppPath ? app.getAppPath() : __dirname, 'widevine');
  const userWidevine = dataFile('widevine');
  for (const [label, dir] of [['app', appWidevine], ['userData', userWidevine]]) {
    const hit = searchWidevineInDir(dir, 4);
    if (hit) return { ...hit, source: label };
  }
  for (const sysDir of getSystemWidevineSearchDirs()) {
    const hit = searchWidevineInDir(sysDir, 4);
    if (hit) return { ...hit, source: 'system' };
  }
  return null;
}

const hasCastlabsEcs = Boolean(components && typeof components.whenReady === 'function');

function configureWidevineBeforeReady() {
  loadSettings();
  widevineState.enabled = settings.widevineEnabled !== false;
  widevineState.customPath = (settings.widevineCdmPath || '').trim();
  widevineState.ecsAvailable = hasCastlabsEcs;
  if (!widevineState.enabled) return;

  // On Castlabs ECS, NEVER override the built-in VMP-signed CDM with a system Chrome/Edge/Brave DLL
  // unless the user explicitly selected a custom CDM path in Settings.
  if (hasCastlabsEcs && !widevineState.customPath) {
    widevineState.found = false;
    widevineState.binaryPath = '';
    widevineState.version = '';
    widevineState.source = 'ecs';
    return;
  }

  const hit = widevineState.customPath
    ? searchWidevineInDir(widevineState.customPath, 4)
    : detectWidevineCdm();
  if (hit) {
    widevineState.found = true;
    widevineState.binaryPath = hit.binaryPath;
    widevineState.version = hit.version;
    widevineState.source = widevineState.customPath ? 'custom' : (hit.source || 'system');
    app.commandLine.appendSwitch('widevine-cdm-path', hit.binaryPath);
    app.commandLine.appendSwitch('widevine-cdm-version', hit.version);
  }
}

function getCleanChromeUserAgent(rawUa) {
  return String(rawUa || '')
    .replace(/\s*Electron\/[\d.]+/gi, '')
    .replace(/\s*TailstrikeBrowser\/[\d.]+/gi, '')
    .replace(/\s*CyberBrowser\/[\d.]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const DEFAULT_PLATFORM_HINT = '"Windows"';

const GOOGLE_SIGNIN_FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0';

function isGoogleSignInUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl);
    const h = u.hostname.toLowerCase();
    return h === 'accounts.google.com' || h === 'myaccount.google.com';
  } catch {
    return false;
  }
}

function getChromeMajorVersion(rawUa) {
  const procChrome = (typeof process !== 'undefined' && process.versions && process.versions.chrome) ? String(process.versions.chrome).split('.')[0] : '';
  if (procChrome && /^\d+$/.test(procChrome)) return procChrome;
  const m = String(rawUa || '').match(/Chrome\/(\d+)/i);
  return m ? m[1] : '';
}

function sanitizeClientHintsHeaders(headers, rawUa, requestUrl = '') {
  if (!headers || typeof headers !== 'object') return headers;
  const out = { ...headers };
  if (settings && settings.googleSignInCompat !== false && isGoogleSignInUrl(requestUrl)) {
    for (const key of Object.keys(out)) {
      const lower = key.toLowerCase();
      if (lower.startsWith('sec-ch-ua')) {
        delete out[key];
      } else if (lower === 'user-agent') {
        out[key] = GOOGLE_SIGNIN_FIREFOX_UA;
      }
    }
    return out;
  }
  const major = getChromeMajorVersion(rawUa);
  const cleanBrand = major ? `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not)A;Brand";v="99"` : '';
  const cleanFull = major ? `"Chromium";v="${major}.0.0.0", "Google Chrome";v="${major}.0.0.0", "Not)A;Brand";v="99.0.0.0"` : '';

  for (const key of Object.keys(out)) {
    const lower = key.toLowerCase();
    if (lower === 'user-agent') {
      const val = Array.isArray(out[key]) ? out[key][0] : out[key];
      out[key] = getCleanChromeUserAgent(val);
    } else if (lower === 'sec-ch-ua') {
      const val = String(Array.isArray(out[key]) ? out[key][0] : out[key] || '');
      if (cleanBrand && (/electron|cyberbrowser|tailstrikebrowser/i.test(val) || !/google chrome/i.test(val))) {
        out[key] = cleanBrand;
      }
    } else if (lower === 'sec-ch-ua-full-version-list') {
      const val = String(Array.isArray(out[key]) ? out[key][0] : out[key] || '');
      if (cleanFull && (/electron|cyberbrowser|tailstrikebrowser/i.test(val) || !/google chrome/i.test(val))) {
        out[key] = cleanFull;
      }
    } else if (lower === 'sec-ch-ua-platform') {
      out[key] = DEFAULT_PLATFORM_HINT;
    }
  }
  return out;
}

function attachCleanClientHints(ses) {
  if (!ses || !ses.webRequest || typeof ses.webRequest.onBeforeSendHeaders !== 'function') return;
  if (ses.__tailstrikeCleanHintsAttached) return;
  ses.__tailstrikeCleanHintsAttached = true;
  try {
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      try {
        const ua = ses.getUserAgent ? ses.getUserAgent() : (app.userAgentFallback || '');
        const requestHeaders = sanitizeClientHintsHeaders(details.requestHeaders, ua, details.url || '');
        callback({ requestHeaders });
      } catch {
        callback({ requestHeaders: details.requestHeaders });
      }
    });
  } catch {}
}

function isOAuthPopupUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl);
    if (!/^https:$/i.test(u.protocol)) return false;
    const h = u.hostname.toLowerCase();
    const p = u.pathname.toLowerCase();
    if (h === 'accounts.google.com' || h === 'myaccount.google.com') return true;
    if (h.endsWith('.google.com') && (p.includes('/oauth') || p.includes('/signin') || p.includes('/accounts/'))) return true;
    if (h === 'login.microsoftonline.com' || h === 'login.live.com' || h === 'appleid.apple.com') return true;
    if (h === 'github.com' && p.startsWith('/login/oauth')) return true;
    if (h === 'discord.com' && p.startsWith('/oauth2')) return true;
    if (/\/(oauth2?|authorize|signin|login\/popup)(\/|$)/i.test(p)) return true;
    return false;
  } catch {
    return false;
  }
}

function applyCleanUserAgent(ses) {
  if (!ses || typeof ses.getUserAgent !== 'function' || typeof ses.setUserAgent !== 'function') return;
  try {
    const cleanUa = getCleanChromeUserAgent(ses.getUserAgent());
    if (cleanUa) {
      ses.setUserAgent(cleanUa);
      try { app.userAgentFallback = cleanUa; } catch {}
    }
  } catch {}
  attachCleanClientHints(ses);
}

function attachWidevinePermissions(ses) {
  if (!ses || typeof ses.setPermissionRequestHandler !== 'function') return;
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'protected-media-identifier') {
      callback(settings.widevineEnabled !== false);
      return;
    }
    callback(true);
  });
}

try {
  app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
} catch {}
configureWidevineBeforeReady();

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  loadSettings();
  createSplashWindow();
  if (settings.widevineEnabled !== false && hasCastlabsEcs) {
    try {
      let timeoutHandle = null;
      await Promise.race([
        components.whenReady(),
        new Promise((_, reject) => {
          timeoutHandle = setTimeout(() => reject(new Error('ECS timeout')), 15000);
        })
      ]);
      if (timeoutHandle) clearTimeout(timeoutHandle);
      widevineState.ecsReady = true;
      if (typeof components.status === 'function') {
        try {
          const st = components.status();
          if (st && typeof st === 'object') {
            const entries = Object.entries(st).map(([k, v]) => `${k}: ${v && v.status ? v.status : String(v)}`);
            if (entries.length) widevineState.ecsStatus = entries.join(' · ');
          }
        } catch {}
      }
    } catch (err) {
      widevineState.ecsReady = false;
      widevineState.ecsStatus = err && err.message ? err.message : 'ECS init failed';
    }
  }
  try {
    const rawFallback = app.userAgentFallback || (session.defaultSession && session.defaultSession.getUserAgent ? session.defaultSession.getUserAgent() : '');
    const cleanFallback = getCleanChromeUserAgent(rawFallback);
    if (cleanFallback) app.userAgentFallback = cleanFallback;
  } catch {}
  applyCleanUserAgent(session.defaultSession);
  attachWidevinePermissions(session.defaultSession);
  loadExtensionsMetadata();
  loadProfiles();
  registerIpcHandlers();
  updaterState.currentVersion = (app.getVersion && app.getVersion()) || '1.0.0';
  createMainWindow();
  startHibernationLoop();
  loadCyberCloudConfig();
  if (settings.autoCheckUpdates && settings.updateRepo) {
    setTimeout(() => { runUpdateCheck().catch(() => {}); }, 4000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && browserWindowRegistry.size === 0) {
    app.quit();
  }
});
