import type { ElementAnimations } from "@/animation/types";
import type { CodeChain } from "@/code-effects/compose";
import type { Effect, EffectPass } from "@/effects/types";
import { BaseNode } from "./base-node";

export type EffectLayerNodeParams = {
	effects: Effect[];
	animations?: ElementAnimations;
	timeOffset: number;
	duration: number;
};

export type ResolvedEffectLayerNodeState = {
	passGroups: EffectPass[][];
	code?: CodeChain;
};

export class EffectLayerNode extends BaseNode<
	EffectLayerNodeParams,
	ResolvedEffectLayerNodeState
> {}
