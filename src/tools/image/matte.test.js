import { describe, expect, it } from "vitest";
import {
	applyAlpha,
	blurMask,
	gradientLine,
	hexToRgba,
	levels,
	normaliseMask,
	paintStrokes,
	refineMask,
	resizeMask,
	shiftMask,
	strokeCoverage,
	subjectBounds,
	toTensor,
} from "./matte";

/** w×h mask with a filled rectangle [x0,x1)×[y0,y1). */
function rect(w, h, x0, y0, x1, y1, v = 255) {
	const m = new Uint8Array(w * h);
	for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = v;
	return m;
}
const sum = (m) => m.reduce((a, b) => a + b, 0);

describe("toTensor", () => {
	it("lays out NCHW and normalises by the brightest value like rembg", () => {
		// 2×2: one white pixel, rest black.
		const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
		const t = toTensor(rgba, 2, { mean: [0.5, 0.5, 0.5], std: [0.5, 0.5, 0.5] });
		expect(t.length).toBe(12);
		expect(t[0]).toBeCloseTo(1); // R of white pixel: (1 - .5) / .5
		expect(t[1]).toBeCloseTo(-1);
		expect(t[4]).toBeCloseTo(1); // G plane starts at n = 4
		expect(t[8]).toBeCloseTo(1); // B plane starts at 2n = 8
	});
	it("stretches dim images to the full range", () => {
		const rgba = new Uint8ClampedArray([100, 50, 0, 255]);
		const t = toTensor(rgba, 1, { mean: [0, 0, 0], std: [1, 1, 1] });
		expect([...t].map((v) => +v.toFixed(3))).toEqual([1, 0.5, 0]);
	});
});

describe("normaliseMask", () => {
	it("maps min..max to 0..255", () =>
		expect([...normaliseMask(new Float32Array([0.2, 0.6, 1]))]).toEqual([0, 128, 255]));
	it("survives a flat prediction", () => expect([...normaliseMask(new Float32Array([0.5, 0.5]))]).toEqual([0, 0]));
});

describe("resizeMask", () => {
	it("upscales with interpolation and keeps the corners", () => {
		const out = resizeMask(new Uint8Array([0, 255, 0, 255]), 2, 2, 4, 4);
		expect(out.length).toBe(16);
		expect(out[0]).toBe(0);
		expect(out[3]).toBe(255);
		expect(out[1]).toBeGreaterThan(0);
		expect(out[1]).toBeLessThan(255);
	});
	it("handles a 1-pixel source and non-square targets", () => {
		expect([...resizeMask(new Uint8Array([77]), 1, 1, 3, 2)]).toEqual([77, 77, 77, 77, 77, 77]);
	});
});

describe("edge refinement", () => {
	const w = 20,
		h = 20,
		base = rect(w, h, 5, 5, 15, 15);
	it("grows and shrinks by the requested radius", () => {
		expect(sum(shiftMask(base, w, h, 2)) / 255).toBe(14 * 14);
		expect(sum(shiftMask(base, w, h, -2)) / 255).toBe(6 * 6);
		expect(shiftMask(base, w, h, 0)).toBe(base);
	});
	it("blurs without changing the total much and softens the edge", () => {
		const b = blurMask(base, w, h, 2);
		expect(Math.abs(sum(b) - sum(base)) / sum(base)).toBeLessThan(0.05);
		expect(b[5 * w + 5]).toBeLessThan(255);
		expect(b[10 * w + 10]).toBe(255);
		expect(blurMask(base, w, h, 0)).toBe(base);
	});
	it("levels clips below lo and above hi", () =>
		expect([...levels(new Uint8Array([10, 128, 250]), 50, 200)]).toEqual([0, 135, 255]));
	it("refineMask with no options returns the mask untouched", () => expect(refineMask(base, w, h)).toBe(base));
	it("feather keeps the core opaque and the far background clear", () => {
		const f = refineMask(base, w, h, { feather: 2 });
		expect(f[10 * w + 10]).toBe(255);
		expect(f[0]).toBe(0);
	});
});

