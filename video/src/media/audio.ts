import type {
	AudioElement,
	VideoElement,
	LibraryAudioElement,
	RetimeConfig,
	SceneTracks,
} from "@/timeline";
import { shouldMaintainPitch } from "@/retime/rate";
import type { MediaAsset } from "@/media/types";
import { applyAudioMasteringToBuffer } from "@/media/audio-mastering";
import type { AudioCapableElement } from "@/timeline/audio-state";
import {
	hasAnimatedVolume,
	isElementMuted,
	resolveEffectiveAudioGain,
} from "@/timeline/audio-state";
import { doesElementHaveEnabledAudio } from "@/timeline/audio-separation";
import { canElementHaveAudio, hasMediaId } from "@/timeline/element-utils";
import { canTrackHaveAudio } from "@/timeline";
import { mediaSupportsAudio } from "@/media/media-utils";
import { getSourceTimeAtClipTime, renderRetimedBuffer } from "@/retime";
import { Input, ALL_FORMATS, BlobSource, AudioBufferSink } from "mediabunny";
import { TICKS_PER_SECOND } from "@/wasm";
import {
	computeRmsBuckets,
	type SampleBucket,
} from "@/media/waveform-summary";

const MAX_AUDIO_CHANNELS = 2;
const EXPORT_SAMPLE_RATE = 44100;
const MAX_TIMESTAMP_DRIFT = 0.05;
const GAIN_BLOCK_SAMPLES = 64;

export function createAudioContext({
	sampleRate,
}: {
	sampleRate?: number;
} = {}): AudioContext {
	const AudioContextConstructor =
		window.AudioContext ||
		(window as typeof window & { webkitAudioContext?: typeof AudioContext })
			.webkitAudioContext;

	return new AudioContextConstructor(sampleRate ? { sampleRate } : undefined);
}

export interface DecodedAudio {
	samples: Float32Array;
	sampleRate: number;
}

export async function decodeAudioToFloat32({
	audioBlob,
	sampleRate,
}: {
	audioBlob: Blob;
	sampleRate?: number;
}): Promise<DecodedAudio> {
	const audioContext = createAudioContext({ sampleRate });
	let audioBuffer: AudioBuffer;
	try {
		audioBuffer = await audioContext.decodeAudioData(
			await audioBlob.arrayBuffer(),
		);
	} finally {
		void audioContext.close();
	}

	// mix down to mono
	const numChannels = audioBuffer.numberOfChannels;
	const length = audioBuffer.length;
	const samples = new Float32Array(length);

	for (let i = 0; i < length; i++) {
		let sum = 0;
		for (let channel = 0; channel < numChannels; channel++) {
			sum += audioBuffer.getChannelData(channel)[i];
		}
		samples[i] = sum / numChannels;
	}

	return { samples, sampleRate: audioBuffer.sampleRate };
}

export interface AudibleElementCandidate {
	element: AudioElement | VideoElement;
	mediaAsset: MediaAsset | null;
}

export function collectAudibleCandidates({
	tracks,
	mediaAssets,
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
}): AudibleElementCandidate[] {
	const allTracks = [...tracks.overlay, tracks.main, ...tracks.audio];
	const mediaMap = new Map(mediaAssets.map((a) => [a.id, a]));
	const candidates: AudibleElementCandidate[] = [];

	for (const track of allTracks) {
		if (canTrackHaveAudio(track) && track.muted) continue;

		for (const element of track.elements) {
			if (!canElementHaveAudio(element)) continue;
			if (element.duration <= 0) continue;

			const mediaAsset = hasMediaId(element)
				? (mediaMap.get(element.mediaId) ?? null)
				: null;
			if (!doesElementHaveEnabledAudio({ element, mediaAsset })) continue;

			candidates.push({ element, mediaAsset });
		}
	}

	return candidates;
}

export function timelineHasAudio({
	tracks,
	mediaAssets,
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
}): boolean {
	return collectAudibleCandidates({ tracks, mediaAssets }).some(
		({ element }) => !isElementMuted({ element }),
	);
}

