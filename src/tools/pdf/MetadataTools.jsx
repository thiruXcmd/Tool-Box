import { useEffect, useState } from "react";
import { Save, ShieldOff } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, Notice } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Badge, Panel } from "../../components/common/Misc";
import { TextField } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { bytesToBlob } from "../../utils/download";
import { formatDate, outputName } from "../../utils/format";
const FIELDS = [
	{
		key: "title",
		label: "Title",
	},
	{
		key: "author",
		label: "Author",
	},
	{
		key: "subject",
		label: "Subject",
	},
	{
		key: "keywords",
		label: "Keywords",
	},
	{
		key: "creator",
		label: "Creator (app)",
	},
	{
		key: "producer",
		label: "Producer (PDF library)",
	},
];
function pageSizeSummary(info) {
	const sizes = new Map();
	for (const p of info.pageSizes) {
		const mm = `${Math.round(p.width * 0.3528)} × ${Math.round(p.height * 0.3528)} mm`;
		sizes.set(mm, (sizes.get(mm) ?? 0) + 1);
	}
	return [...sizes.entries()].map(([s, n]) => (sizes.size > 1 ? `${s} (${n})` : s)).join(", ");
}
function usePdfInfo(bytes) {
	const [info, setInfo] = useState(null);
	const [error, setError] = useState(null);
	useEffect(() => {
		setInfo(null);
		setError(null);
		if (!bytes) return;
		const ac = new AbortController();
		runPdfJob("readPdfInfo", [bytes], { signal: ac.signal })
			.then(setInfo)
			.catch((e) => e.name !== "AbortError" && setError(e.message));
		return () => ac.abort();
	}, [bytes]);
	return {
		info,
		error,
	};
}
function InfoTable({ info, fileSize }) {
	const rows = [
		["Title", info.title],
		["Author", info.author],
		["Subject", info.subject],
		["Keywords", info.keywords],
		["Creator", info.creator],
		["Producer", info.producer],
		["Created", info.creationDate ? formatDate(new Date(info.creationDate)) : undefined],
		["Modified", info.modificationDate ? formatDate(new Date(info.modificationDate)) : undefined],
		["PDF version", info.version],
		["Pages", info.pageCount],
		["Page size", pageSizeSummary(info)],
		["XMP metadata", info.hasXmp ? "Present" : "None"],
		...(fileSize ? [["File size", `${(fileSize / 1024).toFixed(1)} KB`]] : []),
	];
	return (
		<dl className="divide-y divide-line text-[13px]" data-testid="metadata-table">
			{rows.map(([k, v]) => (
				<div key={k} className="grid grid-cols-[130px_1fr] gap-3 py-2">
					<dt className="text-muted">{k}</dt>
					<dd className="break-words text-ink">{v || v === 0 ? v : <span className="text-subtle">-</span>}</dd>
				</div>
			))}
		</dl>
	);
}
export function MetadataEditor(_) {
	const pdf = usePdfFile();
	const { info, error } = usePdfInfo(pdf.encrypted ? null : pdf.bytes);
	const job = useJob();
	const [fields, setFields] = useState({
		title: "",
		author: "",
		subject: "",
		keywords: "",
		creator: "",
		producer: "",
	});
	useEffect(() => {
		if (info)
			setFields({
				title: info.title ?? "",
				author: info.author ?? "",
				subject: info.subject ?? "",
				keywords: info.keywords ?? "",
				creator: info.creator ?? "",
				producer: info.producer ?? "",
			});
	}, [info]);
	const save = () =>
		job.run(async ({ signal }) => {
			const out = await runPdfJob("writeMetadata", [pdf.bytes, fields], { signal });
			return {
				name: outputName(pdf.file.name, "", "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result)
		return <ResultPanel title="Metadata updated" outputs={[job.result]} onReset={job.reset} resetLabel="Edit again" />;
	return (
		<div className="space-y-4">
			<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
			{error && <ErrorMessage message={error} />}
			<div className="grid gap-6 lg:grid-cols-2">
				<Panel title="Document properties">
					{info ? (
						<InfoTable info={info} fileSize={pdf.file.size} />
					) : (
						<div className="h-64 animate-pulse rounded-xl bg-surface-2" />
					)}
				</Panel>
				<Panel title="Edit">
					<div className="space-y-3">
						{FIELDS.map((f) => (
							<TextField
								key={f.key}
								label={f.label}
								value={fields[f.key]}
								onChange={(e) =>
									setFields((x) => ({
										...x,
										[f.key]: e.target.value,
									}))
								}
								placeholder="Empty"
							/>
						))}
					</div>
					<p className="mt-3 text-xs text-muted">
						Leave a field empty to remove it. Saving also removes any outdated XMP metadata so viewers don’t show
						conflicting values.
					</p>
					<Button
						className="mt-4 w-full"
						variant="primary"
						icon={<Save className="h-4 w-4" />}
						onClick={save}
						disabled={!info || job.running}
						loading={job.running}
						data-testid="run"
					>
						Save metadata
					</Button>
					{job.status === "error" && (
						<div className="mt-3">
							<ErrorMessage message={job.error} />
						</div>
					)}
				</Panel>
			</div>
		</div>
	);
}
export function RemoveMetadata(_) {
	const pdf = usePdfFile();
	const { info, error } = usePdfInfo(pdf.encrypted ? null : pdf.bytes);
	const job = useJob();
	const found = info
		? [
				info.title,
				info.author,
				info.subject,
				info.keywords,
				info.creator,
				info.producer,
				info.creationDate,
				info.modificationDate,
			].filter(Boolean).length + (info.hasXmp ? 1 : 0)
		: 0;
	const clean = () =>
		job.run(async ({ signal }) => {
			const bytes = await runPdfJob("removeMetadata", [pdf.bytes], { signal });
			// Verify by reading the result back.
			const after = await runPdfJob("readPdfInfo", [bytes], { signal });
			return {
				out: {
					name: outputName(pdf.file.name, "clean", "pdf"),
					blob: bytesToBlob(bytes, "application/pdf"),
				},
				after,
			};
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} />;
	if (pdf.encrypted || pdf.error)
		return <PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title="Metadata removed"
				description="We read the cleaned file back to confirm:"
				outputs={[job.result.out]}
				originalSize={pdf.file.size}
				onReset={() => {
					job.reset();
					pdf.clear();
				}}
				resetLabel="Clean another"
			>
				<div className="rounded-xl border border-line p-3">
					<InfoTable info={job.result.after} />
				</div>
			</ResultPanel>
		);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_340px]">
			<div className="space-y-4">
				<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
				{error && <ErrorMessage message={error} />}
				<Panel title="Currently in this file">
					{info ? <InfoTable info={info} /> : <div className="h-64 animate-pulse rounded-xl bg-surface-2" />}
				</Panel>
			</div>
			<Panel title="Clean">
				{info && (
					<p className="mb-4 text-sm text-ink">
						{found > 0 ? (
							<>
								<Badge tone="warning">
									{found} item{found === 1 ? "" : "s"}
								</Badge>{" "}
								of identifying metadata found.
							</>
						) : (
							"No document metadata found. Cleaning will still remove leftover objects."
						)}
					</p>
				)}
				<Notice>
					Removes title, author, subject, keywords, creating software, dates and XMP packets. Page content isn’t
					changed.
				</Notice>
				<Button
					className="mt-5 w-full"
					variant="primary"
					size="lg"
					icon={<ShieldOff className="h-4 w-4" />}
					onClick={clean}
					disabled={!info || job.running}
					loading={job.running}
					data-testid="run"
				>
					Remove metadata
				</Button>
				{job.status === "error" && (
					<div className="mt-3">
						<ErrorMessage message={job.error} />
					</div>
				)}
			</Panel>
		</div>
	);
}
