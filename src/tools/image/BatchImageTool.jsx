import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Brush, Loader2, Wand2 } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { FileQueue } from "../../components/file-processing/FileQueue";
import { ErrorMessage, ProcessingProgress, FileSizeDisplay } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Card, Panel } from "../../components/common/Misc";
import { useJob } from "../../hooks/useJob";
import { formatBytes, percentChange } from "../../utils/format";
import { uid, cn } from "../../utils/cn";
import { IMAGE_EXT, readDimensions, nextFrame, throwIfAborted } from "./engine";

/** Input images with object URLs and lazily read pixel sizes. */
export function useImageItems() {
	const [items, setItems] = useState([]);
	const latest = useRef(items);
	latest.current = items;
	useEffect(() => () => latest.current.forEach((i) => URL.revokeObjectURL(i.url)), []);
	const add = useCallback((files) => {
		const fresh = files.map((file) => ({ id: uid("img"), file, url: URL.createObjectURL(file), width: 0, height: 0 }));
		setItems((prev) => [...prev, ...fresh]);
		fresh.forEach((it) =>
			readDimensions(it.file).then(
				(d) => setItems((prev) => prev.map((p) => (p.id === it.id ? { ...p, ...d } : p))),
				(e) => setItems((prev) => prev.map((p) => (p.id === it.id ? { ...p, error: e.message } : p))),
			),
		);
	}, []);
	const remove = useCallback(
		(id) =>
			setItems((prev) => {
				const gone = prev.find((p) => p.id === id);
				if (gone) URL.revokeObjectURL(gone.url);
				return prev.filter((p) => p.id !== id);
			}),
		[],
	);
	const clear = useCallback(
		() =>
			setItems((prev) => {
				prev.forEach((i) => URL.revokeObjectURL(i.url));
				return [];
			}),
		[],
	);
	return { items, setItems, add, remove, clear };
}

/**
 * Live preview of the selected image with the current settings. Re-renders
 * (debounced) whenever `settings` change, and shows the output size.
 */
