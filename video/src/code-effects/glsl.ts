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

const toRgb = converter("rgb");

/** 안내문이 이미 선언해 둔 uniform 을 다시 적은 코드도 받아 줍니다. 줄 번호는 그대로 둡니다. */
function buildFragment(code: string): string {
	const body = code
		.replace(/^\s*#version.*$/gm, "")
		.replace(/^([ \t]*)uniform\s+(?:\w+p\s+)?(?:float|vec2)\s+(?:progress|ratio|time|duration|resolution)\s*;/gm, "$1");
	const main = /\bvec4\s+transition\s*\(/.test(code)
		? "codeOutput = transition(vUv);"
		: /\bvec4\s+effect\s*\(/.test(code)
			? "codeOutput = effect(vUv);"
			: "mainImage(codeOutput, vUv * resolution);";
	// 투명한 곳에 남은 색은 버립니다. 다음 효과가 둘레의 색을 섞을 때 지운 배경색이 배어 나옵니다.
	return `${HEADER}${body}\nvoid main() { ${main} if (codeOutput.a < 0.002) codeOutput = vec4(0.0); }`;
}

export type GlslStep = { code: string; parsed: ParsedCode; params: ParamValues };
type Surface = { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number };

/** WebGL 캔버스 하나. 크기가 다른 그림이 번갈아 쓰면 매번 새로 잡아야 하므로 편집 화면과 견본 그림이 따로 씁니다. */
export class GlslRunner {
	private canvas: OffscreenCanvas | null = null;
	private gl: WebGL2RenderingContext | null = null;
	private programs = new Map<string, Program | Error>();
	private blank: WebGLTexture | null = null;
	/** 앞 그림과 뒤 그림 */
	private inputs: Surface[] = [];
	/** 효과를 이어 걸 때 번갈아 그리는 두 장 */
	private targets: Surface[] = [];

	/** 효과를 차례로 입힙니다. 중간 그림은 GPU 안에 두고 마지막 그림만 `paint`에 넘깁니다. 받은 자리에서 바로 옮겨 그려야 합니다. */
	run(steps: GlslStep[], frame: CodeFrame, paint: (image: OffscreenCanvas) => void): void {
		const gl = this.context();
		const canvas = this.canvas as OffscreenCanvas;
		const programs = steps.map(({ code }) => this.compile(gl, code));
		const { width, height } = frame;
		if (canvas.width !== width) canvas.width = width;
		if (canvas.height !== height) canvas.height = height;
		gl.viewport(0, 0, width, height);

		const [from, to] = [frame.from, frame.to].map((source, unit) => {
			if (!source) return this.blank;
			this.store(gl, this.inputs[unit], source.width, source.height, source);
			return this.inputs[unit].texture;
		});
		if (steps.length > 1) for (const target of this.targets) this.store(gl, target, width, height, null);

		let input = from;
		steps.forEach((step, index) => {
			const target = index < steps.length - 1 ? this.targets[index % 2] : null;
			gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
			[input, to].forEach((texture, unit) => {
				gl.activeTexture(gl.TEXTURE0 + unit);
				gl.bindTexture(gl.TEXTURE_2D, texture);
			});
			drawStep(gl, programs[index], step, frame);
			if (target) input = target.texture;
		});
		if (gl.isContextLost()) throw new Error("그래픽 장치와 연결이 끊겼습니다.");
		paint(canvas);
	}

	private context(): WebGL2RenderingContext {
		if (this.gl && !this.gl.isContextLost()) return this.gl;
		this.programs.clear();
		this.canvas = new OffscreenCanvas(16, 16);
		const gl = this.canvas.getContext("webgl2", { premultipliedAlpha: false, antialias: false, depth: false });
		this.gl = gl;
		if (!gl) throw new Error("이 컴퓨터에서는 GLSL 효과를 그릴 수 없습니다(WebGL2 없음).");
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		// 올릴 때 한 번 뒤집어 두면 이어 그리는 동안에는 방향이 바뀌지 않습니다.
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
		const [blank, ...surfaces] = Array.from({ length: 5 }, () => createSurface(gl));
		this.store(gl, blank, 1, 1, null);
		this.blank = blank.texture;
		this.inputs = surfaces.slice(0, 2);
		this.targets = surfaces.slice(2);
		return gl;
	}

	/** 크기가 같으면 잡아 둔 자리에 덮어씁니다. */
	private store(gl: WebGL2RenderingContext, surface: Surface, width: number, height: number, source: OffscreenCanvas | null): void {
		const same = surface.width === width && surface.height === height;
		if (same && !source) return;
		gl.bindTexture(gl.TEXTURE_2D, surface.texture);
		if (!source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
		else if (same) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
		else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
		Object.assign(surface, { width, height });
	}

	private compile(gl: WebGL2RenderingContext, code: string): Program {
		let program = this.programs.get(code);
		if (!program) {
			try {
				program = buildProgram(gl, code);
			} catch (error) {
				program = error instanceof Error ? error : new Error(String(error));
			}
			// 고치는 동안 쌓인 옛 프로그램을 치웁니다.
			if (this.programs.size > 60) {
				const [oldest, value] = this.programs.entries().next().value as [string, Program | Error];
				if (!(value instanceof Error)) gl.deleteProgram(value.program);
				this.programs.delete(oldest);
			}
			this.programs.set(code, program);
		}
		if (program instanceof Error) throw program;
		return program;
	}
}

function createSurface(gl: WebGL2RenderingContext): Surface {
	const texture = gl.createTexture();
	const framebuffer = gl.createFramebuffer();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
	for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR);
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
	return { texture, framebuffer, width: 0, height: 0 };
}

function buildProgram(gl: WebGL2RenderingContext, code: string): Program {
	const build = (type: number, source: string) => {
		const shader = gl.createShader(type) as WebGLShader;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			const info = (gl.getShaderInfoLog(shader) ?? "").replace(/\0/g, "").trim();
			gl.deleteShader(shader);
			throw new Error(info.replace(/ERROR: \d+:(\d+):/g, "$1번째 줄:") || "그래픽 장치가 셰이더를 받지 않습니다.");
		}
		return shader;
	};
	const program = gl.createProgram();
	const shaders = [build(gl.VERTEX_SHADER, VERTEX), build(gl.FRAGMENT_SHADER, buildFragment(code))];
	for (const shader of shaders) gl.attachShader(program, shader);
	gl.bindAttribLocation(program, 0, "position");
	gl.linkProgram(program);
	for (const shader of shaders) gl.deleteShader(shader);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "GLSL 연결 실패");
	return { program, locations: new Map() };
}

function colorOf(value: unknown): number[] {
	const color = toRgb(parse(String(value)));
	return color ? [color.r, color.g, color.b, color.alpha ?? 1] : [1, 1, 1, 1];
}

function drawStep(gl: WebGL2RenderingContext, { program, locations }: Program, { parsed, params }: GlslStep, frame: CodeFrame): void {
	const { width, height } = frame;
	// biome-ignore lint/correctness/useHookAtTopLevel: WebGL 함수이며 React 훅이 아닙니다.
	gl.useProgram(program);
	const at = (name: string) => {
		if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
		return locations.get(name) ?? null;
	};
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
}
