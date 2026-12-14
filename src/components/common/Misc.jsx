import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { cn } from "../../utils/cn";
export function Card({ className, children }) {
	return <div className={cn("rounded-2xl border border-line bg-surface", className)}>{children}</div>;
}
export function Badge({ children, tone = "neutral", className }) {
	const tones = {
		neutral: "bg-surface-2 text-muted border-line",
		accent: "bg-accent-soft text-accent-ink border-transparent",
		success: "bg-success-soft text-success border-transparent",
		warning: "bg-warning-soft text-warning border-transparent",
		danger: "bg-danger-soft text-danger border-transparent",
	};
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
				tones[tone],
				className,
			)}
		>
			{children}
		</span>
	);
}
export function Kbd({ children, className }) {
	return (
		<kbd
			className={cn(
				"inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-line border-b-2 bg-surface px-1.5 font-sans text-[11px] font-medium text-muted",
				className,
			)}
		>
			{children}
		</kbd>
	);
}
export function Breadcrumbs({ items }) {
	return (
		<nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[13px] text-muted">
			{items.map((c, i) => (
				<span key={i} className="flex items-center gap-1">
					{i > 0 && <ChevronRight className="h-3.5 w-3.5 text-subtle" />}
					{c.to ? (
						<Link to={c.to} className="rounded transition hover:text-ink">
							{c.label}
						</Link>
					) : (
						<span className="text-ink" aria-current="page">
							{c.label}
						</span>
					)}
				</span>
			))}
		</nav>
	);
}
export function EmptyState({ icon: Icon, title, description, action, className }) {
	return (
		<div
			className={cn(
				"flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong px-6 py-14 text-center",
				className,
			)}
		>
			<div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">
				<Icon className="h-6 w-6" />
			</div>
			<h3 className="font-display text-xl text-ink">{title}</h3>
			{description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
			{action && <div className="mt-5">{action}</div>}
		</div>
	);
}
export function SectionHeader({ title, description, action }) {
	return (
		<div className="mb-4 flex items-end justify-between gap-4">
			<div>
				<h2 className="font-display text-xl text-ink">{title}</h2>
				{description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
			</div>
			{action}
		</div>
	);
}
export function Panel({ title, children, className }) {
	return (
		<Card className={cn("p-5", className)}>
			{title && <h3 className="mb-4 text-[13px] font-medium text-muted">{title}</h3>}
			{children}
		</Card>
	);
}
