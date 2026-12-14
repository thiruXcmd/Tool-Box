import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronRight, PanelsTopLeft, Search, SearchX } from "lucide-react";
import { groupTools } from "../../constants/groups";
import { TOOLS } from "../../constants/tools";
import { CATEGORIES, CATEGORY_MAP } from "../../constants/categories";
import { getWorkspace, workspacePath } from "../../constants/workspaces";
import { searchTools } from "../../utils/search";
import { ToolGrid } from "../../components/common/ToolCard";
import { Breadcrumbs, EmptyState } from "../../components/common/Misc";
import { Toggle } from "../../components/common/Field";
import { Button } from "../../components/common/Button";
import { cn } from "../../utils/cn";
import NotFound from "../NotFound";

/** Categories → one category: every individual tool, each opening on its own page. */
export default function CategoryPage() {
	const { category } = useParams();
	const [query, setQuery] = useState("");
	const [showPlanned, setShowPlanned] = useState(true);
	const cat = CATEGORY_MAP[category];
	const tools = useMemo(() => {
		if (!cat) return [];
		let list = TOOLS.filter((t) => t.category === cat.id);
		if (!showPlanned) list = list.filter((t) => t.status === "available");
		list = searchTools(query, list);
		if (!query.trim()) list = [...list].sort((a, b) => Number(a.status === "planned") - Number(b.status === "planned"));
		return list;
	}, [cat, query, showPlanned]);
	if (!cat) return <NotFound />;
	const ws = getWorkspace(cat.id);
	const ready = TOOLS.filter((t) => t.category === cat.id && t.status === "available").length;
	return (
		<div>
			<Breadcrumbs items={[{ label: "Dashboard", to: "/" }, { label: "Categories" }, { label: cat.name }]} />
			<div className="mt-4 mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
				<div className="flex items-center gap-4">
					<div
						className={cn(
							"flex h-12 w-12 items-center justify-center rounded-2xl border border-line-strong bg-surface-2 text-ink",
						)}
					>
						<cat.icon className="h-6 w-6" strokeWidth={1.75} />
					</div>
					<div>
						<h1 className="font-display text-3xl text-ink sm:text-4xl">{cat.name}</h1>
						<p className="mt-1 text-sm text-muted">
							{cat.description} {ready} ready{ready === 0 ? ". Coming soon." : "."}
						</p>
					</div>
				</div>
				<div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto">
					{ws.items.length > 0 && (
						<Link to={workspacePath(cat.id)}>
							<Button variant="secondary" icon={<PanelsTopLeft className="h-4 w-4" />} className="w-full sm:w-auto">
								Open {ws.name}
							</Button>
						</Link>
					)}
					<div className="relative w-full lg:w-80">
						<Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle" />
						<input
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={`Filter ${cat.shortName} tools…`}
							className="field-input pl-9"
							aria-label="Filter tools"
						/>
					</div>
				</div>
			</div>

			<div className="mb-6 flex flex-wrap items-center justify-between gap-4">
				<div className="flex flex-wrap gap-1.5">
					{CATEGORIES.map((c) => (
						<Link
							key={c.id}
							to={`/tools/${c.id}`}
							className={cn(
								"rounded-full px-3 py-1.5 text-[13px] font-medium transition",
								cat.id === c.id ? "bg-ink text-bg" : "bg-surface-2 text-muted hover:text-ink",
							)}
						>
							{c.shortName}
						</Link>
					))}
				</div>
				<div className="w-56">
					<Toggle checked={showPlanned} onChange={setShowPlanned} label="Show planned tools" />
				</div>
			</div>

			{tools.length === 0 ? (
				<EmptyState
					icon={SearchX}
					title="No tools found"
					description={`Nothing matches “${query}”. Try a different word.`}
				/>
			) : !query.trim() && cat.id === "pdf" ? (
				<div className="space-y-3">
					{groupTools(cat.id, tools).map((g) => (
						<details key={g.name} className="group rounded-2xl border border-line bg-surface">
							<summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[14px] font-medium text-ink [&::-webkit-details-marker]:hidden">
								<ChevronRight className="h-4 w-4 text-subtle transition group-open:rotate-90" />
								{g.name}
								<span className="text-[12px] font-normal text-subtle">{g.tools.length}</span>
							</summary>
							<div className="px-4 pb-4">
								<ToolGrid tools={g.tools} />
							</div>
						</details>
					))}
				</div>
			) : (
				<ToolGrid tools={tools} />
			)}
		</div>
	);
}
