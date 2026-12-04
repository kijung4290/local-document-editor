{
  const { contextBridge, ipcRenderer } = require('electron');
  contextBridge.exposeInMainWorld('parkOffice', {
    windowAction: (action) => ipcRenderer.invoke('park:window-action', action),
    tabSplit: (id, x, y, drop) => ipcRenderer.send('park:tab-split', id, x, y, drop),
  });
}
