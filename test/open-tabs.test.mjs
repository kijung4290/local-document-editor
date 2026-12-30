import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mentionedDocuments, openTabsHost } from '../build/open-tabs.mjs';

// 앱에 들어갈 때처럼 문자열로 바꿨다가 되살려, 바깥 변수를 쓰지 않는지도 함께 확인합니다.
const revive = (fn) => new Function(`return ${fn.toString()}`)();
function setup(t, sources = {}) {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'open-tabs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, 'open-tabs');
  const host = revive(openTabsHost)({ fs, path, folder: () => folder });
  host.connect({
    contentsFor: async (id) => ({ id, isDestroyed: () => false }), readers: {}, redact: {}, ...sources,
  });
  return { host, folder };
}
const read = async (host, item) => {
  await host.prepare([[item.id]]);
  return fs.readFileSync(item.id, 'utf8');
};

test('저장한 문서는 원래 파일을 쓰고, 저장하지 않은 문서만 지금 내용을 적는다', (t) => {
  const { host } = setup(t);
  assert.equal(host.offer({ id: 't1', kind: 'hwp', path: 'C:\\a\\계획.hwpx', title: '계획.hwpx', dirty: false }), null);
  assert.equal(host.offer({ id: 't2', kind: 'pdf', path: 'C:\\a\\b.pdf', title: 'b.pdf', dirty: true }), null);
  assert.equal(host.offer({ id: 't3', kind: 'video', title: '영상', dirty: true }), null);
  const edited = host.offer({ id: 't1', kind: 'hwp', path: path.resolve('a', '계획.hwpx'), title: '계획.hwpx', dirty: true });
  assert.equal(edited.title, '계획.hwpx');
  assert.equal(edited.state, 'ok');
  assert.ok(edited.id.endsWith(path.join('a 저장 전', '계획.hwpx.txt')));
  assert.ok(host.offer({ id: 't4', kind: 'genogram', path: 'C:\\a\\가족.genogram', title: '가족.genogram', dirty: false }));
});

test('대소문자가 다른 경로는 유닉스 환경에서 구분한다', async () => {
  const host = revive(openTabsHost)({ fs, path: path.posix });
  host.connect({ granted: () => true, list: () => [{ dirty: true, kind: 'markdown', filePath: '/보고서A.md' }] });
  assert.equal(await host.current(1, '/보고서a.md'), '/보고서a.md');
});

test('고른 뒤에 고친 내용도 읽는 순간의 내용으로 전달한다', async (t) => {
  let text = '처음';
  const { host } = setup(t, { readers: { hwp: async () => text } });
  const item = host.offer({ id: 't1', kind: 'hwp', title: '새 문서', dirty: true });
  assert.equal(host.prepare(['다른 값', 3, null, { path: item.id }]), null);
  assert.equal(await read(host, item), '처음');
  text = '나중';
  assert.equal(await read(host, item), '나중');
});

test('탭을 닫으면 마지막 내용을 쓰고, 읽기에 실패하면 옛 내용을 보내지 않는다', async (t) => {
  let closed = false;
  let fail = false;
  const { host } = setup(t, {
    contentsFor: async (id) => closed ? undefined : { id, isDestroyed: () => false },
    readers: { hwp: async () => { if (fail) throw new Error('응답 없음'); return '내용'; } },
  });
  const item = host.offer({ id: 't1', kind: 'hwp', title: '새 문서', dirty: true });
  await read(host, item);
  closed = true;
  assert.equal(await read(host, item), '내용');
  closed = false;
  fail = true;
  await host.prepare([item.id]);
  assert.equal(fs.existsSync(item.id), false);
});

test('붙인 뒤에 고친 문서도 읽을 권한이 있을 때만 지금 내용으로 바꾼다', async (t) => {
  const saved = 'C:\\일\\계획.hwpx';
  let dirty = false;
  const grants = new Set([`1:${saved}`]);
  const { host } = setup(t, {
    readers: { hwp: async () => '고친 내용' },
    list: async () => [{ id: 't1', kind: 'hwp', title: '계획.hwpx', filePath: saved, dirty }],
    granted: (id, file) => grants.has(`${id}:${file}`),
    grant: (id, file) => grants.add(`${id}:${file}`),
  });
  assert.equal(await host.current(1, saved), saved);
  dirty = true;
  assert.equal(await host.current(2, saved), saved);
  const current = await host.current(1, saved);
  assert.equal(fs.readFileSync(current, 'utf8'), '고친 내용');
  assert.ok(grants.has(`1:${current}`));
  assert.equal(await host.current(1, current), current);
});

