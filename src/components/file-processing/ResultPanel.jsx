import { useEffect, useMemo, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Download, FileArchive, FileText, RotateCcw } from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "../common/Button";
import { downloadBlob, zipFiles } from "../../utils/download";
import { formatBytes, stripExtension } from "../../utils/format";
import { FileSizeDisplay } from "./Status";
import { usePdfDocument } from "../../hooks/usePdfDocument";
import { PdfThumbnail } from "../pdf/PdfThumbnail";
import { useToast } from "../common/Toaster";
import { acceptsName, useWorkspace } from "../../hooks/useWorkspace";
import { useFileHandoff } from "../../hooks/useFileHandoff";
import { nextTools, workspaceForFile, workspacePath } from "../../constants/workspaces";
import { TOOLS, toolPath } from "../../constants/tools";
function PdfOutputPreview({ blob }) {
	const [bytes, setBytes] = useState(null);
	useEffect(() => {
		let alive = true;
		void blob.arrayBuffer().then((b) => alive && setBytes(new Uint8Array(b)));
		return () => {
			alive = false;
		};
	}, [blob]);
	const { doc, needsPassword } = usePdfDocument(bytes);
	if (needsPassword)
		return (
			<div className="flex h-40 w-28 flex-col items-center justify-center rounded-md border border-line bg-surface-2 p-2 text-center text-[11px] text-muted">
				<FileText className="mb-1 h-5 w-5" /> Encrypted. Preview needs the password.
			</div>
		);
	if (!doc) return <div className="h-40 w-28 animate-pulse rounded-md bg-surface-2" />;
	return (
		<div className="flex items-end gap-3">
			<PdfThumbnail doc={doc} pageNumber={1} width={112} />
			<p className="pb-1 text-xs text-muted">
				{doc.numPages} page{doc.numPages === 1 ? "" : "s"}
			</p>
		</div>
	);
}
function ImageOutputPreview({ files }) {
	const urls = useMemo(() => files.slice(0, 12).map((f) => URL.createObjectURL(f.blob)), [files]);
	useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
	return (
		<div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
			{urls.map((u, i) => (
				<button
					key={u}
					onClick={() => downloadBlob(files[i].blob, files[i].name)}
					className="group relative overflow-hidden rounded-xl border border-line bg-surface-2"
					title={`Download ${files[i].name}`}
				>
					<img src={u} alt={files[i].name} className="aspect-[3/4] w-full object-contain" />
					<span className="absolute inset-x-0 bottom-0 bg-slate-950/60 px-1.5 py-1 text-[10px] text-white opacity-0 transition group-hover:opacity-100">
						Download
					</span>
				</button>
			))}
		</div>
	);
}
export function ResultPanel({
	title = "Done",
	description,
	outputs,
	originalSize,
	zipName,
	preview = "pdf",
	onReset,
	resetLabel = "Start over",
	children,
}) {
	const toast = useToast();
	const [zipping, setZipping] = useState(false);
	const total = outputs.reduce((s, o) => s + o.blob.size, 0);
	const single = outputs.length === 1 ? outputs[0] : null;
	const ws = useWorkspace();
	const { give } = useFileHandoff();
	const navigate = useNavigate();
	const toolMatch = useMatch("/tool/:toolId");
	// Inside a workspace a single result can become the working file, or move to the workspace that opens it.
	const asFile = () => new File([single.blob], single.name, { type: single.blob.type });
	// Outside a workspace, offer the tools that can take this result as input.
	const next = !ws && single ? nextTools(single.name, TOOLS, toolMatch?.params.toolId) : [];
	const canContinue = ws && single && acceptsName(ws, single.name);
	const elsewhere = ws && single && !canContinue ? workspaceForFile(single.name, ws.categoryId) : null;
	const downloadZip = async () => {
		setZipping(true);
		try {
			const blob = await zipFiles(outputs);
			downloadBlob(blob, `${stripExtension(zipName ?? "files")}.zip`);
		} catch {
			toast.error("Could not create ZIP", "Try downloading files individually.");
		} finally {
			setZipping(false);
		}
	};
	return (
		<motion.div
			initial={{
				opacity: 0,
				y: 8,
			}}
			animate={{
				opacity: 1,
				y: 0,
			}}
			className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card"
			data-testid="result-panel"
		>
			<div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:p-6">
				{preview === "pdf" && single && (
					<div className="shrink-0">
						<PdfOutputPreview blob={single.blob} />
					</div>
				)}
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<CheckCircle2 className="h-5 w-5 text-success" />
						<h3 className="text-base font-medium text-ink">{title}</h3>
					</div>
					{description && <div className="mt-1.5 text-sm text-muted">{description}</div>}
					<div className="mt-3">
						{single && originalSize ? (
							<FileSizeDisplay before={originalSize} after={single.blob.size} />
						) : (
							<p className="text-sm text-muted">
								{outputs.length} file{outputs.length === 1 ? "" : "s"} · {formatBytes(total)}
							</p>
						)}
					</div>
					{children && <div className="mt-4">{children}</div>}
					<div className="mt-5 flex flex-wrap gap-2">
						{single ? (
							<Button
								variant="primary"
								icon={<Download className="h-4 w-4" />}
								onClick={() => downloadBlob(single.blob, single.name)}
								data-testid="download"
							>
								Download {single.name.split(".").pop()?.toUpperCase()}
							</Button>
						) : (
							<Button
								variant="primary"
								loading={zipping}
								icon={<FileArchive className="h-4 w-4" />}
								onClick={downloadZip}
								data-testid="download-zip"
							>
								Download all (ZIP)
							</Button>
						)}
						{canContinue && (
							<Button
								variant="secondary"
								icon={<ArrowRight className="h-4 w-4" />}
								onClick={() => ws.continueWith(asFile())}
								data-testid="continue-editing"
							>
								Continue editing
							</Button>
						)}
						{elsewhere && (
							<Button
								variant="secondary"
								icon={<ArrowRight className="h-4 w-4" />}
								onClick={() => {
									give([asFile()]);
									navigate(workspacePath(elsewhere.category.id));
								}}
							>
								Open in {elsewhere.name}
							</Button>
						)}
						{onReset && (
							<Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={onReset}>
								{resetLabel}
							</Button>
						)}
					</div>
					{next.length > 0 && (
						<div className="mt-4 flex flex-wrap items-center gap-2" data-testid="next-steps">
							<span className="text-xs text-muted">Next step:</span>
							{next.map((t) => (
								<Button
									key={t.id}
									size="sm"
									variant="ghost"
									icon={<ArrowRight className="h-3.5 w-3.5" />}
									onClick={() => {
										give([asFile()]);
										navigate(toolPath(t.id));
									}}
								>
									{t.name}
								</Button>
							))}
						</div>
					)}
				</div>
			</div>

			{preview === "image" && outputs.length > 0 && (
				<div className="border-t border-line bg-surface-2/40 p-5">
					<ImageOutputPreview files={outputs} />
					{outputs.length > 12 && (
						<p className="mt-2 text-xs text-muted">Showing the first 12 of {outputs.length} images.</p>
					)}
				</div>
			)}

			{outputs.length > 1 && (
				<div className="max-h-64 overflow-auto border-t border-line scrollbar-thin">
					<ul className="divide-y divide-line">
						{outputs.map((o, i) => (
							<li key={`${o.name}-${i}`} className="flex items-center justify-between gap-3 px-5 py-2.5">
								<span className="truncate text-[13px] text-ink">{o.name}</span>
								<span className="flex shrink-0 items-center gap-3">
									<span className="text-xs text-muted tabular-nums">{formatBytes(o.blob.size)}</span>
									<Button
										size="icon-sm"
										variant="ghost"
										onClick={() => downloadBlob(o.blob, o.name)}
										aria-label={`Download ${o.name}`}
									>
										<Download className="h-3.5 w-3.5" />
									</Button>
								</span>
							</li>
						))}
					</ul>
				</div>
			)}
		</motion.div>
	);
}
