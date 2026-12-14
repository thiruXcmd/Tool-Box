import { useEffect, useState } from "react";
import { FileImage } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, Notice, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Misc";
import { Segmented, SliderField } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { PdfThumbnail } from "../../components/pdf/PdfThumbnail";
import { useJob } from "../../hooks/useJob";
import { renderPageToBlob } from "../../services/pdf-engine/pdfjs";
import { outputName } from "../../utils/format";
import { PageScopeField, usePageScope } from "./PageScope";
const EXT = {
	jpeg: "jpg",
	png: "png",
	webp: "webp",
};
/** Some browsers silently fall back to PNG when asked for WebP. */
function useWebpSupport() {
	const [ok, setOk] = useState(true);
	useEffect(() => {
		const c = document.createElement("canvas");
		c.width = c.height = 1;
		c.toBlob((b) => setOk(b?.type === "image/webp"), "image/webp");
	}, []);
	return ok;
}
export function PdfToImages({ format: initialFormat }) {
	const pdf = usePdfFile();
	const job = useJob();
	const [format, setFormat] = useState(initialFormat);
	const [dpi, setDpi] = useState(150);
	const [quality, setQuality] = useState(0.85);
	const [scope, setScope] = useState("all");
	const [custom, setCustom] = useState("");
	const range = usePageScope(scope, custom, pdf.pageCount);
	const webp = useWebpSupport();
	const pages = range.pages ?? Array.from({ length: pdf.pageCount }, (_, i) => i);
	const convert = () =>
		job.run(async ({ signal, progress }) => {
			const files = [];
			let clamped = false;
			const pad = String(pdf.pageCount).length;
			for (let i = 0; i < pages.length; i++) {
				if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
				progress(i / pages.length, `Rendering page ${pages[i] + 1} (${i + 1} of ${pages.length})`);
				const r = await renderPageToBlob(pdf.doc, pages[i] + 1, {
					scale: dpi / 72,
					type: `image/${format}`,
					quality: format === "png" ? undefined : quality,
					signal,
				});
				clamped ||= r.clamped;
				files.push({
					name: outputName(pdf.file.name, `page-${String(pages[i] + 1).padStart(pad, "0")}`, EXT[format]),
					blob: r.blob,
				});
			}
			return {
				files,
				clamped,
			};
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title={`${job.result.files.length} image${job.result.files.length === 1 ? "" : "s"} ready`}
				description={
					job.result.clamped
						? "Some very large pages were rendered at a slightly lower resolution so your browser wouldn’t run out of memory."
						: undefined
				}
				outputs={job.result.files}
				zipName={outputName(pdf.file.name, EXT[format], "zip")}
				preview="image"
				onReset={job.reset}
				resetLabel="Convert again"
			/>
		);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_340px]">
			<div className="min-w-0 space-y-4">
				<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
				{pdf.doc && (
					<div className="grid grid-cols-3 gap-4 rounded-2xl border border-line bg-canvas/50 p-4 sm:grid-cols-4 xl:grid-cols-6">
						{Array.from({ length: pdf.pageCount }, (_, i) => (
							<div
								key={i}
								className={`flex flex-col items-center gap-1.5 transition ${pages.includes(i) ? "" : "opacity-30"}`}
							>
								<PdfThumbnail doc={pdf.doc} pageNumber={i + 1} width={96} />
								<span className="text-xs text-muted">{i + 1}</span>
							</div>
						))}
					</div>
				)}
			</div>
			<div className="space-y-4">
				<Panel title="Image settings">
					<div className="space-y-4">
						<Segmented
							label="Format"
							value={format}
							onChange={setFormat}
							options={[
								{
									value: "jpeg",
									label: "JPG",
								},
								{
									value: "png",
									label: "PNG",
								},
								{
									value: "webp",
									label: "WebP",
								},
							]}
						/>
						{format === "webp" && !webp && (
							<Notice tone="warning">This browser can’t create WebP images. Choose JPG or PNG.</Notice>
						)}
						<Segmented
							label="Resolution"
							value={String(dpi)}
							onChange={(v) => setDpi(Number(v))}
							options={[
								{
									value: "72",
									label: "72 DPI",
									title: "Screen",
								},
								{
									value: "150",
									label: "150 DPI",
									title: "Standard",
								},
								{
									value: "300",
									label: "300 DPI",
									title: "Print",
								},
							]}
						/>
						{format !== "png" && (
							<SliderField
								label="Quality"
								value={quality}
								onChange={setQuality}
								min={0.4}
								max={1}
								step={0.05}
								format={(v) => `${Math.round(v * 100)}%`}
							/>
						)}
						<PageScopeField mode={scope} onMode={setScope} custom={custom} onCustom={setCustom} error={range.error} />
					</div>
					<Button
						className="mt-5 w-full"
						variant="primary"
						size="lg"
						icon={<FileImage className="h-4 w-4" />}
						onClick={convert}
						disabled={!pdf.doc || !pages.length || !!range.error || job.running || (format === "webp" && !webp)}
						data-testid="run"
					>
						Convert {pages.length} page{pages.length === 1 ? "" : "s"}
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
