// 한글 편집기의 표에서 선을 클릭해 고르고, 오른쪽 클릭으로 굵기·종류·색을 바로 바꾸게 합니다.
import { DOUBLE_MIN_WIDTH, SIDES, WIDTHS, borderProps, legibleLine } from './table-border.js';

const HIT_PIXELS = 4;
const DRAG_PIXELS = 3;
const TYPES = [[1, '실선'], [2, '긴 점선', '6 3'], [3, '점선', '2 2'], [4, '일점쇄선', '8 3 2 3'], [5, '이점쇄선', '8 3 2 3 2 3'], [8, '이중선'], [0, '선 없음']];
const COLORS = ['#000000', '#7f7f7f', '#c00000', '#ff0000', '#ed7d31', '#ffc000', '#00a651', '#0070c0', '#1f3864', '#7030a0'];
const SCOPES = [['line', '줄 전체'], ['one', '이 칸만'], ['outer', '바깥쪽'], ['all', '표 전체']];

const STYLE = `
.park-line-mark{position:absolute;z-index:9;pointer-events:none;border-radius:3px;background:rgba(38,111,232,.12);box-shadow:0 0 0 1.5px #266fe8}
.park-line-menu{position:fixed;z-index:20000;width:252px;padding:12px;box-sizing:border-box;border:1px solid var(--ui-border,#ccc);border-radius:8px;
background:var(--ui-surface,#fff);color:var(--ui-text,#222);box-shadow:0 6px 24px rgba(0,0,0,.2);font-size:12px;user-select:none}
.park-line-menu h4{margin:10px 0 5px;font-size:11px;font-weight:600;color:var(--ui-text-muted,#666)}
.park-line-menu h4:first-child{margin-top:0}
.park-line-menu .park-row{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.park-line-menu .park-colors{grid-template-columns:repeat(11,1fr);align-items:center}
.park-line-menu button{min-width:0;min-height:26px;padding:2px;border:1px solid var(--ui-border-light,#ddd);border-radius:5px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.park-line-menu button:disabled{opacity:.35;cursor:default}
.park-line-menu button:not(:disabled):hover{background:var(--ui-hover,#eee)}
.park-line-menu button[aria-pressed=true]{border-color:#266fe8;background:var(--ui-selected,#e8f0fe);font-weight:600}
.park-line-menu button:focus-visible{outline:2px solid #266fe8;outline-offset:1px}
.park-line-menu svg{display:block;width:100%;height:12px}
.park-line-menu .park-colors button{min-height:18px;height:18px;padding:0}
.park-line-menu .park-colors button[aria-pressed=true]{outline:2px solid #266fe8;outline-offset:1px}
.park-line-menu input[type=color]{width:100%;height:20px;padding:0;border:0;background:none;cursor:pointer}
.park-line-menu .park-more{width:100%;margin-top:12px}
`;

/** 셀 네 변을 표의 선으로 바꿉니다. 같은 크기의 이웃 셀이 함께 쓰는 선은 하나로 합칩니다. */
export function tableLines(cells) {
  const lines = new Map();
  for (const cell of cells) {
    const { cellIdx, row, col, x, y, w, h } = cell;
    const rows = Math.max(1, cell.rowSpan);
    const cols = Math.max(1, cell.colSpan);
    for (const [side, dir, index, from, span, box] of [
      [0, 'v', col, row, rows, { x, y, w: 0, h }],
      [1, 'v', col + cols, row, rows, { x: x + w, y, w: 0, h }],
      [2, 'h', row, col, cols, { x, y, w, h: 0 }],
      [3, 'h', row + rows, col, cols, { x, y: y + h, w, h: 0 }],
    ]) {
      const key = `${dir}:${index}:${from}:${span}`;
      if (!lines.has(key)) lines.set(key, { key, dir, index, from, span, cellIdx, side, boxes: [] });
      const { boxes } = lines.get(key);
      const drawn = boxes.some((other) => other.pageIndex === cell.pageIndex && Math.abs(other.x - box.x) < 1 && Math.abs(other.y - box.y) < 1);
      if (!drawn) boxes.push({ ...box, pageIndex: cell.pageIndex });
    }
  }
  return [...lines.values()];
}

/** 좌표에서 가장 가까운 선을 찾습니다. 병합된 셀의 긴 선과 겹치면 짧은 선을 고릅니다. */
export function lineAt(lines, x, y, tolerance) {
  let best = null;
  for (const line of lines) {
    for (const box of line.boxes) {
      const distance = Math.hypot(Math.max(box.x - x, 0, x - box.x - box.w), Math.max(box.y - y, 0, y - box.y - box.h));
      if (distance > tolerance) continue;
      const closer = !best || distance < best.distance - 0.5
        || (Math.abs(distance - best.distance) <= 0.5 && line.span < best.line.span);
      if (closer) best = { line, distance };
    }
  }
  return best?.line ?? null;
}

