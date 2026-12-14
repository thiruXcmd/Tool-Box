/**
 * Export: everything happens on this device.
 *
 * 1. Pending redactions are applied (the content under them is deleted by PDFium).
 * 2. Annotations are written into the document and a copy is saved.
 * 3. "Edit text" changes are applied by our own engine (original letters removed, new text drawn).
 * 4. Optionally, annotations are flattened into the page so they look the same everywhere.
 */
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { runPdfJob } from "../../../services/pdf-engine/client";
/** Annotations that are part of how a PDF works rather than marks on it: never flattened. */
const KEEP = new Set([
	PdfAnnotationSubtype.LINK,
	PdfAnnotationSubtype.POPUP,
	PdfAnnotationSubtype.WIDGET,
	PdfAnnotationSubtype.XFAWIDGET,
]);
export async function buildPdf(opts) {
	const { engine, save, textEdits, flatten, signal, progress } = opts;
	const stats = {
		replaced: 0,
		covered: 0,
		originalFont: 0,
		fontFallbacks: 0,
		flattened: 0,
	};
	const check = () => {
		if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
	};
	progress(0.1, "Saving annotations");
	let bytes = new Uint8Array(await save());
	check();
	if (textEdits.length) {
		progress(0.35, "Replacing text");
		const out = await runPdfJob("applyEdits", [bytes, textEdits, []], { signal });
		bytes = out.bytes;
		Object.assign(stats, {
			replaced: out.replaced,
			covered: out.covered,
			originalFont: out.originalFont,
			fontFallbacks: out.fontFallbacks,
		});
		check();
	}
	if (flatten) {
		progress(0.6, "Flattening annotations");
		const doc = await engine
			.openDocumentBuffer({
				id: `flatten-${Date.now()}`,
				content: bytes.slice().buffer,
			})
			.toPromise();
		try {
			for (const page of doc.pages) {
				check();
				const annots = await engine.getPageAnnotations(doc, page).toPromise();
				for (const a of annots) {
					if (KEEP.has(a.type)) continue;
					if (await engine.flattenAnnotation(doc, page, a).toPromise()) stats.flattened++;
				}
				progress(0.6 + (0.35 * (page.index + 1)) / doc.pages.length, "Flattening annotations");
			}
			if (stats.flattened) bytes = new Uint8Array(await engine.saveAsCopy(doc).toPromise());
		} finally {
			await engine
				.closeDocument(doc)
				.toPromise()
				.catch(() => undefined);
		}
	}
	progress(1, "Done");
	return {
		bytes,
		stats,
	};
}
