import { expect, test } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import { ensureFixtures, FIXTURE_DIR } from "./fixtures";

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
async function openTool(page, id) {
	await page.goto(`/tool/${id}`);
	await expect(page.locator("h1").first()).toBeVisible();
}
const pngSize = (b) => {
	const dv = new DataView(b.buffer, b.byteOffset);
	return { width: dv.getUint32(16), height: dv.getUint32(20), colourType: b[25] };
};
const isPng = (b) => b[0] === 137 && b[1] === 80;
const isJpeg = (b) => b[0] === 0xff && b[1] === 0xd8;

/** A real JPEG (encoded by the browser) with an EXIF block holding a GPS position. */
async function gpsJpeg(page) {
	const path = join(FIXTURE_DIR, "gps-photo.jpg");
	if (existsSync(path)) return path;
	await page.goto("/");
	const jpeg = await page.evaluate(async () => {
		const c = document.createElement("canvas");
		c.width = 320;
		c.height = 200;
		const ctx = c.getContext("2d");
		ctx.fillStyle = "#3b82f6";
		ctx.fillRect(0, 0, 320, 200);
		ctx.fillStyle = "#facc15";
		ctx.fillRect(40, 40, 120, 80);
		const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
		return [...new Uint8Array(await blob.arrayBuffer())];
	});
	// TIFF: IFD0 { Make, GPS pointer }, GPS { lat ref, lat, lon ref, lon }
	const t = new Uint8Array(200);
	const dv = new DataView(t.buffer);
	dv.setUint16(0, 0x4d4d);
	dv.setUint16(2, 42);
	dv.setUint32(4, 8);
	const entry = (at, tag, type, count, value) => {
		dv.setUint16(at, tag);
		dv.setUint16(at + 2, type);
		dv.setUint32(at + 4, count);
		dv.setUint32(at + 8, value);
	};
	dv.setUint16(8, 2);
	entry(10, 0x010f, 2, 4, 0x41434d00); // "ACM\0"
	entry(22, 0x8825, 4, 1, 40);
	dv.setUint16(40, 4);
	entry(42, 0x0001, 2, 2, 0x4e000000);
	entry(54, 0x0002, 5, 3, 120);
	entry(66, 0x0003, 2, 2, 0x45000000);
	entry(78, 0x0004, 5, 3, 150);
	[
		[48, 1],
		[51, 1],
		[0, 1],
	].forEach(([n, d], i) => {
		dv.setUint32(120 + i * 8, n);
		dv.setUint32(124 + i * 8, d);
	});
	[
		[2, 1],
		[21, 1],
		[0, 1],
	].forEach(([n, d], i) => {
		dv.setUint32(150 + i * 8, n);
		dv.setUint32(154 + i * 8, d);
	});
	const body = [...Buffer.from("Exif\0\0", "latin1"), ...t];
	const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
	writeFileSync(path, Uint8Array.from([...jpeg.slice(0, 2), ...app1, ...jpeg.slice(2)]));
	return path;
}

test("image compressor turns a PNG into a smaller palette PNG with a live preview", async ({ page }) => {
	await openTool(page, "image-compressor");
	await upload(page, F.photo);
	await expect(page.getByTestId("live-preview").locator("img")).toBeVisible();
	await expect(page.getByTestId("size-compare").first()).toBeVisible();
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(out.name).toBe("photo-compressed.png");
	expect(isPng(out.bytes)).toBe(true);
	expect(pngSize(out.bytes)).toEqual({ width: 640, height: 400, colourType: 3 });
	expect(out.bytes.length).toBeLessThan(readFileSync(F.photo).length);
});

test("image compressor to WebP in batch gives a ZIP", async ({ page }) => {
	const jpg = await gpsJpeg(page);
	await openTool(page, "image-compressor");
	await upload(page, [F.photo, jpg]);
	await page.getByRole("combobox", { name: "Output format" }).selectOption("webp");
	await page.getByTestId("run").click();
	await expect(page.getByTestId("result-panel")).toContainText("2 images");
	await expect(page.getByTestId("download-zip")).toBeVisible();
});

