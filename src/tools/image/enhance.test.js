import { describe, expect, it } from "vitest";
import {
	boxBlur,
	edgeSharpness,
	enhanceForOcr,
	estimateSkew,
	grayToRgba,
	isDarkBackground,
	normalizeLighting,
	SOFT_EDGES,
	stretchContrast,
	toGray,
} from "./enhance";
import { describeCleanup } from "./ImageToText";

/**
 * Synthetic "page": rows of letter-sized ink blocks. `deg` tilts the rows (positive: falling
 * to the right); `paper(x, y)` gives the paper brightness, for uneven lighting.
 */
function page(w, h, { deg = 0, ink = 30, paper = () => 230 } = {}) {
	const g = new Uint8Array(w * h);
	const a = (deg * Math.PI) / 180;
	const c = Math.cos(a);
	const s = Math.sin(a);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			// Position along / across the (tilted) text rows.
			const along = x * c + y * s;
			const across = y * c - x * s;
			const row = ((across % 40) + 40) % 40;
			const col = ((along % 14) + 14) % 14;
			const inMargin = x < 20 || y < 20 || x > w - 20 || y > h - 20;
			g[y * w + x] = !inMargin && row >= 12 && row < 26 && col < 9 ? ink : paper(x, y);
		}
	return g;
}
const mean = (g, pick = () => true) => {
	let t = 0;
	let n = 0;
	g.forEach((v, i) => {
		if (pick(i)) {
			t += v;
			n++;
		}
	});
	return t / n;
};

describe("grey conversion", () => {
	it("round-trips grey through RGBA", () => {
		const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
		const g = toGray(rgba, 3, 1);
		expect([...g]).toEqual([255, 0, 76]);
		const back = grayToRgba(g, new Uint8ClampedArray(12));
		expect([...back.slice(8)]).toEqual([76, 76, 76, 255]);
	});
});

describe("isDarkBackground", () => {
	it("spots light-on-dark images", () => {
		expect(isDarkBackground(page(200, 120, { ink: 230, paper: () => 25 }))).toBe(true);
		expect(isDarkBackground(page(200, 120))).toBe(false);
	});
});

describe("boxBlur", () => {
	it("leaves a flat image unchanged and keeps the average", () => {
		const flat = new Uint8Array(50 * 40).fill(123);
		expect(boxBlur(flat, 50, 40, 3).every((v) => v === 123)).toBe(true);
		const g = page(120, 80);
		expect(Math.abs(mean(boxBlur(g, 120, 80, 2)) - mean(g))).toBeLessThan(2);
	});
});

describe("normalizeLighting", () => {
	it("turns a shadowed page white while keeping the text dark", () => {
		const w = 400;
		const h = 300;
		// Paper fades from 230 on the left to 90 on the right (a shadow); ink is 30% of the paper.
		const paper = (x) => Math.round(230 - (140 * x) / w);
		const g = page(w, h, { paper });
		for (let i = 0; i < g.length; i++) if (g[i] === 30) g[i] = Math.round(paper(i % w) * 0.3);
		const isInk = (i) => g[i] < paper(i % w) * 0.5;
		const out = normalizeLighting(g, w, h);
		const rightPaper = mean(out, (i) => i % w > w * 0.8 && !isInk(i));
		const rightInk = mean(out, (i) => i % w > w * 0.8 && isInk(i));
		expect(rightPaper).toBeGreaterThan(235);
		expect(rightInk).toBeLessThan(110);
	});
});

describe("stretchContrast", () => {
	it("makes faint grey text dark", () => {
		const g = page(200, 120, { ink: 170, paper: () => 220 });
		const out = stretchContrast(g);
		expect(Math.min(...out)).toBeLessThan(10);
		expect(out[0]).toBeGreaterThan(245);
	});
	it("leaves an almost empty image alone", () => {
		const g = new Uint8Array(100).fill(200);
		g[5] = 190;
		expect(stretchContrast(g)).toBe(g);
	});
});

describe("edgeSharpness", () => {
	it("tells crisp text from blurred text", () => {
		const sharp = page(300, 200);
		const soft = boxBlur(boxBlur(sharp, 300, 200, 3), 300, 200, 3);
		expect(edgeSharpness(sharp, 300, 200)).toBeGreaterThan(SOFT_EDGES);
		expect(edgeSharpness(soft, 300, 200)).toBeLessThan(SOFT_EDGES);
	});
});

describe("estimateSkew", () => {
	for (const deg of [0, 2, -3.5, 6, -8])
		it(`measures a ${deg}° tilt`, () => {
			const est = estimateSkew(page(700, 500, { deg }), 700, 500);
			expect(Math.abs(est - deg)).toBeLessThanOrEqual(0.3);
		});
	it("returns 0 for an image without text", () => {
		expect(estimateSkew(new Uint8Array(300 * 200).fill(240), 300, 200)).toBe(0);
	});
});

describe("enhanceForOcr", () => {
	it("cleans a dark, tilted, soft page and reports what it did", () => {
		const w = 600;
		const h = 400;
		const g = boxBlur(boxBlur(page(w, h, { deg: 4, ink: 220, paper: () => 35 }), w, h, 3), w, h, 3);
		const out = enhanceForOcr(grayToRgba(g, new Uint8ClampedArray(w * h * 4)), w, h, 1);
		expect(out.inverted).toBe(true);
		expect(out.sharpened).toBe(true);
		expect(Math.abs(out.skew - 4)).toBeLessThanOrEqual(0.5);
		// Paper is white after the clean-up.
		expect(out.gray[5 * w + 5]).toBeGreaterThan(240);
	});
	it("leaves a clean, level page unsharpened and unrotated", () => {
		const w = 600;
		const h = 400;
		const out = enhanceForOcr(grayToRgba(page(w, h), new Uint8ClampedArray(w * h * 4)), w, h, 1);
		expect(out).toMatchObject({ inverted: false, sharpened: false, skew: 0 });
	});
	it("handles a blank image", () => {
		const out = enhanceForOcr(new Uint8ClampedArray(40 * 30 * 4).fill(255), 40, 30, 1);
		expect(out.skew).toBe(0);
		expect(out.gray.every((v) => v === 255)).toBe(true);
	});
});

describe("describeCleanup", () => {
	it("lists the steps taken", () => {
		expect(describeCleanup({ inverted: false, sharpened: true, skew: -2.25 })).toBe(
			"Cleaned up: lighting evened out, sharpened, straightened by 2.3°.",
		);
	});
});
