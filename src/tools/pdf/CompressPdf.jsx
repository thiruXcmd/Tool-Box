import { useState } from "react";
import { FileArchive, Info } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, FileSizeDisplay, Notice, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Card, Panel } from "../../components/common/Misc";
import { Checkbox } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { renderPageToBlob } from "../../services/pdf-engine/pdfjs";
import { bytesToBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
import { cn } from "../../utils/cn";
/** DPI and JPEG quality for each strong-compression level. */
const LEVELS = {
	low: {
		dpi: 150,
		quality: 0.8,
		label: "Light",
		hint: "150 DPI · best quality",
	},
	medium: {
		dpi: 110,
		quality: 0.65,
		label: "Balanced",
		hint: "110 DPI · good for sharing",
	},
	high: {
		dpi: 72,
		quality: 0.5,
		label: "Maximum",
		hint: "72 DPI · smallest file",
	},
};
export default function CompressPdf(_) {
	const pdf = usePdfFile();
	const job = useJob();
	const [mode, setMode] = useState("lossless");
	const [level, setLevel] = useState("medium");
	const [stripMeta, setStripMeta] = useState(true);
	const compress = () =>
		job.run(async ({ signal, progress }) => {
			let out;
			if (mode === "lossless") {
				out = await runPdfJob("compressLossless", [pdf.bytes, { removeMetadata: stripMeta }], {
					signal,
					onProgress: progress,
				});
			} else {
				const { dpi, quality } = LEVELS[level];
				const doc = pdf.doc;
				const pages = [];
				for (let n = 1; n <= doc.numPages; n++) {
					if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
					progress(((n - 1) / doc.numPages) * 0.85, `Rendering page ${n} of ${doc.numPages}`);
					const page = await doc.getPage(n);
					const vp = page.getViewport({ scale: 1 });
					const { blob } = await renderPageToBlob(doc, n, {
						scale: dpi / 72,
						type: "image/jpeg",
						quality,
						signal,
					});
					pages.push({
						bytes: new Uint8Array(await blob.arrayBuffer()),
						kind: "jpg",
						pageSize: [vp.width, vp.height],
					});
				}
				progress(0.88, "Building PDF");
				out = await runPdfJob(
					"imagesToPdf",
					[
						pages,
						{
							paper: "fit",
							orientation: "auto",
							margin: 0,
						},
					],
					{ signal },
				);
			}
			return {
				name: outputName(pdf.file.name, "compressed", "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} title="Drop a PDF to compress" />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result) {
		const smaller = job.result.blob.size < pdf.file.size;
		if (!smaller) {
			return (
				<Card className="p-6">
					<div className="flex items-start gap-3">
						<Info className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
						<div>
							<h3 className="text-base font-semibold text-ink">This PDF is already well optimised</h3>
							<p className="mt-1 text-sm text-muted">
								The {mode === "lossless" ? "lossless" : "compressed"} version wasn’t smaller than your original, so
								there’s nothing to download. Keep your original file.
								{mode === "lossless" && " If the PDF contains scanned pages or large photos, try Strong compression."}
							</p>
							<div className="mt-3">
								<FileSizeDisplay before={pdf.file.size} after={job.result.blob.size} />
							</div>
							<div className="mt-5 flex gap-2">
								{mode === "lossless" && (
									<Button
										variant="primary"
										onClick={() => {
											setMode("strong");
											job.reset();
										}}
									>
										Try strong compression
									</Button>
								)}
								<Button variant="ghost" onClick={job.reset}>
									Back
								</Button>
							</div>
						</div>
					</div>
				</Card>
			);
		}
		return (
			<ResultPanel
				title="PDF compressed"
				description={
					mode === "strong"
						? "Pages were re-rendered as images. Text in this copy is no longer selectable or searchable."
						: "Compressed losslessly. Quality and text are unchanged."
				}
				outputs={[job.result]}
				originalSize={pdf.file.size}
				onReset={job.reset}
				resetLabel="Try other settings"
			/>
		);
	}
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_340px]">
			<div className="space-y-4">
				<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
				<div className="grid gap-3 sm:grid-cols-2">
					{[
						[
							"lossless",
							"Lossless",
							"Removes unused data, compresses uncompressed streams and packs objects. Quality and selectable text are untouched. Savings vary from none to large.",
						],
						[
							"strong",
							"Strong",
							"Re-renders every page as a JPEG image. Ideal for scans and photo-heavy PDFs, but text stops being selectable or searchable.",
						],
					].map(([value, title, desc]) => (
						<button
							key={value}
							onClick={() => setMode(value)}
							className={cn(
								"rounded-2xl border p-4 text-left transition",
								mode === value
									? "border-ink bg-surface-3/50 ring-2 ring-accent/20"
									: "border-line bg-surface hover:border-line-strong",
							)}
							aria-pressed={mode === value}
						>
							<p className="text-sm font-semibold text-ink">{title}</p>
							<p className="mt-1 text-[13px] leading-relaxed text-muted">{desc}</p>
						</button>
					))}
				</div>
				{job.status === "running" && (
					<ProcessingProgress progress={job.progress} label={job.label} onCancel={job.cancel} />
				)}
				{job.status === "error" && <ErrorMessage message={job.error} />}
			</div>

			<Panel title="Options">
				{mode === "lossless" ? (
					<Checkbox checked={stripMeta} onChange={setStripMeta} label="Also remove metadata (author, software, XMP)" />
				) : (
					<div className="space-y-2">
						{Object.keys(LEVELS).map((l) => (
							<label
								key={l}
								className={cn(
									"flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition",
									level === l ? "border-ink bg-surface-3/40" : "border-line hover:bg-surface-2",
								)}
							>
								<input type="radio" name="level" checked={level === l} onChange={() => setLevel(l)} />
								<span>
									<span className="block text-sm font-medium text-ink">{LEVELS[l].label}</span>
									<span className="block text-xs text-muted">{LEVELS[l].hint}</span>
								</span>
							</label>
						))}
						<div className="pt-2">
							<Notice tone="warning">
								Text won’t be selectable in the result. Keep your original if you need to copy or search text.
							</Notice>
						</div>
					</div>
				)}
				<Button
					className="mt-5 w-full"
					variant="primary"
					size="lg"
					icon={<FileArchive className="h-4 w-4" />}
					onClick={compress}
					disabled={job.running || !pdf.bytes || !pdf.doc}
					data-testid="run"
				>
					Compress PDF
				</Button>
			</Panel>
		</div>
	);
}
