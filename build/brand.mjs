import { appendFile, cp, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rcedit } from 'rcedit';
import { patchGenogramRenderer } from './genogram.mjs';
import { replaceRequired } from './patch.mjs';
import { patchTabRenderer } from './tabs.mjs';
import { patchVideoRenderer } from './video.mjs';

export const productName = '일잘랩오피스';
// 이름을 바꾸기 전의 앱 이름. 기본 저장 폴더가 문서\<앱 이름>이라 예전 폴더를 찾을 때 씁니다.
const formerName = '박주임 오피스';
export const repository = 'kijung4290/local-document-editor';
// 창이 처음 뜰 때의 배경색. ui/shell.css의 --park-canvas와 같아야 시작할 때 다른 색이 번쩍이지 않습니다.
export const canvasColors = { light: '#eceef2', dark: '#1b1f27' };
const repositoryUrl = `https://github.com/${repository}`;
const credit = `${productName}는 이음오피스 오픈소스를 활용해 만들었습니다.`;
const ui = fileURLToPath(new URL('../ui/', import.meta.url));
export const appIcon = join(ui, 'park-icon.ico');

// 예전 이름의 저장 폴더에 파일이 있으면 계속 그 폴더를 씁니다. 비어 있거나 없으면 새 이름을 씁니다.
export function saveFolder(fs, path, documents, name, former) {
  const previous = path.join(documents, former);
  try {
    if (fs.readdirSync(previous).length) return previous;
  } catch {}
  return path.join(documents, name);
}

export function brandMain(source) {
  const changes = [
    ['shellWindowTitle(tabManager.list(), index$1.productName(currentLang()))', `shellWindowTitle(tabManager.list(), ${JSON.stringify(productName)})`],
    ['title: index$1.productName(currentLang()),', `title: ${JSON.stringify(productName)},`],
    // 창 버튼은 Windows가 그리는 기본 버튼을 쓰고, 바탕색만 탭 막대에 맞춥니다. 1px은 탭 막대 아래 경계선 자리입니다.
    ['return dark ? { color: "#2a2a2a", symbolColor: "#e4e4e4", height } : { color: "#ebebeb", symbolColor: "#454746", height };',
      `return dark ? { color: ${JSON.stringify(canvasColors.dark)}, symbolColor: "#f2f4f8", height: height - 1 } : { color: ${JSON.stringify(canvasColors.light)}, symbolColor: "#191f28", height: height - 1 };`],
    ['...documents2 ? [path$1.join(documents2, index$1.PRODUCT_NAME)] : [],',
      `...documents2 ? [(${saveFolder.toString()})(node_fs, path$1, documents2, index$1.PRODUCT_NAME, ${JSON.stringify(formerName)})] : [],`],
    ['const GITHUB_REPO_SLUG = index$1.PRODUCT_REPO_SLUG;', `const GITHUB_REPO_SLUG = ${JSON.stringify(repository)};`],
    ['const AI_DEFAULT_USER_AGENT = index$1.PRODUCT_NAME;', 'const AI_DEFAULT_USER_AGENT = "ParkOffice";'],
    ['const SHELL_BACKGROUND_LIGHT = "#ffffff";', `const SHELL_BACKGROUND_LIGHT = ${JSON.stringify(canvasColors.light)};`],
    ['const SHELL_BACKGROUND_DARK = "#1e1e1e";', `const SHELL_BACKGROUND_DARK = ${JSON.stringify(canvasColors.dark)};`],
  ];
  return changes.reduce((main, [oldText, newText]) => replaceRequired(main, oldText, newText), source)
    .replaceAll('setAiUserAgent(`${index$1.PRODUCT_NAME}/${require$$1.app.getVersion()}`);',
      () => 'setAiUserAgent(`${AI_DEFAULT_USER_AGENT}/${require$$1.app.getVersion()}`);')
    .replaceAll('  setRescueFetch((url2, init) => require$$1.net.fetch(url2, init));', '')
    .replaceAll('<meta:generator>IeumOffice</meta:generator>', `<meta:generator>${productName}</meta:generator>`);
}

function brandRenderer(source, name) {
  if (name.endsWith('.html')) {
    return source.replace(/(<title>[^<]*|alt="[^"]*)IeumOffice/g, `$1${productName}`);
  }
  return source
    .replaceAll('"IeumOffice"', JSON.stringify(productName))
    .replaceAll('"이음오피스"', JSON.stringify(productName))
    .replaceAll('<meta:generator>IeumOffice</meta:generator>', `<meta:generator>${productName}</meta:generator>`)
    .replaceAll('https://github.com/pblsketch/ieumoffice/releases/latest', `${repositoryUrl}/releases/latest`);
}

async function patchBrandFiles(root, transform, include) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    const file = join(entry.parentPath, entry.name);
    if (!entry.isFile() || !/\.(html|js)$/.test(entry.name) || !include(file, entry.name)) continue;
    const content = await readFile(file, 'utf8');
    const changed = transform(content, entry.name);
    if (content !== changed) await writeFile(file, changed);
  }
}

