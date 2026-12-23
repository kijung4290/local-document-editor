import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { EditorCore } from "@/core";
import { effectsRegistry } from "@/effects/registry";
import type { ElementRef } from "@/timeline";
import { hasEffectStack } from "@/timeline/element-utils";
import { addMyTemplate } from "@/templates/store";
import { captureTemplate } from "@/templates/template";
import { listAttributes, openDialog, pasteAttributes, useEditorDialog } from "./attributes";
import { keyTimes } from "./channels";
import { capturePreset, hasMotion, type PresetAnchor } from "./preset";
import { addMyPreset } from "./store";

const close = () => openDialog(null);

/** 브라우저 저장 공간이 가득 차는 등 저장에 실패하면 알리고 창을 그대로 둡니다. */
function save(action: () => string): void {
	try {
		toast.success(action());
		close();
	} catch (error) {
		toast.error("저장하지 못했습니다.", { description: error instanceof Error ? error.message : String(error) });
	}
}

export function EditorDialogs() {
	const dialog = useEditorDialog((state) => state.dialog);
	return (
		<Dialog open={dialog !== null} onOpenChange={(open) => !open && close()}>
			<DialogContent>
				{dialog?.kind === "attributes" && <AttributesForm />}
				{dialog?.kind === "preset" && <PresetForm target={dialog.ref} effectId={dialog.effectId} />}
				{dialog?.kind === "template" && <TemplateForm />}
			</DialogContent>
		</Dialog>
	);
}

function Footer({ label, disabled, onConfirm }: { label: string; disabled?: boolean; onConfirm: () => void }) {
	return (
		<DialogFooter>
			<Button variant="outline" onClick={close}>
				취소
			</Button>
			<Button disabled={disabled} onClick={onConfirm}>
				{label}
			</Button>
		</DialogFooter>
	);
}

function CheckRow({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
	return (
		<div className="flex items-center gap-2">
			<Checkbox id={id} checked={checked} onCheckedChange={(value) => onChange(value === true)} />
			<Label htmlFor={id}>{label}</Label>
		</div>
	);
}

const toggled = <T,>(list: readonly T[], item: T, on: boolean): T[] => (on ? [...list, item] : list.filter((other) => other !== item));

function AttributesForm() {
	const [available] = useState(listAttributes);
	const [keys, setKeys] = useState(() => available.map(({ key }) => key));
	return (
		<>
			<DialogHeader>
				<DialogTitle>속성 붙여넣기</DialogTitle>
				<DialogDescription>복사한 클립에서 가져올 것을 고르세요. 고른 클립 모두에 들어갑니다. 효과는 있던 것에 더해집니다.</DialogDescription>
			</DialogHeader>
			<DialogBody className="gap-3">
				{available.map(({ key, label }) => (
					<CheckRow key={key} id={`attribute-${key}`} label={label} checked={keys.includes(key)} onChange={(on) => setKeys(toggled(keys, key, on))} />
				))}
			</DialogBody>
			<Footer
				label="붙여넣기"
				disabled={keys.length === 0}
				onConfirm={() => {
					pasteAttributes(keys);
					close();
				}}
			/>
		</>
	);
}

const ANCHORS: { value: PresetAnchor; label: string }[] = [
	{ value: "start", label: "클립 처음에 맞추기 (나타나는 움직임)" },
	{ value: "end", label: "클립 끝에 맞추기 (사라지는 움직임)" },
	{ value: "scale", label: "클립 길이에 맞춰 늘이고 줄이기" },
];

function PresetForm({ target, effectId }: { target: ElementRef; effectId?: string }) {
	const [element] = useState(() => EditorCore.getInstance().timeline.getElementsWithTracks({ elements: [target] })[0]?.element);
	const effects = element && hasEffectStack(element) ? (element.effects ?? []) : [];
	const moves = element !== undefined && hasMotion(element);
	const [name, setName] = useState(() => effectsRegistry.get(effects.find((effect) => effect.id === effectId)?.type ?? "").name.replace("지워진 효과", "내 프리셋"));
	const [ids, setIds] = useState(() => (effectId ? [effectId] : effects.map((effect) => effect.id)));
	const [withMotion, setWithMotion] = useState(moves && !effectId);
	const [anchor, setAnchor] = useState<PresetAnchor>("start");
	if (!element) return <DialogTitle>클립을 찾을 수 없습니다.</DialogTitle>;

	const build = () => capturePreset({ element, canvas: EditorCore.getInstance().project.getActive().settings.canvasSize, name: name.trim(), effectIds: ids, withMotion, anchor });
	const isTimed = keyTimes(build().animations).length > 0;
	return (
		<>
			<DialogHeader>
				<DialogTitle>프리셋으로 저장</DialogTitle>
				<DialogDescription>효과 탭의 「내 프리셋」에 들어갑니다. 다른 클립에 끌어 놓으면 그대로 적용됩니다.</DialogDescription>
			</DialogHeader>
			<DialogBody className="gap-3">
				<Label htmlFor="preset-name">이름</Label>
				<Input id="preset-name" value={name} onChange={(event) => setName(event.target.value)} />
				{effects.map((effect) => (
					<CheckRow key={effect.id} id={`preset-${effect.id}`} label={effectsRegistry.get(effect.type).name} checked={ids.includes(effect.id)} onChange={(on) => setIds(toggled(ids, effect.id, on))} />
				))}
				{moves && <CheckRow id="preset-motion" label="위치·크기·불투명도의 움직임" checked={withMotion} onChange={setWithMotion} />}
				{isTimed && (
					<RadioGroup aria-label="움직임을 맞출 자리" value={anchor} onValueChange={(value) => setAnchor(value as PresetAnchor)}>
						{ANCHORS.map(({ value, label }) => (
							<div key={value} className="flex items-center gap-2">
								<RadioGroupItem id={`anchor-${value}`} value={value} />
								<Label htmlFor={`anchor-${value}`}>{label}</Label>
							</div>
						))}
					</RadioGroup>
				)}
			</DialogBody>
			<Footer
				label="저장"
				disabled={!name.trim() || (ids.length === 0 && !withMotion)}
				onConfirm={() =>
					save(() => {
						addMyPreset(build());
						return "내 프리셋에 저장했습니다.";
					})
				}
			/>
		</>
	);
}

function TemplateForm() {
	const [name, setName] = useState("내 템플릿");
	const [captured] = useState(() => captureTemplate(""));
	return (
		<>
			<DialogHeader>
				<DialogTitle>템플릿으로 저장</DialogTitle>
				<DialogDescription>
					{captured
						? `조각 ${captured.template.items.length}개가 템플릿 탭의 「내 템플릿」에 들어갑니다. 넣은 뒤 글자와 색을 바로 바꿀 수 있습니다.`
						: "글자, 도형, 효과 조각을 골라 주세요. 영상, 사진, 소리만으로는 템플릿을 만들 수 없습니다."}
				</DialogDescription>
			</DialogHeader>
			<DialogBody className="gap-3">
				<Label htmlFor="template-name">이름</Label>
				<Input id="template-name" value={name} onChange={(event) => setName(event.target.value)} />
				{captured && captured.skipped > 0 && <p className="text-muted-foreground text-xs">영상, 사진, 소리 {captured.skipped}개는 원본 파일이 따로 있어야 해서 담지 않습니다.</p>}
			</DialogBody>
			<Footer
				label="저장"
				disabled={!name.trim() || !captured}
				onConfirm={() =>
					captured &&
					save(() => {
						addMyTemplate({ ...captured.template, name: name.trim() });
						return "내 템플릿에 저장했습니다.";
					})
				}
			/>
		</>
	);
}
