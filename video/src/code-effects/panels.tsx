import { useEffect, useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PlusSignIcon, SourceCodeIcon } from "@hugeicons/core-free-icons";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { effectPreviewService } from "@/services/renderer/effect-preview";
import { VISUAL_ELEMENT_TYPES } from "@/timeline";
import { applyTransitionHere, applyTransitionToAllCuts } from "./apply";
import { NEW_TRANSITION } from "./guide";
import { type CodeEntry, editCode, useCodeStore } from "./store";
import { CodeThumb } from "./thumb";

const GRID = { gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))" };

/** 카드 왼쪽 위의 코드 보기 단추. 오류가 있으면 빨갛게 늘 보입니다. */
export function CodeButton({ entry }: { entry: CodeEntry }) {
	return (
		<button
			type="button"
			title={entry.error ? `코드 오류: ${entry.error}` : "코드 보기"}
			aria-label={`${entry.parsed?.name} 코드 보기`}
			className={`absolute top-1 left-1 flex size-6 cursor-pointer items-center justify-center rounded-md text-white opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 ${entry.error ? "bg-destructive opacity-100" : "bg-black/55"}`}
			onClick={() => editCode(entry.type, entry.code)}
			onDoubleClick={(event) => event.stopPropagation()}
		>
			<HugeiconsIcon icon={SourceCodeIcon} size={14} />
		</button>
	);
}

function TransitionItem({ entry, onAdd }: { entry: CodeEntry; onAdd: (type: string) => void }) {
	const { parsed } = entry;
	if (!parsed) return null;
	return (
		<div className="group/card relative" onDoubleClick={() => onAdd(entry.type)}>
			<DraggableItem
				name={parsed.name}
				preview={<CodeThumb code={entry.code} parsed={parsed} />}
				dragData={{ id: entry.type, name: parsed.name, type: "effect", effectType: entry.type, targetElementTypes: VISUAL_ELEMENT_TYPES }}
				onAddToTimeline={() => onAdd(entry.type)}
				aspectRatio={16 / 9}
				containerClassName="w-full"
			/>
			<CodeButton entry={entry} />
		</div>
	);
}

export function BlurPreview({ type }: { type: string }) {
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

export function TransitionsView() {
	const last = useRef("code-fade");
	const entries = useCodeStore((state) => state.entries).filter((entry) => entry.parsed?.kind === "transition");
	const mine = entries.filter((entry) => !entry.builtIn);
	const add = (type: string) => {
		last.current = type;
		applyTransitionHere(type);
	};
	const items = (list: CodeEntry[]) => list.map((entry) => <TransitionItem key={entry.type} entry={entry} onAdd={add} />);
	return (
		<PanelView
			title="전환"
			actions={
				<Button size="sm" variant="outline" onClick={() => editCode(null, NEW_TRANSITION)}>
					<HugeiconsIcon icon={SourceCodeIcon} />
					코드로 만들기
				</Button>
			}
		>
			<div className="flex flex-col gap-3 pb-4">
				<p className="text-muted-foreground text-xs leading-relaxed">클립의 앞이나 뒤쪽에 끌어 놓으세요. 더블클릭하거나 + 를 누르면 재생선에서 가까운 컷에 들어갑니다.</p>
				<Button variant="outline" title="마지막에 넣은 전환을 씁니다. 아직 없으면 겹쳐 바뀌기입니다." onClick={() => applyTransitionToAllCuts(last.current)}>
					<HugeiconsIcon icon={PlusSignIcon} />
					모든 컷에 같은 전환 넣기
				</Button>
				{mine.length > 0 && (
					<>
						<h3 className="text-xs font-semibold">내가 만든 것</h3>
						<div className="grid gap-2" style={GRID}>
							{items(mine)}
						</div>
						<h3 className="text-xs font-semibold">기본</h3>
					</>
				)}
				<div className="grid gap-2" style={GRID}>
					{items(entries.filter((entry) => entry.builtIn))}
				</div>
			</div>
		</PanelView>
	);
}
