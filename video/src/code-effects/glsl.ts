import type { ParamValues } from "@/params";
import { converter, parse } from "culori";
import type { ParsedCode } from "./parse";
import type { CodeFrame } from "./run";

const VERTEX = `#version 300 es
in vec2 position;
out vec2 vUv;
void main() { vUv = position * 0.5 + 0.5; gl_Position = vec4(position, 0.0, 1.0); }`;

const HEADER = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 codeOutput;
uniform sampler2D codeFrom;
uniform sampler2D codeTo;
uniform float time;
uniform float progress;
uniform float duration;
uniform float ratio;
uniform vec2 resolution;
#define texture2D texture
#define iTime time
#define iResolution vec3(resolution, 1.0)
#define iChannel0 codeFrom
#define iChannel1 codeTo
vec4 tex(vec2 uv) { return texture(codeFrom, uv); }
vec4 getFromColor(vec2 uv) { return texture(codeFrom, uv); }
vec4 getToColor(vec2 uv) { return texture(codeTo, uv); }
#line 1
`;

type Program = { program: WebGLProgram; locations: Map<string, WebGLUniformLocation | null> };

let canvas: OffscreenCanvas | null = null;
let gl: WebGL2RenderingContext | null = null;
let textures: WebGLTexture[] = [];
const programs = new Map<string, Program>();
const toRgb = converter("rgb");

function context(): WebGL2RenderingContext {
	if (gl && !gl.isContextLost()) return gl;
	programs.clear();
	canvas = new OffscreenCanvas(16, 16);
	gl = canvas.getContext("webgl2", { premultipliedAlpha: false, antialias: false, depth: false });
	if (!gl) throw new Error("이 컴퓨터에서는 GLSL 효과를 그릴 수 없습니다(WebGL2 없음).");
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
	const context = gl;
	textures = [0, 1].map((unit) => {
		const texture = context.createTexture();
		context.activeTexture(context.TEXTURE0 + unit);
		context.bindTexture(context.TEXTURE_2D, texture);
		for (const name of [context.TEXTURE_WRAP_S, context.TEXTURE_WRAP_T]) context.texParameteri(context.TEXTURE_2D, name, context.CLAMP_TO_EDGE);
		for (const name of [context.TEXTURE_MIN_FILTER, context.TEXTURE_MAG_FILTER]) context.texParameteri(context.TEXTURE_2D, name, context.LINEAR);
		return texture;
	});
	return gl;
}

function compile(code: string): Program {
	const cached = programs.get(code);
	if (cached) return cached;
	const gl = context();
	// 안내문이 이미 선언해 둔 uniform 을 다시 적은 코드도 받아 줍니다. 줄 번호는 그대로 둡니다.
	const body = code
		.replace(/^\s*#version.*$/gm, "")
		.replace(/^([ \t]*)uniform\s+(?:\w+p\s+)?(?:float|vec2)\s+(?:progress|ratio|time|duration|resolution)\s*;/gm, "$1");
	const main = /\bvec4\s+transition\s*\(/.test(code)
		? "codeOutput = transition(vUv);"
		: /\bvec4\s+effect\s*\(/.test(code)
			? "codeOutput = effect(vUv);"
			: "mainImage(codeOutput, vUv * resolution);";
	const build = (type: number, source: string) => {
		const shader = gl.createShader(type) as WebGLShader;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			const info = (gl.getShaderInfoLog(shader) ?? "").replace(/\0/g, "").trim();
			gl.deleteShader(shader);
			throw new Error(info.replace(/ERROR: \d+:(\d+):/g, "$1번째 줄:"));
		}
		return shader;
	};
	const program = gl.createProgram();
	const shaders = [build(gl.VERTEX_SHADER, VERTEX), build(gl.FRAGMENT_SHADER, `${HEADER}${body}\nvoid main() { ${main} }`)];
	for (const shader of shaders) gl.attachShader(program, shader);
	gl.bindAttribLocation(program, 0, "position");
	gl.linkProgram(program);
	for (const shader of shaders) gl.deleteShader(shader);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "GLSL 연결 실패");
	const built: Program = { program, locations: new Map() };
	// 고치는 동안 쌓인 옛 프로그램을 치웁니다.
	if (programs.size > 60) {
		const [oldest, value] = programs.entries().next().value as [string, Program];
		gl.deleteProgram(value.program);
		programs.delete(oldest);
	}
	programs.set(code, built);
	return built;
}

function colorOf(value: unknown): number[] {
	const color = toRgb(parse(String(value)));
	return color ? [color.r, color.g, color.b, color.alpha ?? 1] : [1, 1, 1, 1];
}

export function runGlsl({ code, parsed, params, frame }: { code: string; parsed: ParsedCode; params: ParamValues; frame: CodeFrame }): ImageBitmap {
	const gl = context();
	const { program, locations } = compile(code);
	const surface = canvas as OffscreenCanvas;
	const { width, height } = frame;
	if (surface.width !== width) surface.width = width;
	if (surface.height !== height) surface.height = height;
	gl.viewport(0, 0, width, height);
	// biome-ignore lint/correctness/useHookAtTopLevel: WebGL 함수이며 React 훅이 아닙니다.
	gl.useProgram(program);
	const at = (name: string) => {
		if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
		return locations.get(name) ?? null;
	};
	[frame.from, frame.to].forEach((source, unit) => {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
		if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
		else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	});
	gl.uniform1i(at("codeFrom"), 0);
	gl.uniform1i(at("codeTo"), 1);
	gl.uniform1f(at("time"), frame.time);
	gl.uniform1f(at("progress"), frame.progress);
	gl.uniform1f(at("duration"), frame.duration);
	gl.uniform1f(at("ratio"), width / height);
	gl.uniform2f(at("resolution"), width, height);
	const defaults = Object.fromEntries(parsed.params.map((param) => [param.key, param.default]));
	for (const { name, type, keys } of parsed.uniforms) {
		const [first, second] = keys.map((key) => params[key] ?? defaults[key]);
		const location = at(name);
		if (type === "float") gl.uniform1f(location, Number(first));
		else if (type === "int") gl.uniform1i(location, Math.round(Number(first)));
		else if (type === "bool") gl.uniform1i(location, first ? 1 : 0);
		else if (type === "vec2") gl.uniform2f(location, Number(first), Number(second));
		else if (type === "ivec2") gl.uniform2i(location, Math.round(Number(first)), Math.round(Number(second)));
		else if (type === "vec3") gl.uniform3fv(location, colorOf(first).slice(0, 3));
		else gl.uniform4fv(location, colorOf(first));
	}
	gl.clearColor(0, 0, 0, 0);
	gl.clear(gl.COLOR_BUFFER_BIT);
	gl.drawArrays(gl.TRIANGLES, 0, 3);
	return surface.transferToImageBitmap();
}
