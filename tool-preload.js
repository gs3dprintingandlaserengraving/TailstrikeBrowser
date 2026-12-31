const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cbTool', {
  // File viewer helpers (gated by sender URL in main.js)
  readLocalFile: (filePath) => ipcRenderer.invoke('tool:read-file', filePath),
  saveLocalFile: (payload) => ipcRenderer.invoke('tool:save-file', payload),
  saveLocalFileAs: (payload) => ipcRenderer.invoke('tool:save-file-as', payload),

  // PDF Studio helpers
  savePdfBytes: (payload) => ipcRenderer.invoke('tool:save-pdf', payload),
  openPdfDialog: () => ipcRenderer.invoke('tool:open-pdf'),

  // Mailto helpers
  openInNewTab: (url) => ipcRenderer.invoke('tool:open-url', url),
  openSystemMail: (mailtoUrl) => ipcRenderer.invoke('tool:open-system-mail', mailtoUrl),
  copyText: (text) => ipcRenderer.invoke('tool:copy-text', text),

  // Password Manager vault helpers (encrypted via Electron safeStorage)
  listPasswords: () => ipcRenderer.invoke('passwords:list'),
  savePassword: (entry) => ipcRenderer.invoke('passwords:save', entry),
  deletePassword: (id) => ipcRenderer.invoke('passwords:delete', id)
});
