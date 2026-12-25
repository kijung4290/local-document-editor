import { connectionKindOf, isInsideBoundary, nodeKindOf } from './engine.js';

const personGap = 124;
const generationGap = 176;
const systemGap = 36;

export const letterWidth = (text, size) => [...text].reduce((sum, letter) => sum + (/[\x20-\x7e]/.test(letter) ? 0.55 : 0.92) * size, 0);
/** 글을 폭에 맞춰 나눕니다. */
export function wrap(text, width, size) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(?<= )/)) {
      if (line && letterWidth(line + word.trimEnd(), size) > width) {
        lines.push(line.trimEnd());
        line = '';
      }
      // 한 낱말이 폭보다 길면 글자 단위로 끊습니다.
      for (const letter of word) {
        if (line && letterWidth(line + letter, size) > width) {
          lines.push(line);
          line = '';
        }
        line += letter;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

export const noteBox = (node) => {
  const style = node.style ?? {};
  const size = style.fontSize ?? node.fontSize ?? 14;
  const lines = wrap(node.name, style.boxWidth ?? (Number(node.width) || 260), size);
  const step = size * (style.lineHeight ?? 1.5);
  return { lines, size, step, width: Math.max(...lines.map((line) => letterWidth(line, size)), 30) + 16, height: lines.length * step + 12 };
};

const boxOf = (node) => ({ width: Number(node.width) || 40, height: Number(node.height) || 40 });
export const centerOf = (node) => {
  const { width, height } = boxOf(node);
  return { x: Number(node.x) + width / 2, y: Number(node.y) + height / 2 };
};

// 부부와 공동 부모는 같은 줄, 자녀는 그 아랫줄에 놓습니다.
function generationsOf(people, couples, children) {
  const level = new Map(people.map(({ id }) => [id, 0]));
  const settle = () => {
    for (let pass = 0; pass < people.length * 3 + 3; pass++) {
      let changed = false;
      const raise = (id, value) => {
        if (value > level.get(id) && value <= people.length) {
          level.set(id, value);
          changed = true;
        }
      };
      for (const [a, b] of couples) {
        const shared = Math.max(level.get(a), level.get(b));
        raise(a, shared);
        raise(b, shared);
      }
      for (const { parents, child } of children) raise(child, Math.max(...parents.map((id) => level.get(id))) + 1);
      if (!changed) return;
    }
  };
  settle();
  // 배우자의 부모처럼 위로 이어지지 않은 사람은 자기 자녀 바로 윗줄로 내립니다.
  const hasParents = new Set(children.map(({ child }) => child));
  for (let pass = 0; pass < people.length; pass++) {
    let changed = false;
    for (const unit of unitsOf(people.map(({ id }) => id), couples)) {
      if (unit.some((id) => hasParents.has(id))) continue;
      const below = children.filter(({ parents }) => parents.some((id) => unit.includes(id))).map(({ child }) => level.get(child));
      if (!below.length || Math.min(...below) - 1 <= level.get(unit[0])) continue;
      for (const id of unit) level.set(id, Math.min(...below) - 1);
      changed = true;
    }
    if (!changed) break;
  }
  settle();
  alignSeparate(people, couples, children, level);
  return level;
}

// 가족선으로 이어지지 않은 사람들은 지금 놓인 높이를 보고 몇 번째 세대인지 정합니다.
function alignSeparate(people, couples, children, level) {
  const links = [...couples, ...children.flatMap(({ parents, child }) => parents.map((id) => [id, child]))];
  const groups = unitsOf(people.map(({ id }) => id), links).sort((a, b) => b.length - a.length);
  const main = groups.shift() ?? [];
  const top = Math.min(...main.map((id) => level.get(id)));
  const heights = new Map(people.map((person) => [person.id, centerOf(person).y]));
  const depth = Math.max(...main.map((id) => level.get(id))) - top;
  const rowHeight = (row) => mean(main.filter((id) => level.get(id) === row).map((id) => heights.get(id)));
  const gap = depth ? (rowHeight(top + depth) - rowHeight(top)) / depth : generationGap;
  if (gap >= 100) {
    const base = mean(main.map((id) => heights.get(id) - level.get(id) * gap));
    for (const group of groups) {
      const shift = Math.round(mean(group.map((id) => (heights.get(id) - base) / gap - level.get(id))));
      for (const id of group) level.set(id, level.get(id) + shift);
    }
  }
  const least = Math.min(...level.values());
  for (const [id, value] of level) level.set(id, value - least);
}

function unitsOf(ids, couples) {
  const linked = new Map(ids.map((id) => [id, []]));
  for (const [a, b] of couples) {
    if (!linked.has(a) || !linked.has(b) || linked.get(a).includes(b)) continue;
    linked.get(a).push(b);
    linked.get(b).push(a);
  }
  const seen = new Set();
  const units = [];
  // 배우자가 하나뿐인 사람부터 따라가면 재혼 가족이 [전 배우자, 본인, 현 배우자] 순서로 놓입니다.
  for (const start of [...ids].sort((a, b) => linked.get(a).length - linked.get(b).length)) {
    if (seen.has(start)) continue;
    const unit = [];
    const stack = [start];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      unit.push(id);
      stack.push(...[...linked.get(id)].sort((a, b) => linked.get(b).length - linked.get(a).length));
    }
    units.push(unit);
  }
  return units;
}

// 순서와 최소 간격을 지키면서 바라는 자리에 가장 가깝게 놓습니다.
function place(units) {
  let offset = 0;
  const blocks = [];
  for (const unit of units) {
    unit.offset = offset;
    offset += unit.ids.length * personGap;
    blocks.push({ sum: unit.want - unit.offset, count: 1, units: [unit] });
    while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).count > blocks.at(-1).sum / blocks.at(-1).count) {
      const last = blocks.pop();
      const previous = blocks.at(-1);
      previous.sum += last.sum;
      previous.count += last.count;
      previous.units.push(...last.units);
    }
  }
  for (const { sum, count, units: members } of blocks) for (const unit of members) unit.x = sum / count + unit.offset;
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function arrangePeople(people, connections) {
  const known = new Map(people.map((person, index) => [person.id, { person, index }]));
  const partnerships = connections.filter((link) => connectionKindOf(link) === 'partnership');
  const children = connections.filter((link) => connectionKindOf(link) === 'parentChild')
    .map(({ parents, child }) => ({ parents: parents.filter((id) => known.has(id)), child }))
    .filter(({ parents, child }) => parents.length && known.has(child));
  const couples = [
    ...partnerships.map(({ source, target }) => [source, target]),
    ...children.filter(({ parents }) => parents.length === 2).map(({ parents }) => parents),
  ].filter(([a, b]) => known.has(a) && known.has(b));
  const level = generationsOf(people, couples, children);

  const units = unitsOf(people.map(({ id }) => id), couples).map((ids) => {
    const [first, second] = ids.map((id) => known.get(id).person);
    // 두 사람이면 남성을 왼쪽에 둡니다.
    if (ids.length === 2 && first.gender === 'female' && second.gender === 'male') ids.reverse();
    return { ids, level: level.get(ids[0]), x: 0, want: 0, first: Math.min(...ids.map((id) => known.get(id).index)) };
  });
  const unitOf = new Map(units.flatMap((unit) => unit.ids.map((id) => [id, unit])));
  const xOf = (id) => unitOf.get(id).x + unitOf.get(id).ids.indexOf(id) * personGap;
  const rows = [];
  for (const unit of units) (rows[unit.level] ??= []).push(unit);
  const filled = rows.filter(Boolean);
  for (const row of filled) {
    row.sort((a, b) => a.first - b.first);
    row.forEach((unit, index) => { unit.x = unit.want = index * personGap * 2; });
    place(row);
  }

  const parentWants = (unit) => unit.ids.flatMap((id, index) => children.filter(({ child }) => child === id)
    .map(({ parents }) => mean(parents.map(xOf)) - index * personGap));
  const childWants = (unit) => children.filter(({ parents }) => unit.ids.includes(parents[0]))
    .map(({ parents, child }) => xOf(child) - (mean(parents.map(xOf)) - unit.x));
  const ageOf = (unit) => {
    const blood = unit.ids.find((id) => children.some(({ child }) => child === id)) ?? unit.ids[0];
    return Number.parseInt(known.get(blood).person.age, 10);
  };
  const sortRow = (row) => {
    const key = new Map(row.map((unit) => {
      const wants = parentWants(unit);
      const from = wants.length ? wants : childWants(unit);
      return [unit, from.length ? mean(from) + (unit.ids.length - 1) * personGap / 2 : unit.x];
    }));
    row.sort((a, b) => {
      const gap = key.get(a) - key.get(b);
      if (Math.abs(gap) > personGap * 0.6) return gap;
      return (ageOf(b) - ageOf(a)) || a.first - b.first;
    });
  };

  for (let round = 0; round < 12; round++) {
    for (const row of filled) {
      if (round < 7) sortRow(row);
      for (const unit of row) {
        const wants = parentWants(unit);
        unit.want = wants.length ? mean(wants) : unit.x;
      }
      place(row);
    }
    for (const row of [...filled].reverse()) {
      for (const unit of row) {
        const wants = childWants(unit);
        unit.want = wants.length ? mean(wants) : unit.x;
      }
      place(row);
    }
  }
  const left = Math.min(...units.map(({ x }) => x));
  for (const unit of units) unit.ids.forEach((id, index) => {
    const { person } = known.get(id);
    const { width, height } = boxOf(person);
    person.x = Math.round(unit.x - left + index * personGap - width / 2);
    person.y = Math.round(filled.indexOf(rows[unit.level]) * generationGap - height / 2);
  });
}

