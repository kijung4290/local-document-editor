import { replaceRequired } from './patch.mjs';

/**
 * 메뉴와 프로그램 정보 창의 '업데이트 확인…'을 이 앱의 업데이트(build/updater.cjs)에 잇습니다.
 * 기반 앱의 업데이트는 꺼 두었으므로, 그대로 두면 누를 때마다 '자동 업데이트에 실패했습니다'만 나옵니다.
 */
export function connectUpdateCheck(source) {
  return replaceRequired(source, 'async function checkForUpdatesNow() {\n',
    'async function checkForUpdatesNow() {\n  if (require$$1.app.emit("park:check-updates")) return;\n');
}
