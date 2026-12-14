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
}
/** Reads the preview canvas pixels and decodes them exactly like a phone camera would. */
async function scanPreview(page) {
	await page.waitForTimeout(800);
	const px = await page.evaluate(() => {
		const c = document.querySelector("[role=dialog] [data-testid=pdf-preview] canvas");
		const { width, height } = c;
		return {
			width,
			height,
			data: Array.from(c.getContext("2d").getImageData(0, 0, width, height).data),
		};
	});
	return jsQR(new Uint8ClampedArray(px.data), px.width, px.height)?.data ?? null;
}
async function create(page, name, url) {
	await page.getByTestId("qr-name").fill(name);
	await page.getByTestId("qr-url").fill(url);
	await page.getByTestId("qr-save").click();
}
test("create a direct URL code; the exported PDF preview scans back to the URL", async ({ page }) => {
	await open(page);
	await page.getByRole("radio", { name: /Direct/ }).click();
	await page.getByTestId("qr-name").fill("Docs link");
	await page.getByTestId("qr-url").fill("https://example.com/docs?x=1");
	await page.getByTestId("qr-preview-pdf").click();
	await expect(page.getByRole("dialog").getByTestId("pdf-preview").locator("canvas")).toBeVisible();
	expect(await scanPreview(page)).toBe("https://example.com/docs?x=1");
});
test("downloads: PDF is A4 and valid, PNG is a high-resolution image", async ({ page }) => {
	await open(page);
	await page.getByRole("radio", { name: /Direct/ }).click();
	await page.getByTestId("qr-name").fill("Asset 42");
	await page.getByRole("radio", { name: "Custom value" }).click();
	await page.getByTestId("qr-value").fill("ASSET-42");
	const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByTestId("qr-download-pdf").click()]);
	expect(pdf.suggestedFilename()).toBe("Asset-42.pdf");
	const doc = await PDFDocument.load(readFileSync(await pdf.path()));
	expect(doc.getPageCount()).toBe(1);
	expect(Math.round(doc.getPage(0).getWidth())).toBe(595);
	const [png] = await Promise.all([page.waitForEvent("download"), page.getByTestId("qr-download-png").click()]);
	const buf = readFileSync(await png.path());
	expect(buf.readUInt32BE(16)).toBeGreaterThanOrEqual(1500);
});
test("management: save, search, filter, disable, delete", async ({ page }) => {
	await open(page);
	await create(page, "Alpha door", "https://alpha.test");
	await page.getByTestId("tab-create").click();
	await page
		.getByRole("button", {
			name: "New",
			exact: true,
		})
		.click();
	await create(page, "Beta gate", "https://beta.test");
	await page.getByTestId("tab-library").click();
	await expect(page.getByTestId("qr-row")).toHaveCount(2);
	await page.getByTestId("qr-search").fill("beta");
	await expect(page.getByTestId("qr-row")).toHaveCount(1);
	await page.getByTestId("qr-search").fill("");
	await page
		.getByRole("button", { name: /Status: active/ })
		.first()
		.click();
	await page.getByRole("combobox", { name: "Status" }).selectOption("disabled");
	await expect(page.getByTestId("qr-row")).toHaveCount(1);
	await page.getByRole("combobox", { name: "Status" }).selectOption("all");
	await page.getByRole("button", { name: /^Delete Alpha door/ }).click();
	await page.getByTestId("confirm-delete").click();
	await expect(page.getByTestId("qr-row")).toHaveCount(1);
});
test("redirect codes: edit destination without reprinting; disabled/deleted/unknown show a message", async ({
	page,
	context,
}) => {
	await open(page);
	await create(page, "Lobby", "https://one.invalid/");
	const id = await page
		.locator(".font-mono", { hasText: /^[a-z0-9]{10}$/ })
		.first()
		.innerText();
	const payload = await page.getByText("Encoded content").locator("..").innerText();
	expect(payload).toContain(`/q/${id}#d=`);
	// Re-point the code at an internal module + exact record: same printed code, new destination.
	await page.getByRole("radio", { name: "Internal module" }).click();
	await page.getByLabel("Linked module").selectOption("merge-pdf");
	await page.getByLabel(/Record \/ reference ID/).fill("INV-7");
	await page.getByTestId("qr-save").click();
	await page.goto(`/q/${id}`);
	await expect(page).toHaveURL(/\/tool\/merge-pdf\?ref=INV-7$/);
	// Disabled → friendly message, not an error page.
	await page.goto("/tool/qr-code-generator");
	await page.getByTestId("tab-library").click();
	await page.getByRole("button", { name: /Status: active/ }).click();
	await page.goto(`/q/${id}`);
	await expect(page.getByText("switched off")).toBeVisible();
	// Deleted.
	await page.goto("/tool/qr-code-generator");
	await page.getByTestId("tab-library").click();
	await page.getByRole("button", { name: /^Delete Lobby/ }).click();
	await page.getByTestId("confirm-delete").click();
	await page.goto(`/q/${id}`);
	await expect(page.getByText("has been deleted")).toBeVisible();
	// Unknown id, and unknown id carrying only a link-borne destination (must ask first, never auto-redirect).
	await page.goto("/q/zzzzzzzzzz");
	await expect(page.getByText("isn’t available here")).toBeVisible();
	const fresh = await context.newPage();
	await fresh.goto(
		"/q/qqqqqqqqqq#d=" +
			Buffer.from(
				JSON.stringify({
					k: "value",
					v: "hello 42",
				}),
			).toString("base64url"),
	);
	await expect(fresh.getByTestId("qr-value-out")).toHaveText("hello 42");
	await fresh.goto(
		"/q/qqqqqqqqqq#d=" +
			Buffer.from(
				JSON.stringify({
					k: "url",
					u: "javascript:alert(1)",
				}),
			).toString("base64url"),
	);
	await expect(fresh.getByText("isn’t available here")).toBeVisible();
	await fresh.goto(
		"/q/qqqqqqqqqq#d=" +
			Buffer.from(
				JSON.stringify({
					k: "module",
					m: "no-such-tool",
				}),
			).toString("base64url"),
	);
	await expect(fresh.getByText("isn’t available here")).toBeVisible();
});
