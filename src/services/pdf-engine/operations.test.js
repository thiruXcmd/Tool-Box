import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName, StandardFonts, degrees } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {
	addWatermark,
	applyOverlays,
	applyPagePlan,
	compressLossless,
	expandTemplate,
	imagesToPdf,
	mergePdfs,
	protectPdf,
	readPdfInfo,
	removeMetadata,
	resizePages,
	splitPdf,
	stampText,
	unlockPdf,
	writeMetadata,
	PdfEngineError,
} from "./operations";
import { displayToPdf, makeGeometry, PAPER_SIZES } from "./geometry";
/* ───────────── helpers ───────────── */
/** A PDF whose pages say "<label> page N" so order can be verified by text. */
async function samplePdf(label, pages, opts = {}) {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let i = 1; i <= pages; i++) {
		const page = doc.addPage(opts.size ?? [595, 842]);
		page.drawText(`${label} page ${i}`, {
			x: 50,
			y: 780,
			size: 18,
			font,
		});
		if (opts.rotate) page.setRotation(degrees(opts.rotate));
	}
	doc.setTitle(`${label} title`);
	doc.setAuthor("Test Author");
	return doc.save();
}
const openTasks = new WeakMap();
async function open(bytes, password) {
	const task = pdfjs.getDocument({
		data: bytes.slice(),
		password,
		verbosity: 0,
	});
	const doc = await task.promise;
	openTasks.set(doc, task);
	return doc;
}
const close = (doc) => openTasks.get(doc)?.destroy();
async function pageTexts(bytes, password) {
	const doc = await open(bytes, password);
	const out = [];
	for (let n = 1; n <= doc.numPages; n++) {
		const tc = await (await doc.getPage(n)).getTextContent();
		out.push(
			tc.items
				.map((i) => ("str" in i ? i.str : ""))
				.join(" ")
				.replace(/\s+/g, " ")
				.trim(),
		);
	}
	await close(doc);
	return out;
}
/** Display-space position of the first text item matching `needle` (pdf.js viewport, scale 1). */
async function textPosition(bytes, pageNo, needle) {
	const doc = await open(bytes);
	const page = await doc.getPage(pageNo);
	const vp = page.getViewport({ scale: 1 });
	const tc = await page.getTextContent();
	const item = tc.items.find((i) => "str" in i && i.str.includes(needle));
	if (!item) throw new Error(`"${needle}" not found`);
	const [x, y] = vp.convertToViewportPoint(item.transform[4], item.transform[5]);
	await close(doc);
	return {
		x,
		y,
		width: vp.width,
		height: vp.height,
	};
}
function tinyPng(w = 4, h = 3) {
	const crcTable = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const crc = (buf) => {
		let c = 0xffffffff;
		for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
		return (c ^ 0xffffffff) >>> 0;
	};
	const chunk = (type, data) => {
		const out = new Uint8Array(12 + data.length);
		const dv = new DataView(out.buffer);
		dv.setUint32(0, data.length);
		out.set(new TextEncoder().encode(type), 4);
		out.set(data, 8);
		dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
		return out;
	};
	const ihdr = new Uint8Array(13);
	const dv = new DataView(ihdr.buffer);
	dv.setUint32(0, w);
	dv.setUint32(4, h);
	ihdr.set([8, 2, 0, 0, 0], 8);
	const raw = new Uint8Array(h * (1 + w * 3));
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([255, x * 60, y * 80], y * (1 + w * 3) + 1 + x * 3);
	const parts = [
		new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", ihdr),
		chunk("IDAT", new Uint8Array(deflateSync(raw))),
		chunk("IEND", new Uint8Array()),
	];
	const total = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
	let o = 0;
	for (const p of parts) {
		total.set(p, o);
		o += p.length;
	}
	return total;
}
// 1×1 white baseline JPEG.
const TINY_JPEG = Uint8Array.from(
	atob(
		"/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=",
	),
	(c) => c.charCodeAt(0),
);
/* ───────────── geometry ───────────── */
describe("geometry", () => {
	it("maps display corners to the right PDF corners for every rotation", () => {
		const box = {
			x: 0,
			y: 0,
			width: 600,
			height: 800,
		};
		// Display top-left must map to: R0 top-left, R90 bottom-left, R180 bottom-right, R270 top-right.
		expect(displayToPdf(makeGeometry(box, 0), 0, 0)).toEqual({
			x: 0,
			y: 800,
		});
		expect(displayToPdf(makeGeometry(box, 90), 0, 0)).toEqual({
			x: 0,
			y: 0,
		});
		expect(displayToPdf(makeGeometry(box, 180), 0, 0)).toEqual({
			x: 600,
			y: 0,
		});
		expect(displayToPdf(makeGeometry(box, 270), 0, 0)).toEqual({
			x: 600,
			y: 800,
		});
		expect(makeGeometry(box, 90).displayWidth).toBe(800);
		expect(makeGeometry(box, -90).rotation).toBe(270);
	});
});
/* ───────────── page management ───────────── */
describe("merge / split", () => {
	it("merges documents in order", async () => {
		const out = await mergePdfs([await samplePdf("A", 2), await samplePdf("B", 3)]);
		expect(await pageTexts(out)).toEqual(["A page 1", "A page 2", "B page 1", "B page 2", "B page 3"]);
	});
	it("refuses to merge a single file", async () => {
		await expect(mergePdfs([await samplePdf("A", 1)])).rejects.toBeInstanceOf(PdfEngineError);
	});
	it("splits into the requested groups", async () => {
		const outs = await splitPdf(await samplePdf("S", 5), [[0, 1], [4], [2, 3]]);
		expect(outs).toHaveLength(3);
		expect(await pageTexts(outs[0])).toEqual(["S page 1", "S page 2"]);
		expect(await pageTexts(outs[1])).toEqual(["S page 5"]);
		expect(await pageTexts(outs[2])).toEqual(["S page 3", "S page 4"]);
	});
	it("reports encrypted input clearly", async () => {
		const locked = await protectPdf(await samplePdf("L", 1), {
			userPassword: "pw",
			ownerPassword: "",
			permissions: {
				printing: true,
				copying: true,
				modifying: true,
				annotating: true,
				fillingForms: true,
				contentAccessibility: true,
				documentAssembly: true,
			},
		});
		await expect(splitPdf(locked, [[0]])).rejects.toMatchObject({ code: "ENCRYPTED" });
	});
	it("rejects garbage", async () => {
		await expect(
			mergePdfs([new TextEncoder().encode("not a pdf"), new TextEncoder().encode("%PDF-1.7 junk")]),
		).rejects.toMatchObject({ code: "INVALID" });
	});
});
describe("applyPagePlan", () => {
	it("reorders, rotates, duplicates, deletes and inserts blank pages", async () => {
		const src = await samplePdf("P", 3);
		const out = await applyPagePlan(src, [
			{
				source: 2,
				rotate: 90,
			},
			{
				source: 0,
				rotate: 0,
			},
			{
				source: null,
				rotate: 0,
				size: [300, 400],
			},
			{
				source: 0,
				rotate: 180,
			},
		]);
		expect(await pageTexts(out)).toEqual(["P page 3", "P page 1", "", "P page 1"]);
		const doc = await PDFDocument.load(out);
		expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([90, 0, 0, 180]);
		expect(doc.getPage(2).getSize()).toEqual({
			width: 300,
			height: 400,
		});
		expect(doc.getTitle()).toBe("P title");
	});
	it("adds rotation to existing rotation", async () => {
		const out = await applyPagePlan(await samplePdf("R", 1, { rotate: 90 }), [
			{
				source: 0,
				rotate: 270,
			},
		]);
		expect((await PDFDocument.load(out)).getPage(0).getRotation().angle).toBe(0);
	});
	it("refuses an empty result", async () => {
		await expect(applyPagePlan(await samplePdf("E", 2), [])).rejects.toMatchObject({ code: "INPUT" });
	});
});
/* ───────────── compression ───────────── */
describe("compressLossless", () => {
	it("shrinks a PDF with uncompressed streams and orphaned objects, keeping its text", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const page = doc.addPage();
		page.drawText("Compressible text", {
			x: 50,
			y: 700,
			size: 12,
			font,
		});
		// An uncompressed, highly repetitive content stream, as some generators produce.
		const ops = Array.from({ length: 2e3 }, (_, i) => `${i % 50} ${i % 70} m ${(i % 50) + 5} ${(i % 70) + 5} l S`).join(
			"\n",
		);
		const raw = doc.context.stream(ops);
		const ref = doc.context.register(raw);
		page.node.addContentStream(ref);
		// An orphan object nobody references.
		doc.context.register(doc.context.stream("x".repeat(2e4)));
		const bytes = await doc.save({ useObjectStreams: false });
		const out = await compressLossless(bytes, { removeMetadata: true });
		expect(out.length).toBeLessThan(bytes.length * 0.5);
		expect(await pageTexts(out)).toEqual(["Compressible text"]);
	});
});
/* ───────────── stamping ───────────── */
describe("watermark & text stamps", () => {
	it("adds a centred watermark to every page", async () => {
		const out = await addWatermark(await samplePdf("W", 2), {
			text: "CONFIDENTIAL",
			font: "helvetica-bold",
			fontSize: 48,
			color: "#ff0000",
			opacity: 0.3,
			angle: 45,
			layout: "center",
		});
		const texts = await pageTexts(out);
		expect(texts.every((t) => t.includes("CONFIDENTIAL"))).toBe(true);
	});
	it("tiles a watermark and respects page selection", async () => {
		const out = await addWatermark(await samplePdf("W", 3), {
			text: "DRAFT",
			font: "helvetica",
			fontSize: 24,
			color: "#000000",
			opacity: 0.2,
			angle: 30,
			layout: "tile",
			pages: [1],
		});
		const texts = await pageTexts(out);
		expect(texts[0]).not.toContain("DRAFT");
		expect(texts[1].match(/DRAFT/g).length).toBeGreaterThan(5);
		expect(texts[2]).not.toContain("DRAFT");
	});
	it("gives a helpful error for characters the standard fonts cannot encode", async () => {
		await expect(
			addWatermark(await samplePdf("W", 1), {
				text: "ரகசியம்",
				font: "helvetica",
				fontSize: 24,
				color: "#000000",
				opacity: 1,
				angle: 0,
				layout: "center",
			}),
		).rejects.toMatchObject({ code: "FONT" });
	});
	it("numbers pages with templates", async () => {
		const out = await stampText(await samplePdf("N", 3), {
			items: [
				{
					position: "bottom-center",
					template: "Page {page} of {total}",
				},
			],
			font: "helvetica",
			fontSize: 10,
			color: "#333333",
			margin: 20,
			startNumber: 1,
		});
		const texts = await pageTexts(out);
		expect(texts[0]).toContain("Page 1 of 3");
		expect(texts[2]).toContain("Page 3 of 3");
		const pos = await textPosition(out, 1, "Page 1 of 3");
		expect(pos.y).toBeCloseTo(842 - 20, 0);
		expect(Math.abs(pos.x + 0 - (595 / 2 - 30))).toBeLessThan(15);
	});
	it("places headers upright and in the right corner on rotated pages", async () => {
		const out = await stampText(await samplePdf("Rot", 1, { rotate: 90 }), {
			items: [
				{
					position: "top-left",
					template: "HEADER",
				},
			],
			font: "helvetica",
			fontSize: 12,
			color: "#000000",
			margin: 30,
			startNumber: 1,
		});
		const pos = await textPosition(out, 1, "HEADER");
		// Rotated page displays 842 wide × 595 tall; header must be near the visual top-left.
		expect(pos.width).toBeCloseTo(842, 0);
		expect(pos.x).toBeCloseTo(30, 0);
		expect(pos.y).toBeGreaterThan(30);
		expect(pos.y).toBeLessThan(50);
	});
	it("expands template tokens", () => {
		expect(
			expandTemplate("{filename} – {page}/{total} – {date}", {
				page: 2,
				total: 9,
				date: "today",
				filename: "report",
			}),
		).toBe("report – 2/9 – today");
	});
});
/* ───────────── editor overlays ───────────── */
describe("applyOverlays", () => {
	it("draws text, shapes, highlight, ink, stamp and images", async () => {
		const out = await applyOverlays(
			await samplePdf("O", 2),
			[
				{
					type: "text",
					page: 0,
					x: 100,
					y: 200,
					text: "Hello\nWorld",
					font: "times-bold",
					fontSize: 20,
					color: "#112233",
					lineHeight: 1.2,
				},
				{
					type: "rect",
					page: 0,
					x: 50,
					y: 50,
					width: 100,
					height: 40,
					stroke: "#ff0000",
					fill: null,
					strokeWidth: 2,
				},
				{
					type: "ellipse",
					page: 0,
					x: 200,
					y: 50,
					width: 80,
					height: 40,
					stroke: null,
					fill: "#00ff00",
					strokeWidth: 0,
				},
				{
					type: "highlight",
					page: 1,
					x: 40,
					y: 50,
					width: 200,
					height: 20,
					stroke: null,
					fill: "#ffff00",
					strokeWidth: 0,
					opacity: 0.4,
				},
				{
					type: "ink",
					page: 1,
					points: [
						[10, 10],
						[50, 60],
						[90, 20],
					],
					color: "#0000ff",
					strokeWidth: 3,
				},
				{
					type: "stamp",
					page: 1,
					x: 300,
					y: 300,
					width: 160,
					height: 50,
					text: "approved",
					color: "#16a34a",
				},
				{
					type: "image",
					page: 0,
					x: 300,
					y: 400,
					width: 40,
					height: 30,
					imageId: "png",
				},
				{
					type: "image",
					page: 1,
					x: 300,
					y: 400,
					width: 40,
					height: 40,
					imageId: "jpg",
				},
			],
			[
				{
					id: "png",
					bytes: tinyPng(),
					kind: "png",
				},
				{
					id: "jpg",
					bytes: TINY_JPEG,
					kind: "jpg",
				},
			],
		);
		const texts = await pageTexts(out);
		expect(texts[0]).toContain("Hello");
		expect(texts[0]).toContain("World");
		expect(texts[1]).toContain("APPROVED");
		// Text baseline lands where the editor shows it.
		const pos = await textPosition(out, 1, "Hello");
		expect(pos.x).toBeCloseTo(100, 0);
		expect(pos.y).toBeGreaterThan(200 + 12);
		expect(pos.y).toBeLessThan(200 + 24);
	});
	it("keeps overlay text upright at the displayed position on a 90° page", async () => {
		const out = await applyOverlays(
			await samplePdf("R", 1, { rotate: 90 }),
			[
				{
					type: "text",
					page: 0,
					x: 120,
					y: 80,
					text: "Rotated",
					font: "helvetica",
					fontSize: 14,
					color: "#000000",
					lineHeight: 1.2,
				},
			],
			[],
		);
		const pos = await textPosition(out, 1, "Rotated");
		expect(pos.x).toBeCloseTo(120, 0);
		expect(pos.y).toBeGreaterThan(80);
		expect(pos.y).toBeLessThan(80 + 18);
	});
});
/* ───────────── images → PDF ───────────── */
describe("imagesToPdf", () => {
	it("creates one page per image with the chosen paper", async () => {
		const out = await imagesToPdf(
			[
				{
					bytes: tinyPng(400, 300),
					kind: "png",
				},
				{
					bytes: TINY_JPEG,
					kind: "jpg",
				},
			],
			{
				paper: [...PAPER_SIZES.A4],
				orientation: "auto",
				margin: 18,
			},
		);
		const doc = await PDFDocument.load(out);
		expect(doc.getPageCount()).toBe(2);
		const s0 = doc.getPage(0).getSize();
		expect(s0.width).toBeCloseTo(841.89, 1);
		const s1 = doc.getPage(1).getSize();
		expect(s1.height).toBeCloseTo(841.89, 1);
	});
	it("uses the image size when fitting", async () => {
		const out = await imagesToPdf(
			[
				{
					bytes: tinyPng(200, 100),
					kind: "png",
				},
			],
			{
				paper: "fit",
				orientation: "auto",
				margin: 0,
			},
		);
		expect((await PDFDocument.load(out)).getPage(0).getSize()).toEqual({
			width: 150,
			height: 75,
		});
	});
});
/* ───────────── resize ───────────── */
describe("resizePages", () => {
	it("fits pages onto A4 and bakes in rotation", async () => {
		const out = await resizePages(
			await samplePdf("Z", 2, {
				size: [612, 792],
				rotate: 90,
			}),
			{
				paper: [...PAPER_SIZES.A4],
				orientation: "auto",
				margin: 0,
			},
		);
		const doc = await PDFDocument.load(out);
		const page = doc.getPage(0);
		expect(page.getRotation().angle).toBe(0);
		// Source displays landscape (792 × 612), so the A4 page is landscape too.
		expect(page.getSize().width).toBeCloseTo(841.89, 1);
		expect(await pageTexts(out)).toEqual(["Z page 1", "Z page 2"]);
	});
});
/* ───────────── security ───────────── */
describe("protect / unlock", () => {
	const perms = {
		printing: true,
		copying: false,
		modifying: false,
		annotating: true,
		fillingForms: true,
		contentAccessibility: true,
		documentAssembly: false,
	};
	it("encrypts so that pdf.js needs the password, then unlocks with it", async () => {
		const locked = await protectPdf(await samplePdf("S", 1), {
			userPassword: "open-sesame",
			ownerPassword: "owner!",
			permissions: perms,
		});
		await expect(open(locked)).rejects.toMatchObject({ name: "PasswordException" });
		expect(await pageTexts(locked, "open-sesame")).toEqual(["S page 1"]);
		await expect(unlockPdf(locked, "wrong")).rejects.toMatchObject({ code: "BAD_PASSWORD" });
		const unlocked = await unlockPdf(locked, "open-sesame");
		expect(await pageTexts(unlocked)).toEqual(["S page 1"]);
		expect((await readPdfInfo(unlocked)).encrypted).toBe(false);
	});
	it('refuses to "unlock" an unprotected file', async () => {
		await expect(unlockPdf(await samplePdf("U", 1), "x")).rejects.toMatchObject({ code: "NOT_ENCRYPTED" });
	});
	it("readPdfInfo reports encryption without throwing", async () => {
		const locked = await protectPdf(await samplePdf("I", 1), {
			userPassword: "a",
			ownerPassword: "b",
			permissions: perms,
		});
		expect(await readPdfInfo(locked)).toMatchObject({ encrypted: true });
	});
});
/* ───────────── metadata ───────────── */
describe("metadata", () => {
	it("reads, writes and removes document properties", async () => {
		const src = await samplePdf("M", 2);
		const info = await readPdfInfo(src);
		expect(info).toMatchObject({
			title: "M title",
			author: "Test Author",
			pageCount: 2,
			encrypted: false,
		});
		expect(info.pageSizes[0]).toEqual({
			width: 595,
			height: 842,
			rotation: 0,
		});
		const edited = await writeMetadata(src, {
			title: "New",
			author: "",
			subject: "Sub",
			keywords: "a, b",
			creator: "Me",
			producer: "Prod",
		});
		const after = await readPdfInfo(edited);
		expect(after).toMatchObject({
			title: "New",
			subject: "Sub",
			creator: "Me",
			producer: "Prod",
		});
		expect(after.author).toBeUndefined();
		const clean = await removeMetadata(edited);
		const cleanInfo = await readPdfInfo(clean);
		expect([
			cleanInfo.title,
			cleanInfo.author,
			cleanInfo.subject,
			cleanInfo.creator,
			cleanInfo.producer,
			cleanInfo.creationDate,
		]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
		expect(cleanInfo.hasXmp).toBe(false);
		const doc = await PDFDocument.load(clean);
		expect(doc.catalog.has(PDFName.of("Metadata"))).toBe(false);
		expect(await pageTexts(clean)).toEqual(["M page 1", "M page 2"]);
	});
});
