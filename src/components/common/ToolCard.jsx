import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { toolPath } from "../../constants/tools";
import { usePreferences } from "../../hooks/usePreferences";
import { cn } from "../../utils/cn";
export function ToolIcon({ tool, size = "md" }) {
	const Icon = tool.icon;
	const dims = {
		sm: "h-8 w-8 rounded-lg",
		md: "h-9 w-9 rounded-lg",
		lg: "h-12 w-12 rounded-xl",
	}[size];
	const icon = {
		sm: "h-4 w-4",
		md: "h-[18px] w-[18px]",
		lg: "h-6 w-6",
	}[size];
	return (
		<div className={cn("flex shrink-0 items-center justify-center", dims, "tile")}>
			<Icon className={icon} strokeWidth={1.5} />
		</div>
	);
}
export function ToolCard({ tool, compact, interactive }) {
	const { isFavourite, toggleFavourite } = usePreferences();
	const fav = isFavourite(tool.id);
	const planned = tool.status === "planned";
	return (
		<div className="group relative">
			<Link
				to={toolPath(tool.id)}
				className={cn(
					"flex h-full gap-3 rounded-2xl border border-line bg-surface transition-[border-color,box-shadow] duration-150",
					compact ? "items-center p-3" : "flex-col p-5",
					planned ? "opacity-60 hover:opacity-100" : "hover:border-line-strong",
					interactive && "shadow-card hover:shadow-lift",
				)}
			>
				<ToolIcon tool={tool} size={compact ? "sm" : "md"} />
				<div className={cn("min-w-0 flex-1", !compact && "mt-1")}>
					<div className="flex items-center gap-2 pr-6">
						<h3 className="truncate text-sm font-medium text-ink">{tool.name}</h3>
						{planned && <span className="text-[11px] text-subtle">Soon</span>}
					</div>
					{!compact && <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted">{tool.description}</p>}
				</div>
			</Link>
			{!planned && (
				<button
					onClick={() => toggleFavourite(tool.id)}
					className={cn(
						"absolute top-3 right-3 rounded-lg p-1.5 transition-[color,opacity]",
						fav
							? "text-accent"
							: "text-subtle opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100",
					)}
					aria-label={fav ? `Remove ${tool.name} from favourites` : `Add ${tool.name} to favourites`}
					aria-pressed={fav}
				>
					<Star className="h-4 w-4" strokeWidth={1.75} fill={fav ? "currentColor" : "none"} />
				</button>
			)}
		</div>
	);
}
export function ToolGrid({ tools, compact }) {
	return (
		<div
			className={cn(
				"grid gap-3",
				compact
					? "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3"
					: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4",
			)}
		>
			{tools.map((t) => (
				<ToolCard key={t.id} tool={t} compact={compact} />
			))}
		</div>
	);
}
