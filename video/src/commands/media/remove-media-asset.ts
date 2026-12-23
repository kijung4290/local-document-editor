import {
	Command,
	createElementSelectionResult,
	type CommandResult,
} from "@/commands/base-command";
import { EditorCore } from "@/core";
import { toast } from "sonner";
import type { MediaAsset } from "@/media/types";
import { buildWaveformSourceKey } from "@/media/waveform-summary";
import { storageService } from "@/services/storage/service";
import { videoCache } from "@/services/video-cache/service";
import { waveformCache } from "@/services/waveform-cache/service";
import { hasMediaId } from "@/timeline/element-utils";
import type { SceneTracks, TimelineTrack } from "@/timeline";

export class RemoveMediaAssetCommand extends Command {
	private savedTracks: SceneTracks | null = null;
	private removedAsset: MediaAsset | null = null;
	private removedIndex = -1;

	constructor({
		projectId,
		assetId,
	}: {
		projectId: string;
		assetId: string;
	}) {
		super();
		this.projectId = projectId;
		this.assetId = assetId;
	}

	private projectId: string;
	private assetId: string;

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const assets = editor.media.getAssets();
		this.removedIndex = assets.findIndex(({ id }) => id === this.assetId);
		this.removedAsset = assets[this.removedIndex] ?? null;
		this.savedTracks = null;

		if (!this.removedAsset) {
			console.error("Media asset not found:", this.assetId);
			return;
		}

		videoCache.clearVideo({ mediaId: this.assetId });
		waveformCache.clearSource({
			sourceKey: buildWaveformSourceKey({
				kind: "media",
				id: this.assetId,
			}),
		});

		// 실행 취소하면 그대로 다시 쓰므로 파일 주소(url)와 원본은 지우지 않습니다.
		editor.media.setAssets({
			assets: assets.toSpliced(this.removedIndex, 1),
		});
		storageService
			.unlistMediaAsset({ projectId: this.projectId, id: this.assetId })
			.catch((error) => {
				console.error("Failed to delete media item:", error);
			});

		const tracks = editor.scenes.getActiveScene().tracks;
		const isUsed = [...tracks.overlay, tracks.main, ...tracks.audio].some(
			(track) => track.elements.some((element) => this.usesAsset(element)),
		);
		if (!isUsed) return;

		this.savedTracks = tracks;
		editor.timeline.updateTracks({
			overlay: tracks.overlay.map((track) => this.removeFromTrack(track)),
			main: this.removeFromTrack(tracks.main),
			audio: tracks.audio.map((track) => this.removeFromTrack(track)),
		});
		return createElementSelectionResult([]);
	}

	undo(): void {
		if (!this.removedAsset) return;
		const editor = EditorCore.getInstance();

		// 뺀 뒤에 불러온 파일이 있을 수 있으므로 지금 목록에 끼워 넣습니다.
		editor.media.setAssets({
			assets: editor.media
				.getAssets()
				.toSpliced(this.removedIndex, 0, this.removedAsset),
		});
		storageService
			.listMediaAsset({
				projectId: this.projectId,
				mediaAsset: this.removedAsset,
			})
			.catch((error) => {
				console.error("Failed to restore media item on undo:", error);
				toast.error(`파일을 되살리지 못했습니다: ${this.removedAsset?.name}`);
			});

		if (this.savedTracks) {
			editor.timeline.updateTracks(this.savedTracks);
		}
	}

	private usesAsset(element: TimelineTrack["elements"][number]): boolean {
		return hasMediaId(element) && element.mediaId === this.assetId;
	}

	private removeFromTrack<TTrack extends TimelineTrack>(track: TTrack): TTrack {
		return {
			...track,
			elements: track.elements.filter((element) => !this.usesAsset(element)),
		} as TTrack;
	}
}
