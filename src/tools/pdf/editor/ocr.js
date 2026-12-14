import { groupLines } from "./textLines";
const BASE = import.meta.env.BASE_URL;
let measureCtx = null;
/** Width of `text` in Helvetica/Arial at 1pt — to size retyped text so it spans the same width. */
function helveticaWidth(text) {
	measureCtx ??= document.createElement("canvas").getContext("2d");
	if (!measureCtx) return text.length * 0.5;
	measureCtx.font = "100px Helvetica, Arial, sans-serif";
	return measureCtx.measureText(text).width / 100;
}
/**
 * Black text on white: light backgrounds (yellow boxes, tints) become white, ink becomes black.
 * Tesseract's layout analysis otherwise treats coloured boxes as pictures and skips their text.
 */
function binarize(canvas, scale) {
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) return;
	const { width: w, height: h } = canvas;
	const img = ctx.getImageData(0, 0, w, h);
	const d = img.data;
	const ink = new Uint8Array(w * h);
	for (let i = 0, j = 0; i < d.length; i += 4, j++)
		ink[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] < 170 ? 1 : 0;
	// Box borders, rules and arrows touching words also stop text being found. Drop straight runs
	// of ink that are long (≥ 20pt) and thin (≥ 10× longer than thick) — lines, never letter strokes,
	// which are at most ~8× longer than thick even in large headings.
	const long = Math.round(20 * scale);
	const clear = new Uint8Array(w * h);
	/** Ink thickness across a run at (x, y): vertical extent for a horizontal run, and vice versa. */
	const across = (x, y, vertical) => {
		let t = 1;
		if (vertical) {
			for (let k = x - 1; k >= 0 && ink[y * w + k]; k--) t++;
			for (let k = x + 1; k < w && ink[y * w + k]; k++) t++;
		} else {
			for (let k = y - 1; k >= 0 && ink[k * w + x]; k--) t++;
			for (let k = y + 1; k < h && ink[k * w + x]; k++) t++;
		}
		return t;
	};
	for (let y = 0; y < h; y++) {
		let run = 0;
		for (let x = 0; x <= w; x++) {
			if (x < w && ink[y * w + x]) run++;
			else {
				if (run >= long && run >= 10 * across(x - (run >> 1), y, false))
					for (let k = x - run; k < x; k++) clear[y * w + k] = 1;
				run = 0;
			}
		}
	}
	for (let x = 0; x < w; x++) {
		let run = 0;
		for (let y = 0; y <= h; y++) {
			if (y < h && ink[y * w + x]) run++;
			else {
				if (run >= long && run >= 10 * across(x, y - (run >> 1), true))
					for (let k = y - run; k < y; k++) clear[k * w + x] = 1;
				run = 0;
			}
		}
	}
	for (let i = 0, j = 0; i < d.length; i += 4, j++) {
		const v = ink[j] && !clear[j] ? 0 : 255;
		d[i] = d[i + 1] = d[i + 2] = v;
	}
	ctx.putImageData(img, 0, 0);
}
/** Recognise the text of one page. Returns editable blocks in display space (points). */
export async function recognizePage(page, opts = {}) {
	const { signal, onProgress } = opts;
	const base = page.getViewport({ scale: 1 });
	// Small print needs ~25px letters to be read reliably; cap the image size for memory.
	const scale = Math.min(4, 4200 / Math.max(base.width, base.height));
	const vp = page.getViewport({ scale });
	const canvas = document.createElement("canvas");
	canvas.width = Math.floor(vp.width);
	canvas.height = Math.floor(vp.height);
	onProgress?.(0.02, "Rendering page");
	await page.render({
		canvas,
		viewport: vp,
		background: "#ffffff",
	}).promise;
	if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
	binarize(canvas, scale);
	onProgress?.(0.05, "Loading text recognition");
	const { createWorker, OEM, PSM } = await import("tesseract.js");
	const worker = await createWorker("eng", OEM.LSTM_ONLY, {
		workerPath: `${BASE}ocr/worker.min.js`,
		corePath: `${BASE}ocr/core`,
		langPath: `${BASE}ocr/lang`,
		workerBlobURL: false,
		gzip: true,
		logger: (m) => {
			if (m.status === "recognizing text") onProgress?.(0.15 + m.progress * 0.8, "Reading text");
			else if (/load/i.test(m.status)) onProgress?.(0.05 + m.progress * 0.1, "Loading text recognition");
		},
	});
	const abort = () => void worker.terminate();
	signal?.addEventListener("abort", abort);
	try {
		await worker.setParameters({
			tessedit_pageseg_mode: PSM.SPARSE_TEXT,
			preserve_interword_spaces: "1",
		});
		const { data } = await worker.recognize(
			canvas,
			{},
			{
				blocks: true,
				text: false,
			},
		);
		if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
		onProgress?.(0.97, "Finding paragraphs");
		const lines = [];
		for (const block of data.blocks ?? [])
			for (const para of block.paragraphs) for (const line of para.lines) lines.push(...toLines(line, scale));
		lines.sort((a, b) => a.baseline - b.baseline || a.x - b.x);
		return groupLines(
			lines,
			() => "helvetica",
			() => ["helvetica"],
			"ocr",
		);
	} finally {
		signal?.removeEventListener("abort", abort);
		canvas.width = canvas.height = 0;
		await worker.terminate().catch(() => undefined);
	}
}
/**
 * One OCR line → one or more editable lines. A row of a table or diagram often
 * reads as one line ("Coursera: Statistics      Course"); big gaps split it.
 */
