import { describe, expect, it } from "vitest";
import { inflateSync } from "node:zlib";
import {
	centredAspectRect,
	clampRect,
	keepFormat,
	outputFileName,
	resolveFormat,
	rotatedSize,
	targetSize,
} from "./engine";
import { buildPalette, encodeIndexedPng, mapPixels, packScanlines, quantizeToPng } from "./quantize";
import { detectContainer, parseTiff, readMetadata, stripMetadata } from "./metadata";
import { dragRect } from "./ImageCropper";
import { formatColour, readableInk, toCmyk, toHex, toHsl } from "./ImageColorPicker";
import { bounds, moveShape } from "./ScreenshotEditor";

/* ───────────── engine ───────────── */

describe("targetSize", () => {
	it("scales by percentage", () =>
		expect(targetSize(1000, 500, { mode: "percent", percent: 50 })).toEqual({ width: 500, height: 250 }));
	it("keeps aspect from width or height", () => {
		expect(targetSize(1000, 500, { mode: "width", width: 300 })).toEqual({ width: 300, height: 150 });
		expect(targetSize(1000, 500, { mode: "height", height: 100 })).toEqual({ width: 200, height: 100 });
	});
	it("fits inside a box", () => {
		expect(targetSize(4000, 3000, { mode: "fit", width: 1920, height: 1080 })).toEqual({ width: 1440, height: 1080 });
		expect(targetSize(3000, 4000, { mode: "fit", width: 1920, height: 1920 })).toEqual({ width: 1440, height: 1920 });
	});
	it("stretches for exact, or keeps aspect when one side is empty", () => {
		expect(targetSize(1000, 500, { mode: "exact", width: 300, height: 300 })).toEqual({ width: 300, height: 300 });
		expect(targetSize(1000, 500, { mode: "exact", width: 300, height: 0 })).toEqual({ width: 300, height: 150 });
	});
	it("does not upscale when asked", () => {
		expect(targetSize(800, 600, { mode: "fit", width: 1920, height: 1920, noUpscale: true })).toEqual({
			width: 800,
			height: 600,
		});
		expect(targetSize(800, 600, { mode: "percent", percent: 200, noUpscale: true })).toEqual({
			width: 800,
			height: 600,
		});
	});
	it("never returns zero or absurd sizes", () => {
		expect(targetSize(10, 10, { mode: "percent", percent: 1 })).toEqual({ width: 1, height: 1 });
		expect(targetSize(10000, 10000, { mode: "percent", percent: 400 }).width).toBe(16384);
	});
});

describe("geometry helpers", () => {
	it("rotatedSize swaps on 90° and grows on 45°", () => {
		expect(rotatedSize(400, 200, 90)).toEqual({ width: 200, height: 400 });
		expect(rotatedSize(400, 200, -270)).toEqual({ width: 200, height: 400 });
		expect(rotatedSize(400, 200, 180)).toEqual({ width: 400, height: 200 });
		expect(rotatedSize(100, 100, 45).width).toBe(141);
	});
	it("clampRect keeps the crop inside the image", () => {
		expect(clampRect({ x: -5, y: 10, width: 500, height: 0 }, 200, 100)).toEqual({
			x: 0,
			y: 10,
			width: 200,
			height: 1,
		});
	});
	it("centredAspectRect finds the largest centred box", () => {
		expect(centredAspectRect(1600, 900, 1)).toEqual({ x: 350, y: 0, width: 900, height: 900 });
		expect(centredAspectRect(900, 1600, 16 / 9)).toEqual({ x: 0, y: 547, width: 900, height: 506 });
	});
	it("dragRect resizes, moves and respects aspect locks", () => {
		const start = { x: 100, y: 100, width: 200, height: 100 };
		expect(dragRect(start, "move", 1000, -1000, 500, 400, null)).toEqual({ x: 300, y: 0, width: 200, height: 100 });
		expect(dragRect(start, "se", 50, 10, 500, 400, null)).toEqual({ x: 100, y: 100, width: 250, height: 110 });
		const locked = dragRect(start, "se", 100, 0, 500, 400, 2);
		expect(locked.width / locked.height).toBeCloseTo(2);
		const capped = dragRect(start, "e", 1000, 0, 500, 400, 2);
		expect(capped.x + capped.width).toBeLessThanOrEqual(500);
		expect(capped.width / capped.height).toBeCloseTo(2);
	});
});

