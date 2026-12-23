import type { ShortcutKey } from "@/actions/keybinding";
import type { TActionWithOptionalArgs } from "./types";

export type TActionCategory =
	| "playback"
	| "navigation"
	| "editing"
	| "selection"
	| "history"
	| "timeline"
	| "controls"
	| "assets";

export interface TActionBaseDefinition {
	description: string;
	category: TActionCategory;
	args?: Record<string, unknown>;
}

export const ACTIONS = {
	"toggle-play": {
		description: "재생/멈춤",
		category: "playback",
	},
	"stop-playback": {
		description: "재생 정지",
		category: "playback",
	},
	"seek-forward": {
		description: "1초 앞으로",
		category: "playback",
		args: { seconds: "number" },
	},
	"seek-backward": {
		description: "1초 뒤로",
		category: "playback",
		args: { seconds: "number" },
	},
	"frame-step-forward": {
		description: "한 장면 앞으로",
		category: "navigation",
	},
	"frame-step-backward": {
		description: "한 장면 뒤로",
		category: "navigation",
	},
	"jump-forward": {
		description: "5초 앞으로",
		category: "navigation",
		args: { seconds: "number" },
	},
	"jump-backward": {
		description: "5초 뒤로",
		category: "navigation",
		args: { seconds: "number" },
	},
	"five-frames-forward": {
		description: "다섯 장면 앞으로",
		category: "navigation",
	},
	"five-frames-backward": {
		description: "다섯 장면 뒤로",
		category: "navigation",
	},
	"previous-edit": {
		description: "이전 컷으로",
		category: "navigation",
	},
	"next-edit": {
		description: "다음 컷으로",
		category: "navigation",
	},
	"goto-start": {
		description: "맨 처음으로",
		category: "navigation",
	},
	"goto-end": {
		description: "맨 끝으로",
		category: "navigation",
	},
	split: {
		description: "재생선에서 자르기",
		category: "editing",
	},
	"split-left": {
		description: "자르고 왼쪽 버리기",
		category: "editing",
	},
	"split-right": {
		description: "자르고 오른쪽 버리기",
		category: "editing",
	},
	"split-all": {
		description: "재생선에서 모든 트랙 자르기",
		category: "editing",
	},
	"delete-selected": {
		description: "고른 것 지우기",
		category: "editing",
	},
	"ripple-delete-selected": {
		description: "지우고 빈틈 당기기",
		category: "editing",
	},
	"cut-selected": {
		description: "고른 클립 잘라내기",
		category: "editing",
	},
	"add-transition": {
		description: "가까운 컷에 전환 넣기 (겹쳐 바뀌기)",
		category: "editing",
	},
	"copy-selected": {
		description: "고른 클립 복사",
		category: "editing",
	},
	"paste-copied": {
		description: "재생선에 붙여넣기",
		category: "editing",
	},
	"paste-attributes": {
		description: "속성 붙여넣기 (효과·움직임·글자 모양)",
		category: "editing",
	},
	"group-selected": {
		description: "고른 클립 묶기",
		category: "editing",
	},
	"ungroup-selected": {
		description: "묶음 풀기",
		category: "editing",
	},
	"add-adjustment-layer": {
		description: "조정 레이어 놓기",
		category: "editing",
	},
	"toggle-snapping": {
		description: "자동 맞춤 켜고 끄기",
		category: "editing",
	},
	"toggle-ripple-editing": {
		description: "빈틈 자동 당기기 켜고 끄기",
		category: "editing",
	},
	"toggle-source-audio": {
		description: "소리 분리/되돌리기",
		category: "editing",
	},
	"select-all": {
		description: "모두 고르기",
		category: "selection",
	},
	"cancel-interaction": {
		description: "하던 동작 취소",
		category: "controls",
	},
	"deselect-all": {
		description: "선택 풀기",
		category: "selection",
	},
	"duplicate-selected": {
		description: "고른 클립 복제",
		category: "selection",
	},
	"toggle-elements-muted-selected": {
		description: "고른 클립 소리 끄고 켜기",
		category: "selection",
	},
	"toggle-elements-visibility-selected": {
		description: "고른 클립 숨기고 보이기",
		category: "selection",
	},
	"toggle-bookmark": {
		description: "재생선에 책갈피",
		category: "timeline",
	},
	"timeline-zoom-in": {
		description: "타임라인 확대",
		category: "timeline",
	},
	"timeline-zoom-out": {
		description: "타임라인 축소",
		category: "timeline",
	},
	"timeline-zoom-fit": {
		description: "타임라인 전체 보기",
		category: "timeline",
	},
	"toggle-fullscreen": {
		description: "미리보기 전체 화면",
		category: "controls",
	},
	"import-media": {
		description: "파일 불러오기",
		category: "assets",
	},
	"open-export": {
		description: "내보내기 창 열기",
		category: "assets",
	},
	undo: {
		description: "실행 취소",
		category: "history",
	},
	redo: {
		description: "다시 실행",
		category: "history",
	},
	"remove-media-asset": {
		description: "불러온 파일 빼기",
		category: "assets",
		args: { projectId: "string", assetId: "string" },
	},
	"remove-media-assets": {
		description: "불러온 파일들 빼기",
		category: "assets",
		args: { projectId: "string", assetIds: "string[]" },
	},
} as const satisfies Record<string, TActionBaseDefinition>;

export type TAction = keyof typeof ACTIONS;

export const ACTION_DEFAULT_SHORTCUTS = [
	["toggle-play", ["space", "k"]],
	["seek-forward", ["l"]],
	["seek-backward", ["j"]],
	["frame-step-forward", ["right"]],
	["frame-step-backward", ["left"]],
	["jump-forward", ["shift+right"]],
	["jump-backward", ["shift+left"]],
	["previous-edit", ["up"]],
	["next-edit", ["down"]],
	["goto-start", ["home", "enter"]],
	["goto-end", ["end"]],
	["split", ["s"]],
	["split-left", ["q"]],
	["split-right", ["w"]],
	["split-all", ["ctrl+shift+b"]],
	["cut-selected", ["ctrl+x"]],
	["ripple-delete-selected", ["shift+delete"]],
	["delete-selected", ["backspace", "delete"]],
	["copy-selected", ["ctrl+c"]],
	["paste-copied", ["ctrl+v"]],
	["paste-attributes", ["ctrl+alt+v"]],
	["group-selected", ["ctrl+g"]],
	["ungroup-selected", ["ctrl+shift+g"]],
	["toggle-snapping", ["n"]],
	["select-all", ["ctrl+a"]],
	["cancel-interaction", ["escape"]],
	["duplicate-selected", ["ctrl+d"]],
	["timeline-zoom-in", ["ctrl+="]],
	["timeline-zoom-out", ["ctrl+-"]],
	["timeline-zoom-fit", ["shift+z"]],
	["toggle-fullscreen", ["ctrl+shift+f"]],
	["import-media", ["ctrl+i"]],
	["open-export", ["ctrl+e"]],
	["undo", ["ctrl+z"]],
	["redo", ["ctrl+shift+z", "ctrl+y"]],
] as const satisfies ReadonlyArray<
	readonly [TActionWithOptionalArgs, readonly ShortcutKey[]]
>;
