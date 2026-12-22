import type { AnyBaseNode } from "@/services/renderer/nodes/base-node";
import { TransitionNode } from "@/services/renderer/nodes/transition-node";
import type { ClipTransition, TimelineElement } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";

/** 1/100초 안쪽으로 붙어 있으면 이어진 클립으로 봅니다. */
const TOUCHING = TICKS_PER_SECOND / 100;

export type TransitionSpan = {
	transition: ClipTransition;
	/** 설정이 들어 있는 클립 */
	ownerId: string;
	side: "in" | "out";
	fromId: string | null;
	toId: string | null;
	start: number;
	duration: number;
};

const endOf = (element: TimelineElement) => element.startTime + element.duration;

export function areTouching(left: TimelineElement, right: TimelineElement): boolean {
	return Math.abs(right.startTime - endOf(left)) <= TOUCHING;
}

/** 한 트랙에서 전환이 실제로 일어나는 구간을 구합니다. 같은 클립의 앞뒤 전환은 겹치지 않습니다. */
export function findTransitionSpans(elements: readonly TimelineElement[]): TransitionSpan[] {
	const sorted = [...elements].sort((a, b) => a.startTime - b.startTime);
	return sorted.flatMap((element, index): TransitionSpan[] => {
		const previous = sorted[index - 1];
		const next = sorted[index + 1];
		const joined = previous && areTouching(previous, element) ? previous : null;
		const spans: TransitionSpan[] = [];
		if (element.transitionIn) {
			const { duration } = element.transitionIn;
			const half = Math.min(duration, element.duration, joined?.duration ?? Number.POSITIVE_INFINITY) / 2;
			spans.push({
				transition: element.transitionIn,
				ownerId: element.id,
				side: "in",
				fromId: joined?.id ?? null,
				toId: element.id,
				start: joined ? element.startTime - half : element.startTime,
				duration: joined ? half * 2 : Math.min(duration, element.duration / 2),
			});
		}
		if (element.transitionOut && !(next && areTouching(element, next))) {
			const length = Math.min(element.transitionOut.duration, element.duration / 2);
			spans.push({ transition: element.transitionOut, ownerId: element.id, side: "out", fromId: element.id, toId: null, start: endOf(element) - length, duration: length });
		}
		return spans;
	});
}

/** 같은 클립을 전환과 본래 자리에서 따로 계산하므로 결과 칸이 달라야 합니다. */
function copyNode(node: AnyBaseNode): AnyBaseNode {
	return Object.assign(Object.create(Object.getPrototypeOf(node)), node, { resolved: null });
}

export function buildTransitionNodes({ elements, nodes }: { elements: readonly TimelineElement[]; nodes: Map<string, AnyBaseNode> }): AnyBaseNode[] {
	return findTransitionSpans(elements).map(({ transition, fromId, toId, start, duration }) => {
		const from = (fromId && nodes.get(fromId)) || null;
		const to = (toId && nodes.get(toId)) || null;
		for (const node of [from, to]) {
			if (!node) continue;
			const params = node.params as { skip?: { start: number; end: number }[] };
			(params.skip ??= []).push({ start, end: start + duration });
		}
		return new TransitionNode({ type: transition.type, params: transition.params, start, duration, from: from && copyNode(from), to: to && copyNode(to) });
	});
}