test("image resizer by width keeps the aspect ratio", async ({ page }) => {
	await openTool(page, "image-resizer");
	await upload(page, F.photo);
	await page.getByTestId("resize-mode").selectOption("width");
	await page.getByTestId("width").fill("320");
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(out.name).toBe("photo-320x200.png");
	expect(pngSize(out.bytes)).toMatchObject({ width: 320, height: 200 });
});

test("PNG to JPG converts", async ({ page }) => {
	await openTool(page, "png-to-jpg");
	await upload(page, F.photo);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(out.name).toBe("photo.jpg");
	expect(isJpeg(out.bytes)).toBe(true);
});

test("JPG to PNG refuses PNG input", async ({ page }) => {
	await openTool(page, "jpg-to-png");
	await upload(page, F.photo);
	await expect(page.getByText(/this tool accepts JPG, JPEG files/)).toBeVisible();
});

test("image rotator turns the image 90° clockwise", async ({ page }) => {
	await openTool(page, "image-rotator");
	await upload(page, F.photo);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(pngSize(out.bytes)).toMatchObject({ width: 400, height: 640 });
});

test("image flipper mirrors horizontally", async ({ page }) => {
	await openTool(page, "image-flipper");
	await upload(page, F.photo);
	await expect(page.getByTestId("flip-h")).toHaveAttribute("aria-pressed", "true");
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(out.name).toBe("photo-flipped.png");
	expect(pngSize(out.bytes)).toMatchObject({ width: 640, height: 400 });
});

test("image cropper crops to a square", async ({ page }) => {
	await openTool(page, "image-cropper");
	await upload(page, F.photo);
	await page.getByRole("radio", { name: "1:1" }).click();
	await expect(page.getByTestId("crop-width")).toHaveValue("400");
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(pngSize(out.bytes)).toMatchObject({ width: 400, height: 400 });
});

test("Ctrl+wheel and Ctrl+= zoom the image under the pointer, not the page", async ({ page }) => {
	await openTool(page, "image-cropper");
	await upload(page, F.photo);
	const img = page.getByTestId("crop-stage").locator("img");
	await expect(img).toBeVisible();
	const width = async () => (await img.boundingBox()).width;
	const fitted = await width();
	const box = await img.boundingBox();

	// Ctrl+wheel over the image zooms the image.
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.keyboard.down("Control");
	await page.mouse.wheel(0, -100);
	await page.keyboard.up("Control");
	await expect.poll(width).toBeGreaterThan(fitted * 1.1);

	// Ctrl+0 with the pointer still over it resets; Ctrl+= zooms in again.
	await page.keyboard.press("Control+0");
	await expect.poll(width).toBeCloseTo(fitted, 0);
	await page.keyboard.press("Control+Equal");
	await expect.poll(width).toBeGreaterThan(fitted * 1.1);
	const zoomed = await width();

	// Away from the image the keys are left to the browser: the image does not change,
	// and the event is not cancelled.
	await page.mouse.move(5, 5);
	const cancelled = page.evaluate(
		() =>
			new Promise((resolve) =>
				window.addEventListener("keydown", (e) => setTimeout(() => resolve(e.defaultPrevented)), { once: true }),
			),
	);
	await page.keyboard.press("Control+Minus");
	expect(await cancelled).toBe(false);
	expect(await width()).toBeCloseTo(zoomed, 0);

	// Cropping still maps to image pixels while zoomed.
	await page.getByRole("radio", { name: "1:1" }).click();
	await expect(page.getByTestId("crop-width")).toHaveValue("400");
});

