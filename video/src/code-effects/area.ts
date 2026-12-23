import type { EditorCore } from "@/core";
import { usePropertiesStore } from "@/components/editor/panels/properties/stores/properties-store";
import { resolveAnimationPathValueAtTime, upsertPathKeyframe, hasKeyframesForPath } from "@/animation";
import { buildEffectParamPath } from "@/animation/effect-param-channel";
import { effectsRegistry } from "@/effects/registry";
import { coerceParamValue, getParamChannelLayout, type NumberParamDefinition, type ParamValues } from "@/params";
import type { TimelineElement } from "@/timeline";
import { getLayerEffects } from "@/timeline/element-utils";
import type { MediaTime } from "@/wasm";

/** 이 네 설정값이 모두 있는 효과는 미리보기에서 상자를 끌어 자리와 크기를 바꿉니다. 값은 그림의 백분율(왼쪽 위가 0)입니다. */
export const AREA_KEYS = ["areaX", "areaY", "areaW", "areaH"] as const;
export type AreaKey = (typeof AREA_KEYS)[number];
export type Area = Record<AreaKey, number>;

export type AreaEffect = { id: string; name: string; area: Area };

function areaParams(type: string): NumberParamDefinition[] | null {
	const params = effectsRegistry.get(type).params;
	const found = AREA_KEYS.map((key) => params.find((param): param is NumberParamDefinition => param.key === key && param.type === "number"));
	return found.every((param) => param !== undefined) ? (found as NumberParamDefinition[]) : null;
}

/** 자리가 있는 효과는 클립에 걸지 않고, 스티커처럼 제 시간과 자리를 가진 조각으로 타임라인에 놓습니다. */
export const hasArea = (type: string): boolean => areaParams(type) !== null;

const readArea = (type: string, value: (param: NumberParamDefinition) => unknown): Area | null => {
	const params = areaParams(type);
	if (!params) return null;
	return Object.fromEntries(params.map((param) => [param.key, Number(value(param) ?? param.default)])) as Area;
};

/** 지금 시각에 보이는 자리. 키프레임이 있으면 움직이는 값입니다. */
export function getAreaEffects(element: TimelineElement, localTime: MediaTime): AreaEffect[] {
	// 글자는 효과를 거는 그림의 크기가 화면에 보이는 상자와 달라 숫자로만 바꿉니다.
	if (element.type !== "effect" && element.type !== "video" && element.type !== "image" && element.type !== "sticker" && element.type !== "graphic") return [];
	const effects = element.type === "effect" ? getLayerEffects(element) : (element.effects ?? []);
	return effects.flatMap((effect) => {
		if (!effect.enabled) return [];
		const area = readArea(effect.type, (param) =>
			resolveAnimationPathValueAtTime({
				animations: element.animations,
				propertyPath: buildEffectParamPath({ effectId: effect.id, paramKey: param.key }),
				localTime,
				fallbackValue: effect.params[param.key] ?? param.default,
			}),
		);
		return area ? [{ id: effect.id, name: effectsRegistry.get(effect.type).name, area }] : [];
	});
}

/** 키프레임을 켠 값은 지금 시각의 키프레임으로, 나머지는 고정된 값으로 바꿉니다. */
export function buildAreaUpdates({ element, effectId, change, localTime }: { element: TimelineElement; effectId: string; change: Partial<Area>; localTime: MediaTime }): Partial<TimelineElement> {
	const single = element.type === "effect" && !element.effects;
	const type = single ? element.effectType : "effects" in element ? element.effects?.find((effect) => effect.id === effectId)?.type : undefined;
	const params = type ? areaParams(type) : null;
	if (!params) return {};
	let animations = element.animations;
	const fixed: ParamValues = {};
	for (const param of params) {
		const value = change[param.key as AreaKey];
		if (value === undefined) continue;
		const propertyPath = buildEffectParamPath({ effectId, paramKey: param.key });
		if (hasKeyframesForPath({ animations, propertyPath })) {
			animations = upsertPathKeyframe({
				animations,
				propertyPath,
				time: localTime,
				value,
				channelLayout: getParamChannelLayout({ param }),
				coerceValue: ({ value: next }) => coerceParamValue({ param, value: next }),
			});
		} else {
			fixed[param.key] = value;
		}
	}
	if (single) return { animations, params: { ...element.params, ...fixed } };
	if (!("effects" in element)) return {};
	return {
		animations,
		effects: (element.effects ?? []).map((effect) => (effect.id === effectId ? { ...effect, params: { ...effect.params, ...fixed } } : effect)),
	};
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 10) / 10;
export const MIN_AREA = 1;

/** 가운데를 기준으로 옮깁니다. dx, dy 는 백분율입니다. */
export function moveArea(area: Area, dx: number, dy: number): Partial<Area> {
	return { areaX: round(clamp(area.areaX + dx, 0, 100)), areaY: round(clamp(area.areaY + dy, 0, 100)) };
}

/** 모서리를 끌면 맞은편 모서리는 제자리에 있습니다. sideX, sideY 는 끄는 모서리의 방향(-1 또는 1)입니다. */
export function resizeArea(area: Area, sideX: number, sideY: number, dx: number, dy: number): Partial<Area> {
	const width = clamp(area.areaW + dx * sideX, MIN_AREA, 100);
	const height = clamp(area.areaH + dy * sideY, MIN_AREA, 100);
	return {
		areaW: round(width),
		areaH: round(height),
		areaX: round(clamp(area.areaX + ((width - area.areaW) / 2) * sideX, 0, 100)),
		areaY: round(clamp(area.areaY + ((height - area.areaH) / 2) * sideY, 0, 100)),
	};
}

/** 효과를 넣은 클립을 고르고 설정을 펼쳐, 바로 값을 바꿀 수 있게 합니다. */
export function showClipEffects(editor: EditorCore, trackId: string, elementId: string): void {
	const element = editor.timeline.getElementsWithTracks({ elements: [{ trackId, elementId }] })[0]?.element;
	if (!element) return;
	editor.selection.setSelectedElements({ elements: [{ trackId, elementId }] });
	usePropertiesStore.getState().setActiveTab({ elementType: element.type, tabId: "effects" });
}
