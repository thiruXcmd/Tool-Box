import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ensureFixtures } from "./fixtures";

let F;
test.beforeAll(async () => {
	F = await ensureFixtures();
});

async function upload(page, files) {
	await page.locator("[data-testid=file-input]").first().setInputFiles(files);
}

test("All Tools opens one editor per type; Categories keep individual tools", async ({ page }) => {
	await page.goto("/tools");
	await expect(page.getByRole("heading", { name: "All Tools", level: 1 })).toBeVisible();
	await expect(page.getByTestId("editor-pdf")).toBeVisible();
	await expect(page.getByTestId("editor-image")).toBeVisible();
	await page.getByTestId("editor-pdf").click();
	await expect(page).toHaveURL(/\/workspace\/pdf$/);
	await expect(page.getByTestId("workspace")).toBeVisible();
	await expect(page.getByTestId("ws-merge-pdf")).toBeVisible();
	await expect(page.getByTestId("ws-protect-pdf")).toBeVisible();

	// Categories still list each tool and open it on its own page.
	await page
		.getByLabel("Main navigation")
		.getByRole("link", { name: /PDF Tools/ })
		.click();
	await expect(page).toHaveURL(/\/tools\/pdf$/);
	await expect(page.getByRole("heading", { name: "PDF Tools", level: 1 })).toBeVisible();
	await page.getByText("Pages & organize").click();
	await page
		.getByRole("link", { name: /Split PDF/ })
		.first()
		.click();
	await expect(page).toHaveURL(/\/tool\/split-pdf$/);
});

test("PDF workspace keeps one working file across functions and chains results", async ({ page }) => {
	await page.goto("/workspace/pdf");
	await upload(page, F.report);
	// Opening a file lands in the full editor.
	await expect(page.getByTestId("studio")).toBeVisible();
	await expect(page.getByTestId("working-file")).toContainText("report.pdf");

	// Another function opens the same file without asking for it again.
	await page.getByTestId("ws-watermark-pdf").click();
	await expect(page.getByText("report.pdf").first()).toBeVisible();
	await expect(page.getByTestId("dropzone")).toHaveCount(0);
	await page.getByTestId("run").click();
	await expect(page.getByTestId("result-panel")).toBeVisible();

	// Carry the result forward: it becomes the working file.
	await page.getByTestId("continue-editing").click();
	await expect(page.getByTestId("working-file")).toContainText("watermarked");

	await page.getByTestId("ws-compress-pdf").click();
	await expect(page.getByTestId("dropzone")).toHaveCount(0);
	await expect(page.getByTestId("run")).toBeEnabled();

	// The working file can be downloaded at any point.
	const [dl] = await Promise.all([
		page.waitForEvent("download"),
		page.getByTestId("working-file").getByRole("button", { name: "Download" }).click(),
	]);
	expect(dl.suggestedFilename()).toContain("watermarked");
	expect(
		readFileSync(await dl.path())
			.subarray(0, 4)
			.toString(),
	).toBe("%PDF");
});

test("a file dropped on the dashboard opens in the All Tools editor, not a category tool", async ({ page }) => {
	await page.goto("/");
	await page.getByTestId("quick-drop").locator("input[type=file]").setInputFiles(F.report);
	// Only the editor is offered, not its individual functions.
	const drop = page.getByTestId("quick-drop");
	await expect(drop.getByRole("button")).toHaveText([/PDF Editor/, /Clear/]);
	await page.getByTestId("drop-open-pdf").click();
	await expect(page).toHaveURL(/\/workspace\/pdf$/);
	await expect(page.getByTestId("studio")).toBeVisible();
	await expect(page.getByTestId("working-file")).toContainText("report.pdf");

	// An image goes to the Image Editor only.
	await page.goto("/");
	await page.getByTestId("quick-drop").locator("input[type=file]").setInputFiles(F.photo);
	await expect(drop.getByRole("button")).toHaveText([/Image Editor/, /Clear/]);
	await page.getByTestId("drop-open-image").click();
	await expect(page).toHaveURL(/\/workspace\/image$/);
	await expect(page.getByTestId("editor-canvas")).toBeVisible();
	await expect(page.getByTestId("working-file")).toContainText("photo.png");

	// Opening an editor directly, with nothing handed over, still shows its landing page.
	await page.goto("/workspace/pdf");
	await expect(page.getByTestId("working-file")).toHaveCount(0);
	await expect(page.getByTestId("dropzone")).toBeVisible();
});

test("Image workspace shares the image between functions", async ({ page }) => {
	await page.goto("/workspace/image");
	await upload(page, F.photo);
	// Opens on the default function, OCR.
	await expect(page.getByTestId("ocr-preview")).toBeVisible();
	await expect(page.getByTestId("working-file")).toContainText("photo.png");
	await page.getByTestId("ws-image-resizer").click();
	await expect(page.getByText("photo.png").first()).toBeVisible();
	await expect(page.getByTestId("run")).toBeEnabled();
});

test("Image workspace opens several images; multi-image functions get them all, single-image ones the first", async ({
	page,
}) => {
	await page.goto("/");
	const make = (label) =>
		page.evaluate(async (label) => {
			const c = document.createElement("canvas");
			c.width = 600;
			c.height = 120;
			const ctx = c.getContext("2d");
			ctx.fillStyle = "#fff";
			ctx.fillRect(0, 0, 600, 120);
			ctx.fillStyle = "#111";
			ctx.font = "36px Arial";
			ctx.fillText(label, 30, 75);
			const blob = await new Promise((r) => c.toBlob(r, "image/png"));
			return [...new Uint8Array(await blob.arrayBuffer())];
		}, label);
	const files = [];
	for (const label of ["Alpha page one", "Bravo page two", "Charlie page three"])
		files.push({
			name: `${label.split(" ")[0].toLowerCase()}.png`,
			mimeType: "image/png",
			buffer: Buffer.from(await make(label)),
		});

	await page.goto("/workspace/image");
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: "Choose files" }).click(),
	]);
	expect(chooser.isMultiple()).toBe(true);
	await chooser.setFiles(files);

	await page
		.getByRole("button", { name: /Extract text/ })
		.first()
		.click();
	await expect(page.getByTestId("ocr-item")).toHaveCount(3);
	await expect(page.locator("[data-testid=ocr-item][data-status=done]")).toHaveCount(3, { timeout: 90e3 });
	await expect(page.getByTestId("text-output")).toHaveValue("Alpha page one");

	// A single-image function opens on the working file, with no "one file at a time" warning.
	await page.getByRole("button", { name: /^Crop/ }).first().click();
	await expect(page.getByText("One file at a time")).toHaveCount(0);
});
