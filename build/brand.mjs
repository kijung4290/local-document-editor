import { appendFile, cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rcedit } from 'rcedit';

export const productName = '박주임오피스';
const ui = fileURLToPath(new URL('../ui/', import.meta.url));
export const appIcon = join(ui, 'park-icon.ico');

function replaceRequired(source, oldText, newText) {
  if (source.split(oldText).length !== 2) throw new Error(`기반 화면에서 변경 지점을 확인하지 못했습니다. ${oldText}`);
  return source.replace(oldText, newText);
}

export function brandMain(source) {
  const changes = [
    ['shellWindowTitle(tabManager.list(), index$1.productName(currentLang()))', `shellWindowTitle(tabManager.list(), ${JSON.stringify(productName)})`],
    ['title: index$1.productName(currentLang()),', `title: ${JSON.stringify(productName)},`],
    ['titleBarOverlay: tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale),', 'frame: false,'],
    ['shellWindow.setTitleBarOverlay(tabStripOverlay(require$$1.nativeTheme.shouldUseDarkColors, currentUiScale));', ''],
  ];
  return changes.reduce((main, [oldText, newText]) => replaceRequired(main, oldText, newText), source);
}

export async function addBrandUi(archiveRoot) {
  const renderer = join(archiveRoot, 'out', 'renderer');
  const index = join(renderer, 'index.html');
  const html = await readFile(index, 'utf8');
  const renamed = replaceRequired(html, '<title>IeumOffice</title>', `<title>${productName}</title>`);
  const branded = replaceRequired(renamed, '</head>', '  <link rel="stylesheet" href="./park-shell.css">\n    <script defer src="./park-shell.js"></script>\n  </head>');
  const preload = await readFile(join(ui, 'preload.cjs'), 'utf8');
  await Promise.all([
    writeFile(index, branded),
    cp(join(ui, 'shell.css'), join(renderer, 'park-shell.css')),
    cp(join(ui, 'shell.js'), join(renderer, 'park-shell.js')),
    cp(join(ui, 'park-icon.png'), join(renderer, 'park-icon.png')),
    cp(join(ui, 'editor.css'), join(archiveRoot, 'park-editor.css')),
    cp(join(ui, 'main.cjs'), join(archiveRoot, 'park-main.cjs')),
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
