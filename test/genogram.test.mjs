import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { genogramHost } from '../build/genogram.mjs';
import { createProject, editProject, maskNumbers } from '../genogram/ai.js';
import { addLink, addNode, addRelative, changed, emptyProject, householdsOf, readProject, refit, removeItems, setMembers } from '../genogram/edit.js';
import {
  applyFamilyTreeEditPlan_, containsResidentRegistrationNumber_, editPrompt, generationPrompt, isInsideBoundary, nodeKindOf,
  normalizeFamilyTreeDraft_, validateEditableProject_,
} from '../genogram/engine.js';
import { layoutProject } from '../genogram/layout.js';
import { drawProject, exportSvg, legendItems } from '../genogram/render.js';

const person = (id, name, gender, age, extra) => ({ id, name, gender, age: String(age), isClient: false, isDeceased: false, deathDate: '', generation: -1, order: -1, ...extra });
const child = (parents, id) => ({ id: `c-${id}`, parents, child: id, childType: 'biological', dynamic: 'normal' });
// 조손가정: 부모 세대를 사이에 두고 할머니와 손주만 함께 삽니다.
const draft = () => ({
  title: '조손가정',
  people: [
    person('gm', '김복순', 'female', 74), person('gf', '김영수', 'male', '', { isDeceased: true, deathDate: '2015' }),
    person('fa', '김철민', 'male', 42), person('mo', '이수정', 'female', 39), person('au', '김미영', 'female', 45),
    person('ct', '김하늘', 'female', 11, { isClient: true }), person('br', '김바다', 'male', 8),
  ],
  partnerships: [
    { id: 'm1', source: 'gm', target: 'gf', status: 'married', eventDate: '', dynamic: 'normal' },
    { id: 'm2', source: 'fa', target: 'mo', status: 'divorce', eventDate: '2019', dynamic: 'conflict' },
  ],
  parentChild: [child(['gm', 'gf'], 'fa'), child(['gm', 'gf'], 'au'), child(['fa', 'mo'], 'br'), child(['fa', 'mo'], 'ct')],
  systems: [{ id: 's1', name: '원주지역아동센터', side: 'right', shape: 'circle', width: 90, height: 80 }],
  resourceLinks: [
    { id: 'r1', source: 's1', target: 'ct', dynamic: 'close', flow: 'target' },
    { id: 'r2', source: 'gm', target: 'ct', dynamic: 'close', flow: 'none' },
    { id: 'r3', source: 'au', target: 'ct', dynamic: 'normal', flow: 'none' },
  ],
  boundaries: [{ id: 'b1', name: '동거가구', members: ['gm', 'ct', 'br'], padding: 60, shape: 'rounded' }],
  notes: [], styleOverrides: [], warnings: [],
});
const build = (source) => {
  const made = normalizeFamilyTreeDraft_(source);
  assert.equal(made.success, true, made.message);
  return { ...made, data: layoutProject(made.data) };
};
const named = (project, name) => project.nodes.find((node) => node.name === name);
const insideNames = (project, name) => project.nodes
  .filter((node) => nodeKindOf(node) === 'person' && isInsideBoundary(node, named(project, name))).map((node) => node.name).sort();

test('AI가 준 가족 정보를 세대에 맞게 배치하고 저장할 수 있는 형식으로 만든다', () => {
  const { data } = build(draft());
  assert.equal(validateEditableProject_(data).success, true);
  const [grandmother, father, mother, sister, brother] = ['김복순', '김철민', '이수정', '김하늘', '김바다'].map((name) => named(data, name));
  assert.ok(grandmother.y < father.y && father.y < sister.y);
  assert.equal(father.y, mother.y);
  assert.ok(father.x < mother.x, '남편을 왼쪽에 둔다');
  assert.ok(sister.x < brother.x, '나이가 많은 형제가 왼쪽에 온다');
});

test('동거가구 경계에는 함께 사는 사람만 들어간다', () => {
  const { data } = build(draft());
  assert.deepEqual(insideNames(data, '동거가구'), ['김바다', '김복순', '김하늘']);
  assert.deepEqual(insideNames(layoutProject(data), '동거가구'), ['김바다', '김복순', '김하늘'], '다시 정렬해도 같다');
});

