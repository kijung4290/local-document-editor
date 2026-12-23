import assert from 'node:assert/strict';
import test from 'node:test';
import { loadVideo, T } from './helpers/load-video.mjs';

const { builtInTemplates, changeKeys, channel, computeDropTarget, dropLoneGroups, effectsOf, fitTemplate, getDropLine, matchesShortcut, withoutEffectKeys } = await loadVideo(`export { matchesShortcut } from '@/actions/use-keyboard-shortcuts-help';
export { channel } from '@/presets/builtin';
export { changeKeys } from '@/presets/channels';
export { effectsOf, withoutEffectKeys } from '@/presets/preset';
export { builtInTemplates } from '@/templates/builtin';
export { dropLoneGroups } from '@/templates/group';
export { fitTemplate } from '@/templates/template';
export { computeDropTarget, getDropLine } from '@/timeline/components/drop-target';`);

test('단축키를 동작 이름, 키 하나, 키 묶음으로 찾는다', () => {
  const split = { description: '자르기', keys: [['Ctrl', 'K'], ['S']] };
  const remove = { description: '지우기', keys: [['Backspace']] };
  for (const query of ['', '자르', 'ctrl', 'CTRL', 'k', 'Ctrl + K', 'ctrl+k', 'ctrl+', 's']) assert.equal(matchesShortcut(split, query), true, query);
  // 'k' 는 Backspace 의 가운데 글자가 아니라 K 키를 뜻합니다. 서로 다른 단축키의 키를 섞어 맞추지도 않습니다.
  for (const [shortcut, query] of [[remove, 'k'], [split, 'ctrl+s'], [split, 'alt'], [split, '붙이기']]) assert.equal(matchesShortcut(shortcut, query), false, query);
});

