import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replaceRequired } from './patch.mjs';

const ui = fileURLToPath(new URL('../ui/', import.meta.url));
const modules = ['table-border.js', 'table-line-menu.js'];

/** 한글 편집기 묶음에 표 테두리 보완과 선 편집 모듈을 연결합니다. 이름은 기반 버전의 압축된 클래스 이름입니다. */
export function patchHwpStudio(script) {
  const start = 'nt.registerAll(jL(Yn(),{';
  for (const anchor of ['class up extends J{constructor(', 'class kl extends J{constructor(', 'class DF{constructor(',
    'CellBorderBgDialog:up,TableCellPropsDialog:kl', 'command:new DF(',
    'const jC={eventBus:U,wasm:M,documentState:at,getContext:$C,getInputHandler:()=>G,']) {
    if (script.split(anchor).length !== 2) throw new Error(`한글 편집기의 표 테두리 화면을 확인하지 못했습니다. ${anchor}`);
  }
  return `import{enhanceTableBorders as parkTableBorders}from"./park/table-border.js";import{installTableLineMenu as parkTableLines}from"./park/table-line-menu.js";${replaceRequired(script, start,
    `parkTableBorders({CellBorderBgDialog:up,TableCellPropsDialog:kl,CellBorderCommand:DF});parkTableLines({getInputHandler:()=>G,getContext:$C,eventBus:U,CellBorderCommand:DF});${start}`)}`;
}

export async function addTableBorders(resources) {
  const assets = join(resources, 'modules', 'hwp', 'renderer', 'studio', 'assets');
  const names = (await readdir(assets)).filter((name) => /^index-[\w-]+\.js$/.test(name));
  if (names.length !== 1) throw new Error('한글 편집기 화면을 확인하지 못했습니다.');
  const file = join(assets, names[0]);
  await writeFile(file, patchHwpStudio(await readFile(file, 'utf8')));
  await mkdir(join(assets, 'park'));
  await Promise.all(modules.map((name) => cp(join(ui, name), join(assets, 'park', name))));
}
