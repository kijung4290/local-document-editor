import { replaceRequired } from './patch.mjs';

export function splitTabMenu(manager, tab, language, ratio) {
  const isDocument = (item) => item.kind !== 'home' && item.kind !== 'help' && manager.canDetachTab(item.id);
  if (!isDocument(tab)) return [];
  const documents = manager.list().filter((other) => other.id !== tab.id && isDocument(other));
  const names = new Map();
  for (const other of documents) names.set(other.title, (names.get(other.title) ?? 0) + 1);
  return [{
    id: 'compareDocuments',
    label: language === 'ko' ? '이 탭과 한 화면에서 보기' : 'View Together in This Window',
    enabled: documents.length > 0,
    submenu: documents.map((other) => ({
      label: (names.get(other.title) > 1 && other.filePath
        ? `${other.title} (${other.filePath})` : other.title).replaceAll('&', '&&'),
      click: () => {
        if (manager.canDetachTab(tab.id) && manager.canDetachTab(other.id)) {
          manager.beginSplit(tab.id, other.id, 'side', ratio, 'a');
        }
      },
    })),
  }];
}

export function patchTabMain(source) {
  const changes = [
    ['function updateSplitHint(screenX, screenY) {\n  const drag = tornSplitDrag;', 'function updateSplitHint(screenX, screenY, drag = tornSplitDrag) {'],
    ['  const zone = splitDropZone(screenX - bounds.x, screenY - bounds.y, bounds.width, bounds.height);\n  if (!zone) {\n    tornSplitDrop = null;\n    sendSplitHint(null);\n    return;\n  }',
      `  const zone = pointInRect(screenX, screenY, bounds)
    ? splitDropZone(screenX - bounds.x, screenY - bounds.y, bounds.width, bounds.height)
    : null;
  if (!zone) {
    sendSplitHint(null);
    return null;
  }`],
    ['  tornSplitDrop = decideSplitDrop({', '  const intent = decideSplitDrop({'],
    ['    orientation: zone\n  });\n}\nfunction applyTornSplitDrop()', '    orientation: zone\n  });\n  return intent;\n}\nfunction applyTornSplitDrop()'],
    ['      updateSplitHint(x, y);', '      tornSplitDrop = updateSplitHint(x, y);'],
    ['  require$$1.ipcMain.handle(TABS_CHANNELS.tearOff,',
      `  require$$1.ipcMain.on("park:tab-split", (event, id, x, y, drop) => {
    if (event.sender !== shellWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return;
    if (typeof id !== "string") return;
    const drag = tearOffSplitContext(id);
    if (!drag || !Number.isFinite(x) || !Number.isFinite(y)) {
      sendSplitHint(null);
      return;
    }
    const intent = updateSplitHint(x, y, drag);
    if (drop === true) {
      sendSplitHint(null);
      if (intent) tabManager?.splitWith(id, intent);
    }
  });
  require$$1.ipcMain.handle(TABS_CHANNELS.tearOff,`],
    ['    tornSplitDrag = tearOffSplitContext(id2);\n    tornSplitDrop = null;\n    lastSplitHint = null;',
      '    if (isTearingOff()) return false;\n    tornSplitDrag = tearOffSplitContext(id2);\n    tornSplitDrop = null;\n    sendSplitHint(null);'],
    ['    if (tabManager.canDetachTab(id2) && tab.kind !== "help") {\n      const applySplitMenu',
      `    const splitBeside = template.findIndex((item) => item.id === "splitBeside");
    template.splice(splitBeside, 0, ...(${splitTabMenu.toString()})(tabManager, tab, currentLang(), SPLIT_EVEN_RATIO));
    if (tabManager.canDetachTab(id2) && tab.kind !== "help") {
      const applySplitMenu`],
  ];
  return changes.reduce((main, [oldText, newText]) => replaceRequired(main, oldText, newText), source);
}

export function patchTabRenderer(source) {
  const changes = [
    ['function isBeyondBand(y, top, bottom, slack) {',
      `function isOutsideTabWindow(event) {
  return event.clientX < 0 || event.clientX >= window.innerWidth
    || event.clientY < 0 || event.clientY >= window.innerHeight;
}
function isBeyondBand(y, top, bottom, slack) {`],
    ['const finishDrag = (pointerId, commit) => {', 'const finishDrag = (pointerId, commit, event) => {'],
    ['    if (commit && drag.target !== drag.from) {',
      `    const splitDrop = commit && event.clientY > drag.stripBottom + TEAR_OFF_SLACK;
    window.parkOffice.tabSplit(drag.id, splitDrop ? event.screenX : null, splitDrop ? event.screenY : null, true);
    if (commit && !splitDrop && drag.target !== drag.from) {`],
    ['      if (!isBeyondBand(event.clientY, drag.stripTop, drag.stripBottom, 0)) {',
      '      if (!isOutsideTabWindow(event) && !isBeyondBand(event.clientY, drag.stripTop, drag.stripBottom, 0)) {'],
    ['Math.abs(event.clientY - (drag.stripTop + drag.stripBottom) / 2) < 4',
      'Math.abs(event.clientY - drag.startY) < 4'],
    ['    if (isBeyondBand(event.clientY, drag.stripTop, drag.stripBottom, TEAR_OFF_SLACK)) {',
      '    if (isOutsideTabWindow(event)) {\n      setDragVisual(null);'],
    ['    if (drag && !drag.torn && !drag.tearing && !tabs.some((t2) => t2.id === drag.id)) {\n      dragRef.current = null;',
      `    if (drag && !drag.torn && !drag.tearing && !tabs.some((t2) => t2.id === drag.id)) {
      if (drag.splitPreview) window.parkOffice.tabSplit(drag.id, null, null, false);
      dragRef.current = null;`],
    ['    const last = drag.lefts.length - 1;',
      `    if (event.clientY > drag.stripBottom + TEAR_OFF_SLACK) {
      drag.splitPreview = true;
      window.parkOffice.tabSplit(drag.id, event.screenX, event.screenY, false);
      setDragVisual(null);
      return;
    }
    if (drag.splitPreview) {
      drag.splitPreview = false;
      window.parkOffice.tabSplit(drag.id, null, null, false);
    }
    const last = drag.lefts.length - 1;`],
    ['onPointerUp: (event) => finishDrag(event.pointerId, true)', 'onPointerUp: (event) => finishDrag(event.pointerId, true, event)'],
    ['                    startX: event.clientX,', '                    startX: event.clientX,\n                    startY: event.clientY,'],
  ];
  return changes.reduce((renderer, [oldText, newText]) => replaceRequired(renderer, oldText, newText), source);
}
