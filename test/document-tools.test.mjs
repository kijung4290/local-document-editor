import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { markdownToHwpx } from 'kordoc';
import { documentToolsCommand } from '../build/setup.mjs';

const tool = fileURLToPath(new URL('../document-tools.mjs', import.meta.url));

async function workFolder(t) {
  const folder = await mkdtemp(join(tmpdir(), '문서 도구-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

function run(...args) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8', windowsHide: true });
  return { status, stdout, stderr };
}

test('설치 폴더의 문서도구.cmd는 한글과 공백이 든 경로에서도 함께 든 Node로 도구를 실행한다', { skip: process.platform !== 'win32' }, async (t) => {
  const folder = await workFolder(t);
  const tools = join(folder, 'resources', 'document-tools');
  await mkdir(tools, { recursive: true });
  await writeFile(join(folder, '문서도구.cmd'), documentToolsCommand, 'ascii');
  await link(process.execPath, join(tools, 'node.exe')).catch(() => copyFile(process.execPath, join(tools, 'node.exe')));
  await writeFile(join(tools, 'document-tools.mjs'), 'console.log(JSON.stringify([process.execPath, ...process.argv.slice(2)])); process.exitCode = 3;');

  const { status, stdout, stderr } = spawnSync(`"${join(folder, '문서도구.cmd')}" extract "가 나.hwpx" 결과.md`, {
    shell: true, encoding: 'utf8', windowsHide: true,
  });
  assert.equal(stderr, '');
  assert.deepEqual(JSON.parse(stdout), [join(tools, 'node.exe'), 'extract', '가 나.hwpx', '결과.md']);
  assert.equal(status, 3, '실패한 결과를 그대로 돌려준다');
});

test('문서에서 글을 뽑아 새 파일로 저장한다', async (t) => {
  const folder = await workFolder(t);
  const source = join(folder, '원본.hwpx');
  const output = join(folder, '결과.md');
  await writeFile(source, Buffer.from(await markdownToHwpx('# 사업 계획\n\n가을 나들이를 준비합니다.')));
  assert.equal(run('extract', source, output).status, 0);
  assert.match(await readFile(output, 'utf8'), /가을 나들이를 준비합니다/);
});

test('결과 파일을 저장할 수 없으면 원본을 읽기 전에 알린다', async (t) => {
  const folder = await workFolder(t);
  const missing = join(folder, '없는 원본.hwpx');
  const taken = join(folder, '이미 있음.md');
  await writeFile(taken, '그대로');

  assert.match(run('extract', missing, join(folder, '결과.txt')).stderr, /확장자는 \.md/);
  assert.match(run('fill', missing, missing, join(folder, '결과.md')).stderr, /확장자는 \.hwpx/);
  const existing = run('extract', missing, taken);
  assert.match(existing.stderr, /이미 있습니다/);
  assert.equal(existing.status, 1);
  assert.equal(await readFile(taken, 'utf8'), '그대로');
});