export async function brandEditorUi(resources) {
  await patchBrandFiles(join(resources, 'modules'), brandRenderer, (file) => /[\\/]renderer[\\/]/.test(file));
}

function brandAbout(script) {
  const headline = 'jsxRuntimeExports.jsx("h3", { className: "set-pane-title", children: t("setSecAbout") })';
  const version = 'value: appVersion ? `${appVersion} · ${t("betaBadge")}` : "—"';
  const repositoryField = 'value: `github.com/${PRODUCT_REPO_SLUG}`';
  const notice = 'jsxRuntimeExports.jsx("div", { className: "set-field-desc", children: t("setBasedOn") })';
  return replaceRequired(replaceRequired(replaceRequired(replaceRequired(script,
    headline, `jsxRuntimeExports.jsx("h3", { className: "set-pane-title", children: ${JSON.stringify(`${productName} 정보`)} })`),
    version, 'value: appVersion || "—"'),
    repositoryField, `value: ${JSON.stringify(`github.com/${repository}`)}`),
    notice, `jsxRuntimeExports.jsx("div", { className: "set-field-desc park-attribution", children: ${JSON.stringify(credit)} })`);
}

export async function addBrandUi(archiveRoot) {
  const renderer = join(archiveRoot, 'out', 'renderer');
  const assets = join(renderer, 'assets');
  const index = join(renderer, 'index.html');
  const names = await readdir(assets);
  const aboutFiles = names.filter((name) => /^SettingsModal-[\w-]+\.js$/.test(name));
  if (aboutFiles.length !== 1) throw new Error('기반 설정 화면을 확인하지 못했습니다.');
  await patchBrandFiles(join(archiveRoot, 'out', 'main', 'chunks'), (content) => content
    .replaceAll('const PRODUCT_NAME = "IeumOffice";', `const PRODUCT_NAME = ${JSON.stringify(productName)};`)
    .replaceAll('ko: "이음오피스"', `ko: ${JSON.stringify(productName)}`), () => true);
  await patchBrandFiles(renderer, (content, file) => {
    const result = brandRenderer(content, file).replace(/genoffice-logo-[\w-]+\.svg/g, 'park-lockup.png');
    return file === aboutFiles[0] ? brandAbout(result) : result;
  }, (file) => file !== index);
  const html = await readFile(index, 'utf8');
  const shellScripts = [...html.matchAll(/<script type="module"[^>]*src="\.\/assets\/([^"]+\.js)"/g)];
  if (shellScripts.length !== 1) throw new Error('기반 탭 화면을 확인하지 못했습니다.');
  const shellScript = join(assets, shellScripts[0][1]);
  await writeFile(shellScript, patchGenogramRenderer(patchVideoRenderer(patchTabRenderer(await readFile(shellScript, 'utf8')))));
  const renamed = replaceRequired(html, '<title>IeumOffice</title>', `<title>${productName}</title>`);
  const branded = replaceRequired(renamed, '</head>', '  <link rel="stylesheet" href="./park-shell.css">\n    <script defer src="./park-shell.js"></script>\n  </head>');
  const preload = await readFile(join(ui, 'preload.cjs'), 'utf8');
  await Promise.all([
    writeFile(index, branded),
    cp(join(ui, 'shell.css'), join(renderer, 'park-shell.css')),
    cp(join(ui, 'shell.js'), join(renderer, 'park-shell.js')),
    cp(join(ui, 'park-icon.png'), join(renderer, 'park-icon.png')),
    cp(join(ui, 'clay-document.svg'), join(renderer, 'clay-document.svg')),
    ...['clay-folder.svg', ...['video', 'genogram'].flatMap((kind) => [`${kind}-icon.svg`, `${kind}-icon.png`, `${kind}-icon@2x.png`])].map((name) => cp(join(ui, name), join(renderer, name))),
    cp(join(ui, 'PretendardVariable.woff2'), join(renderer, 'PretendardVariable.woff2')),
    cp(join(ui, 'Pretendard-OFL.txt'), join(renderer, 'Pretendard-OFL.txt')),
    cp(join(ui, 'park-lockup.png'), join(assets, 'park-lockup.png')),
    ...names.filter((name) => /^app-icon-[\w-]+\.png$/.test(name))
      .map((name) => cp(join(ui, 'park-icon.png'), join(assets, name))),
    cp(join(ui, 'editor.css'), join(archiveRoot, 'park-editor.css')),
    cp(join(ui, 'main.cjs'), join(archiveRoot, 'park-main.cjs')),
    cp(join(ui, 'ai-network.cjs'), join(archiveRoot, 'park-ai-network.cjs')),
    appendFile(join(archiveRoot, 'out', 'preload', 'index.js'), `\n${preload}`),
  ]);
}

export function brandExecutable(executable, version) {
  return rcedit(executable, {
    icon: appIcon,
    'file-version': version,
    'product-version': version,
    'version-string': { FileDescription: productName, ProductName: productName, OriginalFilename: 'LocalDocs.exe' },
  });
}
