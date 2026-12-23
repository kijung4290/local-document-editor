import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// 영상 편집기의 패키지를 설치하지 않아도 돌도록, 바깥 패키지는 무엇이든 받아 주는 빈 모듈로 바꿉니다.
const root = fileURLToPath(new URL('../video/', import.meta.url));
const T = 120_000;
const empty = `const any = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'prototype' ? {} : any), apply: () => any, construct: () => ({}) });
// esbuild는 모듈의 프로토타입을 이어받으므로, 이름을 미리 몰라도 무엇이든 꺼내집니다.
module.exports = Object.create(new Proxy({ TICKS_PER_SECOND: () => ${T} }, { get: (own, key) => own[key] ?? (key === '__esModule' ? undefined : any) }));`;
const { outputFiles } = await build({
  absWorkingDir: root,
  stdin: {
    contents: `export { buildPresetPatch, capturePreset, duplicateEffect, isPreset, resetEffect } from '@/presets/preset';
export { channel } from '@/presets/builtin';
export { fitTemplate, isTemplate } from '@/templates/template';
export { createGroupRenamer } from '@/templates/group';
export { runMigrations, CURRENT_VERSION } from '@/actions/keybindings/migrations';
export { getPresetShortcuts, SHORTCUT_PRESETS } from '@/actions/presets';
export { ACTIONS } from '@/actions/definitions';
export { v7ToV8 } from '@/actions/keybindings/migrations/v7-to-v8';`,
    resolveDir: root,
  },
  bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', jsx: 'automatic',
  alias: { '@': `${root}src` },
  plugins: [{
    name: 'empty-packages',
    setup(builder) {
      builder.onResolve({ filter: /^[@a-z]/ }, ({ path }) => (path.startsWith('@/') ? null : { path, namespace: 'empty' }));
      builder.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: empty, loader: 'js' }));
    },
  }],
});
const loaded = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(loaded, loaded.exports, createRequire(import.meta.url));
const { buildPresetPatch, capturePreset, channel, createGroupRenamer, duplicateEffect, fitTemplate, isPreset, isTemplate, resetEffect, v7ToV8, runMigrations, getPresetShortcuts, SHORTCUT_PRESETS, ACTIONS } = loaded.exports;

const canvas = { width: 1920, height: 1080 };
const clip = (seconds, more) => ({ id: 'clip', type: 'video', name: '클립', startTime: 0, duration: seconds * T, trimStart: 0, trimEnd: 0, params: { 'transform.positionX': 300, 'transform.scaleX': 0.5, opacity: 0.8 }, ...more });
const points = (data) => data.keys.map(({ time, value }) => [Math.round((time / T) * 1000) / 1000, Math.round(value * 1000) / 1000]);
const preset = (anchor, length, animations, effects = []) => ({ id: 'p', name: 'p', anchor, length: length * T, canvas, effects, animations });

test('나타나는 프리셋은 클립이 놓인 자리와 크기를 기준으로 움직인다', () => {
  const { animations } = buildPresetPatch({ element: clip(5), canvas, preset: preset('start', 1, { 'transform.positionX': channel([[0, -400], [1, 0]]), 'transform.scaleX': channel([[0, 2], [1, 1]]), opacity: channel([[0, 0], [1, 1]]) }) });
  assert.deepEqual(points(animations['transform.positionX']), [[0, -100], [1, 300]]);
  assert.deepEqual(points(animations['transform.scaleX']), [[0, 1], [1, 0.5]]);
  assert.deepEqual(points(animations.opacity), [[0, 0], [1, 0.8]]);
});

test('사라지는 프리셋은 클립 끝에 붙고, 나타나는 프리셋과 함께 쓸 수 있다', () => {
  const first = buildPresetPatch({ element: clip(5), canvas, preset: preset('start', 0.5, { opacity: channel([[0, 0], [0.5, 1]]) }) });
  const { animations } = buildPresetPatch({ element: clip(5, first), canvas, preset: preset('end', 1, { opacity: channel([[0, 1], [1, 0]]) }) });
  assert.deepEqual(points(animations.opacity), [[0, 0], [0.5, 0.8], [4, 0.8], [5, 0]]);
});

test('클립이 움직임보다 짧으면 줄이고, 비율 프리셋은 늘 클립 길이에 맞춘다', () => {
  const at = (anchor, seconds) => points(buildPresetPatch({ element: clip(seconds), canvas, preset: preset(anchor, 2, { opacity: channel([[0, 0], [2, 1]]) }) }).animations.opacity).map(([time]) => time);
  assert.deepEqual(at('start', 1), [0, 1]);
  assert.deepEqual(at('end', 1), [0, 1]);
  assert.deepEqual(at('start', 9), [0, 2]);
  assert.deepEqual(at('scale', 9), [0, 9]);
});

test('같은 프리셋을 두 번 넣어도 효과마다 키프레임이 따로 이어진다', () => {
  const source = clip(4, { effects: [{ id: 'a', type: 'code-color', params: { exposure: 0 }, enabled: true }], animations: { 'effects.a.params.exposure': channel([[0, 0], [1, 1]]) } });
  const saved = capturePreset({ element: source, canvas, name: '밝아지기', effectIds: ['a'], withMotion: false, anchor: 'start' });
  assert.equal(isPreset(JSON.parse(JSON.stringify(saved))), true);
  const once = buildPresetPatch({ element: clip(4), canvas, preset: saved });
  const twice = buildPresetPatch({ element: clip(4, once), canvas, preset: saved });
  assert.equal(new Set(twice.effects.map(({ id }) => id)).size, 2);
  assert.deepEqual(Object.keys(twice.animations).sort(), twice.effects.map(({ id }) => `effects.${id}.params.exposure`).sort());
});

