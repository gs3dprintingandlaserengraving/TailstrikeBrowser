const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('gxBrowser', {
  // Navigation
  navigate: (input) => ipcRenderer.invoke('nav:go', input),
  back: () => ipcRenderer.invoke('nav:back'),
  forward: () => ipcRenderer.invoke('nav:forward'),
  reload: () => ipcRenderer.invoke('nav:reload'),
  stop: () => ipcRenderer.invoke('nav:stop'),
  home: () => ipcRenderer.invoke('nav:home'),

  // Tabs
  newTab: (url) => ipcRenderer.invoke('tab:new', url),
  switchTab: (tabId) => ipcRenderer.invoke('tab:switch', tabId),
  closeTab: (tabId) => ipcRenderer.invoke('tab:close', tabId),
  pinTab: (tabId) => ipcRenderer.invoke('tab:toggle-pin', tabId),
  muteTab: (tabId) => ipcRenderer.invoke('tab:toggle-mute', tabId),
  reopenClosedTab: () => ipcRenderer.invoke('tab:reopen-closed'),
  showTabMenu: (tabId) => ipcRenderer.invoke('tab:context-menu', tabId),
  reorderTabs: (payload) => ipcRenderer.invoke('tabs:reorder', payload),
  detachTabToWindow: (payload) => ipcRenderer.invoke('tabs:detach-to-window', payload),

  // Profiles (isolated persistent Electron sessions)
  switchProfile: (profileId) => ipcRenderer.invoke('profile:switch', profileId),
  createProfile: (payload) => ipcRenderer.invoke('profile:create', payload),
  renameProfile: (payload) => ipcRenderer.invoke('profile:rename', payload),
  deleteProfile: (profileId) => ipcRenderer.invoke('profile:delete', profileId),
  toggleProfilePopup: () => ipcRenderer.invoke('profile:toggle-popup'),

  // Zoom
  zoomIn: () => ipcRenderer.invoke('zoom:in'),
  zoomOut: () => ipcRenderer.invoke('zoom:out'),
  zoomReset: () => ipcRenderer.invoke('zoom:reset'),

  // Find in page
  setFindBarOpen: (isOpen) => ipcRenderer.invoke('ui:find-bar', Boolean(isOpen)),
  findInPage: (text, options) => ipcRenderer.invoke('find:query', text, options),
  stopFindInPage: () => ipcRenderer.invoke('find:stop'),

  // Window controls & startup splash
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  startupDone: () => ipcRenderer.send('startup:done'),

  // Sidebar / Drawers / Tools
  setActiveDrawer: (name) => ipcRenderer.invoke('ui:drawer', name || null),
  toggleDevTools: () => ipcRenderer.invoke('ui:devtools'),
  newWindow: (url) => ipcRenderer.invoke('window:new', url),
  showMainMenu: () => ipcRenderer.invoke('menu:show-main'),
  updateSettings: (partial) => ipcRenderer.invoke('settings:update', partial),
  clearActiveProfileData: () => ipcRenderer.invoke('privacy:clear-profile'),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  isDefaultBrowser: () => ipcRenderer.invoke('browser:isDefault'),
  setAsDefaultBrowser: () => ipcRenderer.invoke('browser:setDefault'),
  openFileDialog: () => ipcRenderer.invoke('file:open-dialog'),
  openLocalPath: (filePath) => ipcRenderer.invoke('file:open-path', filePath),
  getDroppedFilePath: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') return webUtils.getPathForFile(file);
    } catch {}
    return (file && file.path) || '';
  },
  openPdfStudio: (url) => ipcRenderer.invoke('pdf:open-studio', url),

  // Widevine DRM
  getWidevineStatus: () => ipcRenderer.invoke('widevine:status'),
  pickWidevineCdm: () => ipcRenderer.invoke('widevine:pick-cdm'),
  setWidevineEnabled: (enabled) => ipcRenderer.invoke('widevine:set-enabled', Boolean(enabled)),
  resetWidevinePath: () => ipcRenderer.invoke('widevine:reset-path'),
  relaunchApp: () => ipcRenderer.send('app:relaunch'),

  // Bookmarks
  addBookmark: (bookmark) => ipcRenderer.invoke('bookmarks:add', bookmark),
  removeBookmark: (url) => ipcRenderer.invoke('bookmarks:remove', url),
  showBookmarkMenu: (bookmark) => ipcRenderer.invoke('bookmarks:context-menu', bookmark),

  // Per-profile Browsing History
  listHistory: () => ipcRenderer.invoke('history:list'),
  deleteHistoryItem: (id) => ipcRenderer.invoke('history:delete', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),

  // Downloads
  showDownloadInFolder: (id) => ipcRenderer.invoke('downloads:show', id),
  clearFinishedDownloads: () => ipcRenderer.invoke('downloads:clear'),
  openDownloadsFolder: () => ipcRenderer.invoke('downloads:open-folder'),

  // Extensions (Chrome Web Store CRX & Unpacked)
  openChromeWebStore: () => ipcRenderer.invoke('ext:open-store'),
  installExtensionFromStore: (input) => ipcRenderer.invoke('ext:install-store', input),
  loadUnpackedExtension: () => ipcRenderer.invoke('ext:load-unpacked'),
  toggleExtension: (id) => ipcRenderer.invoke('ext:toggle', id),
  removeExtension: (id) => ipcRenderer.invoke('ext:remove', id),

  // Media Player / 500% Volume Boost
  setMediaBoost: (payload) => ipcRenderer.invoke('media:set-boost', payload),
  toggleTabMediaPlay: (tabId) => ipcRenderer.invoke('media:toggle-play', tabId),
  listWebOSMedia: () => ipcRenderer.invoke('webos:list-media'),
  playWebOSMedia: (filePath) => ipcRenderer.invoke('webos:play-file', filePath),

  // State & shell event listeners
  onState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('browser:state', listener);
    return () => ipcRenderer.removeListener('browser:state', listener);
  },
  omniboxSuggest: (query, anchorRect) => ipcRenderer.invoke('omnibox:suggest', query, anchorRect),
  omniboxMove: (delta) => ipcRenderer.send('omnibox:move', delta),
  omniboxHide: () => ipcRenderer.send('omnibox:hide'),
  omniboxPickSelected: (fallbackQuery) => ipcRenderer.invoke('omnibox:pick-selected', fallbackQuery),
  onOmniboxPreview: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_e, val) => cb(val);
    ipcRenderer.on('omnibox:preview', listener);
    return () => ipcRenderer.removeListener('omnibox:preview', listener);
  },
  onOmniboxBlur: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = () => cb();
    ipcRenderer.on('omnibox:blur', listener);
    return () => ipcRenderer.removeListener('omnibox:blur', listener);
  },
  onFocusUrl: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('ui:focus-url', listener);
    return () => ipcRenderer.removeListener('ui:focus-url', listener);
  },
  onOpenFind: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('ui:open-find', listener);
    return () => ipcRenderer.removeListener('ui:open-find', listener);
  },
  onToast: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, msg) => callback(msg);
    ipcRenderer.on('ui:toast', listener);
    return () => ipcRenderer.removeListener('ui:toast', listener);
  },
  onHistoryUpdated: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, entries) => callback(entries);
    ipcRenderer.on('history:updated', listener);
    return () => ipcRenderer.removeListener('history:updated', listener);
  },
  onLoadWebOSMedia: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('media:load-webos-file', listener);
    return () => ipcRenderer.removeListener('media:load-webos-file', listener);
  },


  // Built-in Ad & Tracker Blocker
  toggleAdblock: (enabled) => ipcRenderer.invoke('adblock:toggle', enabled),
  toggleAdblockWhitelist: (host) => ipcRenderer.invoke('adblock:whitelist-toggle', host),
  getAdblockStats: () => ipcRenderer.invoke('adblock:stats'),
  toggleAdblockPopup: (rect) => ipcRenderer.invoke('adblock:popup', rect),
  toggleMemoryPopup: (rect) => ipcRenderer.invoke('memory:popup', rect),

  // Tab Hibernation & Live RAM Meter
  hibernateTab: (tabId) => ipcRenderer.invoke('tabs:hibernate', tabId),
  wakeTab: (tabId) => ipcRenderer.invoke('tabs:wake', tabId),
  sleepIdleTabs: () => ipcRenderer.invoke('tabs:sleep-idle'),
  getRamMetrics: () => ipcRenderer.invoke('metrics:ram'),

  // Split-Screen Tabs
  toggleSplitView: (tabId) => ipcRenderer.invoke('split:toggle', tabId),
  closeSplitView: () => ipcRenderer.invoke('split:close'),
  setSplitRatio: (ratio) => ipcRenderer.invoke('split:resize', ratio),

  // Tab Groups & Workspaces
  setTabGroup: (payload) => ipcRenderer.invoke('group:assign', payload),
  toggleGroupCollapse: (groupId) => ipcRenderer.invoke('group:toggle-collapse', groupId),
  ungroupAll: (groupId) => ipcRenderer.invoke('group:ungroup', groupId),
  closeTabGroup: (groupId) => ipcRenderer.invoke('group:close', groupId),
  switchWorkspace: (workspaceId) => ipcRenderer.invoke('workspace:switch', workspaceId),

  // Local Encrypted Password Manager
  openPasswordManager: () => ipcRenderer.invoke('passwords:open'),
  listPasswords: () => ipcRenderer.invoke('passwords:list'),
  savePassword: (entry) => ipcRenderer.invoke('passwords:save', entry),
  deletePassword: (id) => ipcRenderer.invoke('passwords:delete', id),
  autofillPassword: (id) => ipcRenderer.invoke('passwords:autofill', id),

  // Reader Mode & Web Capture
  toggleReaderMode: () => ipcRenderer.invoke('reader:toggle'),
  capturePage: (mode) => ipcRenderer.invoke('capture:visible', mode),

  // In-App Auto-Updater
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  setUpdaterConfig: (payload) => ipcRenderer.invoke('updater:set-config', payload),
  openExternalUrl: (url) => ipcRenderer.invoke('updater:open-url', url),


  // CyberCloud Sync & Send Tab
  cloudTest: (serverUrl) => ipcRenderer.invoke('cybercloud:test', serverUrl),
  cloudRegister: (payload) => ipcRenderer.invoke('cybercloud:register', payload),
  cloudLogin: (payload) => ipcRenderer.invoke('cybercloud:login', payload),
  cloudLogout: () => ipcRenderer.invoke('cybercloud:logout'),
  cloudSyncNow: () => ipcRenderer.invoke('cybercloud:sync-now'),
  cloudListDevices: () => ipcRenderer.invoke('cybercloud:devices'),
  cloudSendTab: (payload) => ipcRenderer.invoke('cybercloud:send-tab', payload),
  cloudSaveConfig: (payload) => ipcRenderer.invoke('cybercloud:save-config', payload),

  // Request initial state on shell load
  getState: () => ipcRenderer.invoke('browser:get-state')
});
