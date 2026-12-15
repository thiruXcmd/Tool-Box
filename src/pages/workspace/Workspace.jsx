import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
	ArrowRight,
	ChevronsLeft,
	ChevronsRight,
	Download,
	FileText,
	Image as ImageIcon,
	Info,
	LayoutList,
	Loader2,
	ShieldCheck,
	X,
} from "lucide-react";
import { MULTI_FILE_TOOLS, filesForTool, getWorkspace } from "../../constants/workspaces";
import { TOOL_COMPONENTS, FULL_BLEED_TOOLS } from "../../tools/registry";
import { WorkspaceContext, acceptsName } from "../../hooks/useWorkspace";
import { useFileHandoff } from "../../hooks/useFileHandoff";
import { useToast } from "../../components/common/Toaster";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { Notice } from "../../components/file-processing/Status";
import { Button } from "../../components/common/Button";
import { Modal } from "../../components/common/Modal";
import { downloadBlob } from "../../utils/download";
import { formatBytes } from "../../utils/format";
import { cn } from "../../utils/cn";
import NotFound from "../NotFound";

const RAIL_KEY = "mdt:workspace:rail";

function Loading() {
	return (
		<div className="flex h-64 items-center justify-center text-muted">
			<Loader2 className="h-5 w-5 animate-spin" />
		</div>
	);
}

/** Route wrapper: a new category starts a fresh workspace. */
export default function WorkspaceRoute() {
	const { category = "" } = useParams();
	const ws = useMemo(() => getWorkspace(category), [category]);
	if (!ws || ws.items.length === 0) return <NotFound />;
	return <Workspace key={category} ws={ws} />;
}

