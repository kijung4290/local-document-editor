import { replaceRequired } from './patch.mjs';

// 마크다운·텍스트 편집기는 모든 파일을 UTF-8로 읽어, 옛 한글(CP949)이나 UTF-16 파일의 글자가 깨지고 그대로 저장하면 원본까지 망가집니다.
// 파일의 글자 부호를 알아내 읽고, 저장할 때는 원래 부호로 되돌립니다.
// 이 함수는 문자열로 바뀌어 앱의 메인 프로세스 코드에 들어갑니다. 바깥 변수를 쓰지 않습니다.
export function textEncodingHost() {
  let tables = null;

  // Node가 읽는 옛 한글은 자주 쓰는 2,350자뿐이라 '뷁', '똠' 같은 글자가 있으면 읽지 못합니다.
  // CP949는 나머지 8,822자를 유니코드 순서대로 빈자리에 채운 것이므로 표를 직접 만듭니다.
  function korean() {
    if (tables) return tables;
    const letters = new Map();
    const pairs = new Map();
    const add = (pair, letter) => {
      letters.set(pair, letter);
      pairs.set(letter, pair);
    };
    const decoder = new TextDecoder('euc-kr');
    for (let lead = 0xa1; lead <= 0xfe; lead++) {
      for (let trail = 0xa1; trail <= 0xfe; trail++) {
        const letter = decoder.decode(Uint8Array.of(lead, trail));
        if (letter.length === 1 && letter !== '\ufffd') add(lead << 8 | trail, letter);
      }
    }
    // Windows가 나중에 더한 두 글자입니다.
    add(0xa2e6, '€');
    add(0xa2e7, '®');
    let next = 0xac00;
    for (let lead = 0x81; lead <= 0xc6; lead++) {
      for (let trail = 0x41; trail <= (lead < 0xa1 ? 0xfe : 0xa0); trail++) {
        if ((trail > 0x5a && trail < 0x61) || (trail > 0x7a && trail < 0x81)) continue;
        while (pairs.has(String.fromCharCode(next))) next++;
        if (next <= 0xd7a3) add(lead << 8 | trail, String.fromCharCode(next));
      }
    }
    tables = { letters, pairs };
    return tables;
  }

  function fromKorean(bytes) {
    const parts = [];
    for (let index = 0; index < bytes.length; index++) {
      if (bytes[index] < 0x80) {
        parts.push(String.fromCharCode(bytes[index]));
        continue;
      }
      const letter = korean().letters.get(bytes[index] << 8 | bytes[++index]);
      if (!letter) return null;
      parts.push(letter);
    }
    return parts.join('');
  }

  function toKorean(text) {
    const bytes = [];
    for (const letter of text) {
      const pair = letter < '\u0080' ? letter.charCodeAt(0) : korean().pairs.get(letter);
      if (pair === undefined) return null;
      if (pair > 0xff) bytes.push(pair >> 8);
      bytes.push(pair & 0xff);
    }
    return Buffer.from(bytes);
  }

  function read(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return { encoding: 'utf-16le', text: bytes.toString('utf16le', 2) };
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return { encoding: 'utf-16be', text: new TextDecoder('utf-16be').decode(bytes.subarray(2)) };
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      const text = fromKorean(bytes);
      if (text !== null) return { encoding: 'cp949', text };
    }
    return { encoding: 'utf-8', text: bytes.toString('utf8') };
  }

  return {
    decode: (bytes) => read(bytes).text,
    /** original은 덮어쓸 파일의 지금 내용입니다. 새 파일이거나 이모지처럼 옛 한글로 적을 수 없는 글자가 있으면 UTF-8로 적습니다. */
    encode(text, original) {
      const encoding = original ? read(original).encoding : 'utf-8';
      if (encoding === 'cp949') return toKorean(text) ?? Buffer.from(text, 'utf8');
      if (encoding === 'utf-16le') return Buffer.from(`\ufeff${text}`, 'utf16le');
      if (encoding === 'utf-16be') return Buffer.from(`\ufeff${text}`, 'utf16le').swap16();
      return Buffer.from(text, 'utf8');
    },
  };
}

export function patchTextEncoding(source) {
  const changes = [
    ['async function writeTextAtomic$1(path2, text2) {\n  await atomicWriteFile$1(path2, Buffer.from(text2, "utf8"));',
      `const parkTextEncoding = (${textEncodingHost.toString()})();
async function writeTextAtomic$1(path2, text2) {
  const original = await promises.readFile(path2).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  await atomicWriteFile$1(path2, parkTextEncoding.encode(text2, original));`],
    ['    const bytes = await promises.readFile(path2);\n    await rememberDiskState$5(e.sender.id, path2, bytes);\n    return bytes.toString("utf8");',
      '    const bytes = await promises.readFile(path2);\n    await rememberDiskState$5(e.sender.id, path2, bytes);\n    return parkTextEncoding.decode(bytes);'],
  ];
  return changes.reduce((main, [oldText, newText]) => replaceRequired(main, oldText, newText), source);
}
