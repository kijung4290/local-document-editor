import { useEffect, useMemo, useState } from "react";
import { List, type RowComponentProps } from "react-window";
import { HugeiconsIcon } from "@hugeicons/react";
import { TextIcon } from "@hugeicons/core-free-icons";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/utils/ui";

const FALLBACK = ["Malgun Gothic", "Batang", "Dotum", "Gulim", "Gungsuh", "Arial", "Georgia", "Times New Roman", "Verdana", "Courier New"];
const ROW_HEIGHT = 36;

type LocalFont = { family: string };
let fonts: Promise<string[]> | null = null;

/** 이 PC 에 깔린 글꼴. 한글 이름이 있는 글꼴을 앞에 둡니다. */
function loadFonts(): Promise<string[]> {
	fonts ??= (async () => {
		try {
			const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;
			const names = [...new Set((await query?.())?.map((font) => font.family))];
			if (names.length > 0) {
				const korean = (name: string) => (/[가-힣]/.test(name) || /malgun|batang|dotum|gulim|gungsuh|nanum|pretendard|kopub|noto sans kr/i.test(name) ? 0 : 1);
				return names.sort((a, b) => korean(a) - korean(b) || a.localeCompare(b, "ko"));
			}
		} catch {
			// 글꼴 목록을 못 읽으면 윈도우 기본 글꼴만 보여 줍니다.
		}
		return FALLBACK;
	})();
	return fonts;
}

export function FontPicker({ defaultValue, onValueChange, className }: { defaultValue?: string; onValueChange?: (value: string) => void; className?: string }) {
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [names, setNames] = useState(FALLBACK);
	useEffect(() => {
		if (open) void loadFonts().then(setNames);
		else setSearch("");
	}, [open]);
	const shown = useMemo(() => names.filter((name) => name.toLowerCase().includes(search.trim().toLowerCase())), [names, search]);

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger
				className={cn(
					"border-border bg-accent flex h-7 w-full cursor-pointer items-center justify-between gap-1 rounded-md border px-2.5 text-sm whitespace-nowrap focus-visible:border-primary focus:outline-hidden",
					className,
				)}
			>
				<div className="flex min-w-0 items-center gap-1.5">
					<span className="text-muted-foreground shrink-0 [&_svg]:size-3.5">
						<HugeiconsIcon icon={TextIcon} />
					</span>
					<span className="truncate" style={{ fontFamily: defaultValue }}>
						{defaultValue ?? "글꼴 고르기"}
					</span>
				</div>
				<ChevronDown className="size-3 shrink-0 opacity-50" />
			</PopoverTrigger>
			<PopoverContent className="w-72 overflow-hidden p-0" align="start" side="left">
				<div className="border-b p-2">
					<Input placeholder="글꼴 찾기" value={search} onChange={(event) => setSearch(event.target.value)} size="xs" className="w-full" />
				</div>
				{shown.length === 0 ? (
					<p className="text-muted-foreground py-6 text-center text-sm">찾는 글꼴이 없습니다.</p>
				) : (
					<List
						rowCount={shown.length}
						rowHeight={ROW_HEIGHT}
						rowComponent={FontRow}
						rowProps={{
							names: shown,
							selected: defaultValue,
							onSelect: (name: string) => {
								onValueChange?.(name);
								setOpen(false);
							},
						}}
						style={{ height: Math.min(288, shown.length * ROW_HEIGHT), width: 288 }}
					/>
				)}
			</PopoverContent>
		</Popover>
	);
}

function FontRow({ index, style, names, selected, onSelect }: RowComponentProps<{ names: string[]; selected: string | undefined; onSelect: (name: string) => void }>) {
	const name = names[index];
	return (
		<button
			type="button"
			style={{ ...style, fontFamily: `"${name}"` }}
			className={cn("hover:bg-popover-hover w-full cursor-pointer truncate px-3 text-left text-base outline-hidden", name === selected && "bg-popover-hover")}
			onClick={() => onSelect(name)}
		>
			{name}
		</button>
	);
}