function arrangeSystems(systems, nodes, connections, area) {
  const middle = (area.left + area.right) / 2;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const sides = { left: [], right: [] };
  const rows = systems.map((node) => {
    const linked = connections.filter((link) => connectionKindOf(link) === 'resource' && (link.source === node.id || link.target === node.id))
      .map((link) => byId.get(link.source === node.id ? link.target : link.source))
      .filter((other) => other && nodeKindOf(other) === 'person').map(centerOf);
    return { node, lean: linked.length ? mean(linked.map(({ x }) => x)) - middle : 0, want: linked.length ? mean(linked.map(({ y }) => y)) : 0 };
  }).sort((a, b) => Math.abs(b.lean) - Math.abs(a.lean));
  for (const { node } of rows) {
    // 기관 이름이 낱말 가운데에서 끊기지 않을 만큼 넓힙니다.
    const longest = Math.max(...String(node.name).split(/\s+/).map((word) => letterWidth(word, node.style?.fontSize ?? 13)));
    node.width = Math.max(boxOf(node).width, Math.min(200, Math.ceil(longest / 0.76)));
  }
  for (const row of rows) {
    const { left, right } = sides;
    const wanted = Math.abs(row.lean) < 20 ? (left.length < right.length ? left : right) : row.lean < 0 ? left : right;
    const other = wanted === left ? right : left;
    (wanted.length - other.length >= 2 ? other : wanted).push(row);
  }
  for (const [side, column] of Object.entries(sides)) {
    column.sort((a, b) => a.want - b.want);
    const total = column.reduce((sum, { node }) => sum + boxOf(node).height + systemGap, -systemGap);
    let top = column.length ? mean(column.map(({ want }) => want)) - total / 2 : 0;
    for (const { node } of column) {
      const { width, height } = boxOf(node);
      node.x = Math.round(side === 'left' ? area.left - 130 - width : area.right + 130);
      node.y = Math.round(top);
      top += height + systemGap;
    }
  }
}

