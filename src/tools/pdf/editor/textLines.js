/**
 * Finds the existing text on a page so it can be edited in place.
 *
 * pdf.js text items are merged into lines (same baseline, small gaps), and
 * lines into paragraphs (same size and style, aligned left edges, even line
 * spacing). Each block gets display-space boxes, a font size, the closest
 * standard font, and its colours sampled from the rendered page.
 */
import { Util } from "pdfjs-dist";
/** Closest standard font for a PostScript font name such as "ABCDEF+Calibri-BoldItalic". */
export function fontKeyFromName(rawName, fallback = "helvetica") {
	const name = rawName.replace(/^[A-Z]{6}\+/, "");
	const fam = /courier|mono|consol/i.test(name)
		? "courier"
		: /times|georgia|garamond|cambria|book|minion|roman|serif/i.test(name.replace(/sans/gi, ""))
			? "times"
			: /arial|helvetica|calibri|verdana|segoe|roboto|inter|open ?sans|lato|sans|gothic|tahoma/i.test(name)
				? "helvetica"
				: fallback;
	const bold = /bold|black|heavy|semibold|demi|[-,]bd\b/i.test(name);
	const italic = /italic|oblique|[-,]it\b/i.test(name);
	return `${fam}${bold ? "-bold" : ""}${italic ? "-italic" : ""}`;
}
function matchFont(page, fontName, family) {
	let f = null;
	try {
		if (page.commonObjs.has(fontName)) f = page.commonObjs.get(fontName);
	} catch {}
	const name = (f?.name ?? "").replace(/^[A-Z]{6}\+/, "");
	const fam =
		f?.isMonospace || /courier|mono|consol/i.test(name) || family === "monospace"
			? "courier"
			: f?.isSerifFont ||
				  /times|serif|georgia|garamond|cambria|book|minion|roman/i.test(name.replace(/sans/i, "")) ||
				  family === "serif"
				? "times"
				: "helvetica";
	const bold = !!(f?.bold || f?.black || /bold|black|heavy|semibold|demi/i.test(name));
	const italic = !!(f?.italic || /italic|oblique/i.test(name));
	return `${fam}${bold ? "-bold" : ""}${italic ? "-italic" : ""}`;
}
const LIST_START = /^([•▪◦●○■□\-–—*]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|[ivxIVX]{1,4}[.)])\s/;
export async function extractTextBlocks(page) {
	const vp = page.getViewport({ scale: 1 });
	const content = await page.getTextContent();
	const raw = [];
	for (const it of content.items) {
		// Whitespace items are dropped: pdf.js emits one spanning the whole gap between table
		// columns, which would make far-apart cells look touching. Word spaces are restored
		// below from the gap between the remaining items.
		if (!("str" in it) || !it.str.trim()) continue;
		const m = Util.transform(vp.transform, it.transform);
		// Only text that reads left-to-right, upright on screen.
		if (Math.abs(m[1]) > 0.01 * Math.abs(m[0]) || Math.abs(m[2]) > 0.01 * Math.abs(m[3]) || m[0] <= 0 || m[3] >= 0)
			continue;
		const size = Math.abs(m[3]);
		if (size < 2) continue;
		const style = content.styles[it.fontName];
		raw.push({
			str: it.str,
			x: m[4],
			baseline: m[5],
			width: it.width,
			size,
			fontName: it.fontName,
			ascent: style?.ascent && style.ascent > 0.3 ? style.ascent : 0.8,
			descent: style?.descent && style.descent < 0 ? -style.descent : 0.22,
		});
	}
	raw.sort((a, b) => a.baseline - b.baseline || a.x - b.x);
	// 1. Items → lines. Different fonts on one line are joined (a bold word stays in its sentence).
	const lines = [];
	for (const it of raw) {
		const prev = lines[lines.length - 1];
		if (
			prev &&
			Math.abs(prev.baseline - it.baseline) < it.size * 0.2 &&
			Math.abs(prev.size - it.size) < it.size * 0.15
		) {
			const gap = it.x - (prev.x + prev.width);
			if (gap > -it.size * 0.3 && gap < it.size * 1.2) {
				const needsSpace = gap > it.size * 0.12 && !prev.str.endsWith(" ") && !it.str.startsWith(" ");
				prev.str += (needsSpace ? " " : "") + it.str;
				prev.width = it.x + it.width - prev.x;
				prev.fonts.set(it.fontName, (prev.fonts.get(it.fontName) ?? 0) + it.str.length);
				continue;
			}
		}
		lines.push({
			...it,
			fonts: new Map([[it.fontName, it.str.length]]),
		});
	}
	const dominant = (fonts) => [...fonts].sort((x, y) => y[1] - x[1])[0][0];
	const keyOfFont = (f) => matchFont(page, f, content.styles[f]?.fontFamily);
	return groupLines(
		lines.filter((l) => l.str.trim()),
		(l) => keyOfFont(dominant(l.fonts)),
		(l) => [...l.fonts.keys()].map(keyOfFont),
		"block",
	);
}
/**
 * Did `prev` end only because the column ran out of room (a soft wrap), rather than
 * at a deliberate line break? Hard breaks (list items, headings, address lines) are
 * kept as "\n" so clicking a block never runs separate lines together.
 */
