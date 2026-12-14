/**
 * Read and remove image metadata without re-encoding pixels.
 *
 * Reading: EXIF (camera, dates, GPS) from JPEG APP1, PNG eXIf and WebP EXIF;
 * PNG text chunks; and the presence of XMP, IPTC and ICC colour profiles.
 *
 * Removing is lossless: metadata segments/chunks are dropped and the image
 * data is copied byte for byte. The colour profile is kept by default because
 * removing it can shift colours. A JPEG's orientation is preserved by writing
 * a minimal EXIF block that holds only that tag.
 */
import { crc32 } from "./quantize";

/* ───────────── EXIF / TIFF ───────────── */

const TAGS = {
	0x010e: "Image description",
	0x010f: "Camera make",
	0x0110: "Camera model",
	0x0112: "Orientation",
	0x011a: "X resolution",
	0x011b: "Y resolution",
	0x0128: "Resolution unit",
	0x0131: "Software",
	0x0132: "Modified",
	0x013b: "Artist",
	0x8298: "Copyright",
	0x829a: "Exposure time",
	0x829d: "F-number",
	0x8822: "Exposure program",
	0x8827: "ISO",
	0x9000: "EXIF version",
	0x9003: "Taken",
	0x9004: "Digitised",
	0x9010: "Time zone",
	0x9201: "Shutter speed",
	0x9202: "Aperture",
	0x9204: "Exposure bias",
	0x9207: "Metering mode",
	0x9209: "Flash",
	0x920a: "Focal length",
	0x9286: "User comment",
	0xa002: "Pixel width",
	0xa003: "Pixel height",
	0xa402: "Exposure mode",
	0xa403: "White balance",
	0xa405: "Focal length (35 mm)",
	0xa406: "Scene type",
	0xa430: "Owner",
	0xa431: "Body serial number",
	0xa433: "Lens make",
	0xa434: "Lens model",
	0xa435: "Lens serial number",
	0x0001: "GPS latitude ref",
	0x0002: "GPS latitude",
	0x0003: "GPS longitude ref",
	0x0004: "GPS longitude",
	0x0005: "GPS altitude ref",
	0x0006: "GPS altitude",
	0x0007: "GPS time (UTC)",
	0x001d: "GPS date",
};
const GROUP_OF = (ifd) => (ifd === "gps" ? "Location" : ifd === "exif" ? "Camera" : "Image");
const SENSITIVE = new Set([0x013b, 0x8298, 0xa430, 0xa431, 0xa435, 0x9286, 0x010e]);
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

const valueLimit = (type, count) => Math.min(count, type === 2 || type === 7 ? 2048 : 16);

function readValue(dv, type, count, at, little) {
	const vals = [];
	for (let i = 0; i < valueLimit(type, count); i++) {
		const o = at + i * TYPE_SIZE[type];
		switch (type) {
			case 1:
			case 7:
				vals.push(dv.getUint8(o));
				break;
			case 2:
				vals.push(dv.getUint8(o));
				break;
			case 3:
				vals.push(dv.getUint16(o, little));
				break;
			case 4:
				vals.push(dv.getUint32(o, little));
				break;
			case 9:
				vals.push(dv.getInt32(o, little));
				break;
			case 5:
				vals.push(dv.getUint32(o, little) / (dv.getUint32(o + 4, little) || 1));
				break;
			case 10:
				vals.push(dv.getInt32(o, little) / (dv.getInt32(o + 4, little) || 1));
				break;
		}
	}
	if (type === 2)
		return String.fromCharCode(...vals)
			.replace(/\0+$/, "")
			.trim();
	if (type === 7) {
		const text = String.fromCharCode(...vals.filter((c) => c >= 32 && c < 127));
		return text.replace(/^(ASCII|UNICODE)\s*/, "").trim() || `${count} bytes`;
	}
	return vals.length === 1 ? vals[0] : vals;
}

