import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import test from 'node:test';

// Electron 밖에서는 electron 모듈이 없으므로 주소 판단 함수만 불러와 검사합니다.
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? {} : load(name, ...rest));
const { installedBlockmap, permitsUpdateRequest } = createRequire(import.meta.url)('../build/updater.cjs');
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
