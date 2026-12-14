import { defineConfig, devices } from "@playwright/test";
const PORT = 4173;
const external = process.env.E2E_BASE_URL;
/**
 * End-to-end tests run against the production build (`vite preview`) so the
 * Content-Security-Policy and service worker behave as they will when deployed.
 */
export default defineConfig({
	testDir: "tests",
	testMatch: "*.spec.js",
	timeout: 9e4,
	expect: { timeout: 2e4 },
	fullyParallel: true,
	workers: 3,
	reporter: [["list"]],
	use: {
		baseURL: external ?? `http://localhost:${PORT}`,
		acceptDownloads: true,
		trace: "retain-on-failure",
		viewport: {
			width: 1440,
			height: 900,
		},
	},
	projects: [
		{
			name: "chromium",
			use: {
				...devices["Desktop Chrome"],
				viewport: {
					width: 1440,
					height: 900,
				},
			},
		},
	],
	webServer: external
		? undefined
		: {
				command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
				url: `http://localhost:${PORT}`,
				reuseExistingServer: true,
				timeout: 24e4,
			},
});
