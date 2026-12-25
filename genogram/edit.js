import { connectionKindOf, createConnection, createNode, nextIdOf, nodeKindOf, validateEditableProject_ } from './engine.js';
import { centerOf, fitBoundary, layoutProject, membersOf } from './layout.js';

export const emptyProject = () => ({ schemaVersion: 2, nodes: [], connections: [], nextId: 1, scale: 1, pan: { x: 0, y: 0 }, auto: true, legend: true });

export const peopleOf = (project) => project.nodes.filter((node) => nodeKindOf(node) === 'person');
const linksOf = (project, kind) => project.connections.filter((link) => connectionKindOf(link) === kind);
const nameOf = (node) => node.name || '이름 없는 사람';

/** 파일이나 웹앱 JSON을 읽습니다. 쓸 수 없는 내용이면 이유를 담아 던집니다. */
export function readProject(text) {
  let value;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('가계도 파일의 내용이 손상되었습니다.');
  }
  if (!Array.isArray(value?.nodes) && Array.isArray(value?.data?.nodes)) value = value.data;
  if (!Array.isArray(value?.nodes) || !Array.isArray(value.connections)) throw new Error('가계도 파일이 아닙니다.');
  const project = { ...emptyProject(), auto: false, ...value };
  if (!project.nodes.length) return { ...project, connections: [] };
  project.nextId = Math.max(Number(project.nextId) || 1, nextIdOf(project.nodes, project.connections));
  const checked = validateEditableProject_(project);
  if (!checked.success) throw new Error(checked.message);
  return checked.data;
}

/** 사본에 change를 적용하고 관계가 맞는지 확인합니다. 어긋나면 던지므로 원래 가계도는 그대로 남습니다. */
export function changed(project, change) {
  const next = structuredClone(project);
  const result = change(next) ?? next;
  if (!result.nodes.length) return { ...result, connections: [] };
  result.nextId = Math.max(Number(result.nextId) || 1, nextIdOf(result.nodes, result.connections));
  const checked = validateEditableProject_(result);
  if (!checked.success) throw new Error(checked.message.replace('현재 가계도를 안전하게 읽지 못했습니다: ', ''));
  return checked.data;
}

const newId = (project, prefix) => `${prefix}-${project.nextId = Math.max(project.nextId, nextIdOf(project.nodes, project.connections))}`;

export function addNode(project, kind, values = {}) {
  const node = { ...createNode(kind, newId(project, kind === 'person' ? 'node' : kind), project.nodes), ...values };
  project.nodes.push(node);
  project.nextId++;
  return node;
}

export function addLink(project, kind, values) {
  const link = { ...createConnection(kind, newId(project, 'conn')), ...values };
  project.connections.push(link);
  project.nextId++;
  return link;
}

const partnerLinks = (project, id) => linksOf(project, 'partnership').filter(({ source, target }) => source === id || target === id);
const isFree = (project, x, y) => peopleOf(project).every((node) => {
  const at = centerOf(node);
  return Math.abs(at.x - x) >= 90 || Math.abs(at.y - y) >= 90;
});

function placeNear(project, node, x, y) {
  let shift = 0;
  const others = { nodes: project.nodes.filter((other) => other !== node) };
  while (!isFree(others, x + shift, y) && Math.abs(shift) < 3000) shift = shift > 0 ? -shift : -shift + 110;
  node.x = x + shift - 20;
  node.y = y - 20;
}

const tidy = (project) => project.auto ? layoutProject(project) : project;

