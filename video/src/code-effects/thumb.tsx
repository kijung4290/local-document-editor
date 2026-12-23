import { useEffect, useRef, useState } from "react";
import type { ParamValues } from "@/params";
import { GlslRunner } from "./glsl";
import { runSource } from "./run";
import type { ParsedCode } from "./parse";

const WIDTH = 240;
const HEIGHT = 135;
const LENGTH = 3;

/** 미리보기와 캔버스를 나눠 써서, 견본이 움직여도 미리보기가 느려지지 않게 합니다. */
const thumbGlsl = new GlslRunner();

let scenes: Promise<[OffscreenCanvas, OffscreenCanvas]> | null = null;

/** 효과를 보여 줄 견본 그림 두 장. 둘째 장은 첫 장을 뒤집고 색을 바꾼 것입니다. */
function loadScenes() {
	scenes ??= (async () => {
		const image = new Image();
		image.src = "./effects/preview.jpg";
		await image.decode();
		const make = (second: boolean) => {
			const canvas = new OffscreenCanvas(WIDTH * 2, HEIGHT * 2);
			const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
			const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
			if (second) {
				ctx.filter = "hue-rotate(150deg) brightness(1.15)";
				ctx.translate(canvas.width, 0);
				ctx.scale(-1, 1);
			}
			ctx.drawImage(image, (canvas.width - image.width * scale) / 2, (canvas.height - image.height * scale) / 2, image.width * scale, image.height * scale);
			return canvas;
		};
		return [make(false), make(true)];
	})();
	return scenes;
}

export function CodeThumb({
	code,
	parsed,
	params = {},
	playing,
	onResult,
	className = "size-full object-cover",
}: {
	code: string;
	parsed: ParsedCode;
	params?: ParamValues;
	/** 지정하지 않으면 마우스를 올렸을 때만 움직입니다. */
	playing?: boolean;
	onResult?: (error: string | null) => void;
	className?: string;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [hovered, setHovered] = useState(false);
	const moving = playing ?? hovered;
	const latest = useRef({ params, onResult });
	latest.current = { params, onResult };
	const paramKey = JSON.stringify(params);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 멈춘 그림도 설정이 바뀌면 다시 그립니다.
	useEffect(() => {
		let stopped = false;
		const started = performance.now();
		const loop = async () => {
			const [first, second] = await loadScenes();
			while (!stopped) {
				const time = moving ? ((performance.now() - started) / 1000) % LENGTH : LENGTH * 0.4;
				// 전환은 앞뒤로 잠시 멈춰야 무엇이 바뀌는지 보입니다.
				const progress = parsed.kind === "transition" ? Math.min(1, Math.max(0, (time - 0.5) / 2)) : time / LENGTH;
				try {
					await runSource({
						code,
						parsed,
						params: latest.current.params,
						frame: { width: WIDTH * 2, height: HEIGHT * 2, time, progress, duration: LENGTH, from: first, to: parsed.kind === "transition" ? second : null },
						glsl: thumbGlsl,
						paint: (image) => {
							const canvas = canvasRef.current;
							const ctx = canvas?.getContext("2d");
							if (stopped || !canvas || !ctx) return;
							ctx.clearRect(0, 0, canvas.width, canvas.height);
							ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
							latest.current.onResult?.(null);
						},
					});
				} catch (error) {
					if (!stopped) latest.current.onResult?.(error instanceof Error ? error.message : String(error));
					return;
				}
				if (!moving) return;
				await new Promise(requestAnimationFrame);
			}
		};
		void loop();
		return () => {
			stopped = true;
		};
	}, [code, parsed, moving, moving ? "" : paramKey]);

	return (
		<canvas
			ref={canvasRef}
			width={WIDTH * 2}
			height={HEIGHT * 2}
			className={className}
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
		/>
	);
}