/** Parse a TIFF structure (the body of an EXIF block). Returns raw tag entries. */
export function parseTiff(bytes) {
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (bytes.length < 8) return [];
	const order = dv.getUint16(0);
	if (order !== 0x4949 && order !== 0x4d4d) return [];
	const little = order === 0x4949;
	const entries = [];
	const seen = new Set();
	const walk = (offset, ifd) => {
		if (seen.has(offset) || offset + 2 > bytes.length) return;
		seen.add(offset);
		const n = dv.getUint16(offset, little);
		for (let i = 0; i < n; i++) {
			const e = offset + 2 + i * 12;
			if (e + 12 > bytes.length) return;
			const tag = dv.getUint16(e, little),
				type = dv.getUint16(e + 2, little),
				count = dv.getUint32(e + 4, little);
			if (!TYPE_SIZE[type]) continue;
			const size = TYPE_SIZE[type] * count;
			const at = size <= 4 ? e + 8 : dv.getUint32(e + 8, little);
			if (at + valueLimit(type, count) * TYPE_SIZE[type] > bytes.length) continue;
			if (ifd === "ifd0" && (tag === 0x8769 || tag === 0x8825)) {
				walk(dv.getUint32(e + 8, little), tag === 0x8769 ? "exif" : "gps");
				continue;
			}
			try {
				entries.push({ ifd, tag, value: readValue(dv, type, count, at, little) });
			} catch {
				/* a malformed entry is skipped, not fatal */
			}
		}
	};
	walk(dv.getUint32(4, little), "ifd0");
	return entries;
}

const ORIENTATION = [
	"",
	"Normal",
	"Mirrored",
	"Rotated 180°",
	"Flipped vertically",
	"Mirrored, rotated 90° left",
	"Rotated 90° right",
	"Mirrored, rotated 90° right",
	"Rotated 90° left",
];

function dms(v, ref) {
	if (!Array.isArray(v) || v.length < 3) return null;
	const deg = v[0] + v[1] / 60 + v[2] / 3600;
	return ref === "S" || ref === "W" ? -deg : deg;
}

function formatEntry(e) {
	const v = e.value;
	switch (e.tag) {
		case 0x0112:
			return ORIENTATION[v] || String(v);
		case 0x829a:
			return typeof v === "number" ? (v >= 1 ? `${v} s` : `1/${Math.round(1 / v)} s`) : String(v);
		case 0x829d:
			return `f/${Number(v).toFixed(1)}`;
		case 0x920a:
			return `${Number(v).toFixed(1)} mm`;
		case 0xa405:
			return `${v} mm`;
		case 0x9209:
			return v & 1 ? "Fired" : "Did not fire";
		case 0x0006:
			return `${Number(v).toFixed(1)} m`;
		case 0x0007:
			return Array.isArray(v) ? v.map((n) => String(Math.floor(n)).padStart(2, "0")).join(":") : String(v);
		case 0x9000:
			return Array.isArray(v) ? String.fromCharCode(...v) : String(v);
		default:
			if (Array.isArray(v)) return v.map((n) => (Number.isInteger(n) ? n : n.toFixed(2))).join(", ");
			if (typeof v === "number" && !Number.isInteger(v)) return v.toFixed(2);
			return String(v);
	}
}

/** Turn raw TIFF entries into display rows plus a decoded GPS position. */
export function describeExif(entries) {
	const rows = [];
	const by = (tag) => entries.find((e) => e.tag === tag && e.ifd === "gps")?.value;
	for (const e of entries) {
		// GPS tags reuse small numbers, so they only count inside the GPS directory.
		if (!TAGS[e.tag] || (e.ifd === "gps") !== e.tag < 0x0100) continue;
		if (e.ifd === "gps" && e.tag <= 0x0004) continue; // shown as one "GPS position" row
		rows.push({ group: GROUP_OF(e.ifd), label: TAGS[e.tag], value: formatEntry(e), sensitive: SENSITIVE.has(e.tag) });
	}
	const lat = dms(by(0x0002), by(0x0001)),
		lon = dms(by(0x0004), by(0x0003));
	const gps =
		lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0)
			? { lat, lon }
			: null;
	if (gps)
		rows.unshift({
			group: "Location",
			label: "GPS position",
			value: `${gps.lat.toFixed(6)}, ${gps.lon.toFixed(6)}`,
			sensitive: true,
		});
	const orientation = entries.find((e) => e.tag === 0x0112 && e.ifd === "ifd0")?.value ?? 1;
	return { rows, gps, orientation };
}

/* ───────────── container walkers ───────────── */

const ascii = (b, s, n) => String.fromCharCode(...b.subarray(s, s + n));

