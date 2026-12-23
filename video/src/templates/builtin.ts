import type { ElementAnimations, ScalarAnimationChannel } from "@/animation/types";
import type { ParamValues } from "@/params";
import { channel } from "@/presets/builtin";
import type { ClipTransition, CreateTimelineElement } from "@/timeline";
import { buildGraphicElement, buildTextElement } from "@/timeline/element-utils";
import { roundMediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";
import type { Template } from "./template";

const CANVAS = { width: 1920, height: 1080 };
const LENGTH = 5;
const INDIGO = "#4255c9";
const NIGHT = "#1b1f27";
const PAPER = "#ffffff";
const YELLOW = "#ffd43b";
const ticks = (seconds: number) => roundMediaTime({ time: seconds * TICKS_PER_SECOND });

type Moves = { x?: ScalarAnimationChannel; y?: ScalarAnimationChannel; scaleX?: ScalarAnimationChannel; scaleY?: ScalarAnimationChannel; opacity?: ScalarAnimationChannel };
type Placed = { x: number; y: number; delay?: number; moves?: Moves };

/** 사라질 때는 클립 끝에 붙는 전환을 씁니다. 묶음의 길이를 바꿔도 늘 끝에서 사라집니다. */
const fadeOut = (): ClipTransition => ({ type: "code-fade", params: {}, duration: ticks(0.4) });

function place(element: CreateTimelineElement, name: string, { delay = 0, moves = {} }: Placed): CreateTimelineElement {
	const animations: ElementAnimations = {
		...(moves.x && { "transform.positionX": moves.x }),
		...(moves.y && { "transform.positionY": moves.y }),
		...(moves.scaleX && { "transform.scaleX": moves.scaleX }),
		...(moves.scaleY && { "transform.scaleY": moves.scaleY }),
		...(moves.opacity && { opacity: moves.opacity }),
	};
	return { ...element, name, startTime: ticks(delay), duration: ticks(LENGTH - delay), animations, transitionOut: fadeOut() } as CreateTimelineElement;
}

/** size 는 1080 높이 화면에서의 픽셀입니다. */
function text(name: string, content: string, at: Placed & { size: number; color?: string; bold?: boolean; align?: "left" | "center" | "right"; box?: string; round?: number; pad?: [x: number, y: number] }): CreateTimelineElement {
	const params: ParamValues = {
		content,
		fontFamily: "Pretendard",
		fontSize: (at.size * 90) / CANVAS.height,
		fontWeight: at.bold ? "bold" : "normal",
		color: at.color ?? PAPER,
		textAlign: at.align ?? "center",
		"transform.positionX": at.x,
		"transform.positionY": at.y,
		...(at.box && {
			"background.enabled": true,
			"background.color": at.box,
			"background.cornerRadius": at.round ?? 0,
			// 배경 여백은 글자 크기 15를 기준으로 적힌 값입니다.
			"background.paddingX": ((at.pad?.[0] ?? 28) * 15 * CANVAS.height) / (at.size * 90),
			"background.paddingY": ((at.pad?.[1] ?? 14) * 15 * CANVAS.height) / (at.size * 90),
		}),
	};
	return place(buildTextElement({ raw: { name, params }, startTime: ZERO_MEDIA_TIME }), name, at);
}

/** 도형은 화면의 짧은 변 길이로 그려지므로 원하는 픽셀을 배율로 바꿉니다. */
const px = (pixels: number) => pixels / CANVAS.height;
function box(name: string, at: Placed & { width: number; height: number; fill: string; opacity?: number; shape?: string }): CreateTimelineElement {
	const params = { fill: at.fill, opacity: at.opacity ?? 1, "transform.positionX": at.x, "transform.positionY": at.y, "transform.scaleX": px(at.width), "transform.scaleY": px(at.height) };
	return place(buildGraphicElement({ definitionId: at.shape ?? "rectangle", name, startTime: ZERO_MEDIA_TIME, params }), name, at);
}

const OUT = [0.16, 1, 0.3, 1] as [number, number, number, number];
const appear = (seconds = 0.35) => channel([[0, 0], [seconds, 1]]);
const from = (rest: number, distance: number, seconds = 0.7) => channel([[0, rest + distance], [seconds, rest]], OUT);
const template = (id: string, name: string, layers: CreateTimelineElement[]): Template => ({ id, name, canvas: CANVAS, items: layers.map((element, track) => ({ track, element })) });

let cached: Template[] | null = null;
/** 앱에 들어 있는 템플릿. 1920×1080 으로 그리고, 넣을 때 화면 크기에 맞춥니다. 목록의 앞이 위에 놓입니다. */
export const builtInTemplates = (): Template[] =>
	(cached ??= [
		template("name-tag", "이름표", [
			text("이름", "홍길동", { x: -790, y: 330, size: 64, bold: true, align: "left", box: INDIGO, moves: { x: from(-790, -260), opacity: appear() } }),
			text("직책", "사회복지사", { x: -790, y: 424, size: 38, color: NIGHT, align: "left", box: PAPER, pad: [28, 12], delay: 0.15, moves: { x: from(-790, -260), opacity: appear() } }),
		]),
		template("title", "제목 화면", [
			text("제목", "제목을 적으세요", { x: 0, y: -50, size: 120, bold: true, moves: { y: from(-50, 90, 0.8), opacity: appear(0.4) } }),
			text("부제목", "부제목이나 날짜", { x: 0, y: 110, size: 46, delay: 0.35, moves: { y: from(110, 40), opacity: appear(0.4) } }),
			box("강조 선", { x: 0, y: 42, width: 260, height: 8, fill: YELLOW, delay: 0.2, moves: { scaleX: channel([[0, 0.01], [0.6, px(260)]], OUT) } }),
			box("어두운 바탕", { x: 0, y: 0, width: 1920, height: 1080, fill: NIGHT, opacity: 0.6, moves: { opacity: channel([[0, 0], [0.5, 0.6]]) } }),
		]),
		template("chapter", "장 제목", [
			text("번호", "1", { x: -700, y: -60, size: 210, bold: true, color: YELLOW, align: "left", moves: { y: from(-60, 120, 0.8), opacity: appear() } }),
			text("장 제목", "이번 장의 제목", { x: -700, y: 110, size: 84, bold: true, align: "left", delay: 0.15, moves: { x: from(-700, -140), opacity: appear() } }),
			box("바탕", { x: 0, y: 0, width: 1920, height: 1080, fill: INDIGO, moves: { opacity: appear(0.4) } }),
		]),
		template("point", "강조 문구", [
			text("강조 문구", "꼭 기억해 주세요!", {
				x: 0, y: 360, size: 72, bold: true, color: NIGHT, box: YELLOW, round: 30, pad: [44, 22],
				moves: { scaleX: channel([[0, 0.5], [0.25, 1.1], [0.45, 1]], [0.45, 0, 0.55, 1]), scaleY: channel([[0, 0.5], [0.25, 1.1], [0.45, 1]], [0.45, 0, 0.55, 1]), opacity: appear(0.15) },
			}),
		]),
		template("notice", "위쪽 안내 띠", [
			text("안내 글", "안내할 내용을 적으세요", { x: 0, y: -478, size: 48, bold: true, delay: 0.2, moves: { opacity: appear() } }),
			box("띠", { x: 0, y: -478, width: 1920, height: 124, fill: INDIGO, moves: { y: from(-478, -130, 0.6) } }),
		]),
		template("quote", "인용문", [
			text("인용문", "마음에 남은 한마디를\n이곳에 적어 보세요", { x: 0, y: -20, size: 76, bold: true, moves: { y: from(-20, 60, 0.9), opacity: appear(0.6) } }),
			text("말한 사람", "- 참여자 이야기", { x: 0, y: 170, size: 42, color: YELLOW, delay: 0.5, moves: { opacity: appear(0.5) } }),
			text("따옴표", "“", { x: 0, y: -210, size: 220, bold: true, color: YELLOW, moves: { opacity: appear(0.6) } }),
			box("어두운 바탕", { x: 0, y: 0, width: 1920, height: 1080, fill: NIGHT, opacity: 0.7, moves: { opacity: channel([[0, 0], [0.5, 0.7]]) } }),
		]),
		template("ending", "마무리 화면", [
			text("인사말", "함께해 주셔서 고맙습니다", { x: 0, y: -60, size: 88, bold: true, color: NIGHT, moves: { y: from(-60, 80, 0.8), opacity: appear(0.4) } }),
			text("기관 이름", "기관 이름을 적으세요", { x: 0, y: 90, size: 50, color: INDIGO, delay: 0.3, moves: { opacity: appear(0.4) } }),
			text("연락처", "전화번호나 누리집 주소", { x: 0, y: 170, size: 38, color: "#5b6472", delay: 0.45, moves: { opacity: appear(0.4) } }),
			box("밝은 바탕", { x: 0, y: 0, width: 1920, height: 1080, fill: "#eceef2", moves: { opacity: appear(0.4) } }),
		]),
	]);
