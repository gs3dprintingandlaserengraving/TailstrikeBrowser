const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cbSplash', {
  done: () => ipcRenderer.send('splash:done'),
  getGifUrl: () => ipcRenderer.invoke('splash:get-gif'),
  setBgColor: (hex) => ipcRenderer.send('splash:set-bg', hex)
});
