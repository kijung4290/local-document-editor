import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arch, Platform, build } from 'electron-builder';
import { fetchEngine, fetchNode } from './assets.mjs';
import { prepare } from '../prepare-runtime.mjs';
import { appIcon, productName, repository } from './brand.mjs';

const project = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
const cache = join(project, 'tmp', 'build-downloads');

/** 설치 폴더에 넣는 문서도구.cmd의 내용입니다. 경로의 역슬래시가 줄바꿈 같은 특수 문자로 바뀌지 않게 String.raw로 적습니다. */
export const documentToolsCommand = [
  '@echo off', 'setlocal', 'chcp 65001 >nul',
  String.raw`"%~dp0resources\document-tools\node.exe" "%~dp0resources\document-tools\document-tools.mjs" %*`,
  'exit /b %errorlevel%', '',
].join('\r\n');

async function addDocumentTools(runtime, node) {
  const target = join(runtime, 'resources', 'document-tools');
  await mkdir(target, { recursive: true });
  await Promise.all([
    cp(join(node, 'node.exe'), join(target, 'node.exe')),
    cp(join(node, 'LICENSE'), join(target, 'LICENSE-Node.txt')),
    cp(join(project, 'document-tools.mjs'), join(target, 'document-tools.mjs')),
    writeFile(join(runtime, '문서도구.cmd'), documentToolsCommand, 'ascii'),
  ]);

  const nodeModules = join(project, 'node_modules');
  const command = process.env.npm_execpath;
  if (!command) throw new Error('npm run build:windows 명령으로 실행해 주세요.');
  const folders = execFileSync(process.execPath, [command, 'ls', '--omit=dev', '--omit=optional', '--all', '--parseable'], {
    cwd: project, encoding: 'utf8', windowsHide: true,
  }).trim().split(/\r?\n/).filter((folder) => folder.startsWith(`${nodeModules}${sep}`));
  for (const source of folders) {
    await cp(source, join(target, 'node_modules', relative(nodeModules, source)), { recursive: true });
  }
}

async function buildWindows() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64에서 실행해 주세요.');
  const [testVersion, ...rest] = process.argv.slice(2);
  const version = testVersion || manifest.version;
  if (rest.length || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('빌드 버전은 1.0.0 형식이어야 합니다.');
  const [engine, node] = await Promise.all([
    process.env.LOCALDOCS_ENGINE_PATH ? resolve(process.env.LOCALDOCS_ENGINE_PATH) : fetchEngine(cache),
    fetchNode(cache),
  ]);
  const staging = await mkdtemp(join(project, 'tmp', 'build-'));
  try {
    const runtime = join(staging, 'app');
    await prepare(engine, { output: runtime, version, repository });
    await addDocumentTools(runtime, node);
    const output = testVersion ? join(project, 'tmp', `installer-${version}`) : join(project, 'release');
    await packageWindows(runtime, output, version);
  } finally {
    // 1GB쯤 되는 실행 환경 사본입니다. 백신이 새 실행 파일을 잠시 잡고 있을 수 있어 여러 번 해 봅니다.
    await rm(staging, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}

export async function packageWindows(runtime, output, version) {
  await build({
    projectDir: project,
    prepackaged: runtime,
    targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
    publish: 'never',
    config: {
      appId: 'kr.wonju.LocalDocumentEditor',
      productName,
      electronVersion: '43.8.10',
      extraMetadata: { version, main: 'offline-main.cjs' },
      directories: { output },
      win: { target: 'nsis', executableName: 'LocalDocs', icon: appIcon, signAndEditExecutable: false },
      nsis: {
        oneClick: true,
        perMachine: false,
        runAfterFinish: true,
        deleteAppDataOnUninstall: false,
        artifactName: 'ParkOffice-Setup-${version}.${ext}',
        installerIcon: appIcon,
        uninstallerIcon: appIcon,
        shortcutName: productName,
        uninstallDisplayName: productName,
        include: join(project, 'build', 'installer.nsh'),
      },
      publish: {
        provider: 'generic', url: `https://github.com/${repository}/releases/latest/download/`,
        publishAutoUpdate: true,
      },
    },
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await buildWindows();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
