import { connectionKindOf, nodeKindOf } from './engine.js';
import { centerOf, letterWidth, noteBox, wrap } from './layout.js';

const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (value) => String(value ?? '').replace(/[&<>"]/g, (letter) => escapes[letter]);
const num = (value) => Math.round(value * 100) / 100;
export const fontStack = "Pretendard, 'Malgun Gothic', sans-serif";
const fontOf = (style) => esc(style?.fontFamily && style.fontFamily !== 'Noto Sans KR' ? `'${style.fontFamily}', ${fontStack}`.replaceAll("'Serif'", 'serif').replaceAll("'Monospace'", 'monospace') : fontStack);
const dashes = { dashed: '7 5', dotted: '2 4' };
const dashOf = (kind) => (dashes[kind] ? ` stroke-dasharray="${dashes[kind]}"` : '');
export const tones = { close: '#12805a', distant: '#7a8494', conflict: '#d03a48' };

const lineHeight = 16;
const labelLines = (node) => [node.name, node.isDeceased && node.deathDate ? `${node.deathDate} 사망` : ''].filter(Boolean);
const underLabel = (node) => Number(node.y) + (Number(node.height) || 40) + 8 + labelLines(node).length * lineHeight;

function outline(kind, x, y, w, h) {
  const points = (list) => `<polygon points="${list.map(([a, b]) => `${num(x + a * w)},${num(y + b * h)}`).join(' ')}"`;
  switch (kind) {
    case 'circle': return `<ellipse cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" rx="${num(w / 2)}" ry="${num(h / 2)}"`;
    case 'diamond': return points([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
    case 'triangle': return points([[0.5, 0], [1, 1], [0, 1]]);
    case 'hexagon': return points([[0.22, 0], [0.78, 0], [1, 0.5], [0.78, 1], [0.22, 1], [0, 0.5]]);
    case 'rounded': return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${num(Math.min(18, w / 4, h / 4))}"`;
    case 'pill': return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${num(h / 2)}"`;
    default: return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"`;
  }
}

const genderShapes = { male: 'square', female: 'circle', unknown: 'diamond', fetus: 'triangle' };

function person(node) {
  const style = node.style ?? {};
  const [x, y, w, h] = [Number(node.x), Number(node.y), Number(node.width) || 40, Number(node.height) || 40];
  const shape = style.symbolShape && style.symbolShape !== 'standard' ? style.symbolShape : genderShapes[node.gender] ?? 'diamond';
  const stroke = style.strokeColor ?? '#334155';
  const width = style.strokeWidth ?? 2;
  const middle = x + w / 2;
  let out = '';
  if (node.isClient) out += `${outline(shape, x - 5, y - 5, w + 10, h + 10)} fill="#fff" stroke="${stroke}" stroke-width="${width}"/>`;
  out += `${outline(shape, x, y, w, h)} fill="${style.fillColor ?? '#ffffff'}" stroke="${stroke}" stroke-width="${width}"/>`;
  if (node.isDeceased) {
    const inset = shape === 'circle' ? 0.147 : shape === 'diamond' ? 0.25 : 0;
    out += `<path d="M${num(x + w * inset)} ${num(y + h * inset)}L${num(x + w * (1 - inset))} ${num(y + h * (1 - inset))}M${num(x + w * (1 - inset))} ${num(y + h * inset)}L${num(x + w * inset)} ${num(y + h * (1 - inset))}" stroke="${stroke}" stroke-width="${width}" opacity=".75"/>`;
  }
  const font = `font-family="${fontOf(style)}"`;
  if (node.age) {
    out += `<text x="${num(middle)}" y="${num(y + h * (shape === 'triangle' ? 0.8 : 0.5) + 4.5)}" text-anchor="middle" ${font} font-size="13" font-weight="600" fill="${style.detailColor ?? '#334155'}"${node.isDeceased ? ' stroke="#fff" stroke-width="4" paint-order="stroke"' : ''}>${esc(node.age)}</text>`;
  }
  labelLines(node).forEach((line, index) => {
    out += `<text x="${num(middle)}" y="${num(y + h + 20 + index * lineHeight)}" text-anchor="middle" ${font} font-size="${index ? 11 : style.fontSize ?? 13}" font-weight="${index ? 400 : style.fontWeight ?? 600}" fill="${index ? style.detailColor ?? '#64748b' : style.textColor ?? '#1f2937'}" stroke="#fff" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(line)}</text>`;
  });
  return out;
}


function system(node) {
  const style = node.style ?? {};
  const [x, y, w, h] = [Number(node.x), Number(node.y), Number(node.width) || 90, Number(node.height) || 80];
  const size = style.fontSize ?? 13;
  const room = w * (['circle', 'diamond', 'hexagon'].includes(node.shape ?? 'circle') ? 0.78 : 0.88);
  const lines = wrap(node.name, room, size);
  const step = size * 1.25;
  return `${outline(node.shape ?? 'circle', x, y, w, h)} fill="${style.fillColor ?? '#f1f5f9'}" fill-opacity="${style.fillOpacity ?? 1}" stroke="${style.strokeColor ?? '#64748b'}" stroke-width="${style.strokeWidth ?? 1.5}"${dashOf(style.lineStyle)}/>${
    lines.map((line, index) => `<text x="${num(x + w / 2)}" y="${num(y + h / 2 + size * 0.36 + (index - (lines.length - 1) / 2) * step)}" text-anchor="middle" font-family="${fontOf(style)}" font-size="${size}" font-weight="${style.fontWeight ?? 600}" fill="${style.textColor ?? '#334155'}">${esc(line)}</text>`).join('')}`;
}

function smoothPath(points) {
  const count = points.length;
  const toward = (from, to, distance) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const part = Math.min(distance, length / 2) / length;
    return `${num(from.x + (to.x - from.x) * part)} ${num(from.y + (to.y - from.y) * part)}`;
  };
  return points.map((point, index) => `${index ? 'L' : 'M'}${toward(point, points[(index + count - 1) % count], 16)}Q${num(point.x)} ${num(point.y)} ${toward(point, points[(index + 1) % count], 16)}`).join('') + 'Z';
}

function boundary(node) {
  const style = node.style ?? {};
  const [x, y, w, h] = [Number(node.x), Number(node.y), Number(node.width) || 200, Number(node.height) || 200];
  const custom = node.shape === 'custom' && Array.isArray(node.points) && node.points.length > 2;
  const points = custom ? node.points.map((point) => ({ x: x + point.x * w, y: y + point.y * h })) : null;
  const shape = custom ? `<path d="${smoothPath(points)}"` : outline(node.shape === 'custom' ? 'rounded' : node.shape ?? 'rounded', x, y, w, h);
  let label = '';
  if (style.showLabel !== false && node.name) {
    const top = points ? points.filter((point) => point.y <= y + 1).sort((a, b) => a.x - b.x)[0] : { x: x + (node.shape === 'circle' || node.shape === 'diamond' ? w / 2 : 0), y };
    label = `<text x="${num(top.x + 12)}" y="${num(top.y - 7)}" font-family="${fontOf(style)}" font-size="${style.fontSize ?? 12}" font-weight="${style.fontWeight ?? 600}" fill="${style.textColor ?? '#475569'}">${esc(node.name)}</text>`;
  }
  return `${shape} fill="${style.fillColor ?? '#eef3fa'}" fill-opacity="${style.fillOpacity ?? 0.5}" stroke="${style.strokeColor ?? '#94a3b8'}" stroke-width="${style.strokeWidth ?? 1.5}"${dashOf(style.lineStyle ?? 'dashed')}/>${label}`;
}


function note(node) {
  const style = node.style ?? {};
  const { lines, size, step, width, height } = noteBox(node);
  const [x, y] = [Number(node.x), Number(node.y)];
  const box = style.boxShape && style.boxShape !== 'none'
    ? `${outline(style.boxShape, x, y, width, height)} fill="${style.fillColor ?? '#ffffff'}" fill-opacity="${style.fillOpacity ?? 1}" stroke="${style.strokeColor ?? '#94a3b8'}" stroke-width="${style.strokeWidth ?? 1}"/>`
    : `<rect x="${x}" y="${y}" width="${num(width)}" height="${num(height)}" fill="#fff" fill-opacity="0"/>`;
  const at = { left: ['start', 8], center: ['middle', width / 2], right: ['end', width - 8] }[style.textAlign ?? 'left'];
  return box + lines.map((line, index) => `<text x="${num(x + at[1])}" y="${num(y + 6 + step * index + step / 2 + size * 0.36)}" text-anchor="${at[0]}" font-family="${fontOf(style)}" font-size="${size}" font-weight="${style.fontWeight ?? 400}" font-style="${style.fontStyle ?? 'normal'}" text-decoration="${style.textDecoration ?? 'none'}" fill="${style.textColor ?? '#1e293b'}">${esc(line)}</text>`).join('');
}

// 도형 가장자리에서 선이 시작되도록 중심에서 바깥으로 나가는 거리
function edgeDistance(node, dx, dy) {
  const w = (Number(node.width) || 40) / 2 + (node.isClient ? 5 : 0) + 3;
  const h = (Number(node.height) || 40) / 2 + (node.isClient ? 5 : 0) + 3;
  const kind = nodeKindOf(node) === 'person' ? genderShapes[node.gender] : node.shape ?? 'circle';
  if (kind === 'circle') return 1 / Math.hypot(dx / w, dy / h);
  if (kind === 'diamond') return 1 / (Math.abs(dx) / w + Math.abs(dy) / h);
  return Math.min(dx ? w / Math.abs(dx) : Infinity, dy ? h / Math.abs(dy) : Infinity);
}

function between(a, b) {
  const [from, to] = [centerOf(a), centerOf(b)];
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const [dx, dy] = [(to.x - from.x) / length, (to.y - from.y) / length];
  const [start, end] = [edgeDistance(a, dx, dy), edgeDistance(b, dx, dy)];
  if (start + end >= length) return [from, to];
  return [{ x: from.x + dx * start, y: from.y + dy * start }, { x: to.x - dx * end, y: to.y - dy * end }];
}

// 길을 따라 step 간격으로 다시 찍은 점과 그 자리의 법선
function walk(points, step) {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point.x - points[index].x, point.y - points[index].y));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const count = Math.max(1, Math.round(total / step));
  const out = [];
  let [part, passed] = [0, 0];
  for (let index = 0; index <= count; index++) {
    const at = total * index / count;
    while (part < lengths.length - 1 && passed + lengths[part] < at) passed += lengths[part++];
    const [a, b, length] = [points[part], points[part + 1], lengths[part] || 1];
    const share = (at - passed) / length;
    out.push({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share, nx: -(b.y - a.y) / length, ny: (b.x - a.x) / length });
  }
  return out;
}

const lineOf = (points) => points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${num(x)} ${num(y)}`).join('');

// 두 도형을 잇는 길. 곧은 선이 다른 사람 위를 지나면 옆으로 휘어 비켜 갑니다.
function route(a, b, people) {
  const [from, to] = [centerOf(a), centerOf(b)];
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const [nx, ny] = [-(to.y - from.y) / length, (to.x - from.x) / length];
  const others = people.filter((other) => other !== a && other !== b).map((other) => ({ ...centerOf(other), half: (Number(other.width) || 40) / 2 + 9, low: underLabel(other) }));
  const bothPeople = nodeKindOf(a) === 'person' && nodeKindOf(b) === 'person';
  let best = null;
  for (const bow of bothPeople ? [18, -18, 60, -60, 110, -110, 160, -160, 220, -220] : [0, 40, -40, 80, -80, 130, -130, 190, -190]) {
    const control = { x: (from.x + to.x) / 2 + nx * bow * 2, y: (from.y + to.y) / 2 + ny * bow * 2 };
    const curve = Array.from({ length: 41 }, (_, index) => {
      const t = index / 40;
      return { x: from.x * (1 - t) ** 2 + control.x * 2 * t * (1 - t) + to.x * t * t, y: from.y * (1 - t) ** 2 + control.y * 2 * t * (1 - t) + to.y * t * t };
    });
    const outside = (node, { x, y }) => {
      const middle = centerOf(node);
      const distance = Math.hypot(x - middle.x, y - middle.y);
      return distance > 0 && distance >= edgeDistance(node, (x - middle.x) / distance, (y - middle.y) / distance);
    };
    const points = curve.filter((point) => outside(a, point) && outside(b, point));
    if (points.length < 2) return between(a, b);
    const hits = points.filter(({ x, y }) => others.some((other) => Math.abs(x - other.x) < other.half && y > other.y - other.half && y < other.low)).length;
    if (!best || hits < best.hits) best = { hits, points };
    if (!hits) break;
  }
  return best.points;
}

function zigzag(points) {
  const spots = walk(points, 9);
  return lineOf(spots.map(({ x, y, nx, ny }, index) => {
    const swing = index === 0 || index === spots.length - 1 ? 0 : index % 2 ? 5 : -5;
    return { x: x + nx * swing, y: y + ny * swing };
  }));
}

const stroke = (path, { color, width, dash = '', opacity = 1 }) => `<path d="${path}" fill="none" stroke="${color}" stroke-width="${num(width)}" stroke-linejoin="round"${dash}${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`;

/** 정서 관계선: 친밀은 두 줄, 소원은 점선, 갈등은 톱니 */
function feeling(points, dynamic, style = {}) {
  const color = style.color || tones[dynamic];
  const width = style.width || 1.8;
  const opacity = style.opacity ?? 1;
  const dash = style.lineStyle && style.lineStyle !== 'auto' ? dashOf(style.lineStyle) : '';
  if (dynamic === 'conflict') return stroke(zigzag(points), { color, width, dash, opacity });
  if (dynamic === 'distant') return stroke(lineOf(points), { color, width, dash: dash || dashOf('dotted'), opacity });
  return [2.6, -2.6].map((side) => stroke(lineOf(walk(points, 12).map(({ x, y, nx, ny }) => ({ x: x + nx * side, y: y + ny * side }))), { color, width, dash, opacity })).join('');
}

function tag(x, y, text, style = {}) {
  return `<text x="${num(x)}" y="${num(y)}" text-anchor="middle" font-family="${fontOf(style)}" font-size="${style.fontSize ?? 11}" fill="${style.labelColor || '#475569'}" stroke="${style.labelFillColor || '#fff'}" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${esc(text)}</text>`;
}

// 부부선의 길. 사이에 다른 사람이 있으면 위로 돌아갑니다.
function coupleLine(a, b, people) {
  const [left, right] = centerOf(a).x <= centerOf(b).x ? [a, b] : [b, a];
  const [from, to] = [centerOf(left), centerOf(right)];
  const level = Math.abs(from.y - to.y) < 6;
  const blocked = level && people.some((other) => {
    if (other === a || other === b) return false;
    const { x, y } = centerOf(other);
    return x > from.x && x < to.x && Math.abs(y - from.y) < 40;
  });
  if (blocked) {
    const top = Math.min(Number(left.y), Number(right.y)) - 24;
    // 자녀선은 두 사람 가운데 가까운 빈칸에서 내려옵니다.
    const inner = people.filter((other) => other !== a && other !== b).map(centerOf).filter(({ x, y }) => x > from.x && x < to.x && Math.abs(y - from.y) < 40).map(({ x }) => x);
    const drop = (Math.max(...inner) + to.x) / 2;
    return { path: `M${num(from.x)} ${num(Number(left.y) - (left.isClient ? 5 : 0))}V${num(top)}H${num(to.x)}V${num(Number(right.y) - (right.isClient ? 5 : 0))}`, mark: { x: drop, y: top }, drop: { x: drop, y: top }, ends: [{ x: from.x, y: top }, { x: to.x, y: top }] };
  }
  const [start, end] = between(left, right);
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  return { path: `M${num(start.x)} ${num(start.y)}L${num(end.x)} ${num(end.y)}`, mark: middle, drop: middle, ends: [start, end] };
}

function drawConnections(project, byId) {
  const people = project.nodes.filter((node) => nodeKindOf(node) === 'person');
  const all = project.connections;
  const out = new Map();
  const couples = new Map();
  const pair = (ids) => [...ids].sort().join('|');
  for (const link of all.filter((item) => connectionKindOf(item) === 'partnership')) {
    const [a, b] = [byId.get(link.source), byId.get(link.target)];
    if (!a || !b) continue;
    const style = link.style ?? {};
    const line = coupleLine(a, b, people);
    couples.set(pair([a.id, b.id]), line);
    const pen = { color: style.color || '#334155', width: style.width || 2, opacity: style.opacity ?? 1 };
    const dash = style.lineStyle && style.lineStyle !== 'auto' ? dashOf(style.lineStyle) : link.status === 'cohabitation' ? dashOf('dashed') : '';
    let body = stroke(line.path, { ...pen, dash });
    const hasChild = all.some((item) => connectionKindOf(item) === 'parentChild' && item.parents.length === 2 && pair(item.parents) === pair([a.id, b.id]));
    // 자녀선이 내려오는 자리와 겹치지 않게 빗금은 살짝 옆에 긋습니다.
    const at = { x: line.mark.x - (hasChild ? 15 : 0), y: line.mark.y };
    const slashes = { separation: [0], divorce: [-3.5, 3.5] }[link.status] ?? [];
    body += slashes.map((shift) => stroke(`M${num(at.x + shift - 5)} ${num(at.y + 10)}L${num(at.x + shift + 5)} ${num(at.y - 10)}`, { color: pen.color, width: 2 })).join('');
    if (tones[link.dynamic]) {
      const [start, end] = line.ends;
      body += feeling([{ x: start.x, y: start.y - 13 }, { x: end.x, y: end.y - 13 }], link.dynamic);
    }
    if (link.eventDate) body += tag(line.mark.x, line.mark.y - (tones[link.dynamic] ? 26 : 15), link.eventDate, style);
    out.set(link.id, body);
  }

  const descents = all.filter((item) => connectionKindOf(item) === 'parentChild').map((link) => {
    const parents = link.parents.map((id) => byId.get(id)).filter(Boolean);
    const child = byId.get(link.child);
    if (!parents.length || !child) return null;
    let from;
    let couple = '';
    if (parents.length === 2) {
      const key = pair(link.parents);
      let line = couples.get(key);
      if (!line) {
        // 혼인 상태를 모르는 공동 부모는 가는 선으로 이어 줍니다.
        line = coupleLine(...parents, people);
        couples.set(key, line);
        couple = stroke(line.path, { color: '#94a3b8', width: 1.4 });
      }
      from = line.drop;
    } else from = { x: centerOf(parents[0]).x, y: underLabel(parents[0]) };
    const to = { x: centerOf(child).x, y: Number(child.y) - (child.isClient ? 5 : 0) - 1 };
    return { link, parents, from, to, couple, key: pair(link.parents) };
  }).filter(Boolean);
  // 같은 줄로 내려오는 다른 부모의 선이 한 선으로 보이지 않게 높이를 달리합니다.
  const families = new Map();
  for (const item of descents) {
    const family = families.get(item.key) ?? { left: Infinity, right: -Infinity, top: Infinity, floor: -Infinity };
    family.left = Math.min(family.left, item.from.x, item.to.x);
    family.right = Math.max(family.right, item.from.x, item.to.x);
    family.top = Math.min(family.top, item.to.y);
    family.floor = Math.max(family.floor, ...item.parents.map(underLabel));
    families.set(item.key, family);
  }
  const placed = [];
  for (const family of families.values()) {
    let lane = 0;
    while (placed.some((other) => other.lane === lane && Math.abs(other.top - family.top) < 30 && other.left < family.right + 8 && other.right > family.left - 8)) lane++;
    family.lane = lane;
    const base = family.top - 30;
    family.bus = Math.max(base - lane * 11, Math.min(family.floor + 6, base));
    placed.push(family);
  }
  for (const { link, from, to, couple, key } of descents) {
    const style = link.style ?? {};
    const { bus } = families.get(key);
    const auto = { adopted: 'dashed', foster: 'dotted' }[link.childType];
    const pen = { color: style.color || '#334155', width: style.width || 2, opacity: style.opacity ?? 1, dash: dashOf(style.lineStyle && style.lineStyle !== 'auto' ? style.lineStyle : auto) };
    const path = to.y > from.y + 12 ? `M${num(from.x)} ${num(from.y)}V${num(bus)}H${num(to.x)}V${num(to.y)}` : `M${num(from.x)} ${num(from.y)}L${num(to.x)} ${num(to.y)}`;
    let body = couple + stroke(path, pen);
    if (tones[link.dynamic]) body += feeling([{ x: from.x + 7, y: from.y + 4 }, { x: to.x + 7, y: to.y - 2 }], link.dynamic);
    out.set(link.id, body);
  }

  for (const link of all.filter((item) => connectionKindOf(item) === 'resource')) {
    const [a, b] = [byId.get(link.source), byId.get(link.target)];
    if (!a || !b) continue;
    const style = link.style ?? {};
    const way = route(a, b, people);
    const color = style.color || tones[link.dynamic] || '#64748b';
    const toEnd = link.flow === 'target' || link.flow === 'both';
    const toStart = link.flow === 'source' || link.flow === 'both';
    const head = (tip, behind) => {
      const length = Math.hypot(tip.x - behind.x, tip.y - behind.y) || 1;
      const [dx, dy] = [(tip.x - behind.x) / length, (tip.y - behind.y) / length];
      return `<polygon points="${num(tip.x)},${num(tip.y)} ${num(tip.x - dx * 11 - dy * 5)},${num(tip.y - dy * 11 + dx * 5)} ${num(tip.x - dx * 11 + dy * 5)},${num(tip.y - dy * 11 - dx * 5)}" fill="${color}"/>`;
    };
    const spots = walk(way, 4);
    // 화살표 속으로 선이 들어가지 않게 그만큼 줄입니다.
    const line = spots.length > 8 ? spots.slice(toStart ? 2 : 0, toEnd ? -2 : undefined) : spots;
    let body = tones[link.dynamic] ? feeling(line, link.dynamic, style)
      : stroke(lineOf(line), { color, width: style.width || 1.6, opacity: style.opacity ?? 1, dash: dashOf(style.lineStyle) });
    if (toEnd) body += head(spots.at(-1), spots.at(-Math.min(3, spots.length)));
    if (toStart) body += head(spots[0], spots[Math.min(2, spots.length - 1)]);
    out.set(link.id, body);
  }
  return out;
}

const legendWay = [{ x: 3, y: 11 }, { x: 41, y: 11 }];
const sample = (body) => `<svg width="44" height="22" viewBox="0 0 44 22" x="0" y="0">${body}</svg>`;
const legendLine = (dash = '') => stroke('M3 11H41', { color: '#334155', width: 2, dash });
const slash = (x) => stroke(`M${x - 4} 19L${x + 4} 3`, { color: '#334155', width: 2 });

/** 그림에 실제로 쓰인 기호만 모은 범례 */
export function legendItems({ nodes, connections }) {
  const people = nodes.filter((node) => nodeKindOf(node) === 'person');
  const kinds = (kind) => connections.filter((link) => connectionKindOf(link) === kind);
  const symbol = (shape, extra = '') => `${outline(shape, 13, 2, 18, 18)} fill="#fff" stroke="#334155" stroke-width="1.8"/>${extra}`;
  const status = (value) => kinds('partnership').some((link) => link.status === value);
  const child = (value) => kinds('parentChild').some((link) => link.childType === value);
  const flows = kinds('resource').some(({ flow }) => flow !== 'none');
  const mood = (value) => connections.some(({ dynamic }) => dynamic === value);
  return [
    [people.some(({ gender }) => gender === 'male'), '남성', symbol('square')],
    [people.some(({ gender }) => gender === 'female'), '여성', symbol('circle')],
    [people.some(({ gender }) => gender === 'unknown'), '성별 미상', symbol('diamond')],
    [people.some(({ gender }) => gender === 'fetus'), '태아', symbol('triangle')],
    [people.some(({ isClient }) => isClient), '대상자', `${outline('square', 12, 1, 20, 20)} fill="#fff" stroke="#334155" stroke-width="1.6"/>${outline('square', 15.5, 4.5, 13, 13)} fill="#fff" stroke="#334155" stroke-width="1.6"/>`],
    [people.some(({ isDeceased }) => isDeceased), '사망', symbol('square', stroke('M13 2L31 20M31 2L13 20', { color: '#334155', width: 1.6 }))],
    [status('married'), '결혼', legendLine()],
    [status('cohabitation'), '동거', legendLine(dashOf('dashed'))],
    [status('separation'), '별거', legendLine() + slash(22)],
    [status('divorce'), '이혼', legendLine() + slash(19) + slash(26)],
    [child('adopted'), '입양', stroke('M22 1V21', { color: '#334155', width: 2, dash: ' stroke-dasharray="5 3"' })],
    [child('foster'), '위탁', stroke('M22 1V21', { color: '#334155', width: 2, dash: dashOf('dotted') })],
    [mood('close'), '친밀·강한 지지', feeling(legendWay, 'close')],
    [mood('distant'), '소원', feeling(legendWay, 'distant')],
    [mood('conflict'), '갈등', feeling(legendWay, 'conflict')],
    [flows, '자원의 방향', `${stroke('M3 11H33', { color: '#64748b', width: 1.6 })}<polygon points="41,11 31,6.5 31,15.5" fill="#64748b"/>`],
    [nodes.some((node) => nodeKindOf(node) === 'boundary'), '동거가구·경계', `${outline('rounded', 4, 3, 36, 16)} fill="#eef3fa" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 3"/>`],
  ].filter(([used]) => used).map(([, name, body]) => ({ name, body: sample(body) }));
}

