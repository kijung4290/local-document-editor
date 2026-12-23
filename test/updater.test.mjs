import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { connectUpdateCheck } from '../build/update-menu.mjs';

// Electron 밖에서 돌도록 앱, 창, 다운로드를 흉내 냅니다.
const app = Object.assign(new EventEmitter(), {
  getPath: () => tmpdir(), getVersion: () => '1.2.7', whenReady: () => Promise.resolve(), quit: () => { log.push('종료'); },
});
const log = [];
const answers = [];
const web = { onBeforeRequest() {}, onBeforeSendHeaders() {} };
const electron = {
  app,
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showMessageBox: async ({ message, buttons }) => { log.push(message); return { response: buttons.indexOf(await answers.shift()?.()) }; } },
  ipcMain: { handle() {} },
  session: { fromPartition: () => ({ webRequest: web }) },
  shell: { openExternal: async (address) => { log.push(address); } },
  webContents: { getAllWebContents: () => [] },
};
let updater;
class NsisUpdater extends EventEmitter {
  constructor() { super(); updater = this; }
  install() {}
  checkForUpdates() { return this.answer(); }
}
const load = Module._load;
Module._load = (name, ...rest) => ({ electron, 'electron-updater': { NsisUpdater } })[name] ?? load(name, ...rest);
const { installedBlockmap, permitsUpdateRequest, startUpdates, updateMessage } = createRequire(import.meta.url)('../build/updater.cjs');
Module._load = load;
const repository = 'kijung4290/local-document-editor';
const latest = `https://github.com/${repository}/releases/latest/download`;

test('설치된 버전의 블록맵만 그 버전의 릴리스에서 받는다', () => {
  assert.equal(installedBlockmap(`${latest}/ParkOffice-Setup-1.2.6.exe.blockmap`, repository, '1.2.6'),
    `https://github.com/${repository}/releases/download/v1.2.6/ParkOffice-Setup-1.2.6.exe.blockmap`);
  assert.equal(installedBlockmap(`${latest}/ParkOffice-Setup-1.2.7.exe.blockmap`, repository, '1.2.6'), null);
  assert.equal(installedBlockmap(`${latest}/latest.yml`, repository, '1.2.6'), null);
});

test('업데이트 연결은 이 저장소의 릴리스 파일만 허용한다', () => {
  const allows = (url, more) => permitsUpdateRequest({ method: 'GET', url, ...more }, repository);
  assert.equal(allows(`${latest}/latest.yml`), true);
  assert.equal(allows('https://release-assets.githubusercontent.com/github-production-release-asset/1/2'), true);
  assert.equal(allows('https://github.com/other/app/releases/latest/download/latest.yml'), false);
  assert.equal(allows(`${latest}/latest.yml`, { method: 'POST' }), false);
  assert.equal(allows(`${latest}/latest.yml`, { webContentsId: 3 }), false);
});

/** 메뉴의 '업데이트 확인…'을 누르고, 창이 몇 번 뜰 때까지 기다립니다. */
async function pressMenu(count) {
  log.length = 0;
  assert.equal(app.emit('park:check-updates'), true);
  for (let tries = 0; log.length < count && tries < 100; tries++) await new Promise((resolve) => setTimeout(resolve, 20));
  await new Promise((resolve) => setTimeout(resolve, 30));
  return [...log];
}

test("메뉴의 '업데이트 확인…'은 실패 안내 대신 실제 결과를 알리고, 받은 뒤 설치까지 이어진다", async () => {
  startUpdates({ repository });
  await new Promise((resolve) => setTimeout(resolve, 20));

  updater.answer = async () => { updater.emit('update-not-available', { version: '1.2.7' }); return {}; };
  answers.push(() => '확인');
  assert.deepEqual(await pressMenu(1), ['최신 버전을 쓰고 있습니다.']);

  updater.answer = async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); };
  answers.push(() => '다시 시도', () => '다운로드 페이지 열기');
  assert.deepEqual(await pressMenu(3), ['업데이트를 확인하지 못했습니다.', '업데이트를 확인하지 못했습니다.', `https://github.com/${repository}/releases/latest`]);

  // 받는 동안 '확인'을 누르고 기다리면, 다 받은 뒤 다시 묻고 '지금 설치'로 앱을 닫습니다.
  let finish;
  updater.answer = async () => { updater.emit('update-available', { version: '1.2.8' }); return { downloadPromise: new Promise((resolve) => { finish = resolve; }) }; };
  answers.push(() => '확인', () => '지금 설치');
  assert.deepEqual(await pressMenu(1), ['새 버전(1.2.8)을 받고 있습니다. 0%']);
  updater.emit('update-downloaded', { version: '1.2.8' });
  finish();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(log.slice(1), ['새 버전(1.2.8)을 설치할 준비가 됐습니다.', '종료']);
});

test('나중에를 고르면 설치하지 않고, 상태마다 단추와 할 일의 수가 같다', async () => {
  answers.push(() => '나중에');
  assert.deepEqual(await pressMenu(1), ['새 버전(1.2.8)을 설치할 준비가 됐습니다.']);
  for (const status of ['latest', 'downloading', 'ready', 'error']) {
    const { buttons, actions } = updateMessage({ status, version: '1.2.7', next: '1.2.8', percent: 5 });
    assert.equal(buttons.length, actions.length, status);
  }
});

test('기반 앱의 업데이트 확인 자리가 달라지면 빌드를 멈춘다', () => {
  const source = 'async function checkForUpdatesNow() {\n  if (manualCheckInFlight) return;\n}';
  assert.match(connectUpdateCheck(source), /emit\("park:check-updates"\)\) return;\n  if \(manualCheckInFlight\)/);
  assert.throws(() => connectUpdateCheck('function other() {}'));
});
