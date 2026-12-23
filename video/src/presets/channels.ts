import { isLeafChannelData } from "@/animation/channel-data";
import { isScalarChannel } from "@/animation/interpolation";
import type { AnimationChannel, ChannelData, ElementAnimations, ScalarAnimationChannel } from "@/animation/types";
import { roundMediaTime } from "@/wasm";

type ChangeKeys = (channel: AnimationChannel) => AnimationChannel;

export function mapChannels(data: ChannelData, change: ChangeKeys): ChannelData {
	if (isLeafChannelData(data)) return change(data);
	return Object.fromEntries(Object.entries(data).map(([key, channel]) => [key, channel && change(channel)]));
}

/** 키프레임을 `time * factor + shift` 자리로 옮깁니다. 곡선 손잡이의 길이도 함께 바뀝니다. */
export function moveKeys(data: ChannelData, factor: number, shift: number): ChannelData {
	return mapChannels(data, (channel) => {
		const at = (time: number) => roundMediaTime({ time: Math.max(0, time * factor + shift) });
		if (!isScalarChannel(channel)) return { ...channel, keys: channel.keys.map((key) => ({ ...key, id: crypto.randomUUID(), time: at(key.time) })) } as AnimationChannel;
		const handle = (value: { dt: number; dv: number } | undefined) => value && { dt: roundMediaTime({ time: value.dt * factor }), dv: value.dv };
		return {
			...channel,
			keys: channel.keys.map((key) => ({ ...key, id: crypto.randomUUID(), time: at(key.time), leftHandle: handle(key.leftHandle), rightHandle: handle(key.rightHandle) })),
		};
	});
}

/** 숫자 키프레임의 값을 `value * factor + shift` 로 바꿉니다. */
export function scaleValues(channel: ScalarAnimationChannel, factor: number, shift: number): ScalarAnimationChannel {
	const handle = (value: ScalarAnimationChannel["keys"][number]["leftHandle"]) => value && { ...value, dv: value.dv * factor };
	return {
		...channel,
		keys: channel.keys.map((key) => ({ ...key, value: key.value * factor + shift, leftHandle: handle(key.leftHandle), rightHandle: handle(key.rightHandle) })),
	};
}

/** 위치가 키프레임으로 움직이는 조각을 옮길 때, 움직임 전체를 같은 만큼 옮깁니다. */
export function shiftPosition(animations: ElementAnimations | undefined, dx: number, dy: number): ElementAnimations | undefined {
	const shifted: ElementAnimations = { ...animations };
	for (const [path, delta] of [["transform.positionX", dx], ["transform.positionY", dy]] as const) {
		const data = animations?.[path];
		if (data && isLeafChannelData(data) && isScalarChannel(data)) shifted[path] = scaleValues(data, 1, delta);
	}
	return animations && shifted;
}

/** 이미 있는 움직임에 새 움직임을 끼워 넣습니다. 같은 시간대의 옛 키프레임은 새것으로 바뀝니다. */
export function mergeKeys(current: ChannelData | undefined, added: ScalarAnimationChannel): ScalarAnimationChannel {
	if (!current || !isLeafChannelData(current) || !isScalarChannel(current)) return added;
	const first = added.keys[0]?.time ?? 0;
	const last = added.keys.at(-1)?.time ?? 0;
	return { ...current, keys: [...current.keys.filter((key) => key.time < first || key.time > last), ...added.keys].sort((a, b) => a.time - b.time) };
}

export function keyTimes(animations: ElementAnimations): number[] {
	return Object.values(animations).flatMap((data) =>
		!data ? [] : isLeafChannelData(data) ? data.keys.map((key) => key.time) : Object.values(data).flatMap((channel) => channel?.keys.map((key) => key.time) ?? []),
	);
}
