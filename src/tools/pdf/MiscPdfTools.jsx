import { useEffect, useRef, useState } from "react";
import { ExternalLink, Maximize2, Printer } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, Notice, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Misc";
import { Segmented, SelectField, TextField } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { PdfThumbnail } from "../../components/pdf/PdfThumbnail";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { PAPER_SIZES } from "../../services/pdf-engine/geometry";
import { bytesToBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
import { useToast } from "../../components/common/Toaster";
/* ───────────────────────────── Print ───────────────────────────── */
export function PrintPdf(_) {
	const pdf = usePdfFile();
	const toast = useToast();
	const frame = useRef(null);
	const [url, setUrl] = useState(null);
	useEffect(() => {
		if (!pdf.file) return;
		const u = URL.createObjectURL(new Blob([pdf.file], { type: "application/pdf" }));
		setUrl(u);
		return () => {
			URL.revokeObjectURL(u);
			setUrl(null);
		};
	}, [pdf.file]);
	const print = () => {
		if (!url) return;
		frame.current?.remove();
		const iframe = document.createElement("iframe");
		iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
		iframe.src = url;
		iframe.onload = () => {
			try {
				// Give the built-in PDF viewer a moment to initialise.
				setTimeout(() => {
					iframe.contentWindow?.focus();
					iframe.contentWindow?.print();
				}, 300);
			} catch {
				toast.info("Opening in a new tab instead", "Your browser doesn’t allow printing from an embedded frame.");
				window.open(url, "_blank", "noopener");
			}
		};
		document.body.appendChild(iframe);
		frame.current = iframe;
	};
	useEffect(() => () => frame.current?.remove(), []);
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} title="Drop a PDF to print" />;
	if (pdf.error && !pdf.encrypted) return <PdfLoadProblem encrypted={false} error={pdf.error} onReset={pdf.clear} />;
	return (
		<div className="space-y-4">
			<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear}>
				<Button
					variant="primary"
					icon={<Printer className="h-4 w-4" />}
					onClick={print}
					disabled={!url}
					data-testid="run"
				>
					Print
				</Button>
				<a href={url ?? undefined} target="_blank" rel="noopener noreferrer">
					<Button variant="ghost" size="sm" icon={<ExternalLink className="h-3.5 w-3.5" />}>
						Open in new tab
					</Button>
				</a>
			</PdfFileHeader>
			{pdf.encrypted && (
				<Notice>This PDF is password-protected. Your browser will ask for the password when printing.</Notice>
			)}
			{pdf.doc && (
				<div className="grid grid-cols-3 gap-4 rounded-2xl border border-line bg-canvas/50 p-4 sm:grid-cols-4 lg:grid-cols-6">
					{Array.from({ length: Math.min(pdf.pageCount, 24) }, (_, i) => (
						<div key={i} className="flex flex-col items-center gap-1.5">
							<PdfThumbnail doc={pdf.doc} pageNumber={i + 1} width={100} />
							<span className="text-xs text-muted">{i + 1}</span>
						</div>
					))}
				</div>
			)}
			<p className="text-xs text-muted">
				Printing uses your browser’s own print dialog. Choose your printer, page range and copies there.
			</p>
		</div>
	);
}
/* ───────────────────────────── Resize ───────────────────────────── */
export function ResizePdf({ fixedPaper }) {
	const pdf = usePdfFile();
	const job = useJob();
	const [paper, setPaper] = useState(fixedPaper ?? "A4");
	const [customW, setCustomW] = useState(210);
	const [customH, setCustomH] = useState(297);
	const [orientation, setOrientation] = useState("auto");
	const [margin, setMargin] = useState("0");
	const size = paper === "custom" ? [customW / 0.3528, customH / 0.3528] : [...PAPER_SIZES[paper]];
	const validCustom = paper !== "custom" || (customW >= 20 && customH >= 20 && customW <= 5e3 && customH <= 5e3);
	const run = () =>
		job.run(async ({ signal, progress }) => {
			const out = await runPdfJob(
				"resizePages",
				[
					pdf.bytes,
					{
						paper: size,
						orientation,
						margin: Number(margin),
					},
				],
				{
					signal,
					onProgress: progress,
				},
			);
			return {
				name: outputName(pdf.file.name, paper === "custom" ? "resized" : paper.toLowerCase(), "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title={`Pages resized to ${paper === "custom" ? `${customW} × ${customH} mm` : paper}`}
				outputs={[job.result]}
				onReset={job.reset}
				resetLabel="Resize again"
			/>
		);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_340px]">
			<div className="space-y-4">
				<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
				{pdf.doc && (
					<div className="grid grid-cols-3 gap-4 rounded-2xl border border-line bg-canvas/50 p-4 sm:grid-cols-4 xl:grid-cols-6">
						{Array.from({ length: Math.min(pdf.pageCount, 18) }, (_, i) => (
							<PdfThumbnail key={i} doc={pdf.doc} pageNumber={i + 1} width={96} />
						))}
					</div>
				)}
			</div>
			<div className="space-y-4">
				<Panel title="New page size">
					<div className="space-y-4">
						{!fixedPaper && (
							<SelectField
								label="Paper"
								value={paper}
								onChange={(e) => setPaper(e.target.value)}
								options={[
									{
										value: "A4",
										label: "A4",
									},
									{
										value: "Letter",
										label: "US Letter",
									},
									{
										value: "Legal",
										label: "US Legal",
									},
									{
										value: "A3",
										label: "A3",
									},
									{
										value: "A5",
										label: "A5",
									},
									{
										value: "custom",
										label: "Custom (mm)",
									},
								]}
							/>
						)}
						{paper === "custom" && (
							<div className="grid grid-cols-2 gap-3">
								<TextField
									label="Width (mm)"
									type="number"
									value={customW}
									onChange={(e) => setCustomW(Number(e.target.value))}
								/>
								<TextField
									label="Height (mm)"
									type="number"
									value={customH}
									onChange={(e) => setCustomH(Number(e.target.value))}
								/>
							</div>
						)}
						<Segmented
							label="Orientation"
							value={orientation}
							onChange={setOrientation}
							options={[
								{
									value: "auto",
									label: "Match pages",
								},
								{
									value: "portrait",
									label: "Portrait",
								},
								{
									value: "landscape",
									label: "Landscape",
								},
							]}
						/>
						<Segmented
							label="Margin"
							value={margin}
							onChange={setMargin}
							options={[
								{
									value: "0",
									label: "None",
								},
								{
									value: "18",
									label: "Small",
								},
								{
									value: "36",
									label: "Large",
								},
							]}
						/>
					</div>
					<p className="mt-4 text-xs text-muted">
						Content is scaled to fit and centred. The aspect ratio is always kept.
					</p>
					<Button
						className="mt-4 w-full"
						variant="primary"
						size="lg"
						icon={<Maximize2 className="h-4 w-4" />}
						onClick={run}
						disabled={!validCustom || job.running || !pdf.bytes}
						data-testid="run"
					>
						Resize pages
					</Button>
				</Panel>
				{job.status === "running" && (
					<ProcessingProgress progress={job.progress} label={job.label} onCancel={job.cancel} />
				)}
				{job.status === "error" && <ErrorMessage message={job.error} />}
			</div>
		</div>
	);
}
