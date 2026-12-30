const { app, BrowserWindow, ipcMain, session, webFrameMain } = require('electron');
const { pathToFileURL } = require('node:url');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const colors = readFileSync(join(__dirname, 'park-editor.css'), 'utf8');
const editorHosts = new Set(['docs', 'sheets', 'slides', 'pdf', 'markdown', 'hwp', 'html', 'mindmap', 'epub', 'diagram', 'whiteboard']);

// 시작 화면의 파일별 색과 같은 색을 편집기 탭과 단추에 씁니다. 없는 편집기는 editor.css의 파란색입니다.
const toolColors = { docs: ['indigo', '#4255c9'], sheets: ['green', '#13865a'], slides: ['amber', '#a66300'], pdf: ['red', '#c63b47'] };
function editorColors(url) {
  const tool = toolColors[new URL(url).hostname];
  return tool ? `${colors}\n:root { --park-tool: var(--park-${tool[0]}); --park-tool-soft: var(--park-${tool[0]}-soft); --park-tool-solid: ${tool[1]}; }` : colors;
}

function isEditor(url) {
  try {
    const address = new URL(url);
    return address.protocol === 'genoffice-app:' && editorHosts.has(address.hostname);
  } catch {
    return false;
  }
}

// 주 창에서 자신을 제어하는 요청만 받고, 편집기와 하위 프레임은 제외합니다.
if (process.platform !== 'win32') {
  const shellPage = pathToFileURL(join(__dirname, 'out', 'renderer', 'index.html')).href;
  ipcMain.handle('park:window', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed() || win.webContents !== event.sender ||
        event.senderFrame !== event.sender.mainFrame || event.sender.getURL().split(/[?#]/)[0] !== shellPage) return;
    switch (action) {
      case 'minimize': return win.minimize();
      case 'toggle': return win.isMaximized() ? win.unmaximize() : win.maximize();
      case 'close': return win.close();
      case 'state': return win.isMaximized();
    }
  });
  app.on('browser-window-created', (_, win) => {
    const sync = () => win.webContents.send('park:window-state', win.isMaximized());
    win.on('maximize', sync);
    win.on('unmaximize', sync);
  });
}

// 영상 편집 탭에서 만든 파일은 저장할 곳을 묻습니다. 처음에는 동영상 폴더를 보여 줍니다.
app.whenReady().then(() => session.defaultSession.on('will-download', (_, item) => {
  if (!item.getURL().startsWith('blob:genoffice-app://video/')) return;
  item.setSaveDialogOptions({ title: '저장', defaultPath: join(app.getPath('videos'), item.getFilename()) });
}));

app.on('web-contents-created', (_, contents) => {
  // 문서 구조가 준비되는 즉시 색을 넣어, 편집기가 기본 색으로 잠깐 보였다 바뀌지 않게 합니다.
  contents.on('dom-ready', () => {
    if (isEditor(contents.getURL())) void contents.insertCSS(editorColors(contents.getURL()), { cssOrigin: 'user' }).catch(() => {});
  });
  contents.on('did-frame-finish-load', (_, main, processId, routingId) => {
    if (main) return;
    const frame = webFrameMain.fromId(processId, routingId);
    if (!frame?.url.startsWith('genoffice-app://hwp/studio/')) return;
    // 읽기가 끝났다는 알림이 되풀이돼도 스타일은 하나만 둡니다.
    void frame.executeJavaScript(`if (!document.getElementById('park-editor-css')) {
      const style = document.createElement('style');
      style.id = 'park-editor-css';
      style.textContent = ${JSON.stringify(colors)};
      document.head.append(style);
    }`).catch(() => {});
  });
});
