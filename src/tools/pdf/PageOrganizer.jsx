import { useEffect, useMemo, useRef, useState } from "react";
import {
	ArrowLeft,
	ArrowRight,
	Check,
	Copy,
	FilePlus2,
	FileOutput,
	RotateCcw,
	RotateCw,
	Save,
	SquareDashed,
	Trash2,
	Undo2,
	ArrowDownUp,
} from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Checkbox } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { PdfThumbnail } from "../../components/pdf/PdfThumbnail";
import { moveItem } from "../../components/file-processing/FileQueue";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { bytesToBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
import { formatPageList } from "../../utils/pageRange";
import { cn, uid } from "../../utils/cn";
import { useToast } from "../../components/common/Toaster";
const COPY = {
	organize: {
		hint: "Drag to reorder. Select pages to rotate, duplicate or delete them, or insert blank pages.",
		action: "Save PDF",
		suffix: "organized",
		done: "Your PDF is reorganised",
	},
	rotate: {
		hint: "Hover a page to rotate it, or select pages and rotate them together.",
		action: "Save rotated PDF",
		suffix: "rotated",
		done: "Pages rotated",
	},
	delete: {
		hint: "Click the pages you want to remove.",
		action: "Delete pages",
		suffix: "edited",
		done: "Pages deleted",
	},
	rearrange: {
		hint: "Drag pages into the order you want, or use the arrows on each page.",
		action: "Save new order",
		suffix: "reordered",
		done: "Pages rearranged",
	},
	extract: {
		hint: "Click the pages you want to keep in a new PDF.",
		action: "Extract pages",
		suffix: "extract",
		done: "Pages extracted",
	},
	duplicate: {
		hint: "Select pages, then duplicate them. Copies appear right after each original.",
		action: "Save PDF",
		suffix: "duplicated",
		done: "Pages duplicated",
	},
	"add-blank": {
		hint: "Select a page and insert a blank page before or after it, or add one at the end.",
		action: "Save PDF",
		suffix: "with-blank-pages",
		done: "Blank pages added",
	},
};
function PageCard({
	item,
	index,
	doc,
	selected,
	mode,
	marked,
	dragOver,
	onClick,
	onRotate,
	onMove,
	onDragStart,
	onDragOver,
	onDrop,
	onDragEnd,
	count,
}) {
	const sortable = mode === "organize" || mode === "rearrange";
	const showRotate = mode === "organize" || mode === "rotate";
	const width = 128;
	return (
		<div
			draggable={sortable}
			onDragStart={(e) => {
				e.dataTransfer.effectAllowed = "move";
				onDragStart();
			}}
			onDragOver={(e) => {
				e.preventDefault();
				onDragOver();
			}}
			onDrop={(e) => {
				e.preventDefault();
				onDrop();
			}}
			onDragEnd={onDragEnd}
			className={cn(
				"group relative flex flex-col items-center gap-2 rounded-xl p-2 transition",
				dragOver && "bg-surface-3 ring-2 ring-accent/40",
				sortable && "cursor-grab active:cursor-grabbing",
			)}
			data-testid="page-card"
		>
			<button
				type="button"
				onClick={onClick}
				className={cn(
					"relative rounded-md outline-offset-4 transition",
					selected && !marked && "ring-[3px] ring-accent ring-offset-2 ring-offset-bg",
					marked && "ring-[3px] ring-danger ring-offset-2 ring-offset-bg",
				)}
				aria-pressed={selected}
				aria-label={`Page ${index + 1}${item.source === null ? " (blank)" : ""}`}
			>
				{item.source === null ? (
					<div
						className="flex items-center justify-center rounded-[3px] bg-white text-[11px] text-slate-400 shadow-[0_0_0_1px_rgb(0_0_0/0.08)]"
						style={{
							width,
							height: width * ((item.size?.[1] ?? 842) / (item.size?.[0] ?? 595)),
						}}
					>
						Blank
					</div>
				) : (
					<div className={cn(marked && "opacity-40")}>
						<PdfThumbnail doc={doc} pageNumber={item.source + 1} width={width} rotation={item.rotate} />
					</div>
				)}
				{marked && (
					<div className="absolute inset-0 flex items-center justify-center">
						<div className="rounded-full bg-danger p-2 text-white shadow-lg">
							<Trash2 className="h-4 w-4" />
						</div>
					</div>
				)}
				{selected && !marked && (
					<div className="absolute -top-2 -right-2 rounded-full bg-pill p-1 text-pill-ink shadow">
						<Check className="h-3 w-3" strokeWidth={3} />
					</div>
				)}
			</button>

			{(showRotate || sortable) && (
				<div className="absolute top-3 left-1/2 flex -translate-x-1/2 gap-0.5 rounded-xl border border-line bg-surface/95 p-0.5 opacity-0 shadow-lift backdrop-blur transition group-focus-within:opacity-100 group-hover:opacity-100">
					{sortable && (
						<button
							className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
							onClick={() => onMove(-1)}
							disabled={index === 0}
							aria-label="Move left"
							title="Move left"
						>
							<ArrowLeft className="h-3.5 w-3.5" />
						</button>
					)}
					{showRotate && (
						<>
							<button
								className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink"
								onClick={() => onRotate(-90)}
								aria-label="Rotate left"
								title="Rotate left"
							>
								<RotateCcw className="h-3.5 w-3.5" />
							</button>
							<button
								className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink"
								onClick={() => onRotate(90)}
								aria-label="Rotate right"
								title="Rotate right"
							>
								<RotateCw className="h-3.5 w-3.5" />
							</button>
						</>
					)}
					{sortable && (
						<button
							className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
							onClick={() => onMove(1)}
							disabled={index === count - 1}
							aria-label="Move right"
							title="Move right"
						>
							<ArrowRight className="h-3.5 w-3.5" />
						</button>
					)}
				</div>
			)}

			<span className="text-xs text-muted tabular-nums">
				{index + 1}
				{item.source !== null && item.source !== index && <span className="text-subtle"> (was {item.source + 1})</span>}
				{item.rotate % 360 !== 0 && <span className="text-accent"> · {((item.rotate % 360) + 360) % 360}°</span>}
			</span>
		</div>
	);
}
export function PageOrganizer({ mode }) {
	const pdf = usePdfFile();
	const job = useJob();
	const toast = useToast();
	const [pages, setPages] = useState([]);
	const [selected, setSelected] = useState(new Set());
	const [history, setHistory] = useState([]);
	const [separate, setSeparate] = useState(false);
	const lastClicked = useRef(null);
	const [dragIndex, setDragIndex] = useState(null);
	const [overIndex, setOverIndex] = useState(null);
	const initial = useMemo(
		() =>
			Array.from({ length: pdf.pageCount }, (_, i) => ({
				key: `p${i}`,
				source: i,
				rotate: 0,
			})),
		[pdf.pageCount],
	);
	useEffect(() => {
		setPages(initial);
		setSelected(new Set());
		setHistory([]);
	}, [initial]);
	const commit = (next) => {
		setHistory((h) => [...h.slice(-30), pages]);
		setPages(next);
	};
	const undo = () => {
		if (!history.length) return;
		setPages(history[history.length - 1]);
		setHistory(history.slice(0, -1));
	};
	const changed = useMemo(
		() => pages.length !== initial.length || pages.some((p, i) => p.source !== i || p.rotate % 360 !== 0),
		[pages, initial],
	);
	const selectedIdx = pages.map((p, i) => (selected.has(p.key) ? i : -1)).filter((i) => i >= 0);
	const clickPage = (index, e) => {
		if (mode === "rearrange") return;
		const key = pages[index].key;
		setSelected((prev) => {
			const next = new Set(prev);
			if (e.shiftKey && lastClicked.current !== null) {
				const [a, b] = [lastClicked.current, index].sort((x, y) => x - y);
				for (let i = a; i <= b; i++) next.add(pages[i].key);
			} else if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
		lastClicked.current = index;
	};
	const rotate = (keys, deg) =>
		commit(
			pages.map((p) =>
				!keys || keys.has(p.key)
					? {
							...p,
							rotate: p.rotate + deg,
						}
					: p,
			),
		);
	const sizeOf = async (index) => {
		const ref = pages[index];
		if (ref?.source === null && ref.size) return ref.size;
		if (!pdf.doc || !ref || ref.source === null) return [595.28, 841.89];
		const vp = (await pdf.doc.getPage(ref.source + 1)).getViewport({ scale: 1 });
		return [vp.width, vp.height];
	};
	const insertBlank = async (where) => {
		if (where === "end") {
			const size = await sizeOf(pages.length - 1);
			commit([
				...pages,
				{
					key: uid("blank"),
					source: null,
					rotate: 0,
					size,
				},
			]);
			return;
		}
		const next = [...pages];
		// Insert from the back so indices stay valid.
		for (const i of [...selectedIdx].reverse()) {
			const size = await sizeOf(i);
			next.splice(where === "before" ? i : i + 1, 0, {
				key: uid("blank"),
				source: null,
				rotate: 0,
				size,
			});
		}
		commit(next);
	};
	const duplicate = () => {
		const next = [];
		for (const p of pages) {
			next.push(p);
			if (selected.has(p.key))
				next.push({
					...p,
					key: uid("dup"),
				});
		}
		commit(next);
	};
	const deleteSelected = () => {
		const next = pages.filter((p) => !selected.has(p.key));
		if (!next.length) {
			toast.warning("Keep at least one page", "A PDF needs at least one page.");
			return;
		}
		commit(next);
		setSelected(new Set());
	};
	const save = () =>
		job.run(async ({ signal, progress }) => {
			const name = pdf.file.name;
			if (mode === "extract") {
				const chosen = pages.filter((p) => selected.has(p.key) && p.source !== null).map((p) => p.source);
				const groups = separate ? chosen.map((c) => [c]) : [chosen];
				const outs = await runPdfJob("splitPdf", [pdf.bytes, groups], {
					signal,
					onProgress: progress,
				});
				return outs.map((b, i) => ({
					name: outputName(
						name,
						separate ? `page-${groups[i][0] + 1}` : `pages-${formatPageList(chosen).replace(/\s/g, "")}`,
						"pdf",
					),
					blob: bytesToBlob(b, "application/pdf"),
				}));
			}
			const list = mode === "delete" ? pages.filter((p) => !selected.has(p.key)) : pages;
			if (!list.length) throw new Error("You can’t delete every page. A PDF needs at least one page.");
			const plan = list.map((p) => ({
				source: p.source,
				rotate: ((p.rotate % 360) + 360) % 360,
				size: p.size,
			}));
			const out = await runPdfJob("applyPagePlan", [pdf.bytes, plan], {
				signal,
				onProgress: progress,
			});
			return [
				{
					name: outputName(name, COPY[mode].suffix, "pdf"),
					blob: bytesToBlob(out, "application/pdf"),
				},
			];
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result) {
		return (
			<ResultPanel
				title={COPY[mode].done}
				outputs={job.result}
				zipName={outputName(pdf.file.name, "pages", "zip")}
				preview={job.result.length === 1 ? "pdf" : "none"}
				onReset={job.reset}
				resetLabel="Keep editing"
			/>
		);
	}
	const canSave =
		mode === "extract"
			? selectedIdx.length > 0
			: mode === "delete"
				? selectedIdx.length > 0 && selectedIdx.length < pages.length
				: changed;
	return (
		<div className="space-y-4">
			<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />

			{/* Toolbar */}
			<div className="sticky top-16 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 p-2 shadow-card backdrop-blur">
				{mode !== "rearrange" && (
					<>
						<Button size="sm" variant="ghost" onClick={() => setSelected(new Set(pages.map((p) => p.key)))}>
							Select all
						</Button>
						<Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={!selected.size}>
							Clear
						</Button>
						<span className="mx-1 h-5 w-px bg-line" />
					</>
				)}
				{(mode === "organize" || mode === "rotate") && (
					<>
						<Button
							size="sm"
							icon={<RotateCcw className="h-3.5 w-3.5" />}
							onClick={() => rotate(selected.size ? selected : null, -90)}
						>
							{selected.size ? "Rotate selected" : "Rotate all"} left
						</Button>
						<Button
							size="sm"
							icon={<RotateCw className="h-3.5 w-3.5" />}
							onClick={() => rotate(selected.size ? selected : null, 90)}
							data-testid="rotate-right"
						>
							{selected.size ? "Rotate selected" : "Rotate all"} right
						</Button>
					</>
				)}
				{(mode === "organize" || mode === "duplicate") && (
					<Button size="sm" icon={<Copy className="h-3.5 w-3.5" />} onClick={duplicate} disabled={!selected.size}>
						Duplicate selected
					</Button>
				)}
				{mode === "organize" && (
					<Button
						size="sm"
						icon={<Trash2 className="h-3.5 w-3.5" />}
						onClick={deleteSelected}
						disabled={!selected.size}
					>
						Delete selected
					</Button>
				)}
				{(mode === "organize" || mode === "add-blank") && (
					<>
						<Button
							size="sm"
							icon={<SquareDashed className="h-3.5 w-3.5" />}
							onClick={() => insertBlank("before")}
							disabled={!selected.size}
						>
							Blank before
						</Button>
						<Button
							size="sm"
							icon={<SquareDashed className="h-3.5 w-3.5" />}
							onClick={() => insertBlank("after")}
							disabled={!selected.size}
						>
							Blank after
						</Button>
						<Button
							size="sm"
							icon={<FilePlus2 className="h-3.5 w-3.5" />}
							onClick={() => insertBlank("end")}
							disabled={!pdf.doc || !pages.length}
							data-testid="blank-end"
						>
							Blank at end
						</Button>
					</>
				)}
				{(mode === "organize" || mode === "rearrange") && (
					<Button size="sm" icon={<ArrowDownUp className="h-3.5 w-3.5" />} onClick={() => commit([...pages].reverse())}>
						Reverse order
					</Button>
				)}
				{mode === "extract" && (
					<Checkbox checked={separate} onChange={setSeparate} label="Each page as a separate PDF" />
				)}
				<div className="ml-auto flex items-center gap-2">
					{mode !== "delete" && mode !== "extract" && (
						<Button
							size="sm"
							variant="ghost"
							icon={<Undo2 className="h-3.5 w-3.5" />}
							onClick={undo}
							disabled={!history.length}
						>
							Undo
						</Button>
					)}
					<Button
						variant={mode === "delete" ? "danger" : "primary"}
						size="sm"
						icon={
							mode === "extract" ? (
								<FileOutput className="h-3.5 w-3.5" />
							) : mode === "delete" ? (
								<Trash2 className="h-3.5 w-3.5" />
							) : (
								<Save className="h-3.5 w-3.5" />
							)
						}
						onClick={save}
						disabled={!canSave || job.running || !pdf.bytes}
						data-testid="run"
					>
						{COPY[mode].action}
						{(mode === "delete" || mode === "extract") && selectedIdx.length > 0 && ` (${selectedIdx.length})`}
					</Button>
				</div>
			</div>

			<p className="px-1 text-[13px] text-muted">
				{COPY[mode].hint} {mode !== "rearrange" && <span className="text-subtle">Shift-click to select a range.</span>}
			</p>

			{job.status === "running" && (
				<ProcessingProgress progress={job.progress} label={job.label} onCancel={job.cancel} />
			)}
			{job.status === "error" && <ErrorMessage message={job.error} />}

			{pdf.doc ? (
				<div className="grid grid-cols-2 gap-x-2 gap-y-4 rounded-2xl border border-line bg-canvas/40 p-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8">
					{pages.map((item, i) => (
						<PageCard
							key={item.key}
							item={item}
							index={i}
							count={pages.length}
							doc={pdf.doc}
							mode={mode}
							selected={selected.has(item.key)}
							marked={mode === "delete" && selected.has(item.key)}
							dragOver={overIndex === i && dragIndex !== null && dragIndex !== i}
							onClick={(e) => clickPage(i, e)}
							onRotate={(deg) => rotate(new Set([item.key]), deg)}
							onMove={(dir) => commit(moveItem(pages, i, i + dir))}
							onDragStart={() => setDragIndex(i)}
							onDragOver={() => setOverIndex(i)}
							onDrop={() => {
								if (dragIndex !== null && dragIndex !== i) commit(moveItem(pages, dragIndex, i));
								setDragIndex(null);
								setOverIndex(null);
							}}
							onDragEnd={() => {
								setDragIndex(null);
								setOverIndex(null);
							}}
						/>
					))}
				</div>
			) : (
				<div className="h-64 animate-pulse rounded-2xl bg-surface-2" />
			)}
		</div>
	);
}
