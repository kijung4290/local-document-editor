import { ClipboardIcon, FloppyDiskIcon, GroupItemsIcon, UngroupItemsIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { SectionField, SectionFields, SectionTitle } from "@/components/section";
import { Button } from "@/components/ui/button";
import { FontPicker } from "@/components/ui/font-picker";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useEditor } from "@/editor/use-editor";
import { getGraphicDefinition } from "@/graphics";
import type { ParamDefinition } from "@/params";
import { getElementParam } from "@/params/registry";
import { openAttributes, openDialog } from "@/presets/attributes";
import type { ElementRef, TimelineElement } from "@/timeline";
import { useElementPreview } from "@/timeline/hooks/use-element-preview";
import { groupSelected, sharedGroup, ungroupSelected } from "./group";

/** 묶음에서 바로 바꿀 만한 값만 고릅니다. 글자는 내용과 색, 도형은 채우기 색입니다. */
function mainParams(element: TimelineElement): ParamDefinition[] {
	const pick = (key: string, label: string) => {
		const param = getElementParam({ element, key });
		return param ? [{ ...param, label }] : [];
	};
	if (element.type === "text") {
		return [...pick("content", element.name), ...pick("color", `${element.name} 색`), ...(element.params["background.enabled"] ? pick("background.color", `${element.name} 바탕색`) : [])];
	}
	if (element.type !== "graphic") return [];
	return getGraphicDefinition({ definitionId: element.definitionId })
		.params.filter((param) => param.key === "fill")
		.map((param) => ({ ...param, label: `${element.name} 색` }));
}

function MemberFields({ element, trackId }: { element: TimelineElement; trackId: string }) {
	const { renderElement, previewUpdates, commit } = useElementPreview({ trackId, elementId: element.id, fallback: element });
	return mainParams(element).map((param) => (
		<PropertyParamField key={param.key} param={param} value={renderElement.params[param.key] ?? param.default} onPreview={(value) => previewUpdates({ params: { [param.key]: value } })} onCommit={commit} />
	));
}

/** 클립을 여러 개 골랐을 때의 속성 창. 묶음(템플릿)이면 글자와 색을 한자리에서 바꿉니다. */
export function SelectionPanel({ refs }: { refs: ElementRef[] }) {
	const editor = useEditor();
	const clips = editor.timeline.getElementsWithTracks({ elements: refs });
	const group = sharedGroup(clips.map(({ element }) => element));
	const texts = clips.filter(({ element }) => element.type === "text");
	const fonts = [...new Set(texts.map(({ element }) => String(element.params.fontFamily)))];
	const setFont = (fontFamily: string) => editor.timeline.updateElements({ updates: texts.map(({ element, track }) => ({ trackId: track.id, elementId: element.id, patch: { params: { fontFamily } } })) });
	return (
		<>
			<div className="flex h-11 shrink-0 items-center border-b px-3.5">
				<SectionTitle>{group ? group.name : `${refs.length}개를 골랐습니다`}</SectionTitle>
			</div>
			<ScrollArea className="scrollbar-hidden min-h-0 flex-1">
				{group && (
					<div className="flex flex-col gap-4 border-b p-4">
						<SectionFields>
							{texts.length > 0 && (
								<SectionField label="글꼴 (모든 글자)">
									<FontPicker className="h-9" defaultValue={fonts.length === 1 ? fonts[0] : undefined} onValueChange={setFont} />
								</SectionField>
							)}
							{clips.map(({ element, track }) => (
								<MemberFields key={element.id} element={element} trackId={track.id} />
							))}
						</SectionFields>
						<div className="flex flex-col gap-1.5">
							<p className="text-muted-foreground text-xs">하나씩 자세히 고치기 (타임라인에서는 Alt 를 누르고 클릭)</p>
							<div className="flex flex-wrap gap-1.5">
								{clips.map(({ element, track }) => (
									<Button key={element.id} size="sm" variant="outline" onClick={() => editor.selection.setSelectedElements({ elements: [{ trackId: track.id, elementId: element.id }] })}>
										{element.name}
									</Button>
								))}
							</div>
						</div>
					</div>
				)}
				<div className="flex flex-col gap-2 p-4">
					<Button size="sm" variant="outline" onClick={group ? ungroupSelected : groupSelected}>
						<HugeiconsIcon icon={group ? UngroupItemsIcon : GroupItemsIcon} />
						{group ? "묶음 풀기" : "한 묶음으로 묶기"}
					</Button>
					<Button size="sm" variant="outline" onClick={openAttributes}>
						<HugeiconsIcon icon={ClipboardIcon} />
						복사한 클립의 속성 붙여넣기
					</Button>
					<Button size="sm" variant="outline" onClick={() => openDialog({ kind: "template" })}>
						<HugeiconsIcon icon={FloppyDiskIcon} />
						템플릿으로 저장
					</Button>
				</div>
			</ScrollArea>
		</>
	);
}
