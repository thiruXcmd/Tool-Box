import { closePdf, openPdf, renderPageToBlob } from "../../../../services/pdf-engine/pdfjs";
/** Renders page 1 of a PDF as a ~300 dpi PNG (the "PNG preview"). */
export async function pdfFirstPageToPng(bytes) {
	const doc = await openPdf(bytes);
	try {
		return (
			await renderPageToBlob(doc, 1, {
				scale: 300 / 72,
				type: "image/png",
			})
		).blob;
	} finally {
		closePdf(doc);
	}
}
