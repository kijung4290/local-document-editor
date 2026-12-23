import { getPersistedKeybindingsState } from "../persisted-state";

/** 새로 생긴 동작의 단축키를 더합니다. 이미 다른 동작에 쓰는 글쇠는 그대로 둡니다. */
export function v8ToV9({ state }: { state: unknown }): unknown {
	const v8 = getPersistedKeybindingsState({ state });
	if (!v8) return state;
	return {
		...v8,
		keybindings: {
			"ctrl+x": "cut-selected",
			"shift+delete": "ripple-delete-selected",
			"ctrl+shift+b": "split-all",
			up: "previous-edit",
			down: "next-edit",
			"ctrl+=": "timeline-zoom-in",
			"ctrl+-": "timeline-zoom-out",
			"shift+z": "timeline-zoom-fit",
			"ctrl+shift+f": "toggle-fullscreen",
			"ctrl+i": "import-media",
			"ctrl+e": "open-export",
			...v8.keybindings,
		},
	};
}
