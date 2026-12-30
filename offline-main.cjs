const { app, ipcMain, session, shell } = require('electron');
const { existsSync, mkdirSync, writeFileSync } = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { aiHosts, installAiNetwork, permittedAiBrowser, permitAiSocket, wrapAiHandler } = require('./park-ai-network.cjs');

const profile = path.join(app.getPath('appData'), 'LocalDocumentEditor');
mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.setPath('sessionData', profile);
if (process.platform === 'win32') app.setAppUserModelId('kr.wonju.LocalDocumentEditor');
try {
  writeFileSync(path.join(profile, 'app-settings.json'), JSON.stringify({
    language: 'ko',
    onboardingSeen: true,
  }), { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}

app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('dns-prefetch-disable');
app.commandLine.appendSwitch('disable-quic');
const updateConfigPath = path.join(__dirname, 'local-update-config.json');
const updateConfig = existsSync(updateConfigPath) ? require(updateConfigPath) : null;
const updater = updateConfig ? require('./local-updater.cjs') : null;
const hosts = updater?.updateHosts ?? [];
app.commandLine.appendSwitch('host-resolver-rules',
  ['MAP * ~NOTFOUND', ...[...hosts, ...aiHosts].map((host) => `EXCLUDE ${host}`)].join(', '));

// 편집기가 사용하는 로컬 파일, Blob 및 등록된 미디어 프로토콜은 허용합니다.
// 네트워크 주소만 필터로 걸러 받아, 편집기 파일 요청이 메인 프로세스 JS를 거치지 않게 합니다.
const networkUrls = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'ftp://*/*'] };
const blockNetwork = (details, done) => done({ cancel: true });
const guardedSessions = new WeakSet();
function protectSession(currentSession) {
  if (guardedSessions.has(currentSession)) return;
  guardedSessions.add(currentSession);
  currentSession.webRequest.onBeforeRequest(networkUrls, blockNetwork);
  currentSession.webRequest.onBeforeSendHeaders(networkUrls, blockNetwork);
}
app.on('session-created', protectSession);
app.whenReady().then(() => protectSession(session.defaultSession));
installAiNetwork(session);

// Node TCP는 선택한 로컬 AI에서만 사용합니다. Windows 로컬 파이프 IPC는 유지합니다.
const socketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connectLocally(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const pipe = typeof first === 'string' ? first : first?.path;
  if ((typeof pipe === 'string' && /^\\\\[.?]\\pipe\\/i.test(pipe)) || permitAiSocket(first)) {
    return socketConnect.apply(this, args);
  }
  const error = new Error('일잘랩오피스의 문서 편집기에서는 이 네트워크 연결을 사용할 수 없습니다.');
  error.code = 'ENETUNREACH';
  process.nextTick(() => this.destroy(error));
  return this;
};

const openExternal = shell.openExternal.bind(shell);
const repositoryPage = 'https://github.com/kijung4290/local-document-editor';
if (!updater) {
  const showReleases = () => openExternal(`${repositoryPage}/releases/latest`);
  app.on('park:check-updates', () => void showReleases());
  ipcMain.handle('park:update-state', () => ({ version: app.getVersion(), status: 'manual' }));
  ipcMain.handle('park:update-run', showReleases);
}
shell.openExternal = async (address) => {
  if ([repositoryPage, `${repositoryPage}/releases/latest`].includes(address) || permittedAiBrowser(address)) return openExternal(address);
  throw new Error('일잘랩오피스에서 열 수 없는 외부 주소입니다.');
};

// 설정, 로그인 및 모델을 관리하는 호출은 원본의 입력 검사를 그대로 사용합니다.
const disabledChannel = /^(?:agent|ai|cloud|connector|connectors|drive|github|oauth|ollama|subscription|update)(?:$|[:-])|:ai-|-subscription:|read-url|open-url|web-search|web-fetch|fetch-url|mobile-bridge|mcp-server|home:(?:open-agent-window|set-mcp-settings)/i;
const allowedChannels = new Set([
  'ai:get-settings', 'ai:set-settings', 'ai:open-model-settings', 'ai:tool-capabilities',
  'ai:local-test-cancel', 'ai:stream-cancel', 'ai:acp-tool-result', 'ai:codex-models',
  'ai:subscription-statuses', 'ai:subscription-recheck', 'ai:subscription-login',
  'ai:subscription-logout', 'ai:subscription-install', 'ai:subscription-update',
  'ai:subscription-cancel-login', 'ai:subscription-metered', 'ai:subscription-off',
  'home:open-subscription-install-help',
  'app:ai-job-count', 'drive:state', 'drive:connected', 'drive:ai-enabled',
  'sheets:ai-tool-capabilities', 'slides:ai-tool-capabilities', 'slides:ai-default-fonts',
  'slides:ai-template-selection-get',
]);
// @ 로 고른 탭을 편집기가 읽기 직전에, 그 탭의 지금 내용을 받아 둡니다.
const readsAttachment = /(?:^|:)files[:-]read$|^park:read-document$/;
const withOpenTabs = (channel, handler) => readsAttachment.test(channel) ? async (event, file, ...args) => {
  const current = await globalThis.parkOpenTabs?.current(event.sender.id, file) ?? file;
  await globalThis.parkOpenTabs?.prepare([current]);
  return handler(event, current, ...args);
} : (event, ...args) => {
  const ready = globalThis.parkOpenTabs?.prepare(args);
  return ready ? ready.then(() => handler(event, ...args)) : handler(event, ...args);
};
const registerHandler = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => registerHandler(channel, withOpenTabs(channel,
  wrapAiHandler(channel, handler) ?? (
    disabledChannel.test(channel) && !allowedChannels.has(channel)
      ? () => { throw new Error('일잘랩오피스에서는 이 외부 연동을 사용할 수 없습니다.'); }
      : handler
  ),
));

require('./park-main.cjs');
require(`./${require('./package.json').upstreamMain}`);
if (updater) updater.startUpdates(updateConfig);
