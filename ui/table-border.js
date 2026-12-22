// 한글 편집기의 '셀 테두리/배경'과 '표/셀 속성' 대화상자에서 고른 선이 표에 빠짐없이 적용되도록 보완합니다.
// 기반 편집기는 방향 단추를 누르지 않으면 고른 선을 버리고, '바깥쪽'과 '안쪽'을 구분하지 않습니다.
export const SIDES = ['borderLeft', 'borderRight', 'borderTop', 'borderBottom'];
const ALL = [0, 1, 2, 3];
const LINE_TYPES = [0, 1, 2, 3, 4, 5, 6, 8];
export const WIDTHS = ['0.1', '0.12', '0.15', '0.2', '0.25', '0.3', '0.4', '0.5', '0.6', '0.7', '1.0', '1.5', '2.0', '3.0', '4.0', '5.0'];
const DOUBLE_LINE = 8;
export const DOUBLE_MIN_WIDTH = WIDTHS.indexOf('1.0');
const OUTER_PRESET = 1;
const INNER_PRESET = 2;

/** 셀 묶음이 차지한 칸의 좌표를 모읍니다. 병합된 셀은 여러 칸을 차지합니다. */
export function occupiedSlots(cells) {
  const slots = new Set();
  for (const { row, col, rowSpan, colSpan } of cells) {
    for (let r = row; r < row + Math.max(1, rowSpan); r += 1) {
      for (let c = col; c < col + Math.max(1, colSpan); c += 1) slots.add(`${r},${c}`);
    }
  }
  return slots;
}

function isOuterSide(cell, slots, side) {
  const rows = Math.max(1, cell.rowSpan);
  const cols = Math.max(1, cell.colSpan);
  if (side < 2) {
    const col = side === 0 ? cell.col - 1 : cell.col + cols;
    return !Array.from({ length: rows }, (_, index) => `${cell.row + index},${col}`).some((slot) => slots.has(slot));
  }
  const row = side === 2 ? cell.row - 1 : cell.row + rows;
  return !Array.from({ length: cols }, (_, index) => `${row},${cell.col + index}`).some((slot) => slots.has(slot));
}

/** 누른 순서대로 쌓인 테두리 작업을 셀 하나의 네 변(왼쪽, 오른쪽, 위, 아래)으로 계산합니다. */
export function cellSides(operations, cell, slots) {
  const sides = [null, null, null, null];
  for (const { region, dirs, line } of operations) {
    for (const side of dirs) {
      if (region === 'each' || isOuterSide(cell, slots, side) === (region === 'outer')) sides[side] = line;
    }
  }
  return sides;
}

/** 방향 단추 하나는 선택 영역의 그쪽 가장자리만, 전체 단추는 모든 선을 바꿉니다. */
export function directionOperation(direction, line) {
  return direction === 4 ? { region: 'each', dirs: ALL, line } : { region: 'outer', dirs: [direction], line };
}

/** 이중선은 굵기 안에 두 줄을 나눠 그려서, 얇으면 두 줄이 붙어 굵은 한 줄로 보입니다. */
export function legibleLine(line) {
  return line.type === DOUBLE_LINE && line.width < DOUBLE_MIN_WIDTH ? { ...line, width: DOUBLE_MIN_WIDTH } : line;
}

export function borderProps(sides) {
  const props = { borderPaintSides: sides.map(Boolean) };
  sides.forEach((line, side) => { if (line) props[SIDES[side]] = line; });
  return props;
}

function intercept(target, overrides) {
  return new Proxy(target, {
    get(object, key) {
      if (Object.hasOwn(overrides, key)) return overrides[key];
      const value = Reflect.get(object, key, object);
      return typeof value === 'function' ? value.bind(object) : value;
    },
  });
}

function tableCells(wasm, { sec, ppi, ci }) {
  // 여러 쪽에 걸친 표는 제목 줄이 쪽마다 다시 나오므로 셀 번호로 중복을 없앱니다.
  return new Map(wasm.getTableCellBboxes(sec, ppi, ci).map((cell) => [cell.cellIdx, cell]));
}