describe("applyAlpha / subjectBounds", () => {
	it("writes the mask into alpha, multiplying existing transparency", () => {
		const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 128]);
		applyAlpha(rgba, new Uint8Array([100, 255]));
		expect([...rgba]).toEqual([1, 2, 3, 100, 4, 5, 6, 128]);
	});
	it("finds the subject box with padding, clamped to the image", () => {
		const m = rect(10, 10, 2, 3, 6, 8);
		expect(subjectBounds(m, 10, 10)).toEqual({ x: 2, y: 3, width: 4, height: 5 });
		expect(subjectBounds(m, 10, 10, { padding: 5 })).toEqual({ x: 0, y: 0, width: 10, height: 10 });
		expect(subjectBounds(new Uint8Array(100), 10, 10)).toBeNull();
	});
});

describe("manual brush", () => {
	const w = 20,
		h = 20;
	it("a hard dab covers a disc of the given radius", () => {
		const cov = new Uint8Array(w * h);
		const rect = strokeCoverage(cov, w, h, { mode: "erase", r: 0.15, soft: 0, pts: [[0.5, 0.5]] });
		expect(cov[10 * w + 10]).toBe(255);
		expect(cov[10 * w + 12]).toBe(255);
		expect(cov[0]).toBe(0);
		expect(rect).toEqual({ x0: 7, y0: 7, x1: 13, y1: 13 });
	});
	it("a line segment covers the path between points", () => {
		const cov = new Uint8Array(w * h);
		strokeCoverage(cov, w, h, {
			r: 0.05,
			soft: 0,
			pts: [
				[0.1, 0.5],
				[0.9, 0.5],
			],
		});
		for (let x = 2; x <= 17; x++) expect(cov[10 * w + x]).toBe(255);
		expect(cov[2 * w + 10]).toBe(0);
	});
	it("erase clears and restore fills, in order", () => {
		const full = new Uint8Array(w * h).fill(255);
		const erased = paintStrokes(full, w, h, [{ mode: "erase", r: 0.1, soft: 0, pts: [[0.5, 0.5]] }]);
		expect(erased[10 * w + 10]).toBe(0);
		expect(erased[0]).toBe(255);
		expect(full[10 * w + 10]).toBe(255); // input untouched
		const back = paintStrokes(full, w, h, [
			{ mode: "erase", r: 0.1, soft: 0, pts: [[0.5, 0.5]] },
			{ mode: "restore", r: 0.05, soft: 0, pts: [[0.5, 0.5]] },
		]);
		expect(back[10 * w + 10]).toBe(255);
		expect(back[10 * w + 8]).toBe(0);
	});
	it("a soft brush leaves a gradual edge", () => {
		const out = paintStrokes(new Uint8Array(w * h), w, h, [{ mode: "restore", r: 0.25, soft: 1, pts: [[0.5, 0.5]] }]);
		expect(out[10 * w + 10]).toBeGreaterThan(200);
		expect(out[10 * w + 13]).toBeGreaterThan(0);
		expect(out[10 * w + 13]).toBeLessThan(out[10 * w + 10]);
	});
	it("no strokes returns the same mask", () => {
		const m = new Uint8Array(4);
		expect(paintStrokes(m, 2, 2, [])).toBe(m);
	});
});

describe("backgrounds", () => {
	it("gradient lines follow CSS angles", () => {
		expect(gradientLine(200, 100, 180)).toEqual({ x0: 100, y0: 0, x1: 100, y1: 100 });
		expect(gradientLine(200, 100, 90)).toEqual({ x0: 0, y0: 50, x1: 200, y1: 50 });
		const d = gradientLine(100, 100, 135);
		expect(d.x0).toBeCloseTo(0);
		expect(d.y1).toBeCloseTo(100);
	});
	it("hexToRgba", () => {
		expect(hexToRgba("#ff8000", 0.5)).toBe("rgba(255, 128, 0, 0.5)");
		expect(hexToRgba("bad")).toBe("rgba(0, 0, 0, 1)");
	});
});
