import type { BlendMode } from "@/rendering";
import type { CodeChain } from "@/code-effects/compose";
import type { ParamValues } from "@/params";
import type { EffectPass } from "@/effects/types";

export type FrameDescriptor = {
	width: number;
	height: number;
	clear: {
		color: [number, number, number, number];
	};
	items: FrameItemDescriptor[];
};

export type FrameItemDescriptor =
	| {
			type: "layer";
			textureId: string;
			transform: QuadTransformDescriptor;
			opacity: number;
			blendMode: BlendMode;
			effectPassGroups: EffectPass[][];
			mask: LayerMaskDescriptor | null;
	  }
	| {
			type: "sceneEffect";
			effectPassGroups: EffectPass[][];
	  };

/** 엔진이 모르는 단계. 캔버스에 그린 결과를 코드로 바꿔 다시 한 겹으로 올립니다. */
export type CodeItemDescriptor =
	| { type: "codeEffect"; id: string; chain: CodeChain }
	| {
			type: "codeTransition";
			id: string;
			code: string;
			params: ParamValues;
			progress: number;
			duration: number;
			from: FrameItemDescriptor[];
			to: FrameItemDescriptor[];
	  };

export type SceneItemDescriptor = FrameItemDescriptor | CodeItemDescriptor;

export type SceneDescriptor = Omit<FrameDescriptor, "items"> & { items: SceneItemDescriptor[] };

export type QuadTransformDescriptor = {
	centerX: number;
	centerY: number;
	width: number;
	height: number;
	rotationDegrees: number;
	flipX: boolean;
	flipY: boolean;
};

export type LayerMaskDescriptor = {
	textureId: string;
	feather: number;
	inverted: boolean;
};

export type TextureCanvasDrawFn = (
	ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
) => void;

/**
 * A layer texture whose pixels come from somewhere outside the renderer —
 * typically a decoded video/image frame or a sticker. Cached by reference
 * identity of the source object, plus `version` when the object is reused.
 */
export type ExternalTextureDescriptor = {
	kind: "external";
	id: string;
	source: CanvasImageSource;
	/** 영상은 캔버스 몇 장을 돌려 쓰므로 담긴 장면의 시각을 함께 적습니다. */
	version?: number;
	width: number;
	height: number;
};

/**
 * A layer texture that the renderer rasterizes from scene state (color fill,
 * text layout, mask shape, blur backdrop). Cached by `contentHash`: when it
 * matches the previous frame's hash for this id, the upload is skipped
 * entirely and the persistent canvas is not even cleared.
 */
export type RenderedTextureDescriptor = {
	kind: "rendered";
	id: string;
	contentHash: string;
	width: number;
	height: number;
	draw: TextureCanvasDrawFn;
};

export type TextureUploadDescriptor =
	| ExternalTextureDescriptor
	| RenderedTextureDescriptor;
