import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { brandMain, canvasColors, saveFolder } from '../build/brand.mjs';
import { patchWindow } from '../build/window.mjs';

const upstream = [
  'function title() { return shellWindowTitle(tabManager.list(), index$1.productName(currentLang())); }',
  'function windowOptions() { return { title: index$1.productName(currentLang()),',
  '    // macOS uses vibrancy below,',
  '    titleBarOverlay: tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale),',
  '    webPreferences: { sandbox: true } }; }',
  'function refresh() {  shellWindow.setTitleBarOverlay(tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale)); }',
  'function saveDirs(documents2) { return [...documents2 ? [path$1.join(documents2, index$1.PRODUCT_NAME)] : [],]; }',
  'const GITHUB_REPO_SLUG = index$1.PRODUCT_REPO_SLUG;',
  'const AI_DEFAULT_USER_AGENT = index$1.PRODUCT_NAME;',
  'const SHELL_BACKGROUND_LIGHT = "#ffffff";',
  'const SHELL_BACKGROUND_DARK = "#1e1e1e";',
  'function initDocs() { setAiUserAgent(`${index$1.PRODUCT_NAME}/${require$$1.app.getVersion()}`); }',
  'function initSheets() { setAiUserAgent(`${index$1.PRODUCT_NAME}/${require$$1.app.getVersion()}`); }',
  'initDocs(); initSheets();',
].join('\n');

test('브랜드 적용 후 두 AI 초기화 지점이 같은 Electron 런타임을 호출한다', () => {
  const sent = [];
  vm.runInNewContext(brandMain(upstream), {
    require$$1: { app: { getVersion: () => '1.1.2' } },
    setAiUserAgent: (value) => sent.push(value),
  });
  assert.deepEqual(sent, ['ParkOffice/1.1.2', 'ParkOffice/1.1.2']);
});

test('창이 처음 뜰 때의 배경색은 두 테마 모두 시작 화면 바탕색과 같다', async () => {
  const context = { require$$1: { app: { getVersion: () => '1.2.2' } }, setAiUserAgent: () => {} };
  vm.runInNewContext(`${brandMain(upstream)}\nthis.colors = [SHELL_BACKGROUND_LIGHT, SHELL_BACKGROUND_DARK];`, context);
  assert.deepEqual([...context.colors], [canvasColors.light, canvasColors.dark]);

  const css = await readFile(new URL('../ui/shell.css', import.meta.url), 'utf8');
  const canvases = [...css.matchAll(/--park-canvas:\s*(#[0-9a-f]{6})/gi)].map((match) => match[1].toLowerCase());
  assert.deepEqual([...new Set(canvases)], [canvasColors.light, canvasColors.dark]);

  const editor = await readFile(new URL('../ui/editor.css', import.meta.url), 'utf8');
  assert.deepEqual([...editor.matchAll(/--park-canvas:\s*(#[0-9a-f]{6})/gi)].map((match) => match[1]), [canvasColors.light, canvasColors.dark]);
});

test('Windows에서만 표준 제목 표시줄을 사용하고 테마 전환 때 창 버튼을 중복하지 않는다', () => {
  const main = patchWindow(brandMain(upstream));
  assert.doesNotMatch(main, /titleBarOverlay|hiddenInset/i);
  for (const platform of ['win32', 'linux', 'darwin']) {
    const context = {
      process: { platform }, setAiUserAgent: () => {}, shellWindowBackground: () => canvasColors.light,
      require$$1: { app: { getVersion: () => '1.4.0' }, nativeTheme: {} },
      shellWindow: { setBackgroundColor: (color) => assert.equal(color, canvasColors.light) },
    };
    const options = vm.runInNewContext(`${main}\nrefresh(); windowOptions()`, context);
    assert.equal(options.frame, platform === 'win32');
    assert.equal(options.webPreferences.sandbox, true);
  }
});

test('예전 이름의 저장 폴더에 파일이 있을 때만 그 폴더를 계속 쓴다', async () => {
  const documents = await mkdtemp(path.join(tmpdir(), 'save-folder-'));
  try {
    const pick = () => path.basename(saveFolder(fs, path, documents, '새 이름', '예전 이름'));
    assert.equal(pick(), '새 이름');
    await mkdir(path.join(documents, '예전 이름'));
    assert.equal(pick(), '새 이름');
    await writeFile(path.join(documents, '예전 이름', '문서.hwp'), '');
    assert.equal(pick(), '예전 이름');
  } finally {
    await rm(documents, { recursive: true, force: true });
  }
});
