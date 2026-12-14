import { describe, expect, it } from "vitest";
import { clampView, fitView, zoomAt } from "./zoomView";

describe("zoom view", () => {
	it("fits the image inside the viewport", () => {
		expect(fitView(2000, 1000, 800, 600)).toEqual({ base: 0.4, W: 800, H: 400 });
		expect(fitView(1000, 2000, 800, 600)).toEqual({ base: 0.3, W: 300, H: 600 });
	});
	it("centres a small image and keeps a large one covering the viewport", () => {
		expect(clampView({ z: 1, tx: 99, ty: -50 }, 800, 400, 800, 600)).toEqual({ z: 1, tx: 0, ty: 100 });
		expect(clampView({ z: 2, tx: 50, ty: -9999 }, 800, 400, 800, 600)).toEqual({ z: 2, tx: 0, ty: -200 });
	});
	it("zooms around the pointer so the point under it stays put", () => {
		const v = zoomAt({ z: 1, tx: 0, ty: 100 }, 2, 400, 300, 800, 400, 800, 600);
		expect(v.z).toBe(2);
		// Content at viewport (400, 300) was image point (400, 200); still under the pointer.
		expect((400 - v.tx) / v.z).toBe(400);
		expect((300 - v.ty) / v.z).toBe(200);
	});
	it("respects zoom limits", () => {
		expect(zoomAt({ z: 1, tx: 0, ty: 0 }, 0.2, 0, 0, 800, 600, 800, 600).z).toBe(1);
		expect(zoomAt({ z: 1, tx: 0, ty: 0 }, 99, 0, 0, 800, 600, 800, 600, 1, 8).z).toBe(8);
	});
});
