import type { ParamValues } from "@/params";
import { toFrameCanvas } from "@/services/renderer/canvas-utils";
import { gpuRenderer } from "@/services/renderer/gpu-renderer";
import type { EffectPass } from "@/effects/types";
import { hasArea } from "./area";
import { GlslRunner, type GlslStep } from "./glsl";
import type { ParsedCode } from "./parse";
import { runScript } from "./script";
import { getCode, reportCodeError } from "./store";

export type CodeFrame = {
	width: number;
	height: number;
	/** 효과가 시작된 뒤 흐른 초 */
	time: number;
	/** 0에서 1까지 */
	progress: number;
	/** 전체 길이(초) */
	duration: number;
	from: OffscreenCanvas | null;
	to: OffscreenCanvas | null;
};

export type EffectStep = { kind: "gpu"; passes: EffectPass[] } | { kind: "code"; type: string; params: ParamValues };

const screenGlsl = new GlslRunner();

const withDefaults = (parsed: ParsedCode, params: ParamValues): ParamValues => ({ ...Object.fromEntries(parsed.params.map((param) => [param.key, param.default])), ...params });

/** 그린 그림은 다음 효과가 덮어쓰기 전에 `paint`에서 바로 옮겨 그려야 합니다. */
export async function runSource({ code, parsed, params, frame, glsl, paint }: { code: string; parsed: ParsedCode; params: ParamValues; frame: CodeFrame; glsl: GlslRunner; paint: (image: CanvasImageSource) => void }): Promise<void> {
	const values = withDefaults(parsed, params);
	if (parsed.language === "glsl") {
		glsl.run([{ code, parsed, params: values }], frame, paint);
		return;
	}
	const image = await runScript({ code, params: values, frame });
	paint(image);
	image.close();
}

/**
 * 지워진 효과이거나 실패하면 null 을 돌려주고 이유를 남깁니다. 미리보기가 멈추지 않게 하려는 것입니다.
 * 파일로 남는 그림(strict)은 다릅니다. 모자이크가 빠진 채 저장되면 안 되므로 실패하면 멈춥니다.
 */
export async function runCode(type: string, params: ParamValues, frame: CodeFrame, strict: boolean): Promise<OffscreenCanvas | null> {
	const entry = getCode(type);
	if (!entry?.parsed) return null;
	try {
		let result: OffscreenCanvas | null = null;
		await runSource({
			code: entry.code,
			parsed: entry.parsed,
			params,
			frame,
			glsl: screenGlsl,
			paint: (image) => {
				result = toFrameCanvas(image, frame.width, frame.height);
			},
		});
		reportCodeError(type, null);
		return result;
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		reportCodeError(type, reason);
		if (strict) throw new Error(`「${entry.parsed.name}」 효과를 그리지 못해 멈췄습니다. 이유: ${reason}`);
		return null;
	}
}

/** 맨 앞부터 이어진 GLSL 효과를 GPU 안에서 한 번에 그립니다. 하나라도 실패하면 null 이고, 하나씩 그리며 어느 것인지 찾습니다. */
function runGlslChain(steps: EffectStep[], frame: CodeFrame): { image: OffscreenCanvas; count: number } | null {
	const chain: (GlslStep & { type: string })[] = [];
	for (const step of steps) {
		const entry = step.kind === "code" ? getCode(step.type) : undefined;
		if (step.kind !== "code" || entry?.parsed?.language !== "glsl") break;
		chain.push({ type: step.type, code: entry.code, parsed: entry.parsed, params: withDefaults(entry.parsed, step.params) });
	}
	if (chain.length < 2) return null;
	try {
		let image: OffscreenCanvas | null = null;
		screenGlsl.run(chain, frame, (canvas) => {
			image = toFrameCanvas(canvas, frame.width, frame.height);
		});
		for (const { type } of chain) reportCodeError(type, null);
		return image && { image, count: chain.length };
	} catch {
		return null;
	}
}

/** 모자이크를 그리지 못하면 가려야 할 것이 드러납니다. 그 자리를 까맣게 덮어 알아챌 수 있게 합니다. */
function coverArea(source: OffscreenCanvas, type: string, params: ParamValues, { width, height }: { width: number; height: number }): OffscreenCanvas | null {
	const parsed = getCode(type)?.parsed;
	if (!parsed || !hasArea(type)) return null;
	const { areaX, areaY, areaW, areaH } = withDefaults(parsed, params);
	const canvas = toFrameCanvas(source, width, height);
	const box = [Number(areaX) - Number(areaW) / 2, Number(areaY) - Number(areaH) / 2, Number(areaW), Number(areaH)];
	const context = canvas.getContext("2d");
	if (context) context.fillStyle = "#000000";
	context?.fillRect((box[0] / 100) * width, (box[1] / 100) * height, (box[2] / 100) * width, (box[3] / 100) * height);
	return canvas;
}

/** 클립 하나에 걸린 효과를 적힌 차례대로 입힙니다. */
export async function runSteps({
	steps,
	source,
	strict,
	...size
}: { steps: EffectStep[]; source: OffscreenCanvas; strict: boolean } & Omit<CodeFrame, "from" | "to">): Promise<OffscreenCanvas> {
	let current = source;
	for (let index = 0; index < steps.length; index++) {
		const frame: CodeFrame = { ...size, from: current, to: null };
		const chained = runGlslChain(steps.slice(index), frame);
		if (chained) {
			current = chained.image;
			index += chained.count - 1;
			continue;
		}
		const step = steps[index];
		current =
			step.kind === "gpu"
				? gpuRenderer.applyEffect({ source: current, width: size.width, height: size.height, passes: step.passes })
				: ((await runCode(step.type, step.params, frame, strict)) ?? coverArea(current, step.type, step.params, size) ?? current);
	}
	return current;
}
