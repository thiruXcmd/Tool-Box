/**
 * Parses the optional self-hosted Stirling-PDF address (build-time VITE_STIRLING_URL).
 * Pure (no `import.meta.env`) so vite.config.js can share it to build the Content-Security-Policy.
 *
 * Accepts either an absolute http(s) URL (a separate origin: the CSP must allow it) or a path such as
 * "/stirling" (a reverse proxy on this site's own origin: the CSP needs no change).
 */
export function parseServerUrl(raw) {
	const value = String(raw ?? "").trim();
	if (!value) return null;
	if (value.startsWith("/") && !value.startsWith("//")) {
		return { base: value.replace(/\/+$/, ""), origin: null, host: "this site" };
	}
	let url;
	try {
		url = new URL(value);
	} catch {
		throw new Error(`VITE_STIRLING_URL is not a valid URL or "/path": ${value}`);
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") {
		throw new Error("VITE_STIRLING_URL must start with http:// or https://");
	}
	if (url.username || url.password) throw new Error("VITE_STIRLING_URL must not contain credentials.");
	return { base: `${url.origin}${url.pathname}`.replace(/\/+$/, ""), origin: url.origin, host: url.host };
}