const layout = (template, canvas) => Object.fromEntries(fitTemplate(template, canvas).items.map(({ element }) => [element.name, element]));
const at = ({ params }) => [params['transform.positionX'], params['transform.positionY']];
const find = (id) => builtInTemplates().find((template) => template.id === id);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} ≠ ${expected}`);

test('템플릿의 띠는 화면 모양이 달라도 끝에 붙어 있고, 띠 위의 글자도 따라간다', () => {
  for (const canvas of [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }, { width: 1920, height: 1080 }, { width: 720, height: 1280 }]) {
    const { 띠: band, '안내 글': text } = layout(find('notice'), canvas);
    const height = band.params['transform.scaleY'] * Math.min(canvas.width, canvas.height);
    near(at(band)[1] - height / 2, -canvas.height / 2);
    near(at(text)[1], at(band)[1]);
    near(band.params['transform.scaleX'] * Math.min(canvas.width, canvas.height), canvas.width);
    // 위에서 내려오는 움직임도 같은 자리에서 끝나야 합니다.
    near(band.animations['transform.positionY'].keys.at(-1).value, at(band)[1]);
  }
});

test('템플릿을 옮겨도 가까이 모인 조각의 간격은 글자 크기와 같은 비율로 남는다', () => {
  const gap = (canvas) => { const { 이름: name, 직책: role } = layout(find('name-tag'), canvas); return at(role)[1] - at(name)[1]; };
  near(gap({ width: 1920, height: 1080 }), 94);
  near(gap({ width: 1080, height: 1920 }), 94);
  near(gap({ width: 720, height: 1280 }), (94 * 720) / 1080);
  // 멀리 떨어진 조각은 저마다 화면에서 같은 비율의 자리에 놓입니다.
  const text = (name, y) => ({ track: 0, element: { type: 'text', name, startTime: 0, duration: T, params: { 'transform.positionX': 0, 'transform.positionY': y } } });
  const { 위: top, 아래: bottom } = layout({ id: 't', name: 't', canvas: { width: 1920, height: 1080 }, items: [text('위', -405), text('아래', 405)] }, { width: 1080, height: 1920 });
  assert.deepEqual([at(top)[1], at(bottom)[1]], [-720, 720]);
});

test('묶음에서 혼자 남은 조각은 이름표를 떼고, 둘 이상이면 그대로 둔다', () => {
  const group = (id) => ({ id, name: '묶음' });
  const tracks = { overlay: [{ id: 'a', elements: [{ id: '1', group: group('g') }, { id: '2', group: group('h') }] }], main: { id: 'm', elements: [{ id: '3', group: group('g') }, { id: '4' }] }, audio: [] };
  const cleaned = dropLoneGroups(tracks);
  assert.deepEqual([...cleaned.overlay[0].elements, ...cleaned.main.elements].map((element) => element.group?.id), ['g', undefined, 'g', undefined]);
  assert.equal(dropLoneGroups(cleaned), cleaned);
});

test('효과 하나짜리 옛 조각도 효과 목록으로 읽고, 효과를 지우면 그 키프레임만 지운다', () => {
  assert.deepEqual(effectsOf({ type: 'effect', effectType: 'code-mono', params: { amount: 1 } }), [{ id: 'layer', type: 'code-mono', params: { amount: 1 }, enabled: true }]);
  const animations = { opacity: channel([[0, 0]]), 'effects.a.params.x': channel([[0, 0]]), 'effects.b.params.x': channel([[0, 0]]) };
  assert.deepEqual(Object.keys(withoutEffectKeys(animations, 'a')), ['opacity', 'effects.b.params.x']);
});

test('손잡이로 돌리거나 키우면 모든 키프레임이 함께 바뀌고, 없는 값은 건드리지 않는다', () => {
  const animations = { 'transform.rotate': channel([[0, 0], [1, 90]]) };
  assert.deepEqual(changeKeys(animations, 'transform.rotate', 1, 30)['transform.rotate'].keys.map((key) => key.value), [30, 120]);
  assert.deepEqual(changeKeys(animations, 'transform.rotate', 2, 0)['transform.rotate'].keys.map((key) => key.value), [0, 180]);
  assert.equal(changeKeys(animations, 'transform.scaleX', 2, 0), animations);
  assert.equal(changeKeys(undefined, 'transform.rotate', 1, 30), undefined);
});

test('효과를 놓을 자리: 펼친 트랙의 높이와 트랙 사이의 틈까지 센다', () => {
  // 높이는 글자·효과 25, 영상 65, 사이 6. 첫 효과 트랙은 키프레임을 한 줄(20) 펼쳤습니다.
  const track = (id, type) => ({ id, type, elements: [] });
  const tracks = { overlay: [track('fx', 'effect'), track('text', 'text'), track('fx2', 'effect')], main: track('main', 'video'), audio: [] };
  const getExtraHeight = (index) => (index === 0 ? 20 : 0);
  const drop = (mouseY) => computeDropTarget({ elementType: 'effect', mouseX: 0, mouseY, tracks, playheadTime: 0, isExternalDrop: false, elementDuration: T, pixelsPerSecond: 50, zoomLevel: 1, getExtraHeight });
  const spot = (mouseY) => { const { trackIndex, isNewTrack } = drop(mouseY); return [trackIndex, isNewTrack]; };
  assert.deepEqual(spot(40), [0, false]); // 펼친 키프레임 줄
  assert.deepEqual(spot(90), [2, false]);
  assert.deepEqual(spot(54), [1, true]); // 글자 트랙의 위쪽 절반
  assert.deepEqual(spot(73), [2, true]); // 아래쪽 절반
  assert.deepEqual(spot(79), [2, true]); // 글자 트랙과 효과 트랙 사이의 틈
  const ordered = [...tracks.overlay, tracks.main];
  assert.deepEqual(getDropLine({ dropTarget: drop(90), tracks: ordered, getExtraHeight }), { top: 82, height: 25 });
  assert.deepEqual(getDropLine({ dropTarget: drop(73), tracks: ordered, getExtraHeight }), { top: 82, height: 2 });
});
