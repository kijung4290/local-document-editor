import sevenZip from '7zip-bin';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const engineVersion = '0.13.4';
export const nodeVersion = '24.23.0';

export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: 'inherit', ...options });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} 실행 실패 (${code ?? signal})`));
    });
  });
}

async function isVerified(file, algorithm, expected) {
  const digest = createHash(algorithm);
  try {
    for await (const chunk of createReadStream(file)) digest.update(chunk);
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  return digest.digest(algorithm === 'sha512' ? 'base64' : 'hex') === expected;
}

export async function downloadVerified(url, file, algorithm, expected) {
  if (await isVerified(file, algorithm, expected)) return;
  const incomplete = `${file}.download`;
  await run(process.platform === 'win32' ? 'curl.exe' : 'curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '2', '--max-time', '240', '--output', incomplete, url]);
  if (!await isVerified(incomplete, algorithm, expected)) throw new Error(`공식 배포 파일의 해시가 일치하지 않습니다. ${url}`);
  await rename(incomplete, file);
}

async function exists(file) {
  return stat(file).then(() => true, (error) => {
    if (error.code !== 'ENOENT') throw error;
    return false;
  });
}

export async function fetchEngine(cache) {
  const name = `IeumOffice-Setup-${engineVersion}.exe`;
  const archive = join(cache, name);
  const unpacked = join(cache, `ieumoffice-${engineVersion}`);
  await mkdir(cache, { recursive: true });
  await downloadVerified(`https://github.com/pblsketch/ieumoffice/releases/download/v${engineVersion}/${name}`, archive, 'sha512',
    'fcWbmY5jSS7RrkPUjNgCTThpELKLFZeWvz+Cz+Kqu61pI6Q5I4sMGlPkLuMXFAoLvgHSWsqXNOGxaJvL+xTa+g==');
  if (!await exists(join(unpacked, 'IeumOffice.exe'))) {
    await run(sevenZip.path7za, ['x', '-y', '-bso0', '-bsp0', `-o${unpacked}`, archive]);
  }
  return unpacked;
}

export async function fetchNode(cache) {
  const prefix = `node-v${nodeVersion}-win-x64`;
  const archive = join(cache, `${prefix}.zip`);
  await mkdir(cache, { recursive: true });
  await downloadVerified(`https://nodejs.org/dist/v${nodeVersion}/${prefix}.zip`, archive, 'sha256',
    '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772');
  const unpacked = join(cache, prefix);
  if (!await exists(join(unpacked, 'LICENSE'))) {
    await run(sevenZip.path7za, ['x', '-y', '-bso0', '-bsp0', `-o${cache}`, archive, `${prefix}/node.exe`, `${prefix}/LICENSE`]);
  }
  return unpacked;
}
