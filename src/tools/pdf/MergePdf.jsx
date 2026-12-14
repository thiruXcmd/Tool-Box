import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownAZ, Merge, Plus } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { FileQueue } from "../../components/file-processing/FileQueue";
import { ErrorMessage, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Misc";
import { PdfThumbnail } from "../../components/pdf/PdfThumbnail";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { closePdf, openPdf, PdfPasswordError } from "../../services/pdf-engine/pdfjs";
import { bytesToBlob } from "../../utils/download";
import { uid } from "../../utils/cn";
import { outputName } from "../../utils/format";
export default function MergePdf(_) {
	const [items, setItems] = useState([]);
	const job = useJob();
	const docs = useRef(new Map());
	// Free pdf.js documents on unmount.
	useEffect(() => {
		const map = docs.current;
		return () => map.forEach((d) => closePdf(d));
	}, []);
	const add = useCallback((files) => {
		const fresh = files.map((file) => ({
			id: uid("pdf"),
			file,
		}));
		setItems((prev) => [...prev, ...fresh]);
		job.reset();
		for (const item of fresh) {
			item.file
				.arrayBuffer()
				.then((buf) => openPdf(buf))
				.then((doc) => {
					docs.current.set(item.id, doc);
					setItems((prev) =>
						prev.map((p) =>
							p.id === item.id
								? {
										...p,
										pages: doc.numPages,
										doc,
									}
								: p,
						),
					);
				})
				.catch((e) => {
					const error =
						e instanceof PdfPasswordError ? "Password-protected. Unlock it first." : "Could not be read as a PDF";
					setItems((prev) =>
						prev.map((p) =>
							p.id === item.id
								? {
										...p,
										error,
									}
								: p,
						),
					);
				});
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	const remove = (id) => {
		closePdf(docs.current.get(id));
		docs.current.delete(id);
		setItems((prev) => prev.filter((p) => p.id !== id));
	};
	const valid = items.filter((i) => !i.error);
	const loading = items.some((i) => !i.error && i.pages === undefined);
	const totalPages = valid.reduce((s, i) => s + (i.pages ?? 0), 0);
	const merge = () =>
		job.run(async ({ signal, progress }) => {
			const buffers = await Promise.all(valid.map(async (i) => new Uint8Array(await i.file.arrayBuffer())));
			const out = await runPdfJob("mergePdfs", [buffers], {
				signal,
				onProgress: progress,
			});
			return {
				name: outputName(valid[0].file.name, "merged", "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (items.length === 0) {
		return <FileDropzone extensions={["pdf"]} multiple onFiles={add} title="Drop the PDFs you want to merge" />;
	}
	const queue = items.map((i) => ({
		id: i.id,
		file: i.file,
		error: i.error,
		meta: i.pages !== undefined ? `${i.pages} page${i.pages === 1 ? "" : "s"}` : "Reading…",
		thumbnail: i.doc ? <PdfThumbnail doc={i.doc} pageNumber={1} width={36} /> : undefined,
	}));
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_320px]">
			<div className="space-y-4">
				<FileQueue
					items={queue}
					onRemove={remove}
					onReorder={(q) => setItems(q.map((x) => items.find((i) => i.id === x.id)))}
				/>
				<FileDropzone
					extensions={["pdf"]}
					multiple
					onFiles={add}
					compact
					consumeHandoff={false}
					title="Add more PDFs"
				/>
			</div>

			<div className="space-y-4">
				<Panel title="Merge">
					<dl className="mb-5 space-y-2 text-sm">
						<div className="flex justify-between">
							<dt className="text-muted">Files</dt>
							<dd className="font-medium text-ink tabular-nums">{valid.length}</dd>
						</div>
						<div className="flex justify-between">
							<dt className="text-muted">Total pages</dt>
							<dd className="font-medium text-ink tabular-nums">{totalPages}</dd>
						</div>
					</dl>
					<p className="mb-4 text-xs text-muted">
						Files are merged top to bottom. Drag them, or use the arrows, to change the order.
					</p>
					<div className="flex flex-col gap-2">
						<Button
							variant="primary"
							size="lg"
							icon={<Merge className="h-4 w-4" />}
							onClick={merge}
							disabled={valid.length < 2 || loading || job.running}
							data-testid="run"
						>
							Merge {valid.length} PDFs
						</Button>
						<Button
							size="sm"
							variant="ghost"
							icon={<ArrowDownAZ className="h-4 w-4" />}
							onClick={() =>
								setItems((p) =>
									[...p].sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true })),
								)
							}
						>
							Sort by name
						</Button>
					</div>
					{valid.length < 2 && (
						<p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
							<Plus className="h-3 w-3" /> Add at least two valid PDFs.
						</p>
					)}
				</Panel>
			</div>

			<div className="lg:col-span-2">
				{job.status === "running" && (
					<ProcessingProgress progress={job.progress} label={job.label} onCancel={job.cancel} />
				)}
				{job.status === "error" && <ErrorMessage message={job.error} />}
				{job.status === "done" && job.result && (
					<ResultPanel
						title="Your PDFs are merged"
						description={`${valid.length} files combined into one ${totalPages}-page PDF.`}
						outputs={[job.result]}
						onReset={() => {
							job.reset();
							items.forEach((i) => remove(i.id));
						}}
						resetLabel="Merge other files"
					/>
				)}
			</div>
		</div>
	);
}