test("a trackpad pinch on an image zooms steadily around the pointer", async ({ page }) => {
	await openTool(page, "image-cropper");
	await upload(page, F.photo);
	const img = page.getByTestId("crop-stage").locator("img");
	await expect(img).toBeVisible();
	const b0 = await img.boundingBox();
	const at = { x: b0.x + b0.width * 0.7, y: b0.y + b0.height * 0.6 };
	await page.mouse.move(at.x, at.y);
	const spot = async () => {
		const b = await img.boundingBox();
		return { fx: (at.x - b.x) / b.width, fy: (at.y - b.y) / b.height, w: b.width };
	};
	// A pinch: bursts of small ctrl+wheel events, several within one frame.
	const pinch = async (bursts) => {
		const widths = [];
		for (let burst = 0; burst < bursts; burst++) {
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
			await page.waitForTimeout(30);
			widths.push((await spot()).w);
		}
		return widths;
	};
	// Zoom in until the image overflows its frame (until then it stays centred).
	const first = await pinch(6);
	await page.waitForTimeout(150);
	const before = await spot();
	expect(before.w).toBeGreaterThan(b0.width * 2);
	// Further pinching only ever grows the image (no back-and-forth) and keeps the spot under the pointer.
	const widths = await pinch(5);
	for (const [i, w] of [...first, ...widths].entries())
		if (i) expect(w).toBeGreaterThanOrEqual([...first, ...widths][i - 1]);
	await page.waitForTimeout(150);
	const after = await spot();
	expect(after.w).toBeGreaterThan(before.w * 1.5);
	expect(Math.abs(after.fx - before.fx)).toBeLessThan(0.01);
	expect(Math.abs(after.fy - before.fy)).toBeLessThan(0.01);
});

test("image watermark adds text in batch", async ({ page }) => {
	await openTool(page, "image-watermark");
	await upload(page, F.photo);
	await page.getByTestId("watermark-text").fill("CONFIDENTIAL");
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(out.name).toBe("photo-watermarked.png");
	expect(pngSize(out.bytes)).toMatchObject({ width: 640, height: 400 });
});

test("metadata viewer warns about GPS and removes it losslessly", async ({ page }) => {
	const jpg = await gpsJpeg(page);
	await openTool(page, "image-metadata");
	await upload(page, jpg);
	await expect(page.getByText(/records where it was taken/)).toBeVisible();
	await expect(page.getByTestId("meta-table")).toContainText("ACM");
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(out.name).toBe("gps-photo-clean.jpg");
	const text = Buffer.from(out.bytes).toString("latin1");
	expect(text).not.toContain("Exif");
	expect(text).not.toContain("ACM");
	// Pixels untouched: the compressed image data is byte-identical.
	const src = readFileSync(jpg);
	expect(Buffer.from(out.bytes.subarray(out.bytes.length - 200)).equals(src.subarray(src.length - 200))).toBe(true);
});

test("colour picker reads the clicked pixel", async ({ page }) => {
	await openTool(page, "image-color-picker");
	await upload(page, F.photo);
	const canvas = page.getByTestId("picker-canvas");
	await expect(page.getByTestId("palette")).toBeVisible();
	await canvas.click({ position: { x: 2, y: 2 } });
	await expect(page.getByTestId("colour-values")).toContainText(/^#|rgb\(/);
	await expect(page.getByTestId("picked").locator("button")).toHaveCount(1);
});

test("screenshot editor draws, undoes and downloads", async ({ page }) => {
	await openTool(page, "screenshot-editor");
	await upload(page, F.photo);
	const canvas = page.getByTestId("editor-canvas");
	await expect(canvas).toBeVisible();
	await page.getByTestId("tool-rect").click();
	const box = await canvas.boundingBox();
	await page.mouse.move(box.x + 40, box.y + 40);
	await page.mouse.down();
	await page.mouse.move(box.x + 200, box.y + 140, { steps: 5 });
	await page.mouse.up();
	await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
	await page.getByTestId("tool-crop").click();
	await page.mouse.move(box.x + 10, box.y + 10);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
	await page.mouse.up();
	await page.getByTestId("apply-crop").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect(out.name).toBe("photo-edited.png");
	const { width, height } = pngSize(out.bytes);
	expect(width).toBeLessThan(640);
	expect(height).toBeLessThan(400);
});

test("image to PDF uses the shared engine", async ({ page }) => {
	await openTool(page, "image-to-pdf");
	await upload(page, F.photo);
	await page.getByTestId("run").click();
	const out = await download(page, () => page.getByTestId("download").click());
	expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(1);
});

/** A red disc on a plain white background: the model should keep the disc and drop the rest. */
async function discPng(page) {
	const path = join(FIXTURE_DIR, "disc.png");
	if (existsSync(path)) return path;
	await page.goto("/");
	const png = await page.evaluate(async () => {
		const c = document.createElement("canvas");
		c.width = 400;
		c.height = 300;
		const ctx = c.getContext("2d");
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, 400, 300);
		ctx.fillStyle = "#dc2626";
		ctx.beginPath();
		ctx.arc(200, 150, 90, 0, Math.PI * 2);
		ctx.fill();
		const blob = await new Promise((r) => c.toBlob(r, "image/png"));
		return [...new Uint8Array(await blob.arrayBuffer())];
	});
	writeFileSync(path, Uint8Array.from(png));
	return path;
}

