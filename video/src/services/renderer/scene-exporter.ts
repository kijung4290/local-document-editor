import {
	Output,
	Mp4OutputFormat,
	WebMOutputFormat,
	BufferTarget,
	VideoSample,
	VideoSampleSource,
	AudioBufferSource,
	canEncodeVideo,
	QUALITY_LOW,
	QUALITY_MEDIUM,
	QUALITY_HIGH,
	QUALITY_VERY_HIGH,
} from "mediabunny";
import type { FrameRate } from "opencut-wasm";
import { mediaTimeToSeconds } from "opencut-wasm";
import { TICKS_PER_SECOND } from "@/wasm";
import { frameRateToFloat } from "@/fps/utils";
import type { RootNode } from "./nodes/root-node";
import type { ExportFormat, ExportQuality } from "@/export";
import { CanvasRenderer } from "./canvas-renderer";

const qualityMap = {
	low: QUALITY_LOW,
	medium: QUALITY_MEDIUM,
	high: QUALITY_HIGH,
	very_high: QUALITY_VERY_HIGH,
};

/** 한 장면이 이만큼 걸리면 그래픽 장치나 디코더가 멈춘 것으로 봅니다. */
const STEP_LIMIT_MS = 60_000;

/** 한 프레임보다 짧은 영상도 한 장면은 저장합니다. */
export function getExportFrames({ duration, fps }: { duration: number; fps: FrameRate }): { count: number; ticksPerFrame: number } {
	const ticksPerFrame = Math.round((TICKS_PER_SECOND * fps.denominator) / fps.numerator);
	return { count: Math.max(1, Math.floor(duration / ticksPerFrame)), ticksPerFrame };
}

/** 도중에 끊을 수 없는 일이라도 취소하면 더 기다리지 않습니다. */
export async function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
	let stop = () => {};
	const aborted = new Promise<never>((_, reject) => {
		stop = () => reject(signal.reason);
		signal.addEventListener("abort", stop);
	});
	try {
		if (signal.aborted) stop();
		return await Promise.race([work, aborted]);
	} finally {
		signal.removeEventListener("abort", stop);
	}
}

/** 장면을 차례로 그려 영상 파일로 만듭니다. 취소하거나 실패하면 오류를 던집니다. */
export async function exportScene({
	rootNode,
	width,
	height,
	fps,
	format,
	quality,
	audioBuffer,
	signal,
	onProgress,
}: {
	rootNode: RootNode;
	width: number;
	height: number;
	fps: FrameRate;
	format: ExportFormat;
	quality: ExportQuality;
	audioBuffer?: AudioBuffer;
	signal: AbortSignal;
	onProgress: (progress: number) => void;
}): Promise<ArrayBuffer> {
	const codec = format === "webm" ? "vp9" : "avc";
	const bitrate = qualityMap[quality];
	if (!(await canEncodeVideo(codec, { width, height, bitrate }))) {
		throw new Error(`이 컴퓨터에서는 ${width}×${height} 크기를 ${format === "webm" ? "WebM" : "MP4"}으로 저장할 수 없습니다. 화면 크기를 줄이거나 다른 형식을 고르세요.`);
	}

	const renderer = new CanvasRenderer({ width, height, fps, strict: true });
	const frameRate = frameRateToFloat(fps);
	const { count, ticksPerFrame } = getExportFrames({ duration: rootNode.duration, fps });

	const target = new BufferTarget();
	const output = new Output({
		format: format === "webm" ? new WebMOutputFormat() : new Mp4OutputFormat(),
		target,
	});
	const videoSource = new VideoSampleSource({ codec, bitrate });
	output.addVideoTrack(videoSource, { frameRate });

	let audioSource: AudioBufferSource | null = null;
	if (audioBuffer) {
		let audioCodec: "aac" | "opus" = format === "webm" ? "opus" : "aac";

		if (audioCodec === "aac" && typeof AudioEncoder !== "undefined") {
			const { supported } = await AudioEncoder.isConfigSupported({
				codec: "mp4a.40.2",
				sampleRate: audioBuffer.sampleRate,
				numberOfChannels: audioBuffer.numberOfChannels,
				bitrate: 192000,
			});
			if (!supported) audioCodec = "opus";
		}

		audioSource = new AudioBufferSource({ codec: audioCodec, bitrate });
		output.addAudioTrack(audioSource);
	}

	const addFrame = async (index: number): Promise<void> => {
		const time = index * ticksPerFrame;
		let sample: VideoSample | undefined;
		try {
			await renderer.render({
				node: rootNode,
				time,
				read: (canvas) => {
					sample = new VideoSample(canvas, { timestamp: mediaTimeToSeconds({ time }), duration: 1 / frameRate });
				},
			});
			if (sample) await videoSource.add(sample);
		} finally {
			sample?.close();
		}
	};

	// 한 장면이 끝나지 않으면 끝없이 기다리지 않고 알립니다.
	const stuck = new AbortController();
	const stopped = AbortSignal.any([signal, stuck.signal]);
	const limited = async (work: Promise<void>) => {
		const timer = setTimeout(() => stuck.abort(new Error("그래픽 장치가 응답하지 않아 멈췄습니다. 앱을 다시 열고 내보내세요.")), STEP_LIMIT_MS);
		await untilAborted(work, stopped).finally(() => clearTimeout(timer));
	};

	try {
		await output.start();

		if (audioSource && audioBuffer) {
			await untilAborted(audioSource.add(audioBuffer), signal);
			audioSource.close();
		}

		for (let index = 0; index < count; index++) {
			await limited(addFrame(index));
			onProgress(index / count);
		}

		videoSource.close();
		await limited(output.finalize());
		onProgress(1);
	} catch (error) {
		// 실패하거나 취소해도 인코더가 남지 않게 합니다.
		void output.cancel().catch(() => {});
		throw error;
	}

	if (!target.buffer) throw new Error("영상 파일을 만들지 못했습니다.");
	return target.buffer;
}