const sideRoom = 50;
const cell = 10;

/** 구성원만 감싸는 경계의 자리와 모양. 직사각형에 다른 사람이 들어오면 그 사람을 비켜 가는 모양을 만듭니다. */
export function outlineFor(members, others) {
  const around = (node, extra = 0) => {
    const { x, y } = centerOf(node);
    const half = boxOf(node).height / 2;
    return { left: x - sideRoom - extra, right: x + sideRoom + extra, top: y - half - 12 - extra, bottom: y + half + 48 + extra };
  };
  const boxes = members.map((node) => around(node));
  // 나란히 놓인 구성원 사이는 메워 한 덩어리로 감쌉니다.
  for (const a of members) for (const b of members) {
    const [from, to] = [centerOf(a), centerOf(b)];
    if (from.x >= to.x || Math.abs(from.y - to.y) > 12 || to.x - from.x > personGap * 3) continue;
    const [start, end] = [around(a), around(b)];
    const joint = { left: start.left, right: end.right, top: Math.min(start.top, end.top), bottom: Math.max(start.bottom, end.bottom) };
    if (!others.map(centerOf).some(({ x, y }) => x > joint.left && x < joint.right && y > joint.top && y < joint.bottom)) boxes.push(joint);
  }
  const area = {
    left: Math.min(...boxes.map(({ left }) => left)), right: Math.max(...boxes.map(({ right }) => right)),
    top: Math.min(...boxes.map(({ top }) => top)) - 16, bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
  };
  const rectangle = { x: Math.round(area.left), y: Math.round(area.top), width: Math.round(area.right - area.left), height: Math.round(area.bottom - area.top), shape: 'rounded' };
  const blockers = others.map((node) => around(node)).filter((box) => box.left < area.right && box.right > area.left && box.top < area.bottom && box.bottom > area.top);
  if (!blockers.length) return rectangle;

  const margin = 100;
  const originX = area.left - margin;
  const originY = area.top - margin;
  const columns = Math.ceil((area.right - area.left + margin * 2) / cell);
  const rows = Math.ceil((area.bottom - area.top + margin * 2) / cell);
  const covers = (boxList, index) => {
    const x = originX + (index % columns + 0.5) * cell;
    const y = originY + (Math.floor(index / columns) + 0.5) * cell;
    return boxList.some((box) => x > box.left && x < box.right && y > box.top && y < box.bottom);
  };
  const size = columns * rows;
  const all = Array.from({ length: size }, (_, index) => index);
  const wide = others.map((node) => around(node, -2));
  const blocked = all.map((index) => covers(wide, index));
  const mask = all.map((index) => covers(boxes, index) && !blocked[index]);
  // 통로가 다른 사람에게 바짝 붙지 않도록 통로의 가운데는 조금 떨어뜨립니다.
  const near = others.map((node) => around(node, 6));
  const passable = all.map((index) => !covers(near, index));
  const neighbours = (index) => [
    index % columns ? index - 1 : -1, (index + 1) % columns ? index + 1 : -1, index - columns, index + columns < size ? index + columns : -1,
  ].filter((next) => next >= 0);

  const waiting = boxes.map((box) => all.filter((index) => mask[index] && covers([box], index)));
  const joined = new Set(waiting.shift());
  const absorb = () => {
    for (let index = 0; index < waiting.length; index++) {
      if (!waiting[index].some((spot) => joined.has(spot))) continue;
      for (const spot of waiting.splice(index, 1)[0]) joined.add(spot);
      index = -1;
    }
  };
  const search = (open) => {
    const previous = new Map([...joined].map((index) => [index, -1]));
    const targets = new Set(waiting.flat());
    let queue = [...joined];
    while (queue.length) {
      const next = [];
      for (const index of queue) {
        for (const step of neighbours(index)) {
          if (previous.has(step) || !(open(step) || mask[step])) continue;
          previous.set(step, index);
          next.push(step);
          if (targets.has(step)) return { hit: step, previous };
        }
      }
      queue = next;
    }
    return null;
  };
  for (absorb(); waiting.length; absorb()) {
    const found = search((index) => passable[index]) ?? search((index) => !blocked[index]);
    if (!found) return rectangle;
    const { hit, previous } = found;
    for (let index = hit; index >= 0; index = previous.get(index)) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const spot = index + dy * columns + dx;
        if (spot >= 0 && spot < size && !blocked[spot]) mask[spot] = true;
      }
      joined.add(index);
    }
  }

  // 대각선으로만 닿은 칸은 메워 테두리가 한 줄로 이어지게 합니다.
  for (let index = 0; index + columns + 1 < size; index++) {
    if ((index + 1) % columns === 0) continue;
    const [a, b, c, d] = [index, index + 1, index + columns, index + columns + 1].map((spot) => mask[spot]);
    if (a && d && !b && !c) mask[index + 1] = true;
    if (b && c && !a && !d) mask[index] = true;
  }
  const edges = new Map();
  const inside = (x, y) => x >= 0 && y >= 0 && x < columns && y < rows && mask[y * columns + x];
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    if (!inside(x, y)) continue;
    if (!inside(x, y - 1)) edges.set(`${x},${y}`, [x + 1, y]);
    if (!inside(x + 1, y)) edges.set(`${x + 1},${y}`, [x + 1, y + 1]);
    if (!inside(x, y + 1)) edges.set(`${x + 1},${y + 1}`, [x, y + 1]);
    if (!inside(x - 1, y)) edges.set(`${x},${y + 1}`, [x, y]);
  }
  let best = [];
  while (edges.size) {
    let key = edges.keys().next().value;
    const loop = [];
    while (edges.has(key)) {
      loop.push(key.split(',').map(Number));
      const next = edges.get(key).join(',');
      edges.delete(key);
      key = next;
    }
    if (loop.length > best.length) best = loop;
  }
  const corners = best.filter(([x, y], index) => {
    const [px, py] = best.at(index - 1);
    const [nx, ny] = best[(index + 1) % best.length];
    return !((px === x && nx === x) || (py === y && ny === y));
  });
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const round = (value) => Math.round(value * 1e4) / 1e4;
  return {
    x: Math.round(originX + left * cell), y: Math.round(originY + top * cell), width: (right - left) * cell, height: (bottom - top) * cell, shape: 'custom',
    points: corners.map(([x, y]) => ({ x: round((x - left) / (right - left)), y: round((y - top) / (bottom - top)) })),
  };
}

