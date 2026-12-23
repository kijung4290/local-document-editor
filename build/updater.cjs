const { app, BrowserWindow, dialog, ipcMain, session, shell, webContents } = require('electron');
const { appendFileSync } = require('node:fs');
const { join } = require('node:path');
const { NsisUpdater } = require('electron-updater');

const assetHosts = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const updateHosts = ['github.com', ...assetHosts];

function permitsUpdateRequest(details, repository) {
  if (!['GET', 'HEAD'].includes(details.method) || details.webContentsId > 0) return false;
  const url = new URL(details.url);
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  if (assetHosts.has(url.hostname)) return url.pathname.startsWith('/github-production-release-asset');
  return url.hostname === 'github.com' && url.pathname.startsWith(`/${repository}/releases/`);
}

// 바뀐 부분만 받으려면 지금 설치된 버전의 블록맵이 필요합니다. 이 파일은 최신 릴리스가 아니라 그 버전의 릴리스에 있습니다.
function installedBlockmap(address, repository, version) {
  const name = `ParkOffice-Setup-${version}.exe.blockmap`;
  const { origin, pathname } = new URL(address);
  return pathname === `/${repository}/releases/latest/download/${name}`
    ? `${origin}/${repository}/releases/download/v${version}/${name}` : null;
}

// 메뉴에서 '업데이트 확인…'을 눌렀을 때 보여 줄 창. actions는 단추마다 할 일입니다.
function updateMessage({ status, version, next, percent }) {
  if (status === 'ready') {
    return {
      message: `새 버전(${next})을 설치할 준비가 됐습니다.`,
      detail: '지금 설치하면 앱을 닫고 설치한 뒤 다시 엽니다. 저장하지 않은 문서가 있으면 먼저 묻습니다. 나중에 하면 앱을 끝낼 때 설치합니다.',
      buttons: ['지금 설치', '나중에'],
      actions: ['install', null],
    };
  }
  if (status === 'downloading') {
    return {
      message: `새 버전(${next})을 받고 있습니다. ${percent}%`,
      detail: '계속 작업해도 됩니다. 다 받으면 알려 드립니다.',
      buttons: ['확인'],
      actions: ['announce'],
    };
  }
  if (status === 'error') {
    return {
      type: 'warning',
      message: '업데이트를 확인하지 못했습니다.',
      detail: '인터넷 연결을 확인하고 다시 시도해 주세요. 계속 안 되면 다운로드 페이지에서 설치 파일을 받을 수 있습니다.',
      buttons: ['다시 시도', '다운로드 페이지 열기', '닫기'],
      actions: ['retry', 'page', null],
    };
  }
  return { message: '최신 버전을 쓰고 있습니다.', detail: `지금 버전 ${version}`, buttons: ['확인'], actions: [null] };
}

const minute = 60 * 1000;

