import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { parseServerUrl } from "./src/services/server-mode/serverUrl.js";
import pkg from "./package.json" with { type: "json" };
/**
 * Strict Content-Security-Policy, injected into production builds only
 * (Vite's dev server relies on inline scripts for HMR).
 *
 * `connect-src 'self'` is the important line: even if some code tried to
 * send a document somewhere, the browser itself would block the request.
 */
const baseCsp = (connectExtra) =>
	[
		"default-src 'self'",
		"script-src 'self' 'wasm-unsafe-eval'",
		"worker-src 'self' blob:",
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' blob: data:",
		"font-src 'self' data:",
		`connect-src 'self' blob: data:${connectExtra ? ` ${connectExtra}` : ""}`,
		"frame-src 'self' blob:",
		"object-src 'none'",
		"base-uri 'self'",
		"form-action 'none'",
	].join("; ");
function cspPlugin(csp) {
	return {
		name: "mdt-csp",
		apply: "build",
		transformIndexHtml(html) {
			return html.replace(
				'<meta charset="UTF-8" />',
				`<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
			);
		},
	};
}
export default defineConfig(({ mode }) => {
	// Optional self-hosted Stirling server (see .env.example). Its origin is the ONLY addition to connect-src.
	const server = parseServerUrl(loadEnv(mode, process.cwd(), "VITE_").VITE_STIRLING_URL);
	return {
		plugins: [
			react(),
			tailwindcss(),
			cspPlugin(baseCsp(server?.origin)),
			VitePWA({
				registerType: "prompt",
				includeAssets: ["icons/*.svg", "icons/*.png"],
				manifest: {
					name: "Tool Box",
					short_name: "Tool Box",
					description: "Privacy-first PDF, image, spreadsheet and productivity tools. Files never leave your device.",
					theme_color: "#6366F1",
					background_color: "#F8FAFC",
					display: "standalone",
					start_url: "/",
					scope: "/",
					icons: [
						{
							src: "/icons/icon-192.png",
							sizes: "192x192",
							type: "image/png",
						},
						{
							src: "/icons/icon-512.png",
							sizes: "512x512",
							type: "image/png",
						},
						{
							src: "/icons/icon-512-maskable.png",
							sizes: "512x512",
							type: "image/png",
							purpose: "maskable",
						},
					],
				},
				workbox: {
					globPatterns: ["**/*.{js,mjs,css,html,svg,png,ico,woff2,wasm,bcmap,pfb,ttf,icc}"],
					// OCR assets (~7 MB) are cached the first time OCR is used, not on install.
					// The background remover caches its own model; its runtime is cached on first use.
					globIgnores: ["ocr/**", "pdfium/**", "models/**", "assets/ort-wasm*"],
					runtimeCaching: [
						{
							urlPattern: ({ url }) => url.pathname.startsWith("/ocr/"),
							handler: "CacheFirst",
							options: {
								cacheName: "ocr-assets",
								cacheableResponse: { statuses: [200] },
							},
						},
						{
							urlPattern: ({ url }) => url.pathname.startsWith("/pdfium/"),
							handler: "CacheFirst",
							options: {
								cacheName: "pdfium-assets",
								cacheableResponse: { statuses: [200] },
							},
						},
						{
							urlPattern: ({ url }) => url.pathname.includes("/assets/ort-wasm"),
							handler: "CacheFirst",
							options: {
								cacheName: "ort-assets",
								cacheableResponse: { statuses: [200] },
							},
						},
					],
					maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
					navigateFallback: "/index.html",
					cleanupOutdatedCaches: true,
				},
			}),
		],
		define: { __APP_VERSION__: JSON.stringify(pkg.version) },
		// Pre-bundle the heavy libraries so the dev server never reloads the page mid-task.
		optimizeDeps: { include: ["@cantoo/pdf-lib", "pdfjs-dist", "jszip"] },
		worker: { format: "es" },
		build: {
			target: "es2022",
			chunkSizeWarningLimit: 1500,
		},
		test: {
			environment: "node",
			include: ["src/**/*.test.js"],
			testTimeout: 3e4,
		},
	};
});
