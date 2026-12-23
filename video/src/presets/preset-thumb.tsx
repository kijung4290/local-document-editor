import { useEffect, useRef, useState } from "react";
import { resolveAnimationPathValueAtTime } from "@/animation";
import { getCode } from "@/code-effects/store";
import { CodeThumb } from "@/code-effects/thumb";
import { TICKS_PER_SECOND } from "@/wasm";
import { hasMotionPreset, type Preset } from "./preset";

/** 마우스를 올리면 실제 키프레임대로 움직여 보여 줍니다. */
export function PresetThumb({ preset }: { preset: Preset }) {
	const effect = preset.effects[0];
	const code = effect && getCode(effect.type);
	return !hasMotionPreset(preset) && code?.parsed ? <CodeThumb code={code.code} parsed={code.parsed} params={effect.params} /> : <MotionThumb preset={preset} />;
}

function MotionThumb({ preset }: { preset: Preset }) {
	const boxRef = useRef<HTMLDivElement>(null);
	const [playing, setPlaying] = useState(false);
	useEffect(() => {
		const box = boxRef.current;
		if (!box || !playing) return;
		const started = performance.now();
		const length = preset.length / TICKS_PER_SECOND;
		let frame = 0;
		const draw = () => {
			// 한 번 움직이고 잠시 멈췄다가 되풀이합니다.
			const seconds = Math.min(length, ((performance.now() - started) / 1000) % (length + 0.8));
			const at = (path: string, rest: number) => Number(resolveAnimationPathValueAtTime({ animations: preset.animations, propertyPath: path, localTime: seconds * TICKS_PER_SECOND, fallbackValue: rest }));
			const [x, y] = [(at("transform.positionX", 0) / preset.canvas.width) * 100, (at("transform.positionY", 0) / preset.canvas.height) * 100];
			box.style.transform = `translate(${x}cqw, ${y}cqh) rotate(${at("transform.rotate", 0)}deg) scale(${at("transform.scaleX", 1)}, ${at("transform.scaleY", 1)})`;
			box.style.opacity = String(at("opacity", 1));
			frame = requestAnimationFrame(draw);
		};
		draw();
		return () => {
			cancelAnimationFrame(frame);
			box.style.transform = "";
			box.style.opacity = "";
		};
	}, [playing, preset]);
	return (
		<div className="flex size-full items-center justify-center overflow-hidden" style={{ containerType: "size" }} onMouseEnter={() => setPlaying(true)} onMouseLeave={() => setPlaying(false)}>
			<div ref={boxRef} className="bg-primary text-primary-foreground flex h-1/2 w-2/5 items-center justify-center rounded-sm text-xs font-semibold select-none">
				가
			</div>
		</div>
	);
}
