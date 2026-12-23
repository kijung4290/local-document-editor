"use client";

import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from "mediabunny";
import {
	buildSourceWaveformSummary,
	createWaveformSummaryBuilder,
	type SourceWaveformSummary,
} from "@/media/waveform-summary";

interface GetSourceWaveformSummaryArgs {
	sourceKey: string;
	audioBuffer?: AudioBuffer;
	sourceFile?: File;
	audioUrl?: string;
}

export class WaveformCache {
	private summaries = new Map<string, Promise<SourceWaveformSummary>>();
	private queue: Promise<unknown> = Promise.resolve();

	getSourceSummary({
		sourceKey,
		audioBuffer,
		sourceFile,
		audioUrl,
	}: GetSourceWaveformSummaryArgs): Promise<SourceWaveformSummary> {
		const existing = this.summaries.get(sourceKey);
		if (existing) {
			return existing;
		}

		// 영상을 열 때 모든 파일을 한꺼번에 풀지 않도록 하나씩 합니다.
		const promise = this.queue.then(() => {
			// 기다리는 사이 영상을 닫았거나 파일을 뺐으면 풀지 않습니다.
			if (this.summaries.get(sourceKey) !== promise) {
				throw new Error("Waveform request was cleared");
			}
			return this.buildSummary({
				sourceKey,
				audioBuffer,
				sourceFile,
				audioUrl,
			});
		});
		this.summaries.set(sourceKey, promise);
		this.queue = promise.catch(() => {
			if (this.summaries.get(sourceKey) === promise) {
				this.summaries.delete(sourceKey);
			}
		});
		return promise;
	}

	clearSource({ sourceKey }: { sourceKey: string }): void {
		this.summaries.delete(sourceKey);
	}

	clearAll(): void {
		this.summaries.clear();
	}

	private async buildSummary({
		sourceKey,
		audioBuffer,
		sourceFile,
		audioUrl,
	}: GetSourceWaveformSummaryArgs): Promise<SourceWaveformSummary> {
		if (audioBuffer) {
			return buildSourceWaveformSummary({ sourceKey, buffer: audioBuffer });
		}

		let blob: Blob | null = sourceFile ?? null;
		if (!blob && audioUrl) {
			const response = await fetch(audioUrl);
			if (!response.ok) {
				throw new Error(`Failed to fetch waveform source: ${response.status}`);
			}
			blob = await response.blob();
		}

		if (!blob) {
			throw new Error(`No waveform source available for ${sourceKey}`);
		}

		// 파일을 통째로 올리지 않고 조금씩 풀면서 높이만 남깁니다.
		const input = new Input({
			source: new BlobSource(blob),
			formats: ALL_FORMATS,
		});
		try {
			const audioTrack = await input.getPrimaryAudioTrack();
			if (!audioTrack) {
				throw new Error(`No audio track in ${sourceKey}`);
			}
			const builder = createWaveformSummaryBuilder({ sourceKey });
			const sink = new AudioBufferSink(audioTrack);
			for await (const { buffer, timestamp } of sink.buffers(0)) {
				builder.add({ buffer, timestamp });
			}
			return builder.finish();
		} finally {
			input.dispose();
		}
	}
}

export const waveformCache = new WaveformCache();
