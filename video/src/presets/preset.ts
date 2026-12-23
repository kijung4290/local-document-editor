import { clampAnimationsToDuration } from "@/animation";
import { buildEffectParamPath, parseEffectParamPath } from "@/animation/effect-param-channel";
import { isLeafChannelData } from "@/animation/channel-data";
import { isScalarChannel } from "@/animation/interpolation";
import type { ElementAnimations } from "@/animation/types";
import { ADJUSTMENT_LAYER, effectsRegistry } from "@/effects";
import { buildDefaultParamValues } from "@/params/registry";
import type { Effect } from "@/effects/types";
import type { TCanvasSize } from "@/project/types";
import { isVisualElement, type TimelineElement } from "@/timeline";
import { getLayerEffects } from "@/timeline/element-utils";
import type { MediaTime } from "@/wasm";
import { keyTimes, mergeKeys, moveKeys, scaleValues } from "./channels";

/** 움직임을 클립의 어디에 맞출지. 프리미어 프리셋의 「인 점」「아웃 점」「비율」과 같습니다. */
export type PresetAnchor = "start" | "end" | "scale";

/**
 * 효과 묶음과 움직임. 위치·크기·불투명도는 클립이 멈춰 있을 때의 값을 기준으로 얼마나 다른지를 담아,
 * 이미 자리를 잡아 둔 클립에 넣어도 제자리에서 움직입니다.
 */
export type Preset = {
	id: string;
	name: string;
	anchor: PresetAnchor;
	/** 저장한 클립의 길이(tick) */
	length: number;
	canvas: TCanvasSize;
	effects: Effect[];
	animations: ElementAnimations;
};

export const MOTION_PATHS = ["transform.positionX", "transform.positionY", "transform.scaleX", "transform.scaleY", "transform.rotate", "opacity"] as const;
type MotionPath = (typeof MOTION_PATHS)[number];
export const isMotionPath = (path: string): path is MotionPath => (MOTION_PATHS as readonly string[]).includes(path);
/** 크기와 불투명도는 몇 배인지, 위치와 회전은 얼마나 떨어졌는지로 셉니다. */
const isRatio = (path: MotionPath) => path === "opacity" || path.startsWith("transform.scale");

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export function isPreset(value: unknown): value is Preset {
	return (
		isRecord(value) &&
		typeof value.id === "string" &&
		typeof value.name === "string" &&
		["start", "end", "scale"].includes(value.anchor as string) &&
		typeof value.length === "number" &&
		isRecord(value.canvas) &&
		isRecord(value.animations) &&
		Array.isArray(value.effects) &&
		value.effects.every((effect) => isRecord(effect) && typeof effect.id === "string" && typeof effect.type === "string" && isRecord(effect.params))
	);
}

const readNumber = (element: TimelineElement, path: MotionPath): number => {
	const value = element.params[path];
	return typeof value === "number" ? value : isRatio(path) ? 1 : 0;
};

/** 조각에 걸린 효과들. 효과 하나짜리 옛 조각도 목록으로 돌려줍니다. */
export const effectsOf = (element: TimelineElement): Effect[] =>
	element.type === "effect" ? getLayerEffects(element) : isVisualElement(element) ? (element.effects ?? []) : [];

/** 효과에 딸린 키프레임만 고릅니다. */
const effectAnimations = (animations: ElementAnimations | undefined, ids: Set<string>): ElementAnimations =>
	Object.fromEntries(Object.entries(animations ?? {}).filter(([path]) => ids.has(parseEffectParamPath({ propertyPath: path })?.effectId ?? "")));

export const hasMotion = (element: TimelineElement): boolean => MOTION_PATHS.some((path) => element.animations?.[path]);

/** 클립에서 고른 효과와 움직임을 프리셋으로 떠냅니다. */
export function capturePreset({
	element,
	canvas,
	name,
	effectIds,
	withMotion,
	anchor,
}: {
	element: TimelineElement;
	canvas: TCanvasSize;
	name: string;
	effectIds: readonly string[];
	withMotion: boolean;
	anchor: PresetAnchor;
}): Preset {
	const effects = effectsOf(element).filter((effect) => effectIds.includes(effect.id));
	const animations = effectAnimations(element.animations, new Set(effectIds));
	for (const path of withMotion ? MOTION_PATHS : []) {
		const data = element.animations?.[path];
		if (!data || !isLeafChannelData(data) || !isScalarChannel(data) || data.keys.length === 0) continue;
		// 나타나는 움직임은 끝난 자리가, 사라지는 움직임은 시작한 자리가 클립의 제자리입니다.
		const rest = (anchor === "start" ? data.keys.at(-1) : data.keys[0])?.value ?? 0;
		animations[path] = isRatio(path) ? scaleValues(data, 1 / (rest || 1), 0) : scaleValues(data, 1, -rest);
	}
	return structuredClone({ id: crypto.randomUUID(), name, anchor, length: element.duration, canvas: { width: canvas.width, height: canvas.height }, effects, animations });
}

