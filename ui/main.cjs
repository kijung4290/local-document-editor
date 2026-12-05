const { app, BrowserWindow, ipcMain, webFrameMain } = require('electron');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const shellUrl = pathToFileURL(join(__dirname, 'out', 'renderer', 'index.html')).href;
const colors = readFileSync(join(__dirname, 'park-editor.css'), 'utf8');
const editorHosts = new Set(['docs', 'sheets', 'slides', 'pdf', 'markdown', 'hwp', 'html', 'mindmap', 'epub', 'diagram', 'whiteboard']);

function isEditor(url) {
  try {
    const address = new URL(url);
    return address.protocol === 'genoffice-app:' && editorHosts.has(address.hostname);
  } catch {
    return false;
  }
}

ipcMain.handle('park:window-action', (event, action) => {
  if (event.senderFrame?.url !== shellUrl || event.senderFrame.parent) return;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
  switch (action) {
    case 'close': win.close(); break;
    case 'minimize': win.minimize(); break;
    case 'maximize': if (win.isMaximized()) win.unmaximize(); else win.maximize(); break;
  }
});

app.on('web-contents-created', (_, contents) => {
  // 문서 구조가 준비되는 즉시 색을 넣어, 편집기가 기본 색으로 잠깐 보였다 바뀌지 않게 합니다.
  contents.on('dom-ready', () => {
    if (isEditor(contents.getURL())) void contents.insertCSS(colors, { cssOrigin: 'user' }).catch(() => {});
  });
  contents.on('did-frame-finish-load', (_, main, processId, routingId) => {
    if (main) return;
    const frame = webFrameMain.fromId(processId, routingId);
    if (!frame?.url.startsWith('genoffice-app://hwp/studio/')) return;
    void frame.executeJavaScript(`{
      const style = document.createElement('style');
      style.textContent = ${JSON.stringify(colors)};
      document.head.append(style);
    }`).catch(() => {});
  });
});
