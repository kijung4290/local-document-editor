import { toast } from "sonner";
import { getMediaTypeFromFile } from "@/media/media-utils";
import { formatStorageBytes } from "@/services/storage/quota";
import { storageService } from "@/services/storage/service";
import type { MediaAsset, MediaType } from "@/media/types";
import { readVideoFile } from "./mediabunny";
import type { VideoFileData } from "./mediabunny";
import { renderThumbnailDataUrl } from "./thumbnail";

export interface ProcessedMediaAsset extends Omit<MediaAsset, "id"> {}

const UNREADABLE_DESCRIPTIONS: Record<MediaType, string> = {
	image:
		"파일이 깨졌거나 이 앱에서 열 수 없는 그림입니다. 아이폰 HEIC 사진 같은 그림은 JPG나 PNG로 바꿔 다시 불러오세요.",
	video:
		"파일이 깨졌거나 이 앱에서 열 수 없는 형식입니다. 다른 재생기에서 열린다면 H.264 MP4로 바꿔 다시 불러오세요.",
	audio:
		"파일이 깨졌거나 이 앱에서 열 수 없는 형식입니다. MP3나 WAV로 바꿔 다시 불러오세요.",
};

const getUnsupportedVideoDescription = ({
	codec,
}: {
	codec: VideoFileData["codec"];
}): string =>
	codec === "hevc"
		? "이 PC에서는 HEVC(H.265) 영상을 열 수 없습니다. H.264 MP4로 바꿔 다시 불러오세요. 휴대폰은 카메라 설정에서 '높은 호환성'으로 찍으면 바로 쓸 수 있습니다."
		: `이 PC에서 열 수 없는 영상 형식${codec ? `(${codec.toUpperCase()})` : ""}입니다. H.264 MP4로 바꿔 다시 불러오세요.`;

const getStorageLimitDescription = ({
	fileSize,
	availableBytes,
}: {
	fileSize: number;
	availableBytes: number | null;
}): string => {
	const fileSizeLabel = formatStorageBytes({ bytes: fileSize });

	if (availableBytes === null) {
		return `파일 크기가 ${fileSizeLabel}입니다. 디스크를 비우고 다시 불러오세요.`;
	}

	return `파일 크기는 ${fileSizeLabel}인데 쓸 수 있는 공간은 ${formatStorageBytes({
		bytes: availableBytes,
	})}입니다. 디스크를 비우고 다시 불러오세요.`;
};

async function generateImageThumbnail({
	imageFile,
}: {
	imageFile: File;
}): Promise<{ thumbnailUrl: string; width: number; height: number }> {
	return new Promise((resolve, reject) => {
		const image = new window.Image();
		const objectUrl = URL.createObjectURL(imageFile);

		image.addEventListener("load", () => {
			try {
				const thumbnailUrl = renderThumbnailDataUrl({
					width: image.naturalWidth,
					height: image.naturalHeight,
					draw: ({ context, width, height }) => {
						context.drawImage(image, 0, 0, width, height);
					},
				});
				resolve({
					thumbnailUrl,
					width: image.naturalWidth,
					height: image.naturalHeight,
				});
			} catch (error) {
				reject(
					error instanceof Error ? error : new Error("Could not render image"),
				);
			} finally {
				URL.revokeObjectURL(objectUrl);
				image.remove();
			}
		});

		image.addEventListener("error", () => {
			URL.revokeObjectURL(objectUrl);
			image.remove();
			reject(new Error("Could not load image"));
		});

		image.src = objectUrl;
	});
}

export async function processMediaAssets({
	files,
	onProgress,
}: {
	files: FileList | File[];
	onProgress?: ({ progress }: { progress: number }) => void;
}): Promise<ProcessedMediaAsset[]> {
	const fileArray = Array.from(files);
	const processedAssets: ProcessedMediaAsset[] = [];

	const total = fileArray.length;
	let completed = 0;

	for (const file of fileArray) {
		const fileType = getMediaTypeFromFile({ file });

		if (!fileType) {
			toast.error(`쓸 수 없는 파일입니다: ${file.name}`);
			continue;
		}

		const storageCheck = await storageService.canStoreFile({
			size: file.size,
		});

		if (!storageCheck.canStore) {
			toast.error(`저장 공간이 모자랍니다: ${file.name}`, {
				description: getStorageLimitDescription({
					fileSize: file.size,
					availableBytes: storageCheck.availableBytes,
				}),
			});
			continue;
		}

		const url = URL.createObjectURL(file);
		let thumbnailUrl: string | undefined;
		let duration: number | undefined;
		let width: number | undefined;
		let height: number | undefined;
		let fps: number | undefined;
		let hasAudio: boolean | undefined;
		let unreadableDescription = UNREADABLE_DESCRIPTIONS[fileType];

		try {
			if (fileType === "image") {
				const result = await generateImageThumbnail({ imageFile: file });
				thumbnailUrl = result.thumbnailUrl;
				width = result.width;
				height = result.height;
			} else if (fileType === "video") {
				const videoData = await readVideoFile({ file });
				// 읽지 못하는 영상을 넣으면 그 조각 때문에 전체를 내보내지 못합니다.
				if (!videoData.canDecode) {
					unreadableDescription = getUnsupportedVideoDescription({
						codec: videoData.codec,
					});
					throw new Error("Unsupported video codec");
				}
				duration = videoData.duration;
				width = videoData.width;
				height = videoData.height;
				fps = Number.isFinite(videoData.fps)
					? Math.round(videoData.fps)
					: undefined;
				hasAudio = videoData.hasAudio;
				thumbnailUrl = videoData.thumbnailUrl ?? undefined;
			} else if (fileType === "audio") {
				duration = await getMediaDuration({ file });
			}

			processedAssets.push({
				name: file.name,
				type: fileType,
				file,
				url,
				thumbnailUrl,
				duration,
				width,
				height,
				fps,
				hasAudio,
			});

			await new Promise((resolve) => setTimeout(resolve, 0));

			completed += 1;
			if (onProgress) {
				const percent = Math.round((completed / total) * 100);
				onProgress({ progress: percent });
			}
		} catch (error) {
			console.error("Error processing file:", file.name, error);
			toast.error(`불러오지 못했습니다: ${file.name}`, {
				description: unreadableDescription,
			});
			URL.revokeObjectURL(url);
		}
	}

	return processedAssets;
}

const getMediaDuration = ({ file }: { file: File }): Promise<number> => {
	return new Promise((resolve, reject) => {
		const element = document.createElement(
			file.type.startsWith("video/") ? "video" : "audio",
		) as HTMLVideoElement;
		const objectUrl = URL.createObjectURL(file);

		element.addEventListener("loadedmetadata", () => {
			resolve(element.duration);
			URL.revokeObjectURL(objectUrl);
			element.remove();
		});

		element.addEventListener("error", () => {
			reject(new Error("Could not load media"));
			URL.revokeObjectURL(objectUrl);
			element.remove();
		});

		element.src = objectUrl;
		element.load();
	});
};