function currentLine(dialog) {
  return {
    type: dialog.borderSelectedLineType,
    width: Number.parseInt(dialog.borderWidthSelect.value, 10) || 0,
    color: dialog.borderColorInput.value,
  };
}

function selectType(dialog, type) {
  dialog.borderSelectedLineType = type;
  dialog.borderLineTypeGrid.querySelectorAll('.tcp-line-type-item')
    .forEach((item, index) => item.classList.toggle('active', LINE_TYPES[index] === type));
}

/** 선 종류·굵기·색을 바꾸면 onChange를 부르고, 기반 화면에 없던 0.5~5mm 굵기를 더합니다. */
function watchLine(dialog, onChange) {
  const { borderWidthSelect: widths, borderColorInput: color, borderLineTypeGrid: types } = dialog;
  for (let index = widths.options.length; index < WIDTHS.length; index += 1) {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = `${WIDTHS[index]}mm`;
    widths.appendChild(option);
  }
  const keepLegible = () => {
    widths.value = String(legibleLine(currentLine(dialog)).width);
  };
  const changeLook = () => {
    // 테두리가 없던 셀에서 굵기나 색을 고르면 실선을 그리려는 것으로 봅니다.
    if (dialog.borderSelectedLineType === 0 && !dialog.parkTypePicked) selectType(dialog, 1);
    keepLegible();
    onChange();
  };
  types.addEventListener('click', (event) => {
    if (!event.target.closest('.tcp-line-type-item')) return;
    dialog.parkTypePicked = true;
    keepLegible();
    onChange();
  });
  widths.addEventListener('change', changeLook);
  color.addEventListener('input', changeLook);
}

function previewInner(dialog) {
  const svg = dialog.borderPreviewSvg;
  if (!svg || !dialog.parkOperations?.length || dialog.applyMode === 'asOne' || !dialog.parkCoversCells()) return;
  // 미리 보기의 가운데 세로선은 셀의 오른쪽, 가로선은 셀의 아래쪽 변과 같습니다.
  const slots = new Set(['0,0', '0,1', '1,0', '1,1']);
  const first = cellSides(dialog.parkOperations, { row: 0, col: 0, rowSpan: 1, colSpan: 1 }, slots);
  const last = cellSides(dialog.parkOperations, { row: 1, col: 1, rowSpan: 1, colSpan: 1 }, slots);
  const dashes = { 2: '6,3', 3: '2,2', 4: '8,3,2,3', 5: '8,3,2,3,2,3', 6: '12,3' };
  for (const [line, x1, y1, x2, y2] of [[last[0] ?? first[1], 60, 2, 60, 98], [last[2] ?? first[3], 2, 50, 118, 50]]) {
    if (!line?.type) continue;
    const element = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    for (const [name, value] of Object.entries({
      x1, y1, x2, y2, stroke: line.color, 'stroke-width': Math.max(0.5, (line.width + 1) * 0.7),
      ...(dashes[line.type] && { 'stroke-dasharray': dashes[line.type] }),
    })) element.setAttribute(name, String(value));
    svg.appendChild(element);
  }
}

