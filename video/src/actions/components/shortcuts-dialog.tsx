import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ACTIONS, SHORTCUT_PRESETS, type ShortcutPreset, type TActionWithOptionalArgs } from "@/actions";
import { useKeybindingsStore } from "@/actions/keybindings-store";
import { formatShortcut, type KeyboardShortcut, useKeyboardShortcutsHelp } from "@/actions/use-keyboard-shortcuts-help";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/utils/ui";

const PRESETS = Object.entries(SHORTCUT_PRESETS) as [ShortcutPreset, (typeof SHORTCUT_PRESETS)[ShortcutPreset]][];

export function ShortcutsDialog({ isOpen, onOpenChange }: { isOpen: boolean; onOpenChange: (open: boolean) => void }) {
	const { preset, isCustomized } = useKeybindingsStore();
	const [recording, setRecording] = useState<TActionWithOptionalArgs | null>(null);
	const [query, setQuery] = useState("");
	/** 묶음을 바꾸면서 지워진, 직접 바꾼 키들. 창을 닫기 전까지 되돌릴 수 있습니다. */
	const [lost, setLost] = useState<Pick<ReturnType<typeof useKeybindingsStore.getState>, "preset" | "keybindings" | "isCustomized"> | null>(null);
	const changePreset = (next: ShortcutPreset) => {
		const { keybindings, applyPreset } = useKeybindingsStore.getState();
		if (isCustomized) setLost({ preset, keybindings, isCustomized });
		applyPreset(next);
	};
	const groups = useKeyboardShortcutsHelp();
	const word = query.trim().toLowerCase();
	const matches = ({ description, keys }: KeyboardShortcut) => !word || description.toLowerCase().includes(word) || keys.some((key) => key.join("+").toLowerCase() === word);

	useEffect(() => {
		if (!recording) return;
		const store = useKeybindingsStore.getState();
		store.setIsRecording(true);
		const stop = () => setRecording(null);
		const onKeyDown = (event: KeyboardEvent) => {
			event.preventDefault();
			event.stopPropagation();
			if (event.key === "Escape") return stop();
			const key = store.getKeybindingString(event);
			if (!key) return;
			const { keybindings } = useKeybindingsStore.getState();
			const owner = keybindings.get(key);
			// 새 키로 갈아 끼웁니다. 다른 동작이 쓰던 키면 그 동작에서 가져옵니다.
			const next = new Map([...keybindings].filter(([other, action]) => other !== key && action !== recording));
			next.set(key, recording);
			useKeybindingsStore.setState({ keybindings: next, isCustomized: true });
			if (owner && owner !== recording) toast.info(`${formatShortcut(key).join("+")} 키를 「${ACTIONS[owner].description}」에서 가져왔습니다.`);
			stop();
		};
		document.addEventListener("keydown", onKeyDown, { capture: true });
		document.addEventListener("click", stop);
		return () => {
			store.setIsRecording(false);
			document.removeEventListener("keydown", onKeyDown, { capture: true });
			document.removeEventListener("click", stop);
		};
	}, [recording]);

	return (
		<Dialog
			open={isOpen}
			onOpenChange={(open) => {
				setRecording(null);
				setLost(null);
				onOpenChange(open);
			}}
		>
			<DialogContent className="flex max-h-[80vh] max-w-2xl flex-col p-0" onEscapeKeyDown={(event) => recording && event.preventDefault()}>
				<DialogHeader>
					<DialogTitle>단축키</DialogTitle>
					<DialogDescription>손에 익은 프로그램의 단축키로 한 번에 바꿀 수 있습니다. 키를 누르면 하나씩 바꿀 수도 있습니다.</DialogDescription>
				</DialogHeader>
				<DialogBody className="scrollbar-thin flex grow flex-col gap-4 overflow-y-auto">
					<div role="radiogroup" aria-label="단축키 묶음" className="grid grid-cols-3 gap-2">
						{PRESETS.map(([id, { name }]) => (
							<Button key={id} role="radio" aria-checked={id === preset} variant={id === preset ? "default" : "outline"} onClick={() => (id !== preset || isCustomized) && changePreset(id)}>
								{name}
								{id === preset && isCustomized && " (바꿈)"}
							</Button>
						))}
					</div>
					<p className="text-muted-foreground text-xs leading-relaxed">{SHORTCUT_PRESETS[preset].note}</p>
					{lost && (
						<div role="status" className="bg-accent flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm">
							직접 바꿨던 키를 지웠습니다.
							<Button
								size="sm"
								variant="outline"
								onClick={() => {
									useKeybindingsStore.setState(lost);
									setLost(null);
								}}
							>
								되돌리기
							</Button>
						</div>
					)}
					<Input size="sm" type="search" placeholder="동작이나 키 찾기 (예: 자르기, Ctrl+K)" aria-label="단축키 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
					{groups.map(([name, shortcuts]) => {
						const shown = shortcuts.filter(matches);
						return (
							shown.length > 0 && (
								<section key={name} className="flex flex-col gap-1">
									<h3 className="text-muted-foreground text-xs font-semibold">{name}</h3>
									{shown.map((shortcut) => (
										<ShortcutItem key={shortcut.action} shortcut={shortcut} isRecording={shortcut.action === recording} onRecord={() => setRecording(shortcut.action)} />
									))}
								</section>
							)
						);
					})}
				</DialogBody>
				<DialogFooter>
					<Button variant="outline" disabled={!isCustomized} onClick={() => changePreset(preset)}>
						{SHORTCUT_PRESETS[preset].name} 처음 값으로
					</Button>
					<Button
						onClick={() => {
							setLost(null);
							onOpenChange(false);
						}}
					>
						닫기
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function ShortcutItem({ shortcut: { keys, description }, isRecording, onRecord }: { shortcut: KeyboardShortcut; isRecording: boolean; onRecord: () => void }) {
	const label = keys.map((key) => key.join(" + ")).join("  또는  ") || "없음";
	return (
		<div className="flex min-h-8 items-center justify-between gap-3">
			<span className="text-sm">{description}</span>
			<Button
				variant="outline"
				size="sm"
				aria-label={`${description} 단축키 바꾸기, 지금은 ${label}`}
				title="눌러서 단축키 바꾸기"
				className={cn("shrink-0", keys.length === 0 && "text-muted-foreground", isRecording && "border-primary text-primary")}
				onClick={(event) => {
					event.stopPropagation();
					onRecord();
				}}
			>
				{isRecording ? "새 키를 누르세요 (취소 Esc)" : label}
			</Button>
		</div>
	);
}
