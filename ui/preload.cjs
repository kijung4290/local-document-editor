{
  const { contextBridge, ipcRenderer } = require('electron');
  contextBridge.exposeInMainWorld('parkOffice', {
    windowControls: process.platform === 'win32' ? null : {
      run: (action) => ipcRenderer.invoke('park:window', action),
      onChange: (listener) => ipcRenderer.on('park:window-state', (_, maximized) => listener(maximized)),
    },
    openGenogram: () => ipcRenderer.invoke('park:open-genogram'),
    openVideo: () => ipcRenderer.invoke('park:open-video'),
    // 업데이트를 쓰지 않는 소스 실행에서는 처리기가 없어 null을 돌려줍니다.
    updateState: () => ipcRenderer.invoke('park:update-state').catch(() => null),
    updateRun: () => ipcRenderer.invoke('park:update-run'),
    onUpdate: (listener) => ipcRenderer.on('park:update', (_, state) => listener(state)),
    tabSplit: (id, x, y, drop) => ipcRenderer.send('park:tab-split', id, x, y, drop),
  });
}
