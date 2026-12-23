import { EditorCore } from "@/core";
import type { ElementGroup, ElementRef, SceneTracks, TimelineElement, TimelineTrack } from "@/timeline";

const flat = (tracks: SceneTracks) => [...tracks.overlay, tracks.main, ...tracks.audio].flatMap((track) => (track.elements as TimelineElement[]).map((element) => ({ trackId: track.id, element })));

/** 묶음에 든 조각을 고르면 묶음 전체를 고릅니다. */
export function expandGroups(refs: readonly ElementRef[]): ElementRef[] {
	const tracks = EditorCore.getInstance().scenes.getActiveSceneOrNull()?.tracks;
	if (!tracks) return [...refs];
	const all = flat(tracks);
	const ids = new Set(refs.map((ref) => ref.elementId));
	const groups = new Set(all.flatMap(({ element }) => (element.group && ids.has(element.id) ? [element.group.id] : [])));
	if (groups.size === 0) return [...refs];
	const added = all.filter(({ element }) => element.group && groups.has(element.group.id) && !ids.has(element.id));
	return [...refs, ...added.map(({ trackId, element }) => ({ trackId, elementId: element.id }))];
}

/** 모두 같은 묶음이면 그 묶음 */
export function sharedGroup(elements: readonly TimelineElement[]): ElementGroup | null {
	const group = elements[0]?.group;
	return group && elements.every((element) => element.group?.id === group.id) ? group : null;
}

/** 복제하거나 붙여넣거나 자른 조각이 원래 묶음과 섞이지 않게 묶음마다 새 이름표를 줍니다. */
export function createGroupRenamer() {
	const ids = new Map<string, string>();
	return <T extends { group?: ElementGroup }>(element: T): T => {
		if (!element.group) return element;
		const id = ids.get(element.group.id) ?? crypto.randomUUID();
		ids.set(element.group.id, id);
		return { ...element, group: { ...element.group, id } };
	};
}

/** 지우거나 하나만 복사해 혼자 남은 조각은 묶음이 아니므로 이름표를 뗍니다. */
export function dropLoneGroups(tracks: SceneTracks): SceneTracks {
	const counts = new Map<string, number>();
	for (const { element } of flat(tracks)) if (element.group) counts.set(element.group.id, (counts.get(element.group.id) ?? 0) + 1);
	if (![...counts.values()].includes(1)) return tracks;
	const clean = <T extends TimelineTrack>(track: T): T => ({ ...track, elements: (track.elements as TimelineElement[]).map((element) => (element.group && counts.get(element.group.id) === 1 ? { ...element, group: undefined } : element)) });
	return { overlay: tracks.overlay.map(clean), main: clean(tracks.main), audio: tracks.audio.map(clean) };
}

function setGroup(group: ElementGroup | undefined): void {
	const editor = EditorCore.getInstance();
	const updates = editor.selection.getSelectedElements().map((ref) => ({ ...ref, patch: { group } }));
	if (updates.length > 0) editor.timeline.updateElements({ updates });
}

export function groupSelected(): void {
	if (EditorCore.getInstance().selection.getSelectedElements().length > 1) setGroup({ id: crypto.randomUUID(), name: "묶음" });
}

export const ungroupSelected = () => setGroup(undefined);
