"use client";

import { useState } from "react";
import type { ParamDefinition, ParamValue, ParamValues } from "@/params";
import { resolveAnimationPathValueAtTime } from "@/animation";
import { buildEffectParamPath, LAYER_EFFECT_ID } from "@/animation/effect-param-channel";
import { editCode, getCode } from "@/code-effects/store";
import { useElementPlayhead } from "@/components/editor/panels/properties/hooks/use-element-playhead";
import { useKeyframedParamProperty } from "@/components/editor/panels/properties/hooks/use-keyframed-param-property";
import type { Effect } from "@/effects/types";
import type { EffectElement, TimelineElement, VisualElement } from "@/timeline";
import { openDialog } from "@/presets/attributes";
import { duplicateEffect, hasMotion, resetEffect } from "@/presets/preset";
import { effectsRegistry } from "@/effects";
import { useEditor } from "@/editor/use-editor";
import { useElementPreview } from "@/timeline/hooks/use-element-preview";
import {
	Section,
	SectionContent,
	SectionHeader,
	SectionTitle,
	SectionFields,
} from "@/components/section";
import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { Button } from "@/components/ui/button";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	Delete02Icon,
	ViewIcon,
	ViewOffSlashIcon,
	MagicWand05Icon,
	SourceCodeIcon,
	Copy01Icon,
	FloppyDiskIcon,
	RefreshIcon,
} from "@hugeicons/core-free-icons";
import { cn } from "@/utils/ui";
import { Separator } from "@/components/ui/separator";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";

export function StandaloneEffectTab({
	element,
	trackId,
}: {
	element: EffectElement;
	trackId: string;
}) {
	const { renderElement, previewUpdates, commit } = useElementPreview({
		trackId,
		elementId: element.id,
		fallback: element,
	});

	const effect: Effect = {
		id: LAYER_EFFECT_ID,
		type: element.effectType,
		params: element.params,
		enabled: true,
	};

	const previewParam = (key: string) => (value: number | string | boolean) => {
		previewUpdates({
			params: { ...(renderElement as EffectElement).params, [key]: value },
		});
	};

	return (
		<div className="flex flex-col h-full">
			<div className="border-b px-3.5 h-11 shrink-0 flex items-center">
				<SectionTitle>효과</SectionTitle>
			</div>
			<EffectSection
				effect={effect}
				clip={{ element: renderElement as EffectElement, trackId }}
				renderParams={(renderElement as EffectElement).params}
				previewParam={previewParam}
				onCommit={commit}
			/>
		</div>
	);
}

