import assert from 'node:assert/strict';
import test from 'node:test';
import { loadVideo, T } from './helpers/load-video.mjs';

const { decodeSubtitleFile, parseSubtitleFile, SaveManager, ProjectManager, EditorCore, RemoveMediaAssetCommand, AddMediaAssetCommand, BatchCommand, IndexedDBAdapter, storageService, collectAudioClips } = await loadVideo(`
export { decodeSubtitleFile, parseSubtitleFile } from '@/subtitles/parse';
export { SaveManager } from '@/core/managers/save-manager';
export { ProjectManager } from '@/core/managers/project-manager';
export { EditorCore } from '@/core';
export { RemoveMediaAssetCommand, AddMediaAssetCommand } from '@/commands/media';
export { BatchCommand } from '@/commands/batch-command';
export { IndexedDBAdapter } from '@/services/storage/indexeddb-adapter';
export { storageService } from '@/services/storage/service';
export { collectAudioClips } from '@/media/audio';
`);
const quiet = (t) => t.mock.method(console, 'error', () => {});
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test('자막 파일의 글자 표현을 알아본다', () => {
  const read = (...bytes) => decodeSubtitleFile({ bytes: Uint8Array.from(bytes) });
  assert.equal(read(...Buffer.from('안녕')), '안녕');
  assert.equal(read(0xef, 0xbb, 0xbf, ...Buffer.from('안녕')), '안녕');
  assert.equal(read(0xbe, 0xc8, 0xb3, 0xe7), '안녕');
  assert.equal(read(0xff, 0xfe, ...Buffer.from('안녕', 'utf16le')), '안녕');
});

test('SRT의 한 자리 시간과 좌표를 읽고 서식 태그만 지운다', () => {
  const { captions, skippedCueCount } = parseSubtitleFile({ fileName: '자막.SRT', input: '1\n0:00:01,000 --> 0:00:02,500 X1:10 Y1:20\n<i>기울임</i> <font color="#f00">색</font> {\\an8}a<b <안내> {웃음}\n \n2\n00:00:03.000 --> 00:00:04.000\n둘째\n\n3\n잘못된 시간\n셋째' });
  assert.deepEqual(captions, [{ text: '기울임 색 a<b <안내> {웃음}', startTime: 1, duration: 1.5 }, { text: '둘째', startTime: 3, duration: 1 }]);
  assert.equal(skippedCueCount, 1);
});

function saver(save) {
  const project = { active: {}, getActiveOrNull: () => project.active, getIsLoading: () => false, getMigrationState: () => ({ isMigrating: false }), saveCurrentProject: save };
  return { project, save: new SaveManager({ editor: { project }, debounceMs: 5 }) };
}

test('저장에 실패하면 알리고 저장할 것이 남은 상태로 둔다', async (t) => {
  quiet(t);
  let full = true;
  const { save } = saver(async () => { if (full) throw new Error('QuotaExceededError'); });
  assert.equal(await save.flush(), false);
  assert.equal(save.getIsDirty(), true);
  full = false;
  assert.equal(await save.flush(), true);
  assert.equal(save.getIsDirty(), false);
});

test('flush는 하고 있던 저장을 기다린 뒤 그사이 고친 것까지 저장한다', async () => {
  let content = 'a'; const saved = [];
  const { save } = saver(async () => { const now = content; await wait(20); saved.push(now); });
  const first = save.flush();
  await wait(5); content = 'b';
  assert.equal(await save.flush(), true);
  await first;
  assert.deepEqual(saved, ['a', 'b']);
});

test('영상을 닫은 뒤나 바꾸는 중에는 저장하지 않는다', async () => {
  let count = 0;
  const { save, project } = saver(async () => { count++; });
  save.markDirty(); project.active = null; await wait(20);
  assert.equal(count, 0); assert.equal(save.getIsDirty(), false);
  project.active = {}; save.markDirty(); save.pause(); await wait(20);
  assert.equal(count, 0, '장면이 비어 있는 동안 저장하면 빈 영상으로 덮입니다');
  save.resume(); await wait(20); assert.equal(count, 1);
});

