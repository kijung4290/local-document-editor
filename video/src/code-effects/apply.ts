import { toast } from "sonner";
import { EditorCore } from "@/core";
import { effectsRegistry } from "@/effects/registry";
import { buildDefaultParamValues } from "@/params/registry";
import { type ClipTransition, type CreateTimelineElement, findTrackInSceneTracks, isVisualElement, type TimelineElement } from "@/timeline";
import { type MediaTime, roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import { buildEffectElement } from "@/timeline/element-utils";
import { hasArea } from "./area";
import { areTouching } from "./transitions";

type Update = { trackId: string; elementId: string; patch: Partial<TimelineElement> };

export function defaultTransition(type: string): ClipTransition {
	return {
		type,
		params: buildDefaultParamValues(effectsRegistry.get(type).params),
		duration: roundMediaTime({ time: TICKS_PER_SECOND * 0.8 }),
	};
}

function commit(updates: Update[]): void {
	EditorCore.getInstance().timeline.updateElements({ updates });
}

const trackOf = (trackId: string) =>
	findTrackInSceneTracks({ tracks: EditorCore.getInstance().scenes.getActiveScene().tracks, trackId });

/** 클립에서 `time`에 가까운 쪽 끝에 전환을 넣습니다. 이어진 클립이 있으면 그 사이에 들어갑니다. */
export function applyTransition({ trackId, elementId, type, time }: { trackId: string; elementId: string; type: string; time: MediaTime | number }): void {
	const elements: TimelineElement[] = [...(trackOf(trackId)?.elements ?? [])];
	const element = elements.find((item) => item.id === elementId);
	if (!element || !isVisualElement(element)) {
		toast.error("영상, 사진, 글자 클립에만 전환을 넣을 수 있습니다.");
		return;
	}
	const transition = defaultTransition(type);
	if (time - element.startTime <= element.duration / 2) {
		commit([{ trackId, elementId, patch: { transitionIn: transition } }]);
		return;
	}
	const next = elements.find((item) => item !== element && item.startTime > element.startTime && areTouching(element, item));
	commit([next ? { trackId, elementId: next.id, patch: { transitionIn: transition } } : { trackId, elementId, patch: { transitionOut: transition } }]);
}

/** 고른 클립에, 없으면 재생선에서 가장 가까운 컷에 넣습니다. */
export function applyTransitionHere(type: string): void {
	const editor = EditorCore.getInstance();
	const time = editor.playback.getCurrentTime();
	const selected = editor.selection.getSelectedElements();
	if (selected.length === 1) {
		applyTransition({ ...selected[0], type, time });
		return;
	}
	const main = editor.scenes.getActiveScene().tracks.main;
	const nearest = [...main.elements].sort(
		(a, b) => distance(a, time) - distance(b, time),
	)[0];
	if (!nearest) {
		toast.error("타임라인에 클립을 먼저 넣어 주세요.");
		return;
	}
	applyTransition({ trackId: main.id, elementId: nearest.id, type, time });
}

const distance = (element: TimelineElement, time: number) =>
	Math.min(Math.abs(element.startTime - time), Math.abs(element.startTime + element.duration - time));

/** 본 트랙에서 맞붙은 클립 사이마다 넣고 개수를 알려 줍니다. */
export function applyTransitionToAllCuts(type: string): void {
	const { main } = EditorCore.getInstance().scenes.getActiveScene().tracks;
	const sorted = [...main.elements].sort((a, b) => a.startTime - b.startTime);
	const updates = sorted.flatMap((element, index): Update[] =>
		index > 0 && areTouching(sorted[index - 1], element) ? [{ trackId: main.id, elementId: element.id, patch: { transitionIn: defaultTransition(type) } }] : [],
	);
	if (updates.length === 0) {
		toast.error("맞붙은 클립이 없습니다. 영상을 자르거나 클립을 이어 붙여 주세요.");
		return;
	}
	commit(updates);
	toast.success(`컷 ${updates.length}곳에 전환을 넣었습니다.`);
}

export type InsertLayer = (element: CreateTimelineElement) => void;
/** 비어 있는 효과 트랙에, 없으면 맨 위에 새로 만들어 넣습니다. */
export const insertLayer: InsertLayer = (element) => EditorCore.getInstance().timeline.insertElement({ placement: { mode: "auto", trackType: "effect" }, element });

/** 재생선 자리에 효과 조각을 놓습니다. 자리가 있는 효과는 영상이 끝난 뒤까지 길어지지 않게 합니다. */
export function addEffectLayer(type: string, startTime: MediaTime, insert: InsertLayer = insertLayer): void {
	const { timeline } = EditorCore.getInstance();
	const element = buildEffectElement({ effectType: type, startTime });
	const left = timeline.getTotalDuration() - startTime;
	if (hasArea(type) && left > 0 && left < element.duration) element.duration = roundMediaTime({ time: left });
	insert(element);
}