function Workspace({ ws }) {
	const toast = useToast();
	const location = useLocation();
	const { give, take, peek } = useFileHandoff();
	/**
	 * Files handed over on the way in (the dashboard drop, or "Open in <editor>" from
	 * another workspace) open straight away: the first file this workspace accepts
	 * becomes the working file, and the requested function (`location.state.fn`, or
	 * the default editor) is active from the very first render. Deciding during render
	 * matters: otherwise the landing page's dropzone would grab the files first and
	 * open the default editor. The files stay in the handoff for that function to take.
	 */
	const [arrival] = useState(() => {
		const files = peek();
		if (!files.length) return null;
		const working = files.find((x) => acceptsName({ accepts: ws.accepts }, x.name)) ?? null;
		const wanted = location.state?.fn;
		const fn = ws.listed.has(wanted)
			? wanted
			: ws.listed.has(ws.covered?.[wanted])
				? ws.covered[wanted]
				: working
					? ws.defaultTool
					: null;
		return fn ? { files, working, fn } : null;
	});
	const [file, setFile] = useState(() => arrival?.working ?? null);
	const [active, setActive] = useState(() => arrival?.fn ?? null);
	const [mountKey, setMountKey] = useState(0);
	const stolen = useRef(null);
	const [collapsed, setCollapsed] = useState(() => localStorage.getItem(RAIL_KEY) === "collapsed");
	const [confirm, setConfirm] = useState(null); // a pending action while the editor has unsaved edits
	const dirty = useRef(false);
	const fileRef = useRef(file);
	fileRef.current = file;
	// Files opened together with the working file (several images at once). Functions that
	// handle many files receive all of them; the others get the working file only.
	const batchRef = useRef(arrival ? arrival.files.filter((x) => acceptsName({ accepts: ws.accepts }, x.name)) : []);
	const multiOpen = ws.items.some((it) => MULTI_FILE_TOOLS.has(it.id));

	useEffect(() => {
		document.title = `${ws.name} · Tool Box`;
		// StrictMode's rehearsal unmount (development only) runs the cleanup below before a
		// lazily loaded function has taken the arriving files; hand them back on remount.
		if (stolen.current) {
			give(stolen.current);
			stolen.current = null;
		}
		return () => {
			document.title = "Tool Box — Private, in-browser productivity tools";
			const left = take(); // never leak the working file into an unrelated tool page
			if (arrival && left === arrival.files) stolen.current = left;
		};
	}, [ws.name, take, give, arrival]);

	useEffect(() => {
		localStorage.setItem(RAIL_KEY, collapsed ? "collapsed" : "open");
	}, [collapsed]);

	/** Mounts a function, handing it the working file (or the files opened with it) so it opens straight away. */
	const mount = useCallback(
		(toolId, f) => {
			give(filesForTool(toolId, f, batchRef.current));
			dirty.current = false;
			setActive(toolId);
			setMountKey((k) => k + 1);
		},
		[give],
	);

	/** Runs `action` now, or after the user agrees to drop unsaved edits. */
	const guard = useCallback((action) => {
		if (dirty.current) setConfirm(() => action);
		else action();
	}, []);

	const openTool = (toolId) => guard(() => mount(toolId, fileRef.current));

	const closeFile = () =>
		guard(() => {
			give([]);
			dirty.current = false;
			batchRef.current = [];
			setFile(null);
			setActive(null);
		});

	const ctx = useMemo(
		() => ({
			categoryId: ws.category.id,
			name: ws.name,
			accepts: ws.accepts,
			file,
			/** Called by a tool's main dropzone: a file opened anywhere becomes the working file. */
			adopt: (files, { replace } = {}) => {
				const ok = files.filter((x) => acceptsName({ accepts: ws.accepts }, x.name));
				const f = ok[0];
				if (!f || f === fileRef.current) return;
				if (replace || !fileRef.current) {
					batchRef.current = ok;
					setFile(f);
				}
			},
			/** A tool's result becomes the working file; the current function reopens on it. */
			continueWith: (f) => {
				batchRef.current = [f];
				setFile(f);
				give([f]);
				dirty.current = false;
				setMountKey((k) => k + 1);
				toast.success("Working file updated", `Now working on “${f.name}”. Pick any function to keep going.`);
			},
			setDirty: (v) => {
				dirty.current = v;
			},
		}),
		[ws, file, give, toast],
	);

	const current = ws.items.find((it) => it.id === active) ?? null;
	const Component = current ? TOOL_COMPONENTS[current.id] : null;
	const fullBleed = current && FULL_BLEED_TOOLS.has(current.id);
	const FileIcon = ws.category.id === "image" ? ImageIcon : FileText;

	return (
		<WorkspaceContext.Provider value={ctx}>
			<div className="flex h-[calc(100vh-4rem)] min-h-0" data-testid="workspace">
				{/* ── Function rail ── */}
				<aside
					className={cn(
						"hidden shrink-0 flex-col border-r border-line bg-bg transition-[width] duration-200 lg:flex",
						collapsed ? "w-14" : "w-64",
					)}
					aria-label={`${ws.name} functions`}
				>
					<div
						className={cn(
							"flex h-14 items-center gap-2 border-b border-line",
							collapsed ? "justify-center px-2" : "px-4",
						)}
					>
						{!collapsed && (
							<>
								<ws.category.icon className="h-5 w-5 shrink-0 text-ink" strokeWidth={1.75} />
								<h1 className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink">{ws.name}</h1>
							</>
						)}
						<Button
							size="icon-sm"
							variant="ghost"
							onClick={() => setCollapsed((c) => !c)}
							aria-label={collapsed ? "Expand functions" : "Collapse functions"}
							title={collapsed ? "Expand" : "Collapse"}
						>
							{collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
						</Button>
					</div>

					{!collapsed && ws.accepts.length > 0 && (
						<div className="border-b border-line p-3">
							{file ? (
								<div className="rounded-xl border border-line bg-surface p-2.5" data-testid="working-file">
									<div className="flex items-start gap-2">
										<FileIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
										<div className="min-w-0 flex-1">
											<p className="truncate text-[13px] font-medium text-ink" title={file.name}>
												{file.name}
											</p>
											<p className="text-[11px] text-muted">{formatBytes(file.size)} · working file</p>
										</div>
									</div>
									<div className="mt-2 flex gap-1.5">
										<Button
											size="sm"
											variant="secondary"
											className="h-7 flex-1 px-2 text-[12px]"
											icon={<Download className="h-3.5 w-3.5" />}
											onClick={() => downloadBlob(file, file.name)}
										>
											Download
										</Button>
										<Button
											size="sm"
											variant="ghost"
											className="h-7 px-2 text-[12px]"
											icon={<X className="h-3.5 w-3.5" />}
											onClick={closeFile}
											aria-label="Close working file"
										>
											Close
										</Button>
									</div>
								</div>
							) : (
								<p className="px-1 text-[12px] text-muted">No file open. Open one to use every function on it.</p>
							)}
						</div>
					)}

					<nav className="flex-1 overflow-y-auto px-2 py-3 scrollbar-thin">
						{ws.groups.map((g) => (
							<div key={g.name ?? "all"} className="mb-4">
								{g.name && !collapsed && <p className="mb-1 px-2.5 text-[12px] font-medium text-subtle">{g.name}</p>}
								<div className="space-y-0.5">
									{g.items.map((it) => {
										const Icon = it.tool.icon;
										const on = it.id === active;
										return (
											<button
												key={it.id}
												type="button"
												onClick={() => openTool(it.id)}
												aria-current={on ? "page" : undefined}
												title={it.hint ?? it.tool.description}
												className={cn(
													"flex h-9 w-full items-center gap-3 rounded-full text-left text-[13px] font-medium transition-colors",
													collapsed ? "justify-center px-0" : "px-3",
													on ? "bg-surface-3 text-ink" : "text-muted hover:bg-surface-2 hover:text-ink",
												)}
												data-testid={`ws-${it.id}`}
											>
												<Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
												{!collapsed && <span className="truncate">{it.label ?? it.tool.name}</span>}
											</button>
										);
									})}
								</div>
							</div>
						))}
					</nav>

					{!collapsed && (
						<div className="space-y-1 border-t border-line p-3 text-[12px] text-muted">
							{ws.planned.length > 0 && (
								<p>
									{ws.planned.length} more function{ws.planned.length === 1 ? "" : "s"} on the roadmap.
								</p>
							)}
							<Link
								to={`/tools/${ws.category.id}`}
								className="inline-flex items-center gap-1 font-medium text-ink hover:text-accent"
							>
								<LayoutList className="h-3.5 w-3.5" /> Individual {ws.category.shortName} tools
							</Link>
						</div>
					)}
				</aside>

				{/* ── Main area ── */}
				<section className="min-w-0 flex-1 overflow-y-auto">
					{/* Small screens: the rail becomes a picker. */}
					<div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-bg/95 px-4 py-2 backdrop-blur lg:hidden">
						<ws.category.icon className="h-4 w-4 shrink-0 text-ink" />
						<select
							value={active ?? ""}
							onChange={(e) => e.target.value && openTool(e.target.value)}
							className="field-input h-9 flex-1 py-0 text-[13px]"
							aria-label={`${ws.name} function`}
						>
							<option value="">{ws.name}: choose a function</option>
							{ws.groups.map((g) => (
								<optgroup key={g.name ?? "all"} label={g.name ?? ws.name}>
									{g.items.map((it) => (
										<option key={it.id} value={it.id}>
											{it.label ?? it.tool.name}
										</option>
									))}
								</optgroup>
							))}
						</select>
						{file && (
							<Button
								size="icon-sm"
								variant="ghost"
								onClick={() => downloadBlob(file, file.name)}
								aria-label="Download working file"
							>
								<Download className="h-4 w-4" />
							</Button>
						)}
					</div>

					{!current ? (
						<Landing
							ws={ws}
							multiple={multiOpen}
							onOpen={(files) => {
								batchRef.current = files;
								setFile(files[0]);
								mount(ws.defaultTool, files[0]);
							}}
							onPick={openTool}
						/>
					) : fullBleed ? (
						<Suspense fallback={<Loading />}>
							<Component key={mountKey} tool={current.tool} />
						</Suspense>
					) : (
						<div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8">
							<FunctionHeader item={current} />
							<Suspense fallback={<Loading />}>
								<Component key={mountKey} tool={current.tool} />
							</Suspense>
							<p className="mt-10 flex items-center justify-center gap-1.5 text-center text-xs text-subtle">
								<ShieldCheck className="h-3.5 w-3.5" /> Everything in the {ws.name} runs in your browser.
							</p>
						</div>
					)}
				</section>
			</div>

			<Modal
				open={!!confirm}
				onClose={() => setConfirm(null)}
				title="Discard unsaved edits?"
				description="This function has edits. If you haven’t exported or applied them, they will be lost when you switch."
				footer={
					<div className="flex justify-end gap-2">
						<Button variant="ghost" onClick={() => setConfirm(null)} data-autofocus>
							Keep editing
						</Button>
						<Button
							variant="danger"
							onClick={() => {
								const action = confirm;
								setConfirm(null);
								dirty.current = false;
								action?.();
							}}
						>
							Discard and continue
						</Button>
					</div>
				}
			>
				<p className="text-sm text-muted">
					Tip: export first, then choose <strong className="text-ink">Continue editing</strong> to carry your changes
					into the next function.
				</p>
			</Modal>
		</WorkspaceContext.Provider>
	);
}

function FunctionHeader({ item }) {
	const Icon = item.tool.icon;
	return (
		<div className="mb-6">
			<div className="flex items-start gap-3">
				<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface-2 text-ink">
					<Icon className="h-5 w-5" strokeWidth={1.75} />
				</div>
				<div className="min-w-0">
					<h2 className="text-lg font-medium tracking-tight text-ink">{item.label ?? item.tool.name}</h2>
					<p className="text-[13px] text-muted">{item.hint ?? item.tool.description}</p>
				</div>
			</div>
			{item.tool.limitation && (
				<div className="mt-4">
					<Notice icon={<Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />}>{item.tool.limitation}</Notice>
				</div>
			)}
		</div>
	);
}

/** Shown before a function is chosen: open a file, or jump to any function. */
function Landing({ ws, onOpen, onPick, multiple = false }) {
	return (
		<div className="mx-auto w-full max-w-[1100px] px-4 py-8 sm:px-6 lg:px-8">
			<div className="mb-6 flex items-center gap-4">
				<div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line-strong bg-surface-2 text-ink">
					<ws.category.icon className="h-6 w-6" strokeWidth={1.75} />
				</div>
				<div>
					<h1 className="font-display text-3xl text-ink sm:text-4xl">{ws.name}</h1>
					<p className="mt-1 text-sm text-muted">{ws.tagline}</p>
				</div>
			</div>

			{ws.accepts.length > 0 && (
				<FileDropzone
					extensions={ws.accepts}
					multiple={multiple}
					onFiles={onOpen}
					title={
						multiple
							? `Open one or more ${ws.category.shortName.toLowerCase()}s to start`
							: `Open a ${ws.category.id === "pdf" ? "PDF" : ws.category.shortName.toLowerCase()} to start`
					}
					hint={
						multiple
							? "The first is the working file for every function. Functions that handle several at once, like text extraction, compress and resize, get them all."
							: "Every function in this workspace works on the same file. Results can be carried into the next step."
					}
				/>
			)}

			<div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
				{ws.groups.map((g) => (
					<div key={g.name ?? "all"} className="rounded-2xl border border-line bg-surface p-4">
						{g.name && <p className="mb-2 text-[12px] font-medium text-subtle">{g.name}</p>}
						<ul className="space-y-0.5">
							{g.items.map((it) => (
								<li key={it.id}>
									<button
										type="button"
										onClick={() => onPick(it.id)}
										className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] text-ink transition hover:bg-surface-2"
										title={it.hint ?? it.tool.description}
									>
										<it.tool.icon className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
										<span className="flex-1 truncate">{it.label ?? it.tool.name}</span>
										<ArrowRight className="h-3.5 w-3.5 text-subtle opacity-0 transition group-hover:opacity-100" />
									</button>
								</li>
							))}
						</ul>
					</div>
				))}
			</div>
		</div>
	);
}