function enhanceCellDialog(Dialog, Command) {
  const proto = Dialog.prototype;
  const { createBody, populateFields, updateBorderPreview, selectedCellIndicesForRange, onConfirm } = proto;
  const { execute } = Command.prototype;
  let pending = null;

  proto.parkCoversCells = function coversCells() {
    const range = this.selectionRange;
    return this.borderScopeRadios?.find((radio) => radio.checked)?.value === 'all'
      || Boolean(range && (range.endRow > range.startRow || range.endCol > range.startCol));
  };

  proto.parkPaint = function paint(operation) {
    // 방향을 직접 고르면 자동으로 네 변에 넣어 둔 선은 거둡니다.
    if (!operation.auto || this.parkOperations.at(-1)?.auto) {
      this.parkOperations = this.parkOperations.filter((item) => !item.auto);
    }
    this.parkOperations.push(operation);
    this.parkRefresh();
  };

  proto.parkRefresh = function refresh() {
    this.borderEdits = [...this.parkInitialEdits];
    this.borderPaintSides = [false, false, false, false];
    for (const { region, dirs, line } of this.parkOperations) {
      if (region === 'inner') continue;
      for (const side of dirs) {
        this.borderEdits[side] = line;
        this.borderPaintSides[side] = true;
      }
    }
    this.updateBorderPreview();
  };

  proto.createBody = function createBodyWithBorders() {
    this.parkOperations = [];
    const body = createBody.call(this);
    watchLine(this, () => {
      const line = currentLine(this);
      const manual = this.parkOperations.filter((item) => !item.auto);
      if (!manual.length) this.parkPaint({ auto: true, region: 'each', dirs: ALL, line });
      else if (this.borderApplyImmediateCheck.checked) {
        this.parkOperations = manual.map((item) => ({ ...item, line }));
        this.parkRefresh();
      }
    });
    const presets = [...this.borderPreviewSvg.closest('.dialog-section').querySelectorAll('.dialog-btn-group button')];
    if (presets.length !== 3) throw new Error('셀 테두리 단추를 확인하지 못했습니다.');
    presets[OUTER_PRESET].parentElement.addEventListener('click', (event) => {
      const index = presets.indexOf(event.target);
      if (index < 0) return;
      event.stopPropagation();
      const region = this.applyMode === 'asOne' ? 'each' : ['each', 'outer', 'inner'][index];
      this.parkPaint({ region, dirs: ALL, line: currentLine(this) });
    }, true);
    const updateInner = () => {
      presets[INNER_PRESET].disabled = this.applyMode === 'asOne' || !this.parkCoversCells();
      if (this.parkInitialEdits) this.updateBorderPreview();
    };
    this.borderScopeRadios.forEach((radio) => radio.addEventListener('change', updateInner));
    updateInner();
    return body;
  };

  proto.populateFields = function populateFieldsWithLine() {
    populateFields.call(this);
    this.parkInitialEdits = [...this.borderEdits];
    const line = this.borderEdits.find(({ type }) => type !== 0) ?? this.borderEdits[0];
    // 이 화면의 선 목록에 없는 종류는 실선으로 시작합니다.
    selectType(this, line.type !== 0 && LINE_TYPES.includes(line.type) ? line.type : 1);
    this.borderWidthSelect.value = String(line.width);
    this.borderColorInput.value = line.color;
  };

  proto.applyBorderDir = function applyBorderDir(direction) {
    this.parkPaint(directionOperation(direction, currentLine(this)));
  };

  // 기반 편집기는 선택 영역을 사각형으로만 보아 Ctrl+클릭으로 뺀 셀까지 바꿉니다.
  proto.selectedCellIndicesForRange = function selectedCells(range) {
    const { sec, ppi, ci } = this.tableCtx;
    const block = this.services?.getInputHandler()?.getSelectedCellBlock?.();
    if (block?.cellIndices.length && !block.cellPath && block.sec === sec && block.ppi === ppi && block.ci === ci) {
      return block.cellIndices;
    }
    return selectedCellIndicesForRange.call(this, range);
  };

  proto.updateBorderPreview = function updatePreview() {
    updateBorderPreview.call(this);
    previewInner(this);
  };

  proto.onConfirm = function confirmBorders() {
    pending = (wasm, target) => {
      if (target.kind !== 'cells' || !this.parkOperations.length) return null;
      const cells = tableCells(wasm, this.tableCtx);
      const picked = target.cellIdxes.map((index) => cells.get(index)).filter(Boolean);
      const slots = occupiedSlots(picked);
      return new Map(picked.map((cell) => [cell.cellIdx, borderProps(cellSides(this.parkOperations, cell, slots))]));
    };
    try {
      return onConfirm.call(this);
    } finally {
      pending = null;
    }
  };

  // 셀마다 바뀌는 변이 다르므로 한 번의 실행 취소 단위 안에서 셀별 테두리를 넣습니다.
  Command.prototype.execute = function executeWithCellBorders(wasm) {
    if (pending) this.parkBorders = pending(wasm, this.target);
    if (!this.parkBorders) return execute.call(this, wasm);
    return execute.call(this, intercept(wasm, {
      setCellProperties: (sec, ppi, ci, index, props) => {
        const rest = { ...props };
        for (const side of SIDES) delete rest[side];
        return wasm.setCellProperties(sec, ppi, ci, index, { ...rest, ...this.parkBorders.get(index) });
      },
    }));
  };
}

