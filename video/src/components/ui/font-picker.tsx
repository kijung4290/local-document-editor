import { useEffect, useMemo, useState } from "react";
import { List, type RowComponentProps } from "react-window";
import { HugeiconsIcon } from "@hugeicons/react";
import { TextIcon } from "@hugeicons/core-free-icons";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BUNDLED_FONTS, ensureFont } from "@/text/fonts";
import { cn } from "@/utils/ui";

const FALLBACK = ["Malgun Gothic", "Batang", "Dotum", "Gulim", "Gungsuh", "Arial", "Georgia", "Times New Roman", "Verdana", "Courier New"];
const ROW_HEIGHT = 36;

type LocalFont = { family: string };
let localFonts: Promise<string[]> | null = null;

/** 이 PC 에 깔린 글꼴. 한글 이름이 있는 글꼴을 앞에 둡니다. */
function loadLocalFonts(): Promise<string[]> {
	localFonts ??= (async () => {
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
	return localFonts;
}

/** family 가 없는 줄은 갈래 제목입니다. */
type Row = { label: string; family?: string };

const LOCAL_TITLE = "이 컴퓨터의 글꼴 (사용 조건 확인 필요)";
export const fontName = (family: string | undefined) => BUNDLED_FONTS.find((font) => font.family === family)?.name ?? family;

function buildRows(locals: string[], search: string): Row[] {
	const word = search.trim().toLowerCase();
	const bundled = new Set(BUNDLED_FONTS.map((font) => font.family));
	const groups = [...new Set(BUNDLED_FONTS.map((font) => font.group))].map((group): [string, Row[]] => [
		`무료 · ${group}`,
		BUNDLED_FONTS.filter((font) => font.group === group && `${font.name} ${font.family} ${group} 무료`.toLowerCase().includes(word)).map((font) => ({ label: font.name, family: font.family })),
	]);
	const others = locals.filter((name) => !bundled.has(name) && name.toLowerCase().includes(word)).map((name): Row => ({ label: name, family: name }));
	return [...groups, [LOCAL_TITLE, others] as [string, Row[]]].flatMap(([label, rows]) => (rows.length > 0 ? [{ label }, ...rows] : []));
}

export function FontPicker({ defaultValue, onValueChange, className }: { defaultValue?: string; onValueChange?: (value: string) => void; className?: string }) {
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [locals, setLocals] = useState(FALLBACK);
	useEffect(() => {
		if (open) void loadLocalFonts().then(setLocals);
		else setSearch("");
	}, [open]);
	const rows = useMemo(() => buildRows(locals, search), [locals, search]);

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger
				aria-label={`글꼴: ${fontName(defaultValue) ?? "고르지 않음"}`}
				className={cn(
					"border-border bg-accent flex h-7 w-full cursor-pointer items-center justify-between gap-1 rounded-md border px-2.5 text-sm whitespace-nowrap focus-visible:border-primary focus:outline-hidden",
					className,
				)}
			>
				<div className="flex min-w-0 items-center gap-1.5">
					<span className="text-muted-foreground shrink-0 [&_svg]:size-3.5">
						<HugeiconsIcon icon={TextIcon} />
					</span>
					<span className="truncate" style={{ fontFamily: defaultValue && `"${defaultValue}"` }}>
						{fontName(defaultValue) ?? "글꼴 고르기"}
					</span>
				</div>
				<ChevronDown className="size-3 shrink-0 opacity-50" />
			</PopoverTrigger>
			<PopoverContent className="w-72 overflow-hidden p-0" align="start" side="left">
				<div className="flex flex-col gap-1.5 border-b p-2">
					<Input placeholder="글꼴 찾기 (예: 나눔, 손글씨)" aria-label="글꼴 찾기" value={search} onChange={(event) => setSearch(event.target.value)} size="xs" className="w-full" />
					<p className="text-muted-foreground text-[0.7rem] leading-snug">「무료」 글꼴은 영상, 인쇄, 상업용으로 자유롭게 쓸 수 있습니다(OFL).</p>
				</div>
				{rows.length === 0 ? (
					<p className="text-muted-foreground py-6 text-center text-sm">찾는 글꼴이 없습니다.</p>
				) : (
					<List
						rowCount={rows.length}
						rowHeight={ROW_HEIGHT}
						rowComponent={FontRow}
						rowProps={{
							rows,
							selected: defaultValue,
							onSelect: (family: string) => {
								setOpen(false);
								// 다 읽은 뒤에 바꿔야 글자 상자의 크기가 처음부터 맞습니다.
								void ensureFont(family).then(() => onValueChange?.(family));
							},
						}}
						style={{ height: Math.min(324, rows.length * ROW_HEIGHT), width: 288 }}
					/>
				)}
			</PopoverContent>
		</Popover>
	);
}

function FontRow({ index, style, rows, selected, onSelect }: RowComponentProps<{ rows: Row[]; selected: string | undefined; onSelect: (family: string) => void }>) {
	const { label, family } = rows[index];
	if (!family) {
		return (
			<div style={style} className="text-muted-foreground flex items-end px-3 pb-1 text-xs font-semibold">
				{label}
			</div>
		);
	}
	return (
		<button
			type="button"
			aria-pressed={family === selected}
			style={{ ...style, fontFamily: `"${family}"` }}
			className={cn("hover:bg-popover-hover w-full cursor-pointer truncate px-3 text-left text-base outline-hidden", family === selected && "bg-popover-hover")}
			onClick={() => onSelect(family)}
		>
			{label}
		</button>
	);
}
