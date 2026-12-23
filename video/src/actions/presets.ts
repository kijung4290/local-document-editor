import type { ShortcutKey } from "./keybinding";
import { ACTION_DEFAULT_SHORTCUTS } from "./definitions";
import type { TActionWithOptionalArgs } from "./types";

type Shortcuts = readonly (readonly [TActionWithOptionalArgs, readonly ShortcutKey[]])[];

/** 다른 프로그램에서 손에 익은 단축키로 바꿉니다. 적지 않은 동작은 남는 키에 한해 기본 단축키를 씁니다. */
export const SHORTCUT_PRESETS = {
	default: {
		name: "기본",
		note: "이 편집기의 처음 단축키입니다. 자르기는 S 입니다.",
		shortcuts: ACTION_DEFAULT_SHORTCUTS,
	},
	premiere: {
		name: "프리미어 프로",
		note: "자르기 Ctrl+K, 앞뒤 버리기 Q·W, 자동 맞춤 S, 내보내기 Ctrl+M 입니다. J·L 은 누를 때마다 1초씩 움직입니다.",
		shortcuts: [
			["toggle-play", ["space", "k"]],
			["seek-forward", ["l"]],
			["seek-backward", ["j"]],
			["frame-step-forward", ["right"]],
			["frame-step-backward", ["left"]],
			["five-frames-forward", ["shift+right"]],
			["five-frames-backward", ["shift+left"]],
			["previous-edit", ["up"]],
			["next-edit", ["down"]],
			["goto-start", ["home"]],
			["goto-end", ["end"]],
			["split", ["ctrl+k"]],
			["split-all", ["ctrl+shift+k"]],
			["split-left", ["q"]],
			["split-right", ["w"]],
			["delete-selected", ["delete", "backspace"]],
			["ripple-delete-selected", ["shift+delete", "alt+backspace"]],
			["duplicate-selected", ["ctrl+shift+/"]],
			["deselect-all", ["ctrl+shift+a"]],
			["toggle-snapping", ["s"]],
			["toggle-elements-visibility-selected", ["shift+e"]],
			["toggle-source-audio", ["ctrl+l"]],
			["toggle-bookmark", ["m"]],
			["add-transition", ["ctrl+d", "shift+d"]],
			["timeline-zoom-in", ["="]],
			["timeline-zoom-out", ["-"]],
			["timeline-zoom-fit", ["\\"]],
			["toggle-fullscreen", ["ctrl+`"]],
			["open-export", ["ctrl+m"]],
			["redo", ["ctrl+shift+z"]],
		],
	},
	capcut: {
		name: "캡컷",
		note: "자르기 Ctrl+B, 앞뒤 버리기 Q·W, 자동 맞춤 N, 내보내기 Ctrl+E 입니다. 캡컷 버전에 따라 다른 키가 있을 수 있습니다.",
		shortcuts: [
			["toggle-play", ["space"]],
			["frame-step-forward", ["right"]],
			["frame-step-backward", ["left"]],
			["five-frames-forward", ["shift+right"]],
			["five-frames-backward", ["shift+left"]],
			["previous-edit", ["up"]],
			["next-edit", ["down"]],
			["goto-start", ["home"]],
			["goto-end", ["end"]],
			["split", ["ctrl+b"]],
			["split-all", ["ctrl+shift+b"]],
			["split-left", ["q"]],
			["split-right", ["w"]],
			["delete-selected", ["delete", "backspace"]],
			["copy-selected", ["ctrl+c", "ctrl+shift+c"]],
			["paste-attributes", ["ctrl+shift+v"]],
			["toggle-snapping", ["n"]],
			["toggle-ripple-editing", ["p"]],
			["toggle-elements-visibility-selected", ["v"]],
			["toggle-source-audio", ["ctrl+shift+s"]],
			["toggle-bookmark", ["m"]],
			["timeline-zoom-in", ["ctrl+="]],
			["timeline-zoom-out", ["ctrl+-"]],
			["timeline-zoom-fit", ["shift+z"]],
			["toggle-fullscreen", ["ctrl+shift+f"]],
			["open-export", ["ctrl+e"]],
			["redo", ["ctrl+shift+z", "ctrl+y"]],
		],
	},
} as const satisfies Record<string, { name: string; note: string; shortcuts: Shortcuts }>;

export type ShortcutPreset = keyof typeof SHORTCUT_PRESETS;
export const isShortcutPreset = (value: unknown): value is ShortcutPreset => typeof value === "string" && Object.hasOwn(SHORTCUT_PRESETS, value);

export function getPresetShortcuts(preset: ShortcutPreset): Map<ShortcutKey, TActionWithOptionalArgs> {
	const shortcuts: Shortcuts = SHORTCUT_PRESETS[preset].shortcuts;
	const listed = new Set(shortcuts.map(([action]) => action));
	const result = new Map<ShortcutKey, TActionWithOptionalArgs>();
	for (const [action, keys] of [...shortcuts, ...ACTION_DEFAULT_SHORTCUTS.filter(([action]) => !listed.has(action))]) {
		for (const key of keys) if (!result.has(key)) result.set(key, action);
	}
	return result;
}