function enhanceTableDialog(Dialog) {
  const proto = Dialog.prototype;
  const { createBody, populateBorderFromTarget, onConfirm } = proto;

  proto.parkRefresh = function refresh() {
    this.borderEdits = [...this.parkInitialEdits];
    for (const { dirs, line } of this.parkOperations) for (const side of dirs) this.borderEdits[side] = line;
    this.updateBorderPreview();
  };

  proto.createBody = function createBodyWithBorders() {
    this.parkOperations = [];
    const body = createBody.call(this);
    if (!this.borderWidthSelect) return body;
    watchLine(this, () => {
      const line = currentLine(this);
      const manual = this.parkOperations.filter((item) => !item.auto);
      if (!manual.length) this.parkOperations = [{ auto: true, ...directionOperation(4, line) }];
      else if (this.borderApplyImmediateCheck.checked) this.parkOperations = manual.map((item) => ({ ...item, line }));
      this.parkRefresh();
    });
    return body;
  };

  proto.applyBorderToDirection = function applyDirection(direction) {
    this.parkOperations = [
      ...this.parkOperations.filter((item) => !item.auto), directionOperation(direction, currentLine(this)),
    ];
    this.parkRefresh();
  };

  proto.populateBorderFromTarget = function populateWithInitial() {
    populateBorderFromTarget.call(this);
    this.parkInitialEdits = [...this.borderEdits];
  };

  proto.onConfirm = function confirmTable() {
    if (!this.parkOperations?.length || this.borderTarget !== 'table') return onConfirm.call(this);
    const { wasm, tableCtx } = this;
    this.wasm = intercept(wasm, {
      setTableProperties: (sec, ppi, ci, props) => {
        const next = { ...props };
        for (const name of SIDES) delete next[name];
        const cells = tableCells(wasm, tableCtx);
        const slots = occupiedSlots(cells.values());
        const everyLine = this.parkOperations.some(({ region }) => region === 'each');
        // 표 자체의 선은 셀 간격이 있을 때만 보이고, 엔진은 네 변을 함께 받아 모든 셀에 덮어씁니다.
        // 일부 변만 고쳤을 때는 셀의 원래 선을 되돌려 놓습니다.
        const framed = everyLine || next.cellSpacing > 0;
        const before = framed && !everyLine
          ? [...cells.keys()].map((index) => [index, wasm.getCellOwnProperties(sec, ppi, ci, index)]) : [];
        if (framed) SIDES.forEach((name, side) => { next[name] = this.borderEdits[side]; });
        const result = wasm.setTableProperties(sec, ppi, ci, next);
        wasm.runInBatch(() => {
          for (const [index, own] of before) {
            wasm.setCellProperties(sec, ppi, ci, index, borderProps(SIDES.map((name) => own[name])));
          }
          if (next.cellSpacing > 0 && !everyLine) return;
          for (const [index, cell] of cells) {
            const sides = cellSides(this.parkOperations, cell, slots);
            if (sides.some(Boolean)) wasm.setCellProperties(sec, ppi, ci, index, borderProps(sides));
          }
        });
        return result;
      },
    });
    try {
      return onConfirm.call(this);
    } finally {
      this.wasm = wasm;
    }
  };
}

export function enhanceTableBorders({ CellBorderBgDialog, TableCellPropsDialog, CellBorderCommand }) {
  enhanceCellDialog(CellBorderBgDialog, CellBorderCommand);
  enhanceTableDialog(TableCellPropsDialog);
}
