const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cbPopup', {
  getState: () => ipcRenderer.invoke('browser:get-state'),
  closePopup: (kind) => ipcRenderer.send('popup:close', kind || 'all'),

  // AdBlock popup
  getAdblockStats: () => ipcRenderer.invoke('adblock:stats'),
  toggleAdblock: (enabled) => ipcRenderer.invoke('adblock:toggle', enabled),
  toggleAdblockWhitelist: (host) => ipcRenderer.invoke('adblock:whitelist-toggle', host),

  // Memory popup
  getRamMetrics: () => ipcRenderer.invoke('metrics:ram'),
  sleepIdleTabs: () => ipcRenderer.invoke('tabs:sleep-idle'),

  // Save Password prompt
  getPendingPassword: () => ipcRenderer.invoke('passwords:pending-get'),
  savePendingPassword: (payload) => ipcRenderer.invoke('passwords:pending-save', payload),
  dismissPendingPassword: () => ipcRenderer.invoke('passwords:pending-dismiss'),
  neverSavePendingSite: (origin) => ipcRenderer.invoke('passwords:pending-never', origin),

  onState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_e, state) => cb(state);
    ipcRenderer.on('browser:state', listener);
    return () => ipcRenderer.removeListener('browser:state', listener);
  },
  onPendingPassword: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('passwords:pending-data', listener);
    return () => ipcRenderer.removeListener('passwords:pending-data', listener);
  },

  // Omnibox live suggestions popup
  selectOmniboxItem: (item) => ipcRenderer.send('omnibox:select', item),
  onOmniboxData: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('omnibox:data', listener);
    return () => ipcRenderer.removeListener('omnibox:data', listener);
  }
});
