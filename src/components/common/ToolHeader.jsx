import { Info, Star } from "lucide-react";
import { CATEGORY_MAP } from "../../constants/categories";
import { usePreferences } from "../../hooks/usePreferences";
import { useWorkspace } from "../../hooks/useWorkspace";
import { cn } from "../../utils/cn";
import { Notice } from "../file-processing/Status";
import { Button } from "./Button";
import { Breadcrumbs } from "./Misc";
import { ToolIcon } from "./ToolCard";
export function ToolHeader({ tool, compact, actions }) {
	const { isFavourite, toggleFavourite } = usePreferences();
	const fav = isFavourite(tool.id);
	const cat = CATEGORY_MAP[tool.category];
	const inWorkspace = !!useWorkspace();
	return (
		<div className={compact ? "" : "mb-8"}>
			{!compact && !inWorkspace && (
				<Breadcrumbs
					items={[
						{
							label: "Dashboard",
							to: "/",
						},
						{
							label: cat.name,
							to: `/tools/${cat.id}`,
						},
						{ label: tool.name },
					]}
				/>
			)}
			<div className={cn("flex flex-wrap items-start gap-x-4 gap-y-2", !compact && !inWorkspace && "mt-4")}>
				<ToolIcon tool={tool} size={compact ? "md" : "lg"} />
				{/* min-w keeps the title readable: when the actions don't fit beside it they wrap to their own row. */}
				<div className="min-w-[8rem] flex-1">
					<div className="flex flex-wrap items-center gap-2">
						<h1 className={cn("text-ink", compact ? "text-base font-medium tracking-tight" : "font-display text-3xl")}>
							{tool.name}
						</h1>
					</div>
					<p className={cn("text-muted", compact ? "truncate text-[13px]" : "mt-1 text-sm")}>{tool.description}</p>
				</div>
				<div className="ml-auto flex shrink-0 items-center gap-2">
					{actions}
					{tool.status === "available" && (
						<Button
							variant="ghost"
							size="icon"
							onClick={() => toggleFavourite(tool.id)}
							aria-label={fav ? "Remove from favourites" : "Add to favourites"}
							aria-pressed={fav}
							title={fav ? "Remove from favourites" : "Add to favourites"}
						>
							<Star
								className={cn("h-[18px] w-[18px]", fav && "text-accent-ink")}
								fill={fav ? "currentColor" : "none"}
							/>
						</Button>
					)}
				</div>
			</div>
			{!compact && tool.limitation && (
				<div className="mt-4">
					<Notice icon={<Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />}>{tool.limitation}</Notice>
				</div>
			)}
		</div>
	);
}
