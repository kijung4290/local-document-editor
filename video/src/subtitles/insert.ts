import type { EditorCore } from "@/core";
import { TracksSnapshotCommand } from "@/commands";
import type { TextElement, TextTrack } from "@/timeline";
import { buildEmptyTrack } from "@/timeline/placement";
import { generateUUID } from "@/utils/id";
import { buildSubtitleTextElement } from "./build-subtitle-text-element";
import type { SubtitleCue } from "./types";

/** 자막을 새 글자 트랙에 한 번에 넣습니다. 시간이 겹치는 자막은 한 트랙에 둘 수 없어 위 트랙으로 올립니다. */
export function insertCaptionChunksAsTextTrack({
	editor,
	captions,
}: {
	editor: EditorCore;
	captions: SubtitleCue[];
}): string | null {
	if (captions.length === 0) {
		return null;
	}

	const canvasSize = editor.project.getActive().settings.canvasSize;
	const elements = captions
		.map(
			(caption, index) =>
				({
					...buildSubtitleTextElement({ index, caption, canvasSize }),
					id: generateUUID(),
				}) as TextElement,
		)
		.sort((a, b) => a.startTime - b.startTime);

	const newTracks: TextTrack[] = [];
	for (const element of elements) {
		let track = newTracks.find(({ elements: placed }) => {
			const last = placed[placed.length - 1];
			return last.startTime + last.duration <= element.startTime;
		});
		if (!track) {
			track = buildEmptyTrack({ id: generateUUID(), type: "text" });
			newTracks.push(track);
		}
		track.elements.push(element);
	}

	const before = editor.scenes.getActiveScene().tracks;
	editor.command.execute({
		command: new TracksSnapshotCommand({
			before,
			after: {
				...before,
				overlay: [...newTracks.toReversed(), ...before.overlay],
			},
		}),
	});

	return newTracks[0].id;
}