export function membersOf(boundary, people) {
  if (Array.isArray(boundary.members)) return people.filter(({ id }) => boundary.members.includes(id));
  return people.filter((person) => isInsideBoundary(person, boundary));
}

export function fitBoundary(boundary, members, people) {
  if (!members.length) return;
  delete boundary.points;
  Object.assign(boundary, outlineFor(members, people.filter((person) => !members.includes(person))));
}

/** 세대별로 다시 늘어놓은 새 가계도를 돌려줍니다. 이름·관계·꾸밈은 바꾸지 않습니다. */
export function layoutProject(source) {
  const project = structuredClone(source);
  const { nodes, connections } = project;
  const ofKind = (kind) => nodes.filter((node) => nodeKindOf(node) === kind);
  const people = ofKind('person');
  const boundaries = ofKind('boundary').map((node) => ({ node, members: membersOf(node, people) }));
  if (people.length) arrangePeople(people, connections);
  const extent = (list) => ({
    left: Math.min(...list.map(({ x }) => x)), right: Math.max(...list.map((node) => node.x + boxOf(node).width)),
    top: Math.min(...list.map(({ y }) => y)), bottom: Math.max(...list.map((node) => node.y + boxOf(node).height)),
  });
  for (const { node, members } of boundaries) {
    fitBoundary(node, members, people);
    delete node.members;
  }
  const family = [...people, ...boundaries.filter(({ members }) => members.length).map(({ node }) => node)];
  arrangeSystems(ofKind('system'), nodes, connections, family.length ? extent(family) : { left: 0, right: 0, top: 0, bottom: 0 });
  const drawn = [...family, ...ofKind('system')];
  if (drawn.length) {
    const area = extent(drawn);
    let y = area.bottom + 90;
    for (const note of ofKind('note')) {
      note.x = Math.round(Math.min(...(people.length ? people : drawn).map((node) => node.x)));
      note.y = Math.round(y);
      y += noteBox(note).height + 8;
    }
  }
  if (nodes.length) {
    const { left, top } = extent(nodes);
    for (const node of nodes) {
      node.x += 60 - left;
      node.y += 60 - top;
    }
  }
  return project;
}