test.describe("background remover", () => {
	test.setTimeout(180_000);
	test("downloads the model once, then cuts out the subject", async ({ page }) => {
		const path = await discPng(page);
		await openTool(page, "background-remover");
		await page.getByTestId("bg-download").click();
		await upload(page, [path]);
		await expect(page.getByTestId("live-preview").locator("img")).toBeVisible({ timeout: 120_000 });
		const out = await download(page, async () => {
			await page.getByTestId("run").click();
			await page.getByTestId("download").click();
		});
		expect(out.name).toBe("disc-no-bg.png");
		expect(isPng(out.bytes)).toBe(true);
		expect(pngSize(out.bytes)).toMatchObject({ width: 400, height: 300 });
		const alpha = await page.evaluate(
			async (bytes) => {
				const bmp = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: "image/png" }));
				const c = document.createElement("canvas");
				c.width = bmp.width;
				c.height = bmp.height;
				const ctx = c.getContext("2d");
				ctx.drawImage(bmp, 0, 0);
				const a = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
				return { centre: a(200, 150), corner: a(5, 5), edge: a(395, 150) };
			},
			[...out.bytes],
		);
		expect(alpha.centre).toBeGreaterThan(200);
		expect(alpha.corner).toBeLessThan(40);
		expect(alpha.edge).toBeLessThan(40);

		// Second visit: the model comes from the browser cache, no download prompt.
		await openTool(page, "background-remover");
		await expect(page.locator("[data-testid=file-input]").first()).toBeAttached({ timeout: 30_000 });
		await expect(page.getByTestId("bg-download")).toHaveCount(0);
	});
	test("hand brush erases the subject, and gradient + shadow fill the background", async ({ page }) => {
		const path = await discPng(page);
		await openTool(page, "background-remover");
		await page.getByTestId("bg-download").click();
		await upload(page, [path]);
		await expect(page.getByTestId("live-preview").locator("img")).toBeVisible({ timeout: 120_000 });

		// Erase a thick horizontal band through the middle of the disc.
		await page.getByTestId("open-editor").click();
		const canvas = page.getByTestId("brush-canvas");
		await expect(canvas).toBeVisible({ timeout: 60_000 });
		const box = await canvas.boundingBox();
		await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
		await page.mouse.down();
		for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.04), box.y + box.height * 0.5);
		await page.mouse.up();
		await expect(page.getByTestId("brush-undo")).toBeEnabled();
		await page.getByTestId("brush-done").click();

		const readPixels = async (bytes) =>
			page.evaluate(
				async (b) => {
					const bmp = await createImageBitmap(new Blob([Uint8Array.from(b)], { type: "image/png" }));
					const c = document.createElement("canvas");
					c.width = bmp.width;
					c.height = bmp.height;
					const ctx = c.getContext("2d");
					ctx.drawImage(bmp, 0, 0);
					const px = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
					return { centre: px(200, 150), disc: px(200, 90), corner: px(5, 5), farCorner: px(395, 295) };
				},
				[...bytes],
			);

		let out = await download(page, async () => {
			await page.getByTestId("run").click();
			await page.getByTestId("download").click();
		});
		let p = await readPixels(out.bytes);
		expect(p.centre[3]).toBeLessThan(40); // erased by hand
		expect(p.disc[3]).toBeGreaterThan(200); // rest of the disc kept

		// Gradient background with a shadow: every pixel opaque, corners take the gradient ends.
		await page.getByRole("button", { name: "Change settings" }).click();
		await page.getByRole("radio", { name: "Gradient" }).click();
		await page.getByRole("switch").first().click(); // drop shadow
		out = await download(page, async () => {
			await page.getByTestId("run").click();
			await page.getByTestId("download").click();
		});
		p = await readPixels(out.bytes);
		expect(p.corner[3]).toBe(255);
		expect(p.centre[3]).toBe(255);
		// Preset 1 runs #a1c4fd → #c2e9fb at 135°: top-left is bluer than bottom-right.
		expect(p.corner[0]).toBeLessThan(p.farCorner[0]);
	});
	test("brush editor zooms, pans and erases precisely while zoomed", async ({ page }) => {
		const path = await discPng(page);
		await openTool(page, "background-remover");
		await page.getByTestId("bg-download").click();
		await upload(page, [path]);
		await expect(page.getByTestId("live-preview").locator("img")).toBeVisible({ timeout: 120_000 });
		await page.getByRole("radio", { name: "Colour" }).click();
		await page.getByTestId("open-editor").click();
		const stage = page.getByTestId("brush-stage");
		await expect(stage).toBeVisible({ timeout: 60_000 });
		// The chosen background is shown behind the cut-out.
		await expect(stage.locator("div").first()).toHaveCSS("background-color", "rgb(255, 255, 255)");

		const zoom = async () => Number(await stage.getAttribute("data-zoom"));
		const level = page.getByTestId("zoom-level");
		const before = await level.textContent();
		await page.getByTestId("zoom-in").click();
		await page.getByTestId("zoom-in").click();
		expect(await zoom()).toBeCloseTo(2.25);
		expect(await level.textContent()).not.toBe(before);

		// Wheel zooms further, around the pointer.
		const vp = await page.getByTestId("brush-viewport").boundingBox();
		await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
		await page.mouse.wheel(0, -300);
		await expect.poll(zoom).toBeGreaterThan(2.25);

		// Space-drag pans; nothing is painted.
		const t0 = await stage.evaluate((el) => el.style.transform);
		await page.keyboard.down(" ");
		await page.mouse.down();
		await page.mouse.move(vp.x + vp.width / 2 + 80, vp.y + vp.height / 2 + 40, { steps: 4 });
		await page.mouse.up();
		await page.keyboard.up(" ");
		expect(await stage.evaluate((el) => el.style.transform)).not.toBe(t0);
		await expect(page.getByTestId("brush-undo")).toBeDisabled();

		// Fit, then zoom on the disc centre and dab a tiny hole exactly there.
		await page.getByTestId("zoom-fit").click();
		expect(await zoom()).toBe(1);
		let c = await page.getByTestId("brush-canvas").boundingBox();
		const cx = c.x + c.width / 2,
			cy = c.y + c.height / 2;
		await page.mouse.move(cx, cy);
		for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
		await expect.poll(zoom).toBeGreaterThan(4);
		// Size 40 → 10 (of 1000): a 4 px dab on this 400 px image.
		for (let i = 0; i < 7; i++) await page.keyboard.press("[");
		await page.mouse.down();
		await page.mouse.up();
		await expect(page.getByTestId("brush-undo")).toBeEnabled();
		await page.getByTestId("brush-done").click();

		await page.getByRole("radio", { name: "None" }).click();
		const out = await download(page, async () => {
			await page.getByTestId("run").click();
			await page.getByTestId("download").click();
		});
		const a = await page.evaluate(
			async (b) => {
				const bmp = await createImageBitmap(new Blob([Uint8Array.from(b)], { type: "image/png" }));
				const cv = document.createElement("canvas");
				cv.width = bmp.width;
				cv.height = bmp.height;
				const ctx = cv.getContext("2d");
				ctx.drawImage(bmp, 0, 0);
				const al = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
				return { hole: al(200, 150), near: al(200, 140), side: al(170, 150) };
			},
			[...out.bytes],
		);
		expect(a.hole).toBeLessThan(40); // the dab
		expect(a.near).toBeGreaterThan(200); // a small brush leaves its neighbours alone
		expect(a.side).toBeGreaterThan(200);
	});
});