test('여러 가족 구조에서 사람이 겹치지 않고 경계가 구성원을 바꾸지 않는다', () => {
  let seed = 7;
  const random = (limit) => { seed = (seed * 48271) % 2147483647; return seed % limit; };
  for (let round = 0; round < 40; round++) {
    const source = { ...draft(), people: [], partnerships: [], parentChild: [], systems: [], resourceLinks: [], boundaries: [] };
    let row = [['a1', 'a2'], ['b1', 'b2']];
    let count = 0;
    row.flat().forEach((id, index) => source.people.push(person(id, id, index % 2 ? 'female' : 'male', 80 - index)));
    for (let depth = 0; depth < 2; depth++) {
      const next = [];
      for (const [a, b] of row) {
        source.partnerships.push({ id: `m-${a}`, source: a, target: b, status: random(3) ? 'married' : 'divorce', eventDate: '', dynamic: 'normal' });
        for (let index = random(3) + 1; index > 0; index--) {
          const id = `k${count++}`;
          source.people.push(person(id, id, random(2) ? 'male' : 'female', 50 - depth * 25 - index));
          source.parentChild.push(child([a, b], id));
          next.push(id);
        }
      }
      row = [];
      while (next.length > 1 && row.length < 2) row.push([next.shift(), next.pop()]);
      // 형제끼리 부부가 되지 않게 한쪽은 새 사람으로 바꿉니다.
      row = row.map(([a]) => { const id = `w${count++}`; source.people.push(person(id, id, 'female', 30)); return [a, id]; });
    }
    for (const [a, b] of row) source.partnerships.push({ id: `m-${a}`, source: a, target: b, status: 'married', eventDate: '', dynamic: 'normal' });
    const members = source.people.map(({ id }) => id).filter(() => random(3) === 0);
    if (members.length) source.boundaries.push({ id: 'home', name: '집', members, padding: 40, shape: 'rounded' });
    const { data } = build(source);
    const people = data.nodes.filter((node) => nodeKindOf(node) === 'person');
    for (const a of people) for (const b of people) {
      if (a !== b) assert.ok(Math.abs(a.x - b.x) >= 100 || Math.abs(a.y - b.y) >= 100, `${round}: ${a.name}, ${b.name}`);
    }
    if (members.length) assert.deepEqual(insideNames(data, '집'), [...members].sort(), `${round}번째 가족`);
  }
});

test('부모와 이어지지 않은 조부모도 윗줄에 놓고, 모르는 나이는 비워 둔다', () => {
  const source = draft();
  source.parentChild = source.parentChild.filter(({ parents }) => !parents.includes('gm'));
  const generation = { gm: 0, gf: 0, fa: 1, mo: 1, au: 1, ct: 2, br: 2 };
  for (const item of source.people) item.generation = generation[item.id];
  source.people[1].age = '-1';
  const { data } = build(source);
  assert.equal(named(data, '김영수').age, '');
  for (const project of [data, layoutProject(data)]) {
    assert.ok(named(project, '김복순').y < named(project, '김철민').y);
    assert.equal(named(project, '김미영').y, named(project, '김철민').y);
  }
});

test('사람 사이의 정서 관계는 받아들이고 의미 없는 연결은 뺀다', () => {
  const { data, warnings } = build(draft());
  assert.equal(data.connections.filter(({ type }) => type === 'resource').length, 2);
  assert.ok(warnings.some((text) => text.includes('r3')));
});

test('수정 명령은 말한 것만 바꾸고 없는 사람을 가리키면 아무것도 바꾸지 않는다', () => {
  const { data } = build(draft());
  const sister = named(data, '김하늘');
  const { data: next, changes } = applyFamilyTreeEditPlan_(data, {
    summary: '나이 수정과 고모 관계 추가',
    nodeOperations: [{ action: 'update', id: sister.id, kind: 'person', changes: [{ field: 'age', value: '12' }] }],
    connectionOperations: [{ action: 'add', id: 'new-conn-1', kind: 'resource', changes: [
      { field: 'source', value: named(data, '김미영').id }, { field: 'target', value: sister.id }, { field: 'dynamic', value: 'conflict' }] }],
    warnings: [],
  });
  assert.equal(named(next, '김하늘').age, '12');
  assert.equal(changes.connectionsAdded, 1);
  assert.deepEqual(named(next, '김복순'), named(data, '김복순'));
  assert.throws(() => applyFamilyTreeEditPlan_(data, {
    nodeOperations: [{ action: 'delete', id: 'node-999', kind: 'person', changes: [] }], connectionOperations: [],
  }), /존재하지 않는/);
});

