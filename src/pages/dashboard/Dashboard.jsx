import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import { motion } from "framer-motion";
import { TOOLS, TOOL_MAP, toolPath } from "../../constants/tools";
import { CATEGORIES } from "../../constants/categories";
import { WORKSPACES, dropTargets, workspacePath } from "../../constants/workspaces";
import { usePreferences } from "../../hooks/usePreferences";
import { useFileHandoff } from "../../hooks/useFileHandoff";
import { searchTools } from "../../utils/search";
import { formatBytes } from "../../utils/format";
import { ToolCard, ToolGrid, ToolIcon } from "../../components/common/ToolCard";
import { SectionHeader } from "../../components/common/Misc";
import { Button } from "../../components/common/Button";
import { PaperStack } from "../../components/common/PaperStack";
import { cn } from "../../utils/cn";
const ease = [0.2, 0.8, 0.2, 1];
function QuickDrop() {
	const [files, setFiles] = useState([]);
	const [dragging, setDragging] = useState(false);
	const { give } = useFileHandoff();
	const navigate = useNavigate();
	// Dropped files go straight to the All Tools editor (workspace) for their type,
	// never to an individual category tool.
	// If no editor opens the files, fall back to the individual tools that can.
	const { editors, fallback } = useMemo(
		() =>
			dropTargets(
				files.map((f) => f.name),
				WORKSPACES,
				TOOLS,
			),
		[files],
	);
	const pick = (files) => files && setFiles(Array.from(files));
	const onDrop = (e) => {
		e.preventDefault();
		setDragging(false);
		pick(e.dataTransfer.files);
	};
	/** Opens the editor with the dropped files as its working file. */
	const open = (ws) => {
		give(files);
		navigate(workspacePath(ws.category.id));
	};
	/** Fallback: opens a single tool with the dropped files. */
	const openTool = (tool) => {
		give(files);
		navigate(toolPath(tool.id));
	};
	return (
		<div
			onDragOver={(e) => {
				e.preventDefault();
				setDragging(true);
			}}
			onDragLeave={(e) => {
				// dragleave also fires when the pointer moves between child elements.
				// Treating that as a real leave toggled `dragging` off and on again,
				// restarting the sheet animation (the stutter). Ignore it.
				if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
				setDragging(false);
			}}
			onDrop={onDrop}
			data-active={dragging}
			className={cn(
				"crop-marks flex min-h-[440px] flex-col rounded-[20px] border bg-surface p-2 shadow-lift transition-[border-color,background-color] duration-150",
				dragging ? "border-accent/60 bg-accent-soft/40" : "border-line",
			)}
			data-testid="quick-drop"
		>
			{files.length === 0 ? (
				<label className="group flex flex-1 cursor-pointer flex-col text-center">
					<div
						className={cn(
							"tray flex h-[268px] items-center justify-center rounded-xl transition-colors",
							dragging && "bg-accent-soft/60",
						)}
					>
						<PaperStack open={dragging} />
					</div>
					<div className="flex flex-1 flex-col items-center justify-center px-6 pt-5 pb-4">
						<p className="font-display text-xl text-ink">
							{dragging ? "Let go to see your options" : "Drop a file to see what you can do with it"}
						</p>
						<p className="mt-1.5 max-w-xs text-[13px] leading-relaxed text-muted">
							PDFs and images For Now. Others coming soon. <br />
							தேதி பின்னர் அறிவிக்கப்படும்.
						</p>
						<span className="btn-primary mt-4 inline-flex h-9 items-center rounded-lg bg-pill px-4 text-[13px] font-medium text-pill-ink transition-opacity group-hover:opacity-90">
							Choose a file
						</span>
					</div>
					<input type="file" multiple className="sr-only" onChange={(e) => pick(e.target.files)} />
				</label>
			) : (
				<div className="flex flex-1 flex-col">
					{/* Same tray as the empty state: the editor fills it as one large card. */}
					{editors.length ? (
						<div className={cn("grid flex-1 gap-2", editors.length > 1 && "sm:grid-cols-2")}>
							{editors.map((ws) => (
								<button
									key={ws.category.id}
									type="button"
									onClick={() => open(ws)}
									className="tray group flex min-h-[268px] flex-col items-center justify-center rounded-xl border border-transparent px-6 py-8 text-center transition-colors hover:border-line-strong focus-visible:border-accent focus-visible:outline-none"
									data-testid={`drop-open-${ws.category.id}`}
								>
									<span className="tile flex h-16 w-16 items-center justify-center rounded-2xl">
										<ws.category.icon className="h-8 w-8" strokeWidth={1.5} />
									</span>
									<span className="mt-5 font-display text-2xl text-ink">{ws.name}</span>
									<span className="mt-1.5 max-w-xs text-[13px] leading-relaxed text-muted">{ws.tagline}</span>
									<span className="btn-primary mt-5 inline-flex h-9 items-center gap-1.5 rounded-lg bg-pill px-4 text-[13px] font-medium text-pill-ink transition-opacity group-hover:opacity-90">
										Open in {ws.name}
										<ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
									</span>
								</button>
							))}
						</div>
					) : fallback.length ? (
						<div
							className="tray flex min-h-[268px] flex-1 flex-col items-center justify-center rounded-xl px-6 py-8"
							data-testid="drop-fallback"
						>
							<p className="text-center font-display text-xl text-ink">No editor opens this, but these tools can</p>
							<p className="mt-1.5 max-w-xs text-center text-[13px] leading-relaxed text-muted">
								Pick one to open the file in it.
							</p>
							<div className={cn("mt-5 grid w-full max-w-md gap-2", fallback.length > 1 && "sm:grid-cols-2")}>
								{fallback.map((t) => (
									<button
										key={t.id}
										type="button"
										onClick={() => openTool(t)}
										title={t.description}
										className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-2 text-left transition-colors hover:border-line-strong hover:bg-surface-2 focus-visible:border-accent focus-visible:outline-none"
										data-testid={`drop-tool-${t.id}`}
									>
										<ToolIcon tool={t} size="sm" />
										<span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{t.name}</span>
										<ArrowRight className="h-3.5 w-3.5 shrink-0 text-subtle transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-accent" />
									</button>
								))}
							</div>
						</div>
					) : (
						<div className="tray flex min-h-[268px] flex-1 flex-col items-center justify-center rounded-xl px-6 py-8 text-center">
							<p className="font-display text-xl text-ink">
								{files.length > 1 ? "Nothing opens these files together" : "No editor or tool for this file yet"}
							</p>
							<p className="mt-1.5 max-w-xs text-[13px] leading-relaxed text-muted">
								{files.length > 1
									? "Mixed file types can’t open together. Drop one type at a time."
									: "The editors open PDFs and images. Spreadsheet and document tools are coming soon."}
							</p>
						</div>
					)}
					<div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
						<p className="min-w-0 truncate text-sm text-ink" title={files.map((f) => f.name).join(", ")}>
							<span className="font-medium">{files.length === 1 ? files[0].name : `${files.length} files`}</span>
							<span className="text-[13px] text-muted tabular-nums">
								{" "}
								· {formatBytes(files.reduce((s, f) => s + f.size, 0))}
							</span>
						</p>
						<Button size="sm" variant="ghost" onClick={() => setFiles([])}>
							Clear
						</Button>
					</div>
				</div>
			)}
		</div>
	);
}
function CategoryCard({ c, tools, ready }) {
	const sample = tools.filter((t) => t.status === "available").slice(0, 4);
	return (
		<Link
			to={`/tools/${c.id}`}
			className="group flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-card transition-[border-color,box-shadow] duration-150 hover:border-line-strong hover:shadow-lift"
		>
			<div className="flex items-center gap-3">
				<div className="tile flex h-9 w-9 items-center justify-center rounded-lg">
					<c.icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
				</div>
				<h3 className="flex-1 text-[15px] font-medium text-ink">{c.name}</h3>
				<span className="text-[13px] text-muted">
					<span className="font-mono tabular-nums">{ready}</span> ready
				</span>
			</div>
			<p className="mt-3 text-[13px] text-muted">{c.description}</p>
			<ul className="mt-4 flex-1 divide-y divide-line border-t border-line">
				{sample.map((t) => (
					<li key={t.id} className="py-2 text-[13px] text-ink">
						{t.name}
					</li>
				))}
			</ul>
			<span className="mt-3 flex items-center gap-1.5 text-[13px] font-medium text-ink">
				Open {c.shortName ?? c.name} tools{" "}
				<ArrowRight className="h-3.5 w-3.5 text-subtle transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-accent" />
			</span>
		</Link>
	);
}
export default function Dashboard() {
	const { recent, usage, favourites } = usePreferences();
	const [query, setQuery] = useState("");
	const results = useMemo(() => (query.trim() ? searchTools(query, TOOLS).slice(0, 8) : []), [query]);
	const recentTools = recent
		.map((r) => TOOL_MAP[r.id])
		.filter(Boolean)
		.slice(0, 6);
	const frequent = Object.entries(usage)
		.filter(([id, n]) => n >= 2 && TOOL_MAP[id])
		.sort((a, b) => b[1] - a[1])
		.slice(0, 6)
		.map(([id]) => TOOL_MAP[id]);
	const popular = TOOLS.filter((t) => t.popular && t.status === "available").slice(0, 4);
	const [tab, setTab] = useState("");
	const yours = [
		{
			id: "recent",
			label: "Recent",
			to: "/recent",
			tools: recentTools,
		},
		{
			id: "favourites",
			label: "Favourites",
			to: "/favourites",
			tools: favourites
				.map((id) => TOOL_MAP[id])
				.filter(Boolean)
				.slice(0, 6),
		},
		{
			id: "frequent",
			label: "Frequent",
			to: undefined,
			tools: frequent,
		},
	].filter((t) => t.tools.length > 0);
	const activeTab = yours.find((t) => t.id === tab) ?? yours[0];
	const availableCount = TOOLS.filter((t) => t.status === "available").length;
	const cats = CATEGORIES.map((c) => {
		const tools = TOOLS.filter((t) => t.category === c.id);
		return {
			c,
			tools,
			ready: tools.filter((t) => t.status === "available").length,
		};
	});
	const readyCats = cats.filter((x) => x.ready > 0);
	const comingCats = cats.filter((x) => x.ready === 0);
	return (
		<div className="space-y-16">
			<motion.section
				initial={{
					opacity: 0,
					y: 6,
				}}
				animate={{
					opacity: 1,
					y: 0,
				}}
				transition={{
					duration: 0.35,
					ease,
				}}
				className="grid items-center gap-12 pt-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16 lg:pt-6"
			>
				<div className="min-w-0">
					<p className="flex items-center gap-2 text-[13px] text-muted">
						<span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden /> Runs in your browser. Nothing is
						uploaded to a server. 
					</p>
					<h1 className="font-display display-tight mt-5 max-w-[14ch] text-[44px] leading-[1.02] [overflow-wrap:break-word] text-ink sm:text-[64px] sm:leading-[0.98]">
						Everyday Desk tools that never leave your device
					</h1>
					<p className="mt-6 max-w-md text-[17px] leading-relaxed text-muted">
						No Login/Sign-up... F#ck-It . No account Required <br />
						Your files stay on your device.
					</p>

					<div className="relative mt-8 w-full max-w-lg">
						<Search
							className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-subtle"
							strokeWidth={1.75}
						/>
						<input
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder="Search tools"
							className="h-12 w-full rounded-xl border border-line bg-surface pr-12 pl-11 text-[15px] text-ink shadow-card transition-[border-color,box-shadow] outline-none placeholder:text-subtle hover:border-line-strong focus:border-accent focus:ring-4 focus:ring-accent/15"
							aria-label="Search tools"
							data-testid="dashboard-search"
						/>
						{query.trim() && (
							<div className="absolute inset-x-0 top-14 z-10 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
								{results.length === 0 ? (
									<p className="p-4 text-sm text-muted">No tools match “{query}”</p>
								) : (
									<ul className="max-h-80 overflow-auto p-1.5 scrollbar-thin">
										{results.map((t) => (
											<li key={t.id}>
												<Link
													to={toolPath(t.id)}
													className="flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-surface-2"
												>
													<ToolIcon tool={t} size="sm" />
													<span className="flex-1 truncate text-sm font-medium text-ink">{t.name}</span>
													{t.status === "planned" && <span className="text-[11px] text-subtle">Soon</span>}
												</Link>
											</li>
										))}
									</ul>
								)}
							</div>
						)}
					</div>
					<p className="mt-4 text-[13px] text-subtle">
						<span className="font-mono tabular-nums">{availableCount}</span> tools ready · works offline · no account
					</p>
				</div>
				<QuickDrop />
			</motion.section>

			{yours.length > 0 && (
				<section>
					<div className="mb-4 flex flex-wrap items-center justify-between gap-2">
						<div
							className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5"
							role="tablist"
							aria-label="Your tools"
						>
							{yours.map((t) => (
								<button
									key={t.id}
									role="tab"
									aria-selected={activeTab?.id === t.id}
									onClick={() => setTab(t.id)}
									className={cn(
										"h-7 rounded-md px-3 text-[13px] font-medium transition-colors",
										activeTab?.id === t.id
											? "bg-surface text-ink shadow-soft ring-1 ring-line"
											: "text-muted hover:text-ink",
									)}
								>
									{t.label}
								</button>
							))}
						</div>
						{activeTab?.to && (
							<Link to={activeTab.to} className="text-[13px] text-muted transition-colors hover:text-ink">
								View all
							</Link>
						)}
					</div>
					{activeTab && <ToolGrid tools={activeTab.tools} compact />}
				</section>
			)}

			<section>
				<SectionHeader title="Popular tools" />
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
					{popular.map((t) => (
						<ToolCard key={t.id} tool={t} interactive />
					))}
				</div>
			</section>

			<section>
				<SectionHeader title="Browse by category" />
				<div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
					{readyCats.map(({ c, tools, ready }) => (
						<CategoryCard key={c.id} c={c} tools={tools} ready={ready} />
					))}
				</div>
				{comingCats.length > 0 && (
					<div className="mt-6">
						<p className="mb-2 text-[13px] text-subtle">Coming next</p>
						<div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
							{comingCats.map(({ c }) => (
								<Link
									key={c.id}
									to={`/tools/${c.id}`}
									className="flex items-center gap-2.5 bg-bg px-4 py-3.5 transition-colors hover:bg-surface"
								>
									<c.icon className="h-4 w-4 shrink-0 text-subtle" strokeWidth={1.5} />
									<span className="truncate text-[13px] text-muted">{c.name}</span>
								</Link>
							))}
						</div>
					</div>
				)}
			</section>
		</div>
	);
}