/** 클립보다 긴 움직임만 자릅니다. 짧으면 경계 키프레임이 덧붙지 않게 그대로 둡니다. */
export const fitToDuration = (animations: ElementAnimations, duration: MediaTime): ElementAnimations | undefined =>
	Math.max(...keyTimes(animations), 0) > duration ? clampAnimationsToDuration({ animations, duration }) : animations;

/** 프리셋을 클립에 넣었을 때 바뀌는 값. 이미 있는 효과와 움직임에 더합니다. */
export function buildPresetPatch({ element, preset, canvas }: { element: TimelineElement; preset: Preset; canvas: TCanvasSize }): Partial<TimelineElement> | null {
	const isLayer = element.type === "effect";
	if (isLayer ? preset.effects.length === 0 : !isVisualElement(element)) return null;
	const times = keyTimes(preset.animations);
	const [first, last] = [Math.min(...times, preset.length), Math.max(...times, 0)];
	// 움직임이 클립보다 길 때만 줄입니다.
	const factor =
		preset.anchor === "scale"
			? element.duration / Math.max(1, preset.length)
			: Math.min(1, element.duration / Math.max(1, preset.anchor === "start" ? last : preset.length - first));
	const shift = preset.anchor === "end" ? element.duration - preset.length * factor : 0;

	const ids = new Map(preset.effects.map((effect) => [effect.id, crypto.randomUUID() as string]));
	const effects = preset.effects.map((effect) => ({ ...structuredClone(effect), id: ids.get(effect.id) as string }));
	const animations: ElementAnimations = { ...element.animations };
	for (const [path, data] of Object.entries(preset.animations)) {
		if (!data) continue;
		const moved = moveKeys(data, factor, shift);
		const target = parseEffectParamPath({ propertyPath: path });
		if (target) {
			const effectId = ids.get(target.effectId);
			if (effectId) animations[buildEffectParamPath({ effectId, paramKey: target.paramKey })] = moved;
		} else if (!isLayer && isMotionPath(path) && isLeafChannelData(moved) && isScalarChannel(moved)) {
			const rest = readNumber(element, path);
			const size = path === "transform.positionX" ? canvas.width / preset.canvas.width : path === "transform.positionY" ? canvas.height / preset.canvas.height : 1;
			animations[path] = mergeKeys(animations[path], isRatio(path) ? scaleValues(moved, rest, 0) : scaleValues(moved, size, rest));
		}
	}
	return {
		effects: [...effectsOf(element), ...effects],
		animations: fitToDuration(animations, element.duration),
		...(isLayer && { effectType: ADJUSTMENT_LAYER }),
	} as Partial<TimelineElement>;
}

export const hasMotionPreset = (preset: Preset): boolean => MOTION_PATHS.some((path) => preset.animations[path]);

export const withoutEffectKeys = (animations: ElementAnimations | undefined, effectId: string): ElementAnimations =>
	Object.fromEntries(Object.entries(animations ?? {}).filter(([path]) => parseEffectParamPath({ propertyPath: path })?.effectId !== effectId));

/** 효과 하나를 처음 값으로 되돌립니다. */
export function resetEffect(element: TimelineElement, effectId: string): Partial<TimelineElement> {
	const effects = effectsOf(element).map((effect) => (effect.id === effectId ? { ...effect, params: buildDefaultParamValues(effectsRegistry.get(effect.type).params) } : effect));
	return { effects, animations: withoutEffectKeys(element.animations, effectId) } as Partial<TimelineElement>;
}

/** 효과 하나를 키프레임까지 그대로 바로 아래에 하나 더 쌓습니다. */
export function duplicateEffect(element: TimelineElement, effectId: string): Partial<TimelineElement> {
	const id: string = crypto.randomUUID();
	const effects = effectsOf(element).flatMap((effect) => (effect.id === effectId ? [effect, { ...structuredClone(effect), id }] : [effect]));
	const copies = Object.entries(effectAnimations(element.animations, new Set([effectId]))).flatMap(([path, data]) => {
		const target = parseEffectParamPath({ propertyPath: path });
		return target && data ? [[buildEffectParamPath({ effectId: id, paramKey: target.paramKey }), moveKeys(data, 1, 0)]] : [];
	});
	return { effects, animations: { ...element.animations, ...Object.fromEntries(copies) } } as Partial<TimelineElement>;
}
