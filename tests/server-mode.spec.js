/**
 * Server mode (optional self-hosted Stirling-PDF). Two builds are exercised:
 *  - the default build, where none of it may exist and the CSP stays fully strict;
 *  - a build configured with VITE_STIRLING_URL, run against a mock Stirling server, where every upload
 *    must wait for explicit consent.
 */
import { expect, test } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { ensureFixtures } from "./fixtures";

const MOCK_PORT = 4390;
const APP_PORT = 4391;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const APP = `http://127.0.0.1:${APP_PORT}`;
const OUT_DIR = "dist-server-test";
const VITE = join(process.cwd(), "node_modules", "vite", "bin", "vite.js");

let F;
test.beforeAll(async () => {
	F = await ensureFixtures();
});

async function connectSrc(page) {
	const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
	return csp
		.split(";")
		.map((d) => d.trim())
		.find((d) => d.startsWith("connect-src"));
}

test.describe("default build (no server configured)", () => {
	test("server tools are honestly unavailable, Settings has no server panel, CSP is fully strict", async ({ page }) => {
		await page.goto("/tool/word-to-pdf");
		await expect(page.getByTestId("server-unavailable")).toBeVisible();
		await expect(page.getByTestId("dropzone")).toHaveCount(0);
		await page.goto("/settings");
		await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
		await expect(page.getByTestId("server-panel")).toHaveCount(0);
		await page.goto("/tool/pdf-to-word");
		expect(await connectSrc(page)).toBe("connect-src 'self' blob: data:");
	});
});