/**
 * 파일에서 쓰는 구간의 소리만 풉니다. 긴 파일을 통째로 풀면 3분에 60MB씩 쌓입니다.
 * 돌려주는 buffer의 첫 표본은 파일의 startTime초 자리입니다.
 */
export async function decodeAudioRange({
	file,
	startTime,
	endTime,
	sampleRate,
}: {
	file: File;
	startTime: number;
	endTime: number;
	sampleRate: number;
}): Promise<{ buffer: AudioBuffer; startTime: number } | null> {
	// 풀기 시작한 직후의 소리는 온전하지 않아 1초 앞에서 시작합니다.
	// 정수 초에 맞추면 표본율을 바꿔도 파일 전체를 푼 것과 표본 자리가 같습니다.
	const from = Math.max(0, Math.floor(startTime) - 1);
	const to = Math.ceil(endTime) + 1;
	const input = new Input({
		source: new BlobSource(file),
		formats: ALL_FORMATS,
	});

	try {
		const audioTrack = await input.getPrimaryAudioTrack();
		if (!audioTrack) return null;

		let native: AudioBuffer | null = null;
		let offset = Number.NEGATIVE_INFINITY;
		const sink = new AudioBufferSink(audioTrack);
		for await (const { buffer, timestamp } of sink.buffers(from, to)) {
			native ??= new AudioBuffer({
				numberOfChannels: Math.min(MAX_AUDIO_CHANNELS, buffer.numberOfChannels),
				length: (to - from) * buffer.sampleRate,
				sampleRate: buffer.sampleRate,
			});

			// 시각은 반올림된 값이라 이어지는 소리는 그대로 붙이고, 소리가 끊긴 곳에서만 시각을 따릅니다.
			const position = Math.round((timestamp - from) * buffer.sampleRate);
			if (Math.abs(position - offset) > buffer.sampleRate * MAX_TIMESTAMP_DRIFT) {
				offset = position;
			}
			if (offset < native.length) {
				for (let channel = 0; channel < native.numberOfChannels; channel++) {
					native.copyToChannel(
						buffer
							.getChannelData(Math.min(channel, buffer.numberOfChannels - 1))
							.subarray(Math.max(0, -offset)),
						channel,
						Math.max(0, offset),
					);
				}
			}
			offset += buffer.length;
		}
		if (!native) return null;
		if (native.sampleRate === sampleRate) {
			return { buffer: native, startTime: from };
		}

		const offlineContext = new OfflineAudioContext(
			native.numberOfChannels,
			(to - from) * sampleRate,
			sampleRate,
		);
		const sourceNode = offlineContext.createBufferSource();
		sourceNode.buffer = native;
		sourceNode.connect(offlineContext.destination);
		sourceNode.start(0);
		return { buffer: await offlineContext.startRendering(), startTime: from };
	} catch (error) {
		console.warn("Failed to decode audio:", error);
		return null;
	} finally {
		input.dispose();
	}
}

/**
 * 소리 파일은 통째로 풉니다. MP3 같은 파일은 앞에 붙은 빈 소리를 브라우저가 걷어 내는데,
 * 구간만 풀면 그 빈 소리(약 25ms)만큼 늦어집니다.
 */
async function decodeAudioFile({
	file,
	context,
}: {
	file: File;
	context: BaseAudioContext;
}): Promise<{ buffer: AudioBuffer; startTime: number } | null> {
	try {
		const buffer = await context.decodeAudioData(await file.arrayBuffer());
		return { buffer, startTime: 0 };
	} catch (error) {
		console.warn("Failed to decode audio file:", error);
		return null;
	}
}

interface AudioMixSource {
	timelineElement: AudioCapableElement;
	file: File;
	isAudioFile: boolean;
	startTime: number;
	duration: number;
	trimStart: number;
	trimEnd: number;
	volume: number;
	retime?: RetimeConfig;
}

export interface AudioClipSource {
	timelineElement: AudioCapableElement;
	id: string;
	sourceKey: string;
	file: File;
	startTime: number;
	duration: number;
	trimStart: number;
	trimEnd: number;
	volume: number;
	muted: boolean;
	retime?: RetimeConfig;
}

