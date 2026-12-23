import type { ParamValues } from "@/params";
import { fonts } from "@/text/bundled-fonts.json";
import type { CodeFrame } from "./run";

/** 한 장면을 그리는 데 이보다 오래 걸리면 무한 반복으로 보고 멈춥니다. */
const LIMIT_MS = 4000;

/*
 * 사용자가 적은 코드는 편집 화면이 아니라 따로 띄운 작업자 안에서만 실행합니다.
 * 저장된 영상과 앱 기능에는 닿지 못하고, 멈추지 않는 코드도 끊을 수 있습니다.
 */
const PRELUDE = `"use strict";
{
const __fonts = self.fonts, __FontFace = self.FontFace;
let __ready = Promise.resolve();
for (const name of ["fonts","FontFace","indexedDB","caches","fetch","XMLHttpRequest","WebSocket","EventSource","WebTransport","BroadcastChannel","importScripts","Worker"]) {
  try { Object.defineProperty(self, name, { value: undefined, configurable: false }); } catch {}
}
try { Object.defineProperty(navigator, "storage", { value: undefined }); } catch {}
const __post = self.postMessage.bind(self);
self.addEventListener("message", async (event) => {
  if (event.data.fonts) {
    __ready = Promise.allSettled(event.data.fonts.map(async ({ family, weight, data }) => __fonts.add(await new __FontFace(family, data, { weight }).load())));
    return;
  }
  const { id, frame, params, from, to } = event.data;
  try {
    await __ready;
    const canvas = new OffscreenCanvas(frame.width, frame.height);
    const ctx = canvas.getContext("2d");
    const random = (seed = 0) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
    const lerp = (a, b, t) => a + (b - a) * t;
    draw({ ctx, canvas, source: from, from, to, ...frame, params, random, ease, clamp, lerp });
    const image = canvas.transferToImageBitmap();
    __post({ id, image }, [image]);
  } catch (error) {
    const line = /<anonymous>|blob:[^)]*?:(\\d+):\\d+/.exec(String(error && error.stack))?.[1];
    __post({ id, error: (line ? (Number(line) - __offset) + "번째 줄: " : "") + (error && error.message || error) });
  } finally { from?.close(); to?.close(); }
});
}
`;

/** 작업자는 화면에 등록한 글꼴을 모르고 파일도 읽지 못합니다. 이름이 적힌 앱 글꼴만 골라 넘겨줍니다. 주소는 text/fonts.ts, globals.css와 같습니다. */
const APP_FONTS = [
	{ family: "Pretendard", files: [{ url: "./PretendardVariable.woff2", weight: "45 920" }] },
	...fonts.map(({ family, files }) => ({ family, files: files.map(({ file, weight }) => ({ url: `./fonts/${file.replace(/[[\]]/g, "-")}`, weight })) })),
];

type Pending = { resolve: (image: ImageBitmap) => void; reject: (error: Error) => void };

class ScriptRunner {
	private worker: Worker;
	private pending = new Map<number, Pending>();
	private next = 0;
	private running = 0;
	private failure: Error | null = null;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private sentFonts = new Set<string>();
	private fontsReady: Promise<unknown> = Promise.resolve();

	constructor(private code: string, private onDead: () => void) {
		const offset = PRELUDE.split("\n").length;
		const url = URL.createObjectURL(new Blob([PRELUDE, `const __offset=${offset};\n`, code], { type: "text/javascript" }));
		this.worker = new Worker(url);
		this.worker.onmessage = ({ data }: MessageEvent<{ id: number; image?: ImageBitmap; error?: string }>) => {
			const waiting = this.pending.get(data.id);
			if (!waiting) return data.image?.close();
			this.pending.delete(data.id);
			this.watch();
			if (data.image) waiting.resolve(data.image);
			else waiting.reject(new Error(data.error));
		};
		this.worker.onerror = (event) => {
			event.preventDefault();
			this.stop(new Error(`${event.lineno ? `${event.lineno - offset}번째 줄: ` : ""}${event.message}`));
		};
		// 작업자가 파일을 읽은 뒤에 주소를 거둡니다.
		setTimeout(() => URL.revokeObjectURL(url), 10_000);
	}

	get isIdle(): boolean {
		return this.running === 0;
	}

	stop(error: Error): void {
		this.failure = error;
		this.worker.terminate();
		for (const waiting of this.pending.values()) waiting.reject(error);
		this.pending.clear();
		this.watch();
		this.onDead();
	}

	/** 여러 장면이 밀려 있어도 한 장면에 걸린 시간만 잽니다. */
	private watch(): void {
		clearTimeout(this.timer);
		if (this.pending.size === 0) return;
		this.timer = setTimeout(() => this.stop(new Error("그리는 데 너무 오래 걸려 멈췄습니다. 끝나지 않는 반복문이 있는지 확인하세요.")), LIMIT_MS);
	}

	private sendFonts(params: ParamValues): Promise<unknown> {
		const text = [this.code, ...Object.values(params)].join("\n");
		const needed = APP_FONTS.filter(({ family }) => !this.sentFonts.has(family) && text.includes(family));
		if (needed.length === 0) return this.fontsReady;
		for (const { family } of needed) this.sentFonts.add(family);
		const files = needed.flatMap(({ family, files }) => files.map(async ({ url, weight }) => ({ family, weight, data: await (await fetch(url)).arrayBuffer() })));
		this.fontsReady = Promise.all([this.fontsReady, Promise.all(files)]).then(
			([, faces]) => this.worker.postMessage({ fonts: faces }, faces.map(({ data }) => data)),
			(error) => console.warn("글꼴을 읽지 못해 기본 글꼴로 그립니다.", error),
		);
		return this.fontsReady;
	}

	async run(params: ParamValues, frame: CodeFrame): Promise<ImageBitmap> {
		this.running++;
		try {
			await this.sendFonts(params);
			return await this.draw(params, frame);
		} finally {
			this.running--;
		}
	}

	private async draw(params: ParamValues, frame: CodeFrame): Promise<ImageBitmap> {
		const { from, to, ...rest } = frame;
		const images = await Promise.all([from, to].map((source) => (source ? createImageBitmap(source) : null)));
		// 글꼴과 그림을 준비하는 동안 작업자가 멈췄을 수 있습니다.
		if (this.failure) throw this.failure;
		return new Promise((resolve, reject) => {
			const id = ++this.next;
			this.pending.set(id, { resolve, reject });
			if (this.pending.size === 1) this.watch();
			this.worker.postMessage(
				{ id, frame: rest, params, from: images[0], to: images[1] },
				images.filter((image) => image !== null),
			);
		});
	}
}

/** 오래 쓰지 않은 것이 앞에 옵니다. */
const runners = new Map<string, ScriptRunner>();

export function runScript({ code, params, frame }: { code: string; params: ParamValues; frame: CodeFrame }): Promise<ImageBitmap> {
	let runner = runners.get(code);
	if (runner) {
		runners.delete(code);
	} else {
		// 내보내는 중인 효과가 멈추지 않도록 쉬고 있는 것만 치웁니다.
		if (runners.size >= 12) [...runners.values()].find(({ isIdle }) => isIdle)?.stop(new Error("다른 효과를 실행하느라 멈췄습니다."));
		runner = new ScriptRunner(code, () => runners.delete(code));
	}
	runners.set(code, runner);
	return runner.run(params, frame);
}
