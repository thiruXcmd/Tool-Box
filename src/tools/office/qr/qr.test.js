import { describe, expect, it } from "vitest";
import jsQR from "jsqr";
import { contrastRatio, darkRuns, makeMatrix, QUIET_ZONE, QrCapacityError } from "./encode";
import { decodeFallback, encodeFallback, newId, qrPayload, resolveRecord, safeUrl, validateRecord } from "./payload";
import { buildItems } from "./pdf";
import { DEFAULT_SETTINGS } from "./store";
function rec(over = {}) {
	return {
		id: "abc123def4",
		name: "Test",
		kind: "url",
		mode: "direct",
		url: "https://example.com/a?b=1",
		moduleId: "",
		refId: "",
		value: "",
		description: "",
		status: "active",
		createdBy: "me",
		createdAt: 0,
		updatedAt: 0,
		ecc: "M",
		color: "#000000",
		templateId: "",
		...over,
	};
}
/** Rasterise a matrix (with quiet zone) the way a print/PNG would, then decode it like a phone camera. */
function decode(matrix, px = 6) {
	const total = matrix.length + QUIET_ZONE * 2;
	const size = total * px;
	const data = new Uint8ClampedArray(size * size * 4).fill(255);
	for (const [r, c, len] of darkRuns(matrix))
		for (let y = (r + QUIET_ZONE) * px; y < (r + QUIET_ZONE + 1) * px; y++)
			for (let x = (c + QUIET_ZONE) * px; x < (c + QUIET_ZONE + len) * px; x++) {
				const i = (y * size + x) * 4;
				data[i] = data[i + 1] = data[i + 2] = 0;
			}
	return jsQR(data, size, size)?.data ?? null;
}
describe("encoding", () => {
	it.each(["L", "M", "Q", "H"])("round-trips text at ECC %s", (ecc) => {
		const text = "https://example.com/path?x=1&y=2";
		expect(decode(makeMatrix(text, ecc))).toBe(text);
	});
	it("round-trips unicode", () => {
		expect(decode(makeMatrix("Zażółć gęślą jaźń — 你好", "M"))).toBe("Zażółć gęślą jaźń — 你好");
	});
	it("reports oversize data clearly", () => {
		expect(() => makeMatrix("x".repeat(5e3), "H")).toThrow(QrCapacityError);
	});
	it("contrast check flags low-contrast colours", () => {
		expect(contrastRatio("#000000", "#ffffff")).toBeGreaterThan(20);
		expect(contrastRatio("#cccccc", "#ffffff")).toBeLessThan(2);
	});
});
describe("payload & routing", () => {
	it("direct url encodes the destination", () => {
		expect(qrPayload(rec(), DEFAULT_SETTINGS)).toBe("https://example.com/a?b=1");
	});
	it("direct value encodes the raw value", () => {
		expect(
			qrPayload(
				rec({
					kind: "value",
					value: "SKU-001",
				}),
				DEFAULT_SETTINGS,
			),
		).toBe("SKU-001");
	});
	it("internal module deep-links to the exact record", () => {
		const s = {
			...DEFAULT_SETTINGS,
			redirectBase: "https://tools.example.com/",
		};
		expect(
			qrPayload(
				rec({
					kind: "module",
					moduleId: "merge-pdf",
					refId: "INV 42",
				}),
				s,
			),
		).toBe("https://tools.example.com/tool/merge-pdf?ref=INV%2042");
	});
	it("redirect payload uses the unique id and carries a fallback", () => {
		const r = rec({ mode: "redirect" });
		const s = {
			...DEFAULT_SETTINGS,
			redirectBase: "https://x.test",
		};
		const p = qrPayload(r, s);
		expect(p.startsWith("https://x.test/q/abc123def4#d=")).toBe(true);
		expect(decodeFallback(p.slice(p.indexOf("#")))).toMatchObject({
			kind: "url",
			url: r.url,
		});
	});
	it("fallback survives unicode values and rejects junk", () => {
		const r = rec({
			kind: "value",
			value: "ñ 你好",
		});
		expect(decodeFallback(`#d=${encodeFallback(r)}`)?.value).toBe("ñ 你好");
		expect(decodeFallback("#d=!!!")).toBeNull();
		expect(decodeFallback("")).toBeNull();
	});
	it("blocks dangerous URL schemes", () => {
		expect(safeUrl("javascript:alert(1)")).toBeNull();
		expect(safeUrl("data:text/html,hi")).toBeNull();
		expect(safeUrl("example.com")).toBe("https://example.com/");
		expect(safeUrl("mailto:a@b.co")).toBe("mailto:a@b.co");
	});
	it("reports unavailable modules instead of failing", () => {
		expect(
			resolveRecord({
				kind: "module",
				moduleId: "no-such-tool",
				refId: "",
				url: "",
				value: "",
			}),
		).toEqual({
			type: "unavailable",
			reason: "missing-module",
		});
		expect(
			resolveRecord({
				kind: "module",
				moduleId: "qr-code-generator",
				refId: "x",
				url: "",
				value: "",
			}),
		).toMatchObject({
			type: "route",
			route: "/tool/qr-code-generator?ref=x",
		});
	});
	it("validates records", () => {
		expect(validateRecord(rec({ name: " " }))).toMatch(/name/i);
		expect(validateRecord(rec({ url: "javascript:1" }))).toMatch(/valid/i);
		expect(validateRecord(rec())).toBeNull();
	});
	it("generates unique ids", () => {
		const taken = new Set();
		for (let i = 0; i < 2e3; i++) {
			const id = newId(taken);
			expect(taken.has(id)).toBe(false);
			taken.add(id);
		}
	});
});
describe("pdf items", () => {
	it("encodes the same payload that the preview/PNG would", () => {
		const [it] = buildItems([rec()], DEFAULT_SETTINGS);
		expect(decode(makeMatrix(it.payload, "M"))).toBe(it.payload);
	});
});
