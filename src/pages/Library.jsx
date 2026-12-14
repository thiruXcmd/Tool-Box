import { Link } from "react-router-dom";
import { Clock3, Star } from "lucide-react";
import { TOOL_MAP } from "../constants/tools";
import { usePreferences } from "../hooks/usePreferences";
import { ToolGrid } from "../components/common/ToolCard";
import { Breadcrumbs, EmptyState } from "../components/common/Misc";
import { Button } from "../components/common/Button";
export function FavouritesPage() {
	const { favourites, clearFavourites } = usePreferences();
	const tools = favourites.map((id) => TOOL_MAP[id]).filter(Boolean);
	return (
		<div>
			<Breadcrumbs
				items={[
					{
						label: "Dashboard",
						to: "/",
					},
					{ label: "Favourites" },
				]}
			/>
			<div className="mt-4 mb-6 flex items-end justify-between gap-4">
				<div>
					<h1 className="font-display text-3xl text-ink sm:text-4xl">Favourites</h1>
					<p className="mt-1 text-sm text-muted">Star a tool to pin it here and on your dashboard.</p>
				</div>
				{tools.length > 0 && (
					<Button size="sm" variant="ghost" onClick={clearFavourites}>
						Clear all
					</Button>
				)}
			</div>
			{tools.length ? (
				<ToolGrid tools={tools} />
			) : (
				<EmptyState
					icon={Star}
					title="No favourites yet"
					description="Hover a tool card and click the star to keep it close at hand."
					action={
						<Link to="/tools">
							<Button variant="primary">Browse tools</Button>
						</Link>
					}
				/>
			)}
		</div>
	);
}
export function RecentPage() {
	const { recent, clearHistory, trackHistory } = usePreferences();
	const items = recent.filter((r) => TOOL_MAP[r.id]);
	return (
		<div>
			<Breadcrumbs
				items={[
					{
						label: "Dashboard",
						to: "/",
					},
					{ label: "Recent Tools" },
				]}
			/>
			<div className="mt-4 mb-6 flex items-end justify-between gap-4">
				<div>
					<h1 className="font-display text-3xl text-ink sm:text-4xl">Recent tools</h1>
					<p className="mt-1 text-sm text-muted">Only tool names are remembered, on this device. Never your files.</p>
				</div>
				{items.length > 0 && (
					<Button size="sm" variant="ghost" onClick={clearHistory}>
						Clear history
					</Button>
				)}
			</div>
			{items.length ? (
				<ToolGrid tools={items.map((r) => TOOL_MAP[r.id])} />
			) : (
				<EmptyState
					icon={Clock3}
					title={trackHistory ? "Nothing here yet" : "History is turned off"}
					description={
						trackHistory ? "Tools you open will show up here." : "You can turn recent-tool history back on in Settings."
					}
					action={
						<Link to={trackHistory ? "/tools" : "/settings"}>
							<Button variant="primary">{trackHistory ? "Browse tools" : "Open settings"}</Button>
						</Link>
					}
				/>
			)}
		</div>
	);
}
