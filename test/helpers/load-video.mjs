import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../../video/', import.meta.url));
export const T = 120_000;
// 영상 편집기의 패키지를 설치하지 않아도 돌도록, 바깥 패키지는 무엇이든 받아 주는 빈 모듈로 바꿉니다.
const empty = `const any = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'prototype' ? {} : any), apply: () => any, construct: () => ({}) });
// esbuild는 모듈의 프로토타입을 이어받으므로, 이름을 미리 몰라도 무엇이든 꺼내집니다.
module.exports = Object.create(new Proxy({ TICKS_PER_SECOND: () => ${T} }, { get: (own, key) => own[key] ?? (key === '__esModule' ? undefined : any) }));`;

/** 영상 편집기의 코드를 묶어 불러옵니다. source는 '@/...'에서 꺼내는 export 문입니다. */
export async function loadVideo(source) {
  const { outputFiles } = await build({
    absWorkingDir: root,
    stdin: { contents: source, resolveDir: root },
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', jsx: 'automatic',
    alias: { '@': `${root}src` },
    plugins: [{
      name: 'empty-packages',
      setup(builder) {
        builder.onResolve({ filter: /^[@a-z]/ }, ({ path }) => (path.startsWith('@/') ? null : { path, namespace: 'empty' }));
        builder.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: empty, loader: 'js' }));
      },
    }],
  });
  const loaded = { exports: {} };
  new Function('module', 'exports', 'require', outputFiles[0].text)(loaded, loaded.exports, createRequire(import.meta.url));
  return loaded.exports;
}