test('효과를 복제하면 키프레임도 따라가고, 처음 값으로 돌리면 그 효과의 키프레임만 지운다', () => {
  const source = clip(4, { effects: [{ id: 'a', type: 'code-color', params: {}, enabled: true }], animations: { 'effects.a.params.exposure': channel([[0, 0], [1, 1]]), opacity: channel([[0, 0], [1, 1]]) } });
  const copied = duplicateEffect(source, 'a');
  assert.equal(copied.effects.length, 2);
  assert.ok(copied.animations[`effects.${copied.effects[1].id}.params.exposure`]);
  assert.deepEqual(Object.keys(resetEffect(source, 'a').animations), ['opacity']);
});

test('조정 레이어에는 효과만 쌓고 위치 움직임은 넣지 않는다', () => {
  const layer = { ...clip(5), type: 'effect', effectType: 'code-mono', params: { amount: 1 } };
  const patch = buildPresetPatch({ element: layer, canvas, preset: preset('start', 1, { opacity: channel([[0, 0], [1, 1]]) }, [{ id: 'a', type: 'code-color', params: {}, enabled: true }]) });
  assert.equal(patch.effectType, 'adjustment');
  assert.deepEqual(patch.effects.map(({ type }) => type), ['code-mono', 'code-color']);
  assert.equal(patch.effects[0].id, 'layer');
  assert.equal(patch.animations.opacity, undefined);
});

test('템플릿을 세로 화면에 넣으면 바탕은 꽉 차고 글자는 짧은 변에 맞춘다', () => {
  const template = { id: 't', name: 't', canvas, items: [
    { track: 0, element: { ...clip(5), type: 'text', params: { content: '글', fontSize: 6, 'transform.positionX': -480, 'transform.positionY': 270 } } },
    { track: 1, element: { ...clip(5), type: 'graphic', params: { 'transform.scaleX': 1920 / 1080, 'transform.scaleY': 1 } } },
  ] };
  assert.equal(isTemplate(template), true);
  assert.equal(isTemplate({ ...template, items: [{ track: 0, element: clip(5) }] }), false);
  const [text, back] = fitTemplate(template, { width: 1080, height: 1920 }).items.map(({ element }) => element.params);
  assert.deepEqual([text['transform.positionX'], text['transform.positionY']], [-270, 480]);
  // 글자는 (크기 × 화면 높이) 로 그려지므로 픽셀 크기는 그대로입니다.
  assert.ok(Math.abs(text.fontSize * 1920 - 6 * 1080) < 1e-6);
  assert.ok(Math.abs(back['transform.scaleX'] * 1080 - 1080) < 1e-6);
  assert.ok(Math.abs(back['transform.scaleY'] * 1080 - 1920) < 1e-6);
});

test('복제한 조각들은 서로는 같고 원래와는 다른 묶음이 된다', () => {
  const rename = createGroupRenamer();
  const [a, b, alone] = [{ group: { id: 'g', name: '묶음' } }, { group: { id: 'g', name: '묶음' } }, {}].map(rename);
  assert.equal(a.group.id, b.group.id);
  assert.notEqual(a.group.id, 'g');
  assert.equal(alone.group, undefined);
});

test('새 단축키를 더하되 이미 바꿔 둔 글쇠는 지키고 그대로 둔다', () => {
  const { keybindings } = v7ToV8({ state: { isCustomized: true, keybindings: { 'ctrl+g': 'split', s: 'split' } } });
  assert.deepEqual(keybindings, { 'ctrl+alt+v': 'paste-attributes', 'ctrl+g': 'split', 'ctrl+shift+g': 'ungroup-selected', s: 'split' });
});

test('단축키 묶음마다 주요 키가 맞고, 한 키를 두 동작에 쓰지 않는다', () => {
  const at = (preset, key) => getPresetShortcuts(preset).get(key);
  assert.deepEqual(['s', 'ctrl+k', 'ctrl+b'].map((key) => at('default', key)), ['split', undefined, undefined]);
  assert.deepEqual(['ctrl+k', 's', 'ctrl+m', 'ctrl+d', 'shift+e', '='].map((key) => at('premiere', key)), ['split', 'toggle-snapping', 'open-export', 'add-transition', 'toggle-elements-visibility-selected', 'timeline-zoom-in']);
  assert.deepEqual(['ctrl+b', 'n', 'ctrl+e', 'v', 'ctrl+shift+v', 'shift+z'].map((key) => at('capcut', key)), ['split', 'toggle-snapping', 'open-export', 'toggle-elements-visibility-selected', 'paste-attributes', 'timeline-zoom-fit']);
  for (const [preset, { shortcuts }] of Object.entries(SHORTCUT_PRESETS)) {
    const keys = shortcuts.flatMap(([, list]) => list);
    assert.equal(new Set(keys).size, keys.length, preset);
    for (const action of getPresetShortcuts(preset).values()) assert.ok(action in ACTIONS, action);
    // 묶음을 바꿔도 기본으로 쓰던 동작에 키가 남아 있어야 합니다.
    for (const action of ['undo', 'redo', 'copy-selected', 'paste-copied', 'cut-selected', 'select-all', 'group-selected', 'import-media']) assert.ok([...getPresetShortcuts(preset).values()].includes(action), `${preset} ${action}`);
  }
});

test('예전 단축키 설정을 이어받아 새 동작을 더하고, 바꿔 둔 키는 지킨다', () => {
  const { keybindings } = runMigrations({ fromVersion: 7, state: { isCustomized: true, keybindings: { 'ctrl+e': 'toggle-bookmark', up: 'split' } } });
  assert.deepEqual([keybindings['ctrl+e'], keybindings.up, keybindings.down, keybindings['ctrl+g']], ['toggle-bookmark', 'split', 'next-edit', 'group-selected']);
});
