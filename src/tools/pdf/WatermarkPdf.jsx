import { useState } from "react";
import { Droplet } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Misc";
import { ColorField, Segmented, SelectField, SliderField, TextField } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { PdfPagePreview, useLivePreview } from "../../components/pdf/PdfPagePreview";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { bytesToBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
import { PageScopeField, usePageScope } from "./PageScope";
const PRESETS = ["CONFIDENTIAL", "DRAFT", "COPY", "DO NOT COPY", "SAMPLE", "APPROVED"];
export default function WatermarkPdf(_) {
	const pdf = usePdfFile();
	const job = useJob();
	const [text, setText] = useState("CONFIDENTIAL");
	const [font, setFont] = useState("helvetica-bold");
	const [fontSize, setFontSize] = useState(64);
	const [color, setColor] = useState("#e11d48");
	const [opacity, setOpacity] = useState(0.2);
	const [angle, setAngle] = useState(45);
	const [layout, setLayout] = useState("center");
	const [scope, setScope] = useState("all");
	const [custom, setCustom] = useState("");
	const range = usePageScope(scope, custom, pdf.pageCount);
	const options = (pages) => ({
		text,
		font,
		fontSize,
		color,
		opacity,
		angle,
		layout,
		pages,
	});
	const live = useLivePreview(
		pdf.encrypted ? null : pdf.bytes,
		text.trim() ? (one, signal) => runPdfJob("addWatermark", [one, options(null)], { signal }) : null,
		[text, font, fontSize, color, opacity, angle, layout],
	);
	const apply = () =>
		job.run(async ({ signal, progress }) => {
			const out = await runPdfJob("addWatermark", [pdf.bytes, options(range.pages)], {
				signal,
				onProgress: progress,
			});
			return {
				name: outputName(pdf.file.name, "watermarked", "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} title="Drop a PDF to watermark" />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title="Watermark added"
				outputs={[job.result]}
				originalSize={pdf.file.size}
				onReset={job.reset}
				resetLabel="Adjust watermark"
			/>
		);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_360px]">
			<div className="min-w-0 space-y-4">
				<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
				<div className="flex flex-col items-center rounded-2xl border border-line bg-canvas/50 p-6">
					<PdfPagePreview bytes={live.preview} width={340} busy={live.busy} />
					<p className="mt-3 text-xs text-muted">Live preview of page 1, made with the real watermark engine.</p>
					{live.error && <p className="mt-2 text-xs text-danger">{live.error}</p>}
				</div>
			</div>

			<div className="space-y-4">
				<Panel title="Watermark">
					<div className="space-y-4">
						<TextField
							label="Text"
							value={text}
							onChange={(e) => setText(e.target.value)}
							maxLength={80}
							data-testid="watermark-text"
						/>
						<div className="flex flex-wrap gap-1.5">
							{PRESETS.map((p) => (
								<button
									key={p}
									onClick={() => setText(p)}
									className="rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted transition hover:bg-surface-3 hover:text-ink"
								>
									{p}
								</button>
							))}
						</div>
						<Segmented
							label="Layout"
							value={layout}
							onChange={setLayout}
							options={[
								{
									value: "center",
									label: "Centered",
								},
								{
									value: "tile",
									label: "Tiled",
								},
							]}
						/>
						<div className="grid grid-cols-2 gap-3">
							<SelectField
								label="Font"
								value={font}
								onChange={(e) => setFont(e.target.value)}
								options={[
									{
										value: "helvetica-bold",
										label: "Sans Bold",
									},
									{
										value: "helvetica",
										label: "Sans",
									},
									{
										value: "times-bold",
										label: "Serif Bold",
									},
									{
										value: "times",
										label: "Serif",
									},
									{
										value: "courier-bold",
										label: "Mono Bold",
									},
								]}
							/>
							<ColorField label="Colour" value={color} onChange={setColor} />
						</div>
						<SliderField
							label="Size"
							value={fontSize}
							onChange={setFontSize}
							min={12}
							max={160}
							format={(v) => `${v} pt`}
						/>
						<SliderField
							label="Opacity"
							value={opacity}
							onChange={setOpacity}
							min={0.05}
							max={1}
							step={0.05}
							format={(v) => `${Math.round(v * 100)}%`}
						/>
						<SliderField
							label="Angle"
							value={angle}
							onChange={setAngle}
							min={-90}
							max={90}
							step={5}
							format={(v) => `${v}°`}
						/>
						<PageScopeField mode={scope} onMode={setScope} custom={custom} onCustom={setCustom} error={range.error} />
					</div>
					<Button
						className="mt-5 w-full"
						variant="primary"
						size="lg"
						icon={<Droplet className="h-4 w-4" />}
						onClick={apply}
						disabled={!text.trim() || !!range.error || job.running || !pdf.bytes}
						data-testid="run"
					>
						Add watermark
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
