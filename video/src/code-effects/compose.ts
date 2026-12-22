import { wasmCompositor } from "@/services/renderer/compositor/wasm-compositor";
import type { FrameDescriptor, FrameItemDescriptor, SceneDescriptor, TextureUploadDescriptor } from "@/services/renderer/compositor/types";
import { TICKS_PER_SECOND } from "@/wasm";
import { type EffectStep, runCode, runSteps, toCanvas, type CodeSource } from "./run";

export type CodeChain = {
	steps: EffectStep[];
	/** 초 단위 */
	time: number;
	duration: number;
	progress: number;
	width: number;
	height: number;
};

export function buildChain({ steps, time, duration, width, height }: { steps: EffectStep[]; time: number; duration: number; width: number; height: number }): CodeChain {
	return {
		steps,
		time: time / TICKS_PER_SECOND,
		duration: duration / TICKS_PER_SECOND,
		progress: duration > 0 ? Math.min(1, time / duration) : 0,
		width: Math.max(1, Math.min(4096, width)),
		height: Math.max(1, Math.min(4096, height)),
	};
}

let drawn = 0;

/** 코드가 그린 그림은 매번 새 그림이므로 이전 것을 다시 쓰지 않게 합니다. */
function imageTexture(id: string, image: CodeSource, width: number, height: number): TextureUploadDescriptor {
	return {
		kind: "rendered",
		id,
		contentHash: `code:${++drawn}`,
		width,
		height,
		draw: (ctx) => {
			ctx.drawImage(image, 0, 0, width, height);
			if (image instanceof ImageBitmap) image.close();
		},
	};
}

export async function codeTexture({ id, source, chain }: { id: string; source: CanvasImageSource; chain: CodeChain }): Promise<TextureUploadDescriptor> {
	const { width, height } = chain;
	return imageTexture(id, await runSteps({ ...chain, source: toCanvas(source, width, height) }), width, height);
}

/**
 * 화면 전체에 거는 코드 효과와 전환을 풀어 엔진이 아는 겹으로 바꿉니다.
 * 엔진 캔버스에 그리고 떠내는 일은 도중에 쉬지 않고 이어서 하므로 다른 그리기와 섞이지 않습니다.
 */
export async function composeCodeItems({ scene, textures }: { scene: SceneDescriptor; textures: TextureUploadDescriptor[] }): Promise<FrameDescriptor> {
	const { width, height } = scene;
	const uploaded = [...textures];
	const capture = (items: FrameItemDescriptor[], color: FrameDescriptor["clear"]["color"]): OffscreenCanvas => {
		wasmCompositor.ensureInitialized({ width, height });
		wasmCompositor.syncTextures(uploaded);
		wasmCompositor.render({ width, height, clear: { color }, items });
		return toCanvas(wasmCompositor.getCanvas(), width, height);
	};
	const layer = (textureId: string): FrameItemDescriptor => ({
		type: "layer",
		textureId,
		transform: { centerX: width / 2, centerY: height / 2, width, height, rotationDegrees: 0, flipX: false, flipY: false },
		opacity: 1,
		blendMode: "normal",
		effectPassGroups: [],
		mask: null,
	});

	let items: FrameItemDescriptor[] = [];
	for (const item of scene.items) {
		if (item.type === "codeEffect") {
			const image = await runSteps({ ...item.chain, source: capture(items, scene.clear.color) });
			const texture = imageTexture(item.id, image, width, height);
			uploaded.push(texture);
			textures.push(texture);
			items = [layer(item.id)];
		} else if (item.type === "codeTransition") {
			const [from, to] = [item.from, item.to].map((side) => (side.length > 0 ? capture(side, [0, 0, 0, 0]) : null));
			const image = await runCode(item.code, item.params, {
				width,
				height,
				time: item.progress * item.duration,
				progress: item.progress,
				duration: item.duration,
				from,
				to,
			});
			if (!image) {
				// 코드에 문제가 있으면 가운데에서 그냥 바뀝니다.
				items.push(...(item.progress < 0.5 && item.from.length > 0 ? item.from : item.to));
				continue;
			}
			const texture = imageTexture(item.id, image, width, height);
			uploaded.push(texture);
			textures.push(texture);
			items.push(layer(item.id));
		} else {
			items.push(item);
		}
	}
	return { ...scene, items };
}
