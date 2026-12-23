import { useMemo, useRef, useState } from "react";
import { List, type RowComponentProps } from "react-window";
import { HugeiconsIcon } from "@hugeicons/react";
import { TextIcon } from "@hugeicons/core-free-icons";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BUNDLED_FONTS, ensureFont } from "@/text/fonts";
import { cn } from "@/utils/ui";

const FALLBACK = ["Malgun Gothic", "Batang", "Dotum", "Gulim", "Gungsuh", "Arial", "Georgia", "Times New Roman", "Verdana", "Courier New"];
// 줄과 글자 크기를 바꾸면 build/font-names.mjs도 고쳐 이름 그림을 다시 만듭니다.
const ROW_HEIGHT = 36;
const LIST_WIDTH = 288;

type LocalFont = { family: string };
let localFonts: Promise<string[]> | null = null;

async function readLocalFonts(): Promise<string[]> {
	const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;
	const names = [...new Set((await query?.())?.map((font) => font.family))];
	if (names.length === 0) throw new Error("이 컴퓨터의 글꼴 목록을 읽지 못했습니다.");
	const korean = (name: string) => (/[가-힣]/.test(name) || /malgun|batang|dotum|gulim|gungsuh|nanum|pretendard|kopub|noto sans kr/i.test(name) ? 0 : 1);
	return names.sort((a, b) => korean(a) - korean(b) || a.localeCompare(b, "ko"));
}

/** 이 PC 에 깔린 글꼴. 한글 이름이 있는 글꼴을 앞에 둡니다. 브라우저가 사용자가 누른 동안에만 알려 주므로 클릭 안에서 부릅니다. */
function loadLocalFonts(): Promise<string[]> {
	localFonts ??= readLocalFonts().catch(() => {
		// 이번에는 윈도우 기본 글꼴만 보여 주고, 다음에 열 때 다시 읽습니다.
		localFonts = null;
		return FALLBACK;
	});
	return localFonts;
}

/** family 가 없는 줄은 갈래 제목입니다. picture 가 있으면 글꼴을 읽지 않고 미리 그려 둔 이름을 보여 줍니다. */
type Row = { label: string; family?: string; picture?: number };

const LOCAL_TITLE = "이 컴퓨터의 글꼴 (사용 조건 확인 필요)";
export const fontName = (family: string | undefined) => BUNDLED_FONTS.find((font) => font.family === family)?.name ?? family;

function buildRows(locals: string[], search: string): Row[] {
	const word = search.trim().toLowerCase();
	const bundled = new Set(BUNDLED_FONTS.map((font) => font.family));
	const groups = [...new Set(BUNDLED_FONTS.map((font) => font.group))].map((group): [string, Row[]] => [
		`무료 · ${group}`,
		BUNDLED_FONTS.filter((font) => font.group === group && `${font.name} ${font.family} ${group} 무료`.toLowerCase().includes(word)).map(({ name, family, picture }) => ({ label: name, family, picture })),
	]);
	const others = locals.filter((name) => !bundled.has(name) && name.toLowerCase().includes(word)).map((name): Row => ({ label: name, family: name }));
	return [...groups, [LOCAL_TITLE, others] as [string, Row[]]].flatMap(([label, rows]) => (rows.length > 0 ? [{ label }, ...rows] : []));
}

export function FontPicker({ defaultValue, onValueChange, className }: { defaultValue?: string; onValueChange?: (value: string) => void; className?: string }) {
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [locals, setLocals] = useState(FALLBACK);
	const rows = useMemo(() => buildRows(locals, search), [locals, search]);
	const applied = useRef(Promise.resolve());

	const changeOpen = (next: boolean) => {
		setOpen(next);
		if (next) void loadLocalFonts().then(setLocals);
		else setSearch("");
	};
	const select = (family: string) => {
		changeOpen(false);
		// 다 읽은 뒤에 바꿔야 글자 상자의 크기가 처음부터 맞습니다.
		// 앞서 고른 글꼴이 더 늦게 읽혀도 마지막에 고른 글꼴이 남도록, 고른 차례대로 바꿉니다.
		applied.current = Promise.allSettled([ensureFont(family), applied.current]).then(() => onValueChange?.(family));
	};

	return (
		<Popover open={open} onOpenChange={changeOpen}>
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
						rowProps={{ rows, selected: defaultValue, onSelect: select }}
						style={{ height: Math.min(324, rows.length * ROW_HEIGHT), width: LIST_WIDTH }}
					/>
				)}
			</PopoverContent>
		</Popover>
	);
}

function FontRow({ index, style, rows, selected, onSelect }: RowComponentProps<{ rows: Row[]; selected: string | undefined; onSelect: (family: string) => void }>) {
	const { label, family, picture } = rows[index];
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
			aria-label={label}
			aria-pressed={family === selected}
			style={picture === undefined ? { ...style, fontFamily: `"${family}"` } : style}
			className={cn("hover:bg-popover-hover w-full cursor-pointer truncate px-3 text-left text-base outline-hidden", family === selected && "bg-popover-hover")}
			onClick={() => onSelect(family)}
		>
			{picture === undefined ? (
				label
			) : (
				<span
					// 고대비 화면은 바탕색을 지우므로 글자색을 따로 줍니다.
					className="absolute inset-0 bg-current forced-colors:bg-[CanvasText]"
					style={{ mask: `url("./font-names.webp") 0 ${-picture * ROW_HEIGHT}px / ${LIST_WIDTH}px auto no-repeat` }}
				/>
			)}
		</button>
	);
}
