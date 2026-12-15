import { describe, expect, it } from "vitest";
import { keyZoom, wheelFactor, ZOOM_STEP } from "./useFileZoom";

describe("file zoom input", () => {
	it("steps once per mouse-wheel notch and follows trackpad pinches smoothly", () => {
		expect(wheelFactor(-100)).toBe(ZOOM_STEP);
		expect(wheelFactor(100)).toBe(1 / ZOOM_STEP);
		expect(wheelFactor(-3, 1)).toBe(ZOOM_STEP); // line mode (Firefox)
		expect(wheelFactor(-10)).toBeCloseTo(Math.exp(0.1));
		expect(wheelFactor(0)).toBe(1);
	});

	it("recognises Ctrl/⌘ + = − 0 and ignores other keys", () => {
		expect(keyZoom({ ctrlKey: true, key: "=" })).toBe(ZOOM_STEP);
		expect(keyZoom({ metaKey: true, key: "+" })).toBe(ZOOM_STEP);
		expect(keyZoom({ ctrlKey: true, key: "-" })).toBe(1 / ZOOM_STEP);
		expect(keyZoom({ ctrlKey: true, key: "x", code: "NumpadSubtract" })).toBe(1 / ZOOM_STEP);
		expect(keyZoom({ ctrlKey: true, key: "0" })).toBe("reset");
		expect(keyZoom({ key: "=" })).toBeNull();
		expect(keyZoom({ ctrlKey: true, key: "z" })).toBeNull();
		expect(keyZoom({ ctrlKey: true, altKey: true, key: "=" })).toBeNull();
	});
});
