import assert from 'node:assert/strict';
import test from 'node:test';
import { patchHwpStudio } from '../build/table-border.mjs';
import { cellSides, directionOperation, occupiedSlots } from '../ui/table-border.js';
import { installTableLineMenu, lineAt, lineEdits, linesInScope, tableLines } from '../ui/table-line-menu.js';

const thick = { type: 1, width: 6, color: '#000000' };
const dotted = { type: 3, width: 0, color: '#0055cc' };
const all = [0, 1, 2, 3];
const cell = (row, col, rowSpan = 1, colSpan = 1) => ({ row, col, rowSpan, colSpan });
const grid = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => cell(row, col)));
const range = occupiedSlots(grid);

test('바깥쪽은 선택 영역의 둘레만, 안쪽은 셀 사이의 선만 바꾼다', () => {
  const outer = [{ region: 'outer', dirs: all, line: thick }];
  const inner = [{ region: 'inner', dirs: all, line: dotted }];
  assert.deepEqual(cellSides(outer, cell(0, 0), range), [thick, null, thick, null]);
  assert.deepEqual(cellSides(outer, cell(1, 1), range), [null, null, null, null]);
  assert.deepEqual(cellSides(inner, cell(0, 0), range), [null, dotted, null, dotted]);
  assert.deepEqual(cellSides([...outer, ...inner], cell(2, 2), range), [dotted, thick, dotted, thick]);
});

test('병합 셀은 차지한 칸 전체를 기준으로 둘레를 판단한다', () => {
  assert.deepEqual(cellSides([{ region: 'outer', dirs: all, line: thick }], cell(0, 0, 1, 3), range), [thick, thick, thick, null]);
});

test('아래 단추는 선택한 셀 묶음의 맨 아래 선만 바꾼다', () => {
  const bottom = [directionOperation(3, thick)];
  const changed = (cells) => cells.filter((item) => cellSides(bottom, item, occupiedSlots(cells)).some(Boolean));
  assert.deepEqual(changed(grid), grid.slice(6));
  assert.deepEqual(changed([cell(1, 1)]), [cell(1, 1)]);
  assert.deepEqual(cellSides(bottom, cell(2, 0), range), [null, null, null, thick]);
  assert.deepEqual(cellSides([directionOperation(4, thick)], cell(1, 1), range), [thick, thick, thick, thick]);
});

test('선택에서 뺀 셀이 있으면 남은 셀의 가장자리를 따른다', () => {
  const cells = grid.filter(({ row, col }) => !(row === 2 && col === 1));
  assert.deepEqual(cellSides([directionOperation(3, thick)], cell(1, 1), occupiedSlots(cells)), [null, null, null, thick]);
});

test('나중에 누른 테두리가 먼저 누른 테두리를 덮고 누르지 않은 변은 그대로 둔다', () => {
  const operations = [{ region: 'each', dirs: [0, 2], line: thick }, { region: 'each', dirs: [2], line: dotted }];
  assert.deepEqual(cellSides(operations, cell(1, 1), range), [thick, null, dotted, null]);
});

