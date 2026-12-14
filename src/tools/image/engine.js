/**
 * Shared image engine for the Image Tools module. Everything runs on a
 * <canvas> in the browser; nothing is uploaded.
 *
 * Pure helpers (sizing, naming, format choice) are kept free of DOM access so
 * they can be unit-tested in Node.
 */
import { loadImageBitmap, canvasToBlob } from "../../utils/image";
import { extensionOf, stripExtension } from "../../utils/format";

export const IMAGE_EXT = ["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"];

export const FORMATS = {
	jpeg: { id: "jpeg", mime: "image/jpeg", ext: "jpg", label: "JPG", lossy: true, alpha: false },
	png: { id: "png", mime: "image/png", ext: "png", label: "PNG", lossy: false, alpha: true },
	webp: { id: "webp", mime: "image/webp", ext: "webp", label: "WebP", lossy: true, alpha: true },
	bmp: { id: "bmp", mime: "image/bmp", ext: "bmp", label: "BMP", lossy: false, alpha: false },
};

/** The input format of a file, from its extension (validated by magic bytes on drop). */
export function inputFormat(name) {
	const ext = extensionOf(name);
	if (ext === "jpg" || ext === "jpeg") return "jpeg";
	return ext;
}

/**
 * The output format for "keep the original format". GIF and AVIF cannot be
 * encoded by browsers, so they become PNG (lossless, keeps transparency).
 */
export function keepFormat(name) {
	const f = inputFormat(name);
	return FORMATS[f] ? f : "png";
}

export function resolveFormat(choice, name) {
	return choice === "same" ? keepFormat(name) : choice;
}

