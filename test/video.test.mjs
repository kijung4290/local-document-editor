import assert from 'node:assert/strict';
import test from 'node:test';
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
  let asked = 0;
  const dialog = { showMessageBox: async () => { asked++; return { response }; } };
  return { calls, asked: () => asked, close: () => requestVideoClose(contents, null, dialog) };
}

test('영상 탭은 저장을 마친 뒤 묻지 않고 닫는다', async () => {
  const tab = closing(['ok']);
  assert.equal(await tab.close(), true);
  assert.equal(tab.asked(), 0);
  assert.match(tab.calls[0], /finish\(false\)/);
});

test('영상을 내보내는 중이면 물어보고, 계속하기를 고르면 닫지 않는다', async () => {
  const keep = closing(['exporting'], 0);
  assert.equal(await keep.close(), false);
  assert.equal(keep.calls.length, 1);

  const stop = closing(['exporting', 'ok'], 1);
  assert.equal(await stop.close(), true);
  assert.match(stop.calls[1], /finish\(true\)/);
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
