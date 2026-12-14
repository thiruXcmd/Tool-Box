import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { WORKSPACES, workspacePath } from "../../constants/workspaces";
import { Breadcrumbs } from "../../components/common/Misc";
import { cn } from "../../utils/cn";

/**
 * All Tools: one complete editor per tool type. Each card opens a workspace that
 * combines every function of that type around a single working file. Individual
 * tools stay available under Categories.
 */
export default function AllTools() {
	const ready = WORKSPACES.filter((w) => w.items.length > 0);
	const coming = WORKSPACES.filter((w) => w.items.length === 0);
	return (
		<div>
			<Breadcrumbs items={[{ label: "Dashboard", to: "/" }, { label: "All tools" }]} />
			<div className="mt-4 mb-8">
				<h1 className="font-display text-3xl text-ink sm:text-4xl">All tools</h1>
				<p className="mt-1 max-w-2xl text-sm text-muted">
					One complete editor for each type of file. Open a file once and use every related function on it in the same
					workspace. Looking for a single tool? Use the categories in the sidebar.
				</p>
			</div>

			<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
				{ready.map((w) => (
					<EditorCard key={w.category.id} ws={w} />
				))}
			</div>

			{coming.length > 0 && (
				<>
					<h2 className="font-display mt-12 mb-3 text-xl text-ink">Coming next</h2>
					<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
						{coming.map((w) => (
							<div key={w.category.id} className="flex items-center gap-3 rounded-2xl border border-line p-4">
								<w.category.icon className="h-5 w-5 shrink-0 text-muted" strokeWidth={1.75} />
								<div className="min-w-0">
									<p className="truncate text-sm font-medium text-ink">{w.name}</p>
									<p className="text-[12px] text-muted">Soon · {w.planned.length} functions planned</p>
								</div>
							</div>
						))}
					</div>
				</>
			)}
		</div>
	);
}

function EditorCard({ ws }) {
	const preview = ws.items.slice(0, 8);
	return (
		<div className="group relative">
			<Link
				to={workspacePath(ws.category.id)}
				className="relative flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface p-6 shadow-card transition-[border-color,box-shadow] duration-150 hover:border-line-strong hover:shadow-lift"
				data-testid={`editor-${ws.category.id}`}
			>
				<div className="relative flex items-start gap-4">
					<div className="tile flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
						<ws.category.icon className="h-5 w-5" strokeWidth={1.5} />
					</div>
					<div className="min-w-0 flex-1">
						<h2 className="font-display text-xl text-ink">{ws.name}</h2>
						<p className="mt-1 text-[13px] text-muted">{ws.tagline}</p>
					</div>
				</div>
				<ul className="relative mt-5 flex flex-wrap gap-2">
					{preview.map((it) => (
						<li
							key={it.id}
							className={cn(
								"inline-flex items-center gap-1.5 rounded-md border border-line bg-bg px-2 py-1 text-[12px] text-ink",
							)}
						>
							<it.tool.icon className="h-3.5 w-3.5 text-muted" strokeWidth={1.75} />
							{it.label ?? it.tool.name}
						</li>
					))}
					{ws.items.length > preview.length && (
						<li className="rounded-full px-2 py-1 text-[12px] text-muted">+{ws.items.length - preview.length} more</li>
					)}
				</ul>
				<div className="relative mt-6 flex items-center justify-between text-xs">
					<span className="text-muted">
						<span className="font-mono tabular-nums">{ws.coveredCount}</span> tool{ws.coveredCount === 1 ? "" : "s"} in
						one editor
					</span>
					<span className="flex items-center gap-1 font-medium text-ink">
						Open editor <ArrowRight className="h-4 w-4" />
					</span>
				</div>
			</Link>
		</div>
	);
}
