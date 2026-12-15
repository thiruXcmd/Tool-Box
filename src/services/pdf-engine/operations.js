/**
 * PDF operations built on pdf-lib (@cantoo fork, which adds encryption).
 *
 * Pure data in → bytes out. No DOM access, so every function here runs inside
 * the PDF Web Worker and can be unit-tested in Node.
 */
import {
	BlendMode,
	EncryptedPDFError,
	LineCapStyle,
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
	StandardFonts,
	degrees,
	rgb,
} from "@cantoo/pdf-lib";
import { displayToPdf, makeGeometry, normalizeRotation } from "./geometry";
import { analyzePageText, drawWithPageFont, eraseTextInRects, missingChars, pageFontUsage } from "./pageText";
export class PdfEngineError extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.name = "PdfEngineError";
		this.code = code;
	}
}
export async function loadPdf(bytes, password) {
	try {
		return await PDFDocument.load(bytes, {
			updateMetadata: false,
			password: password || undefined,
		});
	} catch (e) {
		const err = e;
		if (e instanceof EncryptedPDFError || /is encrypted/i.test(err?.message ?? "")) {
			throw new PdfEngineError(
				"ENCRYPTED",
				"This PDF is password-protected. Unlock it with the Unlock PDF tool first, then try again.",
			);
		}
		if (/password incorrect/i.test(err?.message ?? "")) {
			throw new PdfEngineError("BAD_PASSWORD", "That password is incorrect.");
		}
		throw new PdfEngineError("INVALID", "This file could not be read as a PDF. It may be damaged or not a real PDF.");
	}
}
function save(doc, useObjectStreams = true) {
	return doc.save({ useObjectStreams });
}
const FONT_MAP = {
	helvetica: StandardFonts.Helvetica,
	"helvetica-bold": StandardFonts.HelveticaBold,
	"helvetica-italic": StandardFonts.HelveticaOblique,
	"helvetica-bold-italic": StandardFonts.HelveticaBoldOblique,
	times: StandardFonts.TimesRoman,
	"times-bold": StandardFonts.TimesRomanBold,
	"times-italic": StandardFonts.TimesRomanItalic,
	"times-bold-italic": StandardFonts.TimesRomanBoldItalic,
	courier: StandardFonts.Courier,
	"courier-bold": StandardFonts.CourierBold,
	"courier-italic": StandardFonts.CourierOblique,
	"courier-bold-italic": StandardFonts.CourierBoldOblique,
};
/** Approximate distance from a CSS line box's top to the baseline, as a multiple of font size. */
const BASELINE = {
	helvetica: {
		ascent: 0.905,
		descent: 0.212,
	},
	times: {
		ascent: 0.891,
		descent: 0.216,
	},
	courier: {
		ascent: 0.833,
		descent: 0.3,
	},
};
export function baselineOffset(font, fontSize, lineHeight) {
	const m = BASELINE[font.split("-")[0]];
	return ((lineHeight - (m.ascent + m.descent)) / 2 + m.ascent) * fontSize;
}
class FontCache {
	doc;
	cache = new Map();
	constructor(doc) {
		this.doc = doc;
	}
	async get(key) {
		let f = this.cache.get(key);
		if (!f) {
			f = await this.doc.embedFont(FONT_MAP[key] ?? StandardFonts.Helvetica);
			this.cache.set(key, f);
		}
		return f;
	}
}
const charsets = new WeakMap();
/**
 * Fail early, with a useful message, on characters the standard fonts can't
 * encode — pdf-lib would otherwise silently replace them with "?".
 */
