/**
 * Background-removal maths. Pure functions over typed arrays so they run (and
 * are unit-tested) in Node; the browser parts live in bgModel.js / BackgroundRemover.jsx.
 *
 * Model: Silueta (a compact U²-Net, Apache-2.0 — same preprocessing as rembg).
 */

export const MODEL = {
	key: "silueta",
	name: "Silueta",
	file: "models/silueta.onnx",
	bytes: 44_173_029,
	size: 320,
	mean: [0.485, 0.456, 0.406],
	std: [0.229, 0.224, 0.225],
};

/**
 * RGBA pixels already resized to size×size → NCHW float tensor data.
 * rembg normalisation: divide every channel by the brightest value in the image,
 * then subtract the mean and divide by the standard deviation.
 */
export function toTensor(rgba, size = MODEL.size, { mean = MODEL.mean, std = MODEL.std } = {}) {
	const n = size * size;
	let max = 1e-6;
	for (let i = 0; i < n; i++) {
		const o = i * 4;
		if (rgba[o] > max) max = rgba[o];
		if (rgba[o + 1] > max) max = rgba[o + 1];
		if (rgba[o + 2] > max) max = rgba[o + 2];
	}
	const out = new Float32Array(3 * n);
	for (let i = 0; i < n; i++) {
		const o = i * 4;
		out[i] = (rgba[o] / max - mean[0]) / std[0];
		out[n + i] = (rgba[o + 1] / max - mean[1]) / std[1];
		out[2 * n + i] = (rgba[o + 2] / max - mean[2]) / std[2];
	}
	return out;
}

/** Model output (any float range) → 0–255 mask, min-max normalised like rembg. */
export function normaliseMask(pred) {
	let min = Infinity,
		max = -Infinity;
	for (let i = 0; i < pred.length; i++) {
		const v = pred[i];
		if (v < min) min = v;
		if (v > max) max = v;
	}
	const range = Math.max(max - min, 1e-6);
	const out = new Uint8Array(pred.length);
	for (let i = 0; i < pred.length; i++) out[i] = Math.round(((pred[i] - min) / range) * 255);
	return out;
}

/** Bilinear resize of a single-channel 8-bit image. */
export function resizeMask(src, sw, sh, dw, dh) {
	const out = new Uint8Array(dw * dh);
	const xs = new Int32Array(dw),
		xf = new Float32Array(dw);
	for (let x = 0; x < dw; x++) {
		const fx = Math.max(0, Math.min(sw - 1, ((x + 0.5) * sw) / dw - 0.5));
		xs[x] = Math.min(sw - 2 < 0 ? 0 : sw - 2, Math.floor(fx));
		xf[x] = sw === 1 ? 0 : fx - xs[x];
	}
	for (let y = 0; y < dh; y++) {
		const fy = Math.max(0, Math.min(sh - 1, ((y + 0.5) * sh) / dh - 0.5));
		const y0 = Math.min(sh - 2 < 0 ? 0 : sh - 2, Math.floor(fy));
		const y1 = Math.min(sh - 1, y0 + 1);
		const wy = sh === 1 ? 0 : fy - y0;
		const r0 = y0 * sw,
			r1 = y1 * sw;
		for (let x = 0; x < dw; x++) {
			const x0 = xs[x],
				x1 = Math.min(sw - 1, x0 + 1),
				wx = xf[x];
			const top = src[r0 + x0] + (src[r0 + x1] - src[r0 + x0]) * wx;
			const bot = src[r1 + x0] + (src[r1 + x1] - src[r1 + x0]) * wx;
			out[y * dw + x] = Math.round(top + (bot - top) * wy);
		}
	}
	return out;
}

/** Edge-clamped running-sum box blur along one axis. */
function boxBlurAxis(src, w, h, r, vertical) {
	const out = new Uint8Array(src.length);
	const len = vertical ? h : w,
		lines = vertical ? w : h;
	const step = vertical ? w : 1,
		lineStep = vertical ? 1 : w;
	const div = 2 * r + 1;
	for (let l = 0; l < lines; l++) {
		const base = l * lineStep;
		let sum = 0;
		for (let k = -r; k <= r; k++) sum += src[base + Math.min(len - 1, Math.max(0, k)) * step];
		for (let i = 0; i < len; i++) {
			out[base + i * step] = Math.round(sum / div);
			sum += src[base + Math.min(len - 1, i + r + 1) * step] - src[base + Math.max(0, i - r) * step];
		}
	}
	return out;
}

