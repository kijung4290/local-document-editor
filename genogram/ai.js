import {
  applyFamilyTreeEditPlan_, briefingPrompt, connectionKindOf, editPrompt, generationPrompt, nodeKindOf, normalizeFamilyTreeDescription_,
  normalizeFamilyTreeDraft_, parseModelJson_, summarizeEditableProject_, validateEditableProject_,
} from './engine.js';
import { centerOf, layoutProject } from './layout.js';

export const maxInput = 30000;

/** 주민등록번호와 전화번호는 AI로 보내기 전에 지웁니다. */
export function maskNumbers(text) {
  return String(text)
    .replace(/(^|\D)\d{6}\s*-?\s*[1-8]\d{6}(?!\d)/g, '$1[주민등록번호 삭제]')
    .replace(/(^|\D)0\d{1,2}[-. )]*\d{3,4}[-. ]?\d{4}(?!\d)/g, '$1[전화번호 삭제]');
}

/** AI에 보내는 사본. 소수 좌표를 반올림하고 이름과 메모에 적힌 번호를 지웁니다. */
function outgoing(project) {
  const copy = structuredClone(project);
  for (const node of copy.nodes) {
    for (const key of ['x', 'y', 'width', 'height']) node[key] = Math.round(Number(node[key]) || 0);
    for (const key of ['name', 'deathDate']) if (node[key]) node[key] = maskNumbers(node[key]);
  }
  return copy;
}

async function askJson(ask, prompt, check) {
  let problem;
  for (let attempt = 0; attempt < 2; attempt++) {
    const retry = problem ? `\n\n앞선 응답은 쓸 수 없었습니다(${problem}). 지정된 키를 모두 갖춘 JSON 객체 하나만 다시 반환하세요.` : '';
    const text = await ask({ system: prompt.system, user: prompt.user + retry });
    let value;
    try {
      value = parseModelJson_(text);
    } catch {
      problem = 'JSON 형식이 아님';
      continue;
    }
    try {
      const result = check(value);
      if (result.success !== false) return result;
      problem = result.message;
    } catch (error) {
      problem = error.message;
    }
  }
  throw new Error(`AI의 답을 가계도로 바꾸지 못했습니다. ${problem} 내용을 나누어 다시 부탁해 보세요.`);
}

function crowded(project, added) {
  const people = project.nodes.filter((node) => nodeKindOf(node) === 'person');
  return people.some((node) => added.has(node.id) && people.some((other) => {
    const [a, b] = [centerOf(node), centerOf(other)];
    return other !== node && Math.abs(a.x - b.x) < 90 && Math.abs(a.y - b.y) < 90;
  }));
}

export async function createProject(ask, text) {
  const made = await askJson(ask, generationPrompt(maskNumbers(text)), normalizeFamilyTreeDraft_);
  return { project: { ...layoutProject(made.data), auto: true }, title: made.title, warnings: made.warnings, counts: made.summary };
}

export async function editProject(ask, text, project, selected, recent) {
  const checked = validateEditableProject_(project);
  if (!checked.success) throw new Error(checked.message);
  const made = await askJson(ask, editPrompt(maskNumbers(text), outgoing(checked.data), selected, recent.map(maskNumbers)), (plan) => ({
    ...applyFamilyTreeEditPlan_(checked.data, plan), summary: String(plan.summary ?? '').slice(0, 200),
    notes: Array.isArray(plan.warnings) ? plan.warnings.filter((item) => typeof item === 'string').slice(0, 20) : [],
  }));
  let next = made.data;
  const before = new Set(project.nodes.map(({ id }) => id));
  const added = new Set(next.nodes.filter(({ id }) => !before.has(id)).map(({ id }) => id));
  // 손으로 옮긴 적이 없으면 가족관계가 바뀔 때마다 새로 정렬하고, 옮겼다면 겹칠 때만 정렬합니다.
  const family = ({ nodes, connections }) => JSON.stringify([
    nodes.filter((node) => nodeKindOf(node) !== 'note').map(({ id }) => id),
    connections.filter((link) => connectionKindOf(link) !== 'resource').map(({ id, source, target, parents, child }) => [id, source, target, parents, child]),
  ]);
  if (family(next) !== family(project) && (project.auto || crowded(next, added))) next = layoutProject(next);
  return { project: next, changed: made.changed, summary: made.summary, warnings: [...made.notes, ...made.warnings], changes: made.changes };
}

export async function writeBriefing(ask, text, project) {
  const checked = validateEditableProject_(project);
  if (!checked.success) throw new Error(checked.message);
  return askJson(ask, briefingPrompt(maskNumbers(text), outgoing(checked.data)), normalizeFamilyTreeDescription_);
}

export const countsOf = summarizeEditableProject_;
