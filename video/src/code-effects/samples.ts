/** 앱에 들어 있는 견본. 화면에서 열어 보고 고쳐 쓰는 출발점이기도 합니다. */
export const SAMPLES: { type: string; code: string }[] = [
	{
		type: "code-color",
		code: `// @name 색 보정
uniform float exposure; // = 0 [-1, 1] 밝기
uniform float contrast; // = 0 [-1, 1] 대비
uniform float saturation; // = 0 [-1, 1] 채도
uniform float warmth; // = 0 [-1, 1] 색온도 (왼쪽 푸르게, 오른쪽 따뜻하게)

vec4 effect(vec2 uv) {
  vec4 c = tex(uv);
  vec3 color = c.rgb * exp2(exposure * 1.5);
  color *= 1.0 + warmth * vec3(0.18, 0.02, -0.2);
  color = (color - 0.5) * (contrast < 0.0 ? 1.0 + contrast : 1.0 + contrast * 2.0) + 0.5;
  float gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(gray), color, 1.0 + saturation);
  return vec4(clamp(color, 0.0, 1.0), c.a);
}`,
	},
	{
		type: "code-mono",
		code: `// @name 한 가지 색 (흑백)
uniform float amount; // = 1 [0, 1] 세기
uniform vec3 tint; // = #ffffff 색조

vec4 effect(vec2 uv) {
  vec4 c = tex(uv);
  float gray = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  return vec4(mix(c.rgb, gray * tint, amount), c.a);
}`,
	},
	{
		type: "code-vignette",
		code: `// @name 가장자리 어둡게
uniform float amount; // = 0.6 [0, 1] 세기
uniform float size; // = 0.5 [0, 1] 밝은 부분 크기

vec4 effect(vec2 uv) {
  vec4 c = tex(uv);
  float d = length(uv - 0.5) * 1.414;
  float shade = smoothstep(size, size + 0.7, d);
  return vec4(c.rgb * (1.0 - shade * amount), c.a);
}`,
	},
	{
		type: "code-sharpen",
		code: `// @name 선명하게
uniform float amount; // = 0.6 [0, 3] 세기

vec4 effect(vec2 uv) {
  vec2 p = 1.0 / resolution;
  vec4 c = tex(uv);
  vec3 around = (tex(uv + vec2(p.x, 0.0)).rgb + tex(uv - vec2(p.x, 0.0)).rgb + tex(uv + vec2(0.0, p.y)).rgb + tex(uv - vec2(0.0, p.y)).rgb) / 4.0;
  return vec4(clamp(c.rgb + (c.rgb - around) * amount, 0.0, 1.0), c.a);
}`,
	},
	{
		type: "code-shake",
		code: `// @name 카메라 흔들림
uniform float strength; // = 0.5 [0, 2] 세기
uniform float speed; // = 8 [1, 30] 속도

float wave(float t, float seed) {
  return sin(t * 1.7 + seed) * 0.5 + sin(t * 2.9 + seed * 2.3) * 0.3 + sin(t * 5.3 + seed * 4.1) * 0.2;
}

vec4 effect(vec2 uv) {
  float t = time * speed;
  float zoom = 1.0 + strength * 0.06; // 흔들려도 가장자리가 비지 않게 조금 키웁니다
  vec2 p = (uv - 0.5) * vec2(ratio, 1.0);
  float angle = wave(t, 9.0) * strength * 0.015;
  p = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * p / zoom;
  p += vec2(wave(t, 1.0), wave(t, 5.0)) * strength * 0.02;
  return tex(p / vec2(ratio, 1.0) + 0.5);
}`,
	},
	{
		type: "code-zoom",
		code: `// @name 천천히 다가가기
uniform float start; // = 1.0 [0.5, 3] 처음 크기
uniform float finish; // = 1.25 [0.5, 3] 마지막 크기
uniform vec2 center; // = vec2(0.5, 0.5) [0, 1] 중심

vec4 effect(vec2 uv) {
  float t = smoothstep(0.0, 1.0, progress);
  vec2 p = (uv - center) / mix(start, finish, t) + center;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return vec4(0.0);
  return tex(p);
}`,
	},
	{
		type: "code-glow",
		code: `// @name 빛 번짐
uniform float amount; // = 0.8 [0, 2] 밝기
uniform float radius; // = 24 [1, 80] 번지는 크기
uniform float threshold; // = 0.55 [0, 1] 밝은 부분 기준

vec4 effect(vec2 uv) {
  vec4 base = tex(uv);
  vec3 glow = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 48; i++) {
    float n = float(i) + 0.5;
    float r = sqrt(n / 48.0);
    float a = n * 2.39996; // 황금각: 고르게 흩어집니다
    vec4 c = tex(uv + vec2(cos(a), sin(a)) * r * radius / resolution);
    float light = smoothstep(threshold, 1.0, dot(c.rgb, vec3(0.299, 0.587, 0.114)));
    float w = 1.0 - r * 0.7;
    glow += c.rgb * light * w;
    total += w;
  }
  return vec4(base.rgb + glow / total * amount * 2.0, base.a);
}`,
	},
	{
		type: "code-glitch",
		code: `// @name 글리치
uniform float amount; // = 0.5 [0, 1] 세기
uniform float speed; // = 12 [1, 30] 속도

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec4 effect(vec2 uv) {
  float tick = floor(time * speed);
  float on = step(1.0 - amount * 0.8, hash(vec2(tick, 3.0)));
  float row = floor(uv.y * mix(8.0, 40.0, hash(vec2(tick, 7.0))));
  float shift = (hash(vec2(row, tick)) - 0.5) * 0.2 * amount * on * step(0.6, hash(vec2(row, tick + 9.0)));
  vec2 p = vec2(uv.x + shift, uv.y);
  float split = 0.012 * amount * on + 0.001;
  vec4 c = tex(p);
  return vec4(tex(p + vec2(split, 0.0)).r, c.g, tex(p - vec2(split, 0.0)).b, c.a);
}`,
	},
	{
		type: "code-film",
		code: `// @name 옛날 필름
uniform float grain; // = 0.25 [0, 1] 거친 정도
uniform float fade; // = 0.6 [0, 1] 색 바램
uniform float vignette; // = 0.6 [0, 1] 가장자리 어둡게

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec4 effect(vec2 uv) {
  float tick = floor(time * 18.0);
  vec4 c = tex(uv + vec2(0.0, (hash(vec2(tick, 1.0)) - 0.5) * 0.004));
  float g = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  vec3 sepia = vec3(g * 1.08 + 0.04, g * 0.95 + 0.02, g * 0.74);
  vec3 color = mix(c.rgb, sepia, fade);
  color += (hash(uv * resolution + tick) - 0.5) * grain * 0.5;
  color *= 1.0 - vignette * smoothstep(0.35, 0.85, length(uv - 0.5));
  color *= 0.96 + 0.04 * hash(vec2(tick, 5.0));
  return vec4(color, c.a);
}`,
	},
	{
		type: "code-mosaic",
		code: `// @name 모자이크
uniform float strength; // = 40 [1, 100] 강도
uniform float areaX; // = 50 [0, 100] 가로 위치 (%)
uniform float areaY; // = 50 [0, 100] 세로 위치 (%)
uniform float areaW; // = 30 [1, 100] 너비 (%)
uniform float areaH; // = 40 [1, 100] 높이 (%)
uniform bool oval; // = false 둥글게

vec4 effect(vec2 uv) {
  vec2 p = (vec2(uv.x, 1.0 - uv.y) - vec2(areaX, areaY) / 100.0) / (vec2(areaW, areaH) / 200.0);
  float edge = oval ? length(p) : max(abs(p.x), abs(p.y));
  if (edge > 1.0) return tex(uv);

  // 강도가 셀수록 칸이 커집니다. 칸은 가로세로가 같은 정사각형입니다.
  float size = mix(0.008, 0.2, strength / 100.0);
  vec2 cell = ratio > 1.0 ? vec2(size / ratio, size) : vec2(size, size * ratio);
  vec2 corner = floor(uv / cell) * cell;
  vec4 sum = vec4(0.0);
  for (int y = 0; y < 6; y++) {
    for (int x = 0; x < 6; x++) {
      sum += tex(clamp(corner + (vec2(x, y) + 0.5) / 6.0 * cell, 0.0, 1.0));
    }
  }
  return sum / 36.0;
}`,
	},
	{
		type: "code-key",
		code: `// @name 배경색 지우기 (크로마키)
uniform vec3 key; // = #00b140 지울 색
uniform float range; // = 0.18 [0, 0.6] 범위
uniform float soft; // = 0.08 [0.001, 0.4] 부드럽게

vec2 chroma(vec3 c) {
  return vec2(-0.169 * c.r - 0.331 * c.g + 0.5 * c.b, 0.5 * c.r - 0.419 * c.g - 0.081 * c.b);
}

vec4 effect(vec2 uv) {
  vec4 c = tex(uv);
  float d = distance(chroma(c.rgb), chroma(key));
  float keep = smoothstep(range, range + soft, d);
  // 가장자리에 비친 배경색을 덜어 냅니다
  float spill = max(0.0, c.g - max(c.r, c.b)) * step(max(key.r, key.b), key.g);
  c.g -= spill;
  return vec4(c.rgb, c.a * keep);
}`,
	},
	{
		type: "code-wave",
		code: `// @name 물결
uniform float amount; // = 0.015 [0, 0.1] 크기
uniform float count; // = 12 [1, 60] 물결 수
uniform float speed; // = 3 [0, 20] 속도

vec4 effect(vec2 uv) {
  uv.x += sin(uv.y * count + time * speed) * amount;
  uv.y += cos(uv.x * count * 0.8 + time * speed * 0.9) * amount;
  return tex(uv);
}`,
	},
	{
		type: "code-sweep",
		code: `// @name 빛 훑기
uniform vec3 light; // = #ffffff 빛 색
uniform float width; // = 0.12 [0.01, 0.5] 폭
uniform float every; // = 2.5 [0.5, 10] 되풀이(초)
uniform float strength; // = 0.7 [0, 2] 밝기

vec4 effect(vec2 uv) {
  vec4 c = tex(uv);
  float t = fract(time / every) * 2.2 - 0.6;
  float d = abs(uv.x + (uv.y - 0.5) * 0.35 - t);
  return vec4(c.rgb + light * smoothstep(width, 0.0, d) * strength * c.a, c.a);
}`,
	},
	{
		type: "code-title",
		code: `// @name 자막 바 (움직이는 이름표)
// @param title "이름을 적으세요" 큰 글자
// @param subtitle "직책이나 설명" 작은 글자
// @param color #5b5bd6 바탕색
// @param left 0.06 [0, 0.8] 왼쪽 여백
// @param bottom 0.12 [0, 0.8] 아래 여백

function draw({ ctx, source, width, height, time, duration, params, ease, clamp }) {
  ctx.drawImage(source, 0, 0);
  const inT = ease(clamp(time / 0.7));
  const outT = ease(clamp((duration - time) / 0.5));
  const show = Math.min(inT, outT);
  const size = height * 0.055;
  const font = (px, bold) => \`\${bold ? 700 : 400} \${px}px "Pretendard", "Malgun Gothic", sans-serif\`;
  ctx.font = font(size, true);
  const w1 = ctx.measureText(params.title).width;
  ctx.font = font(size * 0.6, false);
  const w2 = ctx.measureText(params.subtitle).width;
  const w = Math.max(w1, w2) + size * 1.6;
  const h = size * 2.7;
  const x = width * params.left;
  const y = height * (1 - params.bottom) - h;
  // 상자가 왼쪽에서 펼쳐지고, 글자는 조금 늦게 올라옵니다
  ctx.beginPath();
  ctx.roundRect(x, y, w * show, h, size * 0.35);
  ctx.fillStyle = params.color;
  ctx.fill();
  ctx.clip();
  const late = Math.min(ease(clamp((time - 0.3) / 0.6)), outT);
  ctx.globalAlpha = late;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.font = font(size, true);
  ctx.fillText(params.title, x + size * 0.8, y + h * 0.37 + (1 - late) * size);
  ctx.font = font(size * 0.6, false);
  ctx.fillText(params.subtitle, x + size * 0.8, y + h * 0.74 + (1 - late) * size);
}`,
	},
	{
		type: "code-confetti",
		code: `// @name 색종이
// @param count 120 [10, 500] 개수
// @param size 1 [0.3, 4] 크기
// @param speed 1 [0.2, 4] 속도

function draw({ ctx, source, width, height, time, params, random }) {
  ctx.drawImage(source, 0, 0);
  const colors = ["#ff6b6b", "#ffd166", "#06d6a0", "#4dabf7", "#b197fc"];
  const unit = (height / 1080) * 22 * params.size;
  for (let i = 0; i < params.count; i++) {
    // 같은 시각이면 언제나 같은 그림이 나오도록 번호로 정합니다
    const fall = (0.18 + random(i) * 0.22) * params.speed;
    const y = ((random(i + 500) + time * fall) % 1.2) - 0.1;
    const x = random(i + 900) + Math.sin(time * 2 + i) * 0.02;
    ctx.save();
    ctx.translate(x * width, y * height);
    ctx.rotate(time * (random(i + 77) * 6 - 3) + i);
    ctx.scale(1, Math.cos(time * 5 * random(i + 33) + i));
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(-unit / 2, -unit / 4, unit, unit / 2);
    ctx.restore();
  }
}`,
	},
	{
		type: "code-fade",
		code: `// @name 겹쳐 바뀌기
vec4 transition(vec2 uv) {
  return mix(getFromColor(uv), getToColor(uv), smoothstep(0.0, 1.0, progress));
}`,
	},
	{
		type: "code-slide",
		code: `// @name 밀어내기
uniform float angle; // = 0 [0, 360] 방향(도)

vec4 transition(vec2 uv) {
  float t = smoothstep(0.0, 1.0, smoothstep(0.0, 1.0, progress));
  float a = radians(angle);
  vec2 dir = round(vec2(cos(a), sin(a)));
  vec2 p = uv + dir * t;
  if (p.x >= 0.0 && p.x <= 1.0 && p.y >= 0.0 && p.y <= 1.0) return getFromColor(p);
  return getToColor(p - dir);
}`,
	},
	{
		type: "code-wipe",
		code: `// @name 닦아내기
uniform float angle; // = 20 [0, 360] 방향(도)
uniform float soft; // = 0.12 [0.001, 0.5] 경계 부드럽게

vec4 transition(vec2 uv) {
  float a = radians(angle);
  float d = dot(uv - 0.5, vec2(cos(a), sin(a))) / (abs(cos(a)) + abs(sin(a))) + 0.5;
  float edge = progress * (1.0 + soft);
  return mix(getFromColor(uv), getToColor(uv), smoothstep(edge, edge - soft, d));
}`,
	},
	{
		type: "code-circle",
		code: `// @name 동그랗게 열기
uniform vec2 center; // = vec2(0.5, 0.5) [0, 1] 중심
uniform float soft; // = 0.02 [0.001, 0.5] 경계 부드럽게

vec4 transition(vec2 uv) {
  vec2 p = (uv - center) * vec2(ratio, 1.0);
  float far = length(max(center, 1.0 - center) * vec2(ratio, 1.0)) + soft;
  float r = progress * progress * far;
  return mix(getToColor(uv), getFromColor(uv), smoothstep(r - soft, r, length(p)));
}`,
	},
	{
		type: "code-zoomblur",
		code: `// @name 빨려 들어가기
uniform float strength; // = 0.6 [0, 1.5] 세기

vec4 transition(vec2 uv) {
  float t = smoothstep(0.0, 1.0, progress);
  float power = sin(t * 3.14159) * strength;
  vec4 from = vec4(0.0);
  vec4 to = vec4(0.0);
  for (int i = 0; i < 20; i++) {
    float s = 1.0 - power * float(i) / 20.0 * 0.6;
    from += getFromColor((uv - 0.5) * s / (1.0 + t * strength) + 0.5);
    to += getToColor((uv - 0.5) * s * (1.0 + (1.0 - t) * 0.3 * strength) + 0.5);
  }
  return mix(from, to, smoothstep(0.35, 0.65, t)) / 20.0;
}`,
	},
	{
		type: "code-spin",
		code: `// @name 휙 돌리기
uniform float turn; // = 90 [-360, 360] 도는 각도

vec4 spin(vec2 uv, float angle, float blur, bool second) {
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 16; i++) {
    float a = radians(angle + blur * (float(i) / 15.0 - 0.5));
    vec2 p = (uv - 0.5) * vec2(ratio, 1.0);
    p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p;
    p = abs(mod(p / vec2(ratio, 1.0) + 0.5, 2.0) - 1.0); // 빈 곳은 거울처럼 채웁니다
    p = 1.0 - p;
    sum += second ? getToColor(p) : getFromColor(p);
  }
  return sum / 16.0;
}

vec4 transition(vec2 uv) {
  float t = smoothstep(0.0, 1.0, progress);
  float blur = sin(progress * 3.14159) * 40.0;
  return t < 0.5 ? spin(uv, turn * t, blur, false) : spin(uv, turn * (t - 1.0), blur, true);
}`,
	},
	{
		type: "code-burn",
		code: `// @name 타들어 가기
uniform vec3 fire; // = #ff7a1a 불빛 색
uniform float scale; // = 5 [1, 20] 무늬 크기

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

vec4 transition(vec2 uv) {
  vec2 p = uv * vec2(ratio, 1.0) * scale;
  float n = noise(p) * 0.55 + noise(p * 2.1) * 0.3 + noise(p * 4.3) * 0.15;
  float edge = progress * 1.2 - 0.1;
  float glow = smoothstep(0.1, 0.0, abs(n - edge)) * step(0.001, progress) * step(progress, 0.999);
  vec4 c = n < edge ? getToColor(uv) : getFromColor(uv);
  return vec4(c.rgb + fire * glow * 1.5, max(c.a, glow));
}`,
	},
	{
		type: "code-glitchcut",
		code: `// @name 글리치 전환
uniform float strength; // = 0.6 [0, 1] 세기

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec4 pick(vec2 uv, float k) { return progress < k ? getFromColor(uv) : getToColor(uv); }

vec4 transition(vec2 uv) {
  float power = sin(progress * 3.14159) * strength;
  float tick = floor(time * 24.0);
  float row = floor(uv.y * 18.0);
  float k = 0.3 + 0.4 * hash(vec2(row, tick));
  uv.x = fract(uv.x + (hash(vec2(row, tick + 3.0)) - 0.5) * power * 0.4);
  float split = power * 0.03;
  vec4 c = pick(uv, k);
  return vec4(pick(uv + vec2(split, 0.0), k).r, c.g, pick(uv - vec2(split, 0.0), k).b, c.a);
}`,
	},
	{
		type: "code-blocks",
		code: `// @name 조각 뒤집기
// @type transition
// @param columns 8 [1, 24] 가로 조각
// @param rows 5 [1, 16] 세로 조각

function draw({ ctx, from, to, width, height, progress, params, ease, clamp }) {
  const cols = Math.round(params.columns);
  const rows = Math.round(params.rows);
  const w = width / cols;
  const h = height / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const delay = ((x + y) / (cols + rows)) * 0.5;
      const t = ease(clamp((progress - delay) / 0.5));
      const image = t < 0.5 ? from : to;
      if (!image) continue;
      ctx.save();
      ctx.translate((x + 0.5) * w, (y + 0.5) * h);
      ctx.scale(Math.max(0.001, Math.abs(Math.cos(t * Math.PI))), 1);
      // 조각 사이에 실금이 보이지 않게 살짝 겹칩니다
      ctx.drawImage(image, x * w, y * h, w, h, -w / 2 - 0.5, -h / 2 - 0.5, w + 1, h + 1);
      ctx.restore();
    }
  }
}`,
	},
];