/** Three box passes per axis approximate a Gaussian of radius r. */
export function blurMask(mask, w, h, r) {
	r = Math.round(r);
	if (r < 1) return mask;
	let cur = mask;
	for (let pass = 0; pass < 3; pass++) {
		cur = boxBlurAxis(cur, w, h, Math.max(1, Math.round(r / 2)), false);
		cur = boxBlurAxis(cur, w, h, Math.max(1, Math.round(r / 2)), true);
	}
	return cur;
}

/** Grow (positive) or shrink (negative) the mask by `r` pixels. */
export function shiftMask(mask, w, h, r) {
	const rad = Math.min(Math.abs(Math.round(r)), 64);
	if (!rad) return mask;
	const grow = r > 0;
	const pick = grow ? Math.max : Math.min;
	const pass = (src, vertical) => {
		const out = new Uint8Array(src.length);
		const len = vertical ? h : w,
			lines = vertical ? w : h;
		const step = vertical ? w : 1,
			lineStep = vertical ? 1 : w;
		for (let l = 0; l < lines; l++) {
			const base = l * lineStep;
			for (let i = 0; i < len; i++) {
				let v = grow ? 0 : 255;
				const a = Math.max(0, i - rad),
					b = Math.min(len - 1, i + rad);
				for (let k = a; k <= b; k++) v = pick(v, src[base + k * step]);
				out[base + i * step] = v;
			}
		}
		return out;
	};
	return pass(pass(mask, false), true);
}

/** Stretch values between `lo` and `hi` (0–255) to the full range. */
export function levels(mask, lo, hi) {
	const out = new Uint8Array(mask.length);
	const span = Math.max(hi - lo, 1);
	for (let i = 0; i < mask.length; i++) {
		const t = Math.min(1, Math.max(0, (mask[i] - lo) / span));
		out[i] = Math.round(t * t * (3 - 2 * t) * 255);
	}
	return out;
}

/**
 * Edge refinement. Radii are in pixels of the mask passed in.
 *  shift   grow (+) or shrink (−) the cut-out
 *  smooth  remove jagged edges while staying crisp
 *  feather soften the edge
 */
export function refineMask(mask, w, h, { shift = 0, smooth = 0, feather = 0 } = {}) {
	let m = mask;
	if (shift) m = shiftMask(m, w, h, shift);
	if (smooth > 0) m = levels(blurMask(m, w, h, smooth), 70, 185);
	if (feather > 0) m = blurMask(m, w, h, feather);
	return m;
}

/** Write a mask into the alpha channel (multiplying any alpha already there). */
export function applyAlpha(rgba, mask) {
	for (let i = 0; i < mask.length; i++) {
		const a = rgba[i * 4 + 3];
		rgba[i * 4 + 3] = a === 255 ? mask[i] : Math.round((a * mask[i]) / 255);
	}
	return rgba;
}

/**
 * Bounding box of pixels whose mask value is above `threshold`, grown by
 * `padding` pixels and clamped to the image. null if nothing is left.
 */
