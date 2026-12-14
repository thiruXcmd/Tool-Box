/**
 * Smoke tests for the PDF tools that app.spec.js does not exercise: each runs the tool on a real
 * file and checks the downloaded output, not just that the UI responds.
 */
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { PDFDocument } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { ensureFixtures } from "./fixtures";

let F;
test.beforeAll(async () => {
	F = await ensureFixtures();
});

async function upload(page, files) {
	await page.locator("[data-testid=file-input]").first().setInputFiles(files);
}
async function download(page, trigger) {
	const [dl] = await Promise.all([page.waitForEvent("download"), trigger()]);
	return { name: dl.suggestedFilename(), bytes: new Uint8Array(readFileSync(await dl.path())) };
}
async function pdfText(bytes) {
	const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
	const doc = await task.promise;
	const out = [];
	for (let n = 1; n <= doc.numPages; n++) {
		const tc = await (await doc.getPage(n)).getTextContent();
		out.push(tc.items.map((i) => ("str" in i ? i.str : "")).join(" "));
	}
	await task.destroy();
	return out;
}
async function openTool(page, id) {
	await page.goto(`/tool/${id}`);
	await expect(page.locator("h1").first()).toBeVisible();
}
const pageButton = (page, n) => page.getByRole("button", { name: `Page ${n}`, exact: true });

test("extract pages keeps only the chosen pages, in order", async ({ page }) => {
	await openTool(page, "extract-pdf-pages");
	await upload(page, F.report);
	await pageButton(page, 2).click();
	await pageButton(page, 4).click();
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(2);
	const texts = await pdfText(out.bytes);
	expect(texts[0]).toContain("Quarterly report — page 2");
	expect(texts[1]).toContain("Quarterly report — page 4");
});

test("extract pages as separate PDFs gives a ZIP with one file per page", async ({ page }) => {
	await openTool(page, "extract-pdf-pages");
	await upload(page, F.report);
	await pageButton(page, 1).click();
	await pageButton(page, 3).click();
	await page.getByLabel("Each page as a separate PDF").check();
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download-zip").click());
	const zip = await JSZip.loadAsync(out.bytes);
	expect(Object.keys(zip.files)).toHaveLength(2);
});

test("duplicate pages puts each copy right after its original", async ({ page }) => {
	await openTool(page, "duplicate-pdf-pages");
	await upload(page, F.appendix);
	await pageButton(page, 1).click();
	await page.getByRole("button", { name: "Duplicate", exact: false }).first().click();
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const texts = await pdfText(out.bytes);
	expect(texts).toHaveLength(3);
	expect(texts[0]).toContain("Appendix — page 1");
	expect(texts[1]).toContain("Appendix — page 1");
	expect(texts[2]).toContain("Appendix — page 2");
});

test("rearrange pages: reverse order", async ({ page }) => {
	await openTool(page, "rearrange-pdf-pages");
	await upload(page, F.appendix);
	await expect(page.getByTestId("page-card")).toHaveCount(2);
	await page.getByRole("button", { name: "Reverse order" }).click();
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const texts = await pdfText(out.bytes);
	expect(texts[0]).toContain("Appendix — page 2");
	expect(texts[1]).toContain("Appendix — page 1");
});

test("header & footer: default template stamps the file name and page x of y", async ({ page }) => {
	await openTool(page, "pdf-header-footer");
	await upload(page, F.report);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const texts = await pdfText(out.bytes);
	expect(texts[0]).toContain("report");
	expect(texts[0]).toContain("Page 1 of 4");
	expect(texts[3]).toContain("Page 4 of 4");
});

test("PDF to A4 resizes every page to A4", async ({ page }) => {
	await openTool(page, "pdf-to-a4");
	await upload(page, F.report);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const doc = await PDFDocument.load(out.bytes);
	expect(doc.getPageCount()).toBe(4);
	for (const p of doc.getPages()) {
		const [w, h] = [p.getWidth(), p.getHeight()].sort((a, b) => a - b);
		expect([Math.round(w), Math.round(h)]).toEqual([595, 842]);
	}
});

test("resize pages to US Letter", async ({ page }) => {
	await openTool(page, "resize-pdf");
	await upload(page, F.appendix);
	await page.getByLabel("Paper").selectOption({ label: "US Letter" });
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const doc = await PDFDocument.load(out.bytes);
	const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()].sort((a, b) => a - b);
	expect([Math.round(w), Math.round(h)]).toEqual([612, 792]);
});

test("PDF to WebP produces one valid WebP per page", async ({ page }) => {
	await openTool(page, "pdf-to-webp");
	await upload(page, F.appendix);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download-zip").click());
	const zip = await JSZip.loadAsync(out.bytes);
	const files = Object.values(zip.files);
	expect(files).toHaveLength(2);
	const head = Buffer.from(await files[0].async("uint8array"));
	expect(head.subarray(0, 4).toString()).toBe("RIFF");
	expect(head.subarray(8, 12).toString()).toBe("WEBP");
});
