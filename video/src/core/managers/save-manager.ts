import { toast } from "sonner";
import type { EditorCore } from "@/core";
import { storageService } from "@/services/storage/service";

type SaveManagerOptions = {
	debounceMs?: number;
};

const RETRY_MS = 5000;
const SAVE_ERROR_TOAST = "save-error";

export class SaveManager {
	private debounceMs: number;
	private isPaused = false;
	private saving: Promise<boolean> | null = null;
	private hasPendingSave = false;
	private hasFailed = false;
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private unsubscribeHandlers: Array<() => void> = [];

	constructor({
		editor,
		debounceMs = 800,
	}: {
		editor: EditorCore;
	} & SaveManagerOptions) {
		this.editor = editor;
		this.debounceMs = debounceMs;
	}

	private editor: EditorCore;

	start(): void {
		if (this.unsubscribeHandlers.length > 0) return;

		this.unsubscribeHandlers = [
			this.editor.scenes.subscribe(() => {
				this.markDirty();
			}),
			this.editor.timeline.subscribe(() => {
				this.markDirty();
			}),
		];
	}

	stop(): void {
		for (const unsubscribe of this.unsubscribeHandlers) {
			unsubscribe();
		}
		this.unsubscribeHandlers = [];
		this.clearTimer();
	}

	pause(): void {
		this.isPaused = true;
	}

	resume(): void {
		this.isPaused = false;
		if (this.hasPendingSave) {
			this.queueSave();
		}
	}

	markDirty({ force = false }: { force?: boolean } = {}): void {
		if (this.isPaused && !force) return;
		this.hasPendingSave = true;
		this.queueSave();
	}

	/** 지금까지 고친 것을 모두 저장하고, 저장했는지 알려 줍니다. */
	async flush(): Promise<boolean> {
		// 영상을 여는 중에는 고친 것이 없습니다.
		if (this.isPaused) return true;
		// 이미 저장하는 중이면 방금 고친 것은 거기에 들어 있지 않으므로 끝난 뒤 다시 저장합니다.
		await this.saving;
		this.hasPendingSave = true;
		return this.saveNow();
	}

	getIsDirty(): boolean {
		return this.hasPendingSave || this.saving !== null;
	}

	private queueSave(): void {
		if (this.saving) return;
		this.clearTimer();
		this.saveTimer = setTimeout(
			() => void this.saveNow(),
			this.hasFailed ? RETRY_MS : this.debounceMs,
		);
	}

	private saveNow(): Promise<boolean> {
		this.clearTimer();
		this.saving ??= this.save().finally(() => {
			this.saving = null;
			if (this.hasPendingSave && !this.isPaused) this.queueSave();
		});
		return this.saving;
	}

	private async save(): Promise<boolean> {
		// 영상을 바꾸는 동안에는 장면이 비어 있어, 저장하면 앞 영상이 빈 영상으로 덮입니다.
		if (
			this.isPaused ||
			this.editor.project.getIsLoading() ||
			this.editor.project.getMigrationState().isMigrating
		) {
			return false;
		}

		this.hasPendingSave = false;
		// 영상을 닫은 뒤에는 저장할 것이 없습니다.
		if (!this.editor.project.getActiveOrNull()) {
			this.clearFailure();
			return true;
		}

		try {
			await this.editor.project.saveCurrentProject();
			this.clearFailure();
			return true;
		} catch (error) {
			console.error("Failed to save project:", error);
			this.hasPendingSave = true;
			this.hasFailed = true;
			// 같은 id로 띄우면 다시 실패해도 알림이 쌓이지 않습니다.
			toast.error("고친 내용을 저장하지 못했습니다", {
				id: SAVE_ERROR_TOAST,
				duration: Number.POSITIVE_INFINITY,
				description: storageService.isQuotaExceededError({ error })
					? "디스크 공간이 모자랍니다. 공간을 비우면 저절로 다시 저장합니다."
					: "잠시 뒤 저절로 다시 저장합니다. 이 알림이 사라질 때까지 닫지 마세요.",
			});
			return false;
		}
	}

	private clearFailure(): void {
		if (!this.hasFailed) return;
		this.hasFailed = false;
		toast.dismiss(SAVE_ERROR_TOAST);
	}

	private clearTimer(): void {
		if (!this.saveTimer) return;
		clearTimeout(this.saveTimer);
		this.saveTimer = null;
	}
}
