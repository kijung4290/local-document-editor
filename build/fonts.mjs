import { createHash } from 'node:crypto';
import { cp, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadVerified } from './assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = join(root, 'tmp', 'build-downloads', 'fonts');
export const fontList = join(root, 'video', 'src', 'text', 'bundled-fonts.json');
export const { commit, fonts, namesFor } = JSON.parse(await readFile(fontList, 'utf8'));

/** 대괄호가 든 이름은 주소로 쓰기 어려워 바꿉니다. 파일 내용은 원본 그대로입니다. */
export const fontFileName = (file) => file.replace(/[[\]]/g, '-');

/** 글꼴 목록에 보여 줄 이름 그림(build/font-names.mjs)이 어느 목록으로 만든 것인지 알아보는 값입니다. */
export const namesKey = createHash('sha256').update(JSON.stringify(fonts.map(({ name, files }) => [name, files[0].sha256]))).digest('hex');

const licenseName = (folder) => `${folder}-OFL.txt`;

/** SIL OFL 1.1 글꼴을 Google Fonts의 정해진 판에서 받아 해시를 확인하고, 받아 둔 폴더를 돌려줍니다. */
export async function fetchFonts() {
  await mkdir(cache, { recursive: true });
  const source = (folder, file) => `https://raw.githubusercontent.com/google/fonts/${commit}/ofl/${folder}/${encodeURIComponent(file)}`;
  for (const { folder, license, files } of fonts) {
    await Promise.all([
      downloadVerified(source(folder, 'OFL.txt'), join(cache, licenseName(folder)), 'sha256', license),
      ...files.map(({ file, sha256 }) => downloadVerified(source(folder, file), join(cache, fontFileName(file)), 'sha256', sha256)),
    ]);
  }
  return cache;
}

/** 글꼴을 원본 그대로 넣고, 글꼴마다 라이선스 전문을 돌려줍니다. */
export async function addFonts(target) {
  if (namesFor !== namesKey) throw new Error('글꼴 목록이 바뀌었습니다. node build/font-names.mjs로 이름 그림을 다시 만들어 주세요.');
  await Promise.all([fetchFonts(), mkdir(target, { recursive: true })]);
  const licenses = [];
  for (const { family, folder, files } of fonts) {
    const licenseFile = licenseName(folder);
    await Promise.all([licenseFile, ...files.map(({ file }) => fontFileName(file))].map((name) => cp(join(cache, name), join(target, name))));
    licenses.push(`${family} (OFL-1.1)\nhttps://github.com/google/fonts/tree/${commit}/ofl/${folder}\n\n${(await readFile(join(cache, licenseFile), 'utf8')).trim()}`);
  }
  return licenses;
}