/** 고른 선 하나를 기준으로 줄 전체, 바깥 테두리, 표 전체의 선을 모읍니다. */
export function linesInScope(lines, scope, anchor) {
  if (scope === 'one') return [anchor];
  if (scope === 'line') return lines.filter(({ dir, index }) => dir === anchor.dir && index === anchor.index);
  if (scope === 'all') return lines;
  const last = { h: 0, v: 0 };
  for (const { dir, index } of lines) last[dir] = Math.max(last[dir], index);
  return lines.filter(({ dir, index }) => index === 0 || index === last[dir]);
}

/** 바꾸지 않은 속성은 선마다 원래 값을 지켜 셀별 테두리로 묶습니다. */
export function lineEdits(lines, change, readLine) {
  const cells = new Map();
  for (const { cellIdx, side } of lines) {
    const line = { ...readLine(cellIdx, side), ...change };
    // 없던 선에 굵기나 색을 고르면 실선으로 그립니다.
    if (line.type === 0 && change.type === undefined) line.type = 1;
    if (!cells.has(cellIdx)) cells.set(cellIdx, [null, null, null, null]);
    cells.get(cellIdx)[side] = legibleLine(line);
  }
  return new Map([...cells].map(([index, sides]) => [index, borderProps(sides)]));
}

export function installTableLineMenu({ getInputHandler, getContext, eventBus, CellBorderCommand }) {
  let table = null; // { sec, ppi, ci }
  let anchor = null;
  let selected = new Set();
  let scope = 'line';
  let panel = null;
  let pressed = null;
  let bypass = false;
  const marks = [];

  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);

  const allLines = () => tableLines(getInputHandler().wasm.getTableCellBboxes(table.sec, table.ppi, table.ci));
  const chosenLines = () => allLines().filter(({ key }) => selected.has(key));

  function hit(event) {
    const editor = getInputHandler();
    if (!editor?.container?.contains(event.target) || !getContext().hasDocument || getContext().isFormMode) return null;
    if (editor.imagePlacementMode || editor.textboxPlacementMode || editor.connectorDrawingMode || editor.polygonDrawingMode) return null;
    const point = editor.pagePointFromClientPoint(event.clientX, event.clientY);
    if (!point || point.pageIdx < 0) return null;
    const { pageIdx, pageX, pageY } = point;
    const tolerance = HIT_PIXELS / editor.viewportManager.getZoom();
    try {
      const controls = editor.wasm.getPageControlLayout(pageIdx).controls ?? [];
      let found = null;
      let owner = null;
      for (const control of controls) {
        if (control.type !== 'table') continue;
        if (pageX < control.x - tolerance || pageX > control.x + control.w + tolerance
          || pageY < control.y - tolerance || pageY > control.y + control.h + tolerance) continue;
        // 구역·문단·개체 번호만 가진 것이 본문의 표입니다. 셀이나 글상자 안의 표는 번호가 더 깁니다.
        if (control.stableIndex?.length !== 3) return null;
        const [sec, ppi, ci] = [control.secIdx, control.paraIdx, control.controlIdx];
        // 머리말처럼 번호가 겹치는 다른 표를 고치지 않도록, 이 쪽에 실제로 그려진 셀에서 선을 찾습니다.
        // 클릭할 때마다 하는 일이라, 여러 쪽에 걸친 긴 표도 이 쪽의 셀만 읽습니다.
        const cells = editor.wasm.getTableCellBboxesAtPage(sec, ppi, ci, pageIdx).filter((cell) => cell.pageIndex === pageIdx);
        const line = lineAt(tableLines(cells), pageX, pageY, tolerance);
        if (line) {
          found = line;
          owner = { sec, ppi, ci };
        }
      }
      // 표 안의 표는 셀 번호 체계가 달라 기존 메뉴에 맡깁니다.
      if (found && (editor.wasm.hitTest(pageIdx, pageX, pageY)?.cellPath?.length ?? 0) <= 1) return { table: owner, line: found };
    } catch (error) {
      console.warn('[표 선] 위치를 확인하지 못했습니다.', error);
    }
    return null;
  }

  function clearMarks() {
    for (const mark of marks.splice(0)) mark.remove();
  }

  function clear() {
    closePanel();
    clearMarks();
    table = null;
    anchor = null;
    selected = new Set();
  }

  function draw() {
    clearMarks();
    if (!table) return;
    const editor = getInputHandler();
    const content = editor?.container.querySelector('#scroll-content');
    if (!content) return;
    let lines;
    try {
      lines = chosenLines();
    } catch {
      lines = [];
    }
    // 실행 취소나 줄 삭제로 표나 선이 없어졌으면 선택을 풉니다.
    if (!lines.length) {
      clear();
      return;
    }
    const zoom = editor.viewportManager.getZoom();
    for (const { boxes } of lines) {
      for (const box of boxes) {
        const mark = document.createElement('div');
        mark.className = 'park-line-mark';
        const left = editor.virtualScroll.getPageLeftResolved(box.pageIndex, content.clientWidth) + box.x * zoom;
        const top = editor.virtualScroll.getPageOffset(box.pageIndex) + box.y * zoom;
        Object.assign(mark.style, {
          left: `${left - 4}px`, top: `${top - 4}px`, width: `${box.w * zoom + 8}px`, height: `${box.h * zoom + 8}px`,
        });
        content.appendChild(mark);
        marks.push(mark);
      }
    }
  }

  function sameTable(other) {
    return table && table.sec === other.sec && table.ppi === other.ppi && table.ci === other.ci;
  }

  // 그냥 고르면 같은 줄의 선 전체를, Ctrl을 누르면 한 칸씩 고릅니다.
  function select(found, single) {
    if (single && scope === null && sameTable(found.table)) {
      if (selected.has(found.line.key) && selected.size > 1) selected.delete(found.line.key);
      else selected.add(found.line.key);
    } else {
      table = found.table;
      scope = single ? null : 'line';
      selected = new Set(single ? [found.line.key] : linesInScope(allLines(), 'line', found.line).map(({ key }) => key));
    }
    anchor = found.line;
    draw();
  }

  const readLine = (cellIdx, side) => getInputHandler().wasm
    .getCellProperties(table.sec, table.ppi, table.ci, cellIdx)[SIDES[side]];

  function apply(change) {
    const editor = getInputHandler();
    const edits = lineEdits(chosenLines(), change, readLine);
    const command = new CellBorderCommand(table.sec, table.ppi, table.ci,
      { kind: 'cells', cellIdxes: [...edits.keys()] }, { borderPaintSides: [false, false, false, false] }, editor.getCursorPosition());
    command.parkBorders = edits;
    editor.executeOperation({ kind: 'command', command });
    draw();
    refreshPanel();
  }

  function closePanel() {
    panel?.remove();
    panel = null;
  }

  function button(label, name, value, content) {
    const element = document.createElement('button');
    element.type = 'button';
    element.title = label;
    element.setAttribute('aria-label', label);
    element.dataset[name] = String(value);
    if (content) element.innerHTML = content;
    else element.textContent = label;
    return element;
  }

  function section(title, items, className = '') {
    const heading = document.createElement('h4');
    heading.textContent = title;
    const row = document.createElement('div');
    row.className = `park-row ${className}`;
    row.append(...items);
    panel.append(heading, row);
  }

  function refreshPanel() {
    if (!panel) return;
    const current = chosenLines().map(({ cellIdx, side }) => readLine(cellIdx, side));
    const common = (name) => (current.every((line) => line[name] === current[0]?.[name]) ? current[0]?.[name] : undefined);
    const visible = current.some(({ type }) => type !== 0);
    const press = (name, value) => panel.querySelectorAll(`button[data-${name}]`)
      .forEach((item) => item.setAttribute('aria-pressed', String(item.dataset[name] === String(value))));
    press('scope', scope ?? (selected.size === 1 ? 'one' : ''));
    press('type', common('type'));
    press('width', visible ? common('width') : undefined);
    const double = common('type') === 8;
    panel.querySelectorAll('button[data-width]').forEach((item) => {
      item.disabled = double && Number(item.dataset.width) < DOUBLE_MIN_WIDTH;
      item.title = item.disabled ? '이중선은 1.0mm부터 두 줄로 보입니다.' : `${item.textContent}mm`;
    });
    press('color', visible ? common('color')?.toLowerCase() : undefined);
    panel.querySelector('h4').textContent = `적용할 선 (${selected.size}개 선택)`;
    if (visible && common('color')) panel.querySelector('input').value = common('color');
  }

  function openPanel(event) {
    closePanel();
    getInputHandler().contextMenu?.hide?.();
    const { target, clientX, clientY } = event;
    panel = document.createElement('div');
    panel.className = 'park-line-menu';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '표 테두리 선 고치기');
    section('적용할 선', SCOPES.map(([value, label]) => button(label, 'scope', value)));
    section('굵기 (mm)', WIDTHS.map((width, index) => button(width, 'width', index)));
    section('선 종류', TYPES.map(([type, label, dash]) => button(label, 'type', type, type === 0 ? '없음'
      : `<svg viewBox="0 0 48 12" preserveAspectRatio="none">${(type === 8 ? [4, 8] : [6]).map((y) => `<line x1="3" x2="45" y1="${y}" y2="${y}" stroke="currentColor" stroke-width="1.5"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`).join('')}</svg>`)));
    const custom = document.createElement('input');
    custom.type = 'color';
    custom.title = '다른 색';
    custom.setAttribute('aria-label', '다른 색');
    custom.addEventListener('change', () => apply({ color: custom.value }));
    section('색', [...COLORS.map((color) => {
      const swatch = button(color, 'color', color, ' ');
      swatch.style.background = color;
      return swatch;
    }), custom], 'park-colors');
    const more = button('표 메뉴 더 보기…', 'more', '1');
    more.className = 'park-more';
    panel.append(more);

    // 단추를 눌러도 문서의 입력 위치를 잃지 않게 합니다.
    panel.addEventListener('mousedown', (press) => { if (press.target !== custom) press.preventDefault(); });
    panel.addEventListener('contextmenu', (press) => press.preventDefault());
    panel.addEventListener('click', ({ target: clicked }) => {
      const data = clicked.closest('button')?.dataset;
      if (!data) return;
      if (data.scope) {
        // 한 칸을 고른 뒤에는 Ctrl+클릭으로 이어서 더할 수 있습니다.
        scope = data.scope === 'one' ? null : data.scope;
        selected = new Set(linesInScope(allLines(), data.scope, anchor).map(({ key }) => key));
        draw();
        refreshPanel();
      } else if (data.width) apply({ width: Number(data.width) });
      else if (data.type) apply({ type: Number(data.type) });
      else if (data.color) apply({ color: data.color });
      else if (data.more) {
        clear();
        bypass = true;
        try {
          target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY, button: 2 }));
        } finally {
          bypass = false;
        }
      }
    });
    document.body.appendChild(panel);
    refreshPanel();
    const { width, height } = panel.getBoundingClientRect();
    panel.style.left = `${Math.max(4, Math.min(clientX + 6, innerWidth - width - 4))}px`;
    panel.style.top = `${Math.max(4, Math.min(clientY + 6, innerHeight - height - 4))}px`;
  }

  document.addEventListener('mousedown', (event) => {
    if (panel?.contains(event.target)) return;
    closePanel();
    pressed = null;
    if (event.button !== 0) return;
    const found = hit(event);
    if (!found) {
      if (table && getInputHandler()?.container?.contains(event.target)) clear();
      return;
    }
    const single = event.ctrlKey;
    pressed = { found, single, x: event.clientX, y: event.clientY };
    // 한 칸씩 고르는 동안에는 셀 선택이나 표 크기 조절이 함께 일어나지 않게 합니다.
    if (single) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener('mouseup', (event) => {
    if (!pressed || event.button !== 0) return;
    const { found, single, x, y } = pressed;
    pressed = null;
    // 선을 끌면 기존처럼 줄·칸 크기를 조절합니다.
    if (Math.hypot(event.clientX - x, event.clientY - y) > DRAG_PIXELS) clear();
    else select(found, single);
  }, true);
  document.addEventListener('contextmenu', (event) => {
    if (bypass || panel?.contains(event.target)) return;
    const found = hit(event);
    if (!found) {
      if (table) clear();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!sameTable(found.table) || !selected.has(found.line.key)) select(found, event.ctrlKey);
    else anchor = found.line;
    openPanel(event);
  }, true);
  document.addEventListener('keydown', (event) => {
    if (!table || panel?.contains(event.target) && event.key !== 'Escape') return;
    if (event.key === 'Escape' && panel) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closePanel();
    } else if (!event.ctrlKey && !event.metaKey && !['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) clear();
  }, true);
  window.addEventListener('blur', closePanel);
  window.addEventListener('resize', closePanel);
  eventBus.on('document-swapped', clear);
  eventBus.on('document-changed', () => { if (table) requestAnimationFrame(() => { draw(); refreshPanel(); }); });
  const content = document.getElementById('scroll-content');
  if (content) new ResizeObserver(() => { if (table) draw(); }).observe(content);
}