function assertEncodable(font, text) {
	let supported = charsets.get(font);
	if (!supported) {
		supported = new Set(font.getCharacterSet());
		charsets.set(font, supported);
	}
	for (const ch of text) {
		if (ch === "\n" || ch === "\r") continue;
		if (!supported.has(ch.codePointAt(0))) {
			throw new PdfEngineError(
				"FONT",
				`The character “${ch}” can't be written with the built-in PDF fonts, which only support Latin characters. Custom font support is planned.`,
			);
		}
	}
}
export function hexToRgb(hex) {
	const m = hex.replace("#", "").match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
	if (!m) return rgb(0, 0, 0);
	return rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
}
export function geometryOf(page) {
	return makeGeometry(page.getCropBox(), page.getRotation().angle);
}
function resolvePages(doc, pages) {
	const count = doc.getPageCount();
	if (!pages || pages.length === 0) return Array.from({ length: count }, (_, i) => i);
	return pages.filter((p) => p >= 0 && p < count);
}
/** Draw an SVG path given in display coordinates so it lands correctly on rotated pages. */
function drawDisplayPath(page, g, d, opts) {
	const origin = displayToPdf(g, 0, 0);
	page.drawSvgPath(d, {
		...opts,
		x: origin.x,
		y: origin.y,
		rotate: degrees(g.rotation),
	});
}
/** Draw a single line of text whose baseline starts at display point (dx, dy), rotated by `angle` (display, CCW). */
function drawDisplayText(page, g, text, dx, dy, opts) {
	const p = displayToPdf(g, dx, dy);
	page.drawText(text, {
		x: p.x,
		y: p.y,
		font: opts.font,
		size: opts.size,
		color: opts.color,
		opacity: opts.opacity,
		rotate: degrees(g.rotation + (opts.angle ?? 0)),
	});
}
/* ────────────────────────────── page management ─────────────────────────── */
export async function mergePdfs(files, ctx = {}) {
	if (files.length < 2) throw new PdfEngineError("INPUT", "Add at least two PDFs to merge.");
	const out = await PDFDocument.create();
	for (let i = 0; i < files.length; i++) {
		ctx.progress?.(i / files.length, `Adding file ${i + 1} of ${files.length}`);
		const src = await loadPdf(files[i]);
		const pages = await out.copyPages(src, src.getPageIndices());
		pages.forEach((p) => out.addPage(p));
	}
	ctx.progress?.(0.95, "Saving");
	return save(out);
}
/** Create one new PDF per group of 0-based page indices. */
export async function splitPdf(bytes, groups, ctx = {}) {
	const src = await loadPdf(bytes);
	const count = src.getPageCount();
	const results = [];
	for (let i = 0; i < groups.length; i++) {
		ctx.progress?.(i / groups.length, `Creating file ${i + 1} of ${groups.length}`);
		const indices = groups[i].filter((p) => p >= 0 && p < count);
		if (indices.length === 0) continue;
		const out = await PDFDocument.create();
		const pages = await out.copyPages(src, indices);
		pages.forEach((p) => out.addPage(p));
		const title = src.getTitle();
		if (title) out.setTitle(title);
		results.push(await save(out));
	}
	return results;
}
/**
 * Rebuild the page list in place: reorder, delete, duplicate, rotate and insert
 * blank pages. Working in place keeps document-level data (bookmarks, forms,
 * metadata) that a fresh document would lose.
 */
