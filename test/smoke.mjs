// 일회용 CI 환경에서만 실행합니다. 사용자 프로필에 연결하지 않습니다.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

if (!process.env.GITHUB_ACTIONS || process.platform === 'win32') throw new Error('Linux와 macOS CI 전용입니다.');
// 작은 가상 화면에서 기본 창(1360×900)이 처음부터 최대화되면 복원할 크기가 없습니다.
// 테스트 전용 Mac의 빈 프로필에 화면보다 작은 시작 크기를 명시합니다.
if (process.platform === 'darwin') {
  const profile = join(homedir(), 'Library', 'Application Support', 'LocalDocumentEditor');
  await mkdir(profile, { recursive: true });
  await writeFile(join(profile, 'app-settings.json'), JSON.stringify({
    language: 'ko', onboardingSeen: true,
    windowBounds: { x: 20, y: 60, width: 800, height: 560, maximized: false },
  }), { flag: 'wx' });
}
const executable = process.platform === 'linux' ? 'runtime/LocalDocs/LocalDocs' : 'runtime/LocalDocs.app/Contents/MacOS/IeumOffice';
const child = spawn(executable, ['--remote-debugging-port=9233'], { stdio: 'inherit' });
let client;
async function waitFor(check, label) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null || child.signalCode) throw new Error(`앱 종료 ${child.exitCode} ${child.signalCode}`);
    const result = await check();
    if (result) return result;
    await delay(250);
  }
  throw new Error(`시간 초과 - ${label}`);
}
try {
  const page = await waitFor(async () => {
    const pages = await fetch('http://127.0.0.1:9233/json/list').then((res) => res.json()).catch(() => []);
    return pages.find(({ url }) => url.includes('/out/renderer/index.html'));
  }, '시작 화면');
  client = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { client.onopen = resolve; client.onerror = reject; });
  let id = 0;
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(method)), 10000);
      client.onmessage = ({ data }) => {
        const response = JSON.parse(data);
        if (response.id !== id) return;
        clearTimeout(timer);
        if (response.error) reject(new Error(response.error.message));
        else resolve(response.result);
      };
      client.send(JSON.stringify({ method, params, id: ++id }));
    });
  }
  async function evaluate(expression) {
    const data = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (data.exceptionDetails) throw new Error(data.exceptionDetails.exception?.description);
    return data.result.value;
  }
  const buttons = '[...document.querySelectorAll(".park-window-controls button")]';
  await waitFor(() => evaluate(`${buttons}.length === 3`), '창 버튼');
  assert.deepEqual(await evaluate(`${buttons}.map(b => b.title)`), ['최소화', '최대화', '닫기']);
  assert.ok(await evaluate(`${buttons}.every((b,i) => {
    const {x,y,width,height} = b.getBoundingClientRect();
    return width > 0 && height > 0 && Math.abs(x + width*(3-i) - innerWidth) < 3 &&
      b.contains(document.elementFromPoint(x+width/2,y+height/2));
  })`));
  console.log('시작 화면과 버튼 위치 확인');
  const click = (i) => evaluate(`${buttons}[${i}].click()`);
  await click(1);
  await waitFor(() => evaluate(`${buttons}[1].title === "이전 크기로 복원"`), '최대화');
  await click(1);
  await waitFor(() => evaluate(`${buttons}[1].title === "최대화"`), '복원');
  console.log('최대화와 복원 확인');
  await waitFor(() => evaluate('!document.hidden'), '창 표시');
  await click(0);
  await waitFor(() => evaluate('document.hidden'), '최소화');
  console.log('최소화 확인');
  await evaluate(`setTimeout(() => ${buttons}[2].click(), 100)`);
  await waitFor(() => child.exitCode === 0 || client.readyState === WebSocket.CLOSED, '닫기').catch((error) => {
    if (child.exitCode !== 0) throw error;
  });
  console.log('시작 화면, 버튼 위치, 최대화, 복원, 최소화, 닫기 확인 완료');
} finally {
  client?.close();
  if (child.exitCode === null) child.kill();
}
