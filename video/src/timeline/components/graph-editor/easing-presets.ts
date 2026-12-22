import type { NormalizedCubicBezier } from "@/animation/types";

export const PRESET_MATCH_TOLERANCE = 0.02;

export interface EasingPreset {
	id: string;
	label: string;
	value: NormalizedCubicBezier;
	isCustom?: boolean;
}

export const BUILTIN_PRESETS: EasingPreset[] = [
	{ id: "smooth", label: "부드럽게", value: [0.25, 0.1, 0.25, 1] },
	{ id: "ease-out", label: "끝에서 천천히", value: [0, 0, 0.2, 1] },
	{ id: "ease-in", label: "처음에 천천히", value: [0.8, 0, 1, 1] },
	{ id: "ease-in-out", label: "양쪽 천천히", value: [0.4, 0, 0.2, 1] },
	{ id: "pop", label: "튀어나오기", value: [0.175, 0.885, 0.32, 1.275] },
	{ id: "linear", label: "일정하게", value: [0, 0, 1, 1] },
];
