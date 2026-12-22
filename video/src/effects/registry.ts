import { DefinitionRegistry } from "@/params/registry";
import type { EffectDefinition } from "@/effects/types";

export class EffectsRegistry extends DefinitionRegistry<string, EffectDefinition> {
	constructor() {
		super("effect");
	}

	/** 지운 효과를 쓰던 영상도 열려야 하므로, 없으면 아무 일도 하지 않는 효과로 봅니다. */
	get(key: string): EffectDefinition {
		return this.has(key)
			? super.get(key)
			: { type: key, name: "지워진 효과", keywords: [], params: [], renderer: { passes: [] }, code: "effect" };
	}
}

export const effectsRegistry = new EffectsRegistry();
