import { fonts } from "./bundled-fonts.json";

/** 앱에 든 무료 글꼴. 모두 SIL 오픈 폰트 라이선스 1.1 이라 영상, 인쇄, 상업용으로 자유롭게 쓸 수 있습니다. */
export const BUNDLED_FONTS: { group: string; family: string; name: string; picture?: number }[] = [
	{ group: "고딕", family: "Pretendard", name: "프리텐다드" },
	// picture는 이름을 그 글꼴로 그려 둔 그림(font-names.webp)에서 몇 번째 줄인지입니다.
	...fonts.map(({ group, family, name }, picture) => ({ group, family, name, picture })),
];

let registered = false;
/** 이름만 등록해 둡니다. 파일은 그 글꼴을 처음 쓸 때 읽습니다. */
export function registerFonts(): void {
	if (registered) return;
	registered = true;
	for (const { family, files } of fonts) {
		// 빌드할 때 대괄호를 바꾼 이름으로 넣습니다(build/fonts.mjs).
		for (const { file, weight } of files) document.fonts.add(new FontFace(family, `url("./fonts/${file.replace(/[[\]]/g, "-")}")`, { weight, display: "block" }));
	}
}

const pending = new Map<string, Promise<void>>();

/** 캔버스는 읽지 않은 글꼴을 다른 글꼴로 그려 버립니다. 그리기 전에 다 읽힐 때까지 기다립니다. */
export function ensureFont(family: string): Promise<void> {
	let ready = pending.get(family);
	if (!ready) {
		const name = `"${family.replace(/["\\]/g, "\\$&")}"`;
		ready = Promise.all(["400", "700"].map((weight) => document.fonts.load(`${weight} 20px ${name}`, "가A1"))).then(
			() => undefined,
			(error) => console.warn(`글꼴을 읽지 못해 기본 글꼴로 보여 줍니다: ${family}`, error),
		);
		pending.set(family, ready);
	}
	return ready;
}

export const ensureFonts = (families: readonly string[]) => Promise.all(families.map(ensureFont));
