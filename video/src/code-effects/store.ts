import { create } from "zustand";
import { effectsRegistry } from "@/effects/registry";
import { parseCode, type ParsedCode } from "./parse";
import { SAMPLES } from "./samples";

const STORAGE_KEY = "video-code-effects";

export type CodeEntry = {
	type: string;
	code: string;
	/** 앱에 들어 있는 견본이면 true. 고치면 내 효과로 복사됩니다. */
	builtIn: boolean;
	parsed: ParsedCode | null;
	error: string | null;
};

type CodeStore = {
	entries: CodeEntry[];
	/** 코드가 바뀔 때마다 늘어납니다. 미리보기를 다시 그리는 신호입니다. */
	version: number;
	/** 코드 창에 열린 항목. new 는 새로 만들기 */
	editing: { type: string | null; code: string } | null;
};

function toEntry(type: string, code: string, builtIn: boolean): CodeEntry {
	try {
		return { type, code, builtIn, parsed: parseCode(code), error: null };
	} catch (error) {
		return { type, code, builtIn, parsed: null, error: error instanceof Error ? error.message : String(error) };
	}
}

function readSaved(): CodeEntry[] {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
		return Array.isArray(saved) ? saved.filter((item) => typeof item?.type === "string" && typeof item?.code === "string").map((item) => toEntry(item.type, item.code, false)) : [];
	} catch {
		return [];
	}
}

function register(entry: CodeEntry): void {
	if (!entry.parsed) return;
	effectsRegistry.register({
		key: entry.type,
		definition: { type: entry.type, name: entry.parsed.name, keywords: [], params: entry.parsed.params, renderer: { passes: [] }, code: entry.parsed.kind },
	});
}

export const useCodeStore = create<CodeStore>(() => ({
	entries: [...SAMPLES.map(({ type, code }) => toEntry(type, code, true)), ...readSaved()],
	version: 0,
	editing: null,
}));

export function registerCodeEffects(): void {
	for (const entry of useCodeStore.getState().entries) register(entry);
}

export const getCode = (type: string) => useCodeStore.getState().entries.find((entry) => entry.type === type);

function commit(entries: CodeEntry[]): void {
	// 저장이 실패하면(용량 부족 등) 화면만 바뀐 채 남지 않도록 먼저 저장합니다.
	localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.filter((entry) => !entry.builtIn).map(({ type, code }) => ({ type, code }))));
	useCodeStore.setState((state) => ({ entries, version: state.version + 1 }));
}

/** 저장하고 그 효과의 고유 이름을 돌려줍니다. 견본을 고치면 새 항목이 됩니다. */
export function saveCode(type: string | null, code: string): string {
	const { entries } = useCodeStore.getState();
	const existing = entries.find((entry) => entry.type === type && !entry.builtIn);
	const entry = toEntry(existing?.type ?? `my-${crypto.randomUUID()}`, code, false);
	if (!entry.parsed) throw new Error(entry.error ?? "코드를 읽지 못했습니다.");
	if (existing?.parsed && existing.parsed.kind !== entry.parsed.kind) throw new Error("효과와 전환은 서로 바꿔 저장할 수 없습니다. 새로 만들어 주세요.");
	commit(existing ? entries.map((item) => (item === existing ? entry : item)) : [...entries, entry]);
	register(entry);
	return entry.type;
}

/** 파일에 함께 담을, 직접 만든 효과의 코드. 앱에 들어 있는 견본은 빼고 돌려줍니다. */
export const pickOwnCodes = (types: readonly string[]) => useCodeStore.getState().entries.filter((entry) => !entry.builtIn && types.includes(entry.type)).map(({ type, code }) => ({ type, code }));

/** 다른 컴퓨터에서 온 효과 코드를 같은 이름으로 넣습니다. 이미 있거나, 직접 만든 효과의 이름(my-)이 아니거나, 읽을 수 없는 코드는 넣지 않습니다. */
export function installCodes(codes: readonly { type: string; code: string }[]): void {
	const added = codes
		.filter(({ type }) => type.startsWith("my-") && !getCode(type) && !effectsRegistry.has(type))
		.map(({ type, code }) => toEntry(type, code, false))
		.filter((entry) => entry.parsed);
	if (added.length === 0) return;
	commit([...useCodeStore.getState().entries, ...added]);
	added.forEach(register);
}

export function removeCode(type: string): void {
	commit(useCodeStore.getState().entries.filter((entry) => entry.builtIn || entry.type !== type));
}

export function reportCodeError(type: string, error: string | null): void {
	const { entries } = useCodeStore.getState();
	const entry = entries.find((item) => item.type === type);
	if (!entry || entry.error === error) return;
	useCodeStore.setState({ entries: entries.map((item) => (item === entry ? { ...item, error } : item)) });
}

export const editCode = (type: string | null, code: string) => useCodeStore.setState({ editing: { type, code } });
export const closeEditor = () => useCodeStore.setState({ editing: null });
