import { Suspense, useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { CalendarClock, CloudDownload, Loader2 } from "lucide-react";
import { TOOL_MAP, TOOLS } from "../../constants/tools";
import { CATEGORY_MAP } from "../../constants/categories";
import { TOOL_COMPONENTS, FULL_BLEED_TOOLS } from "../../tools/registry";
import { usePreferences } from "../../hooks/usePreferences";
import { Card } from "../../components/common/Misc";
import { ToolHeader } from "../../components/common/ToolHeader";
import { ToolCard } from "../../components/common/ToolCard";
import { Button } from "../../components/common/Button";
import NotFound from "../NotFound";
function PlannedTool({ tool }) {
	const cat = CATEGORY_MAP[tool.category];
	const related = TOOLS.filter((t) => t.status === "available" && t.id !== tool.id)
		.filter((t) => t.category === tool.category || t.popular)
		.slice(0, 4);
	return (
		<div>
			<ToolHeader tool={tool} />
			<Card className="flex flex-col items-center px-6 py-14 text-center">
				<div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
					<CalendarClock className="h-7 w-7" />
				</div>
				{tool.server ? (
					<>
						<h2 className="font-display text-2xl text-ink">Needs a conversion server</h2>
						<p className="mt-2 max-w-md text-sm text-muted" data-testid="server-unavailable">
							{tool.name} can’t be done well in a browser, so it only works with an optional self-hosted Stirling-PDF
							server. This copy of Tool Box isn’t connected to one, so the tool is off and your files stay on your
							device.
						</p>
					</>
				) : (
					<>
						<h2 className="font-display text-2xl text-ink">Coming in phase {tool.phase}</h2>
						<p className="mt-2 max-w-md text-sm text-muted">
							{tool.name} is on the roadmap but isn’t built yet. We only show tools as ready once they genuinely work.
							The {cat.name.toLowerCase()} module is scheduled for phase {cat.phase}.
						</p>
						{tool.requiresDownload && (
							<p className="mt-3 flex items-center gap-1.5 text-[13px] text-muted">
								<CloudDownload className="h-4 w-4" /> {tool.requiresDownload}
							</p>
						)}
					</>
				)}
				<Link to={`/tools/${tool.category}`} className="mt-6">
					<Button variant="primary">See tools that are ready</Button>
				</Link>
			</Card>
			{related.length > 0 && (
				<div className="mt-8">
					<h3 className="font-display mb-3 text-xl text-ink">Ready to use now</h3>
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
						{related.map((t) => (
							<ToolCard key={t.id} tool={t} />
						))}
					</div>
				</div>
			)}
		</div>
	);
}
function Loading() {
	return (
		<div className="flex h-64 items-center justify-center text-muted">
			<Loader2 className="h-5 w-5 animate-spin" />
		</div>
	);
}
export default function ToolPage() {
	const { toolId = "" } = useParams();
	const tool = TOOL_MAP[toolId];
	const { recordUse } = usePreferences();
	useEffect(() => {
		if (tool?.status === "available") recordUse(tool.id);
		if (tool) document.title = `${tool.name} · Tool Box`;
		return () => {
			document.title = "Tool Box — Private, in-browser productivity tools";
		};
	}, [tool, recordUse]);
	if (!tool) return <NotFound />;
	if (tool.status === "planned") return <PlannedTool tool={tool} />;
	const Component = TOOL_COMPONENTS[tool.id];
	if (!Component)
		return (
			<PlannedTool
				tool={{
					...tool,
					phase: tool.phase ?? 2,
				}}
			/>
		);
	if (FULL_BLEED_TOOLS.has(tool.id)) {
		return (
			<Suspense fallback={<Loading />}>
				<Component key={tool.id} tool={tool} />
			</Suspense>
		);
	}
	return (
		<div>
			<ToolHeader tool={tool} />
			<Suspense fallback={<Loading />}>
				{/* key: switching between related tools resets state */}
				<Component key={tool.id} tool={tool} />
			</Suspense>
		</div>
	);
}