export async function applyPagePlan(bytes, plan, ctx = {}) {
	if (plan.length === 0) throw new PdfEngineError("INPUT", "The result would have no pages. Keep at least one page.");
	const doc = await loadPdf(bytes);
	const original = doc.getPages();
	// The page tree is about to be flattened, so copy inherited attributes onto each page first.
	for (const page of original) {
		const node = page.node;
		const inherited = [
			["Resources", node.Resources()],
			["MediaBox", node.MediaBox()],
			["CropBox", node.CropBox()],
			["Rotate", node.Rotate()],
		];
		for (const [key, value] of inherited) {
			if (value && !node.has(PDFName.of(key))) node.set(PDFName.of(key), value);
		}
	}
	const uses = new Map();
	for (const item of plan) {
		if (item.source === null) continue;
		if (item.source < 0 || item.source >= original.length)
			throw new PdfEngineError("INPUT", "The page plan refers to a page that does not exist.");
		uses.set(item.source, (uses.get(item.source) ?? 0) + 1);
	}
	const copies = new Map();
	for (const [src, n] of uses) {
		if (n > 1) copies.set(src, await doc.copyPages(doc, Array(n - 1).fill(src)));
	}
	ctx.progress?.(0.3, "Rearranging pages");
	const placed = new Set();
	const result = [];
	for (const item of plan) {
		let page;
		if (item.source === null) {
			page = doc.addPage(item.size ?? [595.28, 841.89]);
		} else if (!placed.has(item.source)) {
			placed.add(item.source);
			page = original[item.source];
		} else {
			page = copies.get(item.source).shift();
		}
		if (item.rotate) page.setRotation(degrees(normalizeRotation(page.getRotation().angle + item.rotate)));
		result.push(page);
	}
	// Point the root page-tree node straight at the new page list. (Removing and
	// re-adding every page through pdf-lib corrupts the tree's Count entries.)
	const rootRef = doc.catalog.get(PDFName.of("Pages"));
	const root = doc.catalog.Pages();
	root.set(PDFName.of("Kids"), doc.context.obj(result.map((p) => p.ref)));
	root.set(PDFName.of("Count"), PDFNumber.of(result.length));
	for (const page of result) page.node.set(PDFName.of("Parent"), rootRef);
	collectGarbage(doc);
	ctx.progress?.(0.8, "Saving");
	return save(doc);
}
/* ────────────────────────────── compression ─────────────────────────────── */
/** Remove objects that nothing references any more (common after edits). */
function collectGarbage(doc) {
	const ctx = doc.context;
	const reachable = new Set();
	const stack = [];
	const t = ctx.trailerInfo;
	for (const root of [t.Root, t.Info, t.Encrypt, t.ID]) if (root) stack.push(root);
	while (stack.length) {
		const obj = stack.pop();
		if (obj instanceof PDFRef) {
			const key = obj.toString();
			if (reachable.has(key)) continue;
			reachable.add(key);
			const target = ctx.lookup(obj);
			if (target) stack.push(target);
		} else if (obj instanceof PDFDict) {
			for (const [, v] of obj.entries()) stack.push(v);
		} else if (obj instanceof PDFArray) {
			for (let i = 0; i < obj.size(); i++) stack.push(obj.get(i));
		} else if (obj instanceof PDFStream) {
			stack.push(obj.dict);
		}
	}
	let removed = 0;
	for (const [ref] of ctx.enumerateIndirectObjects()) {
		if (!reachable.has(ref.toString())) {
			ctx.delete(ref);
			removed++;
		}
	}
	return removed;
}
/** Deflate any stream that was stored uncompressed. Lossless. */
function deflateRawStreams(doc) {
	const ctx = doc.context;
	let count = 0;
	for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
		if (!(obj instanceof PDFRawStream)) continue;
		const dict = obj.dict;
		if (dict.has(PDFName.of("Filter"))) continue;
		const type = dict.get(PDFName.of("Type"));
		if (type === PDFName.of("Metadata")) continue;
		if (obj.contents.length < 256) continue;
		const deflated = ctx.flateStream(obj.contents);
		if (deflated.contents.length >= obj.contents.length) continue;
		for (const [key, value] of dict.entries()) {
			const k = key.asString();
			if (k === "/Length" || k === "/Filter" || k === "/DecodeParms") continue;
			deflated.dict.set(key, value);
		}
		ctx.assign(ref, deflated);
		count++;
	}
	return count;
}
/** pdf-lib keeps getInfoDict private; it is the documented way to reach the Info dictionary. */
function infoDict(doc) {
	return doc.getInfoDict();
}
function stripMetadata(doc) {
	const info = infoDict(doc);
	for (const key of info.keys()) info.delete(key);
	doc.catalog.delete(PDFName.of("Metadata"));
	doc.catalog.delete(PDFName.of("PieceInfo"));
	for (const page of doc.getPages()) {
		page.node.delete(PDFName.of("Metadata"));
		page.node.delete(PDFName.of("PieceInfo"));
	}
}
/**
 * Genuine lossless optimisation: drop unreferenced objects, deflate
 * uncompressed streams and pack objects into compressed object streams.
 */
