import { useEffect, useRef, useState } from "react";
import { resolveOpacityAtTime } from "@/animation/values";
import { getGraphicDefinition, resolveGraphicParams } from "@/graphics";
import { DEFAULT_GRAPHIC_SOURCE_SIZE } from "@/graphics/types";
import { buildTransformFromParams, readOpacityFromParams } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";
import { createCanvasSurface } from "@/services/renderer/canvas-utils";
import { loadStickerSource } from "@/services/renderer/nodes/sticker-node";
import { buildTextBackgroundFromElement, measureTextElement } from "@/text/measure-element";
import { ensureFonts } from "@/text/fonts";
import { drawMeasuredTextLayout } from "@/text/primitives";
import type { TextElement, TimelineElement } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { type Template, templateLength } from "./template";

const WIDTH = 320;
/** 마우스를 올리지 않았을 때 보여 줄 시각(초). 나타나는 움직임이 끝난 뒤입니다. */
const STILL = 1.6;

type Layer = { element: TimelineElement; source: CanvasImageSource | null; width: number; height: number };

/** 스티커와 도형은 움직이는 동안 바뀌지 않으므로 처음에 한 번만 준비합니다. */
function loadLayers({ items }: Template): Promise<Layer[]> {
	const side = DEFAULT_GRAPHIC_SOURCE_SIZE;
	return Promise.all(
		[...items]
			.sort((a, b) => b.track - a.track)
			.map(async ({ element }) => {
				const layer: Layer = { element: { ...element, id: "" } as TimelineElement, source: null, width: side, height: side };
				if (element.type === "sticker") return { ...layer, ...(await loadStickerSource({ stickerId: element.stickerId }).catch(() => null)) };
				if (element.type !== "graphic") return layer;
				const { canvas, context } = createCanvasSurface({ width: side, height: side });
				const definition = getGraphicDefinition({ definitionId: element.definitionId });
				definition.render({ ctx: context, params: resolveGraphicParams({ definition, params: element.params }), width: side, height: side });
				return { ...layer, source: canvas };
			}),
	);
}

/** 효과 조각은 빼고, 글자와 도형을 실제와 같은 코드로 그립니다. */
function draw(ctx: CanvasRenderingContext2D, { canvas }: Template, layers: Layer[], time: number): void {
	const ratio = ctx.canvas.width / canvas.width;
	ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	for (const { element, source, width, height } of layers) {
		const localTime = time - element.startTime;
		if (localTime < 0 || localTime >= element.duration || element.type === "effect") continue;
		const { animations, params } = element;
		const { position, scaleX, scaleY, rotate } = resolveTransformAtTime({ baseTransform: buildTransformFromParams({ params }), animations, localTime });
		ctx.save();
		ctx.globalAlpha = resolveOpacityAtTime({ baseOpacity: readOpacityFromParams({ params }), animations, localTime });
		ctx.translate(canvas.width / 2 + position.x, canvas.height / 2 + position.y);
		ctx.rotate((rotate * Math.PI) / 180);
		ctx.scale(scaleX, scaleY);
		if (element.type === "text") {
			const layout = measureTextElement({ element: element as TextElement, canvasHeight: canvas.height, localTime, ctx });
			drawMeasuredTextLayout({ ctx, layout, textColor: String(params.color), background: layout.resolvedBackground, backgroundColor: buildTextBackgroundFromElement({ element: element as TextElement }).color, textBaseline: "middle" });
		} else if (source) {
			const fit = Math.min(canvas.width / width, canvas.height / height);
			ctx.drawImage(source, (-width * fit) / 2, (-height * fit) / 2, width * fit, height * fit);
		}
		ctx.restore();
	}
}

export function TemplateThumb({ template }: { template: Template }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [playing, setPlaying] = useState(false);
	useEffect(() => {
		let stopped = false;
		const started = performance.now();
		const length = templateLength(template);
		const loop = async () => {
			const ctx = canvasRef.current?.getContext("2d");
			if (!ctx) return;
			await ensureFonts(template.items.flatMap(({ element }) => (element.type === "text" ? [String(element.params.fontFamily)] : [])));
			const layers = await loadLayers(template);
			do {
				const seconds = (performance.now() - started) / 1000;
				draw(ctx, template, layers, playing ? (seconds * TICKS_PER_SECOND) % length : Math.min(STILL * TICKS_PER_SECOND, length / 2));
				if (playing) await new Promise(requestAnimationFrame);
			} while (playing && !stopped);
		};
		loop().catch((error) => console.error("템플릿 그림을 그리지 못했습니다.", error));
		return () => {
			stopped = true;
		};
	}, [template, playing]);
	return (
		<div className="flex size-full items-center justify-center bg-neutral-600" onMouseEnter={() => setPlaying(true)} onMouseLeave={() => setPlaying(false)}>
			<canvas ref={canvasRef} width={WIDTH} height={Math.round((WIDTH * template.canvas.height) / template.canvas.width)} className="max-h-full max-w-full" />
		</div>
	);
}
