import { getCurveHandlesForNormalizedCubicBezier } from "@/animation";
import type { ElementAnimations, NormalizedCubicBezier, ScalarAnimationChannel, ScalarAnimationKey } from "@/animation/types";
import { buildDefaultEffectInstance } from "@/effects";
import type { ParamValues } from "@/params";
import { roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import type { MOTION_PATHS, Preset, PresetAnchor } from "./preset";

const OUT: NormalizedCubicBezier = [0.16, 1, 0.3, 1];
const IN: NormalizedCubicBezier = [0.7, 0, 0.84, 0];
const BOTH: NormalizedCubicBezier = [0.45, 0, 0.55, 1];

/** [초, 값] 목록으로 키프레임을 만듭니다. curve 가 없으면 일정한 빠르기입니다. */
export function channel(points: readonly (readonly [seconds: number, value: number])[], curve?: NormalizedCubicBezier): ScalarAnimationChannel {
	const keys = points.map(
		([seconds, value]): ScalarAnimationKey => ({
			id: crypto.randomUUID(),
			time: roundMediaTime({ time: seconds * TICKS_PER_SECOND }),
			value,
			segmentToNext: curve ? "bezier" : "linear",
			tangentMode: "broken",
		}),
	);
	for (const [index, leftKey] of keys.entries()) {
		const rightKey = keys[index + 1];
		const handles = curve && rightKey && getCurveHandlesForNormalizedCubicBezier({ leftKey, rightKey, cubicBezier: curve });
		if (!handles) continue;
		leftKey.rightHandle = handles.rightHandle;
		rightKey.leftHandle = handles.leftHandle;
	}
	return { keys };
}

type Motion = Partial<Record<(typeof MOTION_PATHS)[number], ScalarAnimationChannel>>;

const preset = (id: string, name: string, anchor: PresetAnchor, seconds: number, parts: { motion?: Motion; effects?: [type: string, params: ParamValues][] }): Preset => ({
	id,
	name,
	anchor,
	length: seconds * TICKS_PER_SECOND,
	canvas: { width: 1920, height: 1080 },
	effects: (parts.effects ?? []).map(([effectType, params]) => {
		const effect = buildDefaultEffectInstance({ effectType });
		return { ...effect, params: { ...effect.params, ...params } };
	}),
	animations: (parts.motion ?? {}) as ElementAnimations,
});

const scale = (points: Parameters<typeof channel>[0], curve?: NormalizedCubicBezier): Motion => ({ "transform.scaleX": channel(points, curve), "transform.scaleY": channel(points, curve) });

/** 앱에 들어 있는 프리셋. 위치는 1920×1080 기준 픽셀, 크기와 불투명도는 배수입니다. */
let cached: { folder: string; presets: Preset[] }[] | null = null;
export const builtInPresets = () => (cached ??= [
	{
		folder: "나타나기",
		presets: [
			preset("in-fade", "서서히 나타나기", "start", 0.6, { motion: { opacity: channel([[0, 0], [0.6, 1]], BOTH) } }),
			preset("in-up", "아래에서 올라오기", "start", 0.7, { motion: { "transform.positionY": channel([[0, 160], [0.7, 0]], OUT), opacity: channel([[0, 0], [0.35, 1]]) } }),
			preset("in-left", "왼쪽에서 들어오기", "start", 0.7, { motion: { "transform.positionX": channel([[0, -420], [0.7, 0]], OUT), opacity: channel([[0, 0], [0.35, 1]]) } }),
			preset("in-right", "오른쪽에서 들어오기", "start", 0.7, { motion: { "transform.positionX": channel([[0, 420], [0.7, 0]], OUT), opacity: channel([[0, 0], [0.35, 1]]) } }),
			preset("in-pop", "톡 튀어나오기", "start", 0.55, { motion: { ...scale([[0, 0.4], [0.28, 1.12], [0.55, 1]], BOTH), opacity: channel([[0, 0], [0.15, 1]]) } }),
			preset("in-zoom", "멀리서 다가오기", "start", 0.8, { motion: { ...scale([[0, 1.5], [0.8, 1]], OUT), opacity: channel([[0, 0], [0.4, 1]]) } }),
		],
	},
	{
		folder: "사라지기",
		presets: [
			preset("out-fade", "서서히 사라지기", "end", 0.6, { motion: { opacity: channel([[0, 1], [0.6, 0]], BOTH) } }),
			preset("out-down", "아래로 내려가기", "end", 0.6, { motion: { "transform.positionY": channel([[0, 0], [0.6, 160]], IN), opacity: channel([[0.25, 1], [0.6, 0]]) } }),
			preset("out-left", "왼쪽으로 나가기", "end", 0.6, { motion: { "transform.positionX": channel([[0, 0], [0.6, -420]], IN), opacity: channel([[0.25, 1], [0.6, 0]]) } }),
			preset("out-shrink", "작아지며 사라지기", "end", 0.5, { motion: { ...scale([[0, 1], [0.5, 0.4]], IN), opacity: channel([[0.2, 1], [0.5, 0]]) } }),
		],
	},
	{
		folder: "계속 움직이기",
		presets: [
			preset("move-in", "천천히 확대 (사진)", "scale", 5, { motion: scale([[0, 1], [5, 1.15]]) }),
			preset("move-out", "천천히 축소 (사진)", "scale", 5, { motion: scale([[0, 1.15], [5, 1]]) }),
			preset("move-pan", "옆으로 흐르기 (사진)", "scale", 5, { motion: { ...scale([[0, 1.15], [5, 1.15]]), "transform.positionX": channel([[0, 110], [5, -110]]) } }),
			preset("move-shake", "흔들어 강조하기", "start", 0.6, { motion: { "transform.rotate": channel([[0, 0], [0.1, -5], [0.2, 5], [0.3, -4], [0.4, 3], [0.5, -1], [0.6, 0]], BOTH) } }),
			preset("move-beat", "두근두근", "start", 1.2, { motion: scale([[0, 1], [0.15, 1.12], [0.35, 1], [0.6, 1], [0.75, 1.12], [1.2, 1]], BOTH) }),
		],
	},
	{
		folder: "분위기",
		presets: [
			preset("look-film", "영화 느낌", "start", 5, { effects: [["code-color", { contrast: 0.15, saturation: -0.15, warmth: 0.1 }], ["code-vignette", { amount: 0.45 }]] }),
			preset("look-warm", "따뜻한 오후", "start", 5, { effects: [["code-color", { exposure: 0.08, saturation: 0.1, warmth: 0.35 }], ["code-glow", { amount: 0.35 }]] }),
			preset("look-cool", "차분한 새벽", "start", 5, { effects: [["code-color", { exposure: -0.05, saturation: -0.2, warmth: -0.35 }]] }),
			preset("look-memory", "옛 추억", "start", 5, { effects: [["code-mono", { amount: 0.7 }], ["code-film", { grain: 0.3, fade: 0.5 }]] }),
		],
	},
]);
