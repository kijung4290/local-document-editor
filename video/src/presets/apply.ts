import { toast } from "sonner";
import { type InsertLayer, insertLayer } from "@/code-effects/apply";
import { hasArea, showClipEffects } from "@/code-effects/area";
import { usePropertiesStore } from "@/components/editor/panels/properties/stores/properties-store";
import { EditorCore } from "@/core";
import { ADJUSTMENT_LAYER, buildDefaultEffectInstance } from "@/effects";
import type { ElementRef, TimelineElement } from "@/timeline";
import { buildAdjustmentLayer, getLayerEffects, isVisualElement } from "@/timeline/element-utils";
import type { MediaTime } from "@/wasm";
import { buildPresetPatch, type Preset } from "./preset";

/** 끌어 놓은 클립이 고른 클립 가운데 하나이면 고른 클립 모두에, 아니면 그 클립에만 넣습니다. */
function pickClips(target?: ElementRef) {
	const editor = EditorCore.getInstance();
	const selected = editor.selection.getSelectedElements();
	const elements = !target || selected.some((item) => item.elementId === target.elementId) ? selected : [target];
	return editor.timeline.getElementsWithTracks({ elements }).filter(({ element }) => element.type === "effect" || isVisualElement(element));
}

/** 고른 클립에 한꺼번에 넣습니다. 실행 취소도 한 번에 됩니다. 넣을 클립이 없으면 false 입니다. */
function patchClips(build: (element: TimelineElement) => Partial<TimelineElement> | null, target?: ElementRef): boolean {
	const editor = EditorCore.getInstance();
	const updates = pickClips(target).flatMap(({ track, element }) => {
		const patch = build(element);
		return patch ? [{ trackId: track.id, elementId: element.id, patch }] : [];
	});
	if (updates.length === 0) return false;
	editor.timeline.updateElements({ updates });
	if (updates.length === 1) {
		showClipEffects(editor, updates[0].trackId, updates[0].elementId);
	} else {
		for (const { element } of pickClips(target)) usePropertiesStore.getState().setActiveTab({ elementType: element.type, tabId: "effects" });
		toast.success(`클립 ${updates.length}개에 넣었습니다.`);
	}
	return true;
}

export function addEffectToClips(effectType: string, target?: ElementRef): boolean {
	return patchClips((element) => {
		const effect = buildDefaultEffectInstance({ effectType });
		if (element.type === "effect") return { effectType: ADJUSTMENT_LAYER, effects: [...getLayerEffects(element), effect] } as Partial<TimelineElement>;
		return isVisualElement(element) ? { effects: [...(element.effects ?? []), effect] } : null;
	}, target);
}

export function applyPreset(preset: Preset, target?: ElementRef): boolean {
	const { canvasSize: canvas } = EditorCore.getInstance().project.getActive().settings;
	return patchClips((element) => buildPresetPatch({ element, preset, canvas }), target);
}

/** 재생선 자리에 조정 레이어를 놓습니다. 효과나 프리셋을 주면 담아서 놓습니다. 놓을 트랙이 정해져 있으면 insert 로 넣습니다. */
export function addAdjustmentLayer({ startTime, effectType, preset }: { startTime?: MediaTime; effectType?: string; preset?: Preset } = {}, insert: InsertLayer = insertLayer): void {
	const editor = EditorCore.getInstance();
	const element = buildAdjustmentLayer({
		startTime: startTime ?? editor.playback.getCurrentTime(),
		effects: effectType ? [buildDefaultEffectInstance({ effectType })] : [],
	});
	const { canvasSize: canvas } = editor.project.getActive().settings;
	const patch = preset && buildPresetPatch({ element: { ...element, id: "" }, preset, canvas });
	insert({ ...element, ...patch } as typeof element);
	usePropertiesStore.getState().setActiveTab({ elementType: "effect", tabId: "effects" });
}

/** 더블클릭하거나 + 를 눌렀을 때. 고른 클립이 없으면 조정 레이어로 놓습니다. */
export function addEffectHere(effectType: string, addArea: (type: string, time: MediaTime) => void): void {
	const now = EditorCore.getInstance().playback.getCurrentTime();
	if (hasArea(effectType)) addArea(effectType, now);
	else if (!addEffectToClips(effectType)) addAdjustmentLayer({ effectType });
}

export function applyPresetHere(preset: Preset): void {
	if (applyPreset(preset)) return;
	if (preset.effects.length > 0) addAdjustmentLayer({ preset });
	else toast.error("움직임을 넣을 클립을 타임라인에서 먼저 골라 주세요.");
}