export function subjectBounds(mask, w, h, { threshold = 16, padding = 0 } = {}) {
	let x0 = w,
		y0 = h,
		x1 = -1,
		y1 = -1;
	for (let y = 0; y < h; y++) {
		const row = y * w;
		for (let x = 0; x < w; x++) {
			if (mask[row + x] > threshold) {
				if (x < x0) x0 = x;
				if (x > x1) x1 = x;
				if (y < y0) y0 = y;
				if (y > y1) y1 = y;
			}
		}
	}
	if (x1 < 0) return null;
	x0 = Math.max(0, x0 - padding);
	y0 = Math.max(0, y0 - padding);
	x1 = Math.min(w - 1, x1 + padding);
	y1 = Math.min(h - 1, y1 + padding);
	return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/* ───────────── manual brush ───────────── */

/**
 * A brush stroke, resolution independent so preview and export match:
 *   { mode: "erase" | "restore", r, soft, pts: [[x, y], …] }
 * x/y are fractions of the image width/height, r a fraction of the longest side,
 * soft 0 (hard edge) – 1 (fully soft).
 */

/**
 * Rasterise a stroke's coverage (0–255, max-combined so overlaps inside one
 * stroke don't build up) starting at point index `from`. Returns the touched
 * rect { x0, y0, x1, y1 } (inclusive) or null.
 */
export function strokeCoverage(cov, w, h, stroke, from = 0) {
	// At least ~1.5 px wide, so the smallest brush always marks a pixel.
	const r = Math.max(0.75, stroke.r * Math.max(w, h));
	const hard = r * (1 - Math.min(1, Math.max(0, stroke.soft ?? 0.5)));
	const pts = stroke.pts;
	let rect = null;
	for (let i = Math.max(0, from); i < pts.length; i++) {
		const ax = pts[i === 0 ? 0 : i - 1][0] * w,
			ay = pts[i === 0 ? 0 : i - 1][1] * h;
		const bx = pts[i][0] * w,
			by = pts[i][1] * h;
		const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r)),
			x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r));
		const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r)),
			y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r));
		if (x0 > x1 || y0 > y1) continue;
		const dx = bx - ax,
			dy = by - ay,
			len2 = dx * dx + dy * dy;
		for (let y = y0; y <= y1; y++) {
			const py = y + 0.5;
			for (let x = x0; x <= x1; x++) {
				const px = x + 0.5;
				const t = len2 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
				const ex = ax + t * dx - px,
					ey = ay + t * dy - py;
				const d = Math.sqrt(ex * ex + ey * ey);
				if (d >= r) continue;
				let c = d <= hard ? 1 : 1 - (d - hard) / (r - hard);
				c = c * c * (3 - 2 * c);
				const v = Math.round(c * 255),
					idx = y * w + x;
				if (v > cov[idx]) cov[idx] = v;
			}
		}
		rect = rect
			? { x0: Math.min(rect.x0, x0), y0: Math.min(rect.y0, y0), x1: Math.max(rect.x1, x1), y1: Math.max(rect.y1, y1) }
			: { x0, y0, x1, y1 };
	}
	return rect;
}

/** out = base with coverage applied inside rect: erase → towards 0, restore → towards 255. */
export function applyCoverage(base, cov, out, mode, rect, w) {
	const erase = mode === "erase";
	for (let y = rect.y0; y <= rect.y1; y++) {
		for (let x = rect.x0, i = y * w + rect.x0; x <= rect.x1; x++, i++) {
			const c = cov[i] / 255;
			out[i] = erase ? Math.round(base[i] * (1 - c)) : Math.round(base[i] + (255 - base[i]) * c);
		}
	}
	return out;
}

/** Apply a list of strokes to a mask (returns a new mask, or the same one if there are none). */
export function paintStrokes(mask, w, h, strokes = []) {
	if (!strokes?.length) return mask;
	const m = mask.slice();
	const cov = new Uint8Array(w * h);
	for (const s of strokes) {
		const rect = strokeCoverage(cov, w, h, s);
		if (!rect) continue;
		applyCoverage(m, cov, m, s.mode, rect, w);
		for (let y = rect.y0; y <= rect.y1; y++) cov.fill(0, y * w + rect.x0, y * w + rect.x1 + 1);
	}
	return m;
}

/* ───────────── backgrounds ───────────── */

/** Start/end points of a CSS-style linear gradient (0° = to top, 90° = to right) over w×h. */
export function gradientLine(w, h, deg) {
	const a = (deg * Math.PI) / 180;
	const sx = Math.sin(a),
		sy = -Math.cos(a);
	const half = (Math.abs(w * sx) + Math.abs(h * sy)) / 2;
	const cx = w / 2,
		cy = h / 2;
	const r = (v) => Math.round(v * 1e6) / 1e6 + 0;
	return { x0: r(cx - sx * half), y0: r(cy - sy * half), x1: r(cx + sx * half), y1: r(cy + sy * half) };
}

/** "#rrggbb" + opacity (0–1) → "rgba(r, g, b, a)". */
export function hexToRgba(hex, alpha = 1) {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex) ?? [0, "000000"];
	const n = parseInt(m[1], 16);
	return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
