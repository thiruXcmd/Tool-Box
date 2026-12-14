import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { contrastRatio } from "../encode";
import { invalidPlaceholders, substitute } from "./data";
import { geometry, MM } from "./model";
/* Shared by the on-screen canvas and the PDF writer, so both break lines, shrink
text and drop empty fields in exactly the same way. */
const FONT_NAMES = {
	helvetica: [
		StandardFonts.Helvetica,
		StandardFonts.HelveticaBold,
		StandardFonts.HelveticaOblique,
		StandardFonts.HelveticaBoldOblique,
	],
	times: [
		StandardFonts.TimesRoman,
		StandardFonts.TimesRomanBold,
		StandardFonts.TimesRomanItalic,
		StandardFonts.TimesRomanBoldItalic,
	],
	courier: [
		StandardFonts.Courier,
		StandardFonts.CourierBold,
		StandardFonts.CourierOblique,
		StandardFonts.CourierBoldOblique,
	],
};
/** Baseline offset below the centre of a line, as a fraction of the font size (matches how browsers centre text in a line box). */
export const BASELINE = {
	helvetica: 0.3465,
	times: 0.3375,
	courier: 0.2665,
};
export const fontName = (family, bold, italic) => FONT_NAMES[family][bold && italic ? 3 : bold ? 1 : italic ? 2 : 0];
/** Largest centre logo, as % of the QR width. With error-correction H this still leaves a wide safety margin. */
export const LOGO_MAX_PCT = 25;
const metrics = new Map();
let loading = null;
/** Load the standard-font metrics once. Needed before any text can be measured. */
export function loadMetrics() {
	loading ??= (async () => {
		const doc = await PDFDocument.create();
		for (const name of new Set(Object.values(FONT_NAMES).flat())) {
			const font = await doc.embedFont(name);
			metrics.set(name, {
				font,
				chars: new Set(font.getCharacterSet()),
			});
		}
	})();
	return loading;
}
export const metricsReady = () => metrics.size > 0;
function metricFor(el) {
	const m = metrics.get(fontName(el.fontFamily, el.bold, el.italic));
	if (!m) throw new Error("Font metrics are not loaded yet.");
	return m;
}
/** Standard PDF fonts only cover Latin-1; anything else becomes "?" in both preview and PDF. */
export function pdfSafe(text, el) {
	const { chars } = metricFor(el);
	return [...text.replace(/\t/g, " ")].map((ch) => (ch === "\n" || chars.has(ch.codePointAt(0)) ? ch : "?")).join("");
}
export function applyTransform(text, mode) {
	if (mode === "uppercase") return text.toUpperCase();
	if (mode === "lowercase") return text.toLowerCase();
	if (mode === "capitalize") return text.replace(/(^|[\s\-(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
	return text;
}
export const textWidth = (el, s, size) =>
	metricFor(el).font.widthOfTextAtSize(s, size) + el.letterSpacing * [...s].length;
function wrapLines(el, text, size, maxW) {
	const w = (s) => textWidth(el, s, size);
	const out = [];
	for (const para of text.split("\n")) {
		let line = "";
		for (const word of para.split(/ +/)) {
			let piece = word;
			// Break words wider than the box (long URLs, IDs).
			while (w(piece) > maxW && [...piece].length > 1) {
				const chars = [...piece];
				let cut = chars.length - 1;
				while (cut > 1 && w(chars.slice(0, cut).join("")) > maxW) cut--;
				if (line) {
					out.push(line);
					line = "";
				}
				out.push(chars.slice(0, cut).join(""));
				piece = chars.slice(cut).join("");
			}
			const candidate = line ? `${line} ${piece}` : piece;
			if (w(candidate) <= maxW) line = candidate;
			else {
				if (line) out.push(line);
				line = piece;
			}
		}
		out.push(line);
	}
	return out;
}
/** Wrap, auto-fit and truncate `text` (already substituted and transformed) into a box measured in pt. */
export function layoutText(el, text, innerW, innerH) {
	const min = Math.max(4, el.fontSize * 0.5);
	let size = el.fontSize;
	let lines;
	let lineH;
	let maxLines;
	for (;;) {
		lines = wrapLines(el, text, size, innerW);
		lineH = size * el.lineHeight;
		maxLines = Math.max(1, Math.floor(innerH / lineH + 0.001));
		if (lines.length <= maxLines || !el.autoFit || size <= min) break;
		size = Math.max(min, size - Math.max(0.25, size * 0.02));
	}
	let truncated = false;
	if (lines.length > maxLines) {
		truncated = true;
		lines = lines.slice(0, maxLines);
		let last = lines[maxLines - 1];
		while (last.length > 1 && textWidth(el, `${last}...`, size) > innerW) last = last.slice(0, -1);
		lines[maxLines - 1] = `${last.trimEnd()}...`;
	}
	return {
		lines,
		size,
		lineH,
		truncated,
	};
}
export function resolveElements(elements, values, branding) {
	const items = [];
	const truncatedIds = [];
	for (const el of elements) {
		switch (el.type) {
			case "text": {
				const sub = substitute(el.text, values);
				let text = sub.text;
				if (sub.missing || !text.trim()) {
					if (el.onMissing === "fallback" && el.fallback.trim()) text = el.fallback;
					else break;
				}
				text = pdfSafe(applyTransform(text, el.transform), el).trim();
				if (!text) break;
				const innerW = Math.max(1, (el.w - el.padding * 2) * MM);
				const innerH = Math.max(1, (el.h - el.padding * 2) * MM);
				const layout = layoutText(el, text, innerW, innerH);
				if (layout.truncated) truncatedIds.push(el.id);
				const block = layout.lines.length * layout.lineH;
				const offsetY = el.vAlign === "middle" ? (innerH - block) / 2 : el.vAlign === "bottom" ? innerH - block : 0;
				items.push({
					kind: "text",
					el,
					layout,
					offsetY: Math.max(0, offsetY),
				});
				break;
			}
			case "image": {
				const src = el.source === "company_logo" ? (branding.companyLogo ?? "") : el.src;
				if (src)
					items.push({
						kind: "image",
						el,
						src,
					});
				break;
			}
			case "qr":
				items.push({
					kind: "qr",
					el,
				});
				break;
			case "line":
				items.push({
					kind: "line",
					el,
				});
				break;
			case "rect":
				items.push({
					kind: "rect",
					el,
				});
				break;
		}
	}
	return {
		items,
		truncatedIds,
	};
}
/** Error level and colour actually used for a QR element and record. */
export function qrParams(el, record) {
	const hasLogo = !!el.logo;
	return {
		ecc: hasLogo ? "H" : el.ecc === "auto" ? record.ecc : el.ecc,
		fg: el.fg || record.color || "#000000",
		logoPct: hasLogo ? Math.min(el.logoScale, LOGO_MAX_PCT) : 0,
	};
}
const PRINTER_MARGIN_MM = 3;
/** Design-time checks that don't depend on any particular QR code's data. */
export function designIssues(t, branding) {
	const issues = [];
	const geo = geometry(t);
	if (geo.overflow) {
		issues.push({
			level: "error",
			message: `The label grid does not fit the page (each label would be ${geo.cell.w.toFixed(1)} × ${geo.cell.h.toFixed(1)} mm). Reduce columns, rows, margins or spacing.`,
		});
		return issues;
	}
	const { cell, page } = geo;
	const E = 0.01;
	const flat = geo.cells[0];
	if (!t.elements.some((e) => e.type === "qr"))
		issues.push({
			level: "warn",
			message: "This template has no QR code element.",
		});
	if (
		flat &&
		t.grid.cutMarks &&
		Math.min(
			t.grid.marginLeft,
			t.grid.marginTop,
			t.grid.cols > 1 ? t.grid.gapX / 2 : 3,
			t.grid.rows > 1 ? t.grid.gapY / 2 : 3,
		) < 1
	)
		issues.push({
			level: "info",
			message:
				"Cut marks need at least 2 mm of spacing between labels and margin around them; they are drawn shorter or skipped here.",
		});
	for (const el of t.elements) {
		const label = `“${el.name}”`;
		if (el.x < -E || el.y < -E || el.x + el.w > cell.w + E || el.y + el.h > cell.h + E)
			issues.push({
				level: "warn",
				elementId: el.id,
				message: `${label} extends beyond its label${t.grid.cols * t.grid.rows > 1 ? " and will run into neighbouring labels" : " / the page"}.`,
			});
		else if (geo.perPage === 1 && flat) {
			const l = flat.x + el.x,
				tp = flat.y + el.y,
				r = page.w - (l + el.w),
				b = page.h - (tp + el.h);
			if (Math.min(l, tp, r, b) < PRINTER_MARGIN_MM && el.type !== "rect" && el.type !== "line")
				issues.push({
					level: "info",
					elementId: el.id,
					message: `${label} is within ${PRINTER_MARGIN_MM} mm of the paper edge, where many printers cannot print.`,
				});
		}
		if (el.type === "text") {
			for (const k of invalidPlaceholders(el.text))
				issues.push({
					level: "warn",
					elementId: el.id,
					message: `${label} uses unknown placeholder {{${k}}}.`,
				});
			if (el.onMissing === "fallback" && !el.fallback.trim())
				issues.push({
					level: "info",
					elementId: el.id,
					message: `${label} is set to show a fallback but none is entered, so it hides when data is missing.`,
				});
			if (el.h < (el.fontSize * el.lineHeight) / MM - 0.01)
				issues.push({
					level: "warn",
					elementId: el.id,
					message: `${label} is shorter than one line of its text.`,
				});
		}
		if (el.type === "image" && el.source === "company_logo" && branding && !branding.companyLogo)
			issues.push({
				level: "info",
				elementId: el.id,
				message: `${label} is hidden because no company logo is set (select the logo element and upload one).`,
			});
		if (el.type === "image" && el.source === "custom" && !el.src)
			issues.push({
				level: "warn",
				elementId: el.id,
				message: `${label} has no image yet.`,
			});
		if (el.type === "qr") {
			const size = Math.min(el.w, el.h);
			if (size < 18)
				issues.push({
					level: "warn",
					elementId: el.id,
					message: `${label} is only ${size.toFixed(0)} mm wide. Under about 18 mm many phones struggle to scan printed codes.`,
				});
			if (el.quiet < 4)
				issues.push({
					level: "warn",
					elementId: el.id,
					message: `${label} has a quiet zone of ${el.quiet} modules; the QR standard asks for 4, and less can stop it scanning.`,
				});
			if (el.fg) {
				const ratio = contrastRatio(el.fg, el.bg);
				if (ratio < 4)
					issues.push({
						level: "warn",
						elementId: el.id,
						message: `${label} has low contrast (${ratio.toFixed(1)}:1) between its colours; it may not scan.`,
					});
				else if (el.fg !== "#000000" && contrastRatio("#000000", el.fg) < contrastRatio("#000000", el.bg))
					issues.push({
						level: "warn",
						elementId: el.id,
						message: `${label} is lighter than its background (inverted). Many scanners cannot read inverted codes.`,
					});
			} else if (contrastRatio("#000000", el.bg) < 4)
				issues.push({
					level: "warn",
					elementId: el.id,
					message: `${label} has a dark background that may stop the code scanning.`,
				});
			if (el.logo && el.logoScale > LOGO_MAX_PCT)
				issues.push({
					level: "info",
					elementId: el.id,
					message: `${label}: the centre logo is limited to ${LOGO_MAX_PCT}% of the code width so it stays scannable.`,
				});
		}
	}
	// Content that overlaps other content (frames, lines and backgrounds are expected to overlap).
	const content = t.elements.filter((e) => e.type === "text" || e.type === "image" || e.type === "qr");
	let overlaps = 0;
	for (let i = 0; i < content.length; i++)
		for (let j = i + 1; j < content.length; j++) {
			const a = content[i],
				b = content[j];
			const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
			const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
			if (ox > 0.5 && oy > 0.5 && ++overlaps <= 5)
				issues.push({
					level: "warn",
					elementId: a.id,
					message: `“${a.name}” overlaps “${b.name}”.`,
				});
		}
	if (overlaps > 5)
		issues.push({
			level: "warn",
			message: `…and ${overlaps - 5} more overlapping pairs.`,
		});
	return issues;
}
