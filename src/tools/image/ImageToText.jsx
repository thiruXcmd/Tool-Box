import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Files, ImageUp, Loader2, RotateCcw, ScanText, X } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, Notice, ProcessingProgress } from "../../components/file-processing/Status";
import { Button } from "../../components/common/Button";
import { Badge, Card } from "../../components/common/Misc";
import { Toggle } from "../../components/common/Field";
import { useToast } from "../../components/common/Toaster";
import { downloadBlob } from "../../utils/download";
import { formatBytes, outputName } from "../../utils/format";
import { uid } from "../../utils/cn";
import { IMAGE_EXT } from "./engine";
import { createOcrReader } from "./ocrImage";

/**
 * Copy text to the clipboard. When the Clipboard API is blocked, falls back to selecting
 * the text (in the given textarea, or a temporary hidden one) and the legacy copy command.
 */
async function copyText(text, area) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const temp = area ? null : document.createElement("textarea");
		const el = area ?? temp;
		if (temp) {
			temp.value = text;
			temp.setAttribute("readonly", "");
			temp.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
			document.body.appendChild(temp);
		}
		try {
			el.focus();
			el.select();
			return document.execCommand("copy");
		} catch {
			return false;
		} finally {
			temp?.remove();
		}
	}
}

function CopyButton({ text, area, size = "sm", variant = "secondary", className, testId, label = "Copy text" }) {
	const toast = useToast();
	const [copied, setCopied] = useState(false);
	const timer = useRef(0);
	useEffect(() => () => clearTimeout(timer.current), []);
	const iconCls = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
	return (
		<Button
			size={size}
			variant={variant}
			className={className}
			disabled={!text}
			data-testid={testId}
			icon={copied ? <Check className={iconCls} /> : <Copy className={iconCls} />}
			onClick={async () => {
				if (await copyText(text, area?.() ?? null)) {
					setCopied(true);
					clearTimeout(timer.current);
					timer.current = setTimeout(() => setCopied(false), 1500);
				} else
					toast.error("Couldn’t copy", "Your browser blocked clipboard access. Select the text and copy it manually.");
			}}
		>
			{copied ? "Copied" : label}
		</Button>
	);
}

/** What the clean-up did, in words. */
export function describeCleanup(info) {
	const done = ["lighting evened out"];
	if (info.inverted) done.push("light-on-dark text inverted");
	if (info.sharpened) done.push("sharpened");
	if (info.skew) done.push(`straightened by ${Math.abs(info.skew).toFixed(1)}°`);
	return `Cleaned up: ${done.join(", ")}.`;
}

/** Text of every read image in list order, each under its file name. Images without text are left out. */
export function combineTexts(items) {
	return items
		.filter((i) => i.status === "done" && i.text.trim())
		.map((i) => `--- ${i.file.name} ---\n${i.text}`)
		.join("\n\n");
}

const countWords = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** Short status for an image in the list. */
function ItemStatus({ item }) {
	switch (item.status) {
		case "queued":
			return <span className="text-xs text-muted">Waiting</span>;
		case "reading":
			return (
				<span className="flex items-center gap-2">
					<span className="h-1 w-16 overflow-hidden rounded-full bg-surface-3">
						<span
							className="block h-full rounded-full bg-accent transition-[width]"
							style={{ width: `${Math.max(4, Math.round(item.progress * 100))}%` }}
						/>
					</span>
					<span className="font-mono text-xs text-muted tabular-nums">{Math.round(item.progress * 100)}%</span>
				</span>
			);
		case "done": {
			const n = countWords(item.text);
			return n ? (
				<span className="text-xs text-muted">
					{n.toLocaleString()} {n === 1 ? "word" : "words"}
				</span>
			) : (
				<Badge tone="warning">No text</Badge>
			);
		}
		case "error":
			return <Badge tone="danger">Failed</Badge>;
		default:
			return <span className="text-xs text-muted">Cancelled</span>;
	}
}