/** JPEG segments before the image data: [{ marker, start, end, body }] */
function jpegSegments(b) {
	if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error("This is not a valid JPEG file.");
	const segs = [];
	let o = 2;
	while (o + 4 <= b.length) {
		if (b[o] !== 0xff) throw new Error("This JPEG file is damaged.");
		const marker = b[o + 1];
		if (marker === 0xff) {
			o++;
			continue;
		}
		if (marker === 0xda || marker === 0xd9) {
			segs.push({ marker, start: o, end: b.length, tail: true });
			break;
		}
		if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
			o += 2;
			continue;
		}
		const len = (b[o + 2] << 8) | b[o + 3];
		const end = o + 2 + len;
		if (end > b.length) throw new Error("This JPEG file is truncated.");
		segs.push({ marker, start: o, end, body: b.subarray(o + 4, end) });
		o = end;
	}
	return segs;
}

function jpegKind(seg) {
	const { marker, body } = seg;
	if (marker === 0xe1 && body && ascii(body, 0, 4) === "Exif") return "exif";
	if (marker === 0xe1 && body && ascii(body, 0, 28).startsWith("http://ns.adobe.com/xap/1.0/")) return "xmp";
	if (marker === 0xe1 && body && ascii(body, 0, 35).includes("ns.adobe.com/xmp/extension")) return "xmp";
	if (marker === 0xe2 && body && ascii(body, 0, 11) === "ICC_PROFILE") return "icc";
	if (marker === 0xed) return "iptc";
	if (marker === 0xfe) return "comment";
	if (marker >= 0xe3 && marker <= 0xef && marker !== 0xee) return "app";
	return "keep";
}

function pngChunks(b) {
	const sig = [137, 80, 78, 71, 13, 10, 26, 10];
	if (!sig.every((v, i) => b[i] === v)) throw new Error("This is not a valid PNG file.");
	const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
	const chunks = [];
	let o = 8;
	while (o + 12 <= b.length) {
		const len = dv.getUint32(o);
		const type = ascii(b, o + 4, 4);
		const end = o + 12 + len;
		if (end > b.length) throw new Error("This PNG file is truncated.");
		chunks.push({ type, start: o, end, body: b.subarray(o + 8, o + 8 + len) });
		o = end;
		if (type === "IEND") break;
	}
	return chunks;
}

function webpChunks(b) {
	if (ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") throw new Error("This is not a valid WebP file.");
	const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
	const chunks = [];
	let o = 12;
	while (o + 8 <= b.length) {
		const type = ascii(b, o, 4);
		const len = dv.getUint32(o + 4, true);
		const end = Math.min(b.length, o + 8 + len + (len & 1));
		chunks.push({ type, start: o, end, body: b.subarray(o + 8, o + 8 + len) });
		o = end;
	}
	return chunks;
}

function pngText(c) {
	const b = c.body;
	const z = b.indexOf(0);
	if (z < 0) return null;
	const key = ascii(b, 0, z);
	if (c.type === "tEXt") return { key, value: new TextDecoder("latin1").decode(b.subarray(z + 1)) };
	if (c.type === "iTXt") {
		const compressed = b[z + 1];
		let p = z + 3;
		p = b.indexOf(0, p) + 1; // language
		p = b.indexOf(0, p) + 1; // translated keyword
		return { key, value: compressed ? "(compressed text)" : new TextDecoder().decode(b.subarray(p)) };
	}
	return { key, value: "(compressed text)" };
}

/* ───────────── public API ───────────── */

export function detectContainer(b) {
	if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
	if (b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71) return "png";
	if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
	if (ascii(b, 0, 3) === "GIF") return "gif";
	if (b[0] === 0x42 && b[1] === 0x4d) return "bmp";
	if (ascii(b, 4, 4) === "ftyp") return "avif";
	return "unknown";
}

/**
 * Inspect metadata. Returns { container, rows, gps, orientation, found, removable }
 * where `found` lists the metadata block kinds present (exif, xmp, iptc, icc,
 * comment, text, app) and `removable` says whether a lossless strip is possible.
 */
export function readMetadata(bytes) {
	const container = detectContainer(bytes);
	const found = new Set();
	let exif = null;
	const rows = [];
	if (container === "jpeg") {
		for (const s of jpegSegments(bytes)) {
			const k = jpegKind(s);
			if (k === "keep") continue;
			found.add(k);
			if (k === "exif" && !exif) exif = s.body.subarray(6);
			if (k === "comment")
				rows.push({ group: "Image", label: "Comment", value: new TextDecoder().decode(s.body), sensitive: true });
		}
	} else if (container === "png") {
		for (const c of pngChunks(bytes)) {
			if (c.type === "eXIf") {
				found.add("exif");
				exif = c.body;
			} else if (["tEXt", "iTXt", "zTXt"].includes(c.type)) {
				found.add("text");
				const t = pngText(c);
				if (t) rows.push({ group: "Text", label: t.key, value: t.value.slice(0, 500), sensitive: true });
			} else if (c.type === "iCCP") found.add("icc");
			else if (c.type === "tIME") {
				found.add("text");
				const dv = new DataView(c.body.buffer, c.body.byteOffset);
				rows.push({
					group: "Image",
					label: "Modified",
					value: `${dv.getUint16(0)}-${String(c.body[2]).padStart(2, "0")}-${String(c.body[3]).padStart(2, "0")} ${String(c.body[4]).padStart(2, "0")}:${String(c.body[5]).padStart(2, "0")}`,
					sensitive: false,
				});
			}
		}
	} else if (container === "webp") {
		for (const c of webpChunks(bytes)) {
			if (c.type === "EXIF") {
				found.add("exif");
				exif = ascii(c.body, 0, 6) === "Exif\0\0" ? c.body.subarray(6) : c.body;
			} else if (c.type === "XMP ") found.add("xmp");
			else if (c.type === "ICCP") found.add("icc");
		}
	}
	let gps = null,
		orientation = 1;
	if (exif) {
		const d = describeExif(parseTiff(exif));
		rows.unshift(...d.rows);
		gps = d.gps;
		orientation = d.orientation;
	}
	return {
		container,
		rows,
		gps,
		orientation,
		found: [...found],
		removable: ["jpeg", "png", "webp"].includes(container),
	};
}

/** A minimal EXIF APP1 segment holding only an orientation tag. */
function orientationSegment(orientation) {
	const b = new Uint8Array(2 + 2 + 6 + 8 + 2 + 12 + 4);
	const dv = new DataView(b.buffer);
	dv.setUint16(0, 0xffe1);
	dv.setUint16(2, b.length - 2);
	b.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4);
	const t = 10;
	dv.setUint16(t, 0x4d4d);
	dv.setUint16(t + 2, 42);
	dv.setUint32(t + 4, 8);
	dv.setUint16(t + 8, 1);
	dv.setUint16(t + 10, 0x0112);
	dv.setUint16(t + 12, 3);
	dv.setUint32(t + 14, 1);
	dv.setUint16(t + 18, orientation);
	dv.setUint32(t + 22, 0);
	return b;
}

