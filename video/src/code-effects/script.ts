import type { ParamValues } from "@/params";
import type { CodeFrame } from "./run";

/** 한 장면을 그리는 데 이보다 오래 걸리면 무한 반복으로 보고 멈춥니다. */
const LIMIT_MS = 4000;

/*
 * 사용자가 적은 코드는 편집 화면이 아니라 따로 띄운 작업자 안에서만 실행합니다.
 * 저장된 영상과 앱 기능에는 닿지 못하고, 멈추지 않는 코드도 끊을 수 있습니다.
 */
const PRELUDE = `"use strict";
for (const name of ["indexedDB","caches","fetch","XMLHttpRequest","WebSocket","EventSource","WebTransport","BroadcastChannel","importScripts","Worker"]) {
  try { Object.defineProperty(self, name, { value: undefined, configurable: false }); } catch {}
}
try { Object.defineProperty(navigator, "storage", { value: undefined }); } catch {}
const __post = self.postMessage.bind(self);
self.addEventListener("message", (event) => {
  const { id, frame, params, from, to } = event.data;
  try {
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
`;

type Pending = { resolve: (image: ImageBitmap) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

class ScriptRunner {
	private worker: Worker;
	private pending = new Map<number, Pending>();
	private next = 0;

	constructor(code: string, private onDead: () => void) {
		const offset = PRELUDE.split("\n").length;
		const url = URL.createObjectURL(new Blob([PRELUDE, `const __offset=${offset};\n`, code], { type: "text/javascript" }));
		this.worker = new Worker(url);
		this.worker.onmessage = ({ data }: MessageEvent<{ id: number; image?: ImageBitmap; error?: string }>) => {
			const waiting = this.pending.get(data.id);
			if (!waiting) return data.image?.close();
			this.pending.delete(data.id);
			clearTimeout(waiting.timer);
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

	stop(error: Error): void {
		this.worker.terminate();
		for (const waiting of this.pending.values()) {
			clearTimeout(waiting.timer);
			waiting.reject(error);
		}
		this.pending.clear();
		this.onDead();
	}

	async run(params: ParamValues, frame: CodeFrame): Promise<ImageBitmap> {
		const { from, to, ...rest } = frame;
		const images = await Promise.all([from, to].map((source) => (source ? createImageBitmap(source) : null)));
		return new Promise((resolve, reject) => {
			const id = ++this.next;
			const timer = setTimeout(() => this.stop(new Error("그리는 데 너무 오래 걸려 멈췄습니다. 끝나지 않는 반복문이 있는지 확인하세요.")), LIMIT_MS);
			this.pending.set(id, { resolve, reject, timer });
			this.worker.postMessage(
				{ id, frame: rest, params, from: images[0], to: images[1] },
				images.filter((image) => image !== null),
			);
		});
	}
}

const runners = new Map<string, ScriptRunner>();

export function runScript({ code, params, frame }: { code: string; params: ParamValues; frame: CodeFrame }): Promise<ImageBitmap> {
	let runner = runners.get(code);
	if (!runner) {
		if (runners.size >= 12) {
			const [oldest] = runners.values();
			oldest.stop(new Error("다른 효과를 실행하느라 멈췄습니다."));
		}
		runner = new ScriptRunner(code, () => runners.delete(code));
		runners.set(code, runner);
	}
	return runner.run(params, frame);
}