function LivePreview({ item, settings, process, showSize, onEdit, editLabel }) {
	const [state, setState] = useState({ url: null, size: 0, note: null, busy: true, error: null });
	const [compare, setCompare] = useState(false);
	useEffect(() => {
		if (!item || item.error) return;
		const ac = new AbortController();
		let url = null;
		setState((s) => ({ ...s, busy: true }));
		const t = setTimeout(async () => {
			try {
				const out = await process(item, settings, { signal: ac.signal, preview: true });
				if (ac.signal.aborted) return;
				url = URL.createObjectURL(out.blob);
				setState({ url, size: out.blob.size, note: out.note ?? null, busy: false, error: null });
			} catch (e) {
				if (!ac.signal.aborted && e?.name !== "AbortError")
					setState({ url: null, size: 0, note: null, busy: false, error: e.message });
			}
		}, 250);
		return () => {
			clearTimeout(t);
			ac.abort();
			if (url) URL.revokeObjectURL(url);
		};
	}, [item, settings, process]);
	if (!item) return null;
	const shown = compare ? item.url : state.url;
	return (
		<Card className="overflow-hidden">
			<div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
				<p className="truncate text-[13px] font-medium text-ink">Preview · {item.file.name}</p>
				<div className="flex items-center gap-3">
					{state.busy && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
					{onEdit && (
						<button
							type="button"
							onClick={onEdit}
							className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent hover:border-accent"
							data-testid="open-editor"
						>
							<Brush className="h-3 w-3" /> {editLabel}
						</button>
					)}
					<button
						type="button"
						onPointerDown={() => setCompare(true)}
						onPointerUp={() => setCompare(false)}
						onPointerLeave={() => setCompare(false)}
						onKeyDown={(e) => e.key === " " && setCompare(true)}
						onKeyUp={() => setCompare(false)}
						className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted hover:text-ink"
						title="Hold to see the original"
					>
						Hold to compare
					</button>
				</div>
			</div>
			<div className="checkerboard flex min-h-64 items-center justify-center p-4" data-testid="live-preview">
				{state.error ? (
					<p className="text-sm text-danger">{state.error}</p>
				) : shown ? (
					<img
						src={shown}
						alt={compare ? "Original" : "Result preview"}
						className="max-h-[420px] max-w-full object-contain shadow-soft"
					/>
				) : (
					<Loader2 className="h-5 w-5 animate-spin text-muted" />
				)}
			</div>
			{showSize && state.url && !state.error && (
				<div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5">
					<FileSizeDisplay before={item.file.size} after={state.size} />
					{state.note && <span className="text-xs text-muted">{state.note}</span>}
				</div>
			)}
		</Card>
	);
}

/**
 * Shared workspace for batch image tools.
 *
 * `process(item, settings, { signal, preview })` returns `{ blob, name, note? }`
 * for one image. The shell handles the queue, live preview, progress, cancel,
 * per-file errors and the result panel.
 *
 * Optional `editor(item, close)` renders an interactive editor in place of the
 * preview for the selected image (opened from the preview's `editLabel` button).
 */
export function BatchImageTool({
	settings,
	process,
	panel,
	runLabel,
	runIcon = <Wand2 className="h-4 w-4" />,
	dropTitle,
	resultTitle = "Done",
	showSize = false,
	extensions = IMAGE_EXT,
	multiple = true,
	footer,
	runDisabled = false,
	editor,
	editLabel = "Edit",
}) {
	const { items, setItems, add, remove, clear } = useImageItems();
	const [selected, setSelected] = useState(null);
	const [editing, setEditing] = useState(false);
	const job = useJob();
	const current = items.find((i) => i.id === selected) ?? items[0];
	const queue = useMemo(
		() =>
			items.map((i) => ({
				id: i.id,
				file: i.file,
				error: i.error,
				meta: i.width ? `${i.width} × ${i.height}` : undefined,
				thumbnail: (
					<button
						type="button"
						onClick={() => setSelected(i.id)}
						className={cn("h-full w-full", current?.id === i.id && "ring-2 ring-accent ring-inset")}
						aria-label={`Preview ${i.file.name}`}
					>
						<img src={i.url} alt="" className="h-full w-full object-cover" />
					</button>
				),
			})),
		[items, current?.id],
	);
	const run = () =>
		job.run(async ({ signal, progress }) => {
			const outputs = [];
			const failed = [];
			const usable = items.filter((i) => !i.error);
			for (let n = 0; n < usable.length; n++) {
				throwIfAborted(signal);
				progress(n / usable.length, `Processing ${n + 1} of ${usable.length}: ${usable[n].file.name}`);
				await nextFrame();
				try {
					const out = await process(usable[n], settings, { signal, preview: false });
					outputs.push({ ...out, original: usable[n].file.size });
				} catch (e) {
					if (e?.name === "AbortError") throw e;
					failed.push(`${usable[n].file.name}: ${e.message}`);
				}
			}
			if (!outputs.length) throw new Error(failed.join(" ") || "No images could be processed.");
			return { outputs, failed };
		});
	if (items.length === 0)
		return (
			<FileDropzone
				extensions={extensions}
				multiple={multiple}
				onFiles={add}
				title={dropTitle ?? (multiple ? "Drop images here" : "Drop an image here")}
			/>
		);
	if (job.status === "done" && job.result) {
		const { outputs, failed } = job.result;
		const before = outputs.reduce((s, o) => s + o.original, 0),
			after = outputs.reduce((s, o) => s + o.blob.size, 0);
		const change = percentChange(before, after);
		const notes = outputs.filter((o) => o.note).map((o) => `${o.name}: ${o.note}`);
		return (
			<ResultPanel
				title={resultTitle}
				preview="image"
				outputs={outputs}
				originalSize={outputs.length === 1 && showSize ? outputs[0].original : undefined}
				zipName={`images-${new Date().toISOString().slice(0, 10)}`}
				description={
					<>
						{outputs.length > 1 && showSize && (
							<span className="block">
								{outputs.length} images · {formatBytes(before)} → {formatBytes(after)} (
								{change <= 0 ? `${Math.abs(change).toFixed(1)}% smaller` : `${change.toFixed(1)}% larger`})
							</span>
						)}
						{notes.slice(0, 5).map((n) => (
							<span key={n} className="block text-xs">
								{n}
							</span>
						))}
						{failed.length > 0 && (
							<span className="mt-1 block text-danger">
								{failed.length} skipped: {failed.join(" ")}
							</span>
						)}
					</>
				}
				onReset={() => {
					job.reset();
					clear();
					setSelected(null);
				}}
				resetLabel="Process other images"
			>
				<Button size="sm" variant="ghost" onClick={job.reset}>
					Change settings
				</Button>
			</ResultPanel>
		);
	}
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_340px]">
			<div className="min-w-0 space-y-4">
				{editor && editing && current && !current.error ? (
					editor(current, () => setEditing(false))
				) : (
					<LivePreview
						item={current}
						settings={settings}
						process={process}
						showSize={showSize}
						onEdit={editor && current && !current.error ? () => setEditing(true) : undefined}
						editLabel={editLabel}
					/>
				)}
				<FileQueue
					items={queue}
					onRemove={remove}
					onReorder={(q) => setItems(q.map((x) => items.find((i) => i.id === x.id)))}
					sortable={false}
				/>
				{multiple && (
					<FileDropzone
						extensions={extensions}
						multiple
						onFiles={add}
						compact
						consumeHandoff={false}
						title="Add more images"
					/>
				)}
			</div>
			<div className="space-y-4">
				<Panel title="Settings">
					<div className="space-y-4">{panel}</div>
					<Button
						variant="primary"
						size="lg"
						className="mt-5 w-full"
						icon={runIcon}
						onClick={run}
						disabled={runDisabled || job.running || !items.some((i) => !i.error)}
						data-testid="run"
					>
						{runLabel}
						{items.length > 1 ? ` (${items.length})` : ""}
					</Button>
					{footer && <div className="mt-3 text-xs text-muted">{footer}</div>}
				</Panel>
				{job.status === "running" && (
					<ProcessingProgress progress={job.progress} label={job.label} onCancel={job.cancel} />
				)}
				{job.status === "error" && <ErrorMessage message={job.error} />}
			</div>
		</div>
	);
}
