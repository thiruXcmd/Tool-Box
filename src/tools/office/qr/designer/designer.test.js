import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildValues, invalidPlaceholders, sampleItems, substitute, SAMPLE_BRANDING } from "./data";
import { designIssues, loadMetrics, resolveElements } from "./layout";
import {
	blankTemplate,
	cleanText,
	geometry,
	normalizeTemplate,
	presetGrid,
	rescaleElements,
	makeText,
	makeQr,
} from "./model";
import { exportIssues, generateDesignPdf } from "./renderPdf";
import { buildStarter, STARTERS } from "./starters";
const now = new Date(2026, 11, 7);
const opts = {
	branding: SAMPLE_BRANDING,
	now,
};
describe("placeholders", () => {
	it("substitutes values once, without re-scanning", () => {
		const r = substitute("{{qr_title}} / {{ reference_number }}", {
			qr_title: "{{location}}",
			reference_number: "EQ-001",
			location: "X",
		});
		expect(r.text).toBe("{{location}} / EQ-001");
		expect(r.missing).toBe(false);
	});
	it("flags missing and unknown placeholders", () => {
		expect(substitute("Ref {{department}}", { department: "" }).missing).toBe(true);
		expect(invalidPlaceholders("{{qr_title}} {{nope}} {{company_logo}}")).toEqual(["nope", "company_logo"]);
	});
	it("builds values from a record", () => {
		const v = buildValues(sampleItems(1)[0], SAMPLE_BRANDING, now);
		expect(v.reference_number).toBe("EQ-001");
		expect(v.generated_date).toBe("07 Dec 2026");
		expect(v.expiry_date).toBe("31 Dec 2027");
		expect(v.company_name).toBe("Acme Industries");
	});
});
describe("model", () => {
	it("sanitises text", () => {
		expect(cleanText("a<script>alert(1)</script>b\x07c")).toBe("aalert(1)bc");
	});
	it("repairs hostile json", () => {
		const t = normalizeTemplate({
			id: "x",
			name: "<b>n</b>",
			page: { size: "bogus" },
			elements: [
				{
					type: "text",
					x: "a",
					w: -5,
					color: "red",
					text: "<img onerror=x>hi",
				},
				{
					type: "image",
					src: "javascript:alert(1)",
				},
				{ type: "evil" },
				null,
			],
		});
		expect(t.name).toBe("n");
		expect(t.page.size).toBe("a4");
		expect(t.elements).toHaveLength(2);
		expect(t.elements[0]).toMatchObject({
			x: 0,
			w: 1,
			color: "#111827",
			text: "hi",
		});
		expect(t.elements[1].src).toBe("");
		expect(normalizeTemplate({ id: "../bad" })).toBeNull();
	});
	it("computes grid geometry", () => {
		const t = buildStarter("sheet");
		const g = geometry(t);
		expect(g.perPage).toBe(12);
		expect(g.cell.w).toBeCloseTo(60.67, 1);
		expect(g.cell.h).toBeCloseTo(66.25, 2);
		expect(g.overflow).toBe(false);
	});
	it("presets swap on landscape", () => {
		expect(presetGrid(6, false)).toEqual({
			cols: 2,
			rows: 3,
		});
		expect(presetGrid(6, true)).toEqual({
			cols: 3,
			rows: 2,
		});
	});
	it("rescaling keeps QR codes square", () => {
		const els = rescaleElements(
			[makeQr([0, 0, 100, 100]), makeText("t", "x", [0, 0, 100, 10])],
			{
				w: 100,
				h: 100,
			},
			{
				w: 50,
				h: 100,
			},
		);
		expect(els[0].w).toBe(els[0].h);
		expect(els[1].w).toBe(50);
	});
});
describe("starters", () => {
	it("has five editable, in-bounds starters with no warnings that matter", async () => {
		expect(STARTERS).toHaveLength(5);
		await loadMetrics();
		for (const s of STARTERS) {
			const t = buildStarter(s.key);
			const bad = designIssues(t, SAMPLE_BRANDING).filter((i) => i.level !== "info");
			expect(bad, s.name + ": " + bad.map((b) => b.message).join("; ")).toEqual([]);
		}
	});
	it("every starter renders to a PDF with the right page size", async () => {
		for (const s of STARTERS) {
			const t = buildStarter(s.key);
			const pdf = await PDFDocument.load(await generateDesignPdf(sampleItems(1), t, opts));
			const { width, height } = pdf.getPage(0).getSize();
			if (s.key === "equipment") expect([Math.round(width), Math.round(height)]).toEqual([595, 420]);
			else expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
		}
	});
});
describe("export", () => {
	it("adds pages automatically", async () => {
		const t = buildStarter("sheet");
		expect((await PDFDocument.load(await generateDesignPdf(sampleItems(12), t, opts))).getPageCount()).toBe(1);
		expect((await PDFDocument.load(await generateDesignPdf(sampleItems(13), t, opts))).getPageCount()).toBe(2);
		expect((await PDFDocument.load(await generateDesignPdf(sampleItems(30), t, opts))).getPageCount()).toBe(3);
	});
	it("one code fills a sheet, unless disabled", async () => {
		const t = buildStarter("sheet");
		const one = sampleItems(1);
		const a = await generateDesignPdf(one, t, opts);
		const b = await generateDesignPdf(
			one,
			{
				...t,
				grid: {
					...t.grid,
					repeatSingle: false,
				},
			},
			opts,
		);
		expect(a.length).toBeGreaterThan(b.length);
	});
	it("rejects a grid that does not fit", async () => {
		const t = buildStarter("sheet");
		t.grid.cols = 12;
		t.grid.gapX = 30;
		await expect(generateDesignPdf(sampleItems(1), t, opts)).rejects.toThrow(/does not fit/);
	});
	it("hides missing fields or shows the fallback", async () => {
		await loadMetrics();
		const base = makeText("d", "Dept: {{department}}", [0, 0, 50, 10]);
		const item = sampleItems(1)[0];
		item.record.department = "";
		const v = buildValues(item, SAMPLE_BRANDING, now);
		expect(resolveElements([base], v, SAMPLE_BRANDING).items).toHaveLength(0);
		const fb = resolveElements(
			[
				{
					...base,
					onMissing: "fallback",
					fallback: "N/A",
				},
			],
			v,
			SAMPLE_BRANDING,
		);
		expect(fb.items).toHaveLength(1);
		expect(fb.items[0].kind === "text" && fb.items[0].layout.lines).toEqual(["N/A"]);
	});
	it("reports truncated text and overlaps", async () => {
		const t = blankTemplate("t");
		t.elements = [
			makeText("desc", "{{description}}", [0, 0, 20, 4], {
				fontSize: 20,
				autoFit: false,
			}),
			makeQr([5, 0, 30, 30]),
		];
		const it = sampleItems(2);
		const issues = await exportIssues(t, it, opts);
		expect(issues.some((i) => /cut off/.test(i.message))).toBe(true);
		expect(issues.some((i) => /overlaps/.test(i.message))).toBe(true);
	});
	it("survives non-Latin text and long data", async () => {
		const t = buildStarter("corporate");
		const it = sampleItems(1);
		it[0].record.name = "你好 ✓ " + "x".repeat(400);
		it[0].record.description = "line\n".repeat(60);
		expect(new TextDecoder().decode((await generateDesignPdf(it, t, opts)).slice(0, 5))).toBe("%PDF-");
	});
});
