import { useState } from "react";
import { Check, Copy, Download, ScanText, ScrollText } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, Notice, ProcessingProgress } from "../../components/file-processing/Status";
import { Button } from "../../components/common/Button";
import { Card } from "../../components/common/Misc";
import { Checkbox } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { useJob } from "../../hooks/useJob";
import { extractPageText } from "../../services/pdf-engine/pdfjs";
import { downloadBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
import { useToast } from "../../components/common/Toaster";
export default function PdfToText(_) {
	const pdf = usePdfFile();
	const toast = useToast();
	const job = useJob();
	const [markers, setMarkers] = useState(true);
	const [copied, setCopied] = useState(false);
	const extract = () =>
		job.run(async ({ signal, progress }) => {
			const pages = [];
			for (let n = 1; n <= pdf.doc.numPages; n++) {
				if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
				progress((n - 1) / pdf.doc.numPages, `Reading page ${n} of ${pdf.doc.numPages}`);
				const page = await pdf.doc.getPage(n);
				pages.push(await extractPageText(page));
				page.cleanup();
			}
			return pages;
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	const text = job.result ? job.result.map((t, i) => (markers ? `--- Page ${i + 1} ---\n${t}` : t)).join("\n\n") : "";
	const empty = job.result && job.result.every((t) => !t.trim());
	const words = text.trim() ? text.trim().split(/\s+/).length : 0;
	return (
		<div className="space-y-4">
			<PdfFileHeader
				file={pdf.file}
				pageCount={pdf.pageCount}
				onChange={() => {
					job.reset();
					pdf.clear();
				}}
			>
				{!job.result && (
					<Button
						variant="primary"
						icon={<ScrollText className="h-4 w-4" />}
						onClick={extract}
						disabled={!pdf.doc || job.running}
						data-testid="run"
					>
						Extract text
					</Button>
				)}
			</PdfFileHeader>
			{job.status === "running" && (
				<ProcessingProgress progress={job.progress} label={job.label} onCancel={job.cancel} />
			)}
			{job.status === "error" && <ErrorMessage message={job.error} />}
			{empty && (
				<Notice tone="warning" icon={<ScanText className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}>
					No selectable text was found. This is probably a scanned PDF, where every page is an image. OCR (text
					recognition) is coming in a later phase.
				</Notice>
			)}
			{job.result && !empty && (
				<Card className="overflow-hidden">
					<div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
						<p className="text-[13px] text-muted">
							{words.toLocaleString()} words · {text.length.toLocaleString()} characters
						</p>
						<div className="ml-auto flex flex-wrap items-center gap-3">
							<Checkbox checked={markers} onChange={setMarkers} label="Page markers" />
							<Button
								size="sm"
								icon={copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
								onClick={async () => {
									try {
										await navigator.clipboard.writeText(text);
										setCopied(true);
										setTimeout(() => setCopied(false), 1500);
									} catch {
										toast.error(
											"Couldn’t copy",
											"Your browser blocked clipboard access. Select the text and copy it manually.",
										);
									}
								}}
							>
								{copied ? "Copied" : "Copy"}
							</Button>
							<Button
								size="sm"
								variant="primary"
								icon={<Download className="h-3.5 w-3.5" />}
								onClick={() =>
									downloadBlob(
										new Blob([text], { type: "text/plain;charset=utf-8" }),
										outputName(pdf.file.name, "", "txt"),
									)
								}
								data-testid="download"
							>
								Download .txt
							</Button>
						</div>
					</div>
					<textarea
						readOnly
						value={text}
						className="block h-[60vh] w-full resize-none bg-surface p-4 font-mono text-[13px] leading-relaxed text-ink outline-none scrollbar-thin"
						aria-label="Extracted text"
						data-testid="text-output"
					/>
				</Card>
			)}
		</div>
	);
}
