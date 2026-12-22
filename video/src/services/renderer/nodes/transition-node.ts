import type { ParamValues } from "@/params";
import { type AnyBaseNode, BaseNode } from "./base-node";

export type TransitionNodeParams = {
	type: string;
	params: ParamValues;
	start: number;
	duration: number;
	from: AnyBaseNode | null;
	to: AnyBaseNode | null;
};

export type ResolvedTransitionNodeState = { progress: number };

/** 두 클립(한쪽은 비어 있을 수 있음)을 따로 그린 뒤 코드로 섞습니다. */
export class TransitionNode extends BaseNode<TransitionNodeParams, ResolvedTransitionNodeState> {}
