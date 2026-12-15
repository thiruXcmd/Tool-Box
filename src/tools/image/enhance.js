/**
 * Clean-up of a photo before text recognition. Pure functions on 8-bit grey pixels,
 * so they run in a worker and are unit-tested.
 *
 *  1. Grey + light background: dark-mode screenshots and white-on-dark text are inverted.
 *  2. Even out lighting: divide by an estimate of the paper's brightness, which removes
 *     shadows, gradients and grey paper, and lifts faint grey text.
 *  3. Stretch contrast so the darkest ink is black.
 *  4. Sharpen, only when the image is soft (out-of-focus or upscaled photos).
 *  5. Measure the tilt of the text lines, so the caller can straighten it.
 *
 * The pixels are never thresholded to pure black and white: the recogniser reads grey
 * better than a hard cut, which breaks thin strokes in blurry text.
 */

/** RGBA → luminance (BT.601). */
export function toGray(rgba, w, h) {
	const n = w * h;
	const g = new Uint8Array(n);
	for (let i = 0, j = 0; j < n; i += 4, j++) g[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
	return g;
}

/** Grey → RGBA, written into `out` (the original buffer can be reused). */
export function grayToRgba(g, out) {
	for (let i = 0, j = 0; j < g.length; i += 4, j++) {
		out[i] = out[i + 1] = out[i + 2] = g[j];
		out[i + 3] = 255;
	}
	return out;
}

function histogram(g) {
	const hist = new Uint32Array(256);
	for (let i = 0; i < g.length; i++) hist[g[i]]++;
	return hist;
}

/** Value below which `p` (0–1) of the pixels fall. */
export function percentile(hist, total, p) {
	const target = total * p;
	let sum = 0;
	for (let v = 0; v < 256; v++) {
		sum += hist[v];
		if (sum > target) return v;
	}
	return 255;
}

/** True when most of the image is dark, i.e. light text on a dark background. */
export function isDarkBackground(g) {
	return percentile(histogram(g), g.length, 0.5) < 110;
}

/**
 * Separable box blur with running sums; radius in pixels. Returns a new array. Edges are
 * extended by repeating the border pixel. Both passes walk the image row by row (the
 * vertical one keeps a running sum per column), which is far faster than column walks.
 */
export function boxBlur(src, w, h, r) {
	if (r < 1) return Uint8Array.from(src);
	const size = 2 * r + 1;
	const inv = 1 / size;
	const tmp = new Uint8Array(src.length);
	const out = new Uint8Array(src.length);
	for (let y = 0; y < h; y++) {
		const base = y * w;
		const first = src[base];
		const last = src[base + w - 1];
		let sum = first * (r + 1);
		for (let k = 1; k <= r; k++) sum += k < w ? src[base + k] : last;
		for (let x = 0; x < w; x++) {
			tmp[base + x] = (sum * inv + 0.5) | 0;
			const add = x + r + 1;
			const sub = x - r;
			sum += (add < w ? src[base + add] : last) - (sub > 0 ? src[base + sub] : first);
		}
	}
	const col = new Float64Array(w);
	const lastRow = (h - 1) * w;
	for (let x = 0; x < w; x++) {
		let sum = tmp[x] * (r + 1);
		for (let k = 1; k <= r; k++) sum += tmp[(k < h ? k : h - 1) * w + x];
		col[x] = sum;
	}
	for (let y = 0; y < h; y++) {
		const row = y * w;
		const addRow = y + r + 1 < h ? (y + r + 1) * w : lastRow;
		const subRow = y - r > 0 ? (y - r) * w : 0;
		for (let x = 0; x < w; x++) {
			out[row + x] = (col[x] * inv + 0.5) | 0;
			col[x] += tmp[addRow + x] - tmp[subRow + x];
		}
	}
	return out;
}

/** Separable maximum filter (grey dilation); radius in pixels. Small images only. */
export function maxFilter(src, w, h, r) {
	const tmp = new Uint8Array(src.length);
	const out = new Uint8Array(src.length);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			let m = 0;
			for (let k = Math.max(0, x - r), e = Math.min(w - 1, x + r); k <= e; k++)
				if (src[y * w + k] > m) m = src[y * w + k];
			tmp[y * w + x] = m;
		}
	for (let x = 0; x < w; x++)
		for (let y = 0; y < h; y++) {
			let m = 0;
			for (let k = Math.max(0, y - r), e = Math.min(h - 1, y + r); k <= e; k++)
				if (tmp[k * w + x] > m) m = tmp[k * w + x];
			out[y * w + x] = m;
		}
	return out;
}

