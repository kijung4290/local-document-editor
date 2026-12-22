import type { AnchorHTMLAttributes, Ref } from "react";
export default function Link({ href, ref, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; ref?: Ref<HTMLAnchorElement> }) {
	return <a ref={ref} href={href.startsWith("/") ? `#${href}` : href} {...props} />;
}
