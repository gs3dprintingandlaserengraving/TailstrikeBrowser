const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cbMenu', {
  select: (actionId) => ipcRenderer.send('context-menu:select', actionId),
  close: () => ipcRenderer.send('context-menu:close'),
  onItems: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('context-menu:items', listener);
    return () => ipcRenderer.removeListener('context-menu:items', listener);
  }
});
