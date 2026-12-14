import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FileText, Lock, RefreshCw } from "lucide-react";
import { usePdfDocument } from "../../hooks/usePdfDocument";
import { formatBytes } from "../../utils/format";
import { toolPath } from "../../constants/tools";
import { Button } from "../common/Button";
import { ErrorMessage } from "../file-processing/Status";
/** One input PDF: raw bytes for pdf-lib plus a pdf.js document for previews. */
export function usePdfFile() {
	const [file, setFile] = useState(null);
	const [bytes, setBytes] = useState(null);
	const [readError, setReadError] = useState(null);
	useEffect(() => {
		if (!file) {
			setBytes(null);
			return;
		}
		let alive = true;
		setReadError(null);
		file
			.arrayBuffer()
			.then((b) => alive && setBytes(new Uint8Array(b)))
			.catch(() => alive && setReadError("This file could not be read. It may have been moved or deleted."));
		return () => {
			alive = false;
		};
	}, [file]);
	const pdf = usePdfDocument(bytes);
	const select = useCallback((files) => setFile(files[0] ?? null), []);
	const clear = useCallback(() => setFile(null), []);
	return {
		file,
		bytes,
		doc: pdf.doc,
		loading: !!file && (!bytes || pdf.loading),
		error: readError ?? pdf.error,
		encrypted: pdf.needsPassword,
		pageCount: pdf.doc?.numPages ?? 0,
		select,
		clear,
	};
}
export function PdfFileHeader({ file, pageCount, onChange, children }) {
	return (
		<div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3 pr-3 shadow-soft">
			<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface-2 text-ink">
				<FileText className="h-5 w-5" />
			</div>
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm font-semibold text-ink" title={file.name}>
					{file.name}
				</p>
				<p className="text-xs text-muted">
					{formatBytes(file.size)}
					{pageCount > 0 && ` · ${pageCount} page${pageCount === 1 ? "" : "s"}`}
				</p>
			</div>
			{children}
			<Button size="sm" variant="ghost" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onChange}>
				Change file
			</Button>
		</div>
	);
}
export function PdfLoadProblem({ encrypted, error, onReset }) {
	if (encrypted)
		return (
			<ErrorMessage
				title="This PDF is password-protected"
				message="Unlock it first with your password, then come back to this tool."
				action={
					<div className="flex gap-2">
						<Link to={toolPath("unlock-pdf")}>
							<Button size="sm" variant="primary" icon={<Lock className="h-3.5 w-3.5" />}>
								Open Unlock PDF
							</Button>
						</Link>
						<Button size="sm" variant="ghost" onClick={onReset}>
							Choose another file
						</Button>
					</div>
				}
			/>
		);
	if (error)
		return (
			<ErrorMessage
				title="Couldn’t open this PDF"
				message={error}
				action={
					<Button size="sm" onClick={onReset}>
						Choose another file
					</Button>
				}
			/>
		);
	return null;
}
