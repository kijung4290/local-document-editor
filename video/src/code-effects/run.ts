import type { ParamValues } from "@/params";
import { gpuRenderer } from "@/services/renderer/gpu-renderer";
import type { EffectPass } from "@/effects/types";
import { runGlsl } from "./glsl";
import type { ParsedCode } from "./parse";
import { runScript } from "./script";
import { getCode, reportCodeError } from "./store";

export type CodeSource = OffscreenCanvas | ImageBitmap;

export type CodeFrame = {
	width: number;
	height: number;
	/** 효과가 시작된 뒤 흐른 초 */
	time: number;
	/** 0에서 1까지 */
	progress: number;
	/** 전체 길이(초) */
	duration: number;
	from: CodeSource | null;
	to: CodeSource | null;
};

export type EffectStep = { kind: "gpu"; passes: EffectPass[] } | { kind: "code"; type: string; params: ParamValues };

export async function runSource({ code, parsed, params, frame }: { code: string; parsed: ParsedCode; params: ParamValues; frame: CodeFrame }): Promise<ImageBitmap> {
	const values = { ...Object.fromEntries(parsed.params.map((param) => [param.key, param.default])), ...params };
	return parsed.language === "glsl" ? runGlsl({ code, parsed, params: values, frame }) : runScript({ code, params: values, frame });
}

/** 실패하면 null 을 돌려주고 이유를 남깁니다. 미리보기와 저장이 멈추지 않게 하려는 것입니다. */
export async function runCode(type: string, params: ParamValues, frame: CodeFrame): Promise<ImageBitmap | null> {
	const entry = getCode(type);
	if (!entry?.parsed) return null;
	try {
		const image = await runSource({ code: entry.code, parsed: entry.parsed, params, frame });
		reportCodeError(type, null);
		return image;
	} catch (error) {
		reportCodeError(type, error instanceof Error ? error.message : String(error));
		return null;
	}
}

export function toCanvas(source: CanvasImageSource, width: number, height: number): OffscreenCanvas {
	const canvas = new OffscreenCanvas(width, height);
	canvas.getContext("2d")?.drawImage(source, 0, 0, width, height);
	return canvas;
}

/** 클립 하나에 걸린 효과를 적힌 차례대로 입힙니다. */
export async function runSteps({
	steps,
	source,
	...frame
}: { steps: EffectStep[]; source: OffscreenCanvas } & Omit<CodeFrame, "from" | "to">): Promise<CodeSource> {
	let current: CodeSource = source;
	for (const step of steps) {
		// WebGL은 ImageBitmap을 뒤집어 읽지 못합니다. 그대로 넘기면 효과를 이어 걸 때마다 위아래가 뒤집힙니다.
		const from: OffscreenCanvas = current instanceof OffscreenCanvas ? current : toCanvas(current, frame.width, frame.height);
		const next: CodeSource | null =
			step.kind === "gpu"
				? gpuRenderer.applyEffect({ source: from, width: frame.width, height: frame.height, passes: step.passes })
				: await runCode(step.type, step.params, { ...frame, from, to: null });
		if (!next) continue;
		if (current instanceof ImageBitmap) current.close();
		current = next;
	}
	return current;
}
