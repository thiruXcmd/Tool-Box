import { useState } from "react";
import { ListOrdered, PanelTop } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Misc";
import { ColorField, FieldLabel, SelectField, SliderField, TextField } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { PdfPagePreview, useLivePreview } from "../../components/pdf/PdfPagePreview";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { bytesToBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
import { cn } from "../../utils/cn";
import { PageScopeField, usePageScope } from "./PageScope";
const POSITIONS = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"];
const FORMATS = [
	{
		value: "{page}",
		label: "1",
	},
	{
		value: "Page {page}",
		label: "Page 1",
	},
	{
		value: "Page {page} of {total}",
		label: "Page 1 of 10",
	},
	{
		value: "{page} / {total}",
		label: "1 / 10",
	},
	{
		value: "- {page} -",
		label: "- 1 -",
	},
	{
		value: "custom",
		label: "Custom…",
	},
];
function PositionPicker({ value, onChange }) {
	return (
		<div>
			<FieldLabel>Position</FieldLabel>
			<div
				className="relative mx-auto grid aspect-[3/4] w-32 grid-cols-3 grid-rows-[auto_1fr_auto] gap-1 rounded-xl border border-line bg-surface-2 p-1.5"
				role="radiogroup"
				aria-label="Position"
			>
				{POSITIONS.map((p, i) => (
					<button
						key={p}
						role="radio"
						aria-checked={value === p}
						aria-label={p.replace("-", " ")}
						onClick={() => onChange(p)}
						className={cn(
							"h-6 rounded transition",
							i >= 3 && "row-start-3",
							value === p ? "bg-accent" : "bg-surface hover:bg-accent/30",
						)}
					/>
				))}
			</div>
		</div>
	);
}
function useStampState() {
	const [font, setFont] = useState("helvetica");
	const [fontSize, setFontSize] = useState(10);
	const [color, setColor] = useState("#334155");
	const [margin, setMargin] = useState(28);
	const [scope, setScope] = useState("all");
	const [custom, setCustom] = useState("");
	return {
		font,
		setFont,
		fontSize,
		setFontSize,
		color,
		setColor,
		margin,
		setMargin,
		scope,
		setScope,
		custom,
		setCustom,
	};
}
function StyleFields({ s }) {
	return (
		<>
			<div className="grid grid-cols-2 gap-3">
				<SelectField
					label="Font"
					value={s.font}
					onChange={(e) => s.setFont(e.target.value)}
					options={[
						{
							value: "helvetica",
							label: "Sans",
						},
						{
							value: "helvetica-bold",
							label: "Sans Bold",
						},
						{
							value: "times",
							label: "Serif",
						},
						{
							value: "courier",
							label: "Mono",
						},
					]}
				/>
				<ColorField label="Colour" value={s.color} onChange={s.setColor} />
			</div>
			<SliderField
				label="Size"
				value={s.fontSize}
				onChange={s.setFontSize}
				min={6}
				max={36}
				format={(v) => `${v} pt`}
			/>
			<SliderField
				label="Distance from edge"
				value={s.margin}
				onChange={s.setMargin}
				min={8}
				max={96}
				format={(v) => `${v} pt`}
			/>
		</>
	);
}
function Shell({ mode, pdf, s, options, canRun, children }) {
	const job = useJob();
	const range = usePageScope(s.scope, s.custom, pdf.pageCount);
	const opts = options(null);
	const live = useLivePreview(
		pdf.encrypted ? null : pdf.bytes,
		canRun ? (one, signal) => runPdfJob("stampText", [one, opts], { signal }) : null,
		[JSON.stringify(opts)],
	);
	const run = () =>
		job.run(async ({ signal, progress }) => {
			const out = await runPdfJob("stampText", [pdf.bytes, options(range.pages)], {
				signal,
				onProgress: progress,
			});
			return {
				name: outputName(pdf.file.name, mode === "numbers" ? "numbered" : "header-footer", "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title={mode === "numbers" ? "Page numbers added" : "Header and footer added"}
				outputs={[job.result]}
				onReset={job.reset}
				resetLabel="Adjust"
			/>
		);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_360px]">
			<div className="min-w-0 space-y-4">
				<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
				<div className="flex flex-col items-center rounded-2xl border border-line bg-canvas/50 p-6">
					<PdfPagePreview bytes={live.preview} width={340} busy={live.busy} />
					<p className="mt-3 text-xs text-muted">Live preview of page 1.</p>
					{live.error && <p className="mt-2 text-xs text-danger">{live.error}</p>}
				</div>
			</div>
			<div className="space-y-4">
				<Panel title={mode === "numbers" ? "Numbering" : "Header & footer"}>
					<div className="space-y-4">
						{children}
						<StyleFields s={s} />
						<PageScopeField
							mode={s.scope}
							onMode={s.setScope}
							custom={s.custom}
							onCustom={s.setCustom}
							error={range.error}
						/>
					</div>
					<Button
						className="mt-5 w-full"
						variant="primary"
						size="lg"
						icon={mode === "numbers" ? <ListOrdered className="h-4 w-4" /> : <PanelTop className="h-4 w-4" />}
						onClick={run}
						disabled={!canRun || !!range.error || job.running || !pdf.bytes}
						data-testid="run"
					>
						{mode === "numbers" ? "Add page numbers" : "Add header & footer"}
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
export function PageNumbersPdf(_) {
	const pdf = usePdfFile();
	const s = useStampState();
	const [position, setPosition] = useState("bottom-center");
	const [format, setFormat] = useState("Page {page} of {total}");
	const [customFormat, setCustomFormat] = useState("{page}");
	const [start, setStart] = useState(1);
	const template = format === "custom" ? customFormat : format;
	const options = (pages) => ({
		items: [
			{
				position,
				template,
			},
		],
		font: s.font,
		fontSize: s.fontSize,
		color: s.color,
		margin: s.margin,
		startNumber: Number.isFinite(start) ? start : 1,
		pages,
		fileName: pdf.file?.name,
	});
	return (
		<Shell mode="numbers" pdf={pdf} s={s} options={options} canRun={!!template.trim()}>
			<PositionPicker value={position} onChange={setPosition} />
			<SelectField label="Format" value={format} onChange={(e) => setFormat(e.target.value)} options={FORMATS} />
			{format === "custom" && (
				<TextField
					label="Custom format"
					value={customFormat}
					onChange={(e) => setCustomFormat(e.target.value)}
					help="Use {page} and {total}."
				/>
			)}
			<TextField
				label="First page number"
				type="number"
				value={start}
				onChange={(e) => setStart(parseInt(e.target.value, 10))}
				help="Number printed on page 1. Skipped pages still count."
			/>
		</Shell>
	);
}
export function HeaderFooterPdf(_) {
	const pdf = usePdfFile();
	const s = useStampState();
	const [texts, setTexts] = useState({
		"top-left": "{filename}",
		"top-center": "",
		"top-right": "{date}",
		"bottom-left": "",
		"bottom-center": "",
		"bottom-right": "Page {page} of {total}",
	});
	const items = POSITIONS.map((position) => ({
		position,
		template: texts[position],
	}));
	const options = (pages) => ({
		items,
		font: s.font,
		fontSize: s.fontSize,
		color: s.color,
		margin: s.margin,
		startNumber: 1,
		pages,
		fileName: pdf.file?.name.replace(/\.pdf$/i, ""),
		date: new Date().toLocaleDateString(),
	});
	const set = (p) => (e) =>
		setTexts((t) => ({
			...t,
			[p]: e.target.value,
		}));
	return (
		<Shell mode="header-footer" pdf={pdf} s={s} options={options} canRun={items.some((i) => i.template.trim())}>
			<div>
				<FieldLabel>Header</FieldLabel>
				<div className="grid grid-cols-3 gap-2">
					<input
						className="field-input"
						placeholder="Left"
						value={texts["top-left"]}
						onChange={set("top-left")}
						aria-label="Header left"
					/>
					<input
						className="field-input"
						placeholder="Centre"
						value={texts["top-center"]}
						onChange={set("top-center")}
						aria-label="Header centre"
					/>
					<input
						className="field-input"
						placeholder="Right"
						value={texts["top-right"]}
						onChange={set("top-right")}
						aria-label="Header right"
					/>
				</div>
			</div>
			<div>
				<FieldLabel>Footer</FieldLabel>
				<div className="grid grid-cols-3 gap-2">
					<input
						className="field-input"
						placeholder="Left"
						value={texts["bottom-left"]}
						onChange={set("bottom-left")}
						aria-label="Footer left"
					/>
					<input
						className="field-input"
						placeholder="Centre"
						value={texts["bottom-center"]}
						onChange={set("bottom-center")}
						aria-label="Footer centre"
					/>
					<input
						className="field-input"
						placeholder="Right"
						value={texts["bottom-right"]}
						onChange={set("bottom-right")}
						aria-label="Footer right"
					/>
				</div>
			</div>
			<p className="text-xs text-muted">
				Tokens: <code className="font-mono">{"{page}"}</code> <code className="font-mono">{"{total}"}</code>{" "}
				<code className="font-mono">{"{date}"}</code> <code className="font-mono">{"{filename}"}</code>
			</p>
		</Shell>
	);
}