test('AI에게 가린 부분은 가린 채로 적는다', async (t) => {
  const asked = [];
  const { host } = setup(t, {
    readers: { markdown: async () => '비밀 내용' },
    redact: { markdown: (text) => text.replace('비밀', '{{가림}}') },
    slides: { readDeck: async (...args) => { asked.push(args); return { slides: [] }; } },
  });
  assert.equal(await read(host, host.offer({ id: 't1', kind: 'markdown', title: '메모', dirty: true })), '{{가림}} 내용');
  await read(host, host.offer({ id: 't2', kind: 'slides', title: '발표', dirty: true }));
  assert.deepEqual(asked[0][1], { withhold: true });
});

test('긴 워드 문서는 나뉘어 온 글을 끝까지 이어 붙인다', async (t) => {
  const whole = '가나다라마바사'.repeat(3000);
  const size = 8000;
  const { host } = setup(t, {
    docs: { runCommand: async (_, name, { endBlockIndex, offset = 0 }) => {
      if (endBlockIndex > 2) throw new Error('block index invalid or out of range (the document has 3 blocks); call read_document');
      const end = offset + size;
      const note = end < whole.length
        ? `\n…(truncated: ${whole.length} characters in total, call read_blocks again with offset=${end} to continue)`
        : `\n(end of range: ${whole.length} characters in total)`;
      return { text: whole.slice(offset, end) + note };
    } },
  });
  assert.equal(await read(host, host.offer({ id: 't1', kind: 'docs', title: '보고서', dirty: true })), whole);
});

test('시트는 보이는 값을 행 번호와 함께 적고 줄인 곳을 알린다', async (t) => {
  const { host } = setup(t, {
    sheets: { runCommand: async (_, name, { parkExtents, addresses }) => parkExtents
      ? { sheets: [{ id: 's', name: '예산', rows: 3, columns: 28 }, { id: 'b', name: '큰 시트', rows: 9e5, columns: 2 }] }
      : { cells: Object.fromEntries(addresses.map((address) => [address, { A1: { value: 45000, display: '2023-03-15' }, AB3: { value: null, formula: 'SUM(A1)' } }[address] ?? { value: null }])) } },
  });
  const text = await read(host, host.offer({ id: 't1', kind: 'sheets', title: '예산.xlsx', path: 'C:\\예산.xlsx', dirty: true }));
  assert.match(text, /# 시트: 예산\n1\t2023-03-15\n3\t+=SUM\(A1\)/);
  assert.match(text, /900000행 2열이며 앞부분만/);
});

const bridge = (texts) => ({
  list: async () => ({ items: Object.keys(texts).map((file) => ({ path: file, name: file.split('\\').pop() })) }),
  read: async (file) => texts[file] === undefined ? { ok: false, error: '없음' } : { ok: true, text: texts[file], totalChars: texts[file].length },
});

test('PDF와 마크다운 창은 글에 남아 있는 @ 문서만 보낸다', async () => {
  const docs = revive(mentionedDocuments)(bridge({ 'C:\\가\\계획.md': '하나', 'C:\\가\\계획.md2': '둘' }));
  await docs.attach(['C:\\가\\계획.md', 'C:\\가\\계획.md2']);
  assert.equal(await docs.textFor('요약해줘'), '');
  const text = await docs.textFor('@계획.md2 요약');
  assert.match(text, /둘/);
  assert.doesNotMatch(text, /하나/);
});

test('이름이 같은 문서는 폴더 이름으로 가려 보낸다', async () => {
  const docs = revive(mentionedDocuments)(bridge({ 'C:\\1학기\\계획.md': '봄', 'C:\\2학기\\계획.md': '가을' }));
  await docs.attach(['C:\\1학기\\계획.md', 'C:\\2학기\\계획.md']);
  const text = await docs.textFor('@계획.md(2학기) 요약');
  assert.match(text, /가을/);
  assert.doesNotMatch(text, /봄/);
});

test('구분할 수 없는 문서는 하나만 조용히 빼지 않고 모두 보낸다', async () => {
  const docs = revive(mentionedDocuments)(bridge({ 'C:\\t1\\저장 전\\메모.md': '하나', 'C:\\t2\\저장 전\\메모.md': '둘' }));
  await docs.attach(['C:\\t1\\저장 전\\메모.md', 'C:\\t2\\저장 전\\메모.md']);
  const text = await docs.textFor('@메모.md(저장 전) 요약');
  assert.match(text, /하나/);
  assert.match(text, /둘/);
});

test('고른 문서를 읽지 못하면 빼고 보내지 않고 알린다', async () => {
  const docs = revive(mentionedDocuments)(bridge({}));
  await docs.attach(['C:\\가\\없어짐.md']);
  await assert.rejects(docs.textFor('@없어짐.md 요약'), /없어짐\.md 문서를 읽지 못했습니다/);
});
