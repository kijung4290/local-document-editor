import { createProject, countsOf, editProject, maskNumbers, maxInput, writeBriefing } from './ai.js';
import { addLink, addNode, addRelative, changed, emptyProject, householdsOf, possibleLinks, readProject, refit, removeItems, setMembers } from './edit.js';
import { compactFamilyTreeProjectForDescription_, connectionKindOf, nodeKindOf } from './engine.js';
import { layoutProject, noteBox } from './layout.js';
import { drawProject, exportSvg, extentOf } from './render.js';

const host = window.genogramHost;
const $ = (selector) => document.querySelector(selector);
const [stage, canvas, world, inspector, log, composer, toast] = ['.stage', '#canvas', '#world', '.inspector', '.log', '.composer', '.toast'].map($);
const input = $('.composer textarea');

let project = emptyProject();
let name = '';
let selected = [];
let saved = '';
let broken = false;
let busy = false;
let view = { x: 0, y: 0, scale: 1 };
let files = [];
const past = [];
const future = [];
const requests = [];

const contentOf = ({ scale, pan, nextId, ...content }) => JSON.stringify(content);
const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let toastTimer;
function say(text) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
}

/* ---------- 그리기 ---------- */

function paintView() {
  world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.scale})`);
  $('.zoom [data-do=fit]').textContent = `${Math.round(view.scale * 100)}%`;
}

const boxOf = (node) => nodeKindOf(node) === 'note' ? noteBox(node) : { width: Number(node.width) || 40, height: Number(node.height) || 40 };

function paint() {
  const byId = new Map(project.nodes.map((node) => [node.id, node]));
  const marks = [];
  world.innerHTML = drawProject(project).map(([kind, id, body]) => {
    const node = byId.get(id);
    const picked = selected.includes(id);
    // 선과 경계는 가늘어 누르기 어려우므로 보이지 않는 굵은 선을 겹칩니다.
    if (kind === 'line') return `<g data-id="${id}" data-line class="${picked ? 'picked' : ''}"><g>${body}</g><g class="wide">${body}</g></g>`;
    if (nodeKindOf(node) === 'boundary') return `<g data-id="${id}" class="edge">${body}<g class="wide">${body}</g></g>${picked ? mark(node, 4) : ''}`;
    if (picked) marks.push(mark(node, 9));
    const { width, height } = boxOf(node);
    return `<g data-id="${id}">${body}<rect class="grab" x="${node.x - 4}" y="${node.y - 4}" width="${width + 8}" height="${height + 8}"/></g>`;
  }).join('') + marks.join('');
  $('.empty').hidden = project.nodes.length > 0;
}

function mark(node, gap) {
  const { width, height } = boxOf(node);
  return `<rect class="pick" x="${node.x - gap}" y="${node.y - gap}" width="${width + gap * 2}" height="${height + gap * 2}" rx="6"/>`;
}

function paintState() {
  const dirty = contentOf(project) !== saved;
  $('[data-do=undo]').disabled = busy || !past.length;
  $('[data-do=redo]').disabled = busy || !future.length;
  $('[data-do=legend]').setAttribute('aria-pressed', project.legend !== false);
  for (const id of ['arrange', 'copy', 'png', 'svg', 'print']) $(`[data-do=${id}]`).disabled = !project.nodes.length;
  for (const mode of ['edit', 'briefing']) composer.querySelector(`[value=${mode}]`).disabled = busy || !project.nodes.length;
  composer.querySelector('[value=create]').disabled = busy;
  if (!project.nodes.length && modeOf() !== 'create') setMode('create');
  host.setState({ dirty, title: name });
}

function refresh({ keepForm = false } = {}) {
  const ids = new Set([...project.nodes, ...project.connections].map(({ id }) => id));
  selected = selected.filter((id) => ids.has(id));
  paint();
  paintState();
  if (!keepForm) paintInspector();
}

function fit() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const area = extentOf(project);
  const pad = 48;
  view.scale = Math.min(1.25, Math.max(0.15, Math.min((width - pad * 2) / (area.right - area.left), (height - pad * 2) / (area.bottom - area.top))));
  view.x = (width - (area.left + area.right) * view.scale) / 2;
  view.y = (height - (area.top + area.bottom) * view.scale) / 2;
  paintView();
}

function zoom(factor, x, y) {
  const box = canvas.getBoundingClientRect();
  const [px, py] = [x ?? box.width / 2, y ?? box.height / 2];
  const scale = Math.min(4, Math.max(0.15, view.scale * factor));
  view = { scale, x: px - (px - view.x) * scale / view.scale, y: py - (py - view.y) * scale / view.scale };
  paintView();
}

const toWorld = (event) => {
  const box = canvas.getBoundingClientRect();
  return { x: (event.clientX - box.left - view.x) / view.scale, y: (event.clientY - box.top - view.y) / view.scale };
};

/* ---------- 바꾸기와 되돌리기 ---------- */

let lastKey = null;
function commit(change, { key = null, keepForm = false } = {}) {
  if (busy) {
    say('AI가 작업하는 동안에는 고칠 수 없습니다. 멈추려면 중지를 누르세요.');
    return false;
  }
  let next;
  try {
    next = changed(project, change);
  } catch (error) {
    say(error.message);
    refresh();
    return false;
  }
  if (contentOf(next) === contentOf(project)) return false;
  // 같은 칸에 이어서 입력하는 동안은 한 번에 되돌립니다.
  if (!key || key !== lastKey) past.push(project);
  if (past.length > 200) past.shift();
  lastKey = key;
  future.length = 0;
  project = next;
  refresh({ keepForm });
  return true;
}

function travel(from, to) {
  if (busy || !from.length) return;
  to.push(project);
  project = from.pop();
  lastKey = null;
  refresh();
}
const undo = () => travel(past, future);
const redo = () => travel(future, past);

/* ---------- 고른 것 고치기 ---------- */

const genders = [['male', '남성'], ['female', '여성'], ['unknown', '미상'], ['fetus', '태아']];
const dynamics = [['normal', '보통'], ['close', '친밀'], ['distant', '소원'], ['conflict', '갈등']];
const statuses = [['married', '결혼'], ['cohabitation', '동거'], ['separation', '별거'], ['divorce', '이혼']];
const childTypes = [['biological', '친자녀'], ['adopted', '입양'], ['foster', '위탁']];

const find = (source, id) => source.nodes.find((node) => node.id === id) ?? source.connections.find((link) => link.id === id);
const setValue = (id, key, value, options) => commit((next) => { find(next, id)[key] = value; }, options);

function textField(id, label, key, { multiline = false, placeholder = '' } = {}) {
  const field = element(multiline ? 'textarea' : 'input', { value: find(project, id)[key] ?? '', maxLength: multiline ? 1000 : 80, placeholder });
  if (multiline) field.rows = 4;
  field.dataset.key = key;
  field.addEventListener('input', () => setValue(id, key, field.value, { key: `${id}.${key}`, keepForm: true }));
  field.addEventListener('blur', () => { lastKey = null; });
  return element('label', { className: 'field' }, label, field);
}

function choice(id, label, key, options) {
  const field = element('select', {}, ...options.map(([value, text]) => element('option', { value, textContent: text })));
  field.value = find(project, id)[key];
  field.addEventListener('change', () => setValue(id, key, field.value));
  return element('label', { className: 'field' }, label, field);
}

function check(label, checked, change) {
  const field = element('input', { type: 'checkbox', checked });
  field.addEventListener('change', () => change(field.checked));
  return element('label', { className: 'check' }, field, label);
}

const button = (text, run, className = '') => {
  const made = element('button', { type: 'button', textContent: text, className });
  made.addEventListener('click', run);
  return made;
};
const row = (...children) => element('div', { className: 'row' }, ...children);
const label = (id) => find(project, id)?.name || '이름 없음';

function relative(id, role) {
  let made;
  const done = commit((next) => {
    const result = addRelative(next, id, role);
    made = result.id;
    return result.project;
  });
  if (!done) return;
  show(made);
  inspector.querySelector('[data-key=name]')?.focus();
}

function personForm(node) {
  const { id } = node;
  const households = householdsOf(project);
  return [
    element('h2', { textContent: '가족' }),
    textField(id, '이름', 'name', { placeholder: '가명이나 관계' }),
    choice(id, '성별', 'gender', genders),
    textField(id, '나이', 'age'),
    check('대상자', node.isClient, (value) => setValue(id, 'isClient', value)),
    check('사망', node.isDeceased, (value) => setValue(id, 'isDeceased', value)),
    ...node.isDeceased ? [textField(id, '사망 시기', 'deathDate', { placeholder: '예: 2015' })] : [],
    ...households.length ? [element('h3', { textContent: '함께 사는 가구' }), ...households.map(({ id: home, name: title, members }) =>
      check(title || '동거가구', members.includes(id), (value) => commit((next) => setMembers(next, home, value ? [...members, id] : members.filter((item) => item !== id)))))] : [],
    element('h3', { textContent: '이어서 추가' }),
    row(button('배우자', () => relative(id, 'spouse')), button('자녀', () => relative(id, 'child')), button('부모', () => relative(id, 'parents'))),
  ];
}

function itemForm(item) {
  const { id } = item;
  switch (nodeKindOf(item) || connectionKindOf(item)) {
    case 'person': return personForm(item);
    case 'system': return [element('h2', { textContent: '지지체계' }), textField(id, '이름', 'name')];
    case 'boundary': return [element('h2', { textContent: '동거가구' }), textField(id, '이름', 'name')];
    case 'note': return [element('h2', { textContent: '메모' }), textField(id, '내용', 'name', { multiline: true })];
    case 'partnership': return [
      element('h2', { textContent: `${label(item.source)} · ${label(item.target)}` }),
      choice(id, '상태', 'status', statuses), textField(id, '시기', 'eventDate', { placeholder: '예: 2019' }), choice(id, '사이', 'dynamic', dynamics),
    ];
    case 'parentChild': return [
      element('h2', { textContent: `${item.parents.map(label).join(' · ')} → ${label(item.child)}` }),
      choice(id, '관계', 'childType', childTypes), choice(id, '사이', 'dynamic', dynamics),
    ];
    default: return [
      element('h2', { textContent: `${label(item.source)} · ${label(item.target)}` }),
      choice(id, '사이', 'dynamic', dynamics),
      choice(id, '방향', 'flow', [['none', '없음'], ['target', `${label(item.target)} 쪽`], ['source', `${label(item.source)} 쪽`], ['both', '서로']]),
    ];
  }
}

function paintInspector() {
  inspector.hidden = !selected.length;
  if (!selected.length) return;
  const remove = button('지우기', removeSelected, 'remove');
  if (selected.length === 1) {
    inspector.replaceChildren(...itemForm(find(project, selected[0])), row(remove));
    return;
  }
  const links = possibleLinks(project, selected);
  inspector.replaceChildren(
    element('h2', { textContent: `${selected.length}개를 골랐습니다` }),
    ...links.length ? [element('h3', { textContent: '관계 만들기' }), row(...links.map(({ label: text, kind, values }) => button(text, () => {
      let made;
      if (commit((next) => { made = addLink(next, kind, values).id; return next.auto && kind !== 'resource' ? layoutProject(next) : next; })) show(made);
    })))] : [],
    row(button('동거가구로 묶기', addHousehold), remove),
  );
}

function select(ids) {
  selected = ids;
  lastKey = null;
  paint();
  paintInspector();
  // 고른 것을 가리지 않도록 고치는 칸을 반대쪽에 둡니다.
  const picked = world.querySelector('.pick, .picked')?.getBoundingClientRect();
  const box = canvas.getBoundingClientRect();
  if (picked) inspector.classList.toggle('right', picked.x + picked.width / 2 < box.x + box.width / 2);
}

/** 새로 만든 것을 고르고, 화면 밖이면 보이는 곳까지 옮깁니다. */
function show(id) {
  select([id]);
  const picked = world.querySelector('.pick, .picked')?.getBoundingClientRect();
  const box = canvas.getBoundingClientRect();
  if (!picked) return;
  const shift = (start, end, low, high) => start < low + 20 ? low + 20 - start : end > high - 40 ? high - 40 - end : 0;
  view.x += shift(picked.left, picked.right, box.left, box.right);
  view.y += shift(picked.top, picked.bottom, box.top, box.bottom);
  paintView();
  select([id]);
}

function removeSelected() {
  const ids = selected;
  commit((next) => {
    const households = householdsOf(next);
    removeItems(next, ids);
    refit(next, households, new Set());
  });
}

function addHousehold() {
  const members = selected.filter((id) => project.nodes.some((node) => node.id === id && nodeKindOf(node) === 'person'));
  if (!members.length) {
    say('함께 사는 사람들을 Shift를 누른 채 고른 뒤 누르세요.');
    return;
  }
  let made;
  if (commit((next) => {
    made = addNode(next, 'boundary', { name: '동거가구' }).id;
    setMembers(next, made, members);
  })) show(made);
}

function add(kind) {
  if (kind === 'boundary') return addHousehold();
  const box = canvas.getBoundingClientRect();
  const x = Math.round((box.width / 2 - view.x) / view.scale);
  const y = Math.round((box.height / 2 - view.y) / view.scale);
  const step = project.nodes.filter((node) => Math.abs(node.x - x) < 200 && Math.abs(node.y - y) < 200).length * 26;
  let made;
  const isPerson = !['system', 'note'].includes(kind);
  const values = { x: x - 20 + step, y: y - 20 + step, ...isPerson ? { gender: kind, name: '' } : kind === 'system' ? { name: '기관 이름' } : {} };
  if (!commit((next) => { made = addNode(next, isPerson ? 'person' : kind, values).id; })) return;
  show(made);
  const field = inspector.querySelector('[data-key=name]');
  field?.focus();
  field?.select();
}

/* ---------- 마우스와 키보드 ---------- */

let drag = null;
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 && event.button !== 1) return;
  stage.focus({ preventScroll: true });
  const id = event.button === 0 ? event.target.closest('[data-id]')?.dataset.id : null;
  const many = event.shiftKey || event.ctrlKey;
  canvas.setPointerCapture(event.pointerId);
  const start = { x: event.clientX, y: event.clientY };
  if (!id) {
    drag = { start, pan: { ...view }, clear: !many };
    canvas.classList.add('panning');
    return;
  }
  if (many) select(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  else if (!selected.includes(id)) select([id]);
  if (many || busy || !project.nodes.some((node) => node.id === id)) return;
  const households = householdsOf(project);
  const moving = new Set(selected);
  // 경계를 끌면 그 안의 사람들도 함께 움직입니다.
  for (const home of households) if (moving.has(home.id)) home.members.forEach((member) => moving.add(member));
  drag = { start, moving, households, before: project };
});
canvas.addEventListener('pointermove', (event) => {
  if (!drag) return;
  const [dx, dy] = [event.clientX - drag.start.x, event.clientY - drag.start.y];
  if (!drag.active && Math.hypot(dx, dy) < 4) return;
  drag.active = true;
  if (drag.pan) {
    view = { ...drag.pan, x: drag.pan.x + dx, y: drag.pan.y + dy };
    paintView();
    return;
  }
  const next = structuredClone(drag.before);
  for (const node of next.nodes) {
    if (!drag.moving.has(node.id)) continue;
    node.x = Math.round(node.x + dx / view.scale);
    node.y = Math.round(node.y + dy / view.scale);
  }
  refit(next, drag.households, drag.moving);
  next.auto = false;
  project = next;
  cancelAnimationFrame(drag.frame);
  drag.frame = requestAnimationFrame(paint);
});
function endDrag(event) {
  if (!drag) return;
  const { active, pan, clear, before, frame } = drag;
  drag = null;
  canvas.classList.remove('panning');
  if (pan) {
    if (!active && clear && event.type === 'pointerup') select([]);
    return;
  }
  cancelAnimationFrame(frame);
  if (!active) return;
  if (event.type === 'pointercancel') project = before;
  else {
    past.push(before);
    future.length = 0;
    lastKey = null;
  }
  refresh();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('dblclick', (event) => {
  if (!event.target.closest('[data-id]')) return;
  const field = inspector.querySelector('[data-key=name]');
  field?.focus();
  field?.select();
});
canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  const box = canvas.getBoundingClientRect();
  zoom(Math.exp(-event.deltaY * (event.deltaMode ? 0.04 : 0.0014)), event.clientX - box.left, event.clientY - box.top);
}, { passive: false });

document.addEventListener('keydown', (event) => {
  const typing = event.target.closest?.('input, textarea, select');
  const key = event.key.toLowerCase();
  const command = event.ctrlKey && !event.altKey;
  let run;
  if (command && key === 's') run = () => save(event.shiftKey);
  else if (command && key === 'p') run = print;
  else if (typing) return;
  else if (command && key === 'z') run = event.shiftKey ? redo : undo;
  else if (command && key === 'y') run = redo;
  else if (command && key === 'a') run = () => select(project.nodes.map(({ id }) => id));
  else if ((key === 'delete' || key === 'backspace') && selected.length) run = removeSelected;
  else if (key === 'escape') run = () => select([]);
  else if (key.startsWith('arrow') && selected.length) {
    const step = event.shiftKey ? 20 : 4;
    const [dx, dy] = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[key];
    const moving = new Set(selected);
    run = () => commit((next) => {
      const households = householdsOf(next);
      for (const home of households) if (moving.has(home.id)) home.members.forEach((member) => moving.add(member));
      for (const node of next.nodes) if (moving.has(node.id)) { node.x += dx; node.y += dy; }
      refit(next, households, moving);
      next.auto = false;
    }, { key: `move.${selected.join()}` });
  }
  if (!run) return;
  event.preventDefault();
  void run();
});

/* ---------- 저장과 내보내기 ---------- */

async function save(saveAs = false) {
  // 저장 창이 열린 동안 고친 내용은 저장하지 않은 것으로 남깁니다.
  const content = contentOf(project);
  const text = `${JSON.stringify({ ...project, scale: view.scale, pan: { x: Math.round(view.x), y: Math.round(view.y) } }, null, 1)}\n`;
  const result = await host.save(text, name, saveAs || broken);
  if (result.error) say(result.error);
  if (!result.ok) return false;
  ({ name } = result);
  broken = false;
  saved = content;
  paintState();
  say('저장했습니다.');
  return true;
}

let fontCss;
async function pngBytes() {
  // 그림 안에서는 화면 글꼴을 쓸 수 없어 글꼴을 함께 넣습니다.
  fontCss ??= fetch('./PretendardVariable.woff2').then((file) => file.blob()).then((blob) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(`<style>@font-face{font-family:Pretendard;font-weight:45 920;src:url(${reader.result})}</style>`);
    reader.readAsDataURL(blob);
  }));
  const { svg, width, height } = exportSvg(project, { legend: project.legend !== false, fonts: await fontCss });
  const scale = Math.min(2.5, 9000 / Math.max(width, height));
  const image = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    image.src = url;
    await image.decode();
    const sheet = element('canvas', { width: Math.round(width * scale), height: Math.round(height * scale) });
    sheet.getContext('2d').drawImage(image, 0, 0, sheet.width, sheet.height);
    const blob = await new Promise((resolve) => sheet.toBlob(resolve, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function exportFile(ext) {
  const bytes = ext === 'png' ? await pngBytes() : new TextEncoder().encode(exportSvg(project, { legend: project.legend !== false }).svg);
  const result = await host.exportFile(name, ext, bytes);
  if (result.ok || result.error) say(result.error ?? '그림을 저장했습니다.');
}

function print() {
  if (!project.nodes.length) return;
  const { svg, width, height } = exportSvg(project, { legend: project.legend !== false });
  const sheet = element('div', { className: 'print', innerHTML: svg });
  sheet.prepend(element('style', { textContent: `@page { size: A4 ${width > height ? 'landscape' : 'portrait'}; margin: 12mm; }` }));
  document.body.append(sheet);
  window.print();
  sheet.remove();
}

$('#import').addEventListener('change', async ({ target }) => {
  const [file] = target.files;
  target.value = '';
  if (!file) return;
  try {
    const opened = readProject(await file.text());
    if (commit(() => opened)) {
      if (!name) name = file.name.replace(/\.\w+$/, '');
      paintState();
      fit();
    }
  } catch (error) {
    say(error.message);
  }
});

/* ---------- AI 도우미 ---------- */

const modeOf = () => composer.elements.mode.value;
const hints = {
  create: '가족 구성과 관계를 적어 주세요.\n예: 할머니(74)가 손녀(11), 손자(8)를 키운다. 부모는 2019년에 이혼했고…',
  edit: '바꿀 내용을 적어 주세요.\n예: 고모(45)를 추가하고 손녀와 친밀한 사이로 이어 줘',
  briefing: '강조할 내용이 있으면 적어 주세요. 비워 두어도 됩니다.',
};
function setMode(mode) {
  composer.elements.mode.value = mode;
  input.placeholder = hints[mode];
}
composer.addEventListener('change', (event) => { if (event.target.name === 'mode') setMode(modeOf()); });

let modelTimer;
async function paintModel(tries = 20) {
  clearTimeout(modelTimer);
  const model = await host.aiModel().catch(() => ({ ok: false }));
  const link = $('.model');
  link.textContent = model.ok ? model.label : model.off ? 'AI 꺼짐' : model.checking && tries ? 'AI 확인 중…' : 'AI 연결하기';
  link.classList.toggle('off', !model.ok && !(model.checking && tries));
  if (model.checking && tries) modelTimer = setTimeout(paintModel, 1000, tries - 1);
  return model;
}

function write(...children) {
  const entry = element('div', { className: 'ai' }, ...children);
  log.append(entry);
  log.scrollTop = log.scrollHeight;
  return entry;
}
const line = (text, className = '') => element('p', { textContent: text, className });
const list = (title, items) => items.length ? [line(title), element('ul', {}, ...items.map((text) => element('li', { textContent: text })))] : [];

function paintFiles() {
  const rows = files.map((file) => {
    const chip = element('li', { title: file.name }, element('span', { textContent: file.total > file.text.length ? `${file.name} (앞부분만)` : file.name }));
    const remove = button('×', () => { files = files.filter((other) => other !== file); paintFiles(); });
    remove.setAttribute('aria-label', `${file.name} 빼기`);
    chip.append(remove);
    return chip;
  });
  $('.files').replaceChildren(...rows);
  $('.files').hidden = !files.length;
}

function addFiles(added) {
  for (const file of added) {
    if (file.error) say(`${file.name}: ${file.error}`);
    else if (!file.text.trim()) say(`${file.name}에서 글자를 찾지 못했습니다. 스캔한 문서는 읽을 수 없습니다.`);
    else files.push(file);
  }
  paintFiles();
}
const attach = async () => addFiles(await host.attach());

/* 입력란에서 @ 를 치면 다른 탭에 열린 문서와 최근 문서를 골라 첨부합니다. */
const mentions = $('.mentions');
let documents = null;
let mention = null;
let picked = 0;
function closeMentions() {
  mention = null;
  documents = null;
  mentions.hidden = true;
  input.removeAttribute('aria-activedescendant');
}
function paintMentions() {
  const query = mention.query.normalize('NFC').toLowerCase();
  const rows = documents.filter((item) => item.name.normalize('NFC').toLowerCase().includes(query)).slice(0, 30);
  mention.rows = rows;
  picked = Math.min(picked, Math.max(0, rows.length - 1));
  mentions.replaceChildren(...rows.map((item, index) => {
    const row = element('li', { id: `mention-${index}`, title: item.path ?? '' }, element('span', { textContent: item.name }),
      element('small', { textContent: item.state === 'ok' ? item.dir : '저장하면 붙일 수 있어요' }));
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', index === picked);
    row.setAttribute('aria-disabled', item.state !== 'ok');
    // 입력란의 커서를 잃지 않게 누르는 순간 고릅니다.
    row.addEventListener('mousedown', (event) => { event.preventDefault(); void pickMention(item); });
    return row;
  }));
  mentions.hidden = !rows.length;
  if (rows.length) {
    input.setAttribute('aria-activedescendant', `mention-${picked}`);
    mentions.children[picked].scrollIntoView({ block: 'nearest' });
  } else input.removeAttribute('aria-activedescendant');
}
async function trackMention() {
  const typed = /(?:^|\s)@([^\n@]{0,60})$/.exec(input.value.slice(0, input.selectionStart));
  if (!typed) return closeMentions();
  const start = input.selectionStart - typed[1].length - 1;
  if (mention?.start !== start) {
    picked = 0;
    mention = { start, query: typed[1], rows: [] };
    const current = mention;
    const result = await host.documents().catch(() => null);
    if (mention !== current) return;
    documents = result?.items ?? [];
  } else mention.query = typed[1];
  if (documents) paintMentions();
}
async function pickMention(item) {
  if (item.state !== 'ok') return;
  const { start, query } = mention;
  input.setRangeText('', start, start + query.length + 1, 'end');
  closeMentions();
  const result = await host.readDocument(item.path).catch((error) => ({ ok: false, error: error.message }));
  addFiles([result.ok ? { name: item.name, text: result.text, total: result.totalChars } : { name: item.name, error: result.error }]);
}
input.addEventListener('input', () => void trackMention());
input.addEventListener('blur', closeMentions);
input.addEventListener('keydown', (event) => {
  if (mentions.hidden || event.isComposing) return;
  const { rows } = mention;
  if (event.key === 'Escape') closeMentions();
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    picked = (picked + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
    paintMentions();
  } else if (event.key === 'Enter' || event.key === 'Tab') void pickMention(rows[picked]);
  else return;
  event.preventDefault();
  event.stopImmediatePropagation();
});

function setBusy(value) {
  busy = value;
  $('.send').textContent = busy ? '중지' : '보내기';
  input.disabled = busy;
  $('[data-do=attach]').disabled = busy;
  paintState();
}

const countText = ({ people, systems, boundaries }) => [`가족 ${people}명`, systems && `지지체계 ${systems}곳`, boundaries && `동거가구 ${boundaries}곳`].filter(Boolean).join(', ');

let stopped = false;
async function send() {
  if (busy) return;
  const mode = modeOf();
  const typed = input.value.trim();
  if (!typed && !files.length && mode !== 'briefing') {
    input.focus();
    return;
  }
  const text = [typed, ...files.map((file) => `[첨부 문서: ${file.name}]\n${file.text}`)].filter(Boolean).join('\n\n');
  if (text.length > maxInput + 500) {
    say(`한 번에 보낼 수 있는 분량(${maxInput.toLocaleString()}자)을 넘었습니다. 첨부를 줄여 주세요.`);
    return;
  }
  setBusy(true);
  stopped = false;
  let model = await paintModel();
  if (model.checking) {
    const checking = write(line('AI 연결을 확인하고 있습니다…', 'wait'));
    for (let count = 0; count < 20 && model.checking && !stopped; count++) {
      await new Promise((resolve) => { setTimeout(resolve, 1000); });
      model = await paintModel();
    }
    checking.remove();
  }
  if (!model.ok || stopped) {
    setBusy(false);
    if (!stopped) write(line(model.off ? '설정에서 AI 기능이 꺼져 있습니다.' : '연결된 AI가 없습니다. ChatGPT나 Claude 계정, 또는 로컬 AI를 연결해 주세요.', 'bad'), button('AI 모델 설정', () => host.openModelSettings()));
    return;
  }
  log.querySelector('.examples')?.remove();
  log.append(element('div', { className: 'me' }, line(typed || (mode === 'briefing' ? '회의 대본을 써 줘' : '첨부한 문서로 그려 줘')), ...files.map((file) => element('small', { textContent: `첨부: ${file.name} ` }))));
  const wait = write(line('가족 관계를 읽고 있습니다…', 'wait'));
  const before = project;
  let failed;
  const ask = async (prompt) => {
    if (stopped) throw Object.assign(new Error(), { cancelled: true });
    const result = await host.ask(prompt, (length) => { wait.firstChild.textContent = `답을 쓰고 있습니다… ${length.toLocaleString()}자`; });
    if (result.ok && !result.cut) return result.text;
    throw Object.assign(new Error(result.cut ? 'AI의 답이 길어 중간에 끊겼습니다. 내용을 나누어 부탁해 주세요.' : result.error), { cancelled: result.code === 'cancelled' });
  };
  try {
    const done = mode === 'create' ? await createProject(ask, text)
      : mode === 'edit' ? await editProject(ask, text, project, selected, requests.slice(-4))
        : await writeBriefing(ask, text, project);
    setBusy(false);
    wait.remove();
    if (mode === 'briefing') {
      write(element('div', { className: 'script' }, line(done.text)), ...list('확인할 내용', done.warnings),
        button('대본 복사', async () => { await host.copyText(done.text); say('대본을 복사했습니다.'); }));
    } else {
      const applied = mode === 'create' || done.changed;
      if (applied) {
        const { legend = true } = before;
        commit(() => ({ ...done.project, legend }));
        if (mode === 'create') {
          if (!name) name = done.title ?? '';
          selected = [];
          refresh();
          setMode('edit');
        }
        const after = project;
        fit();
        write(line(mode === 'create' ? `가계도를 그렸습니다. ${countText(done.counts)}` : done.summary || `가계도를 고쳤습니다. ${countText(countsOf(project))}`),
          ...list('확인할 내용', done.warnings),
          button('되돌리기', ({ target }) => {
            if (project !== after) {
              say('그 뒤에 고친 내용이 있습니다. 위쪽의 실행 취소를 눌러 차례로 되돌리세요.');
              return;
            }
            undo();
            fit();
            target.remove();
          }));
      } else write(line(done.summary || '바꿀 내용을 찾지 못했습니다. 사람 이름과 바꿀 점을 함께 적어 주세요.'), ...list('확인할 내용', done.warnings));
      requests.push(typed.slice(0, 500));
    }
    input.value = '';
    files = [];
    paintFiles();
  } catch (error) {
    failed = error;
  }
  if (busy) setBusy(false);
  if (failed) {
    wait.remove();
    write(line(failed.cancelled ? '중지했습니다.' : failed.message || 'AI가 응답하지 않았습니다.', failed.cancelled ? '' : 'bad'));
  }
  input.focus();
}

composer.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy) {
    stopped = true;
    host.cancel();
  }
  else void send();
});
input.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void send();
});

function showExamples() {
  const examples = [
    ['조손가정', '친할머니 김복순(74)이 손녀 김하늘(11, 대상자)과 손자 김바다(8)를 키운다. 할아버지는 2015년에 사망했다. 아버지 김철민(42)과 어머니 이수정(39)은 2019년에 이혼했다. 아버지는 월 1회 방문하고 하늘이와 갈등이 있다. 아이들은 어머니와 연락이 끊겼다. 하늘이는 지역아동센터에서 도움을 많이 받는다.'],
    ['재혼가정', '박민수(50)는 전처 최영희(48)와 이혼하고 정은주(44)와 재혼했다. 전처와의 사이에 딸 박서연(19)이 있고, 은주와의 사이에 아들 박준호(7, 대상자)가 있다. 준호는 부모와 함께 살고 서연은 최영희와 산다. 은주와 서연은 사이가 소원하다.'],
  ];
  log.append(element('div', { className: 'examples' }, line('이렇게 적으면 됩니다. 누르면 예시가 들어갑니다.'), ...examples.map(([title, text]) => button(`${title}: ${text.slice(0, 46)}…`, () => {
    setMode('create');
    input.value = text;
    input.focus();
  }))));
}

/* ---------- 도구 막대와 시작 ---------- */

function showPanel(visible) {
  document.body.classList.toggle('no-panel', !visible);
  $('[data-do=panel]').setAttribute('aria-pressed', visible);
}
// 나란히 보기처럼 좁아지면 도우미가 그림을 덮으므로 접고, 넓어지면 다시 폅니다.
const narrow = matchMedia('(max-width: 860px)');
narrow.addEventListener('change', () => {
  showPanel(!narrow.matches);
  if (project.nodes.length) requestAnimationFrame(fit);
});

const commands = {
  undo, redo, fit, print, attach,
  in: () => zoom(1.2),
  out: () => zoom(1 / 1.2),
  save: () => save(),
  arrange: () => { if (commit((next) => ({ ...layoutProject(next), auto: true }))) fit(); },
  legend: () => commit((next) => { next.legend = next.legend === false; }),
  import: () => $('#import').click(),
  copy: async () => { await host.copyImage(await pngBytes()); say('그림을 복사했습니다. 한글이나 워드에 붙여 넣으세요.'); },
  png: () => exportFile('png'),
  svg: () => exportFile('svg'),
  panel: () => showPanel(document.body.classList.contains('no-panel')),
  model: () => host.openModelSettings(),
};
document.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-do], [data-add]');
  if (!target) return;
  try {
    if (target.dataset.add) add(target.dataset.add);
    else await commands[target.dataset.do]();
  } catch (error) {
    say(error.message);
  }
});

// 앱의 탭 메뉴와 닫기 확인이 부릅니다.
window.genogramTab = {
  run: (action) => action === 'print' ? print() : save(action === 'save-as'),
  // 다른 편집기의 AI가 이 가계도를 참고할 때 읽는 글입니다. 좌표는 빼고 가족과 관계만 담습니다.
  text: () => maskNumbers(JSON.stringify(compactFamilyTreeProjectForDescription_(project), null, 1)),
};

const night = matchMedia('(prefers-color-scheme: dark)');
let theme = 'system';
const paintTheme = () => document.documentElement.toggleAttribute('data-dark', theme === 'dark' || (theme === 'system' && night.matches));
night.addEventListener('change', paintTheme);
host.onTheme((value) => { theme = value; paintTheme(); });
host.onRenamed((value) => { name = value; });
host.onAiChanged(() => void paintModel());
window.addEventListener('focus', () => void paintModel());

async function start() {
  theme = await host.theme().catch(() => 'system');
  paintTheme();
  setMode('create');
  showPanel(!narrow.matches);
  const file = await host.load();
  if (file) {
    ({ name } = file);
    try {
      if (file.error) throw new Error(file.error);
      project = readProject(file.text);
      if (project.nodes.length) setMode('edit');
    } catch (error) {
      // 읽지 못한 원본을 덮어쓰지 않도록 저장할 때 새 이름을 묻습니다.
      broken = true;
      say(`${name}: ${error.message}`);
    }
  }
  saved = contentOf(project);
  showExamples();
  refresh();
  let shown = false;
  // 탭이 화면에 놓여 크기가 정해지면 한 번 맞춥니다.
  new ResizeObserver(() => {
    if (shown || !canvas.clientWidth) return;
    shown = true;
    if (project.nodes.length) fit();
    else paintView();
  }).observe(canvas);
  void paintModel();
}
void start();
