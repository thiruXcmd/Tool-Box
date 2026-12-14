/**
 * Generates real sample files for the end-to-end tests (no binary fixtures in git).
 */
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts, degrees, rgb } from "@cantoo/pdf-lib";
export const FIXTURE_DIR = join(process.cwd(), "tests", ".fixtures");
async function makePdf(label, pages, rotateLast = false) {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const bold = await doc.embedFont(StandardFonts.HelveticaBold);
	for (let i = 1; i <= pages; i++) {
		const page = doc.addPage([595.28, 841.89]);
		page.drawRectangle({
			x: 40,
			y: 760,
			width: 515,
			height: 50,
			color: rgb(0.93, 0.95, 1),
		});
		page.drawText(`${label} — page ${i}`, {
			x: 56,
			y: 778,
			size: 20,
			font: bold,
			color: rgb(0.2, 0.2, 0.5),
		});
		const body = `This is sample text on page ${i} of the ${label} document. The quick brown fox jumps over the lazy dog.`;
		for (let line = 0; line < 20; line++)
			page.drawText(body, {
				x: 56,
				y: 720 - line * 22,
				size: 10,
				font,
			});
		if (rotateLast && i === pages) page.setRotation(degrees(90));
	}
	doc.setTitle(`${label} sample`);
	doc.setAuthor("MyDailyTools tests");
	doc.setCreator("Fixture generator");
	return doc.save();
}
function makePng(w, h) {
	const table = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const crc = (b) => {
		let c = 0xffffffff;
		for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8);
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
	new DataView(ihdr.buffer).setUint32(0, w);
	new DataView(ihdr.buffer).setUint32(4, h);
	ihdr.set([8, 2, 0, 0, 0], 8);
	const raw = new Uint8Array(h * (1 + w * 3));
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) raw.set([(x * 255) / w, (y * 255) / h, 180], y * (1 + w * 3) + 1 + x * 3);
	const parts = [
		Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", ihdr),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", new Uint8Array()),
	];
	const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}
export async function ensureFixtures() {
	mkdirSync(FIXTURE_DIR, { recursive: true });
	const files = {
		report: join(FIXTURE_DIR, "report.pdf"),
		appendix: join(FIXTURE_DIR, "appendix.pdf"),
		locked: join(FIXTURE_DIR, "locked.pdf"),
		photo: join(FIXTURE_DIR, "photo.png"),
		fake: join(FIXTURE_DIR, "not-really.pdf"),
	};
	if (!existsSync(files.report)) writeFileSync(files.report, await makePdf("Quarterly report", 4, true));
	if (!existsSync(files.appendix)) writeFileSync(files.appendix, await makePdf("Appendix", 2));
	if (!existsSync(files.locked)) {
		const doc = await PDFDocument.load(await makePdf("Secret", 1));
		doc.encrypt({
			userPassword: "letmein",
			ownerPassword: "owner-pass",
		});
		writeFileSync(files.locked, await doc.save());
	}
	if (!existsSync(files.photo)) writeFileSync(files.photo, makePng(640, 400));
	if (!existsSync(files.fake)) writeFileSync(files.fake, "MZ this is not a PDF at all");
	return files;
}
