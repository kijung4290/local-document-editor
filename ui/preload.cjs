{
  const { contextBridge, ipcRenderer } = require('electron');
  contextBridge.exposeInMainWorld('parkOffice', {
    openVideo: () => ipcRenderer.invoke('park:open-video'),
    tabSplit: (id, x, y, drop) => ipcRenderer.send('park:tab-split', id, x, y, drop),
  });
}
