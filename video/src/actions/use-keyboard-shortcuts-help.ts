import { useMemo } from "react";
import { useKeybindingsStore } from "@/actions/keybindings-store";
import { ACTIONS, type TActionCategory, type TActionWithOptionalArgs } from "@/actions";

export interface KeyboardShortcut {
	/** 글쇠마다 나눈 이름. 예: [["Ctrl", "K"], ["S"]] */
	keys: string[][];
	description: string;
	action: TActionWithOptionalArgs;
}

const KEY_NAMES: Record<string, string> = {
	ctrl: "Ctrl",
	alt: "Alt",
	shift: "Shift",
	left: "←",
	right: "→",
	up: "↑",
	down: "↓",
	space: "Space",
	home: "Home",
	end: "End",
	enter: "Enter",
	tab: "Tab",
	escape: "Esc",
	delete: "Delete",
	backspace: "Backspace",
};

export const formatShortcut = (key: string): string[] => key.split("+").map((part) => KEY_NAMES[part] ?? part.toUpperCase());

/** "자르기", "ctrl", "Ctrl + K" 처럼 동작 이름이나 키 이름의 앞부분으로 찾습니다. 키를 여러 개 적으면 모두 들어 있어야 합니다. */
export function matchesShortcut({ description, keys }: Pick<KeyboardShortcut, "description" | "keys">, query: string): boolean {
	const word = query.trim().toLowerCase();
	const parts = word.split(/[\s+]+/).filter(Boolean);
	return description.toLowerCase().includes(word) || (parts.length > 0 && keys.some((key) => parts.every((part) => key.some((name) => name.toLowerCase().startsWith(part)))));
}

export const CATEGORY_NAMES: Record<TActionCategory, string> = {
	editing: "편집",
	selection: "고르기",
	playback: "재생",
	navigation: "이동",
	timeline: "타임라인",
	history: "되돌리기",
	controls: "화면",
	assets: "파일",
};

/** 무엇을 지울지 함께 알려 줘야 하는 동작은 키로 부를 수 없습니다. */
const isBindable = (action: string): action is TActionWithOptionalArgs => !action.startsWith("remove-media-asset");

/** 키가 없는 동작까지 갈래별로 모읍니다. */
export function useKeyboardShortcutsHelp(): [name: string, shortcuts: KeyboardShortcut[]][] {
	const keybindings = useKeybindingsStore((state) => state.keybindings);
	return useMemo(() => {
		const all = Object.keys(ACTIONS).filter(isBindable);
		return Object.entries(CATEGORY_NAMES).map(([category, name]) => [
			name,
			all
				.filter((action) => ACTIONS[action].category === category)
				.map((action) => ({
					action,
					description: ACTIONS[action].description,
					keys: [...keybindings].filter(([, bound]) => bound === action).map(([key]) => formatShortcut(key)),
				})),
		]);
	}, [keybindings]);
}
