const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cbProfiles', {
  getState: () => ipcRenderer.invoke('browser:get-state'),
  switchProfile: (id) => ipcRenderer.invoke('profile:switch', id),
  createProfile: (payload) => ipcRenderer.invoke('profile:create', payload),
  renameProfile: (payload) => ipcRenderer.invoke('profile:rename', payload),
  deleteProfile: (id) => ipcRenderer.invoke('profile:delete', id),
  closePopup: () => ipcRenderer.send('profile:popup-close'),
  onState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_e, state) => cb(state);
    ipcRenderer.on('browser:state', listener);
    return () => ipcRenderer.removeListener('browser:state', listener);
  }
});
