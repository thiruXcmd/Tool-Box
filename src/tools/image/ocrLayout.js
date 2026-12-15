/**
 * Turns recognised words (with their pixel boxes) back into plain text that keeps the
 * image's layout: line breaks, indentation, blank lines between paragraphs and columns
 * that sit side by side. Spacing is measured in character widths, so the result lines
 * up when shown in a monospaced font.
 *
 * A line is `{ words: [{ text, x0, y0, x1, y1, confidence? }] }`.
 */

const median = (values) => {
	if (!values.length) return 0;
	const s = [...values].sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Specks and stray marks read as text: low confidence and no letter or digit. */
export function keepWord(word) {
	const text = word.text?.trim();
	if (!text) return false;
	if (/[\p{L}\p{N}]/u.test(text)) return true;
	return (word.confidence ?? 100) >= 60;
}

/**
 * Normal distance between consecutive lines. Taken from the tightest steps only, so paragraph
 * gaps don't inflate it; steps far below a line's height (superscripts, overlaps) are ignored.
 */
export function linePitch(steps, lineH) {
	const base = steps.filter((s) => s >= lineH * 0.8);
	if (!base.length) return Math.max(1, lineH * 1.3);
	const tightest = Math.min(...base);
	const pitch = median(base.filter((s) => s < tightest * 1.5));
	// With a single step there is nothing to compare against: a normal line is at most ~1.6 lines tall.
	return Math.max(1, base.length < 2 ? Math.min(pitch, lineH * 1.6) : pitch);
}

/** Most blank lines kept between two text lines, however large the gap in the image. */
export const MAX_BLANK_LINES = 3;

export function layoutText(lines) {
	const rowsIn = [];
	for (const line of lines ?? []) {
		const words = (line.words ?? []).filter(keepWord).map((w) => ({ ...w, text: w.text.trim() }));
		if (!words.length) continue;
		const y0 = Math.min(...words.map((w) => w.y0));
		const y1 = Math.max(...words.map((w) => w.y1));
		rowsIn.push({ words, y0, y1, mid: (y0 + y1) / 2, h: Math.max(1, y1 - y0) });
	}
	if (!rowsIn.length) return "";
	const all = rowsIn.flatMap((r) => r.words);
	// Width of one character: from words of 2+ letters (single letters and marks vary too much).
	const sample = all.filter((w) => [...w.text].length >= 2);
	const charW = Math.max(1, median((sample.length ? sample : all).map((w) => (w.x1 - w.x0) / [...w.text].length)));
	const lineH = median(rowsIn.map((r) => r.h));

	// Lines at the same height (columns, table cells) form one row of text.
	rowsIn.sort((a, b) => a.mid - b.mid);
	const rows = [];
	for (const line of rowsIn) {
		const row = rows[rows.length - 1];
		if (row && Math.abs(line.mid - row.mid) < Math.min(line.h, row.h) * 0.5) {
			row.words.push(...line.words);
			row.mid = (row.mid * row.n + line.mid) / (row.n + 1);
			row.n++;
		} else rows.push({ words: [...line.words], mid: line.mid, h: line.h, n: 1 });
	}

	const left = Math.min(...all.map((w) => w.x0));
	const text = rows.map((row) => {
		row.words.sort((a, b) => a.x0 - b.x0);
		let out = "";
		let prev = null;
		for (const w of row.words) {
			const col = Math.max(0, Math.round((w.x0 - left) / charW));
			const len = [...out].length;
			if (!prev) out += " ".repeat(col);
			else if (w.x0 - prev.x1 < charW * 2) out += " ";
			// A wide gap: keep the word in its column, and always more than one space so it reads as a gap.
			else out += " ".repeat(Math.max(2, col - len));
			out += w.text;
			prev = w;
		}
		return out.replace(/\s+$/, "");
	});

	// Blank lines where the image has extra space between lines (paragraphs, sections).
	const steps = rows.slice(1).map((r, i) => r.mid - rows[i].mid);
	const pitch = linePitch(steps, lineH);
	let result = text[0];
	for (let i = 1; i < rows.length; i++) {
		const blanks = Math.min(MAX_BLANK_LINES, Math.max(0, Math.round(steps[i - 1] / pitch) - 1));
		result += "\n".repeat(blanks + 1) + text[i];
	}
	return result;
}
