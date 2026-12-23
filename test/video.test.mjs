import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fonts, namesFor, namesKey } from '../build/fonts.mjs';
import { requestVideoClose } from '../build/video.mjs';
import { parseCode } from '../video/src/code-effects/parse.ts';
import { SAMPLES } from '../video/src/code-effects/samples.ts';
import { floatToFrameRate, getRaisedProjectFpsForImportedMedia } from '../video/src/fps/utils.ts';

function closing(states, response) {
  const calls = [];
  const contents = {
    isDestroyed: () => false,
    isCrashed: () => false,
    executeJavaScript: async (code) => { calls.push(code); return states.shift(); },
  };
  const asked = [];
  const dialog = { showMessageBox: async (_, options) => { asked.push(options); return { response }; } };
  return { calls, asked, contents, dialog, close: () => requestVideoClose(contents, null, dialog) };
}

test('영상 탭은 저장을 마친 뒤 묻지 않고 닫는다', async () => {
  const tab = closing(['ok']);
  assert.equal(await tab.close(), true);
  assert.equal(tab.asked.length, 0);
  assert.match(tab.calls[0], /finish\(false\)/);
});

test('영상을 내보내는 중이면 물어보고, 계속하기를 고르면 닫지 않는다', async () => {
  const keep = closing(['exporting'], 0);
  assert.equal(await keep.close(), false);
  assert.equal(keep.calls.length, 1);

  const stop = closing(['exporting', 'ok'], 1);
  assert.equal(await stop.close(), true);
  assert.match(stop.calls[1], /finish\(true\)/);
  assert.equal(stop.asked.length, 1);
});

test('편집한 내용을 저장하지 못했으면 묻고, 닫지 않기를 기본으로 둔다', async () => {
  const stay = closing(['unsaved'], 0);
  assert.equal(await stay.close(), false);
  const [{ message, buttons, defaultId, cancelId }] = stay.asked;
  assert.match(message, /저장하지 못했습니다/);
  assert.deepEqual([buttons[defaultId], buttons[cancelId], buttons[1]], ['닫지 않기', '닫지 않기', '저장하지 않고 닫기']);
  assert.equal(await closing(['unsaved'], 1).close(), true);

  const afterExport = closing(['exporting', 'unsaved'], 1);
  assert.equal(await afterExport.close(), true);
  assert.equal(afterExport.asked.length, 2, '내보내기를 멈춘 뒤에도 저장하지 못했으면 다시 묻는다');
});

test('영상 탭이 대답하지 않으면 저장하지 못한 것으로 본다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stuck = closing([new Promise(() => {})], 0);
  const closed = stuck.close();
  t.mock.timers.tick(8000);
  assert.equal(await closed, false);
  assert.equal(stuck.asked.length, 1);
});

test('앱에 넣는 닫기 확인은 바깥 변수 없이 돈다', async () => {
  const inApp = new Function(`return ${requestVideoClose.toString()}`)();
  const tab = closing(['unsaved'], 0);
  assert.equal(await inApp(tab.contents, null, tab.dialog), false);
});

test('영상의 어중간한 프레임 수는 가장 가까운 표준 값으로 맞춘다', () => {
  assert.deepEqual(floatToFrameRate(23), { numerator: 24_000, denominator: 1_001 });
  assert.deepEqual(floatToFrameRate(29.7), { numerator: 30_000, denominator: 1_001 });
  assert.deepEqual(floatToFrameRate(60), { numerator: 60, denominator: 1 });
  const raise = (fps) => getRaisedProjectFpsForImportedMedia({
    currentFps: { numerator: 30, denominator: 1 }, importedAssets: [{ type: 'video', fps }],
  });
  assert.equal(raise(30.2), null);
  assert.deepEqual(raise(59.6), { numerator: 60_000, denominator: 1_001 });
});

test('기본 효과와 전환의 코드에서 이름과 설정값을 읽는다', () => {
  const parsed = SAMPLES.map(({ code }) => parseCode(code));
  assert.equal(new Set(parsed.map(({ name }) => name)).size, SAMPLES.length);
  assert.ok(parsed.filter(({ kind }) => kind === 'transition').length >= 9);

  const custom = parseCode('// @name 물들이기\nuniform float amount; // = 0.5 [0, 1] 세기\nvec4 transition(vec2 uv) { return getToColor(uv); }');
  assert.equal(custom.name, '물들이기');
  assert.equal(custom.kind, 'transition');
  const [amount] = custom.params;
  assert.deepEqual([amount.key, amount.label, amount.default, amount.min, amount.max], ['amount', '세기', 0.5, 0, 1]);
});

test('모자이크는 강도와 자리를 설정값으로 받는다', () => {
  const { kind, params } = parseCode(SAMPLES.find(({ type }) => type === 'code-mosaic').code);
  assert.equal(kind, 'effect');
  // 이름이 바뀌면 미리보기에서 상자를 끌어 옮길 수 없습니다(video/src/code-effects/area.ts).
  assert.deepEqual(params.map(({ key }) => key), ['strength', 'areaX', 'areaY', 'areaW', 'areaH', 'oval']);
});

test('글꼴 이름 그림은 지금 글꼴 목록으로 만든 것이다', () => {
  assert.equal(namesFor, namesKey, 'node build/font-names.mjs로 다시 만들어 주세요.');
  const picture = readFileSync(new URL('../video/public/font-names.webp', import.meta.url));
  // 무손실 WebP 머리글: 'VP8L' 뒤 5바이트째부터 14비트씩 너비-1, 높이-1
  const bits = picture.readUInt32LE(picture.indexOf('VP8L') + 9);
  assert.deepEqual([(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1], [576, 72 * fonts.length]);
});
