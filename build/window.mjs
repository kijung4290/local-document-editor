import { replaceRequired } from './patch.mjs';

// Windows에서는 시스템 메뉴와 창 맞춤을 유지하도록 제목 표시줄 전체를 운영체제에 맡깁니다.
export function patchWindow(source) {
  const from = source.indexOf('    // macOS uses vibrancy below,');
  const to = source.indexOf('    webPreferences: {', from);
  if (from < 0 || to < 0 || !source.slice(from, to).includes('titleBarOverlay: tabStripOverlay(')) {
    throw new Error('기본 창의 제목 표시줄 설정을 찾을 수 없습니다.');
  }
  const main = replaceRequired(source, source.slice(from, to), [
    '    backgroundColor: shellWindowBackground(require$$1.nativeTheme.shouldUseDarkColors),',
    '    frame: process.platform === "win32",',
    '    autoHideMenuBar: true,',
    '',
  ].join('\n'));
  return replaceRequired(main,
    '  shellWindow.setTitleBarOverlay(tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale));',
    '  shellWindow.setBackgroundColor(shellWindowBackground(require$$1.nativeTheme.shouldUseDarkColors));');
}
