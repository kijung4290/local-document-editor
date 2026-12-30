import { execFileSync } from 'node:child_process';
import { cp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { addFonts } from './fonts.mjs';
import { replaceRequired } from './patch.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const root = join(project, 'video');
const exists = (path) => stat(path).then(() => true, () => false);

function installPackages() {
  const npm = process.env.npm_execpath;
  const args = ['ci', '--prefix', root, '--no-fund', '--no-audit'];
  if (npm) execFileSync(process.execPath, [npm, ...args], { cwd: root, stdio: 'inherit', windowsHide: true });
  else if (process.platform === 'win32') execFileSync('npm.cmd', args, { cwd: root, stdio: 'inherit', shell: true, windowsHide: true });
  else execFileSync('npm', args, { cwd: root, stdio: 'inherit' });
}

// opencut-wasm은 번들러가 wasm을 모듈로 읽는다고 가정합니다. 앱 안의 파일로 두고 직접 불러옵니다.
const wasmLoader = {
  name: 'opencut-wasm',
  setup(builder) {
    builder.onResolve({ filter: /^opencut-wasm$/ }, () => ({ path: 'opencut-wasm', namespace: 'opencut-wasm' }));
    builder.onLoad({ filter: /.*/, namespace: 'opencut-wasm' }, () => ({
      resolveDir: root,
      contents: `import url from "./node_modules/opencut-wasm/opencut_wasm_bg.wasm";
import * as bg from "./node_modules/opencut-wasm/opencut_wasm_bg.js";
const file = await fetch(new URL(url, import.meta.url));
const { instance } = await WebAssembly.instantiate(await file.arrayBuffer(), { "./opencut_wasm_bg.js": bg });
bg.__wbg_set_wasm(instance.exports);
instance.exports.__wbindgen_start();
export * from "./node_modules/opencut-wasm/opencut_wasm_bg.js";`,
    }));
  },
};

async function licenseText(inputs, fontLicenses) {
  const names = [...new Set(Object.keys(inputs).filter((file) => file.includes('node_modules/')).map((file) => {
    const parts = file.split('node_modules/').pop().split('/');
    return parts.slice(0, parts[0].startsWith('@') ? 2 : 1).join('/');
  }))].sort();
  const sections = [`OpenCut\n\n${await readFile(join(root, 'LICENSE'), 'utf8')}`];
  for (const name of names) {
    const folder = join(root, 'node_modules', name);
    const manifest = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
    const file = (await readdir(folder)).find((entry) => /^licen[cs]e(\.|$)/i.test(entry));
    const source = typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url ?? manifest.homepage ?? '';
    sections.push(`${name} ${manifest.version} (${manifest.license})\n${source}\n\n${file ? await readFile(join(folder, file), 'utf8') : ''}`);
  }
  return [...sections, ...fontLicenses].map((section) => section.trim()).join(`\n\n${'-'.repeat(72)}\n\n`) + '\n';
}

// 편집기를 target 폴더에 만듭니다. 앱은 이 폴더를 genoffice-app://video/ 주소로 엽니다.
export async function buildVideo(folder) {
  // esbuild는 상대 경로를 video 폴더에서, 파일 복사는 현재 폴더에서 찾으므로 미리 맞춥니다.
  const target = resolve(folder);
  if (!await exists(join(root, 'node_modules', '@tailwindcss', 'cli'))) installPackages();
  await mkdir(target, { recursive: true });
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: { app: 'src/main.tsx' },
    outdir: target,
    bundle: true,
    format: 'esm',
    target: 'chrome140',
    jsx: 'automatic',
    minify: true,
    metafile: true,
    plugins: [wasmLoader],
    loader: { '.wasm': 'file' },
    assetNames: '[name]',
    legalComments: 'none',
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: {
      '@': join(root, 'src'),
      'next/navigation': join(root, 'src/shims/navigation.ts'),
      'next/link': join(root, 'src/shims/link.tsx'),
      'next/image': join(root, 'src/shims/image.tsx'),
    },
    logLevel: 'warning',
  });
  const cli = createRequire(pathToFileURL(join(root, 'package.json'))).resolve('@tailwindcss/cli/package.json');
  execFileSync(process.execPath, [join(cli, '..', 'dist', 'index.mjs'),
    '-i', join(root, 'src', 'app', 'globals.css'), '-o', join(target, 'app.css'), '--minify'],
  { cwd: root, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  await cp(join(root, 'public'), target, { recursive: true });
  await cp(join(root, 'index.html'), join(target, 'index.html'));
  await cp(join(project, 'ui', 'PretendardVariable.woff2'), join(target, 'PretendardVariable.woff2'));
  await writeFile(join(target, 'LICENSES.txt'), await licenseText(metafile.inputs, await addFonts(join(target, 'fonts'))));
}

// 아래 세 함수는 문자열로 바뀌어 앱의 메인 프로세스 코드에 들어갑니다. 바깥 변수를 쓰지 않습니다.
export async function requestVideoClose(contents, window, dialog) {
  // 대답이 없으면 저장했는지 알 수 없으므로 저장하지 못한 것으로 보고 묻습니다.
  const finish = (force) => Promise.race([
    contents.executeJavaScript(`window.videoTab?.finish(${force})`),
    new Promise((done) => setTimeout(done, 8000, 'unsaved')),
  ]).catch(() => undefined);
  const ask = async (type, message, detail, buttons) => {
    const { response } = await dialog.showMessageBox(window, { type, message, detail, buttons, defaultId: 0, cancelId: 0, noLink: true });
    return response === 1;
  };
  if (contents.isDestroyed() || contents.isCrashed()) return true;
  let state = await finish(false);
  if (state === 'exporting') {
    if (!await ask('question', '영상을 내보내는 중입니다.',
      '지금 닫으면 내보내기가 중단되고 영상 파일이 만들어지지 않습니다. 편집한 내용은 저장됩니다.', ['계속 내보내기', '중단하고 닫기'])) return false;
    state = await finish(true);
  }
  return state !== 'unsaved' || ask('warning', '편집한 내용을 저장하지 못했습니다.',
    '지금 닫으면 마지막으로 저장한 뒤에 바꾼 내용이 사라집니다. 디스크에 빈 공간이 있는지 확인한 뒤 다시 닫아 보세요.', ['닫지 않기', '저장하지 않고 닫기']);
}

export function patchVideoMain(source) {
  const changes = [
    ['    // the manual shares the shell\'s own renderer bundle (help mode)\n',
      '    video: path$1.join(__dirname, "../video"),\n    // the manual shares the shell\'s own renderer bundle (help mode)\n'],
    ['function createHelpView(topic) {', `const requestVideoClose = (contents, win) => (${requestVideoClose.toString()})(contents, win, require$$1.dialog);
function createVideoView() {
  const view = new require$$1.WebContentsView({
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  view.webContents.on("will-navigate", (event) => event.preventDefault());
  void view.webContents.loadURL(rendererUrl(void 0, "video"));
  return view;
}
function createHelpView(topic) {`],
    // 편집하던 영상은 한곳에 저장되므로 탭을 하나만 둡니다.
    ['  openDocsTab(openPath, options) {', `  openVideoTab() {
    const existing = this.tabs.find((tab) => tab.kind === "video");
    if (existing) {
      this.activateTab(existing.id);
      return existing.id;
    }
    const view = createVideoView();
    const id = \`t\${this.nextId++}\`;
    this.shellWindow.contentView.addChildView(view);
    view.setVisible(false);
    this.trackHtmlFullScreen(view);
    view.webContents.on("page-title-updated", (_event, title) => this.setTabTitleFor(view.webContents.id, title));
    this.tabs.push({ id, kind: "video", view, title: "영상 편집" });
    this.activateTab(id);
    return id;
  }
  videoTabs() {
    return this.tabs.filter((tab) => tab.kind === "video" && tab.view).map((tab) => ({ id: tab.id, webContents: tab.view.webContents }));
  }
  openDocsTab(openPath, options) {`],
    ['return !!tab && (!!tab.view || !!tab.opener) && !tab.present && !this.closingIds.has(id2);',
      'return !!tab && tab.kind !== "video" && (!!tab.view || !!tab.opener) && !tab.present && !this.closingIds.has(id2);'],
    ['if (a.kind === "home" || a.kind === "help" || b.kind === "home" || b.kind === "help") return;',
      'if ([a.kind, b.kind].some((kind) => kind === "home" || kind === "help" || kind === "video")) return;'],
    ['if (tab.kind === "home" || tab.kind === "help" || tab.present === true) return "cover";',
      'if (tab.kind === "home" || tab.kind === "help" || tab.kind === "video" || tab.present === true) return "cover";'],
    ['if (tab.kind === "home" || tab.kind === "help") continue;',
      'if (tab.kind === "home" || tab.kind === "help" || tab.kind === "video") continue;'],
    ['this.tabs.filter((t2) => t2.kind !== "home" && t2.kind !== "help" && !t2.present)',
      'this.tabs.filter((t2) => t2.kind !== "home" && t2.kind !== "help" && t2.kind !== "video" && !t2.present)'],
    ['return doc && doc.kind !== "home" && doc.kind !== "help" ? doc : null;',
      'return doc && doc.kind !== "home" && doc.kind !== "help" && doc.kind !== "video" ? doc : null;'],
    ['    if (!closeGuard && tab.kind === "docs" && tab.view) {',
      '    if (!closeGuard && tab.kind === "video" && tab.view) closeGuard = requestVideoClose;\n    if (!closeGuard && tab.kind === "docs" && tab.view) {'],
    ['    const docsTabs = manager2.docsTabs();\n', '    const docsTabs = manager2.docsTabs();\n    const videoTabs = manager2.videoTabs();\n'],
    ['dirtySlides.length === 0 && docsTabs.length === 0) {', 'dirtySlides.length === 0 && docsTabs.length === 0 && videoTabs.length === 0) {'],
    ['          for (const tab of dirtySheets) {\n',
      '          for (const tab of videoTabs) {\n            if (!await requestVideoClose(tab.webContents, win2)) return true;\n          }\n          for (const tab of dirtySheets) {\n'],
    ['  if (!opts.section || items2.length === 0) return items2;',
      `  if (!opts.only) items2.push({
    label: "영상 편집",
    ...opts.icons ? { icon: menuIcons().video } : {},
    click: () => tabManager?.openVideoTab()
  });
  if (!opts.section || items2.length === 0) return items2;`],
    ['const TAB_MENU_ICON = {\n', 'const TAB_MENU_ICON = {\n  video: "video",\n'],
    ['const MENU_ICON_PATHS = {\n',
      'const MENU_ICON_PATHS = {\n  video: [path$1.join(__dirname, "../renderer/video-icon.png"), path$1.join(__dirname, "../renderer/video-icon@2x.png")],\n'],
    ['  require$$1.ipcMain.handle(HOME_CHANNELS.newWhiteboard,', `  require$$1.ipcMain.handle("park:open-video", (event) => {
    if (event.sender === shellWindow?.webContents) tabManager?.openVideoTab();
  });
  require$$1.ipcMain.handle(HOME_CHANNELS.newWhiteboard,`],
    ['(kind) => kind === "help" ?', '(kind) => kind === "video" ? "영상 편집" : kind === "help" ?'],
  ];
  return changes.reduce((main, [oldText, newText]) => replaceRequired(main, oldText, newText), source);
}

export function patchVideoRenderer(source) {
  const anchor = 'whiteboard: /* @__PURE__ */ jsxRuntimeExports.jsx(FileKindIcon, { src: iconWhiteboard }),';
  return replaceRequired(source, anchor, `${anchor}\n  video: /* @__PURE__ */ jsxRuntimeExports.jsx(FileKindIcon, { src: "./video-icon.svg" }),`);
}