/** A PNG of known text: a heading, an indented line, a blank line and a two-column table. */
async function textImage(page) {
	await page.goto("/");
	const png = await page.evaluate(async () => {
		const c = document.createElement("canvas");
		c.width = 900;
		c.height = 420;
		const ctx = c.getContext("2d");
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, c.width, c.height);
		ctx.fillStyle = "#111111";
		ctx.font = "28px monospace";
		const cw = ctx.measureText("M").width;
		const at = (text, col, row) => ctx.fillText(text, 30 + col * cw, 60 + row * 44);
		at("Shopping list", 0, 0);
		at("Fresh fruit first", 4, 1);
		at("Item", 0, 3);
		at("Price", 20, 3);
		at("Apples", 0, 4);
		at("120", 20, 4);
		at("Bananas", 0, 5);
		at("45", 20, 5);
		const blob = await new Promise((r) => c.toBlob(r, "image/png"));
		return [...new Uint8Array(await blob.arrayBuffer())];
	});
	const path = join(FIXTURE_DIR, "ocr-text.png");
	writeFileSync(path, Buffer.from(png));
	return path;
}

test("image to text keeps the layout and copies from both buttons", async ({ page, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const img = await textImage(page);
	await openTool(page, "image-to-text");
	await upload(page, img);
	const out = page.getByTestId("text-output");
	await expect(out).toBeVisible({ timeout: 60e3 });
	const text = await out.inputValue();
	const lines = text.split("\n");
	expect(lines[0]).toBe("Shopping list");
	expect(lines[1]).toBe("    Fresh fruit first");
	expect(lines[2]).toBe("");
	expect(lines[3]).toMatch(/^Item {2,}Price$/);
	expect(lines[4]).toMatch(/^Apples {2,}120$/);
	expect(lines[5]).toMatch(/^Bananas {2,}45$/);
	// Columns line up: every second cell starts at the same position.
	expect(new Set([lines[3].indexOf("Price"), lines[4].indexOf("120"), lines[5].indexOf("45")]).size).toBe(1);

	await page.getByTestId("copy-bottom").click();
	await expect(page.getByTestId("copy-bottom")).toContainText("Copied");
	// The Windows clipboard stores line breaks as CRLF.
	expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n")).toBe(text);

	// Corrections made in the box are what gets copied.
	await out.fill("edited");
	await page.getByTestId("copy-top").click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("edited");
	const dl = await download(page, () => page.getByTestId("download").click());
	expect(dl.name).toBe("ocr-text.txt");
	expect(new TextDecoder().decode(dl.bytes)).toBe("edited");
});

test("image to text cleans up a blurred, shadowed, tilted photo before reading it", async ({ page }) => {
	await page.goto("/");
	const LINES = [
		"The quick brown fox jumps over",
		"the lazy dog near the river bank.",
		"Invoice number 48213 due today",
	];
	const bytes = await page.evaluate(async (lines) => {
		const c = document.createElement("canvas");
		c.width = 1000;
		c.height = 650;
		const ctx = c.getContext("2d");
		ctx.fillStyle = "#e8e4dc";
		ctx.fillRect(0, 0, c.width, c.height);
		ctx.save();
		ctx.translate(500, 325);
		ctx.rotate((-6 * Math.PI) / 180);
		ctx.translate(-500, -325);
		ctx.filter = "blur(1.6px)";
		ctx.fillStyle = "#3a3a3a";
		ctx.font = "24px Arial";
		lines.forEach((t, i) => ctx.fillText(t, 80, 160 + i * 38));
		ctx.restore();
		const shadow = ctx.createLinearGradient(0, 0, c.width, c.height);
		shadow.addColorStop(0, "rgba(0,0,0,0)");
		shadow.addColorStop(1, "rgba(0,0,0,0.6)");
		ctx.fillStyle = shadow;
		ctx.fillRect(0, 0, c.width, c.height);
		const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.6));
		return [...new Uint8Array(await blob.arrayBuffer())];
	}, LINES);
	const path = join(FIXTURE_DIR, "ocr-bad-photo.jpg");
	writeFileSync(path, Buffer.from(bytes));
	await openTool(page, "image-to-text");
	await upload(page, path);
	await expect(page.getByTestId("text-output")).toBeVisible({ timeout: 60e3 });
	expect((await page.getByTestId("text-output").inputValue()).split("\n")).toEqual(LINES);
	await expect(page.getByTestId("ocr-cleanup")).toContainText(/straightened by (5\.[7-9]|6\.[0-3])°/);
});

