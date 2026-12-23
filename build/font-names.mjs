// 글꼴 목록에서 보여 줄 글꼴 이름을 그 글꼴로 그려 그림 한 장으로 만듭니다.
// 목록을 여는 것만으로 수십 MB의 글꼴 원본을 읽지 않게 하려는 것입니다.
// bundled-fonts.json의 글꼴을 바꾸면 다시 돌립니다: node build/font-names.mjs
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchFonts, fontFileName, fontList, fonts, namesKey } from './fonts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'video', 'public', 'font-names.webp');
// 한 줄의 크기와 글자 크기(text-base)는 video/src/components/ui/font-picker.tsx의 목록과 같습니다. 고해상도 화면을 위해 두 배로 그립니다.
const size = { width: 288, height: 36, padding: 12, font: 14.72, scale: 2 };

async function draw(names, { width, height, padding, font, scale }) {
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale * names.length;
  const context = canvas.getContext('2d');
  context.scale(scale, scale);
  for (const [index, { name, file, weight }] of names.entries()) {
    const face = new FontFace(`font-${index}`, `url("/${file}")`, { weight });
    document.fonts.add(await face.load());
    context.font = `${font}px font-${index}`;
    // 화면의 글자처럼 글꼴이 정한 위아래 여백까지 셈해 줄 가운데에 놓습니다.
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down, width: used } = context.measureText(name);
    if (used > width - padding * 2) throw new Error(`이름이 너무 깁니다. ${name}`);
    context.fillText(name, padding, height * index + (height + up - down) / 2);
  }
  return new Promise((done) => canvas.toBlob(done, 'image/webp', 1));
}

const folder = await fetchFonts();
const names = fonts.map(({ name, files: [{ file, weight }] }) => ({ name, file: fontFileName(file), weight }));
const page = `<!doctype html><meta charset="utf-8"><script type="module">
const draw = ${draw.toString()};
const body = await draw(${JSON.stringify(names)}, ${JSON.stringify(size)}).catch((error) => new Blob([error.message], { type: 'text/plain' }));
await fetch('/', { method: 'POST', body, headers: { 'content-type': body.type } });
</script>`;

await mkdir(join(root, 'tmp'), { recursive: true });
const profile = await mkdtemp(join(root, 'tmp', 'font-names-'));
let browser;
const server = createServer();
try {
  const picture = await new Promise((done, fail) => {
    server.on('request', async (request, response) => {
      if (request.method === 'POST') {
        const chunks = await request.toArray();
        response.end();
        if (request.headers['content-type'] === 'image/webp') done(Buffer.concat(chunks));
        else fail(new Error(Buffer.concat(chunks).toString()));
        return;
      }
      const file = names.find((item) => `/${item.file}` === request.url)?.file;
      response.setHeader('content-type', file ? 'font/ttf' : 'text/html; charset=utf-8');
      response.end(file ? await readFile(join(folder, file)) : page);
    });
    server.listen(0, '127.0.0.1', () => {
      // Windows에 늘 있는 Edge로 그립니다. 쓰던 창과 섞이지 않게 프로필을 따로 둡니다.
      browser = execFile(join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ['--headless', `--user-data-dir=${profile}`, '--no-first-run', `http://127.0.0.1:${server.address().port}/`], { timeout: 60_000 }, () => fail(new Error('Edge로 그리지 못했습니다.')));
    });
  });
  await writeFile(output, picture);
  await writeFile(fontList, `${JSON.stringify({ ...JSON.parse(await readFile(fontList, 'utf8')), namesFor: namesKey }, null, '\t')}\n`);
  console.log(`글꼴 이름 ${names.length}개를 그렸습니다. ${output} (${Math.round(picture.length / 1024)}KB)`);
} finally {
  server.close();
  server.closeAllConnections();
  browser?.kill();
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