test('그림에는 쓰인 기호의 범례만 붙고 이름은 태그로 해석되지 않는다', () => {
  const source = draft();
  source.people[5].name = '<script>&"';
  const { data } = build(source);
  const names = legendItems(data).map(({ name }) => name);
  assert.ok(names.includes('이혼') && names.includes('갈등') && names.includes('대상자'));
  assert.ok(!names.includes('입양') && !names.includes('동거'));
  const { svg } = exportSvg(data);
  assert.doesNotMatch(svg, /<script|NaN|undefined/);
  assert.equal(drawProject(data).length, data.nodes.length + data.connections.length);
});

test('지시문은 자료를 문자열로 감싸고 주민등록번호를 알아본다', () => {
  assert.match(generationPrompt('어머니 "김씨"').user, /어머니 \\"김씨\\"/);
  const { data } = build(draft());
  assert.match(editPrompt('나이 수정', data, [], ['앞선 요청']).user, /"recentRequests":\["앞선 요청"\]/);
  assert.equal(containsResidentRegistrationNumber_('900101-1234567'), true);
  assert.equal(containsResidentRegistrationNumber_('2019-05-01 010-1234-5678'), false);
});

const byName = (project, name) => project.nodes.find((node) => node.name === name).id;

test('배우자·자녀·부모를 이어서 추가하고, 있을 수 없는 관계는 막는다', () => {
  let project = changed(emptyProject(), (next) => { addNode(next, 'person', { name: '나', gender: 'female' }); });
  const me = byName(project, '나');
  const grow = (id, role) => {
    let made;
    project = changed(project, (next) => { const result = addRelative(next, id, role); made = result.id; return result.project; });
    return made;
  };
  const spouse = grow(me, 'spouse');
  const first = grow(me, 'child');
  grow(first, 'child');
  grow(me, 'parents');
  assert.equal(project.nodes.length, 6);
  assert.equal(project.nodes.find(({ id }) => id === spouse).gender, 'male');
  assert.deepEqual([...project.connections.find((link) => link.child === first).parents].sort(), [me, spouse].sort());
  assert.throws(() => grow(me, 'parents'), /부모가 이미/);
  assert.throws(() => changed(project, (next) => { addLink(next, 'parentChild', { parents: [first], child: me }); }), /순환/);
});

test('부모 한 사람을 지워도 남은 부모와 자녀는 이어져 있다', () => {
  const { data } = build(draft());
  const mother = byName(data, '이수정');
  const next = changed(data, (project) => { removeItems(project, [mother]); });
  const links = next.connections.filter((link) => link.type === 'child' && link.child === byName(next, '김하늘'));
  assert.deepEqual(links.map(({ parents }) => parents), [[byName(next, '김철민')]]);
  assert.ok(next.connections.every((link) => link.source !== mother && link.target !== mother));
});

test('가구원을 옮겨도 함께 사는 사람은 그대로이다', () => {
  const { data } = build(draft());
  const brother = byName(data, '김바다');
  const next = changed(data, (project) => {
    const households = householdsOf(project);
    project.nodes.find(({ id }) => id === brother).x += 260;
    refit(project, households, new Set([brother]));
  });
  assert.deepEqual(insideNames(next, '동거가구'), ['김바다', '김복순', '김하늘']);
  const [home] = householdsOf(next);
  const without = changed(next, (project) => setMembers(project, home.id, home.members.filter((id) => id !== brother)));
  assert.deepEqual(insideNames(without, '동거가구'), ['김복순', '김하늘']);
});

test('웹앱에서 저장한 JSON을 읽고, 가계도가 아닌 파일은 거절한다', () => {
  const { data } = build(draft());
  assert.equal(readProject(JSON.stringify(data)).nodes.length, data.nodes.length);
  assert.equal(readProject(JSON.stringify(emptyProject())).nodes.length, 0);
  assert.throws(() => readProject('{'), /손상/);
  assert.throws(() => readProject('{"a":1}'), /가계도 파일이 아닙니다/);
});

test('주민등록번호와 전화번호를 지우고 AI에 보낸다', async () => {
  assert.equal(maskNumbers('900101-1234567, 010-1234-5678, 2019-05-01, 74세'), '[주민등록번호 삭제], [전화번호 삭제], 2019-05-01, 74세');
  const sent = [];
  const { project } = await createProject(async (prompt) => { sent.push(prompt.user); return JSON.stringify(draft()); }, '할머니 010-1234-5678');
  assert.doesNotMatch(sent[0], /1234/);
  project.nodes[0].name = '900101-1234567';
  await editProject(async (prompt) => {
    sent.push(prompt.user);
    return JSON.stringify({ summary: '', nodeOperations: [], connectionOperations: [], warnings: [] });
  }, '확인', project, [], []);
  assert.doesNotMatch(sent[1], /900101/);
});