/** 프리미어의 효과 컨트롤. 클립이나 조정 레이어에 쌓인 효과를 위에서부터 차례대로 보여 줍니다. */
export function ClipEffectsTab({
	element,
	trackId,
}: {
	element: VisualElement | EffectElement;
	trackId: string;
}) {
	const [dragIndex, setDragIndex] = useState<number | null>(null);
	const [dropIndex, setDropIndex] = useState<number | null>(null);
	const editor = useEditor();
	const { renderElement, previewUpdates, commit } = useElementPreview({
		trackId,
		elementId: element.id,
		fallback: element,
	});

	const effects: Effect[] = element.effects ?? [];
	const change = (patch: Partial<TimelineElement>) =>
		editor.timeline.updateElements({
			updates: [{ trackId, elementId: element.id, patch }],
		});

	const getRenderParams = ({ effectId }: { effectId: string }): ParamValues => {
		return (
			renderElement.effects?.find((ef) => ef.id === effectId)
				?.params ??
			effects.find((ef) => ef.id === effectId)?.params ??
			{}
		);
	};

	const buildPreviewParam =
		(effectId: string) =>
		(key: string) =>
		(value: number | string | boolean) => {
			const updatedEffects = (renderElement.effects ?? []).map((existing) =>
				existing.id !== effectId
					? existing
					: { ...existing, params: { ...existing.params, [key]: value } },
			);
			previewUpdates({ effects: updatedEffects });
		};

	const handleDragStart = ({ index }: { index: number }) => setDragIndex(index);

	const handleDragOver = ({
		event,
		index,
	}: {
		event: React.DragEvent;
		index: number;
	}) => {
		event.preventDefault();
		if (index !== dropIndex) setDropIndex(index);
	};

	const handleDrop = ({ toIndex }: { toIndex: number }) => {
		if (dragIndex !== null && dragIndex !== toIndex) {
			editor.timeline.reorderClipEffects({
				trackId,
				elementId: element.id,
				fromIndex: dragIndex,
				toIndex,
			});
		}
		setDragIndex(null);
		setDropIndex(null);
	};

	const handleDragEnd = () => {
		setDragIndex(null);
		setDropIndex(null);
	};

	return (
		<div className="flex flex-col h-full">
			<div className="border-b pl-3.5 pr-2 h-11 shrink-0 flex items-center justify-between">
				<SectionTitle>
					{element.type === "effect" ? "조정 레이어 효과" : "효과"}
				</SectionTitle>
				<Button
					size="sm"
					variant="ghost"
					disabled={effects.length === 0 && !hasMotion(element)}
					title="효과와 움직임을 이름 붙여 저장해 두고 다른 클립에 씁니다."
					onClick={() =>
						openDialog({
							kind: "preset",
							ref: { trackId, elementId: element.id },
						})
					}
				>
					<HugeiconsIcon icon={FloppyDiskIcon} />
					프리셋으로 저장
				</Button>
			</div>
			{effects.length === 0 ? (
				<EmptyView />
			) : (
				<ul className="flex flex-col">
					{effects.map((effect, index) => {
						const resolvedDragIndex = dragIndex ?? -1;
						const isDragging = dragIndex === index;
						const isDropTarget =
							dropIndex === index && dragIndex !== null && dragIndex !== index;
						const showTopDropIndicator =
							isDropTarget && index < resolvedDragIndex;
						const showBottomDropIndicator =
							isDropTarget && index > resolvedDragIndex;

						return (
							<li
								key={effect.id}
								draggable
								onDragStart={() => handleDragStart({ index })}
								onDragOver={(event) => handleDragOver({ event, index })}
								onDrop={() => handleDrop({ toIndex: index })}
								onDragEnd={handleDragEnd}
								className={cn(
									"group list-none",
									isDragging && "opacity-40",
									showTopDropIndicator && "border-t-2 border-primary",
									showBottomDropIndicator && "border-b-2 border-primary",
								)}
							>
								<EffectSection
									effect={effect}
									clip={{ element: renderElement, trackId }}
									renderParams={getRenderParams({ effectId: effect.id })}
									previewParam={buildPreviewParam(effect.id)}
									onCommit={commit}
									onReset={() => change(resetEffect(element, effect.id))}
									onDuplicate={() => change(duplicateEffect(element, effect.id))}
									onToggle={() =>
										editor.timeline.toggleClipEffect({
											trackId,
											elementId: element.id,
											effectId: effect.id,
										})
									}
									onRemove={() =>
										editor.timeline.removeClipEffect({
											trackId,
											elementId: element.id,
											effectId: effect.id,
										})
									}
								/>
							</li>
						);
					})}
				</ul>
			)}
		</div>
	);
}

function EmptyView() {
	const setActiveTab = useAssetsPanelStore((s) => s.setActiveTab);

	return (
		<div className="flex flex-col h-full items-center justify-center gap-4 text-center">
			<HugeiconsIcon
				icon={MagicWand05Icon}
				className="size-10 text-muted-foreground"
				strokeWidth={1}
			/>
			<div className="flex flex-col gap-2">
				<h3 className="font-medium text-foreground">효과가 없습니다</h3>
				<p className="text-muted-foreground text-sm text-balance max-w-44">
					왼쪽 효과 목록에서 더블클릭하거나 클립 위에 끌어 놓으세요.
				</p>
			</div>
			<Button
				variant="default"
				size="sm"
				onClick={() => setActiveTab("effects")}
			>
				효과 목록 열기
			</Button>
		</div>
	);
}