describe("formats and names", () => {
	it("keeps encodable formats, maps the rest to PNG", () => {
		expect(keepFormat("a.JPEG")).toBe("jpeg");
		expect(keepFormat("a.webp")).toBe("webp");
		expect(keepFormat("a.gif")).toBe("png");
		expect(keepFormat("a.avif")).toBe("png");
		expect(resolveFormat("same", "x.bmp")).toBe("bmp");
		expect(resolveFormat("webp", "x.png")).toBe("webp");
	});
	it("builds safe output names", () => {
		expect(outputFileName("holiday photo.JPG", "compressed", "jpeg")).toBe("holiday photo-compressed.jpg");
		expect(outputFileName("a:b?.png", "", "webp")).toBe("a_b_.webp");
	});
});

/* ───────────── PNG quantizer ───────────── */

function pngChunks(bytes) {
	const dv = new DataView(bytes.buffer, bytes.byteOffset);
	const out = {};
	let o = 8;
	while (o < bytes.length) {
		const len = dv.getUint32(o);
		const type = String.fromCharCode(...bytes.subarray(o + 4, o + 8));
		out[type] = (out[type] ?? []).concat([bytes.subarray(o + 8, o + 8 + len)]);
		o += 12 + len;
	}
	return out;
}

function gradient(w, h, alpha = false) {
	const d = new Uint8ClampedArray(w * h * 4);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 4;
			d.set([(x * 255) / w, (y * 255) / h, (x + y) % 256, alpha && x < 4 ? 0 : 255], i);
		}
	return d;
}

describe("quantizer", () => {
	it("keeps images with few colours exact", () => {
		const d = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0]);
		const p = buildPalette(d, 256);
		expect(p).toHaveLength(3);
		expect(p[0]).toEqual([0, 0, 0, 0]); // transparent first, so tRNS can be short
		expect(p).toContainEqual([255, 0, 0, 255]);
	});
	it("limits a gradient to the requested colours", () => {
		const d = gradient(64, 64, true);
		const p = buildPalette(d, 32);
		expect(p.length).toBeLessThanOrEqual(32);
		expect(p[0][3]).toBe(0);
		const idx = mapPixels(d, 64, 64, p, true);
		expect(Math.max(...idx)).toBeLessThan(p.length);
		expect(idx[0]).toBe(0); // transparent pixel maps to the transparent entry
	});
	it("packs scanlines at the smallest bit depth", () => {
		expect(packScanlines(new Uint8Array([1, 0, 1]), 3, 1, 2)).toMatchObject({ depth: 1 });
		const { raw } = packScanlines(new Uint8Array([1, 0, 1]), 3, 1, 2);
		expect([...raw]).toEqual([0, 0b10100000]);
		expect(packScanlines(new Uint8Array(4), 4, 1, 16).depth).toBe(4);
		expect(packScanlines(new Uint8Array(4), 4, 1, 17).depth).toBe(8);
	});
	it("writes a valid indexed PNG", async () => {
		const palette = [
			[0, 0, 0, 0],
			[255, 0, 0, 128],
			[0, 0, 255, 255],
		];
		const png = await encodeIndexedPng(new Uint8Array([0, 1, 2, 2]), 2, 2, palette);
		const c = pngChunks(png);
		expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
		expect(c.IHDR[0][8]).toBe(2); // bit depth
		expect(c.IHDR[0][9]).toBe(3); // indexed colour
		expect([...c.PLTE[0]]).toEqual([0, 0, 0, 255, 0, 0, 0, 0, 255]);
		expect([...c.tRNS[0]]).toEqual([0, 128]); // trailing opaque entries omitted
		expect([...inflateSync(Buffer.concat(c.IDAT))]).toEqual([0, 0b00010000, 0, 0b10100000]);
	});
	it("quantizes a photo-like image end to end", async () => {
		const png = await quantizeToPng(gradient(50, 40), 50, 40, { colours: 64 });
		const c = pngChunks(png);
		expect(c.PLTE[0].length / 3).toBeLessThanOrEqual(64);
		expect(inflateSync(Buffer.concat(c.IDAT)).length).toBe(40 * (1 + 50));
	});
});

/* ───────────── metadata ───────────── */

