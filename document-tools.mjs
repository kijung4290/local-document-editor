import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { detectZipFormat, extractClickHereFields, extractFormSchema, fillHwpx, fillWithUniqueGuard, parse } from 'kordoc';

const help = `문서 도구
  문서도구.cmd extract <원본> <결과.md>
  문서도구.cmd fields <원본.hwpx>
  문서도구.cmd fill <원본.hwpx> <값.json> <결과.hwpx>`;

const outputExists = '결과 파일이 이미 있습니다. 다른 이름을 사용해 주세요.';

async function parseDocument(input) {
  const result = await parse(input, { ocr: false, layoutTables: 'keep', keepTrailingEmptyCols: true });
  if (!result.success) throw new Error(result.error || '문서 내용을 읽을 수 없습니다.');
  return result;
}

async function readHwpx(file) {
  const data = await readFile(file);
  const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  if (extname(file).toLowerCase() !== '.hwpx' || await detectZipFormat(bytes) !== 'hwpx') {
    throw new Error('HWPX 파일을 선택해 주세요.');
  }
  return bytes;
}

// 큰 문서를 다 읽고 나서야 저장하지 못한다고 알리지 않도록 먼저 확인합니다.
function checkOutput(file, extension) {
  if (extname(file).toLowerCase() !== extension) throw new Error(`결과 파일 확장자는 ${extension}여야 합니다.`);
  if (existsSync(file)) throw new Error(outputExists);
}

async function saveNew(file, content) {
  await writeFile(file, content, { flag: 'wx' });
  console.log(`저장했습니다. ${file}`);
}

async function main([command, ...args]) {
  if (!command || command === '--help' || command === '-h') {
    console.log(help);
    return;
  }
  if (command === 'extract' && args.length === 2) {
    const [source, output] = args;
    checkOutput(output, '.md');
    const document = await parseDocument(await readFile(source));
    if (!document.markdown.trim()) throw new Error('추출할 텍스트가 없습니다. 스캔 PDF는 편집기의 OCR 기능을 확인해 주세요.');
    await saveNew(output, document.markdown);
    return;
  }
  if (command === 'fields' && args.length === 1) {
    const bytes = await readHwpx(args[0]);
    const [parsed, placeholders] = await Promise.all([parseDocument(bytes), extractClickHereFields(bytes)]);
    const { fields } = extractFormSchema(parsed.blocks);
    console.log(JSON.stringify({
      누름틀: placeholders.map(({ name, placeholder }) => ({ 이름: name, 안내: placeholder })),
      표필드: fields.map(({ label, type, empty }) => ({ 이름: label, 유형: type, 비어있음: empty })),
    }, null, 2));
    return;
  }
  if (command === 'fill' && args.length === 3) {
    const [source, valuesFile, output] = args;
    checkOutput(output, '.hwpx');
    const bytes = await readHwpx(source);
    const values = JSON.parse((await readFile(valuesFile, 'utf8')).replace(/^\uFEFF/, ''));
    if (!values || typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length ||
        !Object.entries(values).every(([key, value]) => key.trim() && typeof value === 'string')) {
      throw new Error('값 파일은 필드 이름과 문자열을 담은 JSON 객체여야 합니다.');
    }
    const result = await fillWithUniqueGuard(values, (fields, blocked) => fillHwpx(bytes, fields, blocked));
    if (result.unmatched.length || result.rejected.length || !result.filled.length) {
      const unresolved = [...new Set([...result.unmatched, ...result.rejected])];
      throw new Error(`서식에서 일치하는 필드를 확인해 주세요. ${unresolved.join(', ')}`);
    }
    await saveNew(output, Buffer.from(result.buffer));
    console.log(`${result.filled.length}곳을 채웠습니다.`);
    return;
  }
  throw new Error(help);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.code === 'EEXIST' ? outputExists : error.message);
  process.exitCode = 1;
}
