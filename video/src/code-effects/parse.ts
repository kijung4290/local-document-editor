import type { ParamDefinition } from "@/params";

export type CodeKind = "effect" | "transition";
export type CodeLanguage = "glsl" | "js";

/** GLSL uniform 하나. `keys`는 화면에 보이는 설정값 이름입니다(vec2 는 둘로 나뉨). */
export type CodeUniform = { name: string; type: string; keys: string[] };

export type ParsedCode = {
	name: string;
	kind: CodeKind;
	language: CodeLanguage;
	params: ParamDefinition[];
	uniforms: CodeUniform[];
};

const BUILT_IN_UNIFORMS = new Set(["progress", "ratio", "time", "duration", "resolution", "from", "to"]);

const toHex = (values: number[]) =>
	`#${values
		.map((value) =>
			Math.round(Math.min(1, Math.max(0, value)) * 255)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;

/** "0.5 [0, 1] 강도" 처럼 적은 설명에서 기본값, 범위, 이름을 꺼냅니다. */
function readSpec(text: string): { value: string; min?: number; max?: number; label: string } {
	let rest = text.trim();
	const value = rest.match(/^("[^"]*"|(?:b|i)?vec[234]\s*\([^)]*\)|#[0-9a-f]{3,8}|[^\s;[]+)/i)?.[0] ?? "";
	rest = rest.slice(value.length).replace(/^\s*;/, "");
	const range = rest.match(/\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/);
	if (range) rest = rest.replace(range[0], "");
	return {
		value,
		min: range ? Number(range[1]) : undefined,
		max: range ? Number(range[2]) : undefined,
		label: rest.trim(),
	};
}

function numberParam(key: string, value: number, spec: ReturnType<typeof readSpec>, integer = false, suffix = ""): ParamDefinition {
	const initial = Number.isFinite(value) ? value : 0;
	const min = spec.min ?? Math.min(0, initial * 2);
	const max = spec.max ?? (initial === 0 ? 1 : Math.max(1, Math.abs(initial) * 4));
	return {
		key,
		label: (spec.label || key) + suffix,
		type: "number",
		default: initial,
		min,
		max,
		step: integer ? 1 : max - min > 20 ? 0.1 : 0.01,
	};
}

const vectorNumbers = (value: string) => {
	const inner = value.match(/\(([^)]*)\)/)?.[1];
	return inner ? inner.split(",").map(Number) : [Number(value)];
};

function readUniforms(code: string): { params: ParamDefinition[]; uniforms: CodeUniform[] } {
	const params: ParamDefinition[] = [];
	const uniforms: CodeUniform[] = [];
	const pattern = /^[ \t]*uniform\s+(?:(?:low|medium|high)p\s+)?(\w+)\s+(\w+)\s*(?:\/\*\s*=?\s*(.*?)\*\/)?\s*;[ \t]*(?:\/\/\s*=?\s*(.*))?$/gm;
	for (const [, type, name, inline, trailing] of code.matchAll(pattern)) {
		if (BUILT_IN_UNIFORMS.has(name)) continue;
		const spec = readSpec(inline ?? trailing ?? "");
		if (type === "float" || type === "int") {
			params.push(numberParam(name, Number(spec.value || 0), spec, type === "int"));
			uniforms.push({ name, type, keys: [name] });
		} else if (type === "bool") {
			params.push({ key: name, label: spec.label || name, type: "boolean", default: spec.value === "true" });
			uniforms.push({ name, type, keys: [name] });
		} else if (type === "vec2" || type === "ivec2") {
			const [x = 0, y = x] = vectorNumbers(spec.value || "0");
			params.push(numberParam(`${name}_x`, x, spec, type === "ivec2", " X"), numberParam(`${name}_y`, y, spec, type === "ivec2", " Y"));
			uniforms.push({ name, type, keys: [`${name}_x`, `${name}_y`] });
		} else if (type === "vec3" || type === "vec4") {
			const size = type === "vec3" ? 3 : 4;
			let color = spec.value;
			if (!color.startsWith("#")) {
				const numbers = vectorNumbers(color || "1");
				color = toHex(Array.from({ length: size }, (_, index) => numbers[index] ?? numbers[0] ?? 1));
			}
			params.push({ key: name, label: spec.label || name, type: "color", default: color });
			uniforms.push({ name, type, keys: [name] });
		} else {
			throw new Error(`uniform ${type} ${name}: 지원하지 않는 종류입니다. float, int, bool, vec2, vec3, vec4 를 쓸 수 있습니다.`);
		}
	}
	return { params, uniforms };
}

function readScriptParams(code: string): ParamDefinition[] {
	return [...code.matchAll(/^[ \t]*\/\/\s*@param\s+(\w+)\s+(.*)$/gm)].map(([, key, text]) => {
		const spec = readSpec(text);
		const label = spec.label || key;
		if (spec.value.startsWith("#")) return { key, label, type: "color", default: spec.value };
		if (spec.value.startsWith('"')) return { key, label, type: "text", default: spec.value.slice(1, -1), keyframable: false };
		if (spec.value === "true" || spec.value === "false") return { key, label, type: "boolean", default: spec.value === "true" };
		return numberParam(key, Number(spec.value), spec);
	});
}

/** 코드 맨 위 주석과 함수 이름만 보고 종류와 설정값을 정합니다. */
export function parseCode(code: string): ParsedCode {
	const tag = (key: string) => code.match(new RegExp(`^[ \\t]*//\\s*@${key}\\s+(.+)$`, "m"))?.[1].trim();
	const name = tag("name") ?? "이름 없는 효과";
	if (/\bvec4\s+transition\s*\(/.test(code)) return { name, kind: "transition", language: "glsl", ...readUniforms(code) };
	if (/\bvec4\s+effect\s*\(|\bvoid\s+mainImage\s*\(/.test(code)) return { name, kind: "effect", language: "glsl", ...readUniforms(code) };
	if (/\bfunction\s+draw\s*\(|\bdraw\s*=/.test(code)) {
		return {
			name,
			kind: tag("type") === "transition" ? "transition" : "effect",
			language: "js",
			params: readScriptParams(code),
			uniforms: [],
		};
	}
	throw new Error("vec4 effect(vec2 uv), vec4 transition(vec2 uv), function draw({ ... }) 중 하나가 있어야 합니다.");
}
