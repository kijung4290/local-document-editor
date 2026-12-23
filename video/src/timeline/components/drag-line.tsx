import { getDropLine } from "./drop-target";
import type { TimelineTrack, DropTarget } from "@/timeline";
import { TIMELINE_LAYERS } from "./layers";
import { TIMELINE_CONTENT_TOP_PADDING_PX } from "./layout";
import { cn } from "@/utils/ui";

interface DragLineProps {
	dropTarget: DropTarget | null;
	tracks: TimelineTrack[];
	isVisible: boolean;
	getExtraHeight: (trackIndex: number) => number;
}

/** 스크롤되는 트랙 영역 안에 둡니다. 밖에 두면 스크롤한 만큼 어긋납니다. */
export function DragLine({
	dropTarget,
	tracks,
	isVisible,
	getExtraHeight,
}: DragLineProps) {
	if (!isVisible || !dropTarget) return null;

	const { top, height } = getDropLine({ dropTarget, tracks, getExtraHeight });

	return (
		<div
			data-drop-line
			className={cn(
				"bg-primary pointer-events-none absolute right-0 left-0",
				!dropTarget.isNewTrack && "rounded-sm opacity-20",
			)}
			style={{
				top: TIMELINE_CONTENT_TOP_PADDING_PX + top,
				height,
				zIndex: TIMELINE_LAYERS.dragLine,
			}}
		/>
	);
}
