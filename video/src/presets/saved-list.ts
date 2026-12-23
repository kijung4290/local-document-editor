import { create } from "zustand";
import { installCodes, pickOwnCodes } from "@/code-effects/store";

/** 이 컴퓨터에 이름 붙여 저장해 두는 목록(프리셋, 템플릿). 형식이 맞지 않는 항목은 버립니다. */
export function createSavedList<T extends { id: string }>(storageKey: string, isValid: (value: unknown) => value is T) {
	const read = (): T[] => {
		try {
			const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
			return Array.isArray(saved) ? saved.filter(isValid) : [];
		} catch {
			return [];
		}
	};
	const useList = create<{ items: T[] }>(() => ({ items: read() }));
	const commit = (items: T[]) => {
		// 저장이 실패하면(용량 부족 등) 화면에만 남지 않도록 먼저 저장합니다.
		localStorage.setItem(storageKey, JSON.stringify(items));
		useList.setState({ items });
	};
	return {
		useList,
		add: (item: T) => commit([...useList.getState().items, item]),
		remove: (id: string) => commit(useList.getState().items.filter((item) => item.id !== id)),
	};
}

/** 다른 컴퓨터로 옮길 때 쓰는 파일. 종류를 적어 다른 파일을 잘못 열지 않게 하고, 직접 만든 효과(types)는 코드도 담습니다. */
export function toFile(kind: string, item: object, types: readonly string[]): Blob {
	return new Blob([JSON.stringify({ kind, version: 1, item, codes: pickOwnCodes(types) }, null, 2)], { type: "application/json" });
}

export function fromFile<T extends { id: string }>(kind: string, text: string, isValid: (value: unknown) => value is T): T {
	let parsed: { kind?: unknown; item?: unknown; codes?: unknown } | null = null;
	try {
		parsed = JSON.parse(text);
	} catch {}
	if (parsed?.kind !== kind || !isValid(parsed.item)) throw new Error("이 앱에서 저장한 파일이 아니거나 내용이 손상됐습니다.");
	if (Array.isArray(parsed.codes)) installCodes(parsed.codes.filter((entry) => typeof entry?.type === "string" && typeof entry.code === "string"));
	return { ...parsed.item, id: crypto.randomUUID() };
}