/** Big-endian TIFF with IFD0 {Make, Orientation, ExifIFD, GPS}, Exif {ISO}, GPS {lat, lon}. */
function makeTiff({ orientation = 6 } = {}) {
	const b = new Uint8Array(400);
	const dv = new DataView(b.buffer);
	dv.setUint16(0, 0x4d4d);
	dv.setUint16(2, 42);
	dv.setUint32(4, 8);
	let o = 8;
	const ifd = (entries, at) => {
		dv.setUint16(at, entries.length);
		entries.forEach((e, i) => {
			const p = at + 2 + i * 12;
			dv.setUint16(p, e[0]);
			dv.setUint16(p + 2, e[1]);
			dv.setUint32(p + 4, e[2]);
			if (e[1] === 3) dv.setUint16(p + 8, e[3]);
			else dv.setUint32(p + 8, e[3]);
		});
		dv.setUint32(at + 2 + entries.length * 12, 0);
		return at + 6 + entries.length * 12;
	};
	// Data area for strings and rationals.
	const make = 300;
	b.set(new TextEncoder().encode("TestCam\0"), make);
	const rat = (at, vals) =>
		vals.forEach(([n, d], i) => {
			dv.setUint32(at + i * 8, n);
			dv.setUint32(at + i * 8 + 4, d);
		});
	rat(320, [
		[51, 1],
		[30, 1],
		[0, 1],
	]);
	rat(344, [
		[0, 1],
		[7, 1],
		[3960, 100],
	]);
	b.set([78, 0], 370); // "N"
	b.set([87, 0], 372); // "W"
	const exifAt = 100,
		gpsAt = 150;
	ifd(
		[
			[0x010f, 2, 8, make],
			[0x0112, 3, 1, orientation],
			[0x8769, 4, 1, exifAt],
			[0x8825, 4, 1, gpsAt],
		],
		o,
	);
	ifd([[0x8827, 3, 1, 200]], exifAt);
	ifd(
		[
			[0x0001, 2, 2, 0x4e000000],
			[0x0002, 5, 3, 320],
			[0x0003, 2, 2, 0x57000000],
			[0x0004, 5, 3, 344],
		],
		gpsAt,
	);
	return b;
}

function seg(marker, body) {
	const s = new Uint8Array(4 + body.length);
	s[0] = 0xff;
	s[1] = marker;
	new DataView(s.buffer).setUint16(2, body.length + 2);
	s.set(body, 4);
	return s;
}
const cat = (...p) => {
	const out = new Uint8Array(p.reduce((s, x) => s + x.length, 0));
	let o = 0;
	for (const x of p) {
		out.set(x, o);
		o += x.length;
	}
	return out;
};
const ascii = (s) => new TextEncoder().encode(s);

