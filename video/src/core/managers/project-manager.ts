import type { EditorCore } from "@/core";
import type {
	TProject,
	TProjectMetadata,
	TProjectSortKey,
	TProjectSortOption,
	TProjectSettings,
	TTimelineViewState,
} from "@/project/types";
import type { ExportOptions, ExportResult, ExportState } from "@/export";
import { renderThumbnailDataUrl } from "@/media/thumbnail";
import { storageService } from "@/services/storage/service";
import { toast } from "sonner";
import { generateUUID } from "@/utils/id";
import { UpdateProjectSettingsCommand } from "@/commands/project";
import { DEFAULT_BACKGROUND_COLOR } from "@/background/color";
import { DEFAULT_CANVAS_SIZE } from "@/canvas/sizes";
import { DEFAULT_FPS } from "@/fps/defaults";
import { buildDefaultScene, getProjectDurationFromScenes } from "@/timeline/scenes";
import { buildScene } from "@/services/renderer/scene-builder";
import { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import {
	CURRENT_PROJECT_VERSION,
	type MigrationProgress,
} from "@/services/storage/migrations";
import { DEFAULTS } from "@/timeline/defaults";
import { getElementFontFamilies } from "@/timeline/element-utils";
import { getRaisedProjectFpsForImportedMedia } from "@/fps/utils";
import type { MediaAsset } from "@/media/types";
import { ensureFonts } from "@/text/fonts";

const THUMBNAIL_SIZE = 480;
const THUMBNAIL_LIMIT_MS = 3000;

export interface MigrationState {
	isMigrating: boolean;
	fromVersion: number | null;
	toVersion: number | null;
	projectName: string | null;
}

export class ProjectManager {
	private active: TProject | null = null;
	private savedProjects: TProjectMetadata[] = [];
	private isLoading = true;
	private isInitialized = false;
	private invalidProjectIds = new Set<string>();
	private listeners = new Set<() => void>();
	private migrationState: MigrationState = {
		isMigrating: false,
		fromVersion: null,
		toVersion: null,
		projectName: null,
	};
	private exportState: ExportState = {
		isExporting: false,
		progress: 0,
		result: null,
	};
	private exportCancelRequested = false;

	constructor(private editor: EditorCore) {}

	private ensureStorageMigrations(): Promise<void> {
		return storageService.ensureMigrations({
			onProgress: (progress: MigrationProgress) => {
				this.migrationState = progress;
				this.notify();
			},
		});
	}

	/** 연 영상을 메모리에서 비웁니다. 영상만 남고 장면이 비면 빈 영상으로 저장될 수 있어 늘 함께 비웁니다. */
	private unloadProject(): void {
		// 기록을 남겨 두면 다른 영상에서 실행 취소를 눌렀을 때 그 영상이 앞 영상 내용으로 덮입니다.
		this.editor.command.clear();
		this.editor.selection.clearSelection();
		this.editor.timeline.discardPreview();

		this.active = null;
		this.notify();

		this.editor.media.clearAllAssets();
		this.editor.scenes.clearScenes();
	}

	/** 저장하지 못한 편집은 메모리에만 있습니다. 비우면 사라지므로 다른 영상으로 넘어가지 않습니다. */
	private async saveBeforeSwitch(): Promise<void> {
		const name = this.active?.metadata.name;
		if (!this.active || (await this.editor.save.flush())) return;
		throw new Error(
			`「${name}」에서 고친 내용을 저장하지 못해 넘어가지 않았습니다. 디스크 공간을 비운 뒤 다시 해 주세요.`,
		);
	}

	async createNewProject({ name }: { name: string }): Promise<string> {
		const mainScene = buildDefaultScene({ name: "기본 장면", isMain: true });
		const newProject: TProject = {
			metadata: {
				id: generateUUID(),
				name,
				duration: getProjectDurationFromScenes({ scenes: [mainScene] }),
				createdAt: new Date(),
				updatedAt: new Date(),
			},
			scenes: [mainScene],
			currentSceneId: mainScene.id,
			settings: {
				fps: DEFAULT_FPS,
				canvasSize: DEFAULT_CANVAS_SIZE,
				canvasSizeMode: "preset",
				lastCustomCanvasSize: null,
				originalCanvasSize: null,
				background: {
					type: "color",
					color: DEFAULT_BACKGROUND_COLOR,
				},
			},
			version: CURRENT_PROJECT_VERSION,
		};

		try {
			await this.saveBeforeSwitch();
		} catch (error) {
			toast.error("새 영상을 만들지 못했습니다", {
				description: (error as Error).message,
			});
			throw error;
		}
		this.unloadProject();
		this.active = newProject;
		this.notify();

		this.editor.scenes.initializeScenes({
			scenes: newProject.scenes,
			currentSceneId: newProject.currentSceneId,
		});

		try {
			await storageService.saveProject({ project: newProject });
			this.updateMetadata(newProject);

			return newProject.metadata.id;
		} catch (error) {
			toast.error("새 영상을 저장하지 못했습니다");
			throw error;
		}
	}

	async loadProject({ id }: { id: string }): Promise<void> {
		try {
			await this.saveBeforeSwitch();
		} catch (error) {
			// 같은 영상이면 메모리에 있는 것이 저장된 것보다 새것이라 그대로 이어서 씁니다.
			if (this.active?.metadata.id === id) return;
			throw error;
		}

		if (!this.isInitialized) {
			this.isLoading = true;
			this.notify();
		}
		this.editor.save.pause();

		try {
			await this.ensureStorageMigrations();
			this.unloadProject();

			const result = await storageService.loadProject({ id });
			if (!result) {
				throw new Error(`Project with id ${id} not found`);
			}

			const project = result.project;

			this.active = project;
			this.notify();

			if (project.scenes && project.scenes.length > 0) {
				this.editor.scenes.initializeScenes({
					scenes: project.scenes,
					currentSceneId: project.currentSceneId,
				});
			}

			await Promise.all([
				this.editor.media.loadProjectMedia({ projectId: id }),
				ensureFonts(
					project.scenes.flatMap(({ tracks }) =>
						getElementFontFamilies({ tracks }),
					),
				),
			]);

			// 예전에는 원래 크기 PNG를 넣어 저장할 때마다 몇 MB씩 썼으므로 작은 그림으로 바꿉니다.
			if (
				!project.metadata.thumbnail ||
				project.metadata.thumbnail.startsWith("data:image/png")
			) {
				try {
					if (await this.refreshThumbnail()) {
						await this.saveCurrentProject();
					}
				} catch (error) {
					console.error("Failed to save project thumbnail:", error);
				}
			}
		} catch (error) {
			console.error("Failed to load project:", error);
			throw error;
		} finally {
			this.isLoading = false;
			this.notify();
			this.editor.save.resume();
		}
	}

	async saveCurrentProject(): Promise<void> {
		if (!this.active) return;

		const scenes = this.editor.scenes.getScenes();
		const project: TProject = {
			...this.active,
			scenes,
			metadata: {
				...this.active.metadata,
				duration: getProjectDurationFromScenes({ scenes }),
				updatedAt: new Date(),
			},
		};
		// 저장이 끝난 뒤에 넣으면 그사이 바꾼 이름과 설정이 사라집니다.
		this.active = project;

		await storageService.saveProject({ project });
		this.updateMetadata(
			this.active?.metadata.id === project.metadata.id ? this.active : project,
		);
	}

	async export({ options }: { options: ExportOptions }): Promise<ExportResult> {
		this.exportCancelRequested = false;
		this.exportState = { isExporting: true, progress: 0, result: null };
		this.notify();

		const result = await this.editor.renderer.exportProject({
			options,
			onProgress: ({ progress }) => {
				this.exportState = { ...this.exportState, progress };
				this.notify();
			},
			onCancel: () => this.exportCancelRequested,
		});

		this.exportState = {
			isExporting: false,
			progress: this.exportState.progress,
			result,
		};
		this.notify();

		return result;
	}

	cancelExport(): void {
		this.exportCancelRequested = true;
	}

	clearExportState(): void {
		this.exportState = { isExporting: false, progress: 0, result: null };
		this.notify();
	}

	getExportState(): ExportState {
		return this.exportState;
	}

	async loadAllProjects(): Promise<void> {
		if (!this.isInitialized) {
			this.isLoading = true;
			this.notify();
		}

		try {
			await this.ensureStorageMigrations();
			try {
				const metadata = await storageService.loadAllProjectsMetadata();
				this.savedProjects = metadata;
				this.notify();
			} catch (error) {
				console.error("Failed to load projects:", error);
				toast.error("영상 목록을 읽지 못했습니다", {
					description: "앱을 닫았다가 다시 열어 주세요. 저장한 영상은 그대로 있습니다.",
				});
			} finally {
				this.isLoading = false;
				this.isInitialized = true;
				this.notify();
			}
		} catch (error) {
			console.error("Failed to run migrations:", error);
			toast.error("영상 목록을 읽지 못했습니다", {
				description: "앱을 닫았다가 다시 열어 주세요. 저장한 영상은 그대로 있습니다.",
			});
			this.isLoading = false;
			this.isInitialized = true;
			this.notify();
		}
	}

	async deleteProjects({ ids }: { ids: string[] }): Promise<void> {
		const uniqueIds = Array.from(new Set(ids));
		if (uniqueIds.length === 0) return;

		if (this.active && uniqueIds.includes(this.active.metadata.id)) {
			this.unloadProject();
			// 저장하는 중이었다면 끝난 뒤에 지워야 지운 영상이 되살아나지 않습니다.
			await this.editor.save.flush();
		}

		try {
			await Promise.all(
				uniqueIds.map(async (id) => {
					// 파일부터 지워야, 도중에 실패해도 목록에 남아 다시 지울 수 있습니다.
					await storageService.deleteProjectMedia({ projectId: id });
					await storageService.deleteProject({ id });
					this.savedProjects = this.savedProjects.filter(
						(project) => project.id !== id,
					);
				}),
			);
		} catch (error) {
			console.error("Failed to delete projects:", error);
			toast.error("영상을 지우지 못했습니다", {
				description: "앱을 닫았다가 다시 열어 지워 주세요",
			});
		}
		this.notify();
	}

	closeProject(): void {
		const projectId = this.active?.metadata.id;
		this.unloadProject();

		if (!projectId) return;
		// 뺀 파일은 실행 취소로 돌아올 수 있어 남겨 두었습니다. 이제는 돌아올 수 없으므로 지웁니다.
		storageService.removeUnlistedMediaFiles({ projectId }).catch((error) => {
			console.error("Failed to remove unlisted media files:", error);
		});
	}

	async renameProject({
		id,
		name,
	}: {
		id: string;
		name: string;
	}): Promise<void> {
		if (this.active?.metadata.id === id) {
			// 저장된 내용은 아직 저장하지 않은 편집보다 옛것이라, 연 영상은 이름만 바꿉니다.
			this.active = {
				...this.active,
				metadata: { ...this.active.metadata, name, updatedAt: new Date() },
			};
			this.updateMetadata(this.active);
			this.editor.save.markDirty();
			return;
		}

		try {
			const result = await storageService.loadProject({ id });
			if (!result) {
				toast.error("영상을 찾을 수 없습니다", {
					description: "다시 해 주세요",
				});
				return;
			}

			const updatedProject: TProject = {
				...result.project,
				metadata: {
					...result.project.metadata,
					name,
					updatedAt: new Date(),
				},
			};

			await storageService.saveProject({ project: updatedProject });
			this.updateMetadata(updatedProject);
		} catch (error) {
			console.error("Failed to rename project:", error);
			toast.error("이름을 바꾸지 못했습니다", {
				description:
					error instanceof Error ? error.message : "다시 해 주세요",
			});
		}
	}

	async duplicateProjects({ ids }: { ids: string[] }): Promise<string[]> {
		const uniqueIds = Array.from(new Set(ids));
		if (uniqueIds.length === 0) return [];

		try {
			const getDuplicateBaseName = ({ name }: { name: string }) => {
				const match = name.match(/^\((\d+)\)\s+(.+)$/);
				const number = match ? Number.parseInt(match[1], 10) : null;
				const baseName = match ? match[2] : name;
				return { baseName, number };
			};

			const loadResults = await Promise.all(
				uniqueIds.map(async (projectId) => {
					const result = await storageService.loadProject({ id: projectId });
					return { projectId, project: result?.project ?? null };
				}),
			);

			const missingProjectIds = loadResults
				.filter((result) => !result.project)
				.map((result) => result.projectId);

			if (missingProjectIds.length > 0) {
				toast.error(
					missingProjectIds.length === 1
						? "영상을 찾을 수 없습니다"
						: "영상을 찾을 수 없습니다",
					{
						description:
							missingProjectIds.length === 1
								? "다시 해 주세요"
								: "일부 영상을 찾을 수 없습니다",
					},
				);
				throw new Error(`Projects not found: ${missingProjectIds.join(", ")}`);
			}

			const projectsToDuplicate = loadResults.flatMap((result) =>
				result.project ? [result.project] : [],
			);

			const maxNumberByBaseName = new Map<string, number>();

			for (const project of this.savedProjects) {
				const { baseName, number } = getDuplicateBaseName({
					name: project.name,
				});

				if (number === null) continue;

				const currentMax = maxNumberByBaseName.get(baseName);
				if (currentMax === undefined || number > currentMax) {
					maxNumberByBaseName.set(baseName, number);
				}
			}

			const nextNumberByBaseName = new Map<string, number>();
			for (const [baseName, maxNumber] of maxNumberByBaseName) {
				nextNumberByBaseName.set(baseName, maxNumber + 1);
			}

			const duplicationPlans = projectsToDuplicate.map((project) => {
				const { baseName } = getDuplicateBaseName({
					name: project.metadata.name,
				});
				const nextNumber = nextNumberByBaseName.get(baseName) ?? 1;
				nextNumberByBaseName.set(baseName, nextNumber + 1);

				const newProjectId = generateUUID();
				const newProject: TProject = {
					...project,
					metadata: {
						...project.metadata,
						id: newProjectId,
						name: `(${nextNumber}) ${baseName}`,
						createdAt: new Date(),
						updatedAt: new Date(),
					},
				};

				return {
					newProjectId,
					newProject,
					sourceProjectId: project.metadata.id,
				};
			});

			await Promise.all(
				duplicationPlans.map(
					async ({ sourceProjectId, newProjectId, newProject }) => {
						const sourceMediaAssets = await storageService.loadAllMediaAssets({
							projectId: sourceProjectId,
						});

						// 하나가 실패해도 나머지를 쓰는 중일 수 있습니다. 모두 끝난 뒤에 치워야 파일이 남지 않습니다.
						const copies = await Promise.allSettled(
							sourceMediaAssets.map((mediaAsset) =>
								storageService.saveMediaAsset({
									projectId: newProjectId,
									mediaAsset,
								}),
							),
						);
						try {
							const failed = copies.find(({ status }) => status === "rejected");
							if (failed) throw (failed as PromiseRejectedResult).reason;
							// 파일을 다 옮긴 뒤에 목록에 올려야, 공간이 모자랄 때 파일 빠진 복제본이 남지 않습니다.
							await storageService.saveProject({ project: newProject });
						} catch (error) {
							await storageService
								.deleteProjectMedia({ projectId: newProjectId })
								.catch((cleanupError) => {
									console.error("Failed to remove copied media:", cleanupError);
								});
							throw error;
						}
					},
				),
			);

			for (const { newProject } of duplicationPlans) {
				this.updateMetadata(newProject);
			}

			return duplicationPlans.map((plan) => plan.newProjectId);
		} catch (error) {
			console.error("Failed to duplicate projects:", error);
			toast.error("복제하지 못했습니다", {
				description:
					error instanceof Error ? error.message : "다시 해 주세요",
			});
			throw error;
		}
	}

	async updateSettings({
		settings,
		pushHistory = true,
	}: {
		settings: Partial<TProjectSettings>;
		pushHistory?: boolean;
	}): Promise<void> {
		if (!this.active) return;

		const command = new UpdateProjectSettingsCommand(settings);
		if (pushHistory) {
			this.editor.command.execute({ command });
			return;
		}

		command.execute();
	}

	ratchetFpsForImportedMedia({
		importedAssets,
	}: {
		importedAssets: Array<Pick<MediaAsset, "type" | "fps">>;
	}): import("opencut-wasm").FrameRate | null {
		if (!this.active) return null;

		const nextFps = getRaisedProjectFpsForImportedMedia({
			currentFps: this.active.settings.fps,
			importedAssets,
		});
		if (nextFps === null) return null;

		new UpdateProjectSettingsCommand({ fps: nextFps }).execute();
		return nextFps;
	}

	async updateThumbnail({ thumbnail }: { thumbnail: string }): Promise<void> {
		if (!this.active) return;

		const updatedProject: TProject = {
			...this.active,
			metadata: { ...this.active.metadata, thumbnail, updatedAt: new Date() },
		};
		this.active = updatedProject;
		this.notify();
		this.updateMetadata(updatedProject);
		this.editor.save.markDirty();
	}

	/** 닫기 전에 저장합니다. 저장하지 못했으면 false를 돌려줍니다. */
	async prepareExit(): Promise<boolean> {
		if (!this.active) return true;

		// 편집부터 저장합니다. 그래픽 장치가 멈춰 대표 그림을 못 그려도 편집은 남아야 합니다.
		if (!(await this.editor.save.flush())) return false;
		if (await this.refreshThumbnail()) await this.editor.save.flush();
		return true;
	}

	/** 대표 그림을 새로 그립니다. 없어도 되는 그림이라 오래 걸리면 기다리지 않습니다. */
	private async refreshThumbnail(): Promise<boolean> {
		try {
			return await Promise.race([
				this.updateThumbnailFromTimeline(),
				new Promise<boolean>((resolve) => {
					setTimeout(resolve, THUMBNAIL_LIMIT_MS, false);
				}),
			]);
		} catch (error) {
			console.error("Failed to generate project thumbnail:", error);
			return false;
		}
	}

	getFilteredAndSortedProjects({
		searchQuery,
		sortOption,
	}: {
		searchQuery: string;
		sortOption: TProjectSortOption;
	}): TProjectMetadata[] {
		const filteredProjects = this.savedProjects.filter((project) =>
			project.name.toLowerCase().includes(searchQuery.toLowerCase()),
		);

		const [key, order] = sortOption.split("-") as [
			TProjectSortKey,
			"asc" | "desc",
		];

		const sortedProjects = [...filteredProjects].sort((a, b) => {
			const aValue = a[key];
			const bValue = b[key];

			if (order === "asc") {
				if (aValue < bValue) return -1;
				if (aValue > bValue) return 1;
				return 0;
			}
			if (aValue > bValue) return -1;
			if (aValue < bValue) return 1;
			return 0;
		});

		return sortedProjects;
	}

	isInvalidProjectId({ id }: { id: string }): boolean {
		return this.invalidProjectIds.has(id);
	}

	markProjectIdAsInvalid({ id }: { id: string }): void {
		this.invalidProjectIds.add(id);
		this.notify();
	}

	clearInvalidProjectIds(): void {
		this.invalidProjectIds.clear();
		this.notify();
	}

	getActive(): TProject {
		if (!this.active) {
			throw new Error("No active project");
		}
		return this.active;
	}

	/**
	 * for agents:
	 * in most cases, the project is guaranteed to be active, in which getActive() should be used instead.
	 * for very rare cases, this function may be used.
	 */
	getActiveOrNull(): TProject | null {
		return this.active;
	}

	getTimelineViewState(): TTimelineViewState {
		return this.active?.timelineViewState ?? DEFAULTS.timeline.viewState;
	}

	setTimelineViewState({ viewState }: { viewState: TTimelineViewState }): void {
		if (!this.active) return;
		this.active = {
			...this.active,
			timelineViewState: viewState ?? undefined,
		};
		this.editor.save.markDirty();
		this.notify();
	}

	getSavedProjects(): TProjectMetadata[] {
		return this.savedProjects;
	}

	getIsLoading(): boolean {
		return this.isLoading;
	}

	getIsInitialized(): boolean {
		return this.isInitialized;
	}

	getMigrationState(): MigrationState {
		return this.migrationState;
	}

	setActiveProject({ project }: { project: TProject }): void {
		this.active = project;
		this.notify();
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private async updateThumbnailFromTimeline(): Promise<boolean> {
		if (!this.active) return false;

		const projectId = this.active.metadata.id;
		const tracks = this.editor.scenes.getActiveScene().tracks;
		const mediaAssets = this.editor.media.getAssets();
		const duration = this.editor.timeline.getTotalDuration();
		const { canvasSize, background } = this.active.settings;

		const scene = buildScene({
			tracks,
			mediaAssets,
			duration: duration || 1,
			canvasSize,
			background,
		});

		const renderer = new CanvasRenderer({
			width: canvasSize.width,
			height: canvasSize.height,
			fps: this.active.settings.fps,
		});

		const tempCanvas = document.createElement("canvas");
		tempCanvas.width = canvasSize.width;
		tempCanvas.height = canvasSize.height;

		await renderer.renderToCanvas({
			node: scene,
			time: 0,
			targetCanvas: tempCanvas,
		});
		// 그리는 사이 다른 영상을 열었으면 그 영상에 넣지 않습니다.
		if (this.active?.metadata.id !== projectId) return false;

		const thumbnail = renderThumbnailDataUrl({
			...canvasSize,
			maxSize: THUMBNAIL_SIZE,
			draw: ({ context, width, height }) => {
				context.drawImage(tempCanvas, 0, 0, width, height);
			},
		});

		await this.updateThumbnail({ thumbnail });
		return true;
	}

	private updateMetadata(project: TProject): void {
		const index = this.savedProjects.findIndex(
			(p) => p.id === project.metadata.id,
		);

		if (index !== -1) {
			this.savedProjects = this.savedProjects.with(index, project.metadata);
		} else {
			this.savedProjects = [project.metadata, ...this.savedProjects];
		}

		this.notify();
	}

	private notify(): void {
		this.listeners.forEach((fn) => {
			fn();
		});
	}
}