async function fetchLibraryAudioSource({
	element,
	volume,
}: {
	element: LibraryAudioElement;
	volume: number;
}): Promise<AudioMixSource | null> {
	try {
		const response = await fetch(element.sourceUrl);
		if (!response.ok) {
			throw new Error(`Library audio fetch failed: ${response.status}`);
		}

		const blob = await response.blob();
		const file = new File([blob], `${element.name}.mp3`, {
			type: "audio/mpeg",
		});

		return {
			timelineElement: element,
			file,
			isAudioFile: true,
			startTime: element.startTime / TICKS_PER_SECOND,
			duration: element.duration / TICKS_PER_SECOND,
			trimStart: element.trimStart / TICKS_PER_SECOND,
			trimEnd: element.trimEnd / TICKS_PER_SECOND,
			volume,
			retime: element.retime,
		};
	} catch (error) {
		console.warn("Failed to fetch library audio:", error);
		return null;
	}
}

async function fetchLibraryAudioClip({
	element,
	muted,
	volume,
}: {
	element: LibraryAudioElement;
	muted: boolean;
	volume: number;
}): Promise<AudioClipSource | null> {
	try {
		const response = await fetch(element.sourceUrl);
		if (!response.ok) {
			throw new Error(`Library audio fetch failed: ${response.status}`);
		}

		const blob = await response.blob();
		const file = new File([blob], `${element.name}.mp3`, {
			type: "audio/mpeg",
		});

		return {
			timelineElement: element,
			id: element.id,
			sourceKey: element.id,
			file,
			startTime: element.startTime / TICKS_PER_SECOND,
			duration: element.duration / TICKS_PER_SECOND,
			trimStart: element.trimStart / TICKS_PER_SECOND,
			trimEnd: element.trimEnd / TICKS_PER_SECOND,
			volume,
			muted,
			retime: element.retime,
		};
	} catch (error) {
		console.warn("Failed to fetch library audio:", error);
		return null;
	}
}

function collectMediaAudioSource({
	element,
	mediaAsset,
	volume,
}: {
	element: AudioCapableElement;
	mediaAsset: MediaAsset;
	volume: number;
}): AudioMixSource {
	return {
		timelineElement: element,
		file: mediaAsset.file,
		isAudioFile: mediaAsset.type === "audio",
		startTime: element.startTime / TICKS_PER_SECOND,
		duration: element.duration / TICKS_PER_SECOND,
		trimStart: element.trimStart / TICKS_PER_SECOND,
		trimEnd: element.trimEnd / TICKS_PER_SECOND,
		volume,
		retime: element.retime,
	};
}

function collectMediaAudioClip({
	element,
	mediaAsset,
	muted,
	volume,
}: {
	element: AudioCapableElement;
	mediaAsset: MediaAsset;
	muted: boolean;
	volume: number;
}): AudioClipSource {
	return {
		timelineElement: element,
		id: element.id,
		sourceKey: mediaAsset.id,
		file: mediaAsset.file,
		startTime: element.startTime / TICKS_PER_SECOND,
		duration: element.duration / TICKS_PER_SECOND,
		trimStart: element.trimStart / TICKS_PER_SECOND,
		trimEnd: element.trimEnd / TICKS_PER_SECOND,
		volume,
		muted,
		retime: element.retime,
	};
}

