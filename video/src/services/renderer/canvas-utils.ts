export function createCanvasSurface({
	width,
	height,
}: {
	width: number;
	height: number;
}): {
	canvas: OffscreenCanvas;
	context: OffscreenCanvasRenderingContext2D;
} {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d");
	if (!context) {
		throw new Error("Failed to create 2D rendering context");
	}
	return { canvas, context };
}

let used: ReturnType<typeof createCanvasSurface>[] = [];
let spare: ReturnType<typeof createCanvasSurface>[] = [];

/** 한 장면을 그리기 시작할 때 부릅니다. 앞 장면에서 쓴 캔버스를 다시 쓰고, 그때도 쓰지 않은 것은 버립니다. */
export function startFrameCanvases(): void {
	spare = used;
	used = [];
}

/** 이번 장면을 다 그릴 때까지만 쓰는 빈 캔버스. 장면마다 화면 크기의 캔버스를 새로 만들지 않으려는 것입니다. */
export function createFrameSurface({ width, height }: { width: number; height: number }) {
	const index = spare.findIndex(({ canvas }) => canvas.width === width && canvas.height === height);
	const surface = index < 0 ? createCanvasSurface({ width, height }) : spare.splice(index, 1)[0];
	used.push(surface);
	surface.context.clearRect(0, 0, width, height);
	return surface;
}

export function toFrameCanvas(source: CanvasImageSource, width: number, height: number): OffscreenCanvas {
	const { canvas, context } = createFrameSurface({ width, height });
	context.drawImage(source, 0, 0, width, height);
	return canvas;
}
