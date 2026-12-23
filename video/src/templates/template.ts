import { cloneAnimations } from "@/animation";
import { isLeafChannelData } from "@/animation/channel-data";
import { isScalarChannel } from "@/animation/interpolation";
import { TracksSnapshotCommand } from "@/commands/timeline/tracks-snapshot";
import { EditorCore } from "@/core";
import { scaleValues } from "@/presets/channels";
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

function scaleParam<T extends CreateTimelineElement>(element: T, key: string, factor: number): T {
	const value = element.params[key];
	const data = element.animations?.[key];
	const scaled = typeof value === "number" ? { ...element, params: { ...element.params, [key]: value * factor } } : element;
	if (!data || !isLeafChannelData(data) || !isScalarChannel(data)) return scaled;
	return { ...scaled, animations: { ...element.animations, [key]: scaleValues(data, factor, 0) } };
}

/** 화면 크기가 다른 영상에 맞춥니다. 위치는 화면 비율로, 크기는 짧은 변을 기준으로 바꿉니다. */
export function fitTemplate(template: Template, canvas: TCanvasSize): Template {
	const { width, height } = template.canvas;
	if (width === canvas.width && height === canvas.height) return template;
	const size = Math.min(canvas.width, canvas.height) / Math.min(width, height);
	const tall = canvas.height / height;
	const factors: [string, number][] = [
		["transform.positionX", canvas.width / width],
		["transform.positionY", tall],
		// 글자 크기는 화면 높이에, 배경 여백은 글자 크기에 비례해서 그려집니다.
		["fontSize", size / tall],
		["background.paddingX", tall],
		["background.paddingY", tall],
		["background.offsetX", size],
		["background.offsetY", size],
	];
	// 도형은 짧은 변 길이의 정사각형에 배율을 곱해 그립니다. 화면을 꽉 채우던 바탕과 띠는 새 화면도 꽉 채웁니다.
	const fills = (element: CreateTimelineElement, key: string, side: number) => element.type === "graphic" && Number(element.params[key] ?? 1) * Math.min(width, height) >= side - 1;
	return {
		...template,
		canvas,
		items: template.items.map(({ track, element }) => {
			const stretch: [string, number][] = [
				...(fills(element, "transform.scaleX", width) ? [["transform.scaleX", canvas.width / width / size] as [string, number]] : []),
				...(fills(element, "transform.scaleY", height) ? [["transform.scaleY", tall / size] as [string, number]] : []),
			];
			return { track, element: [...factors, ...stretch].reduce((item, [key, factor]) => scaleParam(item, key, factor), element) };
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