test('AI가 잘못된 답을 주면 한 번 더 묻고, 그래도 안 되면 알린다', async () => {
  let count = 0;
  const made = await createProject(async ({ user }) => {
    if (count++) assert.match(user, /앞선 응답은 쓸 수 없었습니다/);
    return count === 1 ? '죄송합니다.' : JSON.stringify(draft());
  }, '가족');
  assert.equal(made.counts.people, 7);
  await assert.rejects(createProject(async () => '모르겠습니다.', '가족'), /바꾸지 못했습니다/);
  await assert.rejects(createProject(async () => { throw new Error('연결 끊김'); }, '가족'), /연결 끊김/);
});

// 앱에 들어가는 모습 그대로, 문자열로 바꾼 함수를 가짜 Electron에서 돌립니다.
function openTab({ file, picked, answers = [] } = {}) {
  const handlers = {};
  const log = { asked: [], files: [], titles: [], code: [] };
  class WebContentsView {
    constructor() {
      this.webContents = {
        id: 7, mainFrame: {}, once: () => {}, on: () => {}, setWindowOpenHandler: () => {}, loadURL: async () => {}, send: () => {},
        isDestroyed: () => false, isCrashed: () => false, executeJavaScript: async (code) => { log.code.push(code); return true; },
      };
    }
  }
  const host = new Function(`return ${genogramHost.toString()}`)()({
    electron: {
      WebContentsView, clipboard: {}, nativeImage: {},
      ipcMain: { handle: (name, run) => { handlers[name] = run; }, on: (name, run) => { handlers[name] = run; } },
      dialog: { showMessageBox: async (options) => { log.asked.push(options); return { response: answers.shift() }; } },
    },
    fs, path, preload: '', address: () => '', windowOf: () => null,
    onFile: (_, target) => log.files.push(target), onTitle: (_, title) => log.titles.push(title),
    saveDialog: async () => picked ? { filePath: picked } : { canceled: true }, openDialog: async () => ({ canceled: true }),
    write: async (target, data) => fs.writeFileSync(target, data), readText: async () => ({}), model: () => ({ ok: false }),
  });
  const contents = host.createView(file).webContents;
  const call = (name, value) => handlers[`park:genogram-${name}`]({ sender: contents, senderFrame: contents.mainFrame }, value);
  return { host, contents, call, log, handlers };
}

test('가계도 파일을 저장하고, 다른 곳에서 바뀐 파일은 묻고 덮어쓴다', async () => {
  const folder = fs.mkdtempSync(path.join(tmpdir(), 'genogram-'));
  try {
    const target = path.join(folder, '가족.genogram');
    const tab = openTab({ picked: path.join(folder, '가족') });
    assert.deepEqual(await tab.call('save', { text: '1', name: '' }), { ok: true, name: '가족' });
    assert.deepEqual(tab.log.files, [target]);
    await tab.call('save', { text: '2' });
    assert.equal(tab.log.asked.length, 0);

    fs.writeFileSync(target, '남이 바꿈');
    fs.utimesSync(target, new Date(), new Date(Date.now() + 5000));
    const other = openTab({ file: target, answers: [2] });
    assert.equal((await other.call('load')).text, '남이 바꿈');
    fs.utimesSync(target, new Date(), new Date(Date.now() + 9000));
    assert.deepEqual(await other.call('save', { text: '3' }), { ok: false });
    assert.equal(fs.readFileSync(target, 'utf8'), '남이 바꿈');
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
});

test('바꾼 내용이 있을 때만 닫기 전에 묻고, 취소하면 닫지 않는다', async () => {
  const tab = openTab({ answers: [2, 1, 0] });
  assert.equal(await tab.host.requestClose(tab.contents), true);
  tab.call('state', { dirty: true, title: '우리 가족' });
  assert.deepEqual(tab.log.titles, ['우리 가족']);
  assert.equal(tab.host.isDirty(7), true);
  assert.equal(await tab.host.requestClose(tab.contents), false);
  assert.equal(await tab.host.requestClose(tab.contents), true);
  assert.equal(tab.log.code.length, 0);
  assert.equal(await tab.host.requestClose(tab.contents), true);
  assert.match(tab.log.code[0], /run\("save"\)/);
  assert.throws(() => tab.handlers['park:genogram-ai']({ sender: { id: 99 } }), /가계도 탭에서만/);
});
