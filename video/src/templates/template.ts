import { cloneAnimations } from "@/animation";
import { TracksSnapshotCommand } from "@/commands/timeline/tracks-snapshot";
import { EditorCore } from "@/core";
import { changeKeys } from "@/presets/channels";
import type { TCanvasSize } from "@/project/types";
import type { CreateTimelineElement, ElementRef, SceneTracks, TimelineElement } from "@/timeline";
import { buildEmptyTrack } from "@/timeline/placement";
import { getTrackTypeForElementType } from "@/timeline/placement/compatibility";
import { addMediaTime, type MediaTime, roundMediaTime } from "@/wasm";

/** 여러 조각을 한 덩어리로 넣는 묶음. 조각의 startTime 은 템플릿이 시작한 뒤의 시간이고 track 0 이 맨 위입니다. */
export type Template = {
	id: string;
	name: string;
	canvas: TCanvasSize;
	items: { track: number; element: CreateTimelineElement }[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
/** 원본 파일이 따로 있어야 하는 영상·사진·소리는 템플릿에 담지 않습니다. */
export const canGoInTemplate = (type: unknown): boolean => type === "text" || type === "graphic" || type === "sticker" || type === "effect";

export function isTemplate(value: unknown): value is Template {
	return (
		isRecord(value) &&
		typeof value.id === "string" &&
		typeof value.name === "string" &&
		isRecord(value.canvas) &&
		Number(value.canvas.width) > 0 &&
		Number(value.canvas.height) > 0 &&
		Array.isArray(value.items) &&
		value.items.length > 0 &&
		value.items.every(({ track, element } = {}) => Number.isInteger(track) && isRecord(element) && canGoInTemplate(element.type) && isRecord(element.params) && Number(element.duration) > 0 && Number(element.startTime) >= 0)
	);
}

export const templateLength = (template: Template): number => Math.max(...template.items.map(({ element }) => element.startTime + element.duration));

type Change = { factor: number; shift: number };

function changeParam<T extends CreateTimelineElement>(element: T, key: string, { factor, shift }: Change): T {
	const value = element.params[key];
	return {
		...element,
		...(typeof value === "number" && { params: { ...element.params, [key]: value * factor + shift } }),
		...(element.animations && { animations: changeKeys(element.animations, key, factor, shift) }),
	};
}

const shortSide = (canvas: TCanvasSize) => Math.min(canvas.width, canvas.height);

/**
 * 한 방향의 위치를 새 화면으로 옮길 식을 조각마다 구합니다. 가까이 모인 조각은 한 덩어리로 보고
 * 서로의 간격을 크기와 같은 비율로 바꿉니다. 덩어리는 화면 끝에 닿아 있었으면 그 끝에 붙이고, 아니면 화면에서 같은 비율의 자리에 둡니다.
 */
function fitPositions(elements: readonly CreateTimelineElement[], side: "width" | "height", from: TCanvasSize, to: TCanvasSize): Map<CreateTimelineElement, Change> {
	const [position, scale] = side === "width" ? ["transform.positionX", "transform.scaleX"] : ["transform.positionY", "transform.scaleY"];
	const [length, next] = [from[side], to[side]];
	// 화면을 꽉 채운 조각은 화면을 따라 늘어나므로 어느 덩어리에도 넣지 않습니다.
	const changes = new Map(elements.map((element) => [element, { factor: next / length, shift: 0 }]));
	const spots = elements
		.map((element) => ({ element, at: Number(element.params[position] ?? 0), half: element.type === "graphic" ? (Number(element.params[scale] ?? 1) * shortSide(from)) / 2 : 0 }))
		.filter(({ half }) => half * 2 < length - 1)
		.sort((a, b) => a.at - b.at);
	const clusters: (typeof spots)[] = [];
	for (const [index, spot] of spots.entries()) {
		if (index > 0 && spot.at - spots[index - 1].at <= length / 4) clusters[clusters.length - 1].push(spot);
		else clusters.push([spot]);
	}
	for (const cluster of clusters) {
		const low = Math.min(...cluster.map(({ at, half }) => at - half));
		const high = Math.max(...cluster.map(({ at, half }) => at + half));
		const atStart = low <= 1 - length / 2;
		const atEnd = high >= length / 2 - 1;
		const size = shortSide(to) / shortSide(from);
		// 양 끝에 걸쳤거나 그대로는 새 화면을 넘으면 간격도 화면을 따라 바꿉니다.
		const factor = (atStart && atEnd) || (high - low) * size > next ? next / length : size;
		const anchor = atStart ? -0.5 : atEnd ? 0.5 : (low + high) / 2 / length;
		for (const { element } of cluster) changes.set(element, { factor, shift: anchor * (next - length * factor) });
	}
	return changes;
}

/** 화면 크기가 다른 영상에 맞춥니다. 크기와 간격은 짧은 변을 기준으로, 놓인 자리는 화면 비율로 바꿉니다. */
export function fitTemplate(template: Template, canvas: TCanvasSize): Template {
	const { width, height } = template.canvas;
	if (width === canvas.width && height === canvas.height) return template;
	const size = shortSide(canvas) / shortSide(template.canvas);
	const tall = canvas.height / height;
	const elements = template.items.map(({ element }) => element);
	const [across, down] = (["width", "height"] as const).map((side) => fitPositions(elements, side, template.canvas, canvas));
	const factors: [string, number][] = [
		// 글자 크기는 화면 높이에, 배경 여백은 글자 크기에 비례해서 그려집니다.
		["fontSize", size / tall],
		["background.paddingX", tall],
		["background.paddingY", tall],
		["background.offsetX", size],
		["background.offsetY", size],
	];
	// 도형은 짧은 변 길이의 정사각형에 배율을 곱해 그립니다. 화면을 꽉 채우던 바탕과 띠는 새 화면도 꽉 채웁니다.
	const fills = (element: CreateTimelineElement, key: string, side: number) => element.type === "graphic" && Number(element.params[key] ?? 1) * shortSide(template.canvas) >= side - 1;
	return {
		...template,
		canvas,
		items: template.items.map(({ track, element }) => {
			const stretch: [string, number][] = [
				...(fills(element, "transform.scaleX", width) ? [["transform.scaleX", canvas.width / width / size] as [string, number]] : []),
				...(fills(element, "transform.scaleY", height) ? [["transform.scaleY", tall / size] as [string, number]] : []),
			];
			const moved = changeParam(changeParam(element, "transform.positionX", across.get(element) as Change), "transform.positionY", down.get(element) as Change);
			return { track, element: [...factors, ...stretch].reduce((item, [key, factor]) => changeParam(item, key, { factor, shift: 0 }), moved) };
		}),
	};
}

/** 템플릿을 한 묶음으로 넣고 고릅니다. 맨 위 트랙들이 비어 있으면 그 자리를 씁니다. */
export function insertTemplate(source: Template, startTime: MediaTime): void {
	const editor = EditorCore.getInstance();
	const template = fitTemplate(source, editor.project.getActive().settings.canvasSize);
	const before = editor.scenes.getActiveScene().tracks;
	const group = { id: crypto.randomUUID() as string, name: template.name };
	const rows = [...new Set(template.items.map((item) => item.track))]
		.sort((a, b) => a - b)
		.map((row) => {
			const elements = template.items
				.filter((item) => item.track === row)
				.map(({ element }) => ({
					...structuredClone(element),
					id: crypto.randomUUID() as string,
					group,
					startTime: addMediaTime({ a: startTime, b: element.startTime }),
					animations: cloneAnimations({ animations: element.animations, shouldRegenerateKeyframeIds: true }),
				})) as TimelineElement[];
			return { type: getTrackTypeForElementType({ elementType: elements[0].type }), elements };
		});
	const end = startTime + templateLength(template);
	const reuse = rows.every(({ type }, index) => {
		const track = before.overlay[index];
		return track?.type === type && !("hidden" in track && track.hidden) && track.elements.every((element) => element.startTime + element.duration <= startTime || element.startTime >= end);
	});
	const placed = rows.map(({ type, elements }, index) => {
		const track = reuse ? before.overlay[index] : buildEmptyTrack({ id: crypto.randomUUID(), type });
		return { ...track, elements: [...track.elements, ...elements].sort((a, b) => a.startTime - b.startTime) } as SceneTracks["overlay"][number];
	});
	const after: SceneTracks = { ...before, overlay: [...placed, ...before.overlay.slice(reuse ? rows.length : 0)] };
	editor.command.execute({ command: new TracksSnapshotCommand({ before, after }) });
	editor.selection.setSelectedElements({ elements: placed.flatMap((track, index) => rows[index].elements.map((element): ElementRef => ({ trackId: track.id, elementId: element.id }))) });
}

/** 고른 조각을 템플릿으로 떠냅니다. 담을 수 있는 조각이 없으면 null 입니다. */
export function captureTemplate(name: string): { template: Template; skipped: number } | null {
	const editor = EditorCore.getInstance();
	const { overlay, main } = editor.scenes.getActiveScene().tracks;
	const ids = new Set(editor.selection.getSelectedElements().map((ref) => ref.elementId));
	const picked = [...overlay, main].flatMap((track, index) => (track.elements as TimelineElement[]).filter((element) => ids.has(element.id) && canGoInTemplate(element.type)).map((element) => ({ index, element })));
	if (picked.length === 0) return null;
	const start = Math.min(...picked.map(({ element }) => element.startTime));
	const rows = [...new Set(picked.map((item) => item.index))];
	const items = picked.map(({ index, element: { id: _id, group: _group, ...element } }) => ({ track: rows.indexOf(index), element: { ...element, startTime: roundMediaTime({ time: element.startTime - start }) } as CreateTimelineElement }));
	const { width, height } = editor.project.getActive().settings.canvasSize;
	return { template: structuredClone({ id: crypto.randomUUID(), name, canvas: { width, height }, items }), skipped: ids.size - picked.length };
}