export function extentOf(project) {
  const area = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  const grow = (left, top, right, bottom) => {
    area.left = Math.min(area.left, left);
    area.top = Math.min(area.top, top);
    area.right = Math.max(area.right, right);
    area.bottom = Math.max(area.bottom, bottom);
  };
  for (const node of project.nodes) {
    const [x, y, w, h] = [Number(node.x), Number(node.y), Number(node.width) || 40, Number(node.height) || 40];
    const kind = nodeKindOf(node);
    if (kind === 'person') {
      const half = Math.max(w / 2 + 6, ...labelLines(node).map((line, index) => letterWidth(line, index ? 11 : node.style?.fontSize ?? 13) / 2 + 3));
      grow(x + w / 2 - half, y - 30, x + w / 2 + half, underLabel(node));
    } else if (kind === 'note') {
      const { width, height } = noteBox(node);
      grow(x, y, x + width, y + height);
    } else grow(x - 3, y - (kind === 'boundary' ? 22 : 3), x + w + 3, y + h + 3);
  }
  return project.nodes.length ? area : { left: 0, top: 0, right: 400, bottom: 300 };
}

/** 그림 조각을 [종류, id, SVG] 순서로 돌려줍니다. 뒤에 있는 것이 위에 그려집니다. */
export function drawProject(project) {
  const byId = new Map(project.nodes.map((node) => [node.id, node]));
  const ofKind = (kind, draw) => project.nodes.filter((node) => nodeKindOf(node) === kind).map((node) => ['node', node.id, draw(node)]);
  const lines = drawConnections(project, byId);
  return [
    ...ofKind('boundary', boundary),
    ...project.connections.filter(({ id }) => lines.has(id)).map(({ id }) => ['line', id, lines.get(id)]),
    ...ofKind('system', system), ...ofKind('person', person), ...ofKind('note', note),
  ];
}

