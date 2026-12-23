import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import { toast } from "sonner";
import type { MediaAsset } from "@/media/types";
import { generateUUID } from "@/utils/id";
import { storageService } from "@/services/storage/service";
import type { FrameRate } from "opencut-wasm";
import { hasMediaId } from "@/timeline/element-utils";
import { frameRatesEqual, getHighestImportedVideoFps } from "@/fps/utils";
import { UpdateProjectSettingsCommand } from "@/commands/project";

export class AddMediaAssetCommand extends Command {
	private assetId: string;
	private createdAsset: MediaAsset | null = null;
	private saving: Promise<unknown> = Promise.resolve();
	private previousProjectFps: FrameRate | null = null;
	private appliedProjectFps: FrameRate | null = null;

	constructor({
		projectId,
		asset,
	}: {
		projectId: string;
		asset: Omit<MediaAsset, "id">;
	}) {
		super();
		this.projectId = projectId;
		this.asset = asset;
		this.assetId = generateUUID();
	}

	private projectId: string;
	private asset: Omit<MediaAsset, "id">;

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const createdAsset = { ...this.asset, id: this.assetId };
		this.createdAsset = createdAsset;

		editor.media.setAssets({
			assets: [...editor.media.getAssets(), createdAsset],
		});
		this.previousProjectFps = editor.project.getActiveOrNull()?.settings.fps ?? null;
		this.appliedProjectFps = editor.project.ratchetFpsForImportedMedia({
			importedAssets: [createdAsset],
		});

		this.saving = this.saving
			.then(() =>
				storageService.saveMediaAsset({
					projectId: this.projectId,
					mediaAsset: createdAsset,
				}),
			)
			.catch((error) => {
				console.error("Failed to save media item:", error);
				toast.error(`파일을 저장하지 못했습니다: ${createdAsset.name}`, {
					description: storageService.isQuotaExceededError({ error })
						? (error as Error).message
						: "다시 불러와 주세요",
				});
				if (
					editor.project.getActiveOrNull()?.metadata.id !== this.projectId
				) {
					return;
				}

				const currentAssets = editor.media.getAssets();
				editor.media.setAssets({
					assets: currentAssets.filter((asset) => asset.id !== this.assetId),
				});

				const currentTracks = editor.scenes.getActiveScene().tracks;
				const orphanedElements: Array<{ trackId: string; elementId: string }> =
					[];

				for (const track of [
					...currentTracks.overlay,
					currentTracks.main,
					...currentTracks.audio,
				]) {
					for (const element of track.elements) {
						if (hasMediaId(element) && element.mediaId === this.assetId) {
							orphanedElements.push({
								trackId: track.id,
								elementId: element.id,
							});
						}
					}
				}

				if (orphanedElements.length > 0) {
					editor.timeline.deleteElements({ elements: orphanedElements });
				}

				this.restoreProjectFpsAfterFailedSave({ editor });
			});

		return undefined;
	}

	undo(): void {
		if (!this.createdAsset) return;
		const { media } = EditorCore.getInstance();
		// 넣은 뒤에 불러온 다른 파일은 그대로 둡니다.
		media.setAssets({
			assets: media.getAssets().filter(({ id }) => id !== this.assetId),
		});

		// 아직 저장하는 중이면 끝난 뒤에 빼야 목록에 남지 않습니다.
		this.saving = this.saving
			.then(() =>
				storageService.unlistMediaAsset({
					projectId: this.projectId,
					id: this.assetId,
				}),
			)
			.catch((error) => {
				console.error("Failed to delete media item on undo:", error);
			});
	}

	getAssetId(): string {
		return this.assetId;
	}

	private restoreProjectFpsAfterFailedSave({
		editor,
	}: {
		editor: EditorCore;
	}): void {
		if (this.previousProjectFps === null || this.appliedProjectFps === null) return;

		const activeProject = editor.project.getActiveOrNull();
		if (!activeProject) return;
		if (
			!this.appliedProjectFps ||
			!frameRatesEqual({
				a: activeProject.settings.fps,
				b: this.appliedProjectFps,
			})
		)
			return;

		const highestRemainingVideoFps = getHighestImportedVideoFps({
			mediaAssets: editor.media.getAssets(),
		});
		const appliedFpsFloat = this.appliedProjectFps.numerator / this.appliedProjectFps.denominator;
		if (
			highestRemainingVideoFps !== null &&
			highestRemainingVideoFps >= appliedFpsFloat
		) {
			return;
		}

		new UpdateProjectSettingsCommand({ fps: this.previousProjectFps }).execute();
	}
}
