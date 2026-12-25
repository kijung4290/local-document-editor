import { cp, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { replaceRequired } from './patch.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));

// 가계도 편집기를 out/genogram 폴더에 만듭니다. 앱은 이 폴더를 genoffice-app://genogram/ 주소로 엽니다.
export async function buildGenogram(out) {
  const target = join(out, 'genogram');
  await mkdir(target, { recursive: true });
  await build({
    entryPoints: [join(project, 'genogram', 'app.js')],
    outfile: join(target, 'app.js'),
    bundle: true,
    format: 'esm',
    target: 'chrome140',
    minify: true,
    legalComments: 'none',
    logLevel: 'warning',
  });
  await Promise.all([
    ...['index.html', 'app.css'].map((name) => cp(join(project, 'genogram', name), join(target, name))),
    cp(join(project, 'ui', 'PretendardVariable.woff2'), join(target, 'PretendardVariable.woff2')),
    cp(join(project, 'ui', 'genogram-preload.cjs'), join(out, 'preload', 'genogram.js')),
  ]);
}

// 이 함수는 문자열로 바뀌어 앱의 메인 프로세스 코드에 들어갑니다. 바깥 변수를 쓰지 않습니다.
export function genogramHost({ electron, fs, path, preload, address, windowOf, onFile, onTitle, openDialog, saveDialog, write, readText, model }) {
  const views = new Map();
  const extension = '.genogram';
  const fileName = (name) => String(name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 80) || '가계도';
  const stampOf = (file) => {
    try {
      return fs.statSync(file).mtimeMs;
    } catch {
      return null;
    }
  };
  const ask = async (contents, options) => {
    const window = windowOf(contents);
    const all = { noLink: true, ...options };
    return (await (window ? electron.dialog.showMessageBox(window, all) : electron.dialog.showMessageBox(all))).response;
  };

  function createView(file) {
    const view = new electron.WebContentsView({
      webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const contents = view.webContents;
    const { id } = contents;
    views.set(id, { contents, path: file ?? null, stamp: null, dirty: false });
    contents.once('destroyed', () => views.delete(id));
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => event.preventDefault());
    void contents.loadURL(address());
    return view;
  }

  async function save(state, { text, name, saveAs }) {
    const { contents } = state;
    let target = saveAs ? null : state.path;
    if (target && state.stamp !== null && ![null, state.stamp].includes(stampOf(target))) {
      const answer = await ask(contents, {
        type: 'warning', message: '이 파일을 연 뒤에 다른 곳에서 내용이 바뀌었습니다.',
        detail: '덮어쓰면 다른 곳에서 바꾼 내용이 사라집니다.',
        buttons: ['다른 이름으로 저장', '덮어쓰기', '취소'], defaultId: 0, cancelId: 2,
      });
      if (answer === 2) return { ok: false };
      if (answer === 0) target = null;
    }
    if (!target) {
      const suggestion = `${fileName(name)}${extension}`;
      const picked = await saveDialog(windowOf(contents), {
        title: '가계도 저장', defaultPath: state.path ?? suggestion, filters: [{ name: '가계도', extensions: ['genogram'] }],
      });
      if (picked.canceled || !picked.filePath) return { ok: false };
      target = path.extname(picked.filePath).toLowerCase() === extension ? picked.filePath : picked.filePath + extension;
      // 확장자를 붙여 만든 이름은 저장 창이 겹치는지 확인하지 않은 이름입니다.
      if (target !== picked.filePath && fs.existsSync(target) && await ask(contents, {
        type: 'warning', message: `${path.basename(target)} 파일이 이미 있습니다. 덮어쓸까요?`,
        buttons: ['덮어쓰지 않기', '덮어쓰기'], defaultId: 0, cancelId: 0,
      }) !== 1) return { ok: false };
    }
    try {
      await write(target, text);
    } catch (error) {
      return { ok: false, error: `저장하지 못했습니다. ${error.message}` };
    }
    Object.assign(state, { path: target, stamp: stampOf(target) });
    onFile(contents, target);
    return { ok: true, name: path.basename(target, extension) };
  }

  async function requestClose(contents) {
    const state = views.get(contents.id);
    if (!state?.dirty || contents.isDestroyed() || contents.isCrashed()) return true;
    const answer = await ask(contents, {
      type: 'question', message: '바꾼 가계도를 저장할까요?', detail: '저장하지 않으면 바꾼 내용이 사라집니다.',
      buttons: ['저장', '저장 안 함', '취소'], defaultId: 0, cancelId: 2,
    });
    if (answer !== 0) return answer === 1;
    return await contents.executeJavaScript('window.genogramTab.run("save")').catch(() => false) === true;
  }

  const actions = {
    load: async (state) => {
      if (!state.path) return null;
      const name = path.basename(state.path, extension);
      try {
        if (fs.statSync(state.path).size > 5e6) return { name, error: '가계도 파일이 너무 큽니다.' };
        const stamp = stampOf(state.path);
        const text = fs.readFileSync(state.path, 'utf8');
        state.stamp = stamp;
        return { name, text };
      } catch (error) {
        return { name, error: error.message };
      }
    },
    save: (state, input) => typeof input?.text === 'string' ? save(state, input) : { ok: false },
    export: async ({ contents }, { name, ext, bytes }) => {
      if (!['png', 'svg'].includes(ext)) return { ok: false };
      const picked = await saveDialog(windowOf(contents), {
        title: '그림으로 저장', defaultPath: `${fileName(name)}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (picked.canceled || !picked.filePath) return { ok: false };
      try {
        await write(picked.filePath, Buffer.from(bytes));
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `저장하지 못했습니다. ${error.message}` };
      }
    },
    copy: (_, value) => {
      if (typeof value === 'string') electron.clipboard.writeText(value);
      else electron.clipboard.writeImage(electron.nativeImage.createFromBuffer(Buffer.from(value)));
      return true;
    },
    attach: async ({ contents }) => {
      const picked = await openDialog(windowOf(contents), {
        title: 'AI에게 보여 줄 문서', properties: ['openFile', 'multiSelections'],
        filters: [{ name: '문서', extensions: ['hwp', 'hwpx', 'docx', 'doc', 'odt', 'pdf', 'xlsx', 'xls', 'csv', 'pptx', 'md', 'txt'] }],
      });
      if (picked.canceled) return [];
      const files = [];
      for (const file of picked.filePaths.slice(0, 5)) {
        const result = await readText(file, 0, 30000);
        files.push(result.ok ? { name: result.name, text: result.text, total: result.totalChars } : { name: path.basename(file), error: result.error });
      }
      return files;
    },
    ai: () => model(),
  };
  for (const [name, action] of Object.entries(actions)) {
    electron.ipcMain.handle(`park:genogram-${name}`, (event, input) => {
      const state = views.get(event.sender.id);
      if (!state || event.senderFrame !== event.sender.mainFrame) throw new Error('가계도 탭에서만 쓸 수 있습니다.');
      return action(state, input);
    });
  }
  electron.ipcMain.on('park:genogram-state', (event, { dirty, title } = {}) => {
    const state = views.get(event.sender.id);
    if (!state) return;
    state.dirty = dirty === true;
    if (!state.path && typeof title === 'string' && title.trim()) onTitle(state.contents, title.trim().slice(0, 80));
  });

  return {
    createView,
    requestClose,
    isDirty: (id) => views.get(id)?.dirty === true,
    renamed: (contents, file) => {
      const state = views.get(contents.id);
      if (!state) return;
      state.path = file;
      contents.send('park:genogram-renamed', path.basename(file, extension));
    },
    run: (contents, action) => void contents.executeJavaScript(`window.genogramTab.run(${JSON.stringify(action)})`).catch(() => {}),
  };
}

export function patchGenogramMain(source) {
  const changes = [
    ["    // the manual shares the shell's own renderer bundle (help mode)\n",
      '    genogram: path$1.join(__dirname, "../genogram"),\n    // the manual shares the shell\'s own renderer bundle (help mode)\n'],
    ['function createHelpView(topic) {', `const genogram = (${genogramHost.toString()})({
  electron: require$$1, fs: node_fs, path: path$1,
  preload: path$1.join(__dirname, "../preload/genogram.js"),
  address: () => rendererUrl(void 0, "genogram"),
  windowOf: (contents) => detachedWindowForWebContents(contents.id) ?? shellWindow,
  onFile: (contents, file) => {
    tabManager?.setTabFileFor(contents.id, file);
    detachedSetFileFor(contents.id, file);
    recordRecentFile(file);
  },
  onTitle: (contents, title) => {
    tabManager?.setTabTitleFor(contents.id, title);
    detachedSetTitleFor(contents.id, title);
  },
  openDialog: (window, options) => showOpenDialogWithMemory(require$$1.dialog, window, options),
  saveDialog: (window, options) => showSaveDialogWithMemory(require$$1.dialog, window, options, defaultSaveDir),
  write: atomicWriteFile,
  readText: readAttachmentPage,
  model: () => {
    if (!aiFeaturesOn()) return { ok: false, off: true };
    const statuses = sharedSubscriptionStatuses();
    const run = resolveAiRun(storedAiSettings$1(), statuses, AI_RUN_TEXTS);
    if (run.ok) return { ok: true, label: [providerLabel(run.provider), run.config.model].filter(Boolean).join(" · ") };
    // 앱을 막 켰을 때는 로그인 상태를 아직 모를 수 있습니다.
    const known = Object.values(statuses);
    return { ok: false, checking: !known.length || known.some(({ state }) => state === "checking") };
  }
});
function createHelpView(topic) {`],
    ['  openDocsTab(openPath, options) {', `  openGenogramTab(openPath) {
    const view = genogram.createView(openPath);
    const id = \`t\${this.nextId++}\`;
    this.shellWindow.contentView.addChildView(view);
    view.setVisible(false);
    this.trackHtmlFullScreen(view);
    this.trackPaneFocus(view);
    this.tabs.push({ id, kind: "genogram", view, title: openPath ? path$1.basename(openPath) : this.untitled("genogram", "가계도"), filePath: openPath });
    this.activateTab(id);
    return id;
  }
  dirtyGenogramTabs() {
    return this.tabs.filter((tab) => tab.kind === "genogram" && tab.view && genogram.isDirty(tab.view.webContents.id)).map((tab) => ({ id: tab.id, webContents: tab.view.webContents }));
  }
  openDocsTab(openPath, options) {`],
    // 저장하지 않은 내용 확인
    ['        return whiteboardIsDirty(wc.id);\n      default:\n        return false;\n    }\n  }\n  openHomeTab() {',
      '        return whiteboardIsDirty(wc.id);\n      case "genogram":\n        return genogram.isDirty(wc.id);\n      default:\n        return false;\n    }\n  }\n  openHomeTab() {'],
    ['    if (!closeGuard && tab.kind === "docs" && tab.view) {',
      '    if (!closeGuard && tab.kind === "genogram" && tab.view) closeGuard = genogram.requestClose;\n    if (!closeGuard && tab.kind === "docs" && tab.view) {'],
    ['    const dirtySlides = manager2.dirtySlidesTabs();\n', '    const dirtySlides = manager2.dirtySlidesTabs();\n    const dirtyGenogram = manager2.dirtyGenogramTabs();\n'],
    ['    if (dirtySheets.length === 0 && dirtyPdf.length === 0 &&', '    if (dirtyGenogram.length === 0 && dirtySheets.length === 0 && dirtyPdf.length === 0 &&'],
    ['          for (const tab of dirtySheets) {\n',
      `          for (const tab of dirtyGenogram) {
            manager2.activateTab(tab.id);
            if (!await genogram.requestClose(tab.webContents)) return true;
          }
          for (const tab of dirtySheets) {\n`],
    // 별도 창
    ['  whiteboard: { width: 1280, height: 880 }\n', '  whiteboard: { width: 1280, height: 880 },\n  genogram: { width: 1360, height: 900 }\n'],
    ['    case "whiteboard":\n      return whiteboardIsDirty(wc.id);\n', '    case "whiteboard":\n      return whiteboardIsDirty(wc.id);\n    case "genogram":\n      return genogram.isDirty(wc.id);\n'],
    ['    case "whiteboard":\n      return requestWhiteboardClose(wc, win2);\n',
      '    case "whiteboard":\n      return requestWhiteboardClose(wc, win2);\n    case "genogram":\n      return genogram.requestClose(wc);\n'],
    // 파일 열기, 복제, 이름 바꾸기, 다시 열기
    ['    case "whiteboard":\n      return createWhiteboardView({ filePath });\n',
      '    case "whiteboard":\n      return createWhiteboardView({ filePath });\n    case "genogram":\n      return genogram.createView(filePath);\n'],
    ['      case "whiteboard":\n        return this.openWhiteboardTab(path2);\n',
      '      case "whiteboard":\n        return this.openWhiteboardTab(path2);\n      case "genogram":\n        return this.openGenogramTab(path2);\n'],
    ['  if (WHITEBOARD_RE.test(path2)) return "whiteboard";\n  return void 0;\n',
      '  if (WHITEBOARD_RE.test(path2)) return "whiteboard";\n  if (/\\.genogram$/i.test(path2)) return "genogram";\n  return void 0;\n'],
    ['  if (HWP_RE.test(filePath)) {\n    recordRecentFile(filePath);\n', `  if (/\\.genogram$/i.test(filePath)) {
    recordRecentFile(filePath);
    const existing = tabManager.findTabOfKindByPath("genogram", filePath);
    if (existing) tabManager.activateTab(existing);
    else tabManager.openGenogramTab(filePath);
    return true;
  }
  if (HWP_RE.test(filePath)) {\n    recordRecentFile(filePath);\n`],
    ['    else if (t2.kind === "pdf") pdfFileRenamed(t2.webContents, oldPath, newPath);\n',
      '    else if (t2.kind === "pdf") pdfFileRenamed(t2.webContents, oldPath, newPath);\n    else if (t2.kind === "genogram") genogram.renamed(t2.webContents, newPath);\n'],
    ['const OPEN_DIALOG_EXTENSIONS = [\n', 'const OPEN_DIALOG_EXTENSIONS = [\n  "genogram",\n'],
    ['        { name: tm("filterHwp"), extensions: ["hwp", "hwpx"] },\n        { name: tm("filterEpub")',
      '        { name: tm("filterHwp"), extensions: ["hwp", "hwpx"] },\n        { name: "가계도", extensions: ["genogram"] },\n        { name: tm("filterEpub")'],
    ['const OPENABLE_DOC_RE = /\\.(docx|', 'const OPENABLE_DOC_RE = /\\.(genogram|docx|'],
    ['const LAUNCHABLE_UNCLAIMED_EXTS = [', 'const LAUNCHABLE_UNCLAIMED_EXTS = ["genogram", '],
    ['const DOCUMENT_KINDS = [\n  "docs",\n', 'const DOCUMENT_KINDS = [\n  "genogram",\n  "docs",\n'],
    // 메뉴와 이름
    ['  const command = action === "saveAs" ? "save-as" : action;\n  switch (tab.kind) {\n',
      '  const command = action === "saveAs" ? "save-as" : action;\n  switch (tab.kind) {\n    case "genogram":\n      genogram.run(contents, command);\n      break;\n'],
    ['  if (!opts.section || items2.length === 0) return items2;',
      `  if (!opts.only) items2.push({
    label: "가계도",
    ...opts.icons ? { icon: menuIcons().genogram } : {},
    click: () => tabManager?.openGenogramTab()
  });
  if (!opts.section || items2.length === 0) return items2;`],
    ['const TAB_MENU_ICON = {\n', 'const TAB_MENU_ICON = {\n  genogram: "genogram",\n'],
    ['const MENU_ICON_PATHS = {\n',
      'const MENU_ICON_PATHS = {\n  genogram: [path$1.join(__dirname, "../renderer/genogram-icon.png"), path$1.join(__dirname, "../renderer/genogram-icon@2x.png")],\n'],
    ['  require$$1.ipcMain.handle(HOME_CHANNELS.newWhiteboard,', `  require$$1.ipcMain.handle("park:open-genogram", (event) => {
    if (event.sender === shellWindow?.webContents) tabManager?.openGenogramTab();
  });
  require$$1.ipcMain.handle(HOME_CHANNELS.newWhiteboard,`],
    ['kind === "help" ? tm("menuUserGuide")', 'kind === "genogram" ? "새 가계도" : kind === "help" ? tm("menuUserGuide")'],
  ];
  return changes.reduce((main, [oldText, newText]) => replaceRequired(main, oldText, newText), source);
}

export function patchGenogramRenderer(source) {
  const anchor = 'whiteboard: /* @__PURE__ */ jsxRuntimeExports.jsx(FileKindIcon, { src: iconWhiteboard }),';
  return replaceRequired(source, anchor, `${anchor}\n  genogram: /* @__PURE__ */ jsxRuntimeExports.jsx(FileKindIcon, { src: "./genogram-icon.svg" }),`);
}
