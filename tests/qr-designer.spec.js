import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import jsQR from "jsqr";
import { PDFDocument } from "@cantoo/pdf-lib";
test.use({ deviceScaleFactor: 2 });
async function open(page) {
	await page.goto("/tool/qr-code-generator");
	await page.evaluate(() =>
		Object.keys(localStorage)
			.filter((k) => k.startsWith("mdt:qr:"))
			.forEach((k) => localStorage.removeItem(k)),
	);
	await page.reload();
	await expect(page.getByTestId("qr-name")).toBeVisible();
	await page.getByTestId("tab-designer").click();
	await expect(page.getByTestId("designer-list")).toBeVisible();
}
/** Decode QR codes from a rendered preview canvas, scanning each grid cell on its own. */
async function scanCanvas(page, cols, rows) {
	const px = await page.evaluate(() => {
		const c = document.querySelector("[role=dialog] [data-testid=pdf-preview] canvas");
		return {
			width: c.width,
			height: c.height,
			data: Array.from(c.getContext("2d").getImageData(0, 0, c.width, c.height).data),
		};
	});
	const found = [];
	const cw = Math.floor(px.width / cols),
		ch = Math.floor(px.height / rows);
	for (let r = 0; r < rows; r++)
		for (let c = 0; c < cols; c++) {
			const cell = new Uint8ClampedArray(cw * ch * 4);
			for (let y = 0; y < ch; y++)
				cell.set(
					new Uint8ClampedArray(
						px.data.slice(((r * ch + y) * px.width + c * cw) * 4, ((r * ch + y) * px.width + c * cw + cw) * 4),
					),
					y * cw * 4,
				);
			const hit = jsQR(cell, cw, ch);
			if (hit) found.push(hit.data);
		}
	return found;
}
/** Extra fields only appear once the chosen template prints them, so pick the template first. */
async function addDirectCode(page, name, value, extra = {}, template) {
	await page.getByTestId("tab-create").click();
	await page.getByRole("radio", { name: /Direct/ }).click();
	await page.getByTestId("qr-name").fill(name);
	await page.getByRole("radio", { name: "Custom value" }).click();
	await page.getByTestId("qr-value").fill(value);
	if (template) await page.getByTestId("qr-template").selectOption({ label: template });
	for (const [id, v] of Object.entries(extra)) await page.getByTestId(id).fill(v);
}
test("starters are seeded, editable and can be duplicated, renamed, defaulted and deleted", async ({ page }) => {
	await open(page);
	for (const n of [
		"Corporate QR Label",
		"Equipment / Asset Label",
		"Inspection QR Label",
		"Minimal QR Label",
		"Multiple QR Sticker Sheet",
	])
		await expect(page.getByRole("heading", { name: n })).toBeVisible();
	await page.getByRole("button", { name: "Duplicate Minimal QR Label" }).click();
	await expect(page.getByRole("heading", { name: "Minimal QR Label (copy)" })).toBeVisible();
	await page.getByRole("button", { name: "Rename Minimal QR Label (copy)" }).click();
	await page.getByTestId("rename-input").fill("Door sign");
	await page.getByTestId("rename-confirm").click();
	await expect(page.getByRole("heading", { name: "Door sign" })).toBeVisible();
	await page.getByRole("button", { name: "Make Door sign the default" }).click();
	await expect(page.getByText("Default", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Delete Door sign" }).click();
	await page.getByTestId("confirm-delete").click();
	await expect(page.getByRole("heading", { name: "Door sign" })).toHaveCount(0);
});
test("build from scratch: drag in elements, move, resize, style, undo, save, reopen", async ({ page }) => {
	await open(page);
	await page.getByTestId("design-new").click();
	await page.getByTestId("new-name").fill("My label");
	await page.getByTestId("design-create-confirm").click();
	await expect(page.getByTestId("designer-editor")).toBeVisible();
	await expect(page.getByTestId("save-state")).toHaveText(/All changes saved/);
	// Drag the QR code from the palette onto the canvas.
	const canvas = page.getByTestId("design-canvas");
	await page.getByTestId("palette-qr").dragTo(canvas, {
		targetPosition: {
			x: 200,
			y: 250,
		},
	});
	await expect(page.locator("[data-el-type=qr]")).toHaveCount(1);
	await expect(page.getByTestId("save-state")).toHaveText(/Unsaved changes/);
	// Resize via the properties panel (QR stays square), then via a handle.
	await page.getByTestId("prop-qr-size").fill("60");
	await page.getByTestId("prop-qr-size").blur();
	await expect(page.getByTestId("prop-w")).toHaveValue("60");
	const qr = page.locator("[data-el-type=qr]");
	const before = await qr.boundingBox();
	const h = await page.getByTestId("handle-se").boundingBox();
	await page.mouse.move(h.x + 5, h.y + 5);
	await page.mouse.down();
	await page.mouse.move(h.x + 45, h.y + 45, { steps: 6 });
	await page.mouse.up();
	const after = await qr.boundingBox();
	expect(after.width).toBeGreaterThan(before.width + 10);
	expect(Math.abs(after.width - after.height)).toBeLessThan(1.5);
	// Move by dragging the element.
	const pos0 = await qr.boundingBox();
	await page.mouse.move(pos0.x + 30, pos0.y + 30);
	await page.mouse.down();
	await page.mouse.move(pos0.x + 80, pos0.y + 70, { steps: 6 });
	await page.mouse.up();
	const pos1 = await qr.boundingBox();
	expect(pos1.x).toBeGreaterThan(pos0.x + 20);
	// Add a title bound to data and style it.
	await page.getByTestId("palette-title").click();
	await expect(page.locator("[data-el-type=text]")).toHaveCount(1);
	await page.getByTestId("prop-fontsize").fill("30");
	await page.getByTestId("prop-fontsize").blur();
	await page.getByTestId("prop-bold").click();
	await expect(page.getByTestId("prop-text")).toHaveValue("{{qr_title}}");
	// Undo / redo
	await page.getByTestId("designer-undo").click();
	await page.getByTestId("designer-redo").click();
	await page.getByTestId("designer-save").click();
	await expect(page.getByTestId("save-state")).toHaveText(/All changes saved/);
	// Back to the list, reload, reopen: layout persisted.
	await page.getByTestId("designer-back").click();
	await page.reload();
	await page.getByTestId("tab-designer").click();
	await page.getByRole("button", { name: "Edit My label" }).first().click();
	await expect(page.locator("[data-el-type=qr]")).toHaveCount(1);
	await expect(page.locator("[data-el-type=text]")).toHaveCount(1);
});
test("leaving with unsaved changes asks first", async ({ page }) => {
	await open(page);
	await page.getByTestId("design-new").click();
	await page.getByTestId("design-create-confirm").click();
	await page.getByTestId("palette-qr").click();
	await page.getByTestId("designer-back").click();
	await expect(page.getByTestId("discard-changes")).toBeVisible();
	await page.getByTestId("discard-changes").click();
	await expect(page.getByTestId("designer-list")).toBeVisible();
});
test("designed template exports real data and the QR scans back", async ({ page }) => {
	await open(page);
	await addDirectCode(
		page,
		"Pump P-101",
		"ASSET-0042",
		{
			"qr-department": "Maintenance",
			"qr-location": "Tower A",
		},
		"Equipment / Asset Label",
	);
	await page.getByTestId("qr-preview-pdf").click();
	await expect(page.getByRole("dialog").getByTestId("pdf-preview").locator("canvas")).toBeVisible();
	await page.waitForTimeout(1200);
	expect(await scanCanvas(page, 1, 1)).toEqual(["ASSET-0042"]);
	const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-download").click()]);
	const doc = await PDFDocument.load(readFileSync(await dl.path()));
	expect(doc.getPageCount()).toBe(1);
	expect([Math.round(doc.getPage(0).getWidth()), Math.round(doc.getPage(0).getHeight())]).toEqual([595, 420]);
	const [png] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-png").click()]);
	expect(readFileSync(await png.path()).readUInt32BE(16)).toBeGreaterThan(1e3);
});
test("sticker sheet: one code fills a 3×4 sheet of scannable labels", async ({ page }) => {
	await open(page);
	await addDirectCode(page, "Shelf", "SHELF-7");
	await page.getByLabel("PDF template").selectOption({ label: "Multiple QR Sticker Sheet" });
	await page.getByTestId("qr-preview-pdf").click();
	await expect(page.getByRole("dialog").getByTestId("pdf-preview").locator("canvas")).toBeVisible();
	await page.waitForTimeout(1500);
	expect(await scanCanvas(page, 3, 4)).toEqual(Array(12).fill("SHELF-7"));
});
test("grid preset change in the designer rescales the design and reports label size", async ({ page }) => {
	await open(page);
	await page.getByRole("button", { name: "Edit Corporate QR Label" }).click();
	await page.getByTestId("design-canvas").click({
		position: {
			x: 2,
			y: 2,
		},
	});
	await page.getByTestId("layout-preset").selectOption("4");
	await expect(page.getByTestId("cell-size")).toContainText("4 labels per page");
	await expect(page.getByTestId("issue-count")).toHaveText("No layout warnings");
	await page.getByTestId("layout-preset").selectOption("12");
	await expect(page.getByTestId("cell-size")).toContainText("12 labels per page");
	await page.getByTestId("grid-cols").fill("9");
	await page.getByTestId("grid-cols").blur();
	await expect(page.getByTestId("issues")).toBeVisible();
});
test("actual QR data previews in the designer and unsafe text is neutralised", async ({ page }) => {
	await open(page);
	await addDirectCode(page, "Gen 2", "G-2", { "qr-department": "Electrical" }, "Equipment / Asset Label");
	await page.getByTestId("qr-save").click();
	await page.getByTestId("tab-designer").click();
	await page.getByRole("button", { name: "Edit Equipment / Asset Label" }).click();
	await page.getByTestId("preview-source").selectOption({ label: "Gen 2" });
	await expect(page.getByTestId("design-canvas")).toContainText("Gen 2");
	await expect(page.getByTestId("design-canvas")).toContainText("Department: Electrical");
	await page.getByTestId("palette-custom").click();
	await page.getByTestId("prop-text").fill("<img src=x onerror=alert(1)>Hello");
	await expect(page.getByTestId("design-canvas").locator("img[src=x]")).toHaveCount(0);
	await expect(page.getByTestId("prop-text")).toHaveValue("Hello");
});
