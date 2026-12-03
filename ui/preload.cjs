{
  const { contextBridge, ipcRenderer } = require('electron');
  contextBridge.exposeInMainWorld('parkOffice', {
    windowAction: (action) => ipcRenderer.invoke('park:window-action', action),
  });
}
