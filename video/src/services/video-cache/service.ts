import {
	Input,
	ALL_FORMATS,
	BlobSource,
	CanvasSink,
	type InputVideoTrack,
	type WrappedCanvas,
} from "mediabunny";

/** 파일에 적힌 장면 시각은 밀리초나 마이크로초로 반올림되어 있습니다. 이만큼은 같은 시각으로 봅니다. */
const TOLERANCE = 0.001;
/** 이보다 멀리 있는 장면은 차례로 풀지 않고 건너뜁니다. */
const SEEK_AHEAD = 2;
/** 지금 쓰지 않는 자리를 몇 개까지 남겨 둘지. 자리마다 디코더와 그림 석 장을 쥐고 있습니다. */
const MAX_IDLE_READERS = 4;

/** 영상 파일을 앞으로 읽어 나가는 자리 하나 */
export class FrameReader {
	private frames: AsyncGenerator<WrappedCanvas, void, unknown> | null = null;
	private current: WrappedCanvas | null = null;
	/** 미리 풀어 두는 다음 장면 */
	private next: Promise<WrappedCanvas | null> | null = null;
	/** current 를 보여 주기 시작하는 시각. 첫 장면이 늦게 시작하는 파일에서는 current 보다 이릅니다. */
	private start = 0;

	constructor(private sink: Pick<CanvasSink, "canvases">) {}

	/** 다시 찾지 않고 이어 읽을 수 있으면 얼마나 앞에 있는지(초), 아니면 null */
	distanceTo(time: number): number | null {
		if (!this.frames || !this.current) return null;
		const distance = time + TOLERANCE - this.start;
		return distance >= 0 && distance < SEEK_AHEAD ? distance : null;
	}

	async frameAt(time: number): Promise<WrappedCanvas | null> {
		const target = time + TOLERANCE;
		if (this.distanceTo(time) === null) await this.seek(target);
		while (this.current && target >= this.current.timestamp + this.current.duration) {
			this.next ??= this.pull();
			const next = await this.next;
			// 다음 장면이 아직 이르거나 없으면(빈 구간, 파일 끝) 지금 장면이 이어집니다.
			if (!next || next.timestamp > target) return this.current;
			this.current = next;
			this.start = next.timestamp;
			this.next = null;
		}
		if (this.current) this.next ??= this.pull();
		return this.current;
	}

	close(): void {
		void this.frames?.return().catch(() => {});
		this.frames = null;
		this.current = null;
		this.next = null;
	}

	private async seek(target: number): Promise<void> {
		this.close();
		this.frames = this.sink.canvases(target);
		this.current = await this.pull();
		this.start = Math.min(target, this.current?.timestamp ?? target);
	}

	private async pull(): Promise<WrappedCanvas | null> {
		const { frames } = this;
		try {
			return (await frames?.next())?.value ?? null;
		} catch (error) {
			console.warn("영상 장면을 읽지 못해 다시 찾습니다.", error);
			if (this.frames === frames) this.frames = null;
			return null;
		}
	}
}

type OpenVideo = { input: Input; track: InputVideoTrack };
type Slot = { mediaId: string; reader: FrameReader; turn: number; time: number; frame: Promise<WrappedCanvas | null> };

export class VideoCache {
	private videos = new Map<string, Promise<OpenVideo>>();
	/** 오래 쓰지 않은 것이 앞에 옵니다. */
	private slots: Slot[] = [];
	private turn = 0;

	/** 한 장면을 그리기 시작할 때 부릅니다. 앞 장면이 쓰던 자리를 다시 쓸 수 있게 됩니다. */
	startFrame(): void {
		const idle = this.slots.filter((slot) => slot.turn !== this.turn);
		for (const slot of idle.slice(0, Math.max(0, idle.length - MAX_IDLE_READERS))) this.release(slot);
		this.turn++;
	}

	/** 한 장면 안에서 같은 파일의 다른 시각을 부르면 서로 다른 자리에서 읽습니다. */
	async getFrameAt({
		mediaId,
		file,
		time,
	}: {
		mediaId: string;
		file: File;
		time: number;
	}): Promise<WrappedCanvas | null> {
		const { track } = await this.open({ mediaId, file });
		const mine = this.slots.filter((slot) => slot.mediaId === mediaId);
		const same = mine.find((slot) => slot.turn === this.turn && slot.time === time);
		if (same) return same.frame;

		const free = mine.filter((slot) => slot.turn !== this.turn);
		const distance = (slot: Slot) => slot.reader.distanceTo(time) ?? Number.POSITIVE_INFINITY;
		let slot = free.reduce<Slot | undefined>((best, item) => (best && distance(best) <= distance(item) ? best : item), undefined);
		if (slot) {
			this.slots.splice(this.slots.indexOf(slot), 1);
		} else {
			const reader = new FrameReader(new CanvasSink(track, { poolSize: 3, fit: "contain" }));
			slot = { mediaId, reader, turn: 0, time, frame: Promise.resolve(null) };
		}
		this.slots.push(Object.assign(slot, { turn: this.turn, time, frame: slot.reader.frameAt(time) }));
		return slot.frame;
	}

	private open({ mediaId, file }: { mediaId: string; file: File }): Promise<OpenVideo> {
		let video = this.videos.get(mediaId);
		if (!video) {
			video = openVideo(file);
			this.videos.set(mediaId, video);
			video.catch(() => this.videos.delete(mediaId));
		}
		return video;
	}

	private release(slot: Slot): void {
		slot.reader.close();
		this.slots.splice(this.slots.indexOf(slot), 1);
	}

	clearVideo({ mediaId }: { mediaId: string }): void {
		for (const slot of this.slots.filter((item) => item.mediaId === mediaId)) this.release(slot);
		this.videos.get(mediaId)?.then(({ input }) => input.dispose(), () => {});
		this.videos.delete(mediaId);
	}

	clearAll(): void {
		for (const mediaId of [...this.videos.keys()]) this.clearVideo({ mediaId });
	}
}

async function openVideo(file: File): Promise<OpenVideo> {
	const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track) throw new Error(`「${file.name}」에 영상이 들어 있지 않습니다.`);
		if (!(await track.canDecode())) throw new Error(`「${file.name}」은 이 컴퓨터에서 읽을 수 없는 형식의 영상입니다.`);
		return { input, track };
	} catch (error) {
		input.dispose();
		throw error;
	}
}

export const videoCache = new VideoCache();
