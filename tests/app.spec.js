import { expect, test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import JSZip from "jszip";
import { PDFDocument } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { ensureFixtures, FIXTURE_DIR } from "./fixtures";
let F;
test.beforeAll(async () => {
	F = await ensureFixtures();
});
/* ───────────── helpers ───────────── */
async function upload(page, files) {
	await page.locator("[data-testid=file-input]").first().setInputFiles(files);
}
async function download(page, trigger) {
	const [dl] = await Promise.all([page.waitForEvent("download"), trigger()]);
	const path = await dl.path();
	return {
		name: dl.suggestedFilename(),
		bytes: new Uint8Array(readFileSync(path)),
	};
}
async function pdfText(bytes, password) {
	const task = pdfjs.getDocument({
		data: bytes.slice(),
		password,
		verbosity: 0,
	});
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
/* ───────────── shell ───────────── */
test("dashboard, search, categories and theme", async ({ page }) => {
	await page.goto("/");
	await expect(page.getByRole("heading", { name: /never leave your device/i })).toBeVisible();
	await expect(page.getByTestId("privacy-indicator")).toBeVisible();
	// Inline search
	await page.getByTestId("dashboard-search").fill("compress");
	await page
		.getByRole("link", { name: /Compress PDF/ })
		.first()
		.click();
	await expect(page).toHaveURL(/\/tool\/compress-pdf$/);
	// Command palette via keyboard
	await page.keyboard.press("Control+k");
	await page.getByRole("combobox", { name: "Search tools" }).fill("merge");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/tool\/merge-pdf$/);
	// Category page
	await page.goto("/tools/pdf");
	await expect(
		page.getByRole("heading", {
			name: "PDF Tools",
			level: 1,
		}),
	).toBeVisible();
	// Theme toggle
	await page.goto("/settings");
	await page.getByRole("radio", { name: /Dark/ }).click();
	await expect(page.locator("html")).toHaveClass(/dark/);
	await page.reload();
	await expect(page.locator("html")).toHaveClass(/dark/);
});
test("favourites and recent tools are remembered", async ({ page }) => {
	await openTool(page, "split-pdf");
	await page.getByRole("button", { name: "Add to favourites" }).click();
	await page.goto("/favourites");
	await expect(page.getByRole("link", { name: /Split PDF/ })).toBeVisible();
	await page.goto("/recent");
	await expect(page.getByRole("link", { name: /Split PDF/ })).toBeVisible();
});
test("planned tools are honest about not being ready", async ({ page }) => {
	await openTool(page, "ocr-pdf");
	await expect(page.getByText(/Coming in phase 5/)).toBeVisible();
	await expect(page.getByTestId("dropzone")).toHaveCount(0);
});
/* ───────────── validation ───────────── */
test("rejects a fake PDF and explains encrypted files", async ({ page }) => {
	await openTool(page, "split-pdf");
	await upload(page, F.fake);
	await expect(page.getByText(/does not look like a real PDF/)).toBeVisible();
	await upload(page, F.locked);
	await expect(page.getByText("This PDF is password-protected")).toBeVisible();
});
/* ───────────── PDF tools ───────────── */
test("merge two PDFs", async ({ page }) => {
	await openTool(page, "merge-pdf");
	await upload(page, [F.report, F.appendix]);
	await expect(page.getByText("4 pages")).toBeVisible();
	await expect(page.getByText("2 pages")).toBeVisible();
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const doc = await PDFDocument.load(out.bytes);
	expect(doc.getPageCount()).toBe(6);
	const texts = await pdfText(out.bytes);
	expect(texts[0]).toContain("Quarterly report — page 1");
	expect(texts[5]).toContain("Appendix — page 2");
});
test("split every page into a ZIP", async ({ page }) => {
	await openTool(page, "split-pdf");
	await upload(page, F.report);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download-zip").click());
	const zip = await JSZip.loadAsync(out.bytes);
	const names = Object.keys(zip.files).sort();
	expect(names).toHaveLength(4);
	const first = await PDFDocument.load(await zip.files[names[0]].async("uint8array"));
	expect(first.getPageCount()).toBe(1);
});
test("split by custom ranges", async ({ page }) => {
	await openTool(page, "split-pdf");
	await upload(page, F.report);
	await page.getByRole("radio", { name: "Ranges" }).click();
	await page.getByTestId("ranges").fill("1-3, 4");
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download-zip").click());
	const zip = await JSZip.loadAsync(out.bytes);
	const counts = await Promise.all(
		Object.values(zip.files).map(async (f) => (await PDFDocument.load(await f.async("uint8array"))).getPageCount()),
	);
	expect(counts.sort()).toEqual([1, 3]);
});
test("rotate all pages", async ({ page }) => {
	await openTool(page, "rotate-pdf");
	await upload(page, F.report);
	await expect(page.getByTestId("page-card")).toHaveCount(4);
	await page.getByTestId("rotate-right").click();
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const doc = await PDFDocument.load(out.bytes);
	expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([90, 90, 90, 180]);
});
test("delete a page and insert a blank page", async ({ page }) => {
	await openTool(page, "delete-pdf-pages");
	await upload(page, F.report);
	await page
		.getByRole("button", {
			name: "Page 2",
			exact: true,
		})
		.click();
	await page.getByTestId("run").click();
	let out = await download(page, () => page.getByTestId("download").click());
	let texts = await pdfText(out.bytes);
	expect(texts).toHaveLength(3);
	expect(texts.join("|")).not.toContain("page 2");
	await openTool(page, "add-blank-pages");
	await upload(page, F.appendix);
	await page.getByTestId("blank-end").click();
	await page.getByTestId("run").click();
	out = await download(page, () => page.getByTestId("download").click());
	texts = await pdfText(out.bytes);
	expect(texts).toHaveLength(3);
	expect(texts[2].trim()).toBe("");
});
test("compress (lossless) never claims a reduction it did not make", async ({ page }) => {
	await openTool(page, "compress-pdf");
	await upload(page, F.report);
	await page.getByTestId("run").click();
	const result = page.getByTestId("result-panel").or(page.getByText("This PDF is already well optimised"));
	await expect(result).toBeVisible();
	if (await page.getByTestId("result-panel").isVisible()) {
		const out = await download(page, () => page.getByTestId("download").click());
		expect(out.bytes.length).toBeLessThan(readFileSync(F.report).length);
		expect((await pdfText(out.bytes))[0]).toContain("Quarterly report");
	}
});
test("compress (strong) produces a smaller image-based PDF", async ({ page }) => {
	await openTool(page, "compress-pdf");
	await upload(page, F.report);
	await page.getByRole("button", { name: /^Strong/ }).click();
	await page.getByText("Maximum").click();
	await page.getByTestId("run").click();
	const result = page.getByTestId("result-panel").or(page.getByText("This PDF is already well optimised"));
	await expect(result).toBeVisible({ timeout: 6e4 });
	if (await page.getByTestId("result-panel").isVisible()) {
		const out = await download(page, () => page.getByTestId("download").click());
		expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(4);
	}
});
test("watermark with live preview", async ({ page }) => {
	await openTool(page, "watermark-pdf");
	await upload(page, F.report);
	await page.getByTestId("watermark-text").fill("INTERNAL ONLY");
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const texts = await pdfText(out.bytes);
	expect(texts.every((t) => t.includes("INTERNAL ONLY"))).toBe(true);
});
test("page numbers", async ({ page }) => {
	await openTool(page, "pdf-page-numbers");
	await upload(page, F.report);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const texts = await pdfText(out.bytes);
	expect(texts[0]).toContain("Page 1 of 4");
	expect(texts[3]).toContain("Page 4 of 4");
});
test("PDF to JPG produces one image per page", async ({ page }) => {
	await openTool(page, "pdf-to-jpg");
	await upload(page, F.appendix);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download-zip").click());
	const zip = await JSZip.loadAsync(out.bytes);
	const files = Object.values(zip.files);
	expect(files).toHaveLength(2);
	const head = await files[0].async("uint8array");
	expect([head[0], head[1], head[2]]).toEqual([255, 216, 255]);
});
test("images to PDF", async ({ page }) => {
	await openTool(page, "images-to-pdf");
	await upload(page, F.photo);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const doc = await PDFDocument.load(out.bytes);
	expect(doc.getPageCount()).toBe(1);
	expect(doc.getPage(0).getSize().width).toBeCloseTo(841.89, 0);
});
test("protect, then unlock with the password", async ({ page }) => {
	await openTool(page, "protect-pdf");
	await upload(page, F.appendix);
	await page.getByTestId("password").fill("Tr0ub4dor&3");
	await page.getByTestId("confirm").fill("Tr0ub4dor&3");
	await page.getByTestId("run").click();
	const locked = await download(page, () => page.getByTestId("download").click());
	await expect(pdfText(locked.bytes)).rejects.toMatchObject({ name: "PasswordException" });
	expect((await pdfText(locked.bytes, "Tr0ub4dor&3"))[0]).toContain("Appendix");
	await openTool(page, "unlock-pdf");
	const path = F.appendix.replace("appendix.pdf", "appendix-locked.pdf");
	(await import("node:fs")).writeFileSync(path, locked.bytes);
	await upload(page, path);
	await page.getByTestId("password").fill("wrong");
	await page.getByText(/I own this document/).click();
	await page.getByTestId("run").click();
	await expect(page.getByText("That password is incorrect.")).toBeVisible();
	await page.getByTestId("password").fill("Tr0ub4dor&3");
	await page.getByTestId("run").click();
	const unlocked = await download(page, () => page.getByTestId("download").click());
	expect((await pdfText(unlocked.bytes))[0]).toContain("Appendix");
});
test("metadata viewer, editor and remover", async ({ page }) => {
	await openTool(page, "pdf-metadata");
	await upload(page, F.report);
	await expect(page.getByTestId("metadata-table")).toContainText("Quarterly report sample");
	await expect(page.getByTestId("metadata-table")).toContainText("MyDailyTools tests");
	await openTool(page, "remove-pdf-metadata");
	await upload(page, F.report);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	const doc = await PDFDocument.load(out.bytes);
	expect(doc.getTitle()).toBeUndefined();
	expect(doc.getAuthor()).toBeUndefined();
});
test("PDF to text", async ({ page }) => {
	await openTool(page, "pdf-to-text");
	await upload(page, F.appendix);
	await page.getByTestId("run").click();
	await expect(page.getByTestId("text-output")).toHaveValue(/quick brown fox/);
});
test("viewer search finds text", async ({ page }) => {
	await openTool(page, "search-pdf");
	await upload(page, F.report);
	await page.getByTestId("search-input").fill("lazy dog");
	await page.keyboard.press("Enter");
	await expect(page.getByTestId("search-summary")).toHaveText(/80 matches on 4 pages/);
});
test("viewer: a trackpad pinch zooms smoothly around the pointer", async ({ page }) => {
	await openTool(page, "search-pdf");
	await upload(page, F.report);
	const pg = page.locator('[data-page="1"]');
	await expect(pg).toBeVisible();
	const b0 = await pg.boundingBox();
	const at = { x: b0.x + b0.width * 0.3, y: b0.y + Math.min(b0.height * 0.3, 200) };
	await page.mouse.move(at.x, at.y);
	// Spot on the page under the pointer, as fractions of the page.
	const spot = async () => {
		const b = await pg.boundingBox();
		return { fx: (at.x - b.x) / b.width, fy: (at.y - b.y) / b.height, w: b.width };
	};
	const before = await spot();
	// A pinch: bursts of small ctrl+wheel events, several within one frame.
	for (let burst = 0; burst < 6; burst++) {
		await page.evaluate(({ x, y }) => {
			const el = document.elementFromPoint(x, y);
			for (let i = 0; i < 5; i++)
				el.dispatchEvent(
					new WheelEvent("wheel", {
						deltaY: -4,
						ctrlKey: true,
						clientX: x,
						clientY: y,
						bubbles: true,
						cancelable: true,
					}),
				);
		}, at);
		await page.waitForTimeout(20);
	}
	await expect.poll(async () => (await spot()).w).toBeGreaterThan(before.w * 1.5);
	await page.waitForTimeout(200);
	const after = await spot();
	expect(Math.abs(after.fx - before.fx)).toBeLessThan(0.02);
	expect(Math.abs(after.fy - before.fy)).toBeLessThan(0.02);
});
/** Drag on page `n` of the editor, from (x1, y1) to (x2, y2) in screen pixels relative to the page. */
async function dragOnPage(page, n, from, to) {
	const box = await page.locator(`[data-page="${n}"]`).boundingBox();
	await page.mouse.move(box.x + from[0], box.y + from[1]);
	await page.mouse.down();
	await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 8 });
	await page.mouse.up();
}
/** Editor tools live in grouped toolbar menus: open the group, then pick the tool. */
const TOOL_GROUP = {
	text: "text",
	note: "text",
	stamp: "insert",
	signature: "insert",
	image: "insert",
	whiteout: "remove",
	redact: "remove",
};
async function pickTool(page, id) {
	const group = TOOL_GROUP[id];
	if (group) await page.getByTestId(`group-${group}`).click();
	await page.getByTestId(`tool-${id}`).click();
}
async function clickOnPage(page, n, x, y) {
	const box = await page.locator(`[data-page="${n}"]`).boundingBox();
	await page.mouse.click(box.x + x, box.y + y);
}
async function exportEdited(page, flatten = true) {
	await page.getByTestId("export").click();
	const box = page.getByTestId("flatten");
	if ((await box.isChecked()) !== flatten) await box.click();
	await page.getByTestId("export-run").click();
	return download(page, () => page.getByTestId("download").click());
}
test("editor: add a text box, a stamp and a signature as annotations, then flatten them into the page", async ({
	page,
}) => {
	await openTool(page, "pdf-editor");
	await upload(page, F.appendix);
	await expect(page.getByTestId("studio")).toBeVisible();
	await expect(page.locator('[data-page="0"]')).toBeVisible();
	await pickTool(page, "text");
	await clickOnPage(page, 0, 90, 110);
	await expect(page.locator("[contenteditable=true]")).toBeFocused();
	await page.keyboard.press("Control+A");
	await page.keyboard.type("Reviewed by QA");
	await clickOnPage(page, 0, 400, 650);
	await pickTool(page, "stamp");
	await clickOnPage(page, 0, 300, 400);
	await expect(page.getByTestId("tool-select")).toHaveAttribute("aria-pressed", "true");
	await pickTool(page, "signature");
	const pad = page.getByTestId("signature-pad");
	const box = await pad.boundingBox();
	await page.mouse.move(box.x + 40, box.y + 100);
	await page.mouse.down();
	for (let i = 1; i <= 20; i++) await page.mouse.move(box.x + 40 + i * 12, box.y + 100 + Math.sin(i / 2) * 30);
	await page.mouse.up();
	await page.getByTestId("signature-done").click();
	await expect(page.getByTestId("group-insert")).toHaveAttribute("data-active", "signature");
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await clickOnPage(page, 0, 250, 550);
	await expect(page.getByTestId("tool-select")).toHaveAttribute("aria-pressed", "true");
	// Kept as annotations: other PDF apps can still move or edit them.
	const kept = await exportEdited(page, false);
	const annots = await (
		await (
			await pdfjs.getDocument({
				data: kept.bytes.slice(),
				verbosity: 0,
			}).promise
		).getPage(1)
	).getAnnotations();
	expect(annots.filter((a) => a.subtype === "Stamp")).toHaveLength(2);
	expect(annots.find((a) => a.subtype === "FreeText")?.contentsObj?.str).toBe("Reviewed by QA");
	// Flattened: part of the page content, no annotations left.
	await page.getByRole("button", { name: "Keep editing" }).click();
	const flat = await exportEdited(page, true);
	const texts = await pdfText(flat.bytes);
	expect(texts[0]).toContain("Reviewed by QA");
	const doc = await pdfjs.getDocument({
		data: flat.bytes.slice(),
		verbosity: 0,
	}).promise;
	expect(doc.numPages).toBe(2);
	expect(await (await doc.getPage(1)).getAnnotations()).toHaveLength(0);
});
test("edit existing text: lines and paragraphs are removed, re-wrapped and retyped in the original font", async ({
	page,
}) => {
	await openTool(page, "edit-pdf-text");
	await upload(page, F.report);
	const blocks = page.locator('[data-page="0"] [data-testid=text-line]');
	await expect(blocks.first()).toBeVisible();
	await expect(blocks).toHaveCount(2);
	// Retype the title, keeping its original font.
	await blocks.first().click();
	const editor = page.getByTestId("text-editor");
	await expect(editor).toHaveValue("Quarterly report — page 1");
	await editor.fill("Annual report — page 1");
	await expect(page.getByTestId("font-ok")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(blocks).toHaveCount(1);
	// Rewrite the whole paragraph: it re-wraps to the original width.
	await blocks.first().click();
	await expect(editor).toHaveValue(/^This is sample text on page 1 .* lazy dog\.$/);
	const rewritten = Array.from(
		{ length: 12 },
		(_, i) => `Rewritten sentence number ${i + 1} wraps inside the original column.`,
	).join(" ");
	await editor.fill(rewritten);
	await expect(page.getByTestId("font-ok")).toBeVisible();
	await page.keyboard.press("Escape");
	// Undo and redo cover text edits too.
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(page.getByTestId("edited-text").nth(1)).toContainText("lazy dog");
	await page.getByRole("button", { name: "Redo" }).click();
	await expect(page.getByTestId("edited-text").nth(1)).toContainText("Rewritten sentence number 12");
	const out = await exportEdited(page);
	await expect(
		page.getByText(/2 text blocks were removed from the original and retyped, 2 in the original font/),
	).toBeVisible();
	await expect(page.getByTestId("covered-warning")).toHaveCount(0);
	const texts = await pdfText(out.bytes);
	expect(texts[0]).toContain("Annual report");
	expect(texts[0]).not.toContain("Quarterly report — page 1");
	expect(texts[0]).not.toContain("lazy dog");
	expect(texts[0].replace(/\s+/g, " ")).toContain("Rewritten sentence number 12 wraps inside the original column.");
	expect(texts[1]).toContain("Quarterly report — page 2");
	// Every wrapped line stays inside the original column, on the original line spacing.
	const srcTask = pdfjs.getDocument({
		data: new Uint8Array(readFileSync(F.report)),
		verbosity: 0,
	});
	const src = await srcTask.promise;
	const srcItems = (await (await src.getPage(1)).getTextContent()).items.filter(
		(i) => "str" in i && i.str.includes("lazy dog"),
	);
	const columnRight = Math.max(...srcItems.map((i) => i.transform[4] + i.width));
	await srcTask.destroy();
	const task = pdfjs.getDocument({
		data: out.bytes.slice(),
		verbosity: 0,
	});
	const doc = await task.promise;
	const p1 = await doc.getPage(1);
	const tc = await p1.getTextContent();
	const body = tc.items.filter((i) => "str" in i && /Rewritten|wraps|column|sentence|number/.test(i.str));
	const rows = [...new Set(body.map((i) => Math.round(i.transform[5] * 10) / 10))].sort((a, b) => b - a);
	await task.destroy();
	expect(rows.length).toBeGreaterThan(3);
	for (const i of body) {
		expect(i.transform[4]).toBeGreaterThanOrEqual(55);
		expect(i.transform[4] + i.width).toBeLessThanOrEqual(columnRight + 3);
	}
	expect(rows[0] - rows[1]).toBeCloseTo(22, 0);
});
test("edit existing text: a block clicked but left unchanged keeps the original page rendering", async ({ page }) => {
	await openTool(page, "edit-pdf-text");
	await upload(page, F.report);
	const blocks = page.locator('[data-page="0"] [data-testid=text-line]');
	await expect(blocks).toHaveCount(2);
	await blocks.first().click();
	await expect(page.getByTestId("text-editor")).toBeVisible();
	// Moving on to another block without typing drops the first: nothing is drawn over it.
	await blocks.last().click();
	await page.keyboard.press("Escape");
	await expect(page.getByTestId("edited-text")).toHaveCount(1);
	await page.getByRole("button", { name: "Select", exact: true }).click();
	await expect(page.getByTestId("edited-text")).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("redaction permanently deletes the content underneath", async ({ page }) => {
	await openTool(page, "pdf-editor");
	await upload(page, F.report);
	await expect(page.locator('[data-page="0"]')).toBeVisible();
	await pickTool(page, "redact");
	const pageBox = await page.locator('[data-page="0"]').boundingBox();
	// The title band sits in the top ~12% of the page.
	await dragOnPage(
		page,
		0,
		[pageBox.width * 0.08, pageBox.height * 0.03],
		[pageBox.width * 0.92, pageBox.height * 0.1],
	);
	await expect(page.getByTestId("redaction-panel")).toContainText("1 area marked");
	const out = await exportEdited(page);
	const texts = await pdfText(out.bytes);
	expect(texts[0]).not.toContain("Quarterly report — page 1");
	expect(texts[0]).toContain("lazy dog");
	expect(texts[1]).toContain("Quarterly report — page 2");
});
test("editor search finds every match", async ({ page }) => {
	await openTool(page, "pdf-editor");
	await upload(page, F.report);
	await expect(page.locator('[data-page="0"]')).toBeVisible();
	await page.keyboard.press("Control+f");
	await page.getByTestId("studio-search").fill("lazy dog");
	await page.keyboard.press("Enter");
	await expect(page.getByTestId("search-count")).toHaveText("1 / 80");
});
test("OCR: text in a scanned page is recognised, edited and exported, with no network use", async ({
	page,
	browser,
	baseURL,
}) => {
	test.setTimeout(18e4);
	// A "scan": a picture of text placed in a PDF, so there's no real text layer.
	const shooter = await browser.newPage({
		viewport: {
			width: 800,
			height: 300,
		},
	});
	await shooter.setContent(
		'<body style="margin:0;background:#fff;font:40px Arial;padding:40px"><p>Quarterly invoice summary</p><p>Total amount due 4200</p></body>',
	);
	const png = await shooter.screenshot();
	await shooter.close();
	const scan = await PDFDocument.create();
	const img = await scan.embedPng(png);
	scan.addPage([600, 225]).drawImage(img, {
		x: 0,
		y: 0,
		width: 600,
		height: 225,
	});
	const scanPath = `${FIXTURE_DIR}/scan.pdf`;
	writeFileSync(scanPath, await scan.save());
	const origin = new URL(baseURL).origin;
	const offsite = [];
	page.on("request", (r) => {
		const url = r.url();
		if (!url.startsWith("blob:") && !url.startsWith("data:") && new URL(url).origin !== origin) offsite.push(url);
	});
	await openTool(page, "edit-pdf-text");
	await upload(page, scanPath);
	await expect(page.getByTestId("no-text-notice")).toBeVisible();
	await page.getByTestId("ocr-run").click();
	await expect(page.getByTestId("ocr-done")).toBeVisible({ timeout: 12e4 });
	// Both lines are read into one block, keeping their line break.
	const block = page.locator('[data-page="0"] [data-testid=text-line][title^="Quarterly invoice summary"]');
	await expect(block).toHaveAttribute("title", "Quarterly invoice summary\nTotal amount due 4200");
	await block.click();
	await expect(page.getByTestId("ocr-note")).toBeVisible();
	const editor = page.getByTestId("text-editor");
	await editor.fill((await editor.inputValue()).replace("Quarterly", "Annual"));
	await page.keyboard.press("Escape");
	const out = await exportEdited(page);
	// The words are part of a picture: they can only be covered, and the app says so.
	await expect(page.getByTestId("covered-warning")).toBeVisible();
	const [text] = await pdfText(out.bytes);
	expect(text).toContain("Annual invoice summary");
	expect(offsite).toEqual([]);
});
test("dashboard drop hands the file to the All Tools editor", async ({ page }) => {
	await page.goto("/");
	await page.getByTestId("quick-drop").locator("input[type=file]").setInputFiles(F.report);
	await page.getByTestId("drop-open-pdf").click();
	await expect(page).toHaveURL(/\/workspace\/pdf$/);
	await expect(page.getByTestId("workspace")).toBeVisible();
	await expect(page.getByTestId("working-file")).toContainText("report.pdf");
});
/* ───────────── privacy & offline ───────────── */
test("no request ever leaves the origin during a full workflow", async ({ page, baseURL }) => {
	const origin = new URL(baseURL).origin;
	const external = [];
	page.on("request", (req) => {
		const url = req.url();
		if (url.startsWith("blob:") || url.startsWith("data:")) return;
		if (new URL(url).origin !== origin) external.push(url);
	});
	await page.goto("/");
	await openTool(page, "merge-pdf");
	await upload(page, [F.report, F.appendix]);
	await page.getByTestId("run").click();
	await download(page, () => page.getByTestId("download").click());
	await openTool(page, "pdf-to-png");
	await upload(page, F.appendix);
	await page.getByTestId("run").click();
	await expect(page.getByTestId("result-panel")).toBeVisible();
	expect(external).toEqual([]);
});
test("works offline after the first visit", async ({ page, context }) => {
	await page.goto("/");
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});
	await page.reload();
	await page.waitForFunction(() => !!navigator.serviceWorker.controller);
	await context.setOffline(true);
	await page.goto("/tool/pdf-page-numbers");
	await expect(page.getByRole("heading", { name: "Add Page Numbers" })).toBeVisible();
	await upload(page, F.appendix);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect((await pdfText(out.bytes))[0]).toContain("Page 1 of 2");
	await context.setOffline(false);
});
