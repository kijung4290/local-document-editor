"use client";

import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import { useMemo } from "react";
import { findTransitionSpans } from "@/code-effects/transitions";
import { useEditor } from "@/editor/use-editor";
import { TimelineElement } from "./timeline-element";
import { findTrackInSceneTracks, type TimelineTrack } from "@/timeline";
import type { TimelineElement as TimelineElementType } from "@/timeline";
import { TIMELINE_LAYERS } from "./layers";
import type { ElementDragView } from "@/timeline";

/** 끌지 않는 클립은 늘 같은 값을 받아, 다른 클립을 끄는 동안 다시 그려지지 않습니다. */
const IDLE_DRAG_VIEW: ElementDragView = { kind: "idle" };

interface TimelineTrackContentProps {
	track: TimelineTrack;
	zoomLevel: number;
	dragView: ElementDragView;
	onResizeStart: (params: {
		event: React.MouseEvent;
		element: TimelineElementType;
		track: TimelineTrack;
		side: "left" | "right";
	}) => void;
	onElementMouseDown: (params: {
		event: React.MouseEvent;
		element: TimelineElementType;
		track: TimelineTrack;
	}) => void;
	onElementClick: (params: {
		event: React.MouseEvent;
		element: TimelineElementType;
		track: TimelineTrack;
	}) => void;
	onTrackMouseDown?: (event: React.MouseEvent) => void;
	onTrackMouseUp?: (event: React.MouseEvent) => void;
	shouldIgnoreClick?: () => boolean;
	targetElementId?: string | null;
}

export function TimelineTrackContent({
	track,
	zoomLevel,
	dragView,
	onResizeStart,
	onElementMouseDown,
	onElementClick,
	onTrackMouseDown,
	onTrackMouseUp,
	shouldIgnoreClick,
	targetElementId = null,
}: TimelineTrackContentProps) {
	const { selectedElements } = useElementSelection();
	const selectedIds = useMemo(
		() => new Set(selectedElements.map((selected) => selected.elementId)),
		[selectedElements],
	);
	const previewTrack = useEditor((e) => {
		const tracks = e.timeline.getPreviewTracks();
		return tracks && findTrackInSceneTracks({ tracks, trackId: track.id });
	});
	const previewElements = useMemo(
		() =>
			new Map(previewTrack?.elements.map((element) => [element.id, element])),
		[previewTrack],
	);
	const transitionSpans = useMemo(
		() => Map.groupBy(findTransitionSpans(track.elements), (span) => span.ownerId),
		[track.elements],
	);

	return (
		<div className="relative size-full">
			<button
				type="button"
				className="absolute inset-0 m-0 size-full appearance-none border-0 bg-transparent p-0"
				aria-label={`${track.name} 트랙`}
				onMouseUp={(event) => {
					if (shouldIgnoreClick?.()) return;
					onTrackMouseUp?.(event);
				}}
				onMouseDown={(event) => {
					event.preventDefault();
					onTrackMouseDown?.(event);
				}}
			/>
			{/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- spatial gesture surface; the wrapping <button> handles keyboard track selection, this <div> only forwards background clicks for box-select / deselect. */}
			<div
				className="relative h-full min-w-full"
				style={{ zIndex: TIMELINE_LAYERS.trackContent }}
				onMouseUp={(event) => {
					if (event.target !== event.currentTarget) return;
					if (shouldIgnoreClick?.()) return;
					onTrackMouseUp?.(event);
				}}
				onMouseDown={(event) => {
					if (event.target !== event.currentTarget) return;
					event.preventDefault();
					onTrackMouseDown?.(event);
				}}
			>
				{track.elements.length === 0 ? (
					<div className="text-muted-foreground border-muted/30 pointer-events-none flex size-full items-center justify-center rounded-sm border-2 border-dashed text-xs" />
				) : (
					track.elements.map((element) => {
						const isDragged =
							dragView.kind === "dragging" &&
							dragView.memberTimeOffsets.has(element.id);

						return (
							<TimelineElement
								key={element.id}
								element={element}
								renderElement={previewElements.get(element.id) ?? element}
								transitionSpans={transitionSpans.get(element.id)}
								track={track}
								zoomLevel={zoomLevel}
								isSelected={selectedIds.has(element.id)}
								onResizeStart={onResizeStart}
								onElementMouseDown={onElementMouseDown}
								onElementClick={onElementClick}
								dragView={isDragged ? dragView : IDLE_DRAG_VIEW}
								isDropTarget={element.id === targetElementId}
							/>
						);
					})
				)}
			</div>
		</div>
	);
}
