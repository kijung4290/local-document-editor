import type { FrameRate } from "opencut-wasm";
import type { AnyBaseNode } from "./nodes/base-node";
import { buildFrameDescriptor } from "./compositor/frame-descriptor";
import { composeCodeItems } from "@/code-effects/compose";
import { startFrameCanvases } from "./canvas-utils";
import { wasmCompositor } from "./compositor/wasm-compositor";
import { resolveRenderTree } from "./resolve";
import { videoCache } from "@/services/video-cache/service";
import {
	measureSpanAsync,
	measureSpanSync,
	onRenderPerfFrameComplete,
} from "@/diagnostics/render-perf";

export type CanvasRendererParams = {
	width: number;
	height: number;
	fps: FrameRate;
	/** 그림이 파일로 남으면 true. 효과가 하나라도 실패하면 빼고 그리지 않고 오류를 냅니다. */
	strict?: boolean;
};

let lastTurn: Promise<unknown> = Promise.resolve();

/** 엔진 캔버스와 영상 읽는 자리는 앱에 하나뿐입니다. 미리보기, 장면 저장, 내보내기가 한 장면씩 차례로 씁니다. */
function takeTurn<T>(run: () => Promise<T>): Promise<T> {
	const turn = lastTurn.then(run);
	lastTurn = turn.catch(() => {});
	return turn;
}

export class CanvasRenderer {
	width: number;
	height: number;
	fps: FrameRate;
	readonly strict: boolean;

	constructor({ width, height, fps, strict = false }: CanvasRendererParams) {
		this.strict = strict;
		this.width = width;
		this.height = height;
		this.fps = fps;
	}

	/** 한 장면을 그립니다. 다음 차례가 엔진 캔버스를 덮어쓰기 전에 `read`에서 바로 떠내야 합니다. */
	render({ node, time, read }: { node: AnyBaseNode; time: number; read: (canvas: HTMLCanvasElement) => void }): Promise<void> {
		return takeTurn(async () => {
			videoCache.startFrame();
			startFrameCanvases();
			await this.draw({ node, time });
			read(wasmCompositor.getCanvas());
		});
	}

	private async draw({ node, time }: { node: AnyBaseNode; time: number }) {
		await measureSpanAsync({
			name: "resolve",
			fn: () => resolveRenderTree({ node, renderer: this, time }),
		});
		const { frame, textures } = await measureSpanAsync({
			name: "buildFrame",
			fn: () => buildFrameDescriptor({ node, renderer: this }),
		});
		wasmCompositor.ensureInitialized({
			width: this.width,
			height: this.height,
		});
		const finalFrame = await composeCodeItems({ scene: frame, textures, strict: this.strict });
		measureSpanSync({
			name: "syncTextures",
			fn: () => wasmCompositor.syncTextures(textures),
		});
		measureSpanSync({
			name: "renderFrame",
			fn: () => wasmCompositor.render(finalFrame),
		});
	}

	async renderToCanvas({
		node,
		time,
		targetCanvas,
	}: {
		node: AnyBaseNode;
		time: number;
		targetCanvas: HTMLCanvasElement;
	}) {
		const ctx = targetCanvas.getContext("2d");
		if (!ctx) {
			throw new Error("Failed to get target canvas context");
		}

		await this.render({
			node,
			time,
			read: (canvas) =>
				measureSpanSync({
					name: "drawImage",
					fn: () =>
						ctx.drawImage(canvas, 0, 0, targetCanvas.width, targetCanvas.height),
				}),
		});
		onRenderPerfFrameComplete();
	}
}