function softWrapped(prev, next, left, right, count) {
	const prevText = prev.str.trim();
	const nextText = next.str.trim();
	const charW = prev.width / Math.max(1, prevText.length);
	const firstWord = nextText.split(" ")[0];
	const room = right - (prev.x + prev.width);
	// The next line's first word would have fitted on this line: the break was deliberate.
	if (room > charW * (firstWord.length + 1.25)) return false;
	// A short line followed by one starting with a capital is a new item, not a continuation.
	// With only two lines the column width is unknown, so a capital alone marks a new line.
	const fill = (prev.x + prev.width - left) / Math.max(1, right - left);
	if ((fill < 0.85 || count < 3) && /^[\p{Lu}\p{N}]/u.test(nextText) && !/[,;\-–]$/.test(prevText)) return false;
	return true;
}
/** Lines → paragraphs (same size and style, aligned left edges, even spacing). Lists stay one item per block. */
export function groupLines(lines, keyOf, keysUsed, idPrefix) {
	// A line sharing its baseline with another (separate) line is a table cell or a column.
	// Cells only join the line above at paragraph spacing: table rows sit further apart, and
	// joining them would make one cell's edit reflow the whole column.
	const inRow = new Set(
		lines.filter((l) => lines.some((o) => o !== l && Math.abs(o.baseline - l.baseline) < l.size * 0.2)),
	);
	const paras = [];
	for (const line of lines) {
		const font = keyOf(line);
		const text = line.str.trim();
		let target;
		if (!LIST_START.test(text)) {
			target = paras.find((p) => {
				const last = p.lines[p.lines.length - 1];
				const d = line.baseline - last.baseline;
				const size = line.size;
				if (p.font !== font || Math.abs(last.size - size) > size * 0.12) return false;
				if (d < size * 0.9 || d > size * 2.2) return false;
				if ((inRow.has(line) || inRow.has(last)) && d > size * 1.6) return false;
				if (p.spacing !== null && Math.abs(d - p.spacing) > size * 0.2) return false;
				if (line.x < p.left - size * 0.6 || line.x > p.left + size * 3 || line.x > p.right) return false;
				// A short line ending a sentence closes its paragraph.
				const lastText = last.str.trim();
				if (
					last.x + last.width < p.left + (p.right - p.left) * 0.7 &&
					/[.:!?]$/.test(lastText) &&
					p.right - p.left > size * 10
				)
					return false;
				return true;
			});
		}
		if (target) {
			target.spacing ??= line.baseline - target.lines[target.lines.length - 1].baseline;
			target.lines.push(line);
			target.left = Math.min(target.left, line.x);
			target.right = Math.max(target.right, line.x + line.width);
		} else {
			paras.push({
				lines: [line],
				font,
				left: line.x,
				right: line.x + line.width,
				spacing: null,
			});
		}
	}
	return paras.map((p, i) => {
		const boxes = p.lines.map((l) => ({
			x: l.x,
			y: l.baseline - l.ascent * l.size,
			width: l.width,
			height: (l.ascent + l.descent) * l.size,
			baseline: l.baseline,
		}));
		let text = "";
		let prev = null;
		for (const l of p.lines) {
			const t = l.str.normalize("NFKC").replace(/\s+/g, " ").trim();
			// Re-join words hyphenated across a line break ("infor-" + "mation").
			if (prev && /[a-z]-$/i.test(text) && /^[a-z]/.test(t)) text = text.slice(0, -1) + t;
			else if (prev) text += softWrapped(prev, l, p.left, p.right, p.lines.length) ? ` ${t}` : `\n${t}`;
			else text = t;
			prev = l;
		}
		const top = Math.min(...boxes.map((bx) => bx.y));
		const bottom = Math.max(...boxes.map((bx) => bx.y + bx.height));
		const size = p.lines.reduce((t, l) => t + l.size, 0) / p.lines.length;
		const confidences = p.lines.map((l) => l.confidence).filter((c) => c !== undefined);
		return {
			id: `${idPrefix}-${i}`,
			text,
			lines: boxes,
			x: p.left,
			y: top,
			width: p.right - p.left,
			height: bottom - top,
			baseline: p.lines[0].baseline,
			fontSize: Math.round(size * 10) / 10,
			lineHeight: p.spacing ? Math.round((p.spacing / size) * 1e3) / 1e3 : 1.2,
			font: p.font,
			mixed: new Set(p.lines.flatMap(keysUsed)).size > 1,
			ocrConfidence: confidences.length
				? Math.round(confidences.reduce((t, c) => t + c, 0) / confidences.length)
				: undefined,
		};
	});
}
/* ───────────────────────────── wrapping ───────────────────────────── */
/** Greedy word wrap. `measure` returns the width of a string in points. Explicit newlines are kept. */
export function wrapText(text, maxWidth, measure) {
	const out = [];
	for (const para of text.split("\n")) {
		let line = "";
		for (const word of para.split(" ")) {
			const candidate = line ? `${line} ${word}` : word;
			if (!line || measure(candidate) <= maxWidth + 0.01) {
				line = candidate;
				// A single word wider than the box is broken by characters.
				while (measure(line) > maxWidth + 0.01 && line.length > 1) {
					let cut = line.length - 1;
					while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut--;
					out.push(line.slice(0, cut));
					line = line.slice(cut);
				}
				continue;
			}
			out.push(line);
			line = word;
			while (measure(line) > maxWidth + 0.01 && line.length > 1) {
				let cut = line.length - 1;
				while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut--;
				out.push(line.slice(0, cut));
				line = line.slice(cut);
			}
		}
		out.push(line);
	}
	return out;
}
const toHex = (r, g, b) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
/**
 * Background and ink colours of a line, sampled from the rendered page canvas.
 * Background = the most common colour around the box; ink = the pixel inside
 * that differs most from it.
 */
