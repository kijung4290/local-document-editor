import asar from '@electron/asar';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepare } from '../prepare-runtime.mjs';
import { downloadVerified, engineVersion, run } from './assets.mjs';
import { productName } from './brand.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const targets = {
  'linux-x64': [`ieumoffice_${engineVersion}_amd64.deb`, '1debed130364e46911ad6c5ecd83d28b04eae86ea1599c726d920e1e7459e140'],
  'darwin-arm64': [`IeumOffice-${engineVersion}-arm64-mac.zip`, '424f73eef522d777a4b5e253de465652957209571abaf0baf35cb851e71be1e5'],
  'darwin-x64': [`IeumOffice-${engineVersion}-mac.zip`, 'ee2682af3531eeaa89695d88c974ab28d952ad7658fa61a455ac43ed7ff476f3'],
};
const target = `${process.platform}-${process.arch}`;
if (!targets[target]) throw new Error('Linux x64 또는 macOS에서 실행해 주세요.');
const [name, digest] = targets[target];
const cache = join(root, 'tmp', 'build-downloads');
const release = join(root, 'release');
const archive = join(cache, name);
const mac = process.platform === 'darwin';
const appName = mac ? 'LocalDocs.app' : 'LocalDocs';
const output = join(root, 'runtime', appName);
await mkdir(cache, { recursive: true });
await mkdir(release, { recursive: true });
await mkdir(join(root, 'runtime'), { recursive: true });
await downloadVerified(`https://github.com/pblsketch/ieumoffice/releases/download/v${engineVersion}/${name}`, archive, 'sha256', digest);
const staging = await mkdtemp(join(root, 'tmp', 'portable-'));
try {
  if (mac) await run('ditto', ['-x', '-k', archive, staging]);
  else await run('dpkg-deb', ['-x', archive, staging]);
  const parent = mac ? staging : join(staging, 'opt');
  const apps = (await readdir(parent)).filter((file) => mac ? file.endsWith('.app') : /ieumoffice/i.test(file));
  if (apps.length !== 1) throw new Error('기반 앱을 찾을 수 없습니다.');
  await prepare(join(parent, apps[0]), { output, version });
  const prefix = join(release, `ParkOffice-${version}-${target}`);
  if (mac) {
    const plist = join(output, 'Contents', 'Info.plist');
    const set = (key, value) => run('/usr/libexec/PlistBuddy', ['-c', `Set :${key} ${value}`, plist]);
    await set('CFBundleIdentifier', 'kr.wonju.LocalDocumentEditor');
    // Electron이 CFBundleName으로 Helper 앱을 찾으므로 사용자에게 보이는 이름만 바꿉니다.
    await set('CFBundleDisplayName', productName);
    await set('CFBundleShortVersionString', version);
    await set('CFBundleVersion', version);
    const header = asar.getRawHeader(join(output, 'Contents', 'Resources', 'app.asar')).headerString;
    await set('ElectronAsarIntegrity:Resources/app.asar:hash', createHash('sha256').update(header).digest('hex'));
    await run('codesign', ['--force', '--deep', '--sign', '-', output]);
    await run('codesign', ['--verify', '--deep', '--strict', output]);
    await run('ditto', ['-c', '-k', '--keepParent', output, prefix + '.zip']);
  } else {
    await rename(join(output, 'ieumoffice'), join(output, 'LocalDocs'));
    await run('tar', ['-czf', prefix + '.tar.gz', '-C', join(root, 'runtime'), appName]);
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
