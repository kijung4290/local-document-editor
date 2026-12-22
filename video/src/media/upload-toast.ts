import { toast } from "sonner";

export interface MediaUploadToastResult {
	uploadedCount: number;
	assetNames?: string[];
}

function waitForNextPaint(): Promise<void> {
	return new Promise((resolve) => {
		requestAnimationFrame(() => {
			requestAnimationFrame(() => resolve());
		});
	});
}

export async function showMediaUploadToast<T extends MediaUploadToastResult>({
	filesCount,
	promise,
}: {
	filesCount: number;
	promise: Promise<T> | (() => Promise<T>);
}) {
	const run = typeof promise === "function" ? promise : () => promise;
	const toastPromise = toast.promise(async () => {
		await waitForNextPaint();
		return run();
	}, {
		loading: `파일 ${filesCount}개를 불러오는 중...`,
		success: ({ uploadedCount, assetNames }) => {
			if (uploadedCount === 1) {
				const assetName = assetNames?.[0];
				return assetName
					? `${assetName} 파일을 불러왔습니다`
					: "파일을 불러왔습니다";
			}

			if (uploadedCount > 1) {
				return `파일 ${uploadedCount}개를 불러왔습니다`;
			}

			return "불러온 파일이 없습니다";
		},
		error: "파일을 불러오지 못했습니다",
	});

	return toastPromise.unwrap();
}
