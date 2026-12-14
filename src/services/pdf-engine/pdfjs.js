/**
 * pdf.js integration (rendering, thumbnails, text extraction).
 *
 * All runtime assets — the worker, CMaps, standard fonts and wasm decoders —
 * are served from our own origin (public/pdfjs), so rendering works offline
 * and never contacts a CDN.
 */
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { canvasToBlob } from "../../utils/image";
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const BASE = import.meta.env.BASE_URL;
const ASSETS = {
	cMapUrl: `${BASE}pdfjs/cmaps/`,
	cMapPacked: true,
	standardFontDataUrl: `${BASE}pdfjs/standard_fonts/`,
	wasmUrl: `${BASE}pdfjs/wasm/`,
	iccUrl: `${BASE}pdfjs/iccs/`,
};
export class PdfPasswordError extends Error {
	incorrect;
	constructor(incorrect) {
		super(incorrect ? "Incorrect password." : "This PDF is password-protected.");
		this.name = "PdfPasswordError";
		this.incorrect = incorrect;
	}
}
/** pdf.js 6 tears documents down through their loading task. */
const tasks = new WeakMap();
/** Free a document's worker-side memory. Safe to call more than once. */
export function closePdf(doc) {
	if (!doc) return;
	const task = tasks.get(doc);
	tasks.delete(doc);
	void task?.destroy().catch(() => {});
}
export async function openPdf(data, password) {
	// pdf.js transfers the buffer to its worker; pass a copy so callers keep theirs.
	const bytes = data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));
	const task = pdfjs.getDocument({
		data: bytes,
		password,
		...ASSETS,
		enableXfa: false,
		isOffscreenCanvasSupported: true,
	});
	try {
		const doc = await task.promise;
		tasks.set(doc, task);
		return doc;
	} catch (e) {
		void task.destroy().catch(() => {});
		const err = e;
		if (err?.name === "PasswordException") throw new PdfPasswordError(err.code === 2);
		throw new Error("This file could not be opened as a PDF. It may be damaged or not a real PDF.");
	}
}
/** Never render canvases larger than this — huge canvases crash mobile browsers. */
const MAX_CANVAS_PIXELS = 16777216;
export async function renderPageToCanvas(page, scale, opts = {}) {
	let viewport = page.getViewport({ scale });
	let clamped = false;
	const pixels = viewport.width * viewport.height;
	if (pixels > MAX_CANVAS_PIXELS) {
		viewport = page.getViewport({ scale: scale * Math.sqrt(MAX_CANVAS_PIXELS / pixels) });
		clamped = true;
	}
	const canvas = opts.canvas ?? document.createElement("canvas");
	canvas.width = Math.max(1, Math.floor(viewport.width));
	canvas.height = Math.max(1, Math.floor(viewport.height));
	const task = page.render({
		canvas,
		viewport,
		background: opts.background ?? "#ffffff",
	});
	const abort = () => task.cancel();
	opts.signal?.addEventListener("abort", abort);
	try {
		await task.promise;
	} finally {
		opts.signal?.removeEventListener("abort", abort);
	}
	return {
		canvas,
		clamped,
	};
}
export async function renderPageToBlob(doc, pageNumber, opts) {
	const page = await doc.getPage(pageNumber);
	// JPEG has no alpha, so paint white behind transparent areas.
	const { canvas, clamped } = await renderPageToCanvas(page, opts.scale, { signal: opts.signal });
	try {
		const blob = await canvasToBlob(canvas, opts.type, opts.quality);
		return {
			blob,
			width: canvas.width,
			height: canvas.height,
			clamped,
		};
	} finally {
		canvas.width = canvas.height = 0;
		page.cleanup();
	}
}
/** Reconstruct readable text from a page, keeping line breaks. */
export async function extractPageText(page) {
	const content = await page.getTextContent();
	let out = "";
	for (const item of content.items) {
		if (!("str" in item)) continue;
		out += item.str;
		if (item.hasEOL) out += "\n";
	}
	return out.replace(/[ \t]+\n/g, "\n").trim();
}
/** Locate text items containing `query` so they can be highlighted on the page. */
export async function findTextRects(page, query) {
	const q = query.trim().toLowerCase();
	if (!q) return [];
	const viewport = page.getViewport({ scale: 1 });
	const content = await page.getTextContent();
	const hits = [];
	for (const item of content.items) {
		if (!("str" in item) || !item.str.toLowerCase().includes(q)) continue;
		const tx = pdfjs.Util.transform(viewport.transform, item.transform);
		const fontHeight = Math.hypot(tx[2], tx[3]);
		const lower = item.str.toLowerCase();
		// Narrow the highlight to the match within the item (approximate, proportional).
		const len = item.str.length || 1;
		let from = lower.indexOf(q);
		while (from !== -1) {
			const startFrac = from / len;
			const widthFrac = q.length / len;
			hits.push({
				x: tx[4] + item.width * viewport.scale * startFrac,
				y: tx[5] - fontHeight,
				width: Math.max(2, item.width * viewport.scale * widthFrac),
				height: fontHeight * 1.2,
			});
			from = lower.indexOf(q, from + q.length);
		}
	}
	return hits;
}