/** 파일이나 다른 문서에 붙일 때 쓰는 완성된 SVG */
export function exportSvg(project, { legend = true, fonts = '' } = {}) {
  const area = extentOf(project);
  const items = legend ? legendItems(project) : [];
  const pad = 28;
  const width = Math.max(area.right - area.left, items.length ? 420 : 0) + pad * 2;
  let [x, y, rows] = [0, 0, ''];
  for (const { name, body } of items) {
    const step = 54 + letterWidth(name, 12) + 18;
    if (x && x + step > width - pad * 2) [x, y] = [0, y + 28];
    rows += `<g transform="translate(${num(x)} ${y})">${body}<text x="50" y="15" font-family="${esc(fontStack)}" font-size="12" fill="#475569">${esc(name)}</text></g>`;
    x += step;
  }
  const legendHeight = items.length ? y + 28 + 30 : 0;
  const height = area.bottom - area.top + pad * 2 + legendHeight;
  return {
    width: Math.ceil(width), height: Math.ceil(height),
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width)}" height="${Math.ceil(height)}" viewBox="0 0 ${Math.ceil(width)} ${Math.ceil(height)}">${fonts}<rect width="100%" height="100%" fill="#fff"/><g transform="translate(${num(pad - area.left)} ${num(pad - area.top)})">${
      drawProject(project).map(([, , body]) => `<g>${body}</g>`).join('')}</g>${items.length ? `<g transform="translate(${pad} ${num(area.bottom - area.top + pad * 2 + 14)})"><path d="M0 -16H${num(width - pad * 2)}" stroke="#dde1e8"/>${rows}</g>` : ''}</svg>`,
  };
}