/**
 * Brightness of the paper on a reduced grid: the brightest value nearby (which skips over
 * ink), smoothed. `f` is the reduction factor; `lookup(x, y)` interpolates back up.
 */
export function estimateBackground(g, w, h) {
	const f = Math.max(1, Math.round(Math.min(w, h) / 250));
	const sw = Math.ceil(w / f);
	const sh = Math.ceil(h / f);
	const small = new Uint8Array(sw * sh);
	const colOf = new Int32Array(w);
	for (let x = 0; x < w; x++) colOf[x] = (x / f) | 0;
	for (let y = 0; y < h; y++) {
		const row = ((y / f) | 0) * sw;
		const base = y * w;
		for (let x = 0; x < w; x++) {
			const v = g[base + x];
			const k = row + colOf[x];
			if (v > small[k]) small[k] = v;
		}
	}
	// Window ≈ 1/25 of the short side: wider than any normal letter stroke.
	const radius = Math.max(2, Math.round(Math.min(sw, sh) / 50));
	const bg = boxBlur(maxFilter(small, sw, sh, radius), sw, sh, radius);
	return { bg, sw, sh, f };
}

/** Divide out uneven lighting: paper becomes white, ink keeps its contrast to the paper. */
export function normalizeLighting(g, w, h) {
	const { bg, sw, sh, f } = estimateBackground(g, w, h);
	// Bilinear weights along x are the same for every row: work them out once.
	const x0s = new Int32Array(w);
	const x1s = new Int32Array(w);
	const txs = new Float32Array(w);
	for (let x = 0; x < w; x++) {
		const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) / f - 0.5));
		x0s[x] = fx | 0;
		x1s[x] = Math.min(sw - 1, x0s[x] + 1);
		txs[x] = fx - x0s[x];
	}
	// 255 / paper brightness, per brightness. Very dark "paper" is a dark picture area, not
	// paper: its noise is not blown up.
	const gain = new Float32Array(256);
	for (let b = 0; b < 256; b++) gain[b] = 255 / Math.max(48, b);
	const out = new Uint8Array(g.length);
	for (let y = 0; y < h; y++) {
		const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) / f - 0.5));
		const a = (fy | 0) * sw;
		const b = Math.min(sh - 1, (fy | 0) + 1) * sw;
		const ty = fy - (fy | 0);
		const base = y * w;
		for (let x = 0; x < w; x++) {
			const x0 = x0s[x];
			const x1 = x1s[x];
			const tx = txs[x];
			const top = bg[a + x0] + (bg[a + x1] - bg[a + x0]) * tx;
			const bottom = bg[b + x0] + (bg[b + x1] - bg[b + x0]) * tx;
			const v = g[base + x] * gain[(top + (bottom - top) * ty + 0.5) | 0] + 0.5;
			out[base + x] = v > 255 ? 255 : v;
		}
	}
	return out;
}

/** Map the darkest ink to black and the paper to white. Leaves near-empty images alone. */
export function stretchContrast(g) {
	const hist = histogram(g);
	const lo = percentile(hist, g.length, 0.005);
	const hi = percentile(hist, g.length, 0.95);
	if (hi - lo < 24) return g;
	const out = new Uint8Array(g.length);
	const k = 255 / (hi - lo);
	// Uint8Array stores 0–255 only: clamp before storing (it would wrap otherwise).
	const lut = new Uint8Array(256);
	for (let v = 0; v < 256; v++) lut[v] = Math.max(0, Math.min(255, (v - lo) * k + 0.5));
	for (let i = 0; i < g.length; i++) out[i] = lut[g[i]];
	return out;
}

/**
 * How crisp the edges are: mean gradient on edge pixels divided by the ink contrast.
 * Sharp text ≈ 0.3–0.5, an out-of-focus or blown-up photo falls well below.
 */