function makeJpeg(orientation = 6) {
	return cat(
		Uint8Array.from([0xff, 0xd8]),
		seg(0xe0, cat(ascii("JFIF\0"), Uint8Array.from([1, 1, 0, 0, 1, 0, 1, 0, 0]))),
		seg(0xe1, cat(ascii("Exif\0\0"), makeTiff({ orientation }))),
		seg(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>")),
		seg(0xe2, cat(ascii("ICC_PROFILE\0"), Uint8Array.from([1, 1, 9, 9]))),
		seg(0xfe, ascii("secret comment")),
		seg(0xdb, new Uint8Array(65)),
		Uint8Array.from([0xff, 0xda, 0, 2, 1, 2, 3, 4, 0xff, 0xd9]),
	);
}

describe("metadata", () => {
	it("parses EXIF tags across IFD0, Exif and GPS directories", () => {
		const e = parseTiff(makeTiff());
		expect(e.find((x) => x.tag === 0x010f).value).toBe("TestCam");
		expect(e.find((x) => x.tag === 0x8827 && x.ifd === "exif").value).toBe(200);
		expect(e.find((x) => x.tag === 0x0002 && x.ifd === "gps").value).toEqual([51, 30, 0]);
	});
	it("reads a JPEG: camera, GPS, orientation and block kinds", () => {
		const m = readMetadata(makeJpeg());
		expect(m.container).toBe("jpeg");
		expect(m.gps.lat).toBeCloseTo(51.5);
		expect(m.gps.lon).toBeCloseTo(-(7 / 60 + 39.6 / 3600));
		expect(m.orientation).toBe(6);
		expect(m.found.sort()).toEqual(["comment", "exif", "icc", "xmp"]);
		const labels = m.rows.map((r) => r.label);
		expect(labels).toContain("Camera make");
		expect(labels).toContain("ISO");
		expect(labels).toContain("GPS position");
		expect(m.rows.find((r) => r.label === "Comment").value).toBe("secret comment");
	});
	it("strips a JPEG losslessly, keeping orientation and the colour profile", () => {
		const src = makeJpeg(6);
		const out = stripMetadata(src);
		const m = readMetadata(out);
		expect(m.gps).toBeNull();
		expect(m.orientation).toBe(6);
		expect(m.rows.map((r) => r.label)).toEqual(["Orientation"]);
		expect(m.found.sort()).toEqual(["exif", "icc"]);
		// Image data (from SOS to EOI) is byte-identical.
		const tail = (b) => [...b.subarray(b.lastIndexOf(0xda) - 1)];
		expect(tail(out)).toEqual(tail(src));
		expect(new TextDecoder("latin1").decode(out)).not.toContain("secret");
		expect(readMetadata(stripMetadata(src, { keepIcc: false })).found).toEqual(["exif"]);
	});
	it("adds no EXIF at all when the photo is already upright", () => {
		expect(readMetadata(stripMetadata(makeJpeg(1))).found).toEqual(["icc"]);
	});
	it("strips PNG text and eXIf chunks but keeps image chunks", async () => {
		const png = await encodeIndexedPng(new Uint8Array([0]), 1, 1, [[1, 2, 3, 255]]);
		const { pngChunk } = await import("./quantize");
		const iend = png.length - 12;
		const withMeta = cat(
			png.subarray(0, iend),
			pngChunk("tEXt", ascii("Author\0Jane")),
			pngChunk("eXIf", makeTiff()),
			png.subarray(iend),
		);
		const m = readMetadata(withMeta);
		expect(m.found.sort()).toEqual(["exif", "text"]);
		expect(m.rows.find((r) => r.label === "Author").value).toBe("Jane");
		const clean = stripMetadata(withMeta);
		expect([...clean]).toEqual([...png]);
	});
	it("strips WebP EXIF/XMP chunks and clears their VP8X flags", () => {
		const chunk = (type, body) => {
			const c = new Uint8Array(8 + body.length + (body.length & 1));
			c.set(ascii(type));
			new DataView(c.buffer).setUint32(4, body.length, true);
			c.set(body, 8);
			return c;
		};
		const vp8x = new Uint8Array(10);
		vp8x[0] = 0x08 | 0x04 | 0x10;
		const body = cat(
			ascii("WEBP"),
			chunk("VP8X", vp8x),
			chunk("VP8L", Uint8Array.from([0x2f, 0, 0, 0, 0])),
			chunk("EXIF", makeTiff()),
			chunk("XMP ", ascii("<x/>")),
		);
		const riff = cat(ascii("RIFF"), new Uint8Array(4), body);
		new DataView(riff.buffer).setUint32(4, body.length, true);
		expect(readMetadata(riff).found.sort()).toEqual(["exif", "xmp"]);
		const out = stripMetadata(riff);
		expect(readMetadata(out).found).toEqual([]);
		expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);
		expect(out[20]).toBe(0x10); // only the alpha flag remains
	});
	it("detects containers and refuses formats it cannot rewrite", () => {
		expect(detectContainer(ascii("GIF89a"))).toBe("gif");
		expect(() => stripMetadata(ascii("GIF89a......"))).toThrow(/JPG, PNG and WebP/);
	});
	it("survives malformed EXIF", () => {
		const bad = makeTiff();
		new DataView(bad.buffer).setUint32(4, 99999);
		expect(parseTiff(bad)).toEqual([]);
		expect(parseTiff(new Uint8Array(3))).toEqual([]);
	});
});

/* ───────────── colour & editor helpers ───────────── */

describe("colour conversions", () => {
	it("converts between models", () => {
		expect(toHex([37, 99, 235])).toBe("#2563EB");
		expect(toHsl([255, 0, 0])).toEqual([0, 100, 50]);
		expect(toHsl([128, 128, 128])).toEqual([0, 0, 50]);
		expect(toCmyk([0, 0, 0])).toEqual([0, 0, 0, 100]);
		expect(toCmyk([255, 0, 0])).toEqual([0, 100, 100, 0]);
		expect(formatColour([1, 2, 3], "rgb")).toBe("rgb(1, 2, 3)");
	});
	it("chooses readable text colours", () => {
		expect(readableInk([255, 255, 255])).toBe("#0b0b18");
		expect(readableInk([0, 0, 80])).toBe("#ffffff");
	});
});

describe("screenshot editor shapes", () => {
	it("normalises bounds and moves every shape type", () => {
		expect(bounds({ type: "rect", x: 50, y: 50, w: -20, h: -10 })).toEqual({ x: 30, y: 40, w: 20, h: 10 });
		expect(bounds({ type: "arrow", x1: 10, y1: 40, x2: 30, y2: 0 })).toEqual({ x: 10, y: 0, w: 20, h: 40 });
		expect(
			moveShape(
				{
					type: "pen",
					points: [
						[0, 0],
						[1, 1],
					],
				},
				5,
				5,
			).points,
		).toEqual([
			[5, 5],
			[6, 6],
		]);
		expect(moveShape({ type: "step", x: 1, y: 1, r: 4 }, 2, 3)).toMatchObject({ x: 3, y: 4 });
	});
});
