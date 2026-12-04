import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { brandMain } from '../build/brand.mjs';

test('브랜드 적용 후 두 AI 초기화 지점이 같은 Electron 런타임을 호출한다', () => {
  const upstream = [
    'function title() { return shellWindowTitle(tabManager.list(), index$1.productName(currentLang())); }',
    'function windowOptions() { return { title: index$1.productName(currentLang()), titleBarOverlay: tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale), }; }',
    'function refresh() { shellWindow.setTitleBarOverlay(tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale)); }',
    'const GITHUB_REPO_SLUG = index$1.PRODUCT_REPO_SLUG;',
    'const AI_DEFAULT_USER_AGENT = index$1.PRODUCT_NAME;',
    'function initDocs() { setAiUserAgent(`${index$1.PRODUCT_NAME}/${require$$1.app.getVersion()}`); }',
    'function initSheets() { setAiUserAgent(`${index$1.PRODUCT_NAME}/${require$$1.app.getVersion()}`); }',
    'initDocs(); initSheets();',
  ].join('\n');
  const sent = [];
  vm.runInNewContext(brandMain(upstream), {
    require$$1: { app: { getVersion: () => '1.1.2' } },
    setAiUserAgent: (value) => sent.push(value),
  });
  assert.deepEqual(sent, ['ParkOffice/1.1.2', 'ParkOffice/1.1.2']);
});
