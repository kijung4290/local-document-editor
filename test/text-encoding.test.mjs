import assert from 'node:assert/strict';
import test from 'node:test';
import { patchTextEncoding, textEncodingHost } from '../build/text-encoding.mjs';

// 앱에는 문자열로 들어가므로 시험도 문자열에서 되살린 함수로 합니다.
const { decode, encode } = new Function(`return (${textEncodingHost.toString()})()`)();
const text = '# 사업 계획\r\n\r\n가을 나들이 \\ 뷁 똠 ①㈜ €®\r\n';
// '가을 뷁\r\n'을 메모장에서 ANSI로 저장한 바이트입니다.
const korean = Buffer.from([0xb0, 0xa1, 0xc0, 0xbb, 0x20, 0x94, 0xee, 0x0d, 0x0a]);

test('옛 한글 파일을 읽고 고친 뒤에도 옛 한글로 저장한다', () => {
  assert.equal(decode(korean), '가을 뷁\r\n');
  assert.deepEqual(encode('가을 뷁\r\n', korean), korean);
  const saved = encode(text, korean);
  assert.throws(() => new TextDecoder('utf-8', { fatal: true }).decode(saved));
  assert.equal(decode(saved), text);
});

test('옛 한글로 적을 수 없는 글자를 넣으면 잃지 않게 UTF-8로 저장한다', () => {
  assert.equal(encode('가을 😀', korean).toString('utf8'), '가을 😀');
});

test('UTF-16 파일은 표시까지 그대로 남긴다', () => {
  const little = Buffer.from(`\ufeff${text}`, 'utf16le');
  const big = Buffer.from(little).swap16();
  for (const original of [little, big]) {
    assert.equal(decode(original), text);
    assert.deepEqual(encode(text, original), original);
  }
});

test('UTF-8 파일과 새 파일은 UTF-8로 저장하고 BOM은 편집기에 맡긴다', () => {
  for (const original of [Buffer.from(text), Buffer.from(`\ufeff${text}`), Buffer.from('plain'), Buffer.alloc(0)]) {
    assert.equal(decode(original), original.toString('utf8'));
    assert.deepEqual(encode(decode(original), original), original);
  }
  assert.deepEqual(encode(text, null), Buffer.from(text));
});

test('깨진 글자가 내용으로 들어 있는 UTF-8 파일을 옛 한글로 오해하지 않는다', () => {
  const original = Buffer.from('a\ufffd\ufffd b');
  assert.equal(decode(original), 'a\ufffd\ufffd b');
  assert.deepEqual(encode('a\ufffd\ufffd b', original), original);
});

test('한글로도 UTF-8로도 읽을 수 없는 파일은 원래 방식대로 연다', () => {
  const broken = Buffer.from([0x61, 0xff, 0xff, 0x62]);
  assert.equal(decode(broken), broken.toString('utf8'));
});

test('기반 코드의 읽기와 저장에 한 번씩 끼워 넣고, 달라졌으면 멈춘다', () => {
  const upstream = `async function writeTextAtomic$1(path2, text2) {
  await atomicWriteFile$1(path2, Buffer.from(text2, "utf8"));
}
async function read(e, path2) {
    const bytes = await promises.readFile(path2);
    await rememberDiskState$5(e.sender.id, path2, bytes);
    return bytes.toString("utf8");
}`;
  const patched = patchTextEncoding(upstream);
  assert.match(patched, /parkTextEncoding\.encode\(text2, original\)/);
  assert.match(patched, /return parkTextEncoding\.decode\(bytes\)/);
  assert.throws(() => patchTextEncoding(upstream.replace('bytes.toString("utf8")', 'other(bytes)')));
});
