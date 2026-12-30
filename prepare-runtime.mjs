import asar from '@electron/asar';
import { build } from 'esbuild';
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addBrandUi, brandEditorUi, brandExecutable, brandMain, productName } from './build/brand.mjs';
import { buildGenogram, patchGenogramMain } from './build/genogram.mjs';
import { addMentionPanels, patchOpenTabsMain } from './build/open-tabs.mjs';
import { patchSplitAi } from './build/split-ai.mjs';
import { addTableBorders } from './build/table-border.mjs';
import { patchTabMain } from './build/tabs.mjs';
import { patchTextEncoding } from './build/text-encoding.mjs';
import { connectUpdateCheck } from './build/update-menu.mjs';
import { buildVideo, patchVideoMain } from './build/video.mjs';
import { patchWindow } from './build/window.mjs';

const project = fileURLToPath(new URL('.', import.meta.url));
const projectManifest = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
const runtime = join(project, 'runtime');
const tempDir = join(project, 'tmp');
export const supportedVersion = '0.13.4';

export async function prepare(source, { output = runtime, version, repository } = {}) {
  const resourceDir = process.platform === 'darwin' ? join('Contents', 'Resources') : 'resources';
  const archive = join(source, resourceDir, 'app.asar');
  const manifest = JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'));
  if (manifest.name !== 'ieumoffice' || manifest.version !== supportedVersion || !manifest.main) {
    throw new Error(`이음오피스 ${supportedVersion} 런타임이 필요합니다. 확인한 버전은 ${manifest.version ?? '알 수 없음'}입니다.`);
  }
  const installed = await stat(output).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (installed) throw new Error('이미 준비된 runtime 폴더가 있습니다. 새로 구성하려면 기존 폴더를 다른 이름으로 옮겨 주세요.');

  await mkdir(tempDir, { recursive: true });
  const staging = await mkdtemp(join(tempDir, 'prepare-'));
  const assembled = join(staging, 'runtime');
  const resources = join(assembled, resourceDir);
  const extracted = join(staging, 'app');
  try {
    await cp(source, assembled, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (name) => ![
        archive,
        join(source, resourceDir, 'app-update.yml'),
        join(source, 'resources', 'elevate.exe'),
        join(source, 'Uninstall IeumOffice.exe'),
      ].includes(name),
    });
    asar.extractAll(archive, extracted);
    const shellMain = join(extracted, 'out', 'main', 'shell-main.js');
    const original = await readFile(shellMain, 'utf8');
    const updateStart = '  initAutoUpdater(() => shellWindow, currentUpdateChannel(), autoUpdateCheckEnabled);';
    if (original.split(updateStart).length !== 2) {
      throw new Error('런타임 시작 코드를 확인하지 못했습니다. 기반 배포본의 버전을 확인해 주세요.');
    }
    const patches = [brandMain, patchWindow, patchTabMain, patchSplitAi, patchVideoMain, patchGenogramMain,
      patchOpenTabsMain, patchTextEncoding, connectUpdateCheck];
    await writeFile(shellMain, patches.reduce((code, patch) => patch(code), original.replace(updateStart, '')));
    await cp(join(project, 'offline-main.cjs'), join(extracted, 'offline-main.cjs'));
    await addBrandUi(extracted);
    await buildGenogram(join(extracted, 'out'));
    await buildVideo(join(extracted, 'out', 'video'));
    await brandEditorUi(resources);
    await addTableBorders(resources);
    await addMentionPanels(resources);
    if (repository) {
      await build({
        entryPoints: [join(project, 'build', 'updater.cjs')],
        outfile: join(extracted, 'local-updater.cjs'),
        bundle: true,
        platform: 'node',
        format: 'cjs',
        external: ['electron'],
      });
      await cp(join(project, 'node_modules', 'electron-updater', 'LICENSE'),
        join(assembled, 'resources', 'LICENSE-electron-updater.txt'));
      await writeFile(join(extracted, 'local-update-config.json'), JSON.stringify({ repository }));
      await writeFile(join(assembled, 'resources', 'app-update.yml'), [
        'provider: generic',
        `url: https://github.com/${repository}/releases/latest/download/`,
        'updaterCacheDirName: local-document-editor-updater',
        '',
      ].join('\n'));
    }
    await writeFile(join(extracted, 'package.json'), JSON.stringify({
      ...manifest,
      name: 'local-document-editor',
      productName,
      version: version ?? projectManifest.version,
      description: `${productName} · 이음오피스 ${supportedVersion} 편집 모듈 기반`,
      main: 'offline-main.cjs',
      upstreamMain: manifest.main,
    }, null, 2));
    await asar.createPackage(extracted, join(resources, 'app.asar'));
    if (process.platform === 'win32') {
      await rename(join(assembled, 'IeumOffice.exe'), join(assembled, 'LocalDocs.exe'));
      await brandExecutable(join(assembled, 'LocalDocs.exe'), version ?? projectManifest.version);
    }
    await writeFile(join(resources, 'BUILD-INFO.txt'), [
      productName,
      `이음오피스 ${supportedVersion} (Apache-2.0), https://github.com/pblsketch/ieumoffice`,
      'Electron 메인 진입점, 창 버튼 및 자동 업데이트 시작 코드를 수정했습니다.',
      '기반 배포본의 라이선스와 고지 파일은 resources 폴더에 들어 있습니다.',
    ].join('\r\n'), 'utf8');
    await rename(assembled, output);
    console.log(`실행 환경을 준비했습니다. ${output}`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64에서 실행할 수 있습니다.');
    const source = process.argv[2] || join(process.env.LOCALAPPDATA, 'Programs', 'IeumOffice');
    await prepare(resolve(source));
  } catch (error) {
    console.error(`실행 환경을 준비하지 못했습니다. ${error.message}`);
    process.exitCode = 1;
  }
}
