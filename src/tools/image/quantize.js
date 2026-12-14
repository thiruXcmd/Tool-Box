/**
 * Lossy PNG compression: reduce an RGBA image to a palette of at most 256
 * colours (median cut refined with k-means), optionally Floyd–Steinberg
 * dithered, and write it as an indexed PNG. Typically 60–80% smaller than a
 * 32-bit PNG with little visible change. Pure JS; runs in a worker.
 */

/* ───────────── palette ───────────── */

function buildHistogram(data, step) {
	// 5 bits per colour channel + 3 bits alpha keeps the histogram small.
	const hist = new Map();
	for (let i = 0; i < data.length; i += 4 * step) {
		const a = data[i + 3];
		const key = a < 8 ? -1 : ((data[i] >> 3) << 13) | ((data[i + 1] >> 3) << 8) | ((data[i + 2] >> 3) << 3) | (a >> 5);
		let e = hist.get(key);
		if (!e) {
			e = { r: 0, g: 0, b: 0, a: 0, n: 0 };
			hist.set(key, e);
		}
		e.r += data[i];
		e.g += data[i + 1];
		e.b += data[i + 2];
		e.a += a;
		e.n++;
	}
	const out = [];
	let transparent = 0;
	for (const [key, e] of hist) {
		if (key === -1) {
			transparent += e.n;
			continue;
		}
		out.push({ c: [e.r / e.n, e.g / e.n, e.b / e.n, e.a / e.n], n: e.n });
	}
	return { colours: out, transparent };
}

function boxStats(box) {
	const min = [255, 255, 255, 255],
		max = [0, 0, 0, 0];
	let n = 0;
	for (const e of box) {
		n += e.n;
		for (let k = 0; k < 4; k++) {
			if (e.c[k] < min[k]) min[k] = e.c[k];
			if (e.c[k] > max[k]) max[k] = e.c[k];
		}
	}
	let axis = 0,
		range = -1;
	for (let k = 0; k < 4; k++) {
		const r = max[k] - min[k];
		if (r > range) {
			range = r;
			axis = k;
		}
	}
	return { n, axis, range };
}

function medianCut(colours, target) {
	const boxes = [{ items: colours, ...boxStats(colours) }];
	while (boxes.length < target) {
		// Split the box with the most "error": population × spread.
		let best = -1,
			score = 0;
		for (let i = 0; i < boxes.length; i++) {
			const b = boxes[i];
			if (b.items.length < 2) continue;
			const s = b.range * Math.sqrt(b.n);
			if (s > score) {
				score = s;
				best = i;
			}
		}
		if (best < 0) break;
		const { items, axis, n } = boxes[best];
		items.sort((p, q) => p.c[axis] - q.c[axis]);
		let acc = 0,
			cut = 1;
		for (let i = 0; i < items.length - 1; i++) {
			acc += items[i].n;
			if (acc >= n / 2) {
				cut = i + 1;
				break;
			}
		}
		const left = items.slice(0, cut),
			right = items.slice(cut);
		boxes.splice(best, 1, { items: left, ...boxStats(left) }, { items: right, ...boxStats(right) });
	}
	return boxes.map((b) => {
		const s = [0, 0, 0, 0];
		for (const e of b.items) for (let k = 0; k < 4; k++) s[k] += e.c[k] * e.n;
		return s.map((v) => v / b.n);
	});
}

function dist(p, c) {
	const dr = p[0] - c[0],
		dg = p[1] - c[1],
		db = p[2] - c[2],
		da = p[3] - c[3];
	// Perceptual-ish weights; alpha differences matter as much as luminance.
	return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11 + da * da;
}

function nearest(palette, c) {
	let best = 0,
		bd = Infinity;
	for (let i = 0; i < palette.length; i++) {
		const d = dist(palette[i], c);
		if (d < bd) {
			bd = d;
			best = i;
		}
	}
	return best;
}

function refine(palette, colours, rounds = 3) {
	for (let r = 0; r < rounds; r++) {
		const sums = palette.map(() => [0, 0, 0, 0, 0]);
		for (const e of colours) {
			const s = sums[nearest(palette, e.c)];
			for (let k = 0; k < 4; k++) s[k] += e.c[k] * e.n;
			s[4] += e.n;
		}
		palette = palette.map((p, i) => (sums[i][4] ? sums[i].slice(0, 4).map((v) => v / sums[i][4]) : p));
	}
	return palette;
}

/** Build a palette (array of [r,g,b,a] 0–255) with at most `maxColours` entries. */
export function buildPalette(data, maxColours) {
	// Images that already have few colours (icons, screenshots) keep them exactly.
	const exact = new Set();
	const u32 = new Uint32Array(data.buffer, data.byteOffset, data.length / 4);
	for (let i = 0; i < u32.length && exact.size <= maxColours; i++) exact.add(data[i * 4 + 3] === 0 ? 0 : u32[i]);
	if (exact.size <= maxColours) {
		return [...exact].map((v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]).sort((p, q) => p[3] - q[3]);
	}
	const pixels = data.length / 4;
	const step = Math.max(1, Math.floor(pixels / 400000));
	const { colours, transparent } = buildHistogram(data, step);
	const slots = Math.max(1, maxColours - (transparent ? 1 : 0));
	let palette = colours.length <= slots ? colours.map((e) => e.c) : refine(medianCut(colours, slots), colours);
	palette = palette.map((p) => p.map((v) => Math.max(0, Math.min(255, Math.round(v)))));
	if (transparent || palette.length === 0) palette.unshift([0, 0, 0, 0]);
	// Opaque colours last so the tRNS chunk can be truncated.
	palette.sort((p, q) => p[3] - q[3]);
	return palette;
}