function concat(parts) {
	const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}

/**
 * Remove metadata losslessly. `keepIcc` keeps the colour profile (recommended).
 * Throws for containers it cannot rewrite.
 */
export function stripMetadata(bytes, { keepIcc = true } = {}) {
	const container = detectContainer(bytes);
	if (container === "jpeg") {
		const { orientation } = readMetadata(bytes);
		const parts = [bytes.subarray(0, 2)];
		let insertedOrientation = orientation === 1;
		for (const s of jpegSegments(bytes)) {
			const k = jpegKind(s);
			const keep = k === "keep" || (k === "icc" && keepIcc);
			// Place the orientation block right after JFIF (APP0) or first.
			if (!insertedOrientation && s.marker !== 0xe0) {
				parts.push(orientationSegment(orientation));
				insertedOrientation = true;
			}
			if (keep) parts.push(bytes.subarray(s.start, s.end));
		}
		return concat(parts);
	}
	if (container === "png") {
		const drop = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "tIME", ...(keepIcc ? [] : ["iCCP"])]);
		const parts = [bytes.subarray(0, 8)];
		for (const c of pngChunks(bytes)) if (!drop.has(c.type)) parts.push(bytes.subarray(c.start, c.end));
		return concat(parts);
	}
	if (container === "webp") {
		const drop = new Set(["EXIF", "XMP ", ...(keepIcc ? [] : ["ICCP"])]);
		const kept = webpChunks(bytes)
			.filter((c) => !drop.has(c.type))
			.map((c) => bytes.slice(c.start, c.end));
		const vp8x = kept.find((c) => ascii(c, 0, 4) === "VP8X");
		if (vp8x) {
			vp8x[8] &= ~(0x08 | 0x04); // EXIF and XMP flags
			if (!keepIcc) vp8x[8] &= ~0x20;
		}
		const body = concat(kept);
		const header = new Uint8Array(12);
		header.set(bytes.subarray(0, 12));
		new DataView(header.buffer).setUint32(4, body.length + 4, true);
		return concat([header, body]);
	}
	throw new Error("Lossless metadata removal works for JPG, PNG and WebP.");
}

export { crc32 };
