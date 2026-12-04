import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { patchSplitAiRouting } from '../build/split-ai.mjs';

test('문서를 클릭해도 AI 도우미는 고정되고 접힌 도우미를 직접 열면 이동한다', () => {
  const upstream = [
    'class Tabs {',
    '  splitRoleOf(webContentsId) {',
    '    const split = this.split;',
    '    const tab = this.tabs.find((t2) => t2.view.webContents.id === webContentsId);',
    '    if (tab.id === split.aTabId) return split.focus === "a" ? "focus" : "secondary";',
    '    if (tab.id === split.bTabId) return split.focus === "b" ? "focus" : "secondary";',
    '  }',
    '  focusPaneByWebContents(webContentsId) {',
    '    const split = this.split;',
    '    if (!split) return;',
    '    const tab = this.tabs.find((t2) => t2.view?.webContents.id === webContentsId);',
    '    if (!tab) return;',
    '    if (tab.id === split.aTabId) this.focusPane("a");',
    '    else if (tab.id === split.bTabId) this.focusPane("b");',
    '  }',
    '  setSplit(bounded) {',
    '    const next = bounded;',
    '    this.split = bounded;',
    '  }',
    '  focusPane(pane) { if (pane !== this.split.focus) { this.split.focus = pane; this.notifySplitChanged(); } }',
    '  notifySplitChanged() { this.changes++; }',
    '}',
    'function splitShape(state) { return `${state.orientation}|${state.focus}`; }',
    'const bind = (ipc, SPLIT_PANE_CHANNELS, tabManager) => ipc.on(',
    '    SPLIT_PANE_CHANNELS.requestFocus,',
    '    (event) => tabManager?.focusPaneByWebContents(event.sender.id)',
    ');',
    '({ Tabs, bind, splitShape });',
  ].join('\n');
  const { Tabs, bind, splitShape } = vm.runInNewContext(patchSplitAiRouting(upstream));
  const tabs = new Tabs();
  tabs.tabs = [
    { id: 'left', view: { webContents: { id: 1 } } },
    { id: 'right', view: { webContents: { id: 2 } } },
  ];
  tabs.activeId = 'left';
  tabs.changes = 0;
  tabs.setSplit({ aTabId: 'left', bTabId: 'right', focus: 'a', orientation: 'side' });
  assert.equal(tabs.splitRoleOf(1), 'focus');
  tabs.focusPaneByWebContents(2);
  assert.equal(tabs.split.focus, 'b');
  assert.equal(tabs.splitRoleOf(1), 'focus');
  assert.equal(tabs.splitRoleOf(2), 'secondary');

  const before = splitShape(tabs.split);
  let onOpenAi;
  bind({ on: (_, handler) => { onOpenAi = handler; } }, { requestFocus: 'tabs:focus-pane' }, tabs);
  onOpenAi({ sender: { id: 2 } });
  assert.equal(tabs.changes, 2);
  assert.notEqual(splitShape(tabs.split), before);
  assert.equal(tabs.splitRoleOf(2), 'focus');
  tabs.focusPaneByWebContents(1);
  assert.equal(tabs.split.focus, 'a');
  assert.equal(tabs.splitRoleOf(2), 'focus');
});