function startUpdates({ repository }) {
  const logPath = join(app.getPath('userData'), 'updates.log');
  const record = (message) => {
    try {
      appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`, 'utf8');
    } catch {
      // 로그 기록 오류가 문서 편집을 막지 않도록 합니다.
    }
  };

  // 시작 화면과 탭 막대에 보여 줄 상태입니다. status: idle, checking, latest, downloading, ready, error
  let state = { version: app.getVersion(), status: 'idle', next: null, percent: 0, asked: false };
  const show = (change) => {
    state = { ...state, ...change };
    for (const contents of webContents.getAllWebContents()) {
      if (/^(genoffice-app|file):/.test(contents.getURL()) && contents.getURL().includes('/renderer/index.html')) contents.send('park:update', state);
    }
  };
  ipcMain.handle('park:update-state', () => state);

  let updater;
  let endedByWindows = false;
  app.on('browser-window-created', (_, window) => window.on('query-session-end', () => {
    endedByWindows = true;
    if (updater) updater.autoInstallOnAppQuit = false;
  }));
  app.whenReady().then(() => {
    const updateSession = session.fromPartition('electron-updater', { cache: false });
    const allowIfReleaseRequest = (details, callback) => callback({ cancel: !permitsUpdateRequest(details, repository) });
    updateSession.webRequest.onBeforeRequest((details, callback) => {
      if (!permitsUpdateRequest(details, repository)) return callback({ cancel: true });
      const redirectURL = installedBlockmap(details.url, repository, app.getVersion());
      return callback(redirectURL ? { redirectURL } : {});
    });
    updateSession.webRequest.onBeforeSendHeaders(allowIfReleaseRequest);
    updater = new NsisUpdater({
      provider: 'generic',
      url: `https://github.com/${repository}/releases/latest/download/`,
      // GitHub의 파일 서버는 한 요청에 여러 구간을 담으면 501로 거절합니다.
      useMultipleRangeRequest: false,
    });
    updater.logger = {
      debug() {},
      info: (message) => { if (/^Full: /.test(message)) record(`받을 양 ${message}`); },
      warn() {},
      error: (message) => { if (/fallback to full download/.test(message)) record(`바뀐 부분만 받지 못해 전체를 받습니다. ${String(message).split('\n')[0].slice(0, 200)}`); },
    };
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = !endedByWindows;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    updater.disableDifferentialDownload = false;

    let busy = false;
    let retry = null;
    let announce = false;
    const check = async () => {
      if (busy || state.status === 'ready') return;
      busy = true;
      clearTimeout(retry);
      show({ status: 'checking' });
      try {
        const result = await updater.checkForUpdates();
        await result?.downloadPromise;
      } catch (error) {
        record(`업데이트 오류 ${error.code || error.name || 'Error'} ${String(error.message).split('\n')[0].slice(0, 200)}`);
        show({ status: 'error' });
        // 다 받으면 알려 주기로 했으므로, 실패한 것도 알립니다.
        if (announce) void ask();
        retry = setTimeout(check, 10 * minute);
        retry.unref();
      } finally {
        busy = false;
      }
    };
    updater.on('error', () => {});
    updater.on('update-not-available', ({ version }) => {
      record(`최신 버전 ${version}`);
      show({ status: 'latest', next: null });
    });
    updater.on('update-available', ({ version }) => {
      record(`새 버전 ${version} 다운로드 시작`);
      show({ status: 'downloading', next: version, percent: 0 });
    });
    updater.on('download-progress', ({ percent }) => {
      const whole = Math.min(99, Math.floor(percent));
      if (whole !== state.percent) show({ percent: whole });
    });
    updater.on('update-downloaded', ({ version }) => {
      record(`새 버전 ${version} 검증 완료. 앱을 종료하면 설치합니다.`);
      show({ status: 'ready', next: version, percent: 100 });
      if (announce) void ask();
    });

    // '지금 설치'도 보통의 종료를 거쳐, 저장하지 않은 문서가 있으면 먼저 묻습니다.
    // 그 물음에서 취소하면 설치하지 않고, 나중에 종료할 때는 앱을 다시 열지 않습니다.
    let restartAsked = 0;
    const install = updater.install.bind(updater);
    updater.install = (silent) => {
      const asked = Date.now() - restartAsked < 2 * minute;
      record('설치 시작');
      // 설치에 2분쯤 걸리므로, 단추를 눌러 기다리는 사람에게는 진행 창을 보여 줍니다.
      return install(asked ? false : silent, asked);
    };
    const installNow = () => {
      restartAsked = Date.now();
      app.quit();
    };
    ipcMain.handle('park:update-run', () => {
      if (state.status === 'ready') installNow();
      else void check();
    });

    // 메뉴의 '업데이트 확인…'은 결과를 창으로 알려 줍니다. 받는 중이면 다 받은 뒤 다시 묻습니다.
    let asking = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      try {
        for (let again = true; again;) {
          again = false;
          if (!['ready', 'downloading'].includes(state.status)) void check();
          show({ asked: true });
          while (state.status === 'checking') await new Promise((resolve) => setTimeout(resolve, 100));
          show({ asked: false });
          announce = false;
          const { actions, ...box } = updateMessage(state);
          const options = { type: 'info', title: '소프트웨어 업데이트', noLink: true, defaultId: 0, cancelId: actions.length - 1, ...box };
          const owner = BrowserWindow.getFocusedWindow();
          const before = state.status;
          const { response } = await (owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options));
          const action = actions[response];
          if (action === 'install') installNow();
          if (action === 'page') await shell.openExternal(`https://github.com/${repository}/releases/latest`);
          if (action === 'announce') {
            // 창이 떠 있는 동안 다 받았거나 실패했으면 바로 이어서 알립니다.
            announce = true;
            again = state.status !== before;
          }
          if (action === 'retry') again = true;
        }
      } catch (error) {
        record(`업데이트 안내 오류 ${error.code || error.name || 'Error'}`);
      } finally {
        asking = false;
      }
    };
    app.on('park:check-updates', () => void ask());

    record(`앱 ${app.getVersion()} 업데이트 확인 시작`);
    setTimeout(check, 3000).unref();
    setInterval(check, 60 * minute).unref();
  }).catch((error) => record(`업데이트 준비 오류 ${error.code || error.name || 'Error'}`));
}

module.exports = { installedBlockmap, permitsUpdateRequest, startUpdates, updateHosts, updateMessage };