function KeyframedEffectParam({
	clip,
	effect,
	param,
	baseValue,
}: {
	clip: { element: VisualElement | EffectElement; trackId: string };
	effect: Effect;
	param: ParamDefinition;
	baseValue: ParamValue;
}) {
	const { element, trackId } = clip;
	const { localTime, isPlayheadWithinElementRange } = useElementPlayhead({ startTime: element.startTime, duration: element.duration });
	const propertyPath = buildEffectParamPath({ effectId: effect.id, paramKey: param.key });
	const value = resolveAnimationPathValueAtTime({ animations: element.animations, propertyPath, localTime, fallbackValue: baseValue });
	const animated = useKeyframedParamProperty({
		param,
		trackId,
		elementId: element.id,
		animations: element.animations,
		propertyPath,
		localTime,
		isPlayheadWithinElementRange,
		resolvedValue: value,
		buildBaseUpdates: ({ value: next }) => element.type === "effect" && !element.effects ? { params: { ...element.params, [param.key]: next } } : ({
			effects: (element.effects ?? []).map((item) => (item.id === effect.id ? { ...item, params: { ...item.params, [param.key]: next } } : item)),
		}),
	});
	return (
		<PropertyParamField
			param={param}
			value={value}
			onPreview={animated.onPreview}
			onCommit={animated.onCommit}
			keyframe={{ isActive: animated.isKeyframedAtTime, isDisabled: !isPlayheadWithinElementRange, onToggle: animated.toggleKeyframe, onPrevious: animated.goToPrevious, onNext: animated.goToNext }}
		/>
	);
}

function EffectSection({
	effect,
	clip,
	renderParams,
	previewParam,
	onCommit,
	onReset,
	onDuplicate,
	onToggle,
	onRemove,
}: {
	effect: Effect;
	/** 시간에 따라 값을 바꿀 수 있습니다. */
	clip?: { element: VisualElement | EffectElement; trackId: string };
	renderParams: ParamValues;
	previewParam: (key: string) => (value: number | string | boolean) => void;
	onCommit: () => void;
	onReset?: () => void;
	onDuplicate?: () => void;
	onToggle?: () => void;
	onRemove?: () => void;
}) {
	const definition = effectsRegistry.get(effect.type);

	return (
		<Section
			sectionKey={onToggle ? `clip-effect:${effect.id}` : undefined}
			showTopBorder={false}
		>
			<SectionHeader
				className={cn(onToggle && "cursor-move")}
				trailing={
					<div className="flex items-center gap-1">
						{getCode(effect.type) && (
							<Button variant="ghost" size="icon" aria-label="효과 코드 보기" title="코드 보기" onClick={() => editCode(effect.type, getCode(effect.type)?.code ?? "")}>
								<HugeiconsIcon icon={SourceCodeIcon} />
							</Button>
						)}
						{onReset && (
							<Button variant="ghost" size="icon" aria-label={`${definition.name} 처음 값으로`} title="처음 값으로 (키프레임도 지움)" onClick={onReset}>
								<HugeiconsIcon icon={RefreshIcon} />
							</Button>
						)}
						{onDuplicate && (
							<Button variant="ghost" size="icon" aria-label={`${definition.name} 복제`} title="효과 복제" onClick={onDuplicate}>
								<HugeiconsIcon icon={Copy01Icon} />
							</Button>
						)}
						{onToggle && (
							<>
							<Button
								variant={effect.enabled ? "secondary" : "ghost"}
								size="icon"
								aria-label={`${definition.name} 켜고 끄기`}
								onClick={onToggle}
							>
								<HugeiconsIcon
									icon={effect.enabled ? ViewIcon : ViewOffSlashIcon}
								/>
							</Button>
							<Button
								variant="ghost"
								size="icon"
								aria-label={`${definition.name} 지우기`}
								onClick={onRemove}
							>
								<HugeiconsIcon icon={Delete02Icon} />
							</Button>
							</>
						)}
					</div>
				}
			>
				<SectionTitle
					className={cn(onToggle && !effect.enabled && "text-muted-foreground")}
				>
					{definition.name}
				</SectionTitle>
			</SectionHeader>
			<SectionContent
				className={cn("p-0", onToggle && !effect.enabled && "opacity-50")}
			>
				<SectionFields>
					{definition.params.map((param) => (
						<div key={param.key} className="flex flex-col gap-3.5">
							<div className="px-4">
								{clip ? (
									<KeyframedEffectParam clip={clip} effect={effect} param={param} baseValue={renderParams[param.key] ?? param.default} />
								) : (
									<PropertyParamField
										param={param}
										value={renderParams[param.key] ?? param.default}
										onPreview={previewParam(param.key)}
										onCommit={onCommit}
									/>
								)}
							</div>
							<Separator />
						</div>
					))}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