test('한글 편집기의 연결 지점이 달라지면 빌드를 멈춘다', () => {
  const studio = 'class DF{constructor(e){}}class kl extends J{constructor(e){}}class up extends J{constructor(e){}run(){command:new DF(1)}}'
    + 'nt.registerAll(jL(Yn(),{CellBorderBgDialog:up,TableCellPropsDialog:kl}));const jC={eventBus:U,wasm:M,documentState:at,getContext:$C,getInputHandler:()=>G,};';
  const patched = patchHwpStudio(studio);
  assert.match(patched, /^import\{enhanceTableBorders as parkTableBorders\}from"\.\/park\/table-border\.js";/);
  assert.match(patched, /parkTableBorders\(\{[^}]+CellBorderCommand:DF\}\);parkTableLines\([^;]+;nt\.registerAll\(jL/);
  assert.throws(() => patchHwpStudio(studio.replace('class DF{', 'class DG{')), /표 테두리/);
});

const boxes = grid.map((item, cellIdx) => ({ ...item, cellIdx, pageIndex: 0, x: item.col * 100, y: item.row * 20, w: 100, h: 20 }));

test('이웃 셀이 함께 쓰는 선은 하나로 고르고 줄·바깥·전체로 넓힌다', () => {
  const lines = tableLines(boxes);
  assert.equal(lines.length, 24);
  const bottom = lineAt(lines, 150, 41, 4);
  assert.deepEqual([bottom.dir, bottom.index, bottom.from], ['h', 2, 1]);
  assert.equal(lineAt(lines, 150, 30, 4), null);
  assert.equal(linesInScope(lines, 'one', bottom).length, 1);
  assert.equal(linesInScope(lines, 'line', bottom).length, 3);
  assert.equal(linesInScope(lines, 'outer', bottom).length, 12);
  assert.equal(linesInScope(lines, 'all', bottom).length, 24);
});

test('병합 셀과 맞닿은 선은 클릭한 칸의 짧은 선을 고른다', () => {
  const merged = [{ ...boxes[0], colSpan: 3, w: 300 }, ...boxes.slice(3)];
  assert.equal(lineAt(tableLines(merged), 150, 20, 4).span, 1);
});

test('굵기만 바꾸면 종류와 색을 지키고 없던 선은 실선으로 그린다', () => {
  const [line] = tableLines(boxes);
  const edit = (own, change) => lineEdits([line], change, () => own).get(line.cellIdx);
  assert.deepEqual(edit(dotted, { width: 9 }), { borderPaintSides: [true, false, false, false], borderLeft: { ...dotted, width: 9 } });
  assert.equal(edit({ ...thick, type: 0 }, { width: 9 }).borderLeft.type, 1);
  assert.equal(edit(thick, { type: 0 }).borderLeft.type, 0);
  assert.equal(edit({ ...thick, width: 1 }, { type: 8 }).borderLeft.width, 10, '이중선은 두 줄로 보이는 굵기로 올린다');
  assert.equal(edit({ ...thick, width: 12 }, { type: 8 }).borderLeft.width, 12);
});

test('선을 눌렀을 때만 자세히 계산하고, 표 안의 표는 기존 메뉴에 맡긴다', (t) => {
  const listeners = {};
  const nothing = () => {};
  globalThis.document = { createElement: () => ({}), head: { appendChild: nothing }, getElementById: () => null, addEventListener: (type, listener) => { listeners[type] = listener; } };
  globalThis.window = { addEventListener: nothing };
  t.after(() => { delete globalThis.document; delete globalThis.window; });

  let calls;
  let cellPath = [{}];
  const table = { type: 'table', x: 0, y: 0, w: 300, h: 60, stableIndex: [0, 0, 0], secIdx: 0, paraIdx: 0, controlIdx: 0 };
  const answers = {
    getPageControlLayout: () => ({ controls: [table] }),
    getTableCellBboxesAtPage: () => boxes,
    hitTest: () => ({ cellPath }),
  };
  const wasm = Object.fromEntries(Object.entries(answers).map(([name, answer]) => [name, () => { calls.push(name); return answer(); }]));
  const editor = {
    wasm, container: { contains: () => true }, viewportManager: { getZoom: () => 1 },
    pagePointFromClientPoint: (pageX, pageY) => ({ pageIdx: 0, pageX, pageY }),
  };
  installTableLineMenu({ getInputHandler: () => editor, getContext: () => ({ hasDocument: true }), eventBus: { on: nothing } });
  // Ctrl을 누른 채 선을 고르면 기존 동작을 막으므로, 막았는지로 선을 찾았는지 압니다.
  const press = (clientX, clientY) => {
    calls = [];
    let found = false;
    listeners.mousedown({ button: 0, ctrlKey: true, clientX, clientY, preventDefault: () => { found = true; }, stopImmediatePropagation: nothing });
    return [found, ...calls];
  };
  assert.deepEqual(press(500, 500), [false, 'getPageControlLayout']);
  assert.deepEqual(press(150, 30), [false, 'getPageControlLayout', 'getTableCellBboxesAtPage']);
  assert.deepEqual(press(150, 40), [true, 'getPageControlLayout', 'getTableCellBboxesAtPage', 'hitTest']);
  cellPath = [{}, {}];
  assert.equal(press(150, 40)[0], false);
});
