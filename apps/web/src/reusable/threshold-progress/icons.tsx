import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const base = { viewBox: "0 0 24 24", "aria-hidden": true, focusable: false } as const;

export function LeafIcon(props: IconProps) {
  return <svg {...base} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M5 19c0-8 5-13.5 14-14 0 9-5 14-14 14Z" /><path d="M5 19 14 10" /></svg>;
}
export function SproutIcon(props: IconProps) {
  return <svg {...base} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M12 20v-7" /><path d="M12 13c0-3.2-2.3-5-5.5-5 0 3.2 2.1 5 5.5 5Z" /><path d="M12 13c0-3.2 2.3-5 5.5-5 0 3.2-2.1 5-5.5 5Z" /></svg>;
}