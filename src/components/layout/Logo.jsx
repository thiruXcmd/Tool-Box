import { Link } from "react-router-dom";
export function LogoMark({ className = "h-7 w-7" }) {
	const img = `${className} object-contain`;
	return (
		<>
			{/* Dark mode swaps in an inverted copy (white ink). Display comes from theme tokens so the theme-switch fade carries the old logo. */}
			<img src="/icons/logo.png" alt="" aria-hidden className={`${img} [display:var(--logo-light)]`} draggable={false} />
			<img src="/icons/logo-dark.png" alt="" aria-hidden className={`${img} [display:var(--logo-dark)]`} draggable={false} />
		</>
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
