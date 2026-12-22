"use client";

import { useRef } from "react";
import { type Area, buildAreaUpdates, getAreaEffects, moveArea, resizeArea } from "@/code-effects/area";
import { useElementPlayhead } from "@/components/editor/panels/properties/hooks/use-element-playhead";
import { useEditor } from "@/editor/use-editor";
import { getVisibleElementsWithBounds } from "@/preview/element-bounds";
import { useElementPreview } from "@/timeline/hooks/use-element-preview";
import type { TimelineElement } from "@/timeline";
import { getResizeCursor } from "./handle-primitives";
import { usePreviewViewport } from "./preview-viewport";

const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

/** 모자이크처럼 자리를 가진 효과를 미리보기에서 끌어 옮기고 크기를 바꾸는 상자 */
export function AreaHandles({ element, trackId }: { element: TimelineElement; trackId: string }) {
	const editor = useEditor();
	const viewport = usePreviewViewport();
	const { renderElement, previewUpdates, commit } = useElementPreview({ trackId, elementId: element.id, fallback: element });
	const { localTime, isPlayheadWithinElementRange } = useElementPlayhead({ startTime: element.startTime, duration: element.duration });
	const canvasSize = useEditor((e) => e.project.getActive().settings.canvasSize);
	const mediaAssets = useEditor((e) => e.media.getAssets());
	const drag = useRef<{ x: number; y: number; area: Area; element: TimelineElement; moved: boolean } | null>(null);

	if (!isPlayheadWithinElementRange) return null;
	const bounds =
		element.type === "effect"
			? { cx: canvasSize.width / 2, cy: canvasSize.height / 2, width: canvasSize.width, height: canvasSize.height, rotation: 0 }
			: getVisibleElementsWithBounds({
					tracks: editor.timeline.getPreviewTracks() ?? editor.scenes.getActiveScene().tracks,
					currentTime: editor.playback.getCurrentTime(),
					canvasSize,
					mediaAssets,
				}).find((item) => item.elementId === element.id)?.bounds;
	if (!bounds || !bounds.width || !bounds.height) return null;

	const scale = viewport.getDisplayScale();
	const center = viewport.canvasToOverlay({ canvasX: bounds.cx, canvasY: bounds.cy });
	// 좌우나 위아래로 뒤집은 클립은 폭과 높이가 음수입니다.
	const width = bounds.width * scale.x;
	const height = bounds.height * scale.y;
	const angle = (bounds.rotation * Math.PI) / 180;

	const handlers = (effectId: string, area: Area, change: (from: Area, dx: number, dy: number) => Partial<Area>) => ({
		onPointerDown: (event: React.PointerEvent) => {
			if (viewport.handlePanPointerDown({ event }) || event.button !== 0) return;
			event.preventDefault();
			event.stopPropagation();
			event.currentTarget.setPointerCapture(event.pointerId);
			editor.playback.pause();
			drag.current = { x: event.clientX, y: event.clientY, area, element: renderElement, moved: false };
		},
		onPointerMove: (event: React.PointerEvent) => {
			if (viewport.handlePanPointerMove({ event })) return;
			const start = drag.current;
			if (!start) return;
			// 모서리를 끄는 움직임이 바깥 상자의 옮기기로 이어지지 않게 합니다.
			event.stopPropagation();
			const x = event.clientX - start.x;
			const y = event.clientY - start.y;
			if (!start.moved && Math.hypot(x, y) < 2) return;
			start.moved = true;
			const dx = ((x * Math.cos(angle) + y * Math.sin(angle)) / width) * 100;
			const dy = ((y * Math.cos(angle) - x * Math.sin(angle)) / height) * 100;
			previewUpdates(buildAreaUpdates({ element: start.element, effectId, change: change(start.area, dx, dy), localTime }));
		},
		onPointerUp: (event: React.PointerEvent) => {
			if (viewport.handlePanPointerUp({ event })) return;
			event.stopPropagation();
			if (drag.current?.moved) commit();
			drag.current = null;
		},
		onPointerCancel: () => {
			if (drag.current?.moved) editor.timeline.discardPreview();
			drag.current = null;
		},
	});

	return (
		<div className="pointer-events-none absolute inset-0 overflow-hidden">
			<div className="absolute" style={{ left: center.x, top: center.y, transform: `rotate(${bounds.rotation}deg)` }}>
				{getAreaEffects(renderElement, localTime).map(({ id, name, area }) => {
					const boxWidth = (Math.abs(width) * area.areaW) / 100;
					const boxHeight = (Math.abs(height) * area.areaH) / 100;
					return (
						<div
							key={id}
							title={`${name}: 끌어서 옮기고, 모서리를 끌어 크기를 바꿉니다`}
							className="pointer-events-auto absolute cursor-move touch-none border-2 border-dashed border-white outline outline-black/50"
							style={{ width: boxWidth, height: boxHeight, left: width * (area.areaX / 100 - 0.5) - boxWidth / 2, top: height * (area.areaY / 100 - 0.5) - boxHeight / 2 }}
							{...handlers(id, area, moveArea)}
						>
							{CORNERS.map(([x, y]) => {
								// 화면의 왼쪽 모서리가 뒤집힌 클립에서는 그림의 오른쪽입니다.
								const sideX = width < 0 ? -x : x;
								const sideY = height < 0 ? -y : y;
								return (
									<div
										key={`${x}${y}`}
										className="absolute flex size-5 touch-none items-center justify-center"
										style={{ left: x < 0 ? -11 : undefined, right: x > 0 ? -11 : undefined, top: y < 0 ? -11 : undefined, bottom: y > 0 ? -11 : undefined, cursor: getResizeCursor({ angleDeg: (x === y ? 45 : 135) + bounds.rotation }) }}
										{...handlers(id, area, (from, dx, dy) => resizeArea(from, sideX, sideY, dx, dy))}
									>
										<div className="size-2.5 rounded-sm bg-white shadow-[0_0_0_1px_rgba(0,0,0,.5)]" />
									</div>
								);
							})}
						</div>
					);
				})}
			</div>
		</div>
	);
}
