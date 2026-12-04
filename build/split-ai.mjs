import { replaceRequired } from './patch.mjs';

export function patchSplitAiRouting(source) {
  const changes = [
    [
      '    if (tab.id === split.aTabId) return split.focus === "a" ? "focus" : "secondary";\n    if (tab.id === split.bTabId) return split.focus === "b" ? "focus" : "secondary";',
      `    // 문서 초점과 AI 도우미를 표시할 쪽은 따로 관리합니다.
    if (tab.id === split.aTabId) return split.aiPanelPane === "a" ? "focus" : "secondary";
    if (tab.id === split.bTabId) return split.aiPanelPane === "b" ? "focus" : "secondary";`,
    ],
    [
      `  focusPaneByWebContents(webContentsId) {
    const split = this.split;
    if (!split) return;
    const tab = this.tabs.find((t2) => t2.view?.webContents.id === webContentsId);
    if (!tab) return;
    if (tab.id === split.aTabId) this.focusPane("a");
    else if (tab.id === split.bTabId) this.focusPane("b");
  }`,
      `  focusPaneByWebContents(webContentsId, moveAiPanel = false) {
    const split = this.split;
    if (!split) return;
    const tab = this.tabs.find((t2) => t2.view?.webContents.id === webContentsId);
    if (!tab) return;
    const pane = tab.id === split.aTabId ? "a" : tab.id === split.bTabId ? "b" : null;
    if (pane === null) return;
    if (moveAiPanel && pane !== split.aiPanelPane) {
      this.split = { ...split, aiPanelPane: pane };
      if (pane === split.focus) this.notifySplitChanged();
    }
    this.focusPane(pane);
  }`,
    ],
    [
      '    SPLIT_PANE_CHANNELS.requestFocus,\n    (event) => tabManager?.focusPaneByWebContents(event.sender.id)',
      '    SPLIT_PANE_CHANNELS.requestFocus,\n    (event) => tabManager?.focusPaneByWebContents(event.sender.id, true)',
    ],
    [
      '    this.split = bounded;',
      `    const previousPane = this.activeId === next.aTabId ? "a" : this.activeId === next.bTabId ? "b" : next.focus;
    this.split = { ...bounded, aiPanelPane: next.aiPanelPane ?? this.split?.aiPanelPane ?? previousPane };`,
    ],
    [
      '${state.orientation}|${state.focus}`;',
      '${state.orientation}|${state.focus}|${state.aiPanelPane}`;',
    ],
  ];
  return changes.reduce((main, [before, after]) => replaceRequired(main, before, after), source);
}

export function patchSplitAi(source) {
  const changes = [
    ['  beginSplit(aTabId, bTabId, orientation, ratio, focus) {',
      '  beginSplit(aTabId, bTabId, orientation, ratio, focus, aiPanelPane) {'],
    ['      { aTabId, bTabId, orientation, ratio: safeRatio, focus },',
      '      { aTabId, bTabId, orientation, ratio: safeRatio, focus, aiPanelPane },'],
    ['      start.ratio,\n      start.focus\n',
      '      start.ratio,\n      start.focus,\n      start.aiPanelPane\n'],
    ['this.split.focus === split.focus;\n    if (same2',
      'this.split.focus === split.focus && this.split.aiPanelPane === split.aiPanelPane;\n    if (same2'],
    [
      '    memory2.focus = record2.focus;\n  }\n  return memory2;',
      `    memory2.focus = record2.focus;
  }
  if (record2.aiPanelPane === "a" || record2.aiPanelPane === "b") memory2.aiPanelPane = record2.aiPanelPane;
  return memory2;`,
    ],
    [
      '    memory2.focus = state.focus;\n  }\n  const writeSetting',
      `    memory2.focus = state.focus;
  }
  if (state.aiPanelPane === "a" || state.aiPanelPane === "b") memory2.aiPanelPane = state.aiPanelPane;
  const writeSetting`,
    ],
    ['        focus: state.focus\n      },\n      { settingsPath: APP_SETTINGS_PATH }',
      '        focus: state.focus,\n        aiPanelPane: state.aiPanelPane\n      },\n      { settingsPath: APP_SETTINGS_PATH }'],
    ['manager2.beginSplit(aTabId2, bTabId2, orientation, ratio, focus);',
      'manager2.beginSplit(aTabId2, bTabId2, orientation, ratio, focus, memory2.aiPanelPane ?? focus);'],
    ['manager2.beginSplit(aTabId, bTabId, orientation, ratio, focus);',
      'manager2.beginSplit(aTabId, bTabId, orientation, ratio, focus, memory2.aiPanelPane ?? focus);'],
    ['{ a, b, orientation: split.orientation, ratio: split.ratio, focus: split.focus },',
      '{ a, b, orientation: split.orientation, ratio: split.ratio, focus: split.focus, aiPanelPane: split.aiPanelPane },'],
    ['const { a, b, orientation, ratio, focus } = raw;', 'const { a, b, orientation, ratio, focus, aiPanelPane } = raw;'],
    ['return { a, b, orientation, ratio: Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio)), focus };',
      'return { a, b, orientation, ratio: Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio)), focus, ...(aiPanelPane === "a" || aiPanelPane === "b" ? { aiPanelPane } : {}) };'],
    ['{ a, b, orientation: s.orientation, ratio: s.ratio, focus: s.focus };',
      '{ a, b, orientation: s.orientation, ratio: s.ratio, focus: s.focus, aiPanelPane: s.aiPanelPane };'],
    ['this.beginSplit(aId, bId, split.orientation, split.ratio, focus);',
      'this.beginSplit(aId, bId, split.orientation, split.ratio, focus, split.aiPanelPane ?? split.focus);'],
    ['manager2.beginSplit(a, b, split.orientation, split.ratio, focus);',
      'manager2.beginSplit(a, b, split.orientation, split.ratio, focus, split.aiPanelPane ?? split.focus);'],
  ];
  return changes.reduce((main, [before, after]) => replaceRequired(main, before, after), patchSplitAiRouting(source));
}