export async function collectAudioMixSources({
	tracks,
	mediaAssets,
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
}): Promise<AudioMixSource[]> {
	const orderedTracks = [...tracks.overlay, tracks.main, ...tracks.audio];
	const audioMixSources: AudioMixSource[] = [];
	const mediaMap = new Map<string, MediaAsset>(
		mediaAssets.map((asset) => [asset.id, asset]),
	);
	const pendingLibrarySources: Array<Promise<AudioMixSource | null>> = [];

	for (const track of orderedTracks) {
		if (canTrackHaveAudio(track) && track.muted) continue;

		for (const element of track.elements) {
			if (!canElementHaveAudio(element)) continue;
			if (isElementMuted({ element })) continue;
			const mediaAsset = hasMediaId(element)
				? (mediaMap.get(element.mediaId) ?? null)
				: null;
			if (!doesElementHaveEnabledAudio({ element, mediaAsset })) continue;
			const volume = resolveEffectiveAudioGain({
				element,
				localTime: 0,
			});

			if (element.type === "audio") {
				if (element.sourceType === "upload") {
					const mediaAsset = mediaMap.get(element.mediaId);
					if (!mediaAsset) continue;

					audioMixSources.push(
						collectMediaAudioSource({ element, mediaAsset, volume }),
					);
				} else {
					pendingLibrarySources.push(
						fetchLibraryAudioSource({ element, volume }),
					);
				}
				continue;
			}

			if (element.type === "video") {
				if (mediaAsset && mediaSupportsAudio({ media: mediaAsset })) {
					audioMixSources.push(
						collectMediaAudioSource({ element, mediaAsset, volume }),
					);
				}
			}
		}
	}

	const resolvedLibrarySources = await Promise.all(pendingLibrarySources);
	for (const source of resolvedLibrarySources) {
		if (source) audioMixSources.push(source);
	}

	return audioMixSources;
}

export async function collectAudioClips({
	tracks,
	mediaAssets,
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
}): Promise<AudioClipSource[]> {
	const orderedTracks = [...tracks.overlay, tracks.main, ...tracks.audio];
	const clips: AudioClipSource[] = [];
	const mediaMap = new Map<string, MediaAsset>(
		mediaAssets.map((asset) => [asset.id, asset]),
	);
	const pendingLibraryClips: Array<Promise<AudioClipSource | null>> = [];

	for (const track of orderedTracks) {
		const isTrackMuted = canTrackHaveAudio(track) && track.muted;

		for (const element of track.elements) {
			if (!canElementHaveAudio(element)) continue;

			const mediaAsset = hasMediaId(element)
				? (mediaMap.get(element.mediaId) ?? null)
				: null;
			if (!doesElementHaveEnabledAudio({ element, mediaAsset })) continue;

			const muted = isTrackMuted || isElementMuted({ element });
			const volume = resolveEffectiveAudioGain({
				element,
				trackMuted: isTrackMuted,
				localTime: 0,
			});

			if (element.type === "audio") {
				if (element.sourceType === "upload") {
					const mediaAsset = mediaMap.get(element.mediaId);
					if (!mediaAsset) continue;

					clips.push(
						collectMediaAudioClip({
							element,
							mediaAsset,
							muted,
							volume,
						}),
					);
				} else {
					pendingLibraryClips.push(
						fetchLibraryAudioClip({ element, muted, volume }),
					);
				}
				continue;
			}

			if (element.type === "video") {
				if (mediaAsset && mediaSupportsAudio({ media: mediaAsset })) {
					clips.push(
						collectMediaAudioClip({
							element,
							mediaAsset,
							muted,
							volume,
						}),
					);
				}
			}
		}
	}

	const resolvedLibraryClips = await Promise.all(pendingLibraryClips);
	for (const clip of resolvedLibraryClips) {
		if (clip) clips.push(clip);
	}

	return clips;
}

/** 같은 파일에서 겹치거나 이어지는 구간을 쓰는 조각을 묶습니다. 묶음마다 한 번만 풀면 됩니다. */
function groupByUsedRange({ sources }: { sources: AudioMixSource[] }) {
	const groups: Array<{
		file: File;
		startTime: number;
		endTime: number;
		sources: AudioMixSource[];
	}> = [];

	for (const source of sources.toSorted((a, b) => a.trimStart - b.trimStart)) {
		const { file, isAudioFile, trimStart: startTime, duration, retime } = source;
		const endTime =
			startTime + getSourceTimeAtClipTime({ clipTime: duration, retime });
		const group = groups.find(
			(group) =>
				group.file === file &&
				(isAudioFile || startTime <= group.endTime + 1),
		);
		if (group) {
			group.endTime = Math.max(group.endTime, endTime);
			group.sources.push(source);
		} else {
			groups.push({ file, startTime, endTime, sources: [source] });
		}
	}

	return groups;
}

