import { useEffect, useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PlusSignIcon, SourceCodeIcon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import { effectsRegistry, EFFECT_TARGET_ELEMENT_TYPES } from "@/effects";
import { effectPreviewService } from "@/services/renderer/effect-preview";
import { isVisualElement } from "@/timeline";
import { buildEffectElement } from "@/timeline/element-utils";
import { applyTransitionHere, applyTransitionToAllCuts } from "./apply";
import { showClipEffects } from "./area";
import { NEW_EFFECT, NEW_TRANSITION } from "./guide";
import type { CodeKind } from "./parse";
import { type CodeEntry, editCode, useCodeStore } from "./store";
import { CodeThumb } from "./thumb";

const GRID = { gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))" };

function useAddEffect() {
	const editor = useEditor();
	return (type: string) => {
		const selected = editor.selection.getSelectedElements();
		const target = selected.length === 1 ? editor.timeline.getElementsWithTracks({ elements: selected })[0] : undefined;
		if (target && isVisualElement(target.element)) {
			editor.timeline.addClipEffect({ trackId: target.track.id, elementId: target.element.id, effectType: type });
			showClipEffects(editor, target.track.id, target.element.id);
			toast.success("고른 클립에 효과를 넣었습니다.");
			return;
		}
		editor.timeline.insertElement({
			placement: { mode: "auto", trackType: "effect" },
			element: buildEffectElement({ effectType: type, startTime: editor.playback.getCurrentTime() }),
		});
	};
}

function Item({ entry, onAdd }: { entry: CodeEntry; onAdd: (type: string) => void }) {
	const { parsed } = entry;
	if (!parsed) return null;
	return (
		<div className="group/code relative">
			<DraggableItem
				name={parsed.name}
				preview={<CodeThumb code={entry.code} parsed={parsed} />}
				dragData={{ id: entry.type, name: parsed.name, type: "effect", effectType: entry.type, targetElementTypes: EFFECT_TARGET_ELEMENT_TYPES }}
				onAddToTimeline={() => onAdd(entry.type)}
				aspectRatio={16 / 9}
				isRounded
				variant="card"
				containerClassName="w-full"
			/>
			<button
				type="button"
				title={entry.error ? `코드 오류: ${entry.error}` : "코드 보기"}
				aria-label={`${parsed.name} 코드 보기`}
				className={`absolute top-1 left-1 flex size-6 cursor-pointer items-center justify-center rounded-md text-white opacity-0 group-hover/code:opacity-100 focus-visible:opacity-100 ${entry.error ? "bg-destructive opacity-100" : "bg-black/55"}`}
				onClick={() => editCode(entry.type, entry.code)}
			>
				<HugeiconsIcon icon={SourceCodeIcon} size={14} />
			</button>
		</div>
	);
}

function BlurPreview({ type }: { type: string }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const render = () => {
			if (canvasRef.current) effectPreviewService.renderPreview({ effectType: type, params: {}, targetCanvas: canvasRef.current });
		};
		render();
		return effectPreviewService.onPreviewImageReady({ callback: render });
	}, [type]);
	return <canvas ref={canvasRef} className="size-full object-cover" />;
}

function CodePanel({ kind, title, note, onAdd, children }: { kind: CodeKind; title: string; note: string; onAdd: (type: string) => void; children?: React.ReactNode }) {
	const entries = useCodeStore((state) => state.entries).filter((entry) => entry.parsed?.kind === kind);
	const mine = entries.filter((entry) => !entry.builtIn);
	return (
		<PanelView
			title={title}
			actions={
				<Button size="sm" variant="outline" onClick={() => editCode(null, kind === "effect" ? NEW_EFFECT : NEW_TRANSITION)}>
					<HugeiconsIcon icon={SourceCodeIcon} />
					코드로 만들기
				</Button>
			}
		>
			<div className="flex flex-col gap-3 pb-4">
				<p className="text-muted-foreground text-xs leading-relaxed">{note}</p>
				{mine.length > 0 && (
					<>
						<h3 className="text-xs font-semibold">내가 만든 것</h3>
						<div className="grid gap-2" style={GRID}>
							{mine.map((entry) => (
								<Item key={entry.type} entry={entry} onAdd={onAdd} />
							))}
						</div>
						<h3 className="text-xs font-semibold">기본</h3>
					</>
				)}
				<div className="grid gap-2" style={GRID}>
					{entries
						.filter((entry) => entry.builtIn)
						.map((entry) => (
							<Item key={entry.type} entry={entry} onAdd={onAdd} />
						))}
					{children}
				</div>
			</div>
		</PanelView>
	);
}

export function EffectsView() {
	const add = useAddEffect();
	const engineEffects = effectsRegistry.getAll().filter((effect) => !effect.code);
	return (
		<CodePanel kind="effect" title="효과" note="클립 위에 끌어 놓으면 그 클립에만, 빈 곳에 놓으면 아래 화면 전체에 걸립니다." onAdd={add}>
			{engineEffects.map((effect) => (
				<DraggableItem
					key={effect.type}
					name={effect.name}
					preview={<BlurPreview type={effect.type} />}
					dragData={{ id: effect.type, name: effect.name, type: "effect", effectType: effect.type, targetElementTypes: EFFECT_TARGET_ELEMENT_TYPES }}
					onAddToTimeline={() => add(effect.type)}
					aspectRatio={16 / 9}
					isRounded
					variant="card"
					containerClassName="w-full"
				/>
			))}
		</CodePanel>
	);
}

export function TransitionsView() {
	const last = useRef("code-fade");
	return (
		<CodePanel
			kind="transition"
			title="전환"
			note="클립의 앞이나 뒤쪽에 끌어 놓으세요. + 를 누르면 재생선에서 가까운 컷에 들어갑니다."
			onAdd={(type) => {
				last.current = type;
				applyTransitionHere(type);
			}}
		>
			<Button variant="outline" className="col-span-full" title="마지막에 넣은 전환을 씁니다. 아직 없으면 겹쳐 바뀌기입니다." onClick={() => applyTransitionToAllCuts(last.current)}>
				<HugeiconsIcon icon={PlusSignIcon} />
				모든 컷에 같은 전환 넣기
			</Button>
		</CodePanel>
	);
}
