import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ensureFixtures } from "./fixtures";

const TAGS = ["wcag2a", "wcag2aa", "wcag21aa"];
let F;
test.beforeAll(async () => {
	F = await ensureFixtures();
});

async function scan(page) {
	const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
	// Readable failure output: rule, impact and the first few offending selectors.
	expect(
		violations.map(
			(v) =>
				`${v.id} (${v.impact}) ${v.nodes
					.slice(0, 3)
					.map((n) => n.target.join(" "))
					.join(" | ")}`,
		),
	).toEqual([]);
}

const PAGES = ["/", "/tools", "/tools/pdf", "/tool/merge-pdf", "/tool/compress-pdf", "/tool/qr-generator", "/settings"];

for (const scheme of ["light", "dark"]) {
	test.describe(`accessibility (${scheme})`, () => {
		test.use({ colorScheme: scheme });

		for (const path of PAGES) {
			test(`${path} has no axe violations`, async ({ page }) => {
				await page.goto(path);
				await page.waitForLoadState("networkidle");
				await scan(page);
			});
		}

		test("PDF editor with a document open has no axe violations", async ({ page }) => {
			await page.goto("/workspace/pdf");
			await page.locator("[data-testid=file-input]").first().setInputFiles(F.report);
			await expect(page.getByTestId("studio-viewport")).toBeVisible();
			await expect(page.locator("[data-page='0'] img").first()).toBeAttached();
			await scan(page);
		});

		test("image editor with a photo open has no axe violations", async ({ page }) => {
			await page.goto("/workspace/image");
			await page.locator("[data-testid=file-input]").first().setInputFiles(F.photo);
			await page.waitForLoadState("networkidle");
			await scan(page);
		});
	});
}

test("PDF viewer is keyboard-focusable and scrolls with PageDown", async ({ page }) => {
	await page.goto("/workspace/pdf");
	await page.locator("[data-testid=file-input]").first().setInputFiles(F.report);
	const viewport = page.getByTestId("studio-viewport");
	await expect(viewport).toBeVisible();
	await viewport.focus();
	await page.keyboard.press("PageDown");
	await expect.poll(() => viewport.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
});