/** 고른 사람의 배우자·자녀·부모를 새로 만들어 잇습니다. */
export function addRelative(project, id, role) {
  const base = project.nodes.find((node) => node.id === id);
  const { x, y } = centerOf(base);
  if (role === 'spouse') {
    const gender = { male: 'female', female: 'male' }[base.gender] ?? 'unknown';
    const made = addNode(project, 'person', { name: '', gender });
    placeNear(project, made, x + (gender === 'male' ? -124 : 124), y);
    addLink(project, 'partnership', { source: id, target: made.id });
    return { project: tidy(project), id: made.id };
  }
  if (role === 'child') {
    const partner = partnerLinks(project, id).find(({ status }) => status === 'married' || status === 'cohabitation') ?? partnerLinks(project, id)[0];
    const other = partner && project.nodes.find((node) => node.id === (partner.source === id ? partner.target : partner.source));
    const made = addNode(project, 'person', { name: '' });
    placeNear(project, made, other ? (x + centerOf(other).x) / 2 : x, y + 176);
    addLink(project, 'parentChild', { parents: other ? [id, other.id] : [id], child: made.id });
    return { project: tidy(project), id: made.id };
  }
  if (linksOf(project, 'parentChild').some(({ child }) => child === id)) throw new Error(`${nameOf(base)}의 부모가 이미 있습니다.`);
  const father = addNode(project, 'person', { name: '', gender: 'male' });
  placeNear(project, father, x - 62, y - 176);
  const mother = addNode(project, 'person', { name: '', gender: 'female' });
  placeNear(project, mother, centerOf(father).x + 124, y - 176);
  addLink(project, 'partnership', { source: father.id, target: mother.id });
  addLink(project, 'parentChild', { parents: [father.id, mother.id], child: id });
  return { project: tidy(project), id: father.id };
}

/** 고른 것들로 만들 수 있는 관계 */
export function possibleLinks(project, ids) {
  const nodes = ids.map((id) => project.nodes.find((node) => node.id === id)).filter(Boolean);
  if (nodes.length !== ids.length || nodes.some((node) => ['boundary', 'note'].includes(nodeKindOf(node)))) return [];
  const people = nodes.filter((node) => nodeKindOf(node) === 'person');
  if (nodes.length === 2 && people.length === 2) {
    return [
      { label: '부부·동반자', kind: 'partnership', values: { source: ids[0], target: ids[1] } },
      { label: `${nameOf(nodes[1])}: ${nameOf(nodes[0])}의 자녀`, kind: 'parentChild', values: { parents: [ids[0]], child: ids[1] } },
      { label: '정서 관계', kind: 'resource', values: { source: ids[0], target: ids[1], dynamic: 'close' } },
    ];
  }
  if (nodes.length === 2) return [{ label: '선으로 잇기', kind: 'resource', values: { source: ids[0], target: ids[1], flow: 'none' } }];
  if (nodes.length === 3 && people.length === 3) {
    return [{ label: `${nameOf(nodes[2])}: 앞서 고른 두 사람의 자녀`, kind: 'parentChild', values: { parents: ids.slice(0, 2), child: ids[2] } }];
  }
  return [];
}

export function removeItems(project, ids) {
  const gone = new Set(ids);
  project.nodes = project.nodes.filter(({ id }) => !gone.has(id));
  const seen = new Set();
  project.connections = project.connections.filter((link) => {
    if (gone.has(link.id)) return false;
    if (connectionKindOf(link) !== 'parentChild') return !gone.has(link.source) && !gone.has(link.target);
    // 부모 한 사람만 지우면 남은 부모와는 계속 이어 둡니다.
    link.parents = link.parents.filter((id) => !gone.has(id));
    const key = `${[...link.parents].sort().join('|')}>${link.child}`;
    if (!link.parents.length || gone.has(link.child) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function householdsOf(project) {
  const people = peopleOf(project);
  return project.nodes.filter((node) => nodeKindOf(node) === 'boundary')
    .map((node) => ({ id: node.id, name: node.name, members: membersOf(node, people).map(({ id }) => id) }));
}

/** 경계를 구성원에 맞춰 다시 그립니다. households는 옮기기 전에 구해 둔 구성원입니다. */
export function refit(project, households, moved) {
  const people = peopleOf(project);
  for (const { id, members } of households) {
    const node = project.nodes.find((item) => item.id === id);
    const inside = people.filter((person) => members.includes(person.id));
    if (!node || !inside.length || moved.has(id)) continue;
    const now = membersOf(node, people).map((person) => person.id);
    const same = now.length === inside.length && now.every((item) => members.includes(item));
    if (same && !inside.some((person) => moved.has(person.id))) continue;
    fitBoundary(node, inside, people);
  }
}

export function setMembers(project, id, members) {
  const people = peopleOf(project);
  if (!members.length) return removeItems(project, [id]);
  fitBoundary(project.nodes.find((node) => node.id === id), people.filter((person) => members.includes(person.id)), people);
}
