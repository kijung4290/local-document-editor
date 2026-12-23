import { toast } from "sonner";
import { FloppyDiskIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import { openDialog } from "@/presets/attributes";
import { Folder, OpenFileButton, SavedItemButtons } from "@/presets/library";
import { builtInTemplates } from "./builtin";
import { addMyTemplate, readTemplateFile, removeMyTemplate, templateFile, useMyTemplates } from "./store";
import { insertTemplate, type Template } from "./template";
import { TemplateThumb } from "./thumb";

function TemplateCard({ template, children }: { template: Template; children?: React.ReactNode }) {
	const add = () => insertTemplate(template, EditorCore.getInstance().playback.getCurrentTime());
	return (
		<div className="group/card relative" onDoubleClick={add}>
			<DraggableItem name={template.name} preview={<TemplateThumb template={template} />} dragData={{ id: template.id, name: template.name, type: "template" }} onAddToTimeline={add} aspectRatio={16 / 9} containerClassName="w-full" />
			{children}
		</div>
	);
}

export function TemplatesView() {
	const mine = useMyTemplates((state) => state.items);
	const hasSelection = useEditor((editor) => editor.selection.getSelectedElements().length > 0);
	return (
		<PanelView
			title="템플릿"
			actions={
				<OpenFileButton
					label="파일 열기"
					onOpen={(text) => {
						try {
							const template = readTemplateFile(text);
							addMyTemplate(template);
							toast.success(`「${template.name}」을 내 템플릿에 넣었습니다.`);
						} catch (error) {
							toast.error("템플릿을 열지 못했습니다.", { description: error instanceof Error ? error.message : String(error) });
						}
					}}
				/>
			}
		>
			<div className="flex flex-col gap-3 pb-4">
				<p className="text-muted-foreground text-xs leading-relaxed">더블클릭하면 재생선 자리에, 끌어 놓으면 놓은 자리에 들어갑니다. 넣은 뒤 오른쪽에서 글자와 색을 바꾸세요.</p>
				<Button size="sm" variant="outline" disabled={!hasSelection} title={hasSelection ? undefined : "템플릿에 담을 글자와 도형을 타임라인에서 먼저 골라 주세요."} onClick={() => openDialog({ kind: "template" })}>
					<HugeiconsIcon icon={FloppyDiskIcon} />
					고른 조각을 템플릿으로 저장
				</Button>
				{mine.length > 0 && (
					<Folder name="내 템플릿" count={mine.length}>
						{mine.map((template) => (
							<TemplateCard key={template.id} template={template}>
								<SavedItemButtons name={template.name} file={() => templateFile(template)} extension="템플릿" onRemove={() => removeMyTemplate(template.id)} />
							</TemplateCard>
						))}
					</Folder>
				)}
				<Folder name="기본 템플릿" count={builtInTemplates().length}>
					{builtInTemplates().map((template) => (
						<TemplateCard key={template.id} template={template} />
					))}
				</Folder>
			</div>
		</PanelView>
	);
}