/** Three small PNGs of known text for the multi-image OCR tests. */
async function ocrPages(page) {
	await page.goto("/");
	const make = (lines) =>
		page.evaluate(async (lines) => {
			const c = document.createElement("canvas");
			c.width = 700;
			c.height = 60 + lines.length * 50;
			const ctx = c.getContext("2d");
			ctx.fillStyle = "#fff";
			ctx.fillRect(0, 0, c.width, c.height);
			ctx.fillStyle = "#111";
			ctx.font = "30px Arial";
			lines.forEach((t, i) => ctx.fillText(t, 30, 60 + i * 50));
			const blob = await new Promise((r) => c.toBlob(r, "image/png"));
			return [...new Uint8Array(await blob.arrayBuffer())];
		}, lines);
	const pages = {
		"first.png": ["Monday meeting notes", "Budget approved"],
		"second.png": ["Delivery address", "42 Harbour Road"],
		"third.png": ["Password reset steps"],
	};
	const files = [];
	for (const [name, lines] of Object.entries(pages)) {
		const path = join(FIXTURE_DIR, `ocr-${name}`);
		writeFileSync(path, Buffer.from(await make(lines)));
		files.push(path);
	}
	return { pages, files };
}

test("image to text reads several images, one after another", async ({ page, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const { pages, files } = await ocrPages(page);
	await openTool(page, "image-to-text");
	await upload(page, files);
	const rows = page.getByTestId("ocr-item");
	await expect(rows).toHaveCount(3);
	await expect(page.locator("[data-testid=ocr-item][data-status=done]")).toHaveCount(3, { timeout: 90e3 });

	// The first image is shown; picking another shows its own text.
	await expect(page.getByTestId("text-output")).toHaveValue(pages["first.png"].join("\n"));
	await rows
		.nth(1)
		.getByRole("button", { name: /Show text of/ })
		.click();
	await expect(page.getByTestId("text-output")).toHaveValue(pages["second.png"].join("\n"));

	// Copy all: every image under its file name, in list order.
	await page.getByTestId("copy-all").click();
	const expected = Object.entries(pages)
		.map(([name, lines]) => `--- ocr-${name} ---\n${lines.join("\n")}`)
		.join("\n\n");
	expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n")).toBe(expected);

	// Removing an image drops it from "all".
	await rows
		.nth(2)
		.getByRole("button", { name: /Remove/ })
		.click();
	await expect(rows).toHaveCount(2);
	const dl = await download(page, () => page.getByTestId("download-all").click());
	expect(dl.name).toBe("extracted-text.txt");
	expect(new TextDecoder().decode(dl.bytes)).toBe(expected.split("\n\n--- ocr-third.png")[0]);

	// Images added later are read too.
	await upload(page, files[2]);
	await expect(rows).toHaveCount(3);
	await expect(page.locator("[data-testid=ocr-item][data-status=done]")).toHaveCount(3, { timeout: 60e3 });
});

test("image to text cancels the queue, resumes it, and re-reads all when the clean-up switch changes", async ({
	page,
}) => {
	const { files } = await ocrPages(page);
	await openTool(page, "image-to-text");
	await upload(page, files);
	await expect(page.getByTestId("processing")).toBeVisible();
	await page.getByTestId("processing").getByRole("button", { name: "Cancel" }).click();
	await expect(page.locator("[data-testid=ocr-item][data-status=cancelled]")).not.toHaveCount(0);
	await expect(page.locator("[data-testid=ocr-item][data-status=reading]")).toHaveCount(0);
	await page.getByTestId("run").click();
	await expect(page.locator("[data-testid=ocr-item][data-status=done]")).toHaveCount(3, { timeout: 90e3 });

	await page.getByRole("switch").click();
	await expect(page.locator("[data-testid=ocr-item][data-status=done]")).not.toHaveCount(3);
	await expect(page.locator("[data-testid=ocr-item][data-status=done]")).toHaveCount(3, { timeout: 90e3 });
	await expect(page.getByTestId("ocr-cleanup")).toHaveCount(0);
	await expect(page.getByTestId("text-output")).toHaveValue("Monday meeting notes\nBudget approved");
	await page.screenshot({ path: "C:/Users/thiru/AppData/Local/Temp/claude/s/123954391536/scratchpad/multi.png" });
});
