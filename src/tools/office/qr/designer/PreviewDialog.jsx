import { AlertTriangle, Download, Image as ImageIcon, Printer, XCircle } from "lucide-react";
import { Modal } from "../../../../components/common/Modal";
import { Button } from "../../../../components/common/Button";
import { useToast } from "../../../../components/common/Toaster";
import { bytesToBlob, downloadBlob } from "../../../../utils/download";
import { printPdfBytes } from "../exportActions";
import { PdfPreview } from "../PdfPreview";
import { usePdfPreview } from "../usePdfPreview";
import { pdfFirstPageToPng } from "./pngExport";
export function IssueList({ issues, max = 6 }) {
	const shown = issues.filter((i) => i.level !== "info");
	if (!shown.length) return null;
	return (
		<ul
			className="space-y-1.5 rounded-xl border border-warning/30 bg-warning-soft p-3 text-[13px]"
			data-testid="export-issues"
		>
			{shown.slice(0, max).map((i, n) => (
				<li key={n} className="flex gap-2">
					{i.level === "error" ? (
						<XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
					) : (
						<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
					)}
					<span>{i.message}</span>
				</li>
			))}
			{shown.length > max && (
				<li className="text-muted">…and {shown.length - max} more (see the Checks list in the designer).</li>
			)}
		</ul>
	);
}
export function useDesignExportActions(bytes, name) {
	const toast = useToast();
	const safe =
		name
			.replace(/[/:*?"<>|\s]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 80) || "qr-codes";
	return {
		download: () => {
			if (!bytes) return;
			downloadBlob(bytesToBlob(bytes, "application/pdf"), `${safe}.pdf`);
			toast.success("PDF downloaded");
		},
		print: () => bytes && printPdfBytes(bytes),
		png: async () => {
			if (!bytes) return;
			try {
				downloadBlob(await pdfFirstPageToPng(bytes), `${safe}-preview.png`);
				toast.success("PNG preview downloaded");
			} catch (e) {
				toast.error("Could not export PNG", e.message);
			}
		},
	};
}
/** Real PDF preview of an in-progress design (not yet saved), with the same actions as export. */
export function DesignPreviewDialog({ body, items, sample, title, onClose }) {
	const preview = usePdfPreview(items, body, { sample });
	const act = useDesignExportActions(preview.bytes, body.name);
	return (
		<Modal
			open
			onClose={onClose}
			title={`PDF preview – ${title}`}
			description="Rendered by the same code that creates the download, so this is exactly what will print."
			className="max-w-3xl"
			footer={
				<>
					<Button variant="ghost" onClick={onClose}>
						Close
					</Button>
					<Button
						icon={<ImageIcon className="h-4 w-4" />}
						onClick={act.png}
						disabled={!preview.bytes}
						data-testid="preview-png"
					>
						Export PNG
					</Button>
					<Button
						icon={<Printer className="h-4 w-4" />}
						onClick={act.print}
						disabled={!preview.bytes}
						data-testid="preview-print"
					>
						Print
					</Button>
					<Button
						variant="primary"
						icon={<Download className="h-4 w-4" />}
						onClick={act.download}
						disabled={!preview.bytes}
						data-testid="preview-download"
					>
						Download PDF
					</Button>
				</>
			}
		>
			<div className="space-y-4">
				<IssueList issues={preview.issues} />
				<PdfPreview bytes={preview.bytes} busy={preview.busy} error={preview.error} width={420} />
			</div>
		</Modal>
	);
}
