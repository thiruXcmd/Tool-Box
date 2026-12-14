import { Link } from "react-router-dom";
export function LogoMark({ className = "h-6 w-6" }) {
	return (
		<svg viewBox="0 0 64 64" className={className} aria-hidden>
			<path d="M10 10h28l16 16v28H10z" fill="var(--pill)" />
		</svg>
	);
}
export function Logo() {
	return (
		<Link to="/" className="flex items-center gap-2.5 rounded-xl" aria-label="Tool Box home">
			<LogoMark />
			<span className="text-[17px] font-medium tracking-tight text-ink">Tool Box</span>
		</Link>
	);
}
