import { TOOLS } from "../../../constants/tools";
/** Internal modules a QR code can open: the app's home, settings and every tool that is actually available. */
export function listModules() {
	return [
		{
			id: "@home",
			name: "Dashboard",
			path: "/",
		},
		{
			id: "@settings",
			name: "Settings",
			path: "/settings",
		},
		...TOOLS.filter((t) => t.status === "available").map((t) => ({
			id: t.id,
			name: t.name,
			path: `/tool/${t.id}`,
		})),
	];
}
export function findModule(id) {
	return listModules().find((m) => m.id === id) ?? null;
}
/** Route inside the app for an internal module, including the exact record (?ref=). */
export function moduleRoute(moduleId, refId) {
	const m = findModule(moduleId);
	if (!m) return null;
	return refId.trim() ? `${m.path}?ref=${encodeURIComponent(refId.trim())}` : m.path;
}
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
/** Normalises user input to a safe absolute URL, or null. Blocks javascript:/data: and friends. */
export function safeUrl(input) {
	const raw = input.trim();
	if (!raw) return null;
	const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
	try {
		const u = new URL(withScheme);
		return SAFE_PROTOCOLS.has(u.protocol) ? u.toString() : null;
	} catch {
		return null;
	}
}
export function appBase(settings) {
	const custom = settings.redirectBase.trim().replace(/\/+$/, "");
	return custom || window.location.origin;
}
/** The destination, independent of how the QR is encoded. */
export function destinationOf(r, settings) {
	if (r.kind === "value") return r.value;
	if (r.kind === "url") return safeUrl(r.url) ?? r.url.trim();
	const route = moduleRoute(r.moduleId, r.refId);
	return route ? `${appBase(settings)}${route}` : "";
}
export function resolveRecord(r) {
	if (r.kind === "value")
		return r.value
			? {
					type: "value",
					value: r.value,
				}
			: {
					type: "unavailable",
					reason: "empty",
				};
	if (r.kind === "url") {
		const u = safeUrl(r.url);
		return u
			? {
					type: "url",
					url: u,
				}
			: {
					type: "unavailable",
					reason: "bad-url",
				};
	}
	const m = findModule(r.moduleId);
	const route = moduleRoute(r.moduleId, r.refId);
	return m && route
		? {
				type: "route",
				route,
				moduleName: m.name,
			}
		: {
				type: "unavailable",
				reason: "missing-module",
			};
}
/* ── Redirect fallback ───────────────────────────────────────────────────
A redirect link is `/q/<id>#d=<fallback>`. The page looks the id up in the
local library (so edits, disabling and deletion are honoured). On a device
that has never seen the id, it falls back to the destination captured when
the code was printed, so the QR still works instead of dead-ending. */
const b64 = {
	enc: (s) =>
		btoa(String.fromCharCode(...new TextEncoder().encode(s)))
			.replace(/\+/g, "-")
			.replace(/\//g, "_")
			.replace(/=+$/, ""),
	dec: (s) =>
		new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))),
};
export function encodeFallback(r) {
	const f = { k: r.kind };
	if (r.kind === "url") f.u = r.url.trim();
	if (r.kind === "module") {
		f.m = r.moduleId;
		if (r.refId.trim()) f.r = r.refId.trim();
	}
	if (r.kind === "value") f.v = r.value;
	return b64.enc(JSON.stringify(f));
}
export function decodeFallback(hash) {
	const m = /(?:^|[#&])d=([A-Za-z0-9_-]+)/.exec(hash);
	if (!m) return null;
	try {
		const f = JSON.parse(b64.dec(m[1]));
		if (f.k !== "url" && f.k !== "module" && f.k !== "value") return null;
		return {
			kind: f.k,
			url: f.u ?? "",
			moduleId: f.m ?? "",
			refId: f.r ?? "",
			value: f.v ?? "",
		};
	} catch {
		return null;
	}
}
/** Exactly the text that is encoded into the QR code. */
export function qrPayload(r, settings) {
	if (r.mode === "redirect") return `${appBase(settings)}/q/${r.id}#d=${encodeFallback(r)}`;
	if (r.kind === "value") return r.value;
	return destinationOf(r, settings);
}
/** Whether the record has enough information to produce a QR code. */
export function validateRecord(r) {
	if (!r.name.trim()) return "Give the QR code a name.";
	if (r.kind === "url" && !safeUrl(r.url)) return "Enter a valid http(s), mailto or tel link.";
	if (r.kind === "module" && !findModule(r.moduleId)) return "Choose an internal module.";
	if (r.kind === "value" && !r.value.trim()) return "Enter the value to store.";
	return null;
}
const ID_ALPHABET = "abcdefghjkmnpqrstvwxyz23456789";
/** Short, URL-safe, unique id (checked against `taken`). */
export function newId(taken) {
	for (;;) {
		const bytes = crypto.getRandomValues(new Uint8Array(10));
		const id = Array.from(bytes, (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");
		if (!taken.has(id)) return id;
	}
}
