import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { brandMain, canvasColors } from '../build/brand.mjs';

const upstream = [
  'function title() { return shellWindowTitle(tabManager.list(), index$1.productName(currentLang())); }',
  'function windowOptions() { return { title: index$1.productName(currentLang()), titleBarOverlay: tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale), }; }',
  'function refresh() { shellWindow.setTitleBarOverlay(tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale)); }',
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
});