export async function compressLossless(bytes, opts, ctx = {}) {
	const doc = await loadPdf(bytes);
	ctx.progress?.(0.2, "Analysing document");
	if (opts.removeMetadata) stripMetadata(doc);
	collectGarbage(doc);
	ctx.progress?.(0.4, "Compressing streams");
	deflateRawStreams(doc);
	ctx.progress?.(0.7, "Packing objects");
	return save(doc, true);
}
export async function imagesToPdf(images, opts, ctx = {}) {
	if (images.length === 0) throw new PdfEngineError("INPUT", "Add at least one image.");
	const doc = await PDFDocument.create();
	for (let i = 0; i < images.length; i++) {
		ctx.progress?.(i / images.length, `Adding image ${i + 1} of ${images.length}`);
		const img = images[i];
		let embedded;
		try {
			embedded = img.kind === "png" ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
		} catch {
			throw new PdfEngineError("INPUT", `Image ${i + 1} could not be embedded. It may be corrupted.`);
		}
		const { width: iw, height: ih } = embedded;
		if (img.pageSize) {
			const [pw, ph] = img.pageSize;
			doc.addPage([pw, ph]).drawImage(embedded, {
				x: 0,
				y: 0,
				width: pw,
				height: ph,
			});
			continue;
		}
		if (opts.paper === "fit") {
			// 96 px per inch → 72 points per inch, so images print at their natural size.
			const pw = iw * 0.75;
			const ph = ih * 0.75;
			doc.addPage([pw, ph]).drawImage(embedded, {
				x: 0,
				y: 0,
				width: pw,
				height: ph,
			});
			continue;
		}
		const landscape = opts.orientation === "landscape" || (opts.orientation === "auto" && iw > ih);
		const [a, b] = opts.paper;
		const pw = landscape ? Math.max(a, b) : Math.min(a, b);
		const ph = landscape ? Math.min(a, b) : Math.max(a, b);
		const m = Math.min(opts.margin, pw / 3, ph / 3);
		const scale = Math.min((pw - 2 * m) / iw, (ph - 2 * m) / ih);
		const w = iw * scale;
		const h = ih * scale;
		doc.addPage([pw, ph]).drawImage(embedded, {
			x: (pw - w) / 2,
			y: (ph - h) / 2,
			width: w,
			height: h,
		});
	}
	ctx.progress?.(0.95, "Saving");
	return save(doc);
}
export async function addWatermark(bytes, o, ctx = {}) {
	const text = o.text.replace(/\s*\n\s*/g, " ").trim();
	if (!text) throw new PdfEngineError("INPUT", "Enter the watermark text.");
	const doc = await loadPdf(bytes);
	const font = await new FontCache(doc).get(o.font);
	assertEncodable(font, text);
	const color = hexToRgb(o.color);
	const tw = font.widthOfTextAtSize(text, o.fontSize);
	const capHeight = font.heightAtSize(o.fontSize, { descender: false }) * 0.7;
	const rad = (o.angle * Math.PI) / 180;
	const dir = {
		x: Math.cos(rad),
		y: -Math.sin(rad),
	};
	const up = {
		x: -Math.sin(rad),
		y: -Math.cos(rad),
	};
	const targets = resolvePages(doc, o.pages);
	targets.forEach((index, n) => {
		ctx.progress?.(n / targets.length, `Page ${index + 1}`);
		const page = doc.getPage(index);
		const g = geometryOf(page);
		const centers = [];
		if (o.layout === "center") {
			centers.push([g.displayWidth / 2, g.displayHeight / 2]);
		} else {
			const stepX = tw + o.fontSize * 3;
			const stepY = o.fontSize * 5;
			const span = Math.hypot(g.displayWidth, g.displayHeight);
			for (let row = 0, y = -span / 2; y < g.displayHeight + span / 2; y += stepY, row++) {
				for (let x = -span / 2 + (row % 2 ? stepX / 2 : 0); x < g.displayWidth + span / 2; x += stepX) {
					centers.push([x, y]);
				}
			}
		}
		for (const [cx, cy] of centers) {
			// Shift from the centre to the baseline start so the text is centred on (cx, cy).
			const bx = cx - (tw / 2) * dir.x - (capHeight / 2) * up.x;
			const by = cy - (tw / 2) * dir.y - (capHeight / 2) * up.y;
			if (o.layout === "tile") {
				// Skip copies that land entirely off the page.
				const r = tw + o.fontSize;
				if (cx < -r || cy < -r || cx > g.displayWidth + r || cy > g.displayHeight + r) continue;
			}
			drawDisplayText(page, g, text, bx, by, {
				font,
				size: o.fontSize,
				color,
				opacity: o.opacity,
				angle: o.angle,
			});
		}
	});
	return save(doc);
}
/** Expand {page}, {total}, {date} and {filename} tokens. */
export function expandTemplate(template, vars) {
	return template
		.replace(/\{page\}/gi, String(vars.page))
		.replace(/\{total\}/gi, String(vars.total))
		.replace(/\{date\}/gi, vars.date)
		.replace(/\{filename\}/gi, vars.filename);
}
/** Page numbers, headers and footers. */
export async function stampText(bytes, o, ctx = {}) {
	const items = o.items.filter((i) => i.template.trim());
	if (items.length === 0) throw new PdfEngineError("INPUT", "Enter some text to add.");
	const doc = await loadPdf(bytes);
	const font = await new FontCache(doc).get(o.font);
	const color = hexToRgb(o.color);
	const total = doc.getPageCount() + o.startNumber - 1;
	const targets = resolvePages(doc, o.pages);
	const ascent = font.heightAtSize(o.fontSize, { descender: false });
	targets.forEach((index, n) => {
		ctx.progress?.(n / targets.length, `Page ${index + 1}`);
		const page = doc.getPage(index);
		const g = geometryOf(page);
		for (const item of items) {
			const text = expandTemplate(item.template, {
				page: index + o.startNumber,
				total,
				date: o.date ?? new Date().toLocaleDateString(),
				filename: o.fileName ?? "",
			}).replace(/\s*\n\s*/g, " ");
			if (!text) continue;
			assertEncodable(font, text);
			const tw = font.widthOfTextAtSize(text, o.fontSize);
			const [vertical, horizontal] = item.position.split("-");
			const x =
				horizontal === "left"
					? o.margin
					: horizontal === "right"
						? g.displayWidth - o.margin - tw
						: (g.displayWidth - tw) / 2;
			const y = vertical === "top" ? o.margin + ascent : g.displayHeight - o.margin;
			drawDisplayText(page, g, text, x, y, {
				font,
				size: o.fontSize,
				color,
			});
		}
	});
	return save(doc);
}
const n2 = (v) => Number(v.toFixed(2));
function rectPath(x, y, w, h, r = 0) {
	if (r <= 0) return `M ${n2(x)} ${n2(y)} H ${n2(x + w)} V ${n2(y + h)} H ${n2(x)} Z`;
	r = Math.min(r, w / 2, h / 2);
	return [
		`M ${n2(x + r)} ${n2(y)}`,
		`H ${n2(x + w - r)}`,
		`A ${n2(r)} ${n2(r)} 0 0 1 ${n2(x + w)} ${n2(y + r)}`,
		`V ${n2(y + h - r)}`,
		`A ${n2(r)} ${n2(r)} 0 0 1 ${n2(x + w - r)} ${n2(y + h)}`,
		`H ${n2(x + r)}`,
		`A ${n2(r)} ${n2(r)} 0 0 1 ${n2(x)} ${n2(y + h - r)}`,
		`V ${n2(y + r)}`,
		`A ${n2(r)} ${n2(r)} 0 0 1 ${n2(x + r)} ${n2(y)}`,
		"Z",
	].join(" ");
}
function ellipsePath(x, y, w, h) {
	const rx = w / 2;
	const ry = h / 2;
	const cx = x + rx;
	const cy = y + ry;
	return `M ${n2(cx - rx)} ${n2(cy)} A ${n2(rx)} ${n2(ry)} 0 1 0 ${n2(cx + rx)} ${n2(cy)} A ${n2(rx)} ${n2(ry)} 0 1 0 ${n2(cx - rx)} ${n2(cy)} Z`;
}
export async function applyOverlays(bytes, overlays, images, ctx = {}) {
	return (await applyEdits(bytes, overlays, images, ctx)).bytes;
}
/** Fonts the page's existing text can be retyped in, and where its glyphs are. */
export async function analyzePage(bytes, pageIndex) {
	const doc = await loadPdf(bytes);
	if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new PdfEngineError("INPUT", "That page does not exist.");
	return analyzePageText(doc.getPage(pageIndex));
}
/**
 * Make page `from`'s font resource `res` usable on page `to`: returns the name it has
 * there (the same font object, so the glyph codes read on `from` still apply), or null.
 */
