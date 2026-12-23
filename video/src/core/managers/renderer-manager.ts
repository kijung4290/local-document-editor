import type { EditorCore } from "@/core";
import type { RootNode } from "@/services/renderer/nodes/root-node";
import { toFileName, type ExportOptions, type ExportResult } from "@/export";
import { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { exportScene, untilAborted } from "@/services/renderer/scene-exporter";
import { buildScene } from "@/services/renderer/scene-builder";
import { createTimelineAudioBuffer } from "@/media/audio";
import { formatTimecode } from "opencut-wasm";
import { frameRateToFloat } from "@/fps/utils";
import { downloadBlob } from "@/utils/browser";

type SnapshotResult =
	| { success: true; blob: Blob; filename: string }
	| { success: false; error: string };

export class RendererManager {
	private renderTree: RootNode | null = null;
	private _isDegraded = false;
	private _isExporting = false;
	private listeners = new Set<() => void>();

	constructor(private editor: EditorCore) {}

	get isDegraded(): boolean {
		return this._isDegraded;
	}

	/** 내보내는 동안에는 미리보기를 그리지 않습니다. 엔진과 디코더를 함께 써서 둘 다 느려집니다. */
	get isExporting(): boolean {
		return this._isExporting;
	}

	setDegraded(degraded: boolean): void {
		if (this._isDegraded === degraded) return;
		this._isDegraded = degraded;
		this.notify();
	}

	setRenderTree({ renderTree }: { renderTree: RootNode | null }): void {
		this.renderTree = renderTree;
		this.notify();
	}

	getRenderTree(): RootNode | null {
		return this.renderTree;
	}

	async saveSnapshot(): Promise<{ success: boolean; error?: string }> {
		const snapshot = await this.createSnapshot();
		if (!snapshot.success) {
			return snapshot;
		}

		downloadBlob({ blob: snapshot.blob, filename: snapshot.filename });
		return { success: true };
	}

	async copySnapshot(): Promise<{ success: boolean; error?: string }> {
		if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
			return {
				success: false,
				error: "그림을 복사할 수 없습니다",
			};
		}

		const snapshot = await this.createSnapshot();
		if (!snapshot.success) {
			return snapshot;
		}

		try {
			await navigator.clipboard.write([
				new ClipboardItem({
					[snapshot.blob.type || "image/png"]: snapshot.blob,
				}),
			]);
			return { success: true };
		} catch (error) {
			console.error("Copy snapshot failed:", error);
			return {
				success: false,
				error: describeError(error, "그림을 복사하지 못했습니다"),
			};
		}
	}

	private async createSnapshot(): Promise<SnapshotResult> {
		try {
			const renderTree = this.getRenderTree();
			const activeProject = this.editor.project.getActive();

			if (!renderTree || !activeProject) {
				return { success: false, error: "저장할 장면이 없습니다" };
			}

			const duration = this.editor.timeline.getTotalDuration();
			if (duration === 0) {
				return { success: false, error: "타임라인에 넣은 것이 없습니다" };
			}

			const { canvasSize, fps } = activeProject.settings;
			const renderTime = Math.min(
				this.editor.playback.getCurrentTime(),
				this.editor.timeline.getLastFrameTime(),
			);

			const renderer = new CanvasRenderer({
				width: canvasSize.width,
				height: canvasSize.height,
				fps,
				strict: true,
			});

			const tempCanvas = document.createElement("canvas");
			tempCanvas.width = canvasSize.width;
			tempCanvas.height = canvasSize.height;

			await renderer.renderToCanvas({
				node: renderTree,
				time: renderTime,
				targetCanvas: tempCanvas,
			});

			const blob = await new Promise<Blob | null>((resolve) => {
				tempCanvas.toBlob((result) => resolve(result), "image/png");
			});

			if (!blob) {
				return { success: false, error: "그림을 만들지 못했습니다" };
			}

			const timecode = formatTimecode({ time: renderTime, rate: fps })!.replace(/:/g, "-");
			const filename = `${toFileName(activeProject.metadata.name, "snapshot")}-${timecode}.png`;

			return { success: true, blob, filename };
		} catch (error) {
			console.error("Snapshot capture failed:", error);
			return {
				success: false,
				error: describeError(error, "그림을 만들지 못했습니다"),
			};
		}
	}

	async exportProject({
		options,
		onProgress,
		onCancel,
	}: {
		options: ExportOptions;
		onProgress?: ({ progress }: { progress: number }) => void;
		onCancel?: () => boolean;
	}): Promise<ExportResult> {
		if (this._isExporting) {
			return { success: false, error: "이미 내보내는 중입니다" };
		}

		this._isExporting = true;
		this.editor.playback.pause();
		const cancel = new AbortController();
		const cancelInterval = setInterval(() => {
			if (onCancel?.()) cancel.abort();
		}, 100);

		try {
			return await this.runExport({ options, onProgress, signal: cancel.signal });
		} catch (error) {
			if (cancel.signal.aborted) {
				return { success: false, cancelled: true };
			}
			console.error("Export failed:", error);
			return {
				success: false,
				error: describeError(error, "영상을 만드는 도중 문제가 생겨 내보내지 못했습니다"),
			};
		} finally {
			clearInterval(cancelInterval);
			this._isExporting = false;
		}
	}

	private async runExport({
		options,
		onProgress,
		signal,
	}: {
		options: ExportOptions;
		onProgress?: ({ progress }: { progress: number }) => void;
		signal: AbortSignal;
	}): Promise<ExportResult> {
		const { format, quality, fps, includeAudio } = options;
		const tracks = this.editor.scenes.getActiveScene().tracks;
		const mediaAssets = this.editor.media.getAssets();
		const activeProject = this.editor.project.getActive();

		if (!activeProject) {
			return { success: false, error: "열린 영상이 없습니다" };
		}

		const duration = this.editor.timeline.getTotalDuration();
		if (duration === 0) {
			return { success: false, error: "타임라인에 넣은 것이 없습니다" };
		}

		// H.264 는 가로세로가 짝수여야 합니다. 홀수면 한 줄을 덜 그립니다.
		const { canvasSize: size, background } = activeProject.settings;
		const canvasSize =
			format === "mp4"
				? { width: size.width - (size.width % 2), height: size.height - (size.height % 2) }
				: size;

		let audioBuffer: AudioBuffer | null = null;
		if (includeAudio) {
			onProgress?.({ progress: 0.05 });
			audioBuffer = await untilAborted(
				createTimelineAudioBuffer({ tracks, mediaAssets, duration }),
				signal,
			);
		}

		const buffer = await exportScene({
			rootNode: buildScene({ tracks, mediaAssets, duration, canvasSize, background }),
			...canvasSize,
			fps: fps ?? activeProject.settings.fps,
			format,
			quality,
			audioBuffer: audioBuffer ?? undefined,
			signal,
			onProgress: (progress) =>
				onProgress?.({ progress: includeAudio ? 0.05 + progress * 0.95 : progress }),
		});
		return { success: true, buffer };
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private notify(): void {
		this.listeners.forEach((fn) => {
			fn();
		});
	}
}

/** 라이브러리가 내는 영어 오류는 뜻을 알기 어려워, 무엇을 하지 못했는지 먼저 적습니다. */
function describeError(error: unknown, fallback: string): string {
	const message = error instanceof Error ? error.message : String(error);
	if (/[가-힣]/.test(message)) return message;
	if (error instanceof DOMException && error.name === "QuotaExceededError") {
		return "디스크에 남은 공간이 모자랍니다. 공간을 비우고 다시 내보내세요.";
	}
	return `${fallback} (${message})`;
}
