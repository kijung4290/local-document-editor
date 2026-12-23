import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDownIcon, Delete02Icon, Download04Icon, StarIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { downloadBlob } from "@/utils/browser";
import { cn } from "@/utils/ui";
import { useEffectsPanelStore } from "./store";

/** 접었다 펴는 폴더. 찾는 중에는 늘 펼칩니다. */
export function Folder({ name, count, forceOpen, children }: { name: string; count: number; forceOpen?: boolean; children: ReactNode }) {
	const closed = useEffectsPanelStore((state) => state.closed.includes(name)) && !forceOpen;
	const toggle = useEffectsPanelStore((state) => state.toggle);
	return (
		<section className="flex flex-col gap-2">
			<button type="button" aria-expanded={!closed} className="hover:text-foreground text-muted-foreground flex cursor-pointer items-center gap-1.5 text-left text-xs font-semibold" onClick={() => toggle("closed", name)}>
				<HugeiconsIcon icon={ArrowDownIcon} size={14} className={cn("shrink-0 transition-transform", closed && "-rotate-90")} />
				<span className="flex-1 truncate">{name}</span>
				<span className="font-normal">{count}</span>
			</button>
			{!closed && (
				<div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))" }}>
					{children}
				</div>
			)}
		</section>
	);
}

/** 카드 위에 겹치는 단추. 마우스를 올리거나 키보드로 옮겨 가면 보입니다. */
export function CardButton({ label, icon, className, active, onClick }: { label: string; icon: typeof StarIcon; className: string; active?: boolean; onClick: () => void }) {
	return (
		<button
			type="button"
			title={label}
			aria-label={label}
			aria-pressed={active}
			className={cn("absolute flex size-6 cursor-pointer items-center justify-center rounded-md bg-black/55 text-white opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100", active && "text-yellow-300 opacity-100", className)}
			onClick={onClick}
			onDoubleClick={(event) => event.stopPropagation()}
		>
			<HugeiconsIcon icon={icon} size={14} className={cn(active && "fill-current")} />
		</button>
	);
}

/** 내가 저장한 항목에 붙는 파일 저장, 지우기 단추 */
export function SavedItemButtons({ name, file, extension, onRemove }: { name: string; file: () => Blob; extension: string; onRemove: () => void }) {
	return (
		<>
			<CardButton label={`${name} 파일로 저장`} icon={Download04Icon} className="top-1 left-1" onClick={() => downloadBlob({ blob: file(), filename: `${name.replace(/[<>:"/\\|?*]/g, "-")}.${extension}.json` })} />
			<CardButton label={`${name} 지우기`} icon={Delete02Icon} className="top-1 left-8" onClick={onRemove} />
		</>
	);
}

export function OpenFileButton({ label, onOpen }: { label: string; onOpen: (text: string) => void }) {
	return (
		<Button size="sm" variant="ghost" asChild>
			<label className="cursor-pointer">
				{label}
				<input
					type="file"
					accept=".json"
					className="sr-only"
					onChange={async (event) => {
						const file = event.target.files?.[0];
						event.target.value = "";
						if (file) onOpen(await file.text());
					}}
				/>
			</label>
		</Button>
	);
}
