const { app, ipcMain, session, shell } = require('electron');
const { existsSync, mkdirSync, writeFileSync } = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { permitAiSocket, wrapAiHandler } = require('./park-local-ai.cjs');

const profile = path.join(app.getPath('appData'), 'LocalDocumentEditor');
mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.setAppUserModelId('kr.wonju.LocalDocumentEditor');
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
app.commandLine.appendSwitch('host-resolver-rules', ['MAP * ~NOTFOUND', ...hosts.map((host) => `EXCLUDE ${host}`)].join(', '));

// 편집기가 사용하는 로컬 파일, Blob 및 등록된 미디어 프로토콜은 허용합니다.
const networkRequest = /^(?:https?|wss?|ftp):/i;
const blockNetwork = (details, done) => done({ cancel: networkRequest.test(details.url) });
const guardedSessions = new WeakSet();
function protectSession(currentSession) {
  if (guardedSessions.has(currentSession)) return;
  guardedSessions.add(currentSession);
  currentSession.webRequest.onBeforeRequest(blockNetwork);
  currentSession.webRequest.onBeforeSendHeaders(blockNetwork);
}
app.on('session-created', protectSession);
app.whenReady().then(() => protectSession(session.defaultSession));

// 메인 프로세스의 TCP 연결은 차단합니다. Windows 로컬 파이프 IPC는 유지합니다.
const socketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connectLocally(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const pipe = typeof first === 'string' ? first : first?.path;
  if ((typeof pipe === 'string' && /^\\\\[.?]\\pipe\\/i.test(pipe)) || permitAiSocket(first)) {
    return socketConnect.apply(this, args);
  }
  const error = new Error('박주임 오피스의 문서 편집기에서는 이 네트워크 연결을 사용할 수 없습니다.');
  error.code = 'ENETUNREACH';
  process.nextTick(() => this.destroy(error));
  return this;
};

const openExternal = shell.openExternal.bind(shell);
shell.openExternal = async (address) => {
  if (address === 'https://github.com/kijung4290/local-document-editor') await openExternal(address);
};

// 편집 IPC는 원래 검사를 사용하고, 외부 연동을 시작하는 호출은 실행 전에 막습니다.
const disabledChannel = /^(?:agent|ai|cloud|connector|connectors|drive|github|oauth|ollama|subscription|update)(?:$|[:-])|:ai-|-subscription:|read-url|open-url|web-search|web-fetch|fetch-url|mobile-bridge|mcp-server|home:(?:open-agent-window|set-mcp-settings)/i;
const statusChannels = new Set([
  'ai:get-settings', 'ai:set-settings', 'ai:local-test-cancel', 'ai:stream-cancel', 'ai:tool-capabilities',
  'app:ai-job-count', 'drive:state', 'drive:connected', 'drive:ai-enabled',
  'sheets:ai-tool-capabilities', 'slides:ai-tool-capabilities', 'slides:ai-default-fonts',
  'slides:ai-template-selection-get',
]);
const registerHandler = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => registerHandler(channel,
  wrapAiHandler(channel, handler) ?? (
    disabledChannel.test(channel) && !statusChannels.has(channel)
      ? () => { throw new Error('박주임 오피스에서는 이 외부 연동을 사용할 수 없습니다.'); }
      : handler
  ),
);

require('./park-main.cjs');
require(`./${require('./package.json').upstreamMain}`);
if (updater) updater.startUpdates(updateConfig);
