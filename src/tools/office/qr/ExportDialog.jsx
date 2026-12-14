import { useCallback, useState } from "react";
import { Download, Image as ImageIcon, Printer } from "lucide-react";
import { Modal } from "../../../components/common/Modal";
import { Button } from "../../../components/common/Button";
import { SelectField } from "../../../components/common/Field";
import { useToast } from "../../../components/common/Toaster";
import { bytesToBlob, downloadBlob } from "../../../utils/download";
import { IssueList } from "./designer/PreviewDialog";
import { pdfFirstPageToPng } from "./designer/pngExport";
import { geometry } from "./designer/model";
import { useDesignTemplates } from "./designer/store";
import { exportName, printPdfBytes } from "./exportActions";
import { PdfPreview } from "./PdfPreview";
import { buildItems } from "./pdf";
import { useQrSettings } from "./store";
import { resolveTemplate, templateOptions } from "./templateChoice";
import { usePdfPreview } from "./usePdfPreview";
/** Preview the PDF, pick a template, then download or print. */
export function ExportDialog({ records, initialTemplateId, onClose }) {
	const toast = useToast();
	const settings = useQrSettings();
	useDesignTemplates();
	const [templateId, setTemplateId] = useState(initialTemplateId);
	const chosen = resolveTemplate(templateId);
	const preview = usePdfPreview(buildItems(records, settings), chosen);
	const close = useCallback(() => onClose(), [onClose]);
	const download = () => {
		if (!preview.bytes) return;
		downloadBlob(bytesToBlob(preview.bytes, "application/pdf"), exportName(records, "pdf"));
		toast.success("PDF downloaded");
	};
	const print = () => preview.bytes && printPdfBytes(preview.bytes);
	const png = async () => {
		if (!preview.bytes) return;
		try {
			downloadBlob(
				await pdfFirstPageToPng(preview.bytes),
				exportName(records, "png").replace(/\.png$/, "-preview.png"),
			);
			toast.success("PNG preview downloaded");
		} catch (e) {
			toast.error("Could not export PNG", e.message);
		}
	};
	const layoutText = (() => {
		const g = geometry(chosen);
		return `Layout: ${g.perPage === 1 ? "one per page" : `${g.cells.length} per page (${chosen.grid.cols} × ${chosen.grid.rows})`}, ${chosen.page.size === "custom" ? `${g.page.w.toFixed(0)} × ${g.page.h.toFixed(0)} mm` : chosen.page.size.toUpperCase()} ${chosen.page.orientation}. Edit it in the PDF Template Designer tab.`;
	})();
	return (
		<Modal
			open
			onClose={close}
			title={records.length === 1 ? `Export “${records[0].name}”` : `Export ${records.length} QR codes`}
			description="This is the exact PDF you will get. Change the template to see it update."
			className="max-w-3xl"
			footer={
				<>
					<Button variant="ghost" onClick={close}>
						Close
					</Button>
					<Button
						icon={<ImageIcon className="h-4 w-4" />}
						onClick={png}
						disabled={!preview.bytes}
						data-testid="export-png"
					>
						PNG preview
					</Button>
					<Button
						icon={<Printer className="h-4 w-4" />}
						onClick={print}
						disabled={!preview.bytes}
						data-testid="export-print"
					>
						Print
					</Button>
					<Button
						variant="primary"
						icon={<Download className="h-4 w-4" />}
						onClick={download}
						disabled={!preview.bytes}
						data-testid="export-download"
					>
						Download PDF
					</Button>
				</>
			}
		>
			<div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
				<div className="space-y-3">
					<SelectField
						label="Template"
						value={chosen.id}
						onChange={(e) => setTemplateId(e.target.value)}
						options={templateOptions()}
						data-testid="export-template"
					/>
					<p className="text-xs text-muted">{layoutText}</p>
					<IssueList issues={preview.issues} />
				</div>
				<PdfPreview bytes={preview.bytes} busy={preview.busy} error={preview.error} width={360} />
			</div>
		</Modal>
	);
}