test.describe("configured build against a mock Stirling server", () => {
	test.describe.configure({ mode: "serial" });
	test.use({ baseURL: APP });

	const seen = []; // every request the mock receives
	let mode = "ok";
	let spec = "full"; // which endpoints the mock's OpenAPI document lists
	let mockServer;
	let preview;

	test.beforeAll(async () => {
		const docx = await new JSZip().file("word/document.xml", "<w/>").generateAsync({ type: "nodebuffer" });
		mockServer = createServer((req, res) => {
			res.setHeader("Access-Control-Allow-Origin", APP);
			res.setHeader("Access-Control-Allow-Headers", "X-API-KEY, Content-Type");
			res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
			if (req.method === "OPTIONS") return res.writeHead(204).end();
			const chunks = [];
			req.on("data", (c) => chunks.push(c));
			req.on("end", () => {
				const body = Buffer.concat(chunks).toString("latin1");
				seen.push({ method: req.method, url: req.url, key: req.headers["x-api-key"], body });
				if (req.url === "/api/v1/info/status") return res.writeHead(200).end('{"status":"UP"}');
				if (req.url === "/v1/api-docs") {
					res.setHeader("Content-Type", "application/json");
					const paths = { "/api/v1/convert/pdf/word": {} };
					if (spec === "full") paths["/api/v1/convert/file/pdf"] = {};
					return res.writeHead(200).end(JSON.stringify({ paths }));
				}
				if (mode === "unauthorized") return res.writeHead(401).end();
				if (req.url === "/api/v1/convert/file/pdf") return res.writeHead(200).end(readFileSync(F.report));
				if (req.url === "/api/v1/convert/pdf/word") return res.writeHead(200).end(docx);
				res.writeHead(404).end();
			});
		});
		await new Promise((r) => mockServer.listen(MOCK_PORT, "127.0.0.1", r));

		execFileSync(process.execPath, [VITE, "build", "--outDir", OUT_DIR], {
			env: { ...process.env, VITE_STIRLING_URL: MOCK },
			stdio: "ignore",
		});
		preview = spawn(
			process.execPath,
			[
				VITE,
				"preview",
				"--outDir",
				OUT_DIR,
				"--port",
				String(APP_PORT),
				"--strictPort",
				"--bypass-lock",
				"--host",
				"127.0.0.1",
			],
			{ stdio: "ignore" },
		);
		for (let i = 0; i < 60; i++) {
			if (
				await fetch(APP).then(
					(r) => r.ok,
					() => false,
				)
			)
				break;
			await new Promise((r) => setTimeout(r, 500));
		}
	});
	test.afterAll(async () => {
		preview?.kill();
		await new Promise((r) => (mockServer ? mockServer.close(r) : r()));
		rmSync(OUT_DIR, { recursive: true, force: true });
	});
	test.beforeEach(() => {
		seen.length = 0;
		mode = "ok";
		spec = "full";
	});

	const docxFile = {
		name: "contract.docx",
		mimeType: "application/octet-stream",
		buffer: Buffer.from("PK\u0003\u0004 fake docx"),
	};
	async function enableServerMode(page, apiKey) {
		await page.goto("/settings");
		await page.getByRole("switch", { name: "Allow server conversions" }).click();
		if (apiKey) await page.getByTestId("server-key").fill(apiKey);
	}

	test("CSP allows exactly the configured server origin and nothing else", async ({ page }) => {
		await page.goto("/settings");
		expect(await connectSrc(page)).toBe(`connect-src 'self' blob: data: ${MOCK}`);
	});

	test("off by default: the tool explains it and nothing is sent anywhere", async ({ page }) => {
		await page.goto("/tool/word-to-pdf");
		await expect(page.getByTestId("server-off")).toBeVisible();
		await expect(page.getByTestId("dropzone")).toHaveCount(0);
		await page.goto("/settings");
		await expect(page.getByTestId("server-panel")).toBeVisible();
		await expect(page.getByRole("switch", { name: "Allow server conversions" })).not.toBeChecked();
		await page.waitForTimeout(500);
		expect(seen).toHaveLength(0);
	});

	test("test connection reports health and which endpoints the server really has", async ({ page }) => {
		spec = "partial";
		await enableServerMode(page);
		await page.getByTestId("server-test").click();
		const result = page.getByTestId("server-result");
		await expect(result).toContainText("Server reachable");
		await expect(result).toContainText("PDF to Word: available");
		await expect(result).toContainText("Word to PDF: not offered");
		expect(seen.every((r) => r.method === "GET")).toBe(true); // a test sends no files
	});

	test("nothing is uploaded until the user confirms; cancelling sends nothing", async ({ page }) => {
		await enableServerMode(page);
		await page.goto("/tool/word-to-pdf");
		await page.getByTestId("file-input").first().setInputFiles(docxFile);
		await page.getByTestId("run").click();
		await expect(page.getByTestId("consent-host")).toHaveText(`127.0.0.1:${MOCK_PORT}`);
		await page.getByTestId("consent-cancel").click();
		await page.waitForTimeout(500);
		expect(seen.filter((r) => r.method === "POST")).toHaveLength(0);
	});

	test("Word to PDF: consent, upload with the API key, and a real PDF comes back", async ({ page }) => {
		await enableServerMode(page, "secret-key-1");
		await page.goto("/tool/word-to-pdf");
		await page.getByTestId("file-input").first().setInputFiles(docxFile);
		await page.getByTestId("run").click();
		await page.getByTestId("consent-send").click();
		await expect(page.getByTestId("result-panel")).toBeVisible();
		const post = seen.find((r) => r.method === "POST");
		expect(post.url).toBe("/api/v1/convert/file/pdf");
		expect(post.key).toBe("secret-key-1");
		expect(post.body).toContain('name="fileInput"; filename="contract.docx"');
		const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download").click()]);
		expect(dl.suggestedFilename()).toBe("contract.pdf");
		expect(
			readFileSync(await dl.path())
				.subarray(0, 4)
				.toString(),
		).toBe("%PDF");
	});

	test("the API key lives in this tab only, never in localStorage", async ({ page }) => {
		await enableServerMode(page, "secret-key-2");
		const stored = await page.evaluate(() => ({
			local: JSON.stringify({ ...localStorage }),
			session: sessionStorage.getItem("mdt:server-api-key"),
		}));
		expect(stored.session).toBe("secret-key-2");
		expect(stored.local).not.toContain("secret-key-2");
	});

	test("PDF to Word asks for DOCX output and returns a Word file", async ({ page }) => {
		await enableServerMode(page);
		await page.goto("/tool/pdf-to-word");
		await page.getByTestId("file-input").first().setInputFiles(F.report);
		await page.getByTestId("run").click();
		await page.getByTestId("consent-send").click();
		await expect(page.getByTestId("result-panel")).toBeVisible();
		const post = seen.find((r) => r.method === "POST");
		expect(post.url).toBe("/api/v1/convert/pdf/word");
		expect(post.body).toMatch(/name="outputFormat"\r\n\r\ndocx/);
		const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download").click()]);
		expect(dl.suggestedFilename()).toBe("Quarterly report.docx".replace("Quarterly report", "report"));
	});

	test("a rejected API key is explained and the user can retry", async ({ page }) => {
		await enableServerMode(page);
		mode = "unauthorized";
		await page.goto("/tool/word-to-pdf");
		await page.getByTestId("file-input").first().setInputFiles(docxFile);
		await page.getByTestId("run").click();
		await page.getByTestId("consent-send").click();
		await expect(page.getByTestId("error-message")).toContainText("API key");
		await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
	});
});
