import type { ParamDefinition } from "@/params";

export type GraphicStrokeAlign = "inside" | "center" | "outside";

export const STROKE_ALIGN_PARAM: ParamDefinition<"strokeAlign"> = {
	key: "strokeAlign",
	label: "테두리 위치",
	type: "select",
	default: "center",
	group: "stroke",
	options: [
		{ value: "inside", label: "안쪽" },
		{ value: "center", label: "가운데" },
		{ value: "outside", label: "바깥쪽" },
	],
};