/* ───────────── mapping ───────────── */

/** Map pixels to palette indices, optionally with Floyd–Steinberg dithering. */
export function mapPixels(data, width, height, palette, dither) {
	const out = new Uint8Array(width * height);
	const cache = new Map();
	const lookup = (r, g, b, a) => {
		if (a < 8 && palette[0][3] === 0) return 0;
		const key = ((r >> 2) << 18) | ((g >> 2) << 12) | ((b >> 2) << 6) | (a >> 2);
		let i = cache.get(key);
		if (i === undefined) {
			i = nearest(palette, [r, g, b, a]);
			cache.set(key, i);
		}
		return i;
	};
	if (!dither) {
		for (let p = 0, i = 0; p < out.length; p++, i += 4) out[p] = lookup(data[i], data[i + 1], data[i + 2], data[i + 3]);
		return out;
	}
	// Error buffers for this row and the next (r, g, b, a per pixel).
	let cur = new Float32Array((width + 2) * 4),
		next = new Float32Array((width + 2) * 4);
	const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
	for (let y = 0; y < height; y++) {
		next.fill(0);
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4,
				e = (x + 1) * 4;
			const a0 = data[i + 3];
			// Never dither fully transparent pixels: it scatters noise into clear areas.
			const k = a0 < 8 ? 0 : 0.875;
			const r = clamp(data[i] + cur[e] * k),
				g = clamp(data[i + 1] + cur[e + 1] * k),
				b = clamp(data[i + 2] + cur[e + 2] * k),
				a = clamp(a0 + cur[e + 3] * k);
			const idx = lookup(r | 0, g | 0, b | 0, a | 0);
			out[y * width + x] = idx;
			const p = palette[idx];
			const err = [r - p[0], g - p[1], b - p[2], a - p[3]];
			for (let c = 0; c < 4; c++) {
				cur[e + 4 + c] += (err[c] * 7) / 16;
				next[e - 4 + c] += (err[c] * 3) / 16;
				next[e + c] += (err[c] * 5) / 16;
				next[e + 4 + c] += err[c] / 16;
			}
		}
		[cur, next] = [next, cur];
	}
	return out;
}

/* ───────────── PNG writer ───────────── */

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();

export function crc32(bytes, start = 0, end = bytes.length) {
	let c = 0xffffffff;
	for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

export function pngChunk(type, data) {
	const out = new Uint8Array(12 + data.length);
	const dv = new DataView(out.buffer);
	dv.setUint32(0, data.length);
	for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8);
	dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
	return out;
}

async function zlib(bytes) {
	const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Pack indices into scanlines at the smallest bit depth the palette allows. */
export function packScanlines(indices, width, height, paletteSize) {
	const depth = paletteSize <= 2 ? 1 : paletteSize <= 4 ? 2 : paletteSize <= 16 ? 4 : 8;
	const rowBytes = Math.ceil((width * depth) / 8);
	const raw = new Uint8Array((rowBytes + 1) * height);
	for (let y = 0; y < height; y++) {
		const o = y * (rowBytes + 1);
		raw[o] = 0; // filter: none (best for palette images)
		const row = indices.subarray(y * width, (y + 1) * width);
		if (depth === 8) raw.set(row, o + 1);
		else {
			const per = 8 / depth;
			for (let x = 0; x < width; x++) raw[o + 1 + ((x / per) | 0)] |= row[x] << (8 - depth * ((x % per) + 1));
		}
	}
	return { raw, depth };
}

export async function encodeIndexedPng(indices, width, height, palette) {
	const { raw, depth } = packScanlines(indices, width, height, palette.length);
	const ihdr = new Uint8Array(13);
	const dv = new DataView(ihdr.buffer);
	dv.setUint32(0, width);
	dv.setUint32(4, height);
	ihdr.set([depth, 3, 0, 0, 0], 8);
	const plte = new Uint8Array(palette.length * 3);
	palette.forEach((p, i) => plte.set([p[0], p[1], p[2]], i * 3));
	let last = -1;
	palette.forEach((p, i) => {
		if (p[3] < 255) last = i;
	});
	const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk("IHDR", ihdr), pngChunk("PLTE", plte)];
	if (last >= 0) parts.push(pngChunk("tRNS", Uint8Array.from(palette.slice(0, last + 1).map((p) => p[3]))));
	parts.push(pngChunk("IDAT", await zlib(raw)), pngChunk("IEND", new Uint8Array()));
	const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}

export async function quantizeToPng(data, width, height, { colours = 256, dither = true } = {}) {
	const palette = buildPalette(data, Math.max(2, Math.min(256, colours)));
	const indices = mapPixels(data, width, height, palette, dither);
	return encodeIndexedPng(indices, width, height, palette);
}