export function sampleColours(canvas, pageWidth, line) {
	const fallback = {
		background: "#ffffff",
		color: "#000000",
	};
	if (!canvas || !canvas.width) return fallback;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) return fallback;
	const s = canvas.width / pageWidth;
	const x = Math.max(0, Math.floor(line.x * s) - 2);
	const y = Math.max(0, Math.floor(line.y * s) - 2);
	const w = Math.min(canvas.width - x, Math.ceil(line.width * s) + 4);
	const h = Math.min(canvas.height - y, Math.ceil(line.height * s) + 4);
	if (w <= 0 || h <= 0) return fallback;
	let data;
	try {
		data = ctx.getImageData(x, y, w, h).data;
	} catch {
		return fallback;
	}
	const counts = new Map();
	const at = (px, py) => (py * w + px) * 4;
	// Border pixels → background.
	for (let px = 0; px < w; px++)
		for (const py of [0, h - 1]) {
			const i = at(px, py);
			const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
	let bgKey = 32767;
	let best = -1;
	for (const [k, c] of counts) if (c > best) [bgKey, best] = [k, c];
	const bg = [((bgKey >> 10) & 31) * 8 + 4, ((bgKey >> 5) & 31) * 8 + 4, (bgKey & 31) * 8 + 4];
	// Ink: the pixel furthest from the background, inside the box.
	let ink = [0, 0, 0];
	let far = -1;
	for (let py = 2; py < h - 2; py++)
		for (let px = 2; px < w - 2; px++) {
			const i = at(px, py);
			const d = (data[i] - bg[0]) ** 2 + (data[i + 1] - bg[1]) ** 2 + (data[i + 2] - bg[2]) ** 2;
			if (d > far) {
				far = d;
				ink = [data[i], data[i + 1], data[i + 2]];
			}
		}
	return {
		background: toHex(bg[0] > 250 ? 255 : bg[0], bg[1] > 250 ? 255 : bg[1], bg[2] > 250 ? 255 : bg[2]),
		color: toHex(ink[0], ink[1], ink[2]),
	};
}