function borrowFont(from, to, res) {
	const name = PDFName.of(res);
	const ref = from.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict)?.get(name);
	if (!ref) return null;
	const own = to.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict)?.get(name);
	if (own === ref) return res;
	return to.node.newFontDictionary(res, ref);
}
export async function applyEdits(bytes, overlays, images, ctx = {}) {
	if (overlays.length === 0) throw new PdfEngineError("INPUT", "Add something to the page first.");
	const doc = await loadPdf(bytes);
	const fonts = new FontCache(doc);
	const imageById = new Map(images.map((i) => [i.id, i]));
	const embeddedImages = new Map();
	// Text that flowed past the last page goes onto new blank pages, the size of the last page as shown.
	const lastTextPage = Math.max(-1, ...overlays.filter((o) => o.type === "text" && o.text.trim()).map((o) => o.page));
	if (doc.getPageCount() > 0 && lastTextPage >= doc.getPageCount()) {
		if (lastTextPage > doc.getPageCount() + 500) throw new PdfEngineError("INPUT", "Too many new pages.");
		const g = geometryOf(doc.getPage(doc.getPageCount() - 1));
		while (doc.getPageCount() <= lastTextPage) doc.addPage([g.displayWidth, g.displayHeight]);
	}
	const pageCount = doc.getPageCount();
	// Before touching anything: which original fonts can be reused (they must be read while
	// the original glyphs are still there), and can every other edit be written at all?
	let covered = 0;
	let replaced = 0;
	let originalFont = 0;
	let fontFallbacks = 0;
	const usage = new Map();
	const usesPageFont = new Set();
	const erasures = new Map();
	/** The page whose font resource a text overlay borrows (text moved from another page keeps its font). */
	const fontPageOf = (o) => (o.fontPage >= 0 && o.fontPage < pageCount ? o.fontPage : o.page);
	for (const o of overlays) {
		if (o.type !== "text" || o.page < 0 || o.page >= pageCount) continue;
		if (o.pageFont && o.text.trim() && (o.opacity ?? 1) >= 1) {
			const fp = fontPageOf(o);
			let u = usage.get(fp);
			if (!u) usage.set(fp, (u = pageFontUsage(doc.getPage(fp))));
			const font = u.get(o.pageFont);
			if (font && !missingChars(o.text, font.codes).length) usesPageFont.add(o);
			else fontFallbacks++;
		}
		if (o.text.trim() && !usesPageFont.has(o)) assertEncodable(await fonts.get(o.font), o.text);
		if (o.erase) erasures.set(o.page, [...(erasures.get(o.page) ?? []), o]);
	}
	// Pass 1: remove the original text of edited lines, before anything new is drawn.
	for (const [pageIndex, list] of erasures) {
		ctx.progress?.(0.05, "Removing original text");
		const page = doc.getPage(pageIndex);
		const g = geometryOf(page);
		const hits = eraseTextInRects(
			page,
			list.map((o) => o.erase.rects),
			list.map((o) => !!o.erase.shapes),
		);
		hits.forEach((count, i) => {
			if (count > 0) {
				replaced++;
				return;
			}
			// The glyphs live somewhere we can't safely rewrite (e.g. inside a shared form XObject):
			// cover them instead, and report it so the UI can say so.
			covered++;
			const { rects, background } = list[i].erase;
			for (const r of rects)
				drawDisplayPath(page, g, rectPath(r.x, r.y, r.width, r.height), {
					color: hexToRgb(background),
					borderWidth: 0,
				});
		});
	}
	for (let i = 0; i < overlays.length; i++) {
		ctx.progress?.(i / overlays.length, "Applying changes");
		const o = overlays[i];
		if (o.page < 0 || o.page >= pageCount) continue;
		const page = doc.getPage(o.page);
		const g = geometryOf(page);
		const opacity = o.opacity ?? 1;
		switch (o.type) {
			case "text": {
				if (!o.text.trim()) break;
				if (usesPageFont.has(o)) {
					const c = hexToRgb(o.color);
					const fp = fontPageOf(o);
					const resName = fp === o.page ? o.pageFont : borrowFont(doc.getPage(fp), page, o.pageFont);
					const ok =
						resName &&
						drawWithPageFont(page, usage.get(fp), o.pageFont, o.text.split(/\r?\n/), {
							resName,
							x: o.x,
							baseline: o.y + baselineOffset(o.font, o.fontSize, o.lineHeight),
							fontSize: o.fontSize,
							lineHeight: o.lineHeight,
							color: {
								r: c.red,
								g: c.green,
								b: c.blue,
							},
						});
					if (ok) {
						originalFont++;
						break;
					}
					fontFallbacks++;
				}
				const font = await fonts.get(o.font);
				assertEncodable(font, o.text);
				const color = hexToRgb(o.color);
				o.text.split(/\r?\n/).forEach((line, li) => {
					if (!line) return;
					const baseline = o.y + li * o.lineHeight * o.fontSize + baselineOffset(o.font, o.fontSize, o.lineHeight);
					drawDisplayText(page, g, line, o.x, baseline, {
						font,
						size: o.fontSize,
						color,
						opacity,
					});
				});
				break;
			}
			case "image": {
				let emb = embeddedImages.get(o.imageId);
				if (!emb) {
					const src = imageById.get(o.imageId);
					if (!src) continue;
					emb = src.kind === "png" ? await doc.embedPng(src.bytes) : await doc.embedJpg(src.bytes);
					embeddedImages.set(o.imageId, emb);
				}
				// pdf-lib rotates images around their bottom-left corner — the display bottom-left.
				const p = displayToPdf(g, o.x, o.y + o.height);
				page.drawImage(emb, {
					x: p.x,
					y: p.y,
					width: o.width,
					height: o.height,
					rotate: degrees(g.rotation),
					opacity,
				});
				break;
			}
			case "rect":
			case "ellipse":
			case "highlight": {
				const d =
					o.type === "ellipse" ? ellipsePath(o.x, o.y, o.width, o.height) : rectPath(o.x, o.y, o.width, o.height);
				drawDisplayPath(page, g, d, {
					color: o.fill ? hexToRgb(o.fill) : undefined,
					opacity: o.fill ? opacity : undefined,
					borderColor: o.stroke ? hexToRgb(o.stroke) : undefined,
					borderWidth: o.stroke ? o.strokeWidth : 0,
					borderOpacity: o.stroke ? opacity : undefined,
					blendMode: o.type === "highlight" ? BlendMode.Multiply : undefined,
				});
				break;
			}
			case "ink": {
				if (o.points.length < 2) continue;
				const d = o.points.map(([x, y], idx) => `${idx === 0 ? "M" : "L"} ${n2(x)} ${n2(y)}`).join(" ");
				drawDisplayPath(page, g, d, {
					borderColor: hexToRgb(o.color),
					borderWidth: o.strokeWidth,
					borderOpacity: opacity,
					borderLineCap: LineCapStyle.Round,
				});
				break;
			}
			case "stamp": {
				const font = await fonts.get("helvetica-bold");
				const text = o.text.trim().toUpperCase();
				assertEncodable(font, text);
				const color = hexToRgb(o.color);
				const border = Math.max(1.5, o.height * 0.06);
				drawDisplayPath(
					page,
					g,
					rectPath(o.x + border / 2, o.y + border / 2, o.width - border, o.height - border, o.height * 0.18),
					{
						borderColor: color,
						borderWidth: border,
						borderOpacity: opacity,
					},
				);
				// Fit the text inside the box.
				let size = o.height * 0.5;
				const maxW = o.width - o.height * 0.5;
				const w = font.widthOfTextAtSize(text, size);
				if (w > maxW) size *= maxW / w;
				const tw = font.widthOfTextAtSize(text, size);
				const cap = font.heightAtSize(size, { descender: false }) * 0.72;
				drawDisplayText(page, g, text, o.x + (o.width - tw) / 2, o.y + (o.height + cap) / 2, {
					font,
					size,
					color,
					opacity,
				});
				break;
			}
		}
	}
	ctx.progress?.(0.95, "Saving");
	return {
		bytes: await save(doc),
		replaced,
		covered,
		originalFont,
		fontFallbacks,
	};
}
export async function resizePages(bytes, o, ctx = {}) {
	const src = await loadPdf(bytes);
	const out = await PDFDocument.create();
	const pages = src.getPages();
	for (let i = 0; i < pages.length; i++) {
		ctx.progress?.(i / pages.length, `Page ${i + 1} of ${pages.length}`);
		const page = pages[i];
		const g = geometryOf(page);
		const crop = page.getCropBox();
		const embedded = await out.embedPage(page, {
			left: crop.x,
			bottom: crop.y,
			right: crop.x + crop.width,
			top: crop.y + crop.height,
		});
		const landscape = o.orientation === "landscape" || (o.orientation === "auto" && g.displayWidth > g.displayHeight);
		const [a, b] = o.paper;
		const pw = landscape ? Math.max(a, b) : Math.min(a, b);
		const ph = landscape ? Math.min(a, b) : Math.max(a, b);
		const m = Math.min(o.margin, pw / 3, ph / 3);
		const s = Math.min((pw - 2 * m) / g.displayWidth, (ph - 2 * m) / g.displayHeight);
		const sw = g.width * s;
		const sh = g.height * s;
		const dw = g.displayWidth * s;
		const dh = g.displayHeight * s;
		const ox = (pw - dw) / 2;
		const oy = (ph - dh) / 2;
		// Bake the source page's /Rotate into the drawing so the result is upright.
		const place = {
			0: {
				x: ox,
				y: oy,
				r: 0,
			},
			90: {
				x: ox,
				y: oy + dh,
				r: -90,
			},
			180: {
				x: ox + sw,
				y: oy + sh,
				r: 180,
			},
			270: {
				x: ox + dw,
				y: oy,
				r: 90,
			},
		};
		const { x, y, r } = place[g.rotation];
		out.addPage([pw, ph]).drawPage(embedded, {
			x,
			y,
			width: sw,
			height: sh,
			rotate: degrees(r),
		});
	}
	const title = src.getTitle();
	if (title) out.setTitle(title);
	ctx.progress?.(0.95, "Saving");
	return save(out);
}
export async function protectPdf(bytes, o) {
	if (!o.userPassword) throw new PdfEngineError("INPUT", "Enter a password.");
	const doc = await loadPdf(bytes);
	doc.encrypt({
		userPassword: o.userPassword,
		ownerPassword: o.ownerPassword || o.userPassword,
		permissions: {
			...o.permissions,
			printing: o.permissions.printing ? "highResolution" : false,
		},
	});
	return save(doc);
}
export async function unlockPdf(bytes, password) {
	try {
		await PDFDocument.load(bytes, { updateMetadata: false });
		throw new PdfEngineError("NOT_ENCRYPTED", "This PDF is not password-protected, so there is nothing to unlock.");
	} catch (e) {
		if (e instanceof PdfEngineError) throw e;
		if (!(e instanceof EncryptedPDFError)) {
			throw new PdfEngineError("INVALID", "This file could not be read as a PDF. It may be damaged.");
		}
	}
	if (!password) throw new PdfEngineError("BAD_PASSWORD", "Enter the document’s password.");
	const doc = await loadPdf(bytes, password);
	// Content is decrypted on load; drop every trace of the old encryption dictionary.
	delete doc.context.trailerInfo.Encrypt;
	collectGarbage(doc);
	return save(doc);
}
export async function readPdfInfo(bytes) {
	const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
	const version = head.match(/%PDF-(\d\.\d)/)?.[1] ?? null;
	let doc;
	try {
		doc = await loadPdf(bytes);
	} catch (e) {
		if (e instanceof PdfEngineError && e.code === "ENCRYPTED") {
			return {
				encrypted: true,
				version,
				pageCount: 0,
				hasXmp: false,
				pageSizes: [],
			};
		}
		throw e;
	}
	const safe = (fn) => {
		try {
			return fn() ?? undefined;
		} catch {
			return undefined;
		}
	};
	return {
		encrypted: false,
		version,
		pageCount: doc.getPageCount(),
		title: safe(() => doc.getTitle()),
		author: safe(() => doc.getAuthor()),
		subject: safe(() => doc.getSubject()),
		keywords: safe(() => doc.getKeywords()),
		creator: safe(() => doc.getCreator()),
		producer: safe(() => doc.getProducer()),
		creationDate: safe(() => doc.getCreationDate()?.toISOString()),
		modificationDate: safe(() => doc.getModificationDate()?.toISOString()),
		hasXmp: doc.catalog.has(PDFName.of("Metadata")),
		pageSizes: doc.getPages().map((p) => {
			const g = geometryOf(p);
			return {
				width: g.displayWidth,
				height: g.displayHeight,
				rotation: g.rotation,
			};
		}),
	};
}
export async function writeMetadata(bytes, fields) {
	const doc = await loadPdf(bytes);
	const info = infoDict(doc);
	const set = (key, value, apply) => {
		if (value.trim()) apply(value.trim());
		else info.delete(PDFName.of(key));
	};
	set("Title", fields.title, (v) => doc.setTitle(v));
	set("Author", fields.author, (v) => doc.setAuthor(v));
	set("Subject", fields.subject, (v) => doc.setSubject(v));
	set("Keywords", fields.keywords, (v) =>
		doc.setKeywords(
			v
				.split(/[,;]/)
				.map((s) => s.trim())
				.filter(Boolean),
		),
	);
	set("Creator", fields.creator, (v) => doc.setCreator(v));
	set("Producer", fields.producer, (v) => doc.setProducer(v));
	doc.setModificationDate(new Date());
	// A stale XMP packet would contradict the new values in most viewers.
	doc.catalog.delete(PDFName.of("Metadata"));
	return save(doc);
}
export async function removeMetadata(bytes) {
	const doc = await loadPdf(bytes);
	stripMetadata(doc);
	collectGarbage(doc);
	return save(doc);
}
/* ────────────────────────────── registry ────────────────────────────────── */
export const operations = {
	mergePdfs,
	splitPdf,
	applyPagePlan,
	compressLossless,
	imagesToPdf,
	addWatermark,
	stampText,
	applyOverlays,
	applyEdits,
	analyzePage,
	resizePages,
	protectPdf,
	unlockPdf,
	readPdfInfo,
	writeMetadata,
	removeMetadata,
};
