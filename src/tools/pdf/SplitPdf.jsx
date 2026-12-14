import { useMemo, useState } from "react";
import { Split } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Misc";
import { Segmented, TextField } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { PdfThumbnail } from "../../components/pdf/PdfThumbnail";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { bytesToBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
import { PageRangeError, parsePageGroups } from "../../utils/pageRange";
const GROUP_COLORS = ["bg-indigo-500", "bg-rose-500", "bg-emerald-500", "bg-amber-500", "bg-sky-500", "bg-fuchsia-500"];
export default function SplitPdf(_) {
	const pdf = usePdfFile();
	const job = useJob();
	const [mode, setMode] = useState("each");
	const [ranges, setRanges] = useState("");
	const [every, setEvery] = useState(2);
	const plan = useMemo(() => {
		const n = pdf.pageCount;
		if (!n)
			return {
				groups: [],
				error: null,
			};
		try {
			if (mode === "each")
				return {
					groups: Array.from({ length: n }, (_, i) => ({
						label: `${i + 1}`,
						pages: [i],
					})),
					error: null,
				};
			if (mode === "every") {
				const size = Math.max(1, Math.floor(every) || 1);
				const groups = [];
				for (let s = 0; s < n; s += size) {
					const pages = Array.from({ length: Math.min(size, n - s) }, (_, k) => s + k);
					groups.push({
						label: pages.length === 1 ? `${s + 1}` : `${s + 1}-${s + pages.length}`,
						pages,
					});
				}
				return {
					groups,
					error: null,
				};
			}
			if (!ranges.trim())
				return {
					groups: [],
					error: null,
				};
			return {
				groups: parsePageGroups(ranges, n),
				error: null,
			};
		} catch (e) {
			return {
				groups: [],
				error: e instanceof PageRangeError ? e.message : "Invalid ranges",
			};
		}
	}, [mode, ranges, every, pdf.pageCount]);
	const groupOf = useMemo(() => {
		const map = new Map();
		plan.groups.forEach((g, gi) => g.pages.forEach((p) => !map.has(p) && map.set(p, gi)));
		return map;
	}, [plan.groups]);
	const split = () =>
		job.run(async ({ signal, progress }) => {
			const outs = await runPdfJob("splitPdf", [pdf.bytes, plan.groups.map((g) => g.pages)], {
				signal,
				onProgress: progress,
			});
			return outs.map((bytes, i) => ({
				name: outputName(pdf.file.name, `pages-${plan.groups[i].label}`, "pdf"),
				blob: bytesToBlob(bytes, "application/pdf"),
			}));
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} title="Drop the PDF to split" />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title={`Split into ${job.result.length} PDF${job.result.length === 1 ? "" : "s"}`}
				outputs={job.result}
				zipName={outputName(pdf.file.name, "split", "zip")}
				preview={job.result.length === 1 ? "pdf" : "none"}
				onReset={job.reset}
				resetLabel="Split differently"
			/>
		);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_340px]">
			<div className="min-w-0 space-y-4">
				<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
				{pdf.doc && (
					<div className="grid grid-cols-3 gap-4 rounded-2xl border border-line bg-canvas/50 p-4 sm:grid-cols-4 xl:grid-cols-6">
						{Array.from({ length: pdf.pageCount }, (_, i) => {
							const g = groupOf.get(i);
							return (
								<div key={i} className="flex flex-col items-center gap-1.5">
									<div className={g === undefined ? "opacity-35" : ""}>
										<PdfThumbnail doc={pdf.doc} pageNumber={i + 1} width={100} />
									</div>
									<span className="flex items-center gap-1.5 text-xs text-muted">
										{g !== undefined && (
											<span className={`h-2 w-2 rounded-full ${GROUP_COLORS[g % GROUP_COLORS.length]}`} />
										)}
										{i + 1}
									</span>
								</div>
							);
						})}
					</div>
				)}
			</div>

			<div className="space-y-4">
				<Panel title="Split options">
					<Segmented
						value={mode}
						onChange={setMode}
						options={[
							{
								value: "each",
								label: "Every page",
							},
							{
								value: "ranges",
								label: "Ranges",
							},
							{
								value: "every",
								label: "Every N",
							},
						]}
					/>
					<div className="mt-4">
						{mode === "each" && <p className="text-[13px] text-muted">Each page becomes its own PDF.</p>}
						{mode === "ranges" && (
							<TextField
								label="Page ranges"
								placeholder="e.g. 1-3, 4-6, 7"
								value={ranges}
								onChange={(e) => setRanges(e.target.value)}
								error={plan.error}
								help="Each comma-separated range becomes one PDF."
								data-testid="ranges"
							/>
						)}
						{mode === "every" && (
							<TextField
								label="Pages per file"
								type="number"
								min={1}
								max={Math.max(1, pdf.pageCount)}
								value={every}
								onChange={(e) => setEvery(Number(e.target.value))}
							/>
						)}
					</div>
					<p className="mt-4 text-[13px] text-ink">
						{plan.groups.length > 0 ? (
							<>
								Creates <strong>{plan.groups.length}</strong> PDF{plan.groups.length === 1 ? "" : "s"}
								{plan.groups.length > 1 && ", downloaded as a ZIP"}.
							</>
						) : (
							<span className="text-muted">Choose how to split.</span>
						)}
					</p>
					<Button
						className="mt-4 w-full"
						variant="primary"
						size="lg"
						icon={<Split className="h-4 w-4" />}
						disabled={!plan.groups.length || !!plan.error || job.running || !pdf.bytes}
						onClick={split}
						data-testid="run"
					>
						Split PDF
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
