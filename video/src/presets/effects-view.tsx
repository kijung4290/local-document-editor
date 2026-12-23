import { type ReactNode, useState } from "react";
import { Layers01Icon, SourceCodeIcon, StarIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { toast } from "sonner";
import { addEffectLayer } from "@/code-effects/apply";
import { hasArea } from "@/code-effects/area";
import { NEW_EFFECT } from "@/code-effects/guide";
import { BlurPreview, CodeButton } from "@/code-effects/panels";
import { editCode, useCodeStore } from "@/code-effects/store";
import { CodeThumb } from "@/code-effects/thumb";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { effectsRegistry } from "@/effects";
import { EFFECT_TARGET_ELEMENT_TYPES } from "@/timeline";
import type { TimelineDragData } from "@/timeline/drag";
import { addAdjustmentLayer, addEffectHere, applyPresetHere } from "./apply";
import { builtInPresets } from "./builtin";
import { CardButton, Folder, OpenFileButton, SavedItemButtons } from "./library";
import { hasMotionPreset, type Preset } from "./preset";
import { PresetThumb } from "./preset-thumb";
import { addMyPreset, presetFile, readPresetFile, removeMyPreset, useEffectsPanelStore, useMyPresets } from "./store";

/** 기본 효과를 담는 폴더. 여기 없는 효과는 맨 아래 폴더에 들어갑니다. */
const FOLDERS: [name: string, types: string[]][] = [
	["색·빛", ["code-color", "code-mono", "code-vignette", "code-glow", "code-film"]],
	["흐림·가리기", ["blur", "code-mosaic", "code-sharpen", "code-key"]],
	["흔들림·왜곡", ["code-shake", "code-zoom", "code-glitch", "code-wave"]],
];

type Card = { id: string; name: string; preview: ReactNode; dragData: TimelineDragData; onApply: () => void; extra?: ReactNode };

function LibraryCard({ card }: { card: Card }) {
	const favorite = useEffectsPanelStore((state) => state.favorites.includes(card.id));
	const toggle = useEffectsPanelStore((state) => state.toggle);
	return (
		<div className="group/card relative" onDoubleClick={card.onApply}>
			<DraggableItem name={card.name} preview={card.preview} dragData={card.dragData} onAddToTimeline={card.onApply} aspectRatio={16 / 9} containerClassName="w-full" />
			<CardButton label={favorite ? "즐겨찾기에서 빼기" : "즐겨찾기에 넣기"} icon={StarIcon} active={favorite} className="top-1 right-1" onClick={() => toggle("favorites", card.id)} />
			{card.extra}
		</div>
	);
}

const presetCard = (preset: Preset, extra?: ReactNode): Card => ({
	id: `preset:${preset.id}`,
	name: preset.name,
	preview: <PresetThumb preset={preset} />,
	// 효과만 든 프리셋은 조정 레이어에도 놓을 수 있습니다.
	dragData: { id: preset.id, name: preset.name, type: "preset", targetElementTypes: EFFECT_TARGET_ELEMENT_TYPES.filter((type) => type !== "effect" || !hasMotionPreset(preset)) },
	onApply: () => applyPresetHere(preset),
	extra,
});

export function EffectsView() {
	const [query, setQuery] = useState("");
	const favorites = useEffectsPanelStore((state) => state.favorites);
	const entries = useCodeStore((state) => state.entries).filter((entry) => entry.parsed?.kind === "effect");
	const mine = useMyPresets((state) => state.items);

	const effectCard = (type: string, name: string, preview: ReactNode, extra?: ReactNode): Card => ({
		id: `effect:${type}`,
		name,
		preview,
		dragData: { id: type, name, type: "effect", effectType: type, targetElementTypes: hasArea(type) ? [] : EFFECT_TARGET_ELEMENT_TYPES },
		onApply: () => addEffectHere(type, addEffectLayer),
		extra,
	});
	const codeCards = (builtIn: boolean) =>
		entries.flatMap((entry) =>
			entry.parsed && entry.builtIn === builtIn ? [effectCard(entry.type, entry.parsed.name, <CodeThumb code={entry.code} parsed={entry.parsed} />, <CodeButton entry={entry} />)] : [],
		);
	const engineCards = effectsRegistry
		.getAll()
		.filter((effect) => !effect.code)
		.map((effect) => effectCard(effect.type, effect.name, <BlurPreview type={effect.type} />));
	const effects = [...engineCards, ...codeCards(true)];
	const sorted = new Set(FOLDERS.flatMap(([, types]) => types.map((type) => `effect:${type}`)));

	const folders: [name: string, cards: Card[]][] = [
		["내 프리셋", mine.map((preset) => presetCard(preset, <SavedItemButtons name={preset.name} file={() => presetFile(preset)} extension="프리셋" onRemove={() => removeMyPreset(preset.id)} />))],
		["내가 만든 효과", codeCards(false)],
		...FOLDERS.map(([name, types]): [string, Card[]] => [name, types.flatMap((type) => effects.find((card) => card.id === `effect:${type}`) ?? [])]),
		["꾸미기", effects.filter((card) => !sorted.has(card.id))],
		...builtInPresets().map(({ folder, presets }): [string, Card[]] => [`프리셋 · ${folder}`, presets.map((preset) => presetCard(preset))]),
	];
	const starred = folders.flatMap(([, cards]) => cards).filter((card) => favorites.includes(card.id));
	const word = query.trim().toLowerCase();
	const shown = [["즐겨찾기", starred] as [string, Card[]], ...folders]
		.map(([name, cards]): [string, Card[]] => [name, word ? cards.filter((card) => card.name.toLowerCase().includes(word) || name.includes(word)) : cards])
		.filter(([name, cards]) => cards.length > 0 && !(word && name === "즐겨찾기"));

	return (
		<PanelView
			title="효과"
			actions={
				<div className="flex items-center">
					<OpenFileButton
						label="프리셋 열기"
						onOpen={(text) => {
							try {
								const preset = readPresetFile(text);
								addMyPreset(preset);
								toast.success(`「${preset.name}」을 내 프리셋에 넣었습니다.`);
							} catch (error) {
								toast.error("프리셋을 열지 못했습니다.", { description: error instanceof Error ? error.message : String(error) });
							}
						}}
					/>
				</div>
			}
		>
			<div className="flex flex-col gap-3 pb-4">
				<Input size="sm" type="search" placeholder="효과와 프리셋 찾기" aria-label="효과와 프리셋 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
				<div className="grid grid-cols-2 gap-2">
					<Button size="sm" variant="outline" title="아래에 있는 모든 트랙에 효과를 거는 빈 조각을 재생선 자리에 놓습니다." onClick={() => addAdjustmentLayer()}>
						<HugeiconsIcon icon={Layers01Icon} />
						조정 레이어
					</Button>
					<Button size="sm" variant="outline" onClick={() => editCode(null, NEW_EFFECT)}>
						<HugeiconsIcon icon={SourceCodeIcon} />
						코드로 만들기
					</Button>
				</div>
				<p className="text-muted-foreground text-xs leading-relaxed">클립을 고르고 더블클릭하거나, 클립 위에 끌어 놓으세요. 여러 클립을 골랐다면 모두에 들어갑니다. 고른 클립이 없으면 조정 레이어로 놓입니다.</p>
				{shown.map(([name, cards]) => (
					<Folder key={name} name={name} count={cards.length} forceOpen={word !== ""}>
						{cards.map((card) => (
							<LibraryCard key={card.id} card={card} />
						))}
					</Folder>
				))}
				{shown.length === 0 && <p className="text-muted-foreground py-6 text-center text-sm">「{query}」을 찾지 못했습니다.</p>}
			</div>
		</PanelView>
	);
}
