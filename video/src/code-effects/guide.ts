export const NEW_EFFECT = `// @name 새 효과
uniform float amount; // = 0.5 [0, 1] 세기

// uv: 왼쪽 아래 (0,0) ~ 오른쪽 위 (1,1)
// tex(uv): 원래 그림의 색, time: 흐른 초, progress: 0~1
vec4 effect(vec2 uv) {
  vec4 c = tex(uv);
  float gray = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  return vec4(mix(c.rgb, vec3(gray), amount), c.a);
}`;

export const NEW_TRANSITION = `// @name 새 전환
uniform float soft; // = 0.1 [0.001, 0.5] 부드럽게

// getFromColor(uv): 앞 클립, getToColor(uv): 뒤 클립, progress: 0~1
vec4 transition(vec2 uv) {
  float t = progress * (1.0 + soft);
  return mix(getFromColor(uv), getToColor(uv), smoothstep(t, t - soft, uv.x));
}`;

export const NEW_SCRIPT = `// @name 새 움직임
// @param text "글자" 내용
// @param color #ffffff 글자색
// @param size 0.12 [0.02, 0.5] 크기

function draw({ ctx, source, width, height, time, duration, params, ease, clamp }) {
  ctx.drawImage(source, 0, 0);
  const t = ease(clamp(time / 0.8));
  ctx.globalAlpha = t;
  ctx.fillStyle = params.color;
  ctx.textAlign = "center";
  ctx.font = \`700 \${height * params.size}px "Pretendard", "Malgun Gothic", sans-serif\`;
  ctx.fillText(params.text, width / 2, height / 2 + (1 - t) * height * 0.1);
}`;

/** 다른 AI 에게 그대로 붙여 넣어 코드를 부탁할 수 있는 설명 */
export const AI_GUIDE = `영상 편집기에 넣을 효과 코드를 하나 만들어 주세요. 설명 없이 코드만 주세요.

원하는 효과: (여기에 적으세요. 예: 화면이 물에 젖은 것처럼 번지는 효과)

아래 세 가지 형식 중 알맞은 하나를 쓰세요.

1) 화면 효과 (GLSL, WebGL2)
// @name 효과 이름
uniform float amount; // = 0.5 [0, 1] 화면에 보일 설정 이름
uniform vec3 color; // = #ff8800 색 이름
vec4 effect(vec2 uv) { return tex(uv); }
- uv 는 왼쪽 아래가 (0,0), 오른쪽 위가 (1,1)
- 화면의 일부에만 거는 효과라면 자리를 uniform float areaX; // = 50 [0, 100] 가로 위치 (%) 와 areaY(세로 위치), areaW(너비), areaH(높이) 로 받으세요. 넷이 다 있으면 미리보기에서 상자를 끌어 옮길 수 있습니다. 가운데 점의 위치이고 왼쪽 위가 0입니다(uv 와 위아래가 반대).
- 쓸 수 있는 값: tex(uv), time(초), progress(0~1), duration(초), resolution, ratio(가로/세로)

2) 전환 (GLSL, gl-transitions 형식)
// @name 전환 이름
uniform float soft; // = 0.1 [0, 1] 설정 이름
vec4 transition(vec2 uv) { return mix(getFromColor(uv), getToColor(uv), progress); }
- progress 가 0이면 앞 장면만, 1이면 뒤 장면만 보여야 합니다.

3) 글자, 도형, 입자처럼 그리는 움직임 (JavaScript 캔버스)
// @name 효과 이름
// @param text "글자" 설정 이름
// @param color #ffffff 설정 이름
// @param count 50 [1, 200] 설정 이름
function draw({ ctx, source, width, height, time, progress, duration, params, random, ease, clamp, lerp }) {
  ctx.drawImage(source, 0, 0);
}
- 매 장면마다 새로 불리므로 이전 상태를 기억하지 말고 time 만으로 위치를 계산하세요.
- Math.random 대신 random(번호) 를 쓰세요. 같은 번호는 언제나 같은 값(0~1)입니다.
- 크기는 height 에 비례해서 정하세요. 외부 파일과 인터넷은 쓸 수 없습니다.
- 전환으로 만들려면 "// @type transition" 을 적고 source 대신 from, to 를 그리세요(없으면 null).

uniform 종류는 float, int, bool, vec2, vec3(색), vec4(색)만 됩니다.`;
