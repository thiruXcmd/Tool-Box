import { bytesToBlob, downloadBlob } from "../../../utils/download";
import { generateDesignPdf } from "./designer/renderPdf";
import { branding } from "./designer/store";
import { makeMatrix, toPngBlob } from "./encode";
import { qrPayload } from "./payload";
import { buildItems } from "./pdf";
import { qrSettings } from "./store";
import { resolveTemplate } from "./templateChoice";
export function exportName(records, ext) {
	const base = records.length === 1 ? records[0].name : `qr-codes-${records.length}`;
	return `${
		base
			.replace(/[\\/:*?"<>|\s]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 80) || "qr-code"
	}.${ext}`;
}
export function renderPdf(records, templateId) {
	const items = buildItems(records, qrSettings.get());
	return generateDesignPdf(items, resolveTemplate(templateId), { branding: branding.get() });
}
export async function downloadPdf(records, templateId) {
	downloadBlob(bytesToBlob(await renderPdf(records, templateId), "application/pdf"), exportName(records, "pdf"));
}
/** Prints through a hidden frame so the user never leaves the page. Falls back to a new tab. */
export function printPdfBytes(bytes) {
	const url = URL.createObjectURL(bytesToBlob(bytes, "application/pdf"));
	const iframe = document.createElement("iframe");
	iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
	iframe.src = url;
	iframe.onload = () =>
		setTimeout(() => {
			try {
				iframe.contentWindow?.focus();
				iframe.contentWindow?.print();
			} catch {
				window.open(url, "_blank", "noopener");
			}
		}, 300);
	document.body.appendChild(iframe);
	setTimeout(() => {
		iframe.remove();
		URL.revokeObjectURL(url);
	}, 5 * 6e4);
}
export async function printRecords(records, templateId) {
	printPdfBytes(await renderPdf(records, templateId));
}
export async function downloadPng(record) {
	const blob = await toPngBlob(makeMatrix(qrPayload(record, qrSettings.get()), record.ecc), record.color);
	downloadBlob(blob, exportName([record], "png"));
}
