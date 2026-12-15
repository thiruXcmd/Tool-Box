import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	ChevronDown,
	ChevronUp,
	Download,
	Loader2,
	PanelLeft,
	Search,
	X,
	ZoomIn,
	ZoomOut,
	Printer,
} from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { Button } from "../../components/common/Button";
import { PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { PdfThumbnail } from "../../components/pdf/PdfThumbnail";
import { ToolHeader } from "../../components/common/ToolHeader";
import { extractPageText, findTextRects } from "../../services/pdf-engine/pdfjs";
import { downloadBlob } from "../../utils/download";
import { cn } from "../../utils/cn";
import { anchorAt, restoreAnchor, useFileZoom } from "../../hooks/useFileZoom";
function PageView({ doc, pageNumber, size, zoom, query, active }) {
	const holder = useRef(null);
	const canvas = useRef(null);
	const [visible, setVisible] = useState(false);
	const [rendered, setRendered] = useState(false);
	const [hits, setHits] = useState([]);
	useEffect(() => {
		const el = holder.current;
		if (!el) return;
		const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "600px 0px" });
		io.observe(el);
		return () => io.disconnect();
	}, []);
	useEffect(() => {
		if (!visible) return;
		let task = null;
		let cancelled = false;
		(async () => {
			const page = await doc.getPage(pageNumber);
			if (cancelled || !canvas.current) return;
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const viewport = page.getViewport({ scale: zoom * dpr });
			const c = canvas.current;
			// Render offscreen first so the old image stays visible while zooming.
			const off = document.createElement("canvas");
			off.width = Math.floor(viewport.width);
			off.height = Math.floor(viewport.height);
			const t = page.render({
				canvas: off,
				viewport,
				background: "#ffffff",
			});
			task = t;
			try {
				await t.promise;
			} catch {
				return;
			}
			if (cancelled) return;
			c.width = off.width;
			c.height = off.height;
			c.getContext("2d").drawImage(off, 0, 0);
			off.width = off.height = 0;
			setRendered(true);
		})();
		return () => {
			cancelled = true;
			task?.cancel();
		};
	}, [visible, doc, pageNumber, zoom]);
	useEffect(() => {
		if (!visible || !query.trim()) {
			setHits([]);
			return;
		}
		let alive = true;
		doc
			.getPage(pageNumber)
			.then((p) => findTextRects(p, query))
			.then((h) => alive && setHits(h));
		return () => {
			alive = false;
		};
	}, [visible, doc, pageNumber, query]);
	return (
		<div
			ref={holder}
			data-page={pageNumber}
			className="relative mx-auto bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_4px_16px_rgb(0_0_0/0.12)]"
			style={{
				width: size.width * zoom,
				height: size.height * zoom,
			}}
		>
			<canvas ref={canvas} className="block h-full w-full" />
			{!rendered && (
				<div className="absolute inset-0 flex items-center justify-center">
					<Loader2 className="h-5 w-5 animate-spin text-slate-300" />
				</div>
			)}
			{hits.map((h, i) => (
				<div
					key={i}
					className={cn(
						"pointer-events-none absolute rounded-[2px] mix-blend-multiply",
						active ? "bg-amber-300/70" : "bg-yellow-200/70",
					)}
					style={{
						left: h.x * zoom,
						top: h.y * zoom,
						width: h.width * zoom,
						height: h.height * zoom,
					}}
				/>
			))}
		</div>
	);
}
export function PdfViewer({ tool, startWithSearch }) {
	const pdf = usePdfFile();
	const [sizes, setSizes] = useState([]);
	const [zoom, setZoom] = useState(1);
	const [current, setCurrent] = useState(1);
	const [thumbs, setThumbs] = useState(true);
	const [searchOpen, setSearchOpen] = useState(!!startWithSearch);
	const [query, setQuery] = useState("");
	const [committed, setCommitted] = useState("");
	const [results, setResults] = useState(null);
	const [searching, setSearching] = useState(false);
	const [activeResult, setActiveResult] = useState(0);
	const textCache = useRef(new Map());
	const scroller = useRef(null);
	const searchInput = useRef(null);
	// Page sizes at scale 1 so placeholders have the right shape before rendering.
	useEffect(() => {
		textCache.current = new Map();
		setResults(null);
		if (!pdf.doc) return setSizes([]);
		let alive = true;
		(async () => {
			const out = [];
			for (let n = 1; n <= pdf.doc.numPages; n++) {
				const vp = (await pdf.doc.getPage(n)).getViewport({ scale: 1 });
				out.push({
					width: vp.width,
					height: vp.height,
				});
			}
			if (!alive) return;
			setSizes(out);
			// Fit width on open.
			const avail = (scroller.current?.clientWidth ?? 900) - 64;
			setZoom(Math.min(1.5, Math.max(0.3, avail / Math.max(...out.map((s) => s.width)))));
		})();
		return () => {
			alive = false;
		};
	}, [pdf.doc]);
	// Track the page most in view.
	useEffect(() => {
		const root = scroller.current;
		if (!root || !sizes.length) return;
		const io = new IntersectionObserver(
			(entries) => {
				const best = entries
					.filter((e) => e.isIntersecting)
					.sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
				if (best) setCurrent(Number(best.target.dataset.page));
			},
			{
				root,
				threshold: [0.1, 0.3, 0.5, 0.7],
			},
		);
		root.querySelectorAll("[data-page]").forEach((el) => io.observe(el));
		return () => io.disconnect();
	}, [sizes, zoom]);
	const goTo = useCallback((n) => {
		const el = scroller.current?.querySelector(`[data-page="${n}"]`);
		el?.scrollIntoView({
			behavior: "smooth",
			block: "start",
		});
	}, []);
	const fit = (mode) => {
		const root = scroller.current;
		if (!root || !sizes.length) return;
		const s = sizes[current - 1] ?? sizes[0];
		const w = (root.clientWidth - 64) / s.width;
		const h = (root.clientHeight - 48) / s.height;
		setZoom(Math.max(0.2, Math.min(4, mode === "width" ? w : Math.min(w, h))));
	};
	// Ctrl+wheel and Ctrl+= / − / 0 with the pointer over the pages zoom the PDF, anchored at
	// the pointer; elsewhere on the page they zoom the browser as usual.
	const zoomAnchor = useRef(null);
	useFileZoom(
		scroller,
		(f, point) => {
			if (f === "reset") return fit("width");
			// Anchor on the page under the pointer, as it is on screen before this render.
			if (!zoomAnchor.current) {
				const hit = document.elementFromPoint(point.clientX, point.clientY)?.closest?.("[data-page]");
				const pageEl = hit ?? scroller.current?.querySelector(`[data-page="${current}"]`);
				if (pageEl) zoomAnchor.current = anchorAt(pageEl, point.clientX, point.clientY);
			}
			setZoom((z) => Math.min(4, Math.max(0.2, z * f)));
		},
		{ enabled: !!pdf.file && !pdf.encrypted && !pdf.error },
	);
	useLayoutEffect(() => {
		const a = zoomAnchor.current;
		zoomAnchor.current = null;
		restoreAnchor(scroller.current, a);
	}, [zoom]);
	const runSearch = async (q) => {
		setCommitted(q);
		setActiveResult(0);
		// If the document is still loading, the effect below runs the search once it is ready.
		if (!q.trim() || !pdf.doc) {
			setResults(null);
			return;
		}
		setSearching(true);
		const needle = q.trim().toLowerCase();
		const found = [];
		for (let n = 1; n <= pdf.doc.numPages; n++) {
			let text = textCache.current.get(n);
			if (text === undefined) {
				const page = await pdf.doc.getPage(n);
				text = (await extractPageText(page)).replace(/\s+/g, " ");
				textCache.current.set(n, text);
			}
			const lower = text.toLowerCase();
			let idx = lower.indexOf(needle);
			if (idx === -1) continue;
			const first = idx;
			let count = 0;
			while (idx !== -1) {
				count++;
				idx = lower.indexOf(needle, idx + needle.length);
			}
			found.push({
				page: n,
				count,
				snippet: [
					text.slice(Math.max(0, first - 40), first),
					text.slice(first, first + needle.length),
					text.slice(first + needle.length, first + needle.length + 60),
				],
			});
		}
		setResults(found);
		setSearching(false);
		if (found.length) goTo(found[0].page);
	};
	// Run (or re-run) a submitted search once the document is available.
	const runSearchRef = useRef(runSearch);
	runSearchRef.current = runSearch;
	const committedRef = useRef(committed);
	committedRef.current = committed;
	useEffect(() => {
		if (pdf.doc && committedRef.current.trim()) void runSearchRef.current(committedRef.current);
	}, [pdf.doc]);
	const stepResult = (dir) => {
		if (!results?.length) return;
		const next = (activeResult + dir + results.length) % results.length;
		setActiveResult(next);
		goTo(results[next].page);
	};
	// Keyboard shortcuts scoped to the viewer.
	useEffect(() => {
		const onKey = (e) => {
			const mod = e.ctrlKey || e.metaKey;
			if (mod && e.key.toLowerCase() === "f" && pdf.doc) {
				e.preventDefault();
				setSearchOpen(true);
				setTimeout(() => searchInput.current?.select(), 20);
				return;
			}
			if (e.target?.tagName === "INPUT") return;
			// Ctrl+= / − are left to useFileZoom: they zoom the PDF only with the pointer over it.
			if (e.key === "PageDown" || (e.key === "ArrowRight" && !mod)) {
				goTo(Math.min(current + 1, pdf.pageCount));
			} else if (e.key === "PageUp" || (e.key === "ArrowLeft" && !mod)) {
				goTo(Math.max(current - 1, 1));
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [current, goTo, pdf.doc, pdf.pageCount]);
	const totalHits = useMemo(() => results?.reduce((s, r) => s + r.count, 0) ?? 0, [results]);
	if (!pdf.file || pdf.encrypted || pdf.error) {
		return (
			<div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
				<ToolHeader tool={tool} />
				{!pdf.file ? (
					<FileDropzone extensions={["pdf"]} onFiles={pdf.select} title="Drop a PDF to open it" />
				) : (
					<PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />
				)}
			</div>
		);
	}
	return (
		<div className="flex h-[calc(100vh-4rem)] flex-col">
			{/* Toolbar */}
			<div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
				<Button
					size="icon"
					variant="ghost"
					onClick={() => setThumbs((t) => !t)}
					aria-label="Toggle thumbnails"
					aria-pressed={thumbs}
					className="hidden md:inline-flex"
				>
					<PanelLeft className="h-4 w-4" />
				</Button>
				<div className="min-w-0 max-w-[30vw] truncate text-sm font-medium text-ink" title={pdf.file.name}>
					{pdf.file.name}
				</div>
				<div className="mx-auto flex items-center gap-1">
					<input
						aria-label="Current page"
						className="field-input h-8 w-14 px-2 text-center tabular-nums"
						value={current}
						onChange={(e) => {
							const n = parseInt(e.target.value, 10);
							if (n >= 1 && n <= pdf.pageCount) goTo(n);
						}}
					/>
					<span className="text-[13px] text-muted">/ {pdf.pageCount}</span>
					<span className="mx-2 h-5 w-px bg-line" />
					<Button
						size="icon"
						variant="ghost"
						onClick={() => setZoom((z) => Math.max(0.2, z / 1.2))}
						aria-label="Zoom out"
					>
						<ZoomOut className="h-4 w-4" />
					</Button>
					<span className="w-12 text-center text-[13px] text-ink tabular-nums">{Math.round(zoom * 100)}%</span>
					<Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.min(4, z * 1.2))} aria-label="Zoom in">
						<ZoomIn className="h-4 w-4" />
					</Button>
					<Button size="sm" variant="ghost" onClick={() => fit("width")}>
						Fit width
					</Button>
					<Button size="sm" variant="ghost" onClick={() => fit("page")} className="hidden sm:inline-flex">
						Fit page
					</Button>
				</div>
				<div className="flex items-center gap-1">
					<Button
						size="icon"
						variant={searchOpen ? "secondary" : "ghost"}
						onClick={() => setSearchOpen((s) => !s)}
						aria-label="Search"
						aria-pressed={searchOpen}
					>
						<Search className="h-4 w-4" />
					</Button>
					<Button
						size="icon"
						variant="ghost"
						aria-label="Print"
						onClick={() => {
							const url = URL.createObjectURL(pdf.file);
							// Opens the browser's built-in viewer (same-origin blob URL), which has a print button.
							const w = window.open(url, "_blank");
							if (!w) downloadBlob(pdf.file, pdf.file.name);
							setTimeout(() => URL.revokeObjectURL(url), 6e4);
						}}
					>
						<Printer className="h-4 w-4" />
					</Button>
					<Button
						size="icon"
						variant="ghost"
						aria-label="Download"
						onClick={() => downloadBlob(pdf.file, pdf.file.name)}
					>
						<Download className="h-4 w-4" />
					</Button>
					<Button size="sm" variant="ghost" onClick={pdf.clear}>
						Close
					</Button>
				</div>
			</div>

			<div className="flex min-h-0 flex-1">
				{thumbs && pdf.doc && (
					<aside
						className="hidden w-44 shrink-0 overflow-y-auto border-r border-line bg-surface p-3 scrollbar-thin md:block"
						aria-label="Page thumbnails"
					>
						<div className="space-y-3">
							{Array.from({ length: pdf.pageCount }, (_, i) => (
								<button
									key={i}
									onClick={() => goTo(i + 1)}
									className={cn(
										"flex w-full flex-col items-center gap-1 rounded-xl p-1.5 transition",
										current === i + 1 ? "bg-surface-3" : "hover:bg-surface-2",
									)}
								>
									<PdfThumbnail doc={pdf.doc} pageNumber={i + 1} width={120} />
									<span className={cn("text-[11px]", current === i + 1 ? "font-semibold text-ink" : "text-muted")}>
										{i + 1}
									</span>
								</button>
							))}
						</div>
					</aside>
				)}

				<div
					ref={scroller}
					className="min-w-0 flex-1 overflow-auto bg-canvas scrollbar-thin"
					data-testid="viewer-scroll"
				>
					{pdf.doc && sizes.length > 0 ? (
						<div className="flex flex-col items-center gap-4 px-8 py-6" style={{ minWidth: "fit-content" }}>
							{sizes.map((s, i) => (
								<PageView
									key={i}
									doc={pdf.doc}
									pageNumber={i + 1}
									size={s}
									zoom={zoom}
									query={committed}
									active={results?.[activeResult]?.page === i + 1}
								/>
							))}
						</div>
					) : (
						<div className="flex h-full items-center justify-center">
							<Loader2 className="h-6 w-6 animate-spin text-muted" />
						</div>
					)}
				</div>

				{searchOpen && (
					<aside className="flex w-80 shrink-0 flex-col border-l border-line bg-surface" aria-label="Search">
						<form
							className="border-b border-line p-3"
							onSubmit={(e) => {
								e.preventDefault();
								void runSearch(query);
							}}
						>
							<div className="relative">
								<Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle" />
								<input
									ref={searchInput}
									autoFocus
									value={query}
									onChange={(e) => setQuery(e.target.value)}
									placeholder="Search in document"
									className="field-input pr-8 pl-9"
									data-testid="search-input"
								/>
								{query && (
									<button
										type="button"
										onClick={() => {
											setQuery("");
											void runSearch("");
										}}
										className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-subtle hover:text-ink"
										aria-label="Clear search"
									>
										<X className="h-3.5 w-3.5" />
									</button>
								)}
							</div>
							<div className="mt-2 flex items-center justify-between">
								<p className="text-xs text-muted" data-testid="search-summary">
									{searching
										? "Searching…"
										: results
											? results.length
												? `${totalHits} match${totalHits === 1 ? "" : "es"} on ${results.length} page${results.length === 1 ? "" : "s"}`
												: "No matches"
											: committed.trim() && !pdf.doc
												? "Loading document…"
												: "Press Enter to search"}
								</p>
								{results && results.length > 1 && (
									<div className="flex">
										<Button
											size="icon-sm"
											variant="ghost"
											type="button"
											onClick={() => stepResult(-1)}
											aria-label="Previous match"
										>
											<ChevronUp className="h-4 w-4" />
										</Button>
										<Button
											size="icon-sm"
											variant="ghost"
											type="button"
											onClick={() => stepResult(1)}
											aria-label="Next match"
										>
											<ChevronDown className="h-4 w-4" />
										</Button>
									</div>
								)}
							</div>
						</form>
						<ul className="flex-1 overflow-y-auto p-2 scrollbar-thin">
							{results?.map((r, i) => (
								<li key={r.page}>
									<button
										onClick={() => {
											setActiveResult(i);
											goTo(r.page);
										}}
										className={cn(
											"w-full rounded-xl p-2.5 text-left transition",
											i === activeResult ? "bg-surface-3" : "hover:bg-surface-2",
										)}
									>
										<p className="mb-1 text-[11px] font-semibold text-muted">
											Page {r.page} · {r.count} match{r.count === 1 ? "" : "es"}
										</p>
										<p className="line-clamp-3 text-[13px] leading-snug text-ink/80">
											…{r.snippet[0]}
											<mark className="rounded bg-yellow-200 px-0.5 text-ink dark:bg-yellow-500/40">
												{r.snippet[1]}
											</mark>
											{r.snippet[2]}…
										</p>
									</button>
								</li>
							))}
						</ul>
						<p className="border-t border-line p-3 text-[11px] text-muted">
							Searches selectable text only. Scanned pages need OCR (planned).
						</p>
					</aside>
				)}
			</div>
		</div>
	);
}
