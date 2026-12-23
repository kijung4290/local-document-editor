import { cp, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadVerified } from './assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = join(root, 'tmp', 'build-downloads', 'fonts');
export const { commit, fonts } = JSON.parse(await readFile(join(root, 'video', 'src', 'text', 'bundled-fonts.json'), 'utf8'));

/** 대괄호가 든 이름은 주소로 쓰기 어려워 바꿉니다. 파일 내용은 원본 그대로입니다. */
export const fontFileName = (file) => file.replace(/[[\]]/g, '-');

/** SIL OFL 1.1 글꼴을 Google Fonts의 정해진 판에서 받아 넣고, 글꼴마다 라이선스 전문을 돌려줍니다. */
export async function addFonts(target) {
  await Promise.all([mkdir(cache, { recursive: true }), mkdir(target, { recursive: true })]);
  const source = (folder, file) => `https://raw.githubusercontent.com/google/fonts/${commit}/ofl/${folder}/${encodeURIComponent(file)}`;
  const licenses = [];
  for (const { family, folder, license, files } of fonts) {
    const licenseFile = `${folder}-OFL.txt`;
    await Promise.all([
      downloadVerified(source(folder, 'OFL.txt'), join(cache, licenseFile), 'sha256', license),
      ...files.map(({ file, sha256 }) => downloadVerified(source(folder, file), join(cache, fontFileName(file)), 'sha256', sha256)),
    ]);
    await Promise.all([licenseFile, ...files.map(({ file }) => fontFileName(file))].map((name) => cp(join(cache, name), join(target, name))));
    licenses.push(`${family} (OFL-1.1)\nhttps://github.com/google/fonts/tree/${commit}/ofl/${folder}\n\n${(await readFile(join(cache, licenseFile), 'utf8')).trim()}`);
  }
  return licenses;
}