export async function createTimelineAudioBuffer({
	tracks,
	mediaAssets,
	duration,
	sampleRate = EXPORT_SAMPLE_RATE,
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
	duration: number;
	sampleRate?: number;
}): Promise<AudioBuffer | null> {
	const candidates = collectAudibleCandidates({ tracks, mediaAssets });
	let hasAudio = candidates.some(({ element }) => isElementMuted({ element }));
	const sources = await collectAudioMixSources({ tracks, mediaAssets });

	const outputChannels = 2;
	const durationSeconds = duration / TICKS_PER_SECOND;
	const outputLength = Math.ceil(durationSeconds * sampleRate);
	// 버퍼만 만들 때는 닫지 않아도 되는 오프라인 컨텍스트로 충분합니다.
	const context = new OfflineAudioContext(outputChannels, 1, sampleRate);
	const outputBuffer = context.createBuffer(
		outputChannels,
		outputLength,
		sampleRate,
	);

	// 한꺼번에 풀면 묶음 수만큼 메모리를 쓰므로 하나씩 풀어 섞고 버립니다.
	for (const { file, startTime, endTime, sources: group } of groupByUsedRange({
		sources,
	})) {
		const decoded = group[0].isAudioFile
			? await decodeAudioFile({ file, context })
			: await decodeAudioRange({ file, startTime, endTime, sampleRate });
		if (!decoded) continue;
		hasAudio = true;

		for (const element of group) {
			const trimStart = element.trimStart - decoded.startTime;
			const renderedBuffer = shouldMaintainPitch({
				rate: element.retime?.rate ?? 1,
				maintainPitch: element.retime?.maintainPitch,
			})
				? await renderRetimedBuffer({
						audioContext: context,
						sourceBuffer: decoded.buffer,
						trimStart,
						clipDuration: element.duration,
						retime: element.retime,
						maintainPitch: true,
					})
				: undefined;

			mixAudioChannels({
				element,
				buffer: renderedBuffer ?? decoded.buffer,
				trimStart: renderedBuffer ? 0 : trimStart,
				retime: renderedBuffer ? undefined : element.retime,
				outputBuffer,
				outputLength,
				sampleRate,
			});
		}
	}

	if (!hasAudio) return null;
	return await applyAudioMasteringToBuffer({ audioBuffer: outputBuffer });
}

function collectPeakRange({
	buffer,
	count,
	startSample,
	endSample,
}: {
	buffer: AudioBuffer;
	count: number;
	startSample: number;
	endSample: number;
}): Float32Array {
	const channels = buffer.numberOfChannels;
	const peaks = new Float32Array(count);

	for (let c = 0; c < channels; c++) {
		const data = buffer.getChannelData(c);
		for (let i = 0; i < count; i++) {
			const { bucketStart: start, bucketEnd: end } = getSampleBucketRange({
				startSample,
				endSample,
				bucketIndex: i,
				bucketCount: count,
			});
			for (let j = start; j < end; j++) {
				const abs = Math.abs(data[j]);
				if (abs > peaks[i]) peaks[i] = abs;
			}
		}
	}

	return peaks;
}

export function extractPeakRange({
	buffer,
	count,
	startSample,
	endSample,
}: {
	buffer: AudioBuffer;
	count: number;
	startSample: number;
	endSample: number;
}): number[] {
	return Array.from(
		collectPeakRange({
			buffer,
			count,
			startSample,
			endSample,
		}),
	);
}

export function getSampleBucketRange({
	startSample,
	endSample,
	bucketIndex,
	bucketCount,
}: {
	startSample: number;
	endSample: number;
	bucketIndex: number;
	bucketCount: number;
}): {
	bucketStart: number;
	bucketEnd: number;
} {
	const rangeLength = Math.max(0, endSample - startSample);
	const bucketStart =
		startSample + Math.floor((bucketIndex * rangeLength) / bucketCount);
	const bucketEnd =
		startSample + Math.floor(((bucketIndex + 1) * rangeLength) / bucketCount);
	return {
		bucketStart,
		bucketEnd: Math.max(bucketStart, bucketEnd),
	};
}

export function extractRmsBuckets({
	buffer,
	buckets,
}: {
	buffer: AudioBuffer;
	buckets: SampleBucket[];
}): number[] {
	return computeRmsBuckets({ buffer, buckets });
}

