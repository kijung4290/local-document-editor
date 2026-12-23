import { getPersistedKeybindingsState } from "../persisted-state";

/** 속성 붙여넣기와 묶기 단축키를 더합니다. 이미 다른 동작에 쓰는 글쇠는 그대로 둡니다. */
export function v7ToV8({ state }: { state: unknown }): unknown {
	const v7 = getPersistedKeybindingsState({ state });
	if (!v7) return state;
	return {
		...v7,
		keybindings: {
			"ctrl+alt+v": "paste-attributes",
			"ctrl+g": "group-selected",
			"ctrl+shift+g": "ungroup-selected",
			...v7.keybindings,
		},
	};
}