test('저장하는 사이 바꾼 설정과 이름을 되돌리지 않고, 연 영상의 이름은 지금 내용에 바꾼다', async (t) => {
  let finish; const written = [];
  t.mock.method(storageService, 'saveProject', ({ project }) => { written.push(project); return new Promise((done) => { finish = done; }); });
  const manager = new ProjectManager({ scenes: { getScenes: () => [] }, save: { markDirty() {} } });
  manager.setActiveProject({ project: { metadata: { id: 'p', name: '옛 이름' }, scenes: [], settings: { fps: 30 } } });
  const saving = manager.saveCurrentProject();
  manager.setActiveProject({ project: { ...manager.getActive(), settings: { fps: 60 } } });
  await manager.renameProject({ id: 'p', name: '새 이름' });
  finish(); await saving;
  assert.deepEqual([manager.getActive().settings.fps, manager.getActive().metadata.name, manager.getSavedProjects()[0].name], [60, '새 이름', '새 이름']);
  assert.equal(written.length, 1);
});

test('저장하지 못한 편집이 있으면 다른 영상으로 넘어가지 않는다', async (t) => {
  let loaded = 0; t.mock.method(storageService, 'loadProject', async () => { loaded++; return null; });
  const manager = new ProjectManager({ save: { flush: async () => false, pause: () => assert.fail('비우기 시작하면 안 됩니다') } });
  const project = { metadata: { id: 'p', name: '고치던 영상' }, scenes: [], settings: {} };
  manager.setActiveProject({ project });
  await assert.rejects(manager.loadProject({ id: '다른 영상' }), /「고치던 영상」/);
  await assert.rejects(manager.createNewProject({ name: '새 영상' }), /「고치던 영상」/);
  await manager.loadProject({ id: 'p' });
  assert.equal(manager.getActive(), project); assert.equal(loaded, 0);
});

test('대표 그림을 그리지 못해도 편집은 먼저 저장하고, 저장하지 못하면 알린다', async (t) => {
  quiet(t);
  const order = []; let ok = true;
  const manager = new ProjectManager({ save: { flush: async () => { order.push('저장'); return ok; } }, scenes: { getActiveScene: () => { order.push('그림'); throw new Error('그래픽 장치가 멈춤'); } } });
  manager.setActiveProject({ project: { metadata: { id: 'p' }, scenes: [], settings: {} } });
  assert.equal(await manager.prepareExit(), true); assert.deepEqual(order, ['저장', '그림']);
  ok = false; assert.equal(await manager.prepareExit(), false); assert.deepEqual(order, ['저장', '그림', '저장']);
});

test('복제하다 공간이 모자라면 쓰던 파일이 모두 끝난 뒤에 치운다', async (t) => {
  quiet(t);
  const log = [];
  t.mock.method(storageService, 'loadProject', async () => ({ project: { metadata: { id: 'p', name: '원본' }, scenes: [] } }));
  t.mock.method(storageService, 'loadAllMediaAssets', async () => [{ id: '큰 파일' }, { id: '넘친 파일' }]);
  t.mock.method(storageService, 'saveMediaAsset', async ({ mediaAsset }) => { if (mediaAsset.id === '넘친 파일') throw new Error('공간 부족'); await wait(20); log.push('다 씀'); });
  t.mock.method(storageService, 'deleteProjectMedia', async () => { log.push('치움'); throw new Error('잠긴 폴더'); });
  t.mock.method(storageService, 'saveProject', async () => log.push('목록에 올림'));
  await assert.rejects(new ProjectManager({}).duplicateProjects({ ids: ['p'] }), /공간 부족/);
  assert.deepEqual(log, ['다 씀', '치움']);
});

test('커밋에서 취소된 저장은 실패로 알린다', async (t) => {
  let commit = true;
  const store = { put() { queueMicrotask(() => (commit ? transaction.oncomplete() : transaction.onabort())); } };
  const transaction = { error: Object.assign(new Error('full'), { name: 'QuotaExceededError' }), objectStore: () => store };
  let opened = 0;
  globalThis.indexedDB = { open() { opened++; const request = { result: { transaction: () => transaction } }; queueMicrotask(() => request.onsuccess()); return request; } };
  t.after(() => { delete globalThis.indexedDB; });
  const adapter = new IndexedDBAdapter({ dbName: 'x', storeName: 's' });
  await adapter.set({ key: 'a', value: {} });
  commit = false;
  await assert.rejects(adapter.set({ key: 'a', value: {} }), { name: 'QuotaExceededError' });
  assert.equal(opened, 1, '연결 하나를 함께 씁니다');
});

function fakeEditor(t, assets) {
  const track = (id, mediaIds) => ({ id, elements: mediaIds.map((mediaId) => ({ id: `${id}-${mediaId}`, type: 'video', mediaId })) });
  const state = { assets, tracks: { overlay: [track('o', ['b'])], main: track('m', ['a', 'c']), audio: [] } };
  t.mock.method(EditorCore, 'getInstance', () => ({
    media: { getAssets: () => state.assets, setAssets: ({ assets }) => { state.assets = assets; } },
    scenes: { getActiveScene: () => ({ tracks: state.tracks }) },
    timeline: { updateTracks: (tracks) => { state.tracks = tracks; } },
    project: { getActiveOrNull: () => null, ratchetFpsForImportedMedia: () => null },
  }));
  return state;
}

