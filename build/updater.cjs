const { app, session } = require('electron');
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

function startUpdates({ repository }) {
  const logPath = join(app.getPath('userData'), 'updates.log');
  const record = (message) => {
    try {
      appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`, 'utf8');
    } catch {
      // 로그 기록 오류가 문서 편집을 막지 않도록 합니다.
    }
  };
  let updater;
  let endedByWindows = false;
  app.on('browser-window-created', (_, window) => window.on('query-session-end', () => {
    endedByWindows = true;
    if (updater) updater.autoInstallOnAppQuit = false;
  }));
  app.whenReady().then(() => {
    const updateSession = session.fromPartition('electron-updater', { cache: false });
    const allowIfReleaseRequest = (details, callback) => callback({ cancel: !permitsUpdateRequest(details, repository) });
    updateSession.webRequest.onBeforeRequest(allowIfReleaseRequest);
    updateSession.webRequest.onBeforeSendHeaders(allowIfReleaseRequest);
    updater = new NsisUpdater({
      provider: 'generic', url: `https://github.com/${repository}/releases/latest/download/`,
    });
    updater.logger = null;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = !endedByWindows;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    updater.disableDifferentialDownload = true;
    updater.on('update-not-available', ({ version }) => record(`최신 버전 ${version}`));
    updater.on('update-available', ({ version }) => record(`새 버전 ${version} 다운로드 시작`));
    updater.on('update-downloaded', ({ version }) => record(`새 버전 ${version} 검증 완료. 앱을 종료하면 설치합니다.`));
    updater.on('error', (error) => record(`업데이트 오류 ${error.code || error.name || 'Error'}`));

    const scheduledCheck = () => void updater.checkForUpdates().catch(() => {});
    record(`앱 ${app.getVersion()} 업데이트 확인 시작`);
    setTimeout(scheduledCheck, 3000).unref();
    setInterval(scheduledCheck, 4 * 60 * 60 * 1000).unref();
  }).catch((error) => record(`업데이트 준비 오류 ${error.code || error.name || 'Error'}`));
}

module.exports = { startUpdates, updateHosts };
