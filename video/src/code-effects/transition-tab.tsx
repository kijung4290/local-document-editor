import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, SourceCodeIcon } from "@hugeicons/core-free-icons";
import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import { Section, SectionContent, SectionFields, SectionHeader, SectionTitle } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEditor } from "@/editor/use-editor";
import { effectsRegistry } from "@/effects/registry";
import type { NumberParamDefinition } from "@/params";
import { type ClipTransition, findTrackInSceneTracks, type VisualElement } from "@/timeline";
import { useElementPreview } from "@/timeline/hooks/use-element-preview";
import { roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import { defaultTransition } from "./apply";
import { editCode, getCode, useCodeStore } from "./store";
import { areTouching } from "./transitions";

const LENGTH: NumberParamDefinition = { key: "duration", label: "길이(초)", type: "number", default: 0.8, min: 0.1, max: 5, step: 0.1 };

export function TransitionTab({ element, trackId }: { element: VisualElement; trackId: string }) {
	const editor = useEditor();
	const { renderElement, previewUpdates, commit } = useElementPreview({ trackId, elementId: element.id, fallback: element });
	const others = (findTrackInSceneTracks({ tracks: editor.scenes.getActiveScene().tracks, trackId })?.elements ?? []).filter((item) => item.id !== element.id);
	const previous = others.find((item) => item.startTime < element.startTime && areTouching(item, element));
	const next = others.find((item) => item.startTime > element.startTime && areTouching(element, item));
	const set = (patch: Partial<VisualElement>) => editor.timeline.updateElements({ updates: [{ trackId, elementId: element.id, patch }] });

	return (
		<div className="flex h-full flex-col">
			<div className="flex h-11 shrink-0 items-center border-b px-3.5">
				<SectionTitle>전환</SectionTitle>
			</div>
			<TransitionSection
				title={previous ? "앞 클립에서 넘어올 때" : "나타날 때"}
				value={renderElement.transitionIn}
				onSet={(transitionIn) => set({ transitionIn })}
				onPreview={(transitionIn) => previewUpdates({ transitionIn })}
				onCommit={commit}
			/>
			{next ? (
				<p className="text-muted-foreground p-4 text-xs">뒤에 이어진 클립이 있습니다. 두 클립 사이의 전환은 뒤 클립의 「앞 클립에서 넘어올 때」에서 바꿉니다.</p>
			) : (
				<TransitionSection
					title="사라질 때"
					value={renderElement.transitionOut}
					onSet={(transitionOut) => set({ transitionOut })}
					onPreview={(transitionOut) => previewUpdates({ transitionOut })}
					onCommit={commit}
				/>
			)}
		</div>
	);
}

function TransitionSection({
	title,
	value,
	onSet,
	onPreview,
	onCommit,
}: {
	title: string;
	value: ClipTransition | undefined;
	onSet: (value: ClipTransition | undefined) => void;
	onPreview: (value: ClipTransition) => void;
	onCommit: () => void;
}) {
	const entries = useCodeStore((state) => state.entries).filter((entry) => entry.parsed?.kind === "transition");
	const openTab = useAssetsPanelStore((state) => state.setActiveTab);
	const definition = value && effectsRegistry.get(value.type);
	return (
		<Section showTopBorder={false}>
			<SectionHeader
				trailing={
					value && (
						<div className="flex items-center gap-1">
							<Button
								variant="ghost"
								size="icon"
								aria-label="전환 코드 보기"
								title="코드 보기"
								onClick={() => {
									const entry = getCode(value.type);
									if (entry) editCode(entry.type, entry.code);
								}}
							>
								<HugeiconsIcon icon={SourceCodeIcon} />
							</Button>
							<Button variant="ghost" size="icon" aria-label="전환 지우기" title="지우기" onClick={() => onSet(undefined)}>
								<HugeiconsIcon icon={Delete02Icon} />
							</Button>
						</div>
					)
				}
			>
				<SectionTitle>{title}</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<Select
						value={value?.type ?? ""}
						onValueChange={(type) => onSet({ ...defaultTransition(type), ...(value && { duration: value.duration }) })}
					>
						<SelectTrigger aria-label={title} onClick={() => openTab("transitions")}>
							<SelectValue placeholder="없음" />
						</SelectTrigger>
						<SelectContent>
							{entries.map((entry) => (
								<SelectItem key={entry.type} value={entry.type}>
									{entry.parsed?.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					{value && (
						<PropertyParamField
							param={LENGTH}
							value={Math.round((value.duration / TICKS_PER_SECOND) * 100) / 100}
							onPreview={(seconds) => onPreview({ ...value, duration: roundMediaTime({ time: Math.max(0.05, Number(seconds)) * TICKS_PER_SECOND }) })}
							onCommit={onCommit}
						/>
					)}
					{value &&
						definition?.params.map((param) => (
							<PropertyParamField
								key={param.key}
								param={param}
								value={value.params[param.key] ?? param.default}
								onPreview={(next) => onPreview({ ...value, params: { ...value.params, [param.key]: next } })}
								onCommit={onCommit}
							/>
						))}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
