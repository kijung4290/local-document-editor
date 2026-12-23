import { wasmCompositor } from "@/services/renderer/compositor/wasm-compositor";
import type { FrameDescriptor, FrameItemDescriptor, SceneDescriptor, TextureUploadDescriptor } from "@/services/renderer/compositor/types";
import { toFrameCanvas } from "@/services/renderer/canvas-utils";
import { TICKS_PER_SECOND } from "@/wasm";
import { type EffectStep, runCode, runSteps } from "./run";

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

/** 캔버스는 다음 장면에서 다시 쓰이므로, 매번 새 그림으로 봅니다. */
const imageTexture = (id: string, source: OffscreenCanvas, width: number, height: number): TextureUploadDescriptor => ({ kind: "external", id, source, version: ++drawn, width, height });

export async function codeTexture({ id, source, chain, strict }: { id: string; source: CanvasImageSource; chain: CodeChain; strict: boolean }): Promise<TextureUploadDescriptor> {
	const { width, height } = chain;
	const canvas = source instanceof OffscreenCanvas && source.width === width && source.height === height ? source : toFrameCanvas(source, width, height);
	return imageTexture(id, await runSteps({ ...chain, strict, source: canvas }), width, height);
}

/**
 * 화면 전체에 거는 코드 효과와 전환을 풀어 엔진이 아는 겹으로 바꿉니다.
 * 엔진 캔버스에 그리고 떠내는 일은 도중에 쉬지 않고 이어서 하므로 다른 그리기와 섞이지 않습니다.
 */
export async function composeCodeItems({ scene, textures, strict }: { scene: SceneDescriptor; textures: TextureUploadDescriptor[]; strict: boolean }): Promise<FrameDescriptor> {
	const { width, height } = scene;
	const uploaded = [...textures];
	const capture = (items: FrameItemDescriptor[], color: FrameDescriptor["clear"]["color"]): OffscreenCanvas => {
		wasmCompositor.ensureInitialized({ width, height });
		wasmCompositor.syncTextures(uploaded);
		wasmCompositor.render({ width, height, clear: { color }, items });
		return toFrameCanvas(wasmCompositor.getCanvas(), width, height);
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
			const image = await runSteps({ ...item.chain, strict, source: capture(items, scene.clear.color) });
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
			}, strict);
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