test('파일 여럿을 빼고 새로 불러온 뒤 취소해도 모두 남는다', (t) => {
  const listed = [];
  t.mock.method(storageService, 'unlistMediaAsset', async ({ id }) => { listed.push(`-${id}`); });
  t.mock.method(storageService, 'listMediaAsset', async ({ mediaAsset }) => { listed.push(`+${mediaAsset.id}`); });
  const revoked = t.mock.method(URL, 'revokeObjectURL', () => {});
  const state = fakeEditor(t, ['a', 'b', 'c'].map((id) => ({ id, url: `blob:${id}` })));
  const before = state.tracks;
  const command = new BatchCommand(['a', 'b'].map((assetId) => new RemoveMediaAssetCommand({ projectId: 'p', assetId })));
  command.execute();
  assert.deepEqual(state.tracks.main.elements.map((e) => e.mediaId), ['c']);
  state.assets = [...state.assets, { id: 'new', url: 'blob:new' }];
  command.undo();
  assert.deepEqual(state.assets.map((a) => a.id), ['a', 'b', 'c', 'new']);
  assert.equal(state.tracks, before);
  assert.deepEqual(listed, ['-a', '-b', '+b', '+a']);
  assert.equal(revoked.mock.callCount(), 0, '주소를 거두면 되살린 파일을 읽지 못합니다');
});

test('붙인 파일을 저장이 끝나기 전에 취소해도 목록에 남지 않는다', async (t) => {
  const order = [];
  t.mock.method(storageService, 'saveMediaAsset', async () => { await wait(10); order.push('저장'); });
  t.mock.method(storageService, 'unlistMediaAsset', async () => { order.push('빼기'); });
  const state = fakeEditor(t, []);
  const command = new AddMediaAssetCommand({ projectId: 'p', asset: { name: 'x', type: 'image' } });
  command.execute(); state.assets = [...state.assets, { id: 'later' }]; command.undo(); await wait(30);
  assert.deepEqual([order, state.assets.map((a) => a.id)], [['저장', '빼기'], ['later']]);
});

test('파일 정보에 fps와 소리 여부가 남고, 목록에 없는 원본만 치운다', async (t) => {
  const files = new Map(); const list = new Map();
  const adapter = (map, extra) => ({ get: async (k) => map.get(k) ?? null, set: async ({ key, value }) => { map.set(key, value); await extra?.(key); }, remove: async (k) => { map.delete(k); }, list: async () => [...map.keys()] });
  // 원본을 다 쓰고 목록에 올리기 직전에 치우기가 끼어드는 경우입니다.
  const adapters = { mediaMetadataAdapter: adapter(list), mediaAssetsAdapter: adapter(files, () => storageService.removeUnlistedMediaFiles({ projectId: 'p' })) };
  t.mock.method(storageService, 'getProjectMediaAdapters', () => adapters);
  files.set('gone', {});
  await storageService.saveMediaAsset({ projectId: 'p', mediaAsset: { id: 'v', name: 'v.mp4', type: 'video', file: new File(['x'], 'v.mp4', { type: 'video/mp4' }), fps: 30, hasAudio: false } });
  assert.deepEqual([...files.keys()], ['v']);
  const { fps, hasAudio } = await storageService.loadMediaAsset({ projectId: 'p', id: 'v' });
  assert.deepEqual([fps, hasAudio], [30, false]);
  list.set('v', { id: 'v', name: 'v.mp4', type: 'video' });
  assert.equal((await storageService.loadMediaAsset({ projectId: 'p', id: 'v' })).hasAudio, undefined, '예전에 저장한 파일도 열립니다');
});

test('주소로 가져온 소리도 초 단위로 재생한다', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('x'));
  const element = { id: 'e', type: 'audio', sourceType: 'library', sourceUrl: 'http://x/a.mp3', name: 'a', startTime: 2 * T, duration: 3 * T, trimStart: T, trimEnd: 0, params: {} };
  const [clip] = await collectAudioClips({ tracks: { overlay: [], main: { type: 'video', elements: [] }, audio: [{ type: 'audio', elements: [element] }] }, mediaAssets: [] });
  assert.deepEqual([clip.startTime, clip.duration, clip.trimStart], [2, 3, 1]);
});
