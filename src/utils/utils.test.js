import { describe, expect, it } from "vitest";
import { formatPageList, PageRangeError, parsePageGroups, parsePageSelection } from "./pageRange";
import { formatBytes, outputName, percentChange } from "./format";
import { readJpegOrientation } from "./image";
import { searchTools } from "./search";
import { TOOLS } from "../constants/tools";
import { TOOL_COMPONENTS } from "../tools/registry";
describe("page ranges", () => {
	it("parses groups", () => {
		expect(parsePageGroups("1-3, 5, 7-", 9).map((g) => g.pages)).toEqual([[0, 1, 2], [4], [6, 7, 8]]);
		expect(parsePageGroups("2 to 3", 5)[0]).toEqual({
			label: "2-3",
			pages: [1, 2],
		});
	});
	it("rejects invalid input with a clear message", () => {
		expect(() => parsePageGroups("0", 5)).toThrow(PageRangeError);
		expect(() => parsePageGroups("4-2", 5)).toThrow(/backwards/);
		expect(() => parsePageGroups("9", 5)).toThrow(/outside/);
		expect(() => parsePageGroups("abc", 5)).toThrow(/not a valid/);
	});
	it("builds a de-duplicated selection", () => {
		expect(parsePageSelection("3, 1-2, 2", 5)).toEqual([0, 1, 2]);
		expect(parsePageSelection("", 3)).toEqual([0, 1, 2]);
		expect(formatPageList([0, 1, 2, 4, 6, 7])).toBe("1-3, 5, 7-8");
	});
});
describe("formatting", () => {
	it("formats sizes and names", () => {
		expect(formatBytes(512)).toBe("512 B");
		expect(formatBytes(1536)).toBe("1.5 KB");
		expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
		expect(percentChange(200, 50)).toBe(-75);
		expect(outputName("My: report.final.pdf", "merged", "pdf")).toBe("My_ report.final-merged.pdf");
	});
});
describe("EXIF orientation", () => {
	it("reads the orientation tag from a JPEG APP1 segment", () => {
		// SOI, APP1(Exif, big-endian TIFF, 1 IFD entry: Orientation = 6)
		const bytes = new Uint8Array([
			255, 216, 255, 225, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0,
			6, 0, 0, 0, 0,
		]);
		expect(readJpegOrientation(bytes.buffer)).toBe(6);
		expect(readJpegOrientation(new Uint8Array([137, 80]).buffer)).toBe(1);
	});
});
describe("tool search & registry", () => {
	it("ranks exact names first and finds keywords", () => {
		expect(searchTools("merge pdf", TOOLS)[0].id).toBe("merge-pdf");
		expect(searchTools("shrink", TOOLS)[0].id).toBe("compress-pdf");
		expect(searchTools("mrege pdf", TOOLS)[0].id).toBe("merge-pdf");
		expect(searchTools("compres", TOOLS).map((t) => t.id)).toContain("compress-pdf");
		expect(searchTools("esign", TOOLS)[0].id).toBe("sign-pdf");
	});
	it("every tool marked available has a real implementation, and nothing else does", () => {
		const available = TOOLS.filter((t) => t.status === "available")
			.map((t) => t.id)
			.sort();
		expect(Object.keys(TOOL_COMPONENTS).sort()).toEqual(available);
	});
	it("has unique ids", () => {
		expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
	});
});