export function outputFileName(original, suffix, format) {
	const base =
		stripExtension(original)
			.replace(/[\\/:*?"<>|]+/g, "_")
			.slice(0, 120) || "image";
	return `${base}${suffix ? `-${suffix}` : ""}.${FORMATS[format].ext}`;
}

const clampDim = (n) => Math.max(1, Math.min(16384, Math.round(n)));

/**
 * Target size for a resize request.
 * mode: "percent" { percent } | "width" { width } | "height" { height }
 *     | "fit" { width, height }  (fit inside the box, keep aspect)
 *     | "exact" { width, height } (stretch, or keep aspect when one side is empty)
 * `noUpscale` keeps images that are already smaller untouched.
 */
export function targetSize(w, h, opts) {
	const { mode, percent, width, height, noUpscale } = opts;
	let tw = w,
		th = h;
	if (mode === "percent") {
		const p = (Number(percent) || 100) / 100;
		tw = w * p;
		th = h * p;
	} else if (mode === "width" && width > 0) {
		tw = width;
		th = (h * width) / w;
	} else if (mode === "height" && height > 0) {
		th = height;
		tw = (w * height) / h;
	} else if (mode === "fit") {
		const sx = width > 0 ? width / w : Infinity;
		const sy = height > 0 ? height / h : Infinity;
		const s = Math.min(sx, sy);
		if (Number.isFinite(s)) {
			tw = w * s;
			th = h * s;
		}
	} else if (mode === "exact") {
		if (width > 0 && height > 0) {
			tw = width;
			th = height;
		} else if (width > 0) {
			tw = width;
			th = (h * width) / w;
		} else if (height > 0) {
			th = height;
			tw = (w * height) / h;
		}
	}
	if (noUpscale && (tw > w || th > h)) {
		const s = Math.min(w / tw, h / th);
		tw *= s;
		th *= s;
	}
	return { width: clampDim(tw), height: clampDim(th) };
}

/** Bounding box of a w×h rectangle rotated by `deg` degrees. */
export function rotatedSize(w, h, deg) {
	const r = ((((deg % 360) + 360) % 360) * Math.PI) / 180;
	const c = Math.abs(Math.cos(r)),
		s = Math.abs(Math.sin(r));
	// Snap tiny float noise so 90° gives an exact swap.
	const round = (v) => Math.round(v * 1e6) / 1e6;
	return { width: clampDim(round(w * c + h * s)), height: clampDim(round(w * s + h * c)) };
}

/** Constrain a crop rectangle to the image and to a minimum size of 1px. */
export function clampRect(r, w, h) {
	const x = Math.max(0, Math.min(w - 1, Math.round(r.x)));
	const y = Math.max(0, Math.min(h - 1, Math.round(r.y)));
	return {
		x,
		y,
		width: Math.max(1, Math.min(w - x, Math.round(r.width))),
		height: Math.max(1, Math.min(h - y, Math.round(r.height))),
	};
}

/** Largest centred rectangle with the given aspect ratio inside w×h. */
export function centredAspectRect(w, h, aspect) {
	if (!aspect) return { x: 0, y: 0, width: w, height: h };
	let cw = w,
		ch = w / aspect;
	if (ch > h) {
		ch = h;
		cw = h * aspect;
	}
	return clampRect({ x: (w - cw) / 2, y: (h - ch) / 2, width: cw, height: ch }, w, h);
}

/* ───────────────────────── DOM helpers ───────────────────────── */

export function createCanvas(w, h) {
	const c = document.createElement("canvas");
	c.width = w;
	c.height = h;
	return c;
}

export function context2d(canvas) {
	const ctx = canvas.getContext("2d", { willReadFrequently: false });
	if (!ctx) throw new Error("Canvas is not available in this browser.");
	return ctx;
}

/** Free a canvas's backing memory straight away (Safari keeps it otherwise). */
export function releaseCanvas(c) {
	c.width = c.height = 0;
}

export { loadImageBitmap as decodeImage };

/**
 * Draw `source` scaled to w×h with good quality. Large reductions are done in
 * halving steps, which avoids the aliasing a single drawImage produces.
 */
export function drawScaled(ctx, source, sx, sy, sw, sh, dx, dy, dw, dh) {
	ctx.imageSmoothingEnabled = true;
	ctx.imageSmoothingQuality = "high";
	let src = source,
		cx = sx,
		cy = sy,
		cw = sw,
		ch = sh;
	const temps = [];
	while (cw / 2 >= dw && ch / 2 >= dh && cw > 2 && ch > 2) {
		const nw = Math.max(1, Math.floor(cw / 2)),
			nh = Math.max(1, Math.floor(ch / 2));
		const t = createCanvas(nw, nh);
		const tc = context2d(t);
		tc.imageSmoothingQuality = "high";
		tc.drawImage(src, cx, cy, cw, ch, 0, 0, nw, nh);
		temps.push(t);
		src = t;
		cx = 0;
		cy = 0;
		cw = nw;
		ch = nh;
	}
	ctx.drawImage(src, cx, cy, cw, ch, dx, dy, dw, dh);
	temps.forEach(releaseCanvas);
}

/**
 * Render a bitmap with an optional crop, resize, rotation and flips into a new
 * canvas. `background` fills transparent areas (needed for JPG/BMP output and
 * for the corners revealed by a free rotation).
 */
export function renderImage(bitmap, opts = {}) {
	const crop = opts.crop ?? { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
	const size = opts.size ?? { width: crop.width, height: crop.height };
	const rotate = opts.rotate ?? 0;
	const box = rotate ? rotatedSize(size.width, size.height, rotate) : size;
	const canvas = createCanvas(box.width, box.height);
	const ctx = context2d(canvas);
	if (opts.background) {
		ctx.fillStyle = opts.background;
		ctx.fillRect(0, 0, box.width, box.height);
	}
	ctx.translate(box.width / 2, box.height / 2);
	if (rotate) ctx.rotate((rotate * Math.PI) / 180);
	ctx.scale(opts.flipH ? -1 : 1, opts.flipV ? -1 : 1);
	drawScaled(
		ctx,
		bitmap,
		crop.x,
		crop.y,
		crop.width,
		crop.height,
		-size.width / 2,
		-size.height / 2,
		size.width,
		size.height,
	);
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	return canvas;
}

/** Paint a solid background under existing pixels (for formats without alpha). */
export function flattenOnto(canvas, colour) {
	const out = createCanvas(canvas.width, canvas.height);
	const ctx = context2d(out);
	ctx.fillStyle = colour;
	ctx.fillRect(0, 0, out.width, out.height);
	ctx.drawImage(canvas, 0, 0);
	return out;
}

let webpSupport;
/** Safari before 17 silently returns PNG for image/webp, so check once. */
export async function canEncode(format) {
	if (format !== "webp") return true;
	if (webpSupport === undefined) {
		const c = createCanvas(2, 2);
		const b = await new Promise((r) => c.toBlob(r, "image/webp", 0.8));
		webpSupport = !!b && b.type === "image/webp";
	}
	return webpSupport;
}

/** 24-bit BMP (bottom-up, no compression). Alpha is flattened onto white. */
export function encodeBmp(canvas) {
	const { width: w, height: h } = canvas;
	const src = context2d(canvas).getImageData(0, 0, w, h).data;
	const row = (w * 3 + 3) & ~3;
	const size = 54 + row * h;
	const buf = new ArrayBuffer(size);
	const dv = new DataView(buf);
	const u8 = new Uint8Array(buf);
	dv.setUint16(0, 0x424d);
	dv.setUint32(2, size, true);
	dv.setUint32(10, 54, true);
	dv.setUint32(14, 40, true);
	dv.setInt32(18, w, true);
	dv.setInt32(22, h, true);
	dv.setUint16(26, 1, true);
	dv.setUint16(28, 24, true);
	dv.setUint32(34, row * h, true);
	dv.setInt32(38, 2835, true);
	dv.setInt32(42, 2835, true);
	for (let y = 0; y < h; y++) {
		let o = 54 + (h - 1 - y) * row;
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 4;
			const a = src[i + 3] / 255,
				bg = 255 * (1 - a);
			u8[o++] = src[i + 2] * a + bg;
			u8[o++] = src[i + 1] * a + bg;
			u8[o++] = src[i] * a + bg;
		}
	}
	return new Blob([buf], { type: "image/bmp" });
}

/**
 * Encode a canvas. Formats without transparency are flattened onto
 * `background` (white by default) so transparent areas don't turn black.
 */
export async function encodeImage(canvas, format, { quality = 0.9, background = "#ffffff" } = {}) {
	const f = FORMATS[format];
	if (!f) throw new Error(`Unsupported output format: ${format}`);
	if (format === "bmp") return encodeBmp(canvas);
	if (!(await canEncode(format)))
		throw new Error("This browser cannot save WebP images. Choose JPG or PNG, or try Chrome, Edge or Firefox.");
	const src = f.alpha ? canvas : flattenOnto(canvas, background);
	try {
		return await canvasToBlob(src, f.mime, f.lossy ? quality : undefined);
	} finally {
		if (src !== canvas) releaseCanvas(src);
	}
}

/**
 * Lossy PNG: reduce to a palette of ≤256 colours in a worker (the UI stays
 * responsive and Cancel terminates it).
 */
export function encodeQuantizedPng(canvas, { colours = 256, dither = true, signal } = {}) {
	const { width, height } = canvas;
	const data = context2d(canvas).getImageData(0, 0, width, height).data;
	return new Promise((resolve, reject) => {
		const worker = new Worker(new URL("./quantize.worker.js", import.meta.url), { type: "module" });
		const stop = () => {
			worker.terminate();
			reject(new DOMException("Cancelled", "AbortError"));
		};
		signal?.addEventListener("abort", stop, { once: true });
		const done = () => {
			signal?.removeEventListener("abort", stop);
			worker.terminate();
		};
		worker.onmessage = (e) => {
			done();
			if (e.data.ok) resolve(new Blob([e.data.png], { type: "image/png" }));
			else reject(new Error(e.data.message));
		};
		worker.onerror = (e) => {
			done();
			reject(new Error(e.message || "The image worker crashed. The image may be too large for this device."));
		};
		worker.postMessage({ data: data.buffer, width, height, options: { colours, dither } }, [data.buffer]);
	});
}

/** Read width/height cheaply (for queue labels) and release the bitmap. */
export async function readDimensions(file) {
	const bmp = await loadImageBitmap(file);
	const d = { width: bmp.width, height: bmp.height };
	bmp.close();
	return d;
}

export function throwIfAborted(signal) {
	if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
}

/** Yield to the event loop so progress paints and Cancel stays responsive. */
export const nextFrame = () => new Promise((r) => setTimeout(r, 0));
