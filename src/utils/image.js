/** Read the EXIF orientation tag (1–8) from a JPEG. Returns 1 when absent. */
export function readJpegOrientation(buf) {
	const view = new DataView(buf);
	if (view.byteLength < 4 || view.getUint16(0) !== 65496) return 1;
	let offset = 2;
	while (offset + 4 <= view.byteLength) {
		const marker = view.getUint16(offset);
		const size = view.getUint16(offset + 2);
		if (marker === 65505 && offset + 10 <= view.byteLength && view.getUint32(offset + 4) === 0x45786966) {
			const tiff = offset + 10;
			if (tiff + 8 > view.byteLength) return 1;
			const little = view.getUint16(tiff) === 18761;
			const ifd = tiff + view.getUint32(tiff + 4, little);
			if (ifd + 2 > view.byteLength) return 1;
			const entries = view.getUint16(ifd, little);
			for (let i = 0; i < entries; i++) {
				const e = ifd + 2 + i * 12;
				if (e + 10 > view.byteLength) return 1;
				if (view.getUint16(e, little) === 274) return view.getUint16(e + 8, little);
			}
			return 1;
		}
		if ((marker & 65280) !== 65280 || marker === 65498) break;
		offset += 2 + size;
	}
	return 1;
}
function sniffKind(bytes) {
	if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return "png";
	if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpg";
	return null;
}
export async function loadImageBitmap(blob) {
	try {
		// 'from-image' applies EXIF orientation so the bitmap matches what users see.
		return await createImageBitmap(blob, { imageOrientation: "from-image" });
	} catch {
		throw new Error(
			"This image could not be decoded. It may be corrupted or in a format your browser does not support.",
		);
	}
}
export function canvasToBlob(canvas, type, quality) {
	return new Promise((resolve, reject) =>
		canvas.toBlob(
			(b) => (b ? resolve(b) : reject(new Error("The browser could not encode the image."))),
			type,
			quality,
		),
	);
}
/**
 * Convert any browser-decodable image into PNG/JPEG bytes that pdf-lib can embed.
 * JPEG and PNG pass through untouched (no quality loss) unless a JPEG carries an
 * EXIF rotation, which PDF viewers would ignore — those are re-encoded upright.
 */
export async function toEmbeddableImage(file) {
	const buf = await file.arrayBuffer();
	const bytes = new Uint8Array(buf);
	const kind = sniffKind(bytes);
	const bitmap = await loadImageBitmap(file);
	const { width, height } = bitmap;
	try {
		if (kind === "png" || (kind === "jpg" && readJpegOrientation(buf) === 1)) {
			return {
				bytes,
				kind,
				width,
				height,
			};
		}
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Canvas is not available in this browser.");
		ctx.drawImage(bitmap, 0, 0);
		// JPEG sources stay JPEG; anything else (WebP, GIF, BMP, AVIF) becomes PNG to keep transparency.
		const outType = kind === "jpg" ? "image/jpeg" : "image/png";
		const out = await canvasToBlob(canvas, outType, 0.92);
		canvas.width = canvas.height = 0;
		return {
			bytes: new Uint8Array(await out.arrayBuffer()),
			kind: kind === "jpg" ? "jpg" : "png",
			width,
			height,
		};
	} finally {
		bitmap.close();
	}
}
/** Crop transparent/white margins from a canvas (used for signatures). */
export function trimCanvas(source, padding = 8) {
	const ctx = source.getContext("2d");
	if (!ctx) return source;
	const { width, height } = source;
	const data = ctx.getImageData(0, 0, width, height).data;
	let top = height,
		left = width,
		right = -1,
		bottom = -1;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (data[(y * width + x) * 4 + 3] > 8) {
				if (x < left) left = x;
				if (x > right) right = x;
				if (y < top) top = y;
				if (y > bottom) bottom = y;
			}
		}
	}
	if (right < 0) return source;
	left = Math.max(0, left - padding);
	top = Math.max(0, top - padding);
	right = Math.min(width - 1, right + padding);
	bottom = Math.min(height - 1, bottom + padding);
	const out = document.createElement("canvas");
	out.width = right - left + 1;
	out.height = bottom - top + 1;
	out.getContext("2d").drawImage(source, left, top, out.width, out.height, 0, 0, out.width, out.height);
	return out;
}