function toLines(line, scale) {
	const words = line.words.filter((w) => w.text.trim() && w.confidence >= 30);
	if (!words.length) return [];
	const rowPx = line.rowAttributes?.rowHeight || line.bbox.y1 - line.bbox.y0;
	// Leftover border fragments read as "|", "]", "—" at either end of a line.
	const stray = (t) => /^[|[\](){}_—–~"'`.,:;!¦-]{1,2}$/.test(t);
	// A border right after the last word can also read as "I", "l" or "1" — recognisable by the gap.
	const edgeLetter = (w, neighbour) =>
		/^[Il1|]$/.test(w.text) &&
		Math.min(Math.abs(w.bbox.x0 - neighbour.bbox.x1), Math.abs(neighbour.bbox.x0 - w.bbox.x1)) > rowPx * 0.45;
	while (
		words.length > 1 &&
		(stray(words[words.length - 1].text) || edgeLetter(words[words.length - 1], words[words.length - 2]))
	)
		words.pop();
	while (words.length > 1 && stray(words[0].text)) words.shift();
	// A checkbox or bullet before the words is often read as "O", "(3", "@"… Drop it.
	if (words.length > 1) {
		const [first, next] = words;
		const gap = next.bbox.x0 - first.bbox.x1;
		const markLike = /^[^p{L}p{N}]*[O0oQDa@©®3]?[^p{L}p{N}]*$/u.test(first.text) && first.text.length <= 3;
		const square = Math.abs(first.bbox.x1 - first.bbox.x0 - (first.bbox.y1 - first.bbox.y0)) < rowPx * 0.35;
		if (markLike && (square || gap > rowPx * 0.35)) words.shift();
	}
	const segments = [[words[0]]];
	for (let i = 1; i < words.length; i++) {
		const gap = words[i].bbox.x0 - words[i - 1].bbox.x1;
		if (gap > rowPx * 1.4) segments.push([words[i]]);
		else segments[segments.length - 1].push(words[i]);
	}
	const { x0: bx0, y0: by0, x1: bx1, y1: by1 } = line.baseline;
	const baselineAt = (x) => (bx1 !== bx0 ? by0 + ((by1 - by0) * (x - bx0)) / (bx1 - bx0) : by0);
	const out = [];
	for (const seg of segments) {
		const str = seg
			.map((w) => w.text)
			.join(" ")
			.trim();
		const confidence = seg.reduce((t, w) => t + w.confidence, 0) / seg.length;
		// Skip specks and stray symbols (checkbox edges, arrow heads) read as text.
		if (confidence < 45 || !/[\p{L}\p{N}]/u.test(str) || (str.length === 1 && confidence < 80)) continue;
		const x0 = Math.min(...seg.map((w) => w.bbox.x0));
		const x1 = Math.max(...seg.map((w) => w.bbox.x1));
		const top = Math.min(...seg.map((w) => w.bbox.y0));
		const bottom = Math.max(...seg.map((w) => w.bbox.y1));
		const baselinePx = line.baseline && (bx1 || by1) ? baselineAt((x0 + x1) / 2) : bottom;
		const width = (x1 - x0) / scale;
		// Font size: from the row height, refined so the retyped words span the same width.
		const fromHeight = rowPx / 0.93 / scale;
		const fromWidth = width / Math.max(0.01, helveticaWidth(str));
		const size =
			str.length >= 4 && fromWidth > fromHeight * 0.6 && fromWidth < fromHeight * 1.6 ? fromWidth : fromHeight;
		const baseline = baselinePx / scale;
		// Line box from the ink, so outlined letters fall fully inside it.
		const ascent = Math.max(0.5, (baseline - top / scale) / size);
		const descent = Math.max(0.15, (bottom / scale - baseline) / size);
		out.push({
			str,
			x: x0 / scale,
			baseline,
			width,
			size,
			fontName: "ocr",
			ascent,
			descent,
			fonts: new Map([["ocr", str.length]]),
			confidence,
		});
	}
	return out;
}