export default function ImageToText() {
	const [items, setItems] = useState([]);
	const [activeId, setActiveId] = useState(null);
	const [enhance, setEnhance] = useState(true);
	const [busy, setBusy] = useState(false);
	const enhanceRef = useRef(enhance);
	enhanceRef.current = enhance;
	// Always the latest list, also between renders (the reading loop reads it).
	const itemsRef = useRef(items);
	const readerRef = useRef(null);
	const currentRef = useRef(null);
	const alive = useRef(true);
	// Set synchronously, so a second effect run (StrictMode) never starts a second reading loop.
	const looping = useRef(false);
	const areaRef = useRef(null);
	const area = () => areaRef.current;

	const commit = useCallback((fn) => {
		const next = fn(itemsRef.current);
		itemsRef.current = next;
		setItems(next);
	}, []);
	const update = useCallback(
		(id, patch) => commit((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i))),
		[commit],
	);

	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
			// Checked a moment later: StrictMode unmounts and remounts once in development.
			setTimeout(() => {
				if (alive.current) return;
				currentRef.current?.ac.abort();
				readerRef.current?.close();
				readerRef.current = null;
				itemsRef.current.forEach((i) => URL.revokeObjectURL(i.url));
			}, 0);
		};
	}, []);

	// Read queued images one after another, sharing one recogniser.
	useEffect(() => {
		if (looping.current || !items.some((i) => i.status === "queued")) return;
		looping.current = true;
		setBusy(true);
		void (async () => {
			readerRef.current ??= createOcrReader();
			for (;;) {
				if (!alive.current) {
					looping.current = false;
					return;
				}
				const next = itemsRef.current.find((i) => i.status === "queued");
				if (!next) break;
				const ac = new AbortController();
				currentRef.current = { id: next.id, ac };
				update(next.id, { status: "reading", progress: 0, label: undefined, error: null });
				try {
					const result = await readerRef.current.read(next.file, {
						signal: ac.signal,
						enhance: enhanceRef.current,
						onProgress: (f, label) => {
							if (!ac.signal.aborted) update(next.id, { progress: Math.max(0, Math.min(1, f)), label });
						},
					});
					// Whoever cancelled this read has already set the image's new status.
					if (!ac.signal.aborted) update(next.id, { status: "done", result, text: result.text, progress: 1 });
				} catch (e) {
					if (!ac.signal.aborted) {
						console.error(e instanceof Error ? e.name : "Error");
						update(next.id, { status: "error", error: e?.message || "Something went wrong." });
					}
				}
				currentRef.current = null;
			}
			looping.current = false;
			if (alive.current) setBusy(false);
		})();
	}, [items, busy, update]);

	const add = useCallback(
		(files) => {
			if (!files.length) return;
			const fresh = files.map((file) => ({
				id: uid("ocr"),
				file,
				url: URL.createObjectURL(file),
				status: "queued",
				progress: 0,
				label: undefined,
				text: "",
				result: null,
				error: null,
			}));
			commit((list) => [...list, ...fresh]);
			setActiveId((a) => a ?? fresh[0].id);
		},
		[commit],
	);

	// Paste images (screenshots) straight from the clipboard.
	useEffect(() => {
		const onPaste = (e) => {
			if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
			const files = [...(e.clipboardData?.items ?? [])]
				.filter((i) => i.kind === "file" && i.type.startsWith("image/"))
				.map((i) => i.getAsFile())
				.filter(Boolean);
			if (!files.length) return;
			e.preventDefault();
			add(
				files.map((f) => {
					const sub = f.type.split("/")[1];
					const ext = sub === "jpeg" ? "jpg" : sub || "png";
					return new File([f], `pasted-image.${ext}`, { type: f.type });
				}),
			);
		};
		window.addEventListener("paste", onPaste);
		return () => window.removeEventListener("paste", onPaste);
	}, [add]);

	/** Queue images again (stopping the one being read, if it is among them). */
	const requeue = (ids) => {
		const set = new Set(ids);
		commit((list) =>
			list.map((i) =>
				set.has(i.id)
					? { ...i, status: "queued", progress: 0, label: undefined, error: null, result: null, text: "" }
					: i,
			),
		);
		if (currentRef.current && set.has(currentRef.current.id)) currentRef.current.ac.abort();
	};
	const cancelAll = () => {
		commit((list) =>
			list.map((i) =>
				i.status === "queued" || i.status === "reading" ? { ...i, status: "cancelled", progress: 0 } : i,
			),
		);
		currentRef.current?.ac.abort();
	};
	const remove = (id) => {
		const list = itemsRef.current;
		const idx = list.findIndex((i) => i.id === id);
		if (idx < 0) return;
		if (currentRef.current?.id === id) currentRef.current.ac.abort();
		URL.revokeObjectURL(list[idx].url);
		const rest = list.filter((i) => i.id !== id);
		commit(() => rest);
		if (activeId === id) setActiveId(rest[Math.min(idx, rest.length - 1)]?.id ?? null);
	};
	const clearAll = () => {
		currentRef.current?.ac.abort();
		itemsRef.current.forEach((i) => URL.revokeObjectURL(i.url));
		commit(() => []);
		setActiveId(null);
	};

	if (!items.length)
		return (
			<FileDropzone
				extensions={IMAGE_EXT}
				multiple
				onFiles={add}
				title="Drop images to extract their text"
				hint="Add one or many, or paste a screenshot with Ctrl+V. English text is read on your device; nothing is uploaded."
			/>
		);

	const active = items.find((i) => i.id === activeId) ?? items[0];
	const multi = items.length > 1;
	const finished = items.filter((i) => i.status === "done" || i.status === "error").length;
	const pending = items.filter((i) => i.status === "queued" || i.status === "reading").length;
	const reading = items.find((i) => i.status === "reading");
	const all = combineTexts(items);
	const doneWithText = items.filter((i) => i.status === "done" && i.text.trim()).length;
	const text = active.text;
	const result = active.result;
	const lines = text ? text.split("\n").length : 0;
	const words = countWords(text);

	return (
		<div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
			<div className="min-w-0 space-y-4">
				<Card className="overflow-hidden">
					<img
						src={active.url}
						alt={`Image being read: ${active.file.name}`}
						className="checkerboard block max-h-[50vh] w-full object-contain"
						data-testid="ocr-preview"
					/>
					<div className="flex items-center gap-3 border-t border-line px-4 py-3">
						<div className="min-w-0 flex-1">
							<p className="truncate text-[13px] font-medium text-ink" title={active.file.name}>
								{active.file.name}
							</p>
							<p className="text-xs text-muted">
								{formatBytes(active.file.size)}
								{result && (
									<>
										{" "}
										· {result.width} × {result.height} px
									</>
								)}
							</p>
						</div>
						{!multi && (
							<Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={clearAll}>
								New image
							</Button>
						)}
					</div>
				</Card>

				{multi && (
					<Card className="overflow-hidden">
						<div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
							<p className="text-[13px] font-medium text-ink">
								Images <span className="font-mono text-xs text-muted tabular-nums">{items.length}</span>
							</p>
							<Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={clearAll}>
								Clear all
							</Button>
						</div>
						<ul className="max-h-80 divide-y divide-line overflow-y-auto scrollbar-thin" data-testid="ocr-list">
							{items.map((it) => (
								<li
									key={it.id}
									data-testid="ocr-item"
									data-status={it.status}
									className={`flex items-center gap-3 px-3 py-2 ${it.id === active.id ? "bg-surface-2" : ""}`}
								>
									<button
										type="button"
										onClick={() => setActiveId(it.id)}
										className="flex min-w-0 flex-1 items-center gap-3 text-left"
										aria-current={it.id === active.id ? "true" : undefined}
										aria-label={`Show text of ${it.file.name}`}
									>
										<img
											src={it.url}
											alt=""
											className="h-10 w-10 shrink-0 rounded-md border border-line bg-white object-contain"
										/>
										<span className="min-w-0 flex-1">
											<span className="block truncate text-[13px] text-ink" title={it.file.name}>
												{it.file.name}
											</span>
											<ItemStatus item={it} />
										</span>
									</button>
									<button
										type="button"
										onClick={() => remove(it.id)}
										className="rounded-md p-1 text-muted hover:bg-surface-3 hover:text-danger"
										aria-label={`Remove ${it.file.name}`}
									>
										<X className="h-3.5 w-3.5" />
									</button>
								</li>
							))}
						</ul>
					</Card>
				)}

				<Card className="p-4">
					<Toggle
						label="Clean up photo before reading"
						description="Evens out shadows, boosts faint text, sharpens soft photos and straightens tilted ones. Changing this reads every image again."
						checked={enhance}
						onChange={(on) => {
							setEnhance(on);
							enhanceRef.current = on;
							requeue(itemsRef.current.map((i) => i.id));
						}}
					/>
				</Card>
				<FileDropzone
					extensions={IMAGE_EXT}
					multiple
					onFiles={add}
					compact
					consumeHandoff={false}
					title="Add more images"
				/>
			</div>

			<div className="min-w-0 space-y-4">
				{busy && reading && (
					<ProcessingProgress
						progress={(finished + reading.progress) / Math.max(1, finished + pending)}
						label={
							multi
								? `Image ${finished + 1} of ${finished + pending} · ${reading.label ?? "Reading text"}`
								: (reading.label ?? "Reading text")
						}
						onCancel={cancelAll}
					/>
				)}

				{multi && doneWithText > 0 && (
					<div
						className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
						data-testid="ocr-all"
					>
						<Files className="h-4 w-4 shrink-0 text-muted" />
						<p className="min-w-0 flex-1 text-[13px] text-muted">
							Text of {doneWithText} {doneWithText === 1 ? "image" : "images"}, in list order, each under its file name.
						</p>
						<CopyButton text={all} testId="copy-all" label="Copy all" />
						<Button
							size="sm"
							icon={<Download className="h-3.5 w-3.5" />}
							onClick={() => downloadBlob(new Blob([all], { type: "text/plain;charset=utf-8" }), "extracted-text.txt")}
							data-testid="download-all"
						>
							Download all .txt
						</Button>
					</div>
				)}

				{active.status === "queued" && (
					<Card className="flex items-center gap-3 p-5 text-sm text-muted">
						<Loader2 className="h-4 w-4 animate-spin" /> Waiting to be read…
					</Card>
				)}
				{active.status === "reading" && multi && (
					<Card className="flex items-center gap-3 p-5 text-sm text-muted">
						<Loader2 className="h-4 w-4 animate-spin text-accent" /> {active.label ?? "Reading text"}…{" "}
						{Math.round(active.progress * 100)}%
					</Card>
				)}
				{active.status === "cancelled" && (
					<Card className="flex flex-col items-start gap-3 p-5">
						<p className="text-sm text-muted">Text recognition was cancelled for this image.</p>
						<Button
							variant="primary"
							icon={<ScanText className="h-4 w-4" />}
							onClick={() => requeue(items.filter((i) => i.status === "cancelled").map((i) => i.id))}
							data-testid="run"
						>
							{items.filter((i) => i.status === "cancelled").length > 1 ? "Read cancelled images" : "Extract text"}
						</Button>
					</Card>
				)}
				{active.status === "error" && (
					<ErrorMessage
						message={active.error}
						action={
							<Button size="sm" icon={<ImageUp className="h-3.5 w-3.5" />} onClick={() => requeue([active.id])}>
								Try again
							</Button>
						}
					/>
				)}
				{active.status === "done" && result && !result.text && (
					<Notice tone="warning" icon={<ScanText className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}>
						No text was found in this image. Text that is very small, blurred, handwritten or not in English may not be
						readable.
					</Notice>
				)}
				{active.status === "done" && result && result.text && (
					<>
						{result.confidence < 60 && (
							<Notice tone="warning" icon={<ScanText className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}>
								Some of this text was hard to read ({Math.round(result.confidence)}% confidence). Check it against the
								image before using it. A sharper or larger image gives better results.
							</Notice>
						)}
						<Card className="overflow-hidden">
							<div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
								<p className="text-[13px] text-muted" data-testid="ocr-stats">
									{lines.toLocaleString()} {lines === 1 ? "line" : "lines"} · {words.toLocaleString()}{" "}
									{words === 1 ? "word" : "words"} · {Math.round(result.confidence)}% confidence
									{result.enhanced && (
										<span className="block text-xs" data-testid="ocr-cleanup" data-ms={Math.round(result.enhanced.ms)}>
											{describeCleanup(result.enhanced)}
										</span>
									)}
								</p>
								<div className="ml-auto flex flex-wrap items-center gap-2">
									<CopyButton text={text} area={area} testId="copy-top" label="Copy" />
									<Button
										size="sm"
										variant="primary"
										icon={<Download className="h-3.5 w-3.5" />}
										onClick={() =>
											downloadBlob(
												new Blob([text], { type: "text/plain;charset=utf-8" }),
												outputName(active.file.name, "", "txt"),
											)
										}
										data-testid="download"
									>
										Download .txt
									</Button>
								</div>
							</div>
							<textarea
								ref={areaRef}
								value={text}
								onChange={(e) => update(active.id, { text: e.target.value })}
								wrap="off"
								spellCheck={false}
								className="block h-[60vh] w-full resize-none overflow-auto bg-surface p-4 font-mono text-[13px] leading-relaxed whitespace-pre text-ink outline-none scrollbar-thin"
								style={{ tabSize: 4 }}
								aria-label={`Extracted text of ${active.file.name}`}
								data-testid="text-output"
							/>
							<div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
								<p className="text-xs text-muted">
									Line breaks and spacing follow the image. You can correct the text before copying.
								</p>
								<CopyButton
									text={text}
									area={area}
									size="md"
									variant="primary"
									className="ml-auto"
									testId="copy-bottom"
								/>
							</div>
						</Card>
					</>
				)}
			</div>
		</div>
	);
}
