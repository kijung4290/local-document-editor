import assert from 'node:assert/strict';
import test from 'node:test';
import { loadVideo, T } from './helpers/load-video.mjs';

const { FrameReader, resolveRenderTree, EffectLayerNode, renderTextToContext, getExportFrames, untilAborted, toFileName } = await loadVideo(`export { FrameReader } from '@/services/video-cache/service';
export { resolveRenderTree } from '@/services/renderer/resolve';
export { EffectLayerNode } from '@/services/renderer/nodes/effect-layer-node';
export { renderTextToContext } from '@/services/renderer/nodes/text-node';
export { getExportFrames, untilAborted } from '@/services/renderer/scene-exporter';
export { toFileName } from '@/export';`);

/** 30fps 영상을 흉내 냅니다. 몇 장을 풀었는지, 몇 번 다시 찾았는지 셉니다. */
function fakeVideo({ count = 300, times = (index) => index / 30 } = {}) {
  const calls = { seeks: 0, decoded: 0 };
  const canvases = (start) => {
    calls.seeks++;
    let index = Math.max(0, Array.from({ length: count }, (_, i) => times(i)).findLastIndex((time) => time <= start));
    let open = true;
    return {
      next: async () => {
        if (!open || index >= count) return { value: undefined, done: true };
        calls.decoded++;
        const timestamp = times(index++);
        return { value: { timestamp, duration: 1 / 30, index: index - 1 }, done: false };
      },
      return: async () => { open = false; return { value: undefined, done: true }; },
    };
  };
  return { calls, reader: new FrameReader({ canvases }) };
}

test('장면 시각이 0.1ms 어긋나도 앞으로 읽기만 하고 다시 찾지 않는다', async () => {
  // WebM은 시각을 밀리초로 반올림해 적습니다.
  const { calls, reader } = fakeVideo({ times: (index) => Math.round((index / 30) * 1000) / 1000 });
  for (let index = 0; index < 90; index++) assert.equal((await reader.frameAt(index / 30)).index, index);
  assert.equal(calls.seeks, 1);
  assert.ok(calls.decoded <= 91, `푼 장면 ${calls.decoded}`);
});

test('조금 앞이면 이어 읽고, 멀리 가거나 뒤로 가면 다시 찾는다', async () => {
  const { calls, reader } = fakeVideo();
  assert.equal((await reader.frameAt(0)).index, 0);
  assert.equal((await reader.frameAt(0.5)).index, 15);
  assert.equal(calls.seeks, 1);
  const before = calls.decoded;
  assert.equal((await reader.frameAt(8)).index, 240);
  assert.equal(calls.seeks, 2);
  assert.ok(calls.decoded - before <= 2);
  assert.equal((await reader.frameAt(1)).index, 30);
  assert.equal(calls.seeks, 3);
});

test('영상 끝을 지나면 마지막 장면에 머물고 다시 찾지 않는다', async () => {
  const { calls, reader } = fakeVideo({ count: 30 });
  await reader.frameAt(0.9);
  for (let index = 0; index < 20; index++) assert.equal((await reader.frameAt(0.97 + index / 30)).index, 29);
  assert.equal(calls.seeks, 1);
});

test('첫 장면이 늦게 시작하는 파일도 처음부터 보여 준다', async () => {
  const { calls, reader } = fakeVideo({ times: (index) => 0.2 + index / 30 });
  for (let index = 0; index < 6; index++) assert.equal((await reader.frameAt(index / 30)).index, 0);
  assert.equal((await reader.frameAt(0.24)).index, 1);
  assert.equal(calls.seeks, 1);
});

test('조정 레이어는 끝나는 순간의 장면부터 걸리지 않는다', async () => {
  const node = new EffectLayerNode({ effects: [], timeOffset: T, duration: 2 * T });
  const active = async (time) => {
    await resolveRenderTree({ node, renderer: { width: 1920, height: 1080 }, time });
    return node.resolved !== null;
  };
  assert.deepEqual([await active(T - 1), await active(T), await active(3 * T - 1), await active(3 * T)], [false, true, true, false]);
});

test('글자는 크기를 바꾼 뒤 돌린다', () => {
  const order = [];
  const ctx = new Proxy({}, { get: (_, key) => (key === 'rotate' || key === 'scale' ? () => order.push(key) : () => {}), set: () => true });
  const measuredText = { lines: [], lineMetrics: [], textAlign: 'center' };
  renderTextToContext({ ctx, node: { params: { canvasCenter: { x: 0, y: 0 } }, resolved: { transform: { position: { x: 0, y: 0 }, scaleX: 2, scaleY: 1, rotate: 45 }, measuredText } } });
  // 캔버스는 나중에 부른 변환이 먼저 적용됩니다.
  assert.deepEqual(order, ['rotate', 'scale']);
});

test('한 프레임보다 짧은 영상도 한 장면은 내보낸다', () => {
  const fps = { numerator: 30, denominator: 1 };
  assert.deepEqual(getExportFrames({ duration: 100, fps }), { count: 1, ticksPerFrame: 4000 });
  assert.equal(getExportFrames({ duration: 10 * T, fps }).count, 300);
});

test('취소하면 끝나지 않은 일을 기다리지 않는다', async () => {
  const cancel = new AbortController();
  const waiting = untilAborted(new Promise(() => {}), cancel.signal);
  cancel.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  await assert.rejects(untilAborted(new Promise(() => {}), cancel.signal), { name: 'AbortError' });
  assert.equal(await untilAborted(Promise.resolve(1), new AbortController().signal), 1);
});

test('윈도우 파일 이름에 쓸 수 없는 글자를 바꾼다', () => {
  assert.equal(toFileName('홍보: 1/2 "최종"?', '영상'), '홍보- 1-2 -최종--');
  assert.equal(toFileName('  ', '영상'), '영상');
});