export function edgeSharpness(g, w, h) {
	let sum = 0;
	let count = 0;
	for (let y = 1; y < h - 1; y += 2)
		for (let x = 1; x < w - 1; x += 2) {
			const i = y * w + x;
			const gx = g[i + 1] - g[i - 1];
			const gy = g[i + w] - g[i - w];
			const m = Math.abs(gx) + Math.abs(gy);
			if (m > 16) {
				sum += m;
				count++;
			}
		}
	if (count < 50) return 1;
	const hist = histogram(g);
	const contrast = Math.max(1, percentile(hist, g.length, 0.95) - percentile(hist, g.length, 0.01));
	return sum / count / (2 * contrast);
}

/** Below this sharpness, the image is sharpened before reading. */
export const SOFT_EDGES = 0.22;

/** Unsharp mask: g + amount × (g − blur(g)). */
export function sharpen(g, w, h, radius, amount) {
	const blur = boxBlur(boxBlur(g, w, h, radius), w, h, radius);
	const out = new Uint8Array(g.length);
	for (let i = 0; i < g.length; i++) {
		const v = g[i] + amount * (g[i] - blur[i]) + 0.5;
		out[i] = v < 0 ? 0 : v > 255 ? 255 : v;
	}
	return out;
}

/**
 * Tilt of the text lines in degrees (positive: lines fall to the right). Found by trying
 * angles and keeping the one whose rows of ink are most sharply separated. 0 when there
 * is too little text to tell.
 */
export function estimateSkew(g, w, h, maxDeg = 10) {
	const f = Math.max(1, Math.ceil(Math.max(w, h) / 900));
	const xs = [];
	const ys = [];
	for (let y = 0; y < h; y += f)
		for (let x = 0; x < w; x += f)
			if (g[y * w + x] < 128) {
				xs.push(x / f);
				ys.push(y / f);
			}
	const sw = Math.ceil(w / f);
	const sh = Math.ceil(h / f);
	const n = xs.length;
	if (n < 200 || n > sw * sh * 0.5) return 0;
	const diag = Math.ceil(Math.hypot(sw, sh));
	const bins = new Float64Array(diag * 2 + 1);
	const score = (deg) => {
		const a = (deg * Math.PI) / 180;
		const c = Math.cos(a);
		const s = Math.sin(a);
		bins.fill(0);
		for (let i = 0; i < n; i++) bins[(ys[i] * c - xs[i] * s + diag) | 0]++;
		let t = 0;
		for (let i = 0; i < bins.length; i++) t += bins[i] * bins[i];
		return t;
	};
	let best = 0;
	let bestScore = score(0);
	const flat = bestScore;
	for (let d = -maxDeg; d <= maxDeg + 1e-9; d += 0.5) {
		const s = score(d);
		if (s > bestScore) [best, bestScore] = [d, s];
	}
	const coarse = best;
	for (let d = coarse - 0.4; d <= coarse + 0.4 + 1e-9; d += 0.1) {
		const s = score(d);
		if (s > bestScore) [best, bestScore] = [d, s];
	}
	// Not clearly better than level: leave the image as it is.
	if (bestScore < flat * 1.05) return 0;
	return Math.round(best * 10) / 10;
}

/** Tilts smaller than this are left alone: the recogniser copes, and rotating softens text. */
export const MIN_SKEW = 0.4;

/**
 * Full clean-up. `scale` is how much the image was enlarged for reading (sets the
 * sharpening radius). Returns the cleaned grey pixels, the tilt to correct and what was done.
 */
export function enhanceForOcr(rgba, w, h, scale = 1) {
	let g = toGray(rgba, w, h);
	const inverted = isDarkBackground(g);
	if (inverted) for (let i = 0; i < g.length; i++) g[i] = 255 - g[i];
	g = normalizeLighting(g, w, h);
	g = stretchContrast(g);
	const sharpness = edgeSharpness(g, w, h);
	const sharpened = sharpness < SOFT_EDGES;
	if (sharpened) g = sharpen(g, w, h, Math.max(1, Math.round(scale)), 1.2);
	const skew = estimateSkew(g, w, h);
	return { gray: g, skew: Math.abs(skew) >= MIN_SKEW ? skew : 0, inverted, sharpened, sharpness };
}