/**
 * Computes per-bucket waveform amplitude using the maximum RMS over a short
 * analysis window inside each bucket.
 *
 * A naive mean-RMS over a whole bucket averages silence together with nearby
 * sound, which smears transitions (e.g. the onset of speech) across the
 * bucket and makes the waveform respond late. Taking the max over fixed
 * short windows (~20 ms) preserves the smooth, non-jittery RMS character
 * while making transitions land where they actually happen in the audio.
 *
 * Channels are combined per-window before taking the max, so the measure
 * reflects total energy regardless of stereo layout.
 */
export function extractRmsRange({
	buffer,
	count,
	startSample,
	endSample,
}: {
	buffer: AudioBuffer;
	count: number;
	startSample: number;
	endSample: number;
}): number[] {
	return extractRmsBuckets({
		buffer,
		buckets: Array.from({ length: count }, (_, bucketIndex) =>
			getSampleBucketRange({
				startSample,
				endSample,
				bucketIndex,
				bucketCount: count,
			}),
		),
	});
}

/**
 * 표본마다 키프레임을 계산하면 1초에 88,200번이라, 64표본마다 계산하고 사이는 곧게 잇습니다.
 * 딱 끊어 바뀌는 자리처럼 곧게 이으면 달라지는 곳만 표본마다 계산합니다.
 */
function fillGainBlock({
	element,
	startSample,
	sampleRate,
	gains,
}: {
	element: AudioCapableElement;
	startSample: number;
	sampleRate: number;
	gains: Float32Array;
}): void {
	const gainAt = (index: number) =>
		resolveEffectiveAudioGain({
			element,
			localTime: (startSample + index) / sampleRate,
		});
	const first = gainAt(0);
	const last = gainAt(gains.length);
	const middle = gainAt(gains.length / 2);
	const isStraight =
		Math.abs((first + last) / 2 - middle) <= Math.max(first, last) * 1e-3;

	for (let index = 0; index < gains.length; index++) {
		gains[index] = isStraight
			? first + ((last - first) * index) / gains.length
			: gainAt(index);
	}
}

function mixAudioChannels({
	element,
	buffer,
	trimStart,
	retime,
	outputBuffer,
	outputLength,
	sampleRate,
}: {
	element: AudioMixSource;
	buffer: AudioBuffer;
	trimStart: number;
	retime?: RetimeConfig;
	outputBuffer: AudioBuffer;
	outputLength: number;
	sampleRate: number;
}): void {
	const { startTime, duration: elementDuration } = element;

	const outputStartSample = Math.floor(startTime * sampleRate);
	const renderedLength = Math.min(
		Math.ceil(elementDuration * sampleRate),
		outputLength - outputStartSample,
	);
	const isAnimated = hasAnimatedVolume({ element: element.timelineElement });
	const gains = new Float32Array(GAIN_BLOCK_SAMPLES).fill(element.volume);

	const channels = [0, 1].map((channel) => ({
		output: outputBuffer.getChannelData(channel),
		source: buffer.getChannelData(
			Math.min(channel, buffer.numberOfChannels - 1),
		),
	}));

	for (let start = 0; start < renderedLength; start += GAIN_BLOCK_SAMPLES) {
		if (isAnimated) {
			fillGainBlock({
				element: element.timelineElement,
				startSample: start,
				sampleRate,
				gains,
			});
		}

		const end = Math.min(start + GAIN_BLOCK_SAMPLES, renderedLength);
		for (let i = start; i < end; i++) {
			const sourceTime =
				trimStart +
				getSourceTimeAtClipTime({ clipTime: i / sampleRate, retime });
			const sourceIndex = sourceTime * buffer.sampleRate;
			if (sourceIndex >= buffer.length) return;

			const lowerIndex = Math.floor(sourceIndex);
			const upperIndex = Math.min(buffer.length - 1, lowerIndex + 1);
			const fraction = sourceIndex - lowerIndex;
			for (const { output, source } of channels) {
				output[outputStartSample + i] +=
					(source[lowerIndex] * (1 - fraction) +
						source[upperIndex] * fraction) *
					gains[i - start];
			}
		}
	}
}
