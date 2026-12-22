import type { ImgHTMLAttributes } from "react";
export default function Image({ fill, unoptimized, priority, quality, ...props }: ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean; unoptimized?: boolean; priority?: boolean; quality?: number }) {
	return <img {...props} style={fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", ...props.style } : props.style} />;
}
