import { describe, expect, it } from "vitest";
import { inflateSync } from "node:zlib";
import { PDFDocument, PDFName, StandardFonts, degrees } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { analyzePage, applyEdits } from "./operations";
async function items(bytes, pageNo = 1) {
	const task = pdfjs.getDocument({
		data: bytes.slice(),
		verbosity: 0,
	});
	const doc = await task.promise;
	const page = await doc.getPage(pageNo);
	const vp = page.getViewport({ scale: 1 });
	const tc = await page.getTextContent();
	const out = [];
	for (const it of tc.items) {
		if (!("str" in it) || !it.str.trim()) continue;
		const m = pdfjs.Util.transform(vp.transform, it.transform);
		out.push({
			str: it.str,
			x: m[4],
			baseline: m[5],
			width: it.width,
			size: Math.hypot(m[2], m[3]),
		});
	}
	await task.destroy();
	return out;
}
const allText = async (bytes, pageNo = 1) => (await items(bytes, pageNo)).map((i) => i.str).join(" ");
/** Every byte the saved file contains, with Flate streams inflated — to prove text is really gone. */
function rawContent(bytes) {
	const s = Buffer.from(bytes).toString("latin1");
	let out = s;
	const re = /stream\r?\n/g;
	let m;
	while ((m = re.exec(s))) {
		const start = m.index + m[0].length;
		const end = s.indexOf("endstream", start);
		try {
			out += inflateSync(Buffer.from(bytes.subarray(start, end))).toString("latin1");
		} catch {}
	}
	return out;
}
/** Display rect covering `[from, from+len)` characters of a Helvetica item. */
function rectFor(item, text, from, len, fontWidth) {
	const scale = item.width / fontWidth(item.str);
	const x = item.x + fontWidth(text.slice(0, from)) * scale;
	const width = fontWidth(text.slice(from, from + len)) * scale;
	return {
		x: x - 0.5,
		y: item.baseline - item.size * 0.9,
		width: width + 1,
		height: item.size * 1.15,
		background: "#ffffff",
	};
}
function textOverlay(page, item, rect, text) {
	return {
		type: "text",
		page,
		x: rect.x,
		y: item.baseline - item.size,
		text,
		font: "helvetica",
		fontSize: item.size,
		color: "#000000",
		lineHeight: 1.2,
		erase: {
			rects: [rect],
			background: rect.background,
		},
	};
}
async function hexToHelv() {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	return {
		doc,
		font,
		w: (s) => font.widthOfTextAtSize(s, 1),
	};
}
/* ───────────── tests ───────────── */
describe("editing existing text", () => {
	it("removes a whole line from the content stream and draws the replacement", async () => {
		const { doc, font, w } = await hexToHelv();
		const page = doc.addPage([595, 842]);
		page.drawText("Keep this line", {
			x: 50,
			y: 760,
			size: 14,
			font,
		});
		page.drawText("Confidential salary 90000", {
			x: 50,
			y: 720,
			size: 14,
			font,
		});
		page.drawText("Footer stays", {
			x: 50,
			y: 680,
			size: 14,
			font,
		});
		const bytes = await doc.save();
		const before = await items(bytes);
		const target = before.find((i) => i.str.startsWith("Confidential"));
		const rect = rectFor(target, target.str, 0, target.str.length, w);
		const res = await applyEdits(bytes, [textOverlay(0, target, rect, "Public summary")], []);
		expect(res.replaced).toBe(1);
		expect(res.covered).toBe(0);
		const text = await allText(res.bytes);
		expect(text).toContain("Keep this line");
		expect(text).toContain("Footer stays");
		expect(text).toContain("Public summary");
		expect(text).not.toContain("Confidential");
		// The old words are gone from every stream in the file, not just hidden.
		expect(rawContent(res.bytes)).not.toMatch(/Confidential|90000/);
		// pdf-lib writes Helvetica text as hex; check the hex form too.
		expect(rawContent(res.bytes).toUpperCase()).not.toContain(
			Buffer.from("Confidential").toString("hex").toUpperCase(),
		);
	});
	it("removes part of a line without moving the rest of it", async () => {
		const { doc, font, w } = await hexToHelv();
		const page = doc.addPage([595, 842]);
		const line = "Name: John Smith, Manager";
		page.drawText(line, {
			x: 60,
			y: 700,
			size: 12,
			font,
		});
		const bytes = await doc.save();
		const [item] = await items(bytes);
		const from = line.indexOf("John Smith");
		const rect = rectFor(item, line, from, "John Smith".length, w);
		const res = await applyEdits(
			bytes,
			[
				{
					...textOverlay(0, item, rect, ""),
					text: "",
				},
			],
			[],
		);
		expect(res.replaced).toBe(1);
		const after = await items(res.bytes);
		const joined = after.map((i) => i.str).join("|");
		expect(joined).not.toContain("John");
		expect(joined).toContain("Name:");
		expect(joined).toContain("Manager");
		// ", Manager" must stay exactly where it was: the line still ends at the same point.
		const mgr = after.find((i) => i.str.includes("Manager"));
		expect(Math.abs(mgr.x + mgr.width - (item.x + item.width))).toBeLessThan(0.01);
		expect(after.find((i) => i.str.includes("Name")).x).toBeCloseTo(item.x, 3);
	});
	it("handles TJ arrays with kerning, quote operators and escaped strings", async () => {
		const { doc, w } = await hexToHelv();
		const page = doc.addPage([400, 400]);
		const fontRef = doc.context.register(
			doc.context.obj({
				Type: "Font",
				Subtype: "Type1",
				BaseFont: "Helvetica",
				Encoding: "WinAnsiEncoding",
			}),
		);
		page.node.set(PDFName.of("Resources"), doc.context.obj({ Font: { F1: fontRef } }));
		const content = [
			"BT /F1 12 Tf 14 TL 40 300 Td",
			"[(Hel) -20 (lo W) 30 (orld)] TJ",
			"(Second \\(line\\) here) '",
			'1 0 (Third line) "',
			"ET",
		].join("\n");
		page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(content)));
		const bytes = await doc.save();
		const before = await items(bytes);
		const second = before.find((i) => i.str.includes("Second"));
		const res = await applyEdits(
			bytes,
			[
				{
					...textOverlay(0, second, rectFor(second, second.str, 0, second.str.length, w), "Replaced"),
					font: "helvetica",
				},
			],
			[],
		);
		expect(res.replaced).toBe(1);
		const text = await allText(res.bytes);
		expect(text).not.toContain("Second");
		expect(text).toContain("Replaced");
		expect(text.replace(/\s/g, "")).toContain("HelloWorld");
		// The " operator's spacing and line advance must survive the rewrite.
		const third = (await items(res.bytes)).find((i) => i.str.includes("Third"));
		const thirdBefore = before.find((i) => i.str.includes("Third"));
		expect(third.baseline).toBeCloseTo(thirdBefore.baseline, 2);
		expect(third.x).toBeCloseTo(thirdBefore.x, 2);
	});
	it("works on rotated pages", async () => {
		const { doc, font } = await hexToHelv();
		const page = doc.addPage([595, 842]);
		page.drawText("Rotated secret text", {
			x: 80,
			y: 500,
			size: 16,
			font,
		});
		page.drawText("Other text", {
			x: 80,
			y: 400,
			size: 16,
			font,
		});
		page.setRotation(degrees(90));
		const bytes = await doc.save();
		// On a 90° page pdf.js reports text vertically; build the display rect from its glyph run.
		const task = pdfjs.getDocument({
			data: bytes.slice(),
			verbosity: 0,
		});
		const pdf = await task.promise;
		const p = await pdf.getPage(1);
		const vp = p.getViewport({ scale: 1 });
		const tc = await p.getTextContent();
		const it = tc.items.find((i) => "str" in i && i.str.startsWith("Rotated"));
		const [ax, ay] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
		const [bx, by] = vp.convertToViewportPoint(it.transform[4] + it.width, it.transform[5] + 16);
		await task.destroy();
		const rect = {
			x: Math.min(ax, bx) - 1,
			y: Math.min(ay, by) - 1,
			width: Math.abs(bx - ax) + 2,
			height: Math.abs(by - ay) + 2,
			background: "#ffffff",
		};
		const res = await applyEdits(
			bytes,
			[
				{
					type: "text",
					page: 0,
					x: rect.x,
					y: rect.y,
					text: "",
					font: "helvetica",
					fontSize: 16,
					color: "#000",
					lineHeight: 1.2,
					erase: {
						rects: [rect],
						background: rect.background,
					},
				},
			],
			[],
		);
		expect(res.replaced).toBe(1);
		const text = await allText(res.bytes);
		expect(text).not.toContain("Rotated");
		expect(text).toContain("Other text");
	});
	it("falls back to covering, and says so, when text sits inside a form XObject", async () => {
		const { doc: src, font } = await hexToHelv();
		src.addPage([300, 300]).drawText("Inside a form", {
			x: 20,
			y: 150,
			size: 14,
			font,
		});
		const doc = await PDFDocument.create();
		const [embedded] = await doc.embedPdf(await src.save());
		doc.addPage([300, 300]).drawPage(embedded);
		const bytes = await doc.save();
		const [item] = await items(bytes);
		const rect = {
			x: item.x - 1,
			y: item.baseline - 14,
			width: item.width + 2,
			height: 18,
			background: "#ffffff",
		};
		const res = await applyEdits(
			bytes,
			[
				{
					type: "text",
					page: 0,
					x: rect.x,
					y: rect.y,
					text: "New",
					font: "helvetica",
					fontSize: 14,
					color: "#000",
					lineHeight: 1.2,
					erase: {
						rects: [rect],
						background: rect.background,
					},
				},
			],
			[],
		);
		expect(res.replaced).toBe(0);
		expect(res.covered).toBe(1);
	});
	it("rejects characters the replacement font cannot write before touching the file", async () => {
		const { doc, font, w } = await hexToHelv();
		doc.addPage([300, 300]).drawText("Hello", {
			x: 20,
			y: 150,
			size: 14,
			font,
		});
		const bytes = await doc.save();
		const [item] = await items(bytes);
		await expect(
			applyEdits(bytes, [textOverlay(0, item, rectFor(item, "Hello", 0, 5, w), "こんにちは")], []),
		).rejects.toThrow(/can't be written/);
	});
	/** A page whose text uses a subset-embedded font (only the glyphs it drew are guaranteed to exist). */
	async function subsetFontPdf(text) {
		const doc = await PDFDocument.create();
		const page = doc.addPage([400, 400]);
		const file = doc.context.register(doc.context.flateStream(new Uint8Array([0, 1, 0, 0])));
		const descriptor = doc.context.obj({
			Type: "FontDescriptor",
			FontName: "ABCDEF+Fake",
			Flags: 32,
			FontBBox: [0, -200, 1e3, 800],
			ItalicAngle: 0,
			Ascent: 800,
			Descent: -200,
			CapHeight: 700,
			StemV: 80,
			FontFile2: file,
		});
		const font = doc.context.register(
			doc.context.obj({
				Type: "Font",
				Subtype: "TrueType",
				BaseFont: "ABCDEF+Fake",
				FirstChar: 32,
				LastChar: 126,
				Widths: Array.from({ length: 95 }, () => 500),
				Encoding: "WinAnsiEncoding",
				FontDescriptor: descriptor,
			}),
		);
		page.node.set(PDFName.of("Resources"), doc.context.obj({ Font: { F1: font } }));
		page.node.set(
			PDFName.of("Contents"),
			doc.context.register(doc.context.flateStream(`BT /F1 12 Tf 50 300 Td (${text}) Tj ET`)),
		);
		return doc.save();
	}
	const fullRect = (it) => ({
		x: it.x - 1,
		y: it.baseline - it.size,
		width: it.width + 2,
		height: it.size * 1.3,
	});
	it("reports which characters an embedded subset font can draw", async () => {
		const a = await analyzePage(await subsetFontPdf("Hello World"), 0);
		expect(a.fonts).toHaveLength(1);
		expect(a.fonts[0].res).toBe("F1");
		expect(a.fonts[0].name).toBe("Fake");
		expect(Object.keys(a.fonts[0].chars).sort().join("")).toBe(" HWdelor");
		expect(a.fonts[0].chars.H).toBeCloseTo(0.5);
		expect(a.glyphs.length / 3).toBe(11);
	});
	it("keeps the original font when it has every letter typed", async () => {
		const bytes = await subsetFontPdf("Hello World");
		const [item] = await items(bytes);
		const base = {
			type: "text",
			page: 0,
			x: item.x,
			y: item.baseline - 12,
			font: "helvetica",
			fontSize: 12,
			color: "#000000",
			lineHeight: 1.2,
			erase: {
				rects: [fullRect(item)],
				background: "#ffffff",
			},
			pageFont: "F1",
		};
		// baseline must land where the original was
		base.y = item.baseline - ((1.2 - (0.905 + 0.212)) / 2 + 0.905) * 12;
		const kept = await applyEdits(
			bytes,
			[
				{
					...base,
					text: "Hello Herder",
				},
			],
			[],
		);
		expect(kept.originalFont).toBe(1);
		expect(kept.fontFallbacks).toBe(0);
		const after = await items(kept.bytes);
		expect(after.map((i) => i.str).join("")).toContain("Hello Herder");
		expect(after[0].baseline).toBeCloseTo(item.baseline, 1);
		expect(after[0].x).toBeCloseTo(item.x, 1);
		// No new font was added: the text is written with /F1.
		expect(rawContent(kept.bytes)).not.toMatch(/Helvetica/);
		// "p" was never drawn in the subset, so it may not exist: fall back to a standard font.
		const fallback = await applyEdits(
			bytes,
			[
				{
					...base,
					text: "Help",
				},
			],
			[],
		);
		expect(fallback.originalFont).toBe(0);
		expect(fallback.fontFallbacks).toBe(1);
		expect(await allText(fallback.bytes)).toContain("Help");
		expect(rawContent(fallback.bytes)).toMatch(/Helvetica/);
	});
	it("reuses a standard font that the viewer supplies for any Latin character", async () => {
		const doc = await PDFDocument.create();
		const times = await doc.embedFont(StandardFonts.TimesRoman);
		doc.addPage([400, 400]).drawText("Invoice 2023", {
			x: 40,
			y: 300,
			size: 14,
			font: times,
		});
		const bytes = await doc.save();
		const a = await analyzePage(bytes, 0);
		expect(a.fonts).toHaveLength(1);
		expect(a.fonts[0].chars).toHaveProperty("Z");
		const [item] = await items(bytes);
		const res = await applyEdits(
			bytes,
			[
				{
					type: "text",
					page: 0,
					x: item.x,
					y: item.baseline - 14,
					text: "Zebra 2024",
					font: "times",
					fontSize: 14,
					color: "#000000",
					lineHeight: 1.2,
					erase: {
						rects: [fullRect(item)],
						background: "#ffffff",
					},
					pageFont: a.fonts[0].res,
				},
			],
			[],
		);
		expect(res.originalFont).toBe(1);
		expect(await allText(res.bytes)).toBe("Zebra 2024");
		const loaded = await PDFDocument.load(res.bytes);
		const fonts = loaded.getPage(0).node.Resources().lookup(PDFName.of("Font"));
		expect(fonts.keys()).toHaveLength(1);
	});
	it("writes several lines (a re-wrapped paragraph) and erases every original line", async () => {
		const { doc, font } = await hexToHelv();
		const page = doc.addPage([400, 400]);
		page.drawText("First line of a paragraph", {
			x: 40,
			y: 300,
			size: 12,
			font,
		});
		page.drawText("second line of the paragraph", {
			x: 40,
			y: 285,
			size: 12,
			font,
		});
		page.drawText("Unrelated footer", {
			x: 40,
			y: 100,
			size: 12,
			font,
		});
		const bytes = await doc.save();
		const its = await items(bytes);
		const para = its.filter((i) => !i.str.startsWith("Unrelated"));
		const a = await analyzePage(bytes, 0);
		const res = await applyEdits(
			bytes,
			[
				{
					type: "text",
					page: 0,
					x: 40,
					y: para[0].baseline - 12,
					text: "A shorter\nrewritten\nparagraph",
					font: "helvetica",
					fontSize: 12,
					color: "#000000",
					lineHeight: 1.25,
					erase: {
						rects: para.map(fullRect),
						background: "#ffffff",
					},
					pageFont: a.fonts[0].res,
				},
			],
			[],
		);
		expect(res.replaced).toBe(1);
		expect(res.originalFont).toBe(1);
		const after = await items(res.bytes);
		expect(after.map((i) => i.str)).toEqual(
			expect.arrayContaining(["A shorter", "rewritten", "paragraph", "Unrelated footer"]),
		);
		expect(after.some((i) => /First|second/.test(i.str))).toBe(false);
		const lines = after.filter((i) => i.str !== "Unrelated footer").sort((p, q) => p.baseline - q.baseline);
		expect(lines[1].baseline - lines[0].baseline).toBeCloseTo(15, 1);
	});
	it("continues text onto a new page, still in the page's own font", async () => {
		const { doc, font } = await hexToHelv();
		const page = doc.addPage([400, 400]);
		page.drawText("Line that flows over", {
			x: 40,
			y: 300,
			size: 12,
			font,
		});
		const bytes = await doc.save();
		const [item] = await items(bytes);
		const a = await analyzePage(bytes, 0);
		const common = {
			type: "text",
			x: 40,
			font: "helvetica",
			fontSize: 12,
			color: "#000000",
			lineHeight: 1.2,
			pageFont: a.fonts[0].res,
			fontPage: 0,
		};
		const res = await applyEdits(
			bytes,
			[
				// The page it came from keeps only the erasure…
				{
					...common,
					page: 0,
					y: item.baseline - 12,
					text: "",
					erase: { rects: [fullRect(item)], background: "#ffffff" },
				},
				// …and the line goes onto page 2, which doesn't exist yet.
				{ ...common, page: 1, y: 60, text: "Line that flows over" },
			],
			[],
		);
		const loaded = await PDFDocument.load(res.bytes);
		expect(loaded.getPageCount()).toBe(2);
		expect(loaded.getPage(1).getSize()).toEqual({ width: 400, height: 400 });
		expect(res.originalFont).toBe(1);
		expect(await allText(res.bytes, 1)).toBe("");
		expect(await allText(res.bytes, 2)).toBe("Line that flows over");
	});
	it("removes letters drawn as shapes (OCR edits) but keeps the box around them", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 300]);
		// A yellow box with three "letters" drawn as filled paths inside it, and one outside.
		const content = [
			"q 1 1 0 rg 20 180 200 40 re f Q",
			"q 0 0 0 rg 30 190 m 38 190 l 38 205 l 30 205 l h f Q",
			"q 0 0 0 rg 42 190 m 50 190 l 50 205 l 42 205 l h f Q",
			"q 0 0 0 rg 54 190 m 62 190 l 62 205 l 54 205 l h f Q",
			"q 0 0 0 rg 30 100 m 38 100 l 38 115 l 30 115 l h f Q",
			"q 0 0 0 RG 1 w 20 150 m 280 150 l S Q",
		].join("\n");
		page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(content)));
		const bytes = await doc.save();
		// Display space: y down from the top (page height 300) → letters span y 95..110.
		const rect = {
			x: 28,
			y: 92,
			width: 37,
			height: 20,
		};
		const res = await applyEdits(
			bytes,
			[
				{
					type: "text",
					page: 0,
					x: 30,
					y: 92,
					text: "New",
					font: "helvetica",
					fontSize: 14,
					color: "#000000",
					lineHeight: 1.2,
					erase: {
						rects: [rect],
						background: "#ffff00",
						shapes: true,
					},
				},
			],
			[],
		);
		expect(res.replaced).toBe(1);
		expect(res.covered).toBe(0);
		const raw = rawContent(res.bytes);
		expect(raw).toContain("20 180 200 40 re");
		expect(raw).toContain("30 100 m");
		expect(raw).toContain("280 150 l");
		expect(raw).not.toMatch(/(30|42|54) 190 m/);
		expect(await allText(res.bytes)).toBe("New");
		// Without the OCR flag, shapes are never removed: nothing found → covered instead.
		const plain = await applyEdits(
			bytes,
			[
				{
					type: "text",
					page: 0,
					x: 30,
					y: 92,
					text: "New",
					font: "helvetica",
					fontSize: 14,
					color: "#000000",
					lineHeight: 1.2,
					erase: {
						rects: [rect],
						background: "#ffff00",
					},
				},
			],
			[],
		);
		expect(plain.replaced).toBe(0);
		expect(plain.covered).toBe(1);
		expect(rawContent(plain.bytes)).toMatch(/30 190 m/);
	});
});
