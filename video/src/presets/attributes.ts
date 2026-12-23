import { toast } from "sonner";
import { create } from "zustand";
import { cloneAnimations, isEffectParamPath } from "@/animation";
import type { ElementAnimations } from "@/animation/types";
import { EditorCore } from "@/core";
import type { ParamValues } from "@/params";
import { getBuiltInElementParams, getElementParam } from "@/params/registry";
import type { ElementRef, TimelineElement } from "@/timeline";
import { hasEffectStack, isMaskableElement, isVisualElement } from "@/timeline/element-utils";
import { buildPresetPatch, capturePreset, fitToDuration, isMotionPath } from "./preset";

/** 화면에 떠 있는 대화상자. 타임라인, 속성, 단축키 어디서든 엽니다. */
export type EditorDialog = { kind: "attributes" } | { kind: "template" } | { kind: "preset"; ref: ElementRef; effectId?: string };
export const useEditorDialog = create<{ dialog: EditorDialog | null }>(() => ({ dialog: null }));
export const openDialog = (dialog: EditorDialog | null) => useEditorDialog.setState({ dialog });

export type AttributeKey = "motion" | "opacity" | "text" | "volume" | "masks" | "transition" | "effects";

const VISUAL = getKeys("image");
const PARAMS: Partial<Record<AttributeKey, string[]>> = {
	motion: VISUAL.filter((key) => key.startsWith("transform.")),
	opacity: ["opacity", "blendMode"],
	text: getKeys("text").filter((key) => key !== "content" && !VISUAL.includes(key)),
	volume: getKeys("audio"),
};

function getKeys(type: "image" | "text" | "audio"): string[] {
	return getBuiltInElementParams({ type }).map((param) => param.key);
}

const LABELS: Record<AttributeKey, string> = {
	motion: "위치·크기·회전",
	opacity: "불투명도·합성",
	text: "글자 모양 (글꼴·크기·색·배경)",
	volume: "소리 크기",
	masks: "가리기",
	transition: "전환",
	effects: "효과",
};

/** 두 조각이 함께 가질 수 있는 속성인지 */
function shares(key: AttributeKey, source: TimelineElement, target: TimelineElement): boolean {
	const params = PARAMS[key];
	if (params) return params.some((param) => getElementParam({ element: source, key: param }) && getElementParam({ element: target, key: param }));
	if (key === "masks") return isMaskableElement(source) && isMaskableElement(target) && (source.masks?.length ?? 0) > 0;
	if (key === "transition") return isVisualElement(source) && isVisualElement(target) && Boolean(source.transitionIn || source.transitionOut);
	return hasEffectStack(source) && (source.effects?.length ?? 0) > 0 && hasEffectStack(target);
}

function readCopied(): TimelineElement | null {
	const entry = EditorCore.getInstance().clipboard.getEntry();
	return entry?.type === "elements" && entry.items[0] ? ({ ...entry.items[0].element, id: "" } as TimelineElement) : null;
}

const selectedClips = () => {
	const editor = EditorCore.getInstance();
	return editor.timeline.getElementsWithTracks({ elements: editor.selection.getSelectedElements() });
};

/** 복사해 둔 클립에서 고른 클립으로 옮길 수 있는 속성 */
export function listAttributes(): { key: AttributeKey; label: string }[] {
	const source = readCopied();
	if (!source) return [];
	const targets = selectedClips().map(({ element }) => element);
	return (Object.keys(LABELS) as AttributeKey[])
		.filter((key) => targets.some((target) => shares(key, source, target)))
		.map((key) => ({ key, label: key === "effects" && hasEffectStack(source) ? `효과 ${source.effects?.length ?? 0}개` : LABELS[key] }));
}

export function openAttributes(): void {
	if (!readCopied()) toast.error("속성을 가져올 클립을 먼저 복사(Ctrl+C)해 주세요.");
	else if (selectedClips().length === 0) toast.error("속성을 붙여넣을 클립을 골라 주세요.");
	else if (listAttributes().length === 0) toast.error("복사한 클립과 고른 클립이 함께 가진 속성이 없습니다.");
	else openDialog({ kind: "attributes" });
}

function buildAttributePatch(source: TimelineElement, target: TimelineElement, keys: readonly AttributeKey[]): Partial<TimelineElement> {
	const params: ParamValues = {};
	const animations: ElementAnimations = { ...target.animations };
	const copied = cloneAnimations({ animations: source.animations, shouldRegenerateKeyframeIds: true });
	for (const param of keys.flatMap((key) => PARAMS[key] ?? [])) {
		const definition = getElementParam({ element: source, key: param });
		if (!definition || !getElementParam({ element: target, key: param })) continue;
		params[param] = source.params[param] ?? definition.default;
		if (copied?.[param]) animations[param] = copied[param];
		else delete animations[param];
	}
	// 원본이 더 길면 클립 끝을 넘는 키프레임을 잘라 냅니다.
	const patch = { params, animations: fitToDuration(animations, target.duration) } as Partial<TimelineElement>;
	const usable = keys.filter((key) => shares(key, source, target));
	if (usable.includes("masks") && isMaskableElement(source)) Object.assign(patch, { masks: structuredClone(source.masks) });
	if (usable.includes("transition")) Object.assign(patch, structuredClone({ transitionIn: source.transitionIn, transitionOut: source.transitionOut }));
	if (usable.includes("effects") && hasEffectStack(source)) {
		const { canvasSize: canvas } = EditorCore.getInstance().project.getActive().settings;
		const preset = capturePreset({ element: source, canvas, name: "", effectIds: (source.effects ?? []).map((effect) => effect.id), withMotion: false, anchor: "start" });
		Object.assign(patch, buildPresetPatch({ element: { ...target, animations } as TimelineElement, preset, canvas }));
	}
	return patch;
}

/** 고른 클립 모두에 한 번에 붙여넣습니다. */
export function pasteAttributes(keys: readonly AttributeKey[]): void {
	const source = readCopied();
	if (!source || keys.length === 0) return;
	const clips = selectedClips();
	EditorCore.getInstance().timeline.updateElements({
		updates: clips.map(({ track, element }) => ({ trackId: track.id, elementId: element.id, patch: buildAttributePatch(source, element, keys) })),
	});
	toast.success(`클립 ${clips.length}개에 속성을 붙여넣었습니다.`);
}

/** 효과와 키프레임을 지워 처음 넣은 상태로 되돌립니다. 위치와 크기는 그대로 둡니다. */
export function clearEffects(): void {
	const updates = selectedClips()
		.filter(({ element }) => hasEffectStack(element))
		.map(({ track, element }) => ({
			trackId: track.id,
			elementId: element.id,
			// 소리 크기나 글자 색의 키프레임은 효과가 아니므로 남깁니다.
			patch: { effects: [], animations: Object.fromEntries(Object.entries(element.animations ?? {}).filter(([path]) => !isEffectParamPath(path) && !isMotionPath(path))) },
		}));
	if (updates.length > 0) EditorCore.getInstance().timeline.updateElements({ updates });
}
