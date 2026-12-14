import { OPERATIONS } from "./config";

/**
 * Minimal client for a self-hosted Stirling-PDF server. Everything here is explicit and cancellable:
 * nothing is sent until a tool calls `convertOnServer` after the user has agreed in the consent dialog.
 */
export class ServerError extends Error {
	constructor(kind, message, status) {
		super(message);
		this.name = "ServerError";
		this.kind = kind; // unreachable | timeout | auth | not-found | too-large | server | bad-output
		this.status = status;
	}
}

const STATUS_PATH = "/api/v1/info/status"; // documented as a health check that needs no API key
const SPEC_PATH = "/v1/api-docs";

/** One fetch with a timeout and caller cancellation; `read` consumes the body inside the same deadline. */
async function call(url, init, { signal, timeoutMs, read }) {
	const ac = new AbortController();
	const onAbort = () => ac.abort();
	signal?.addEventListener("abort", onAbort, { once: true });
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		ac.abort();
	}, timeoutMs);
	try {
		if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
		const res = await fetch(url, {
			...init,
			signal: ac.signal,
			credentials: "omit",
			cache: "no-store",
			referrerPolicy: "no-referrer",
		});
		return await read(res);
	} catch (e) {
		if (e instanceof ServerError) throw e;
		if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
		if (timedOut) throw new ServerError("timeout", "The server took too long to answer.");
		throw new ServerError(
			"unreachable",
			"Couldn’t reach the server. Check that it is running, that it allows this site (CORS), and that both use https if this site does.",
		);
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}

function httpError(res) {
	const s = res.status;
	if (s === 401 || s === 403)
		return new ServerError("auth", "The server rejected the request. Check the API key in Settings.", s);
	if (s === 404)
		return new ServerError("not-found", "This server doesn’t offer that conversion (endpoint not found).", s);
	if (s === 413) return new ServerError("too-large", "The server says this file is too large.", s);
	return new ServerError("server", `The server returned an error (HTTP ${s}).`, s);
}

const headersFor = (apiKey) => (apiKey ? { "X-API-KEY": apiKey } : {});

/** Health check. Resolves { ok: true, ms } or { ok: false, error }. Never throws except for cancellation. */
export async function checkServer(base, { signal, timeoutMs = 8000 } = {}) {
	const started = performance.now();
	try {
		await call(
			base + STATUS_PATH,
			{ method: "GET" },
			{
				signal,
				timeoutMs,
				read: async (res) => {
					if (!res.ok) throw httpError(res);
				},
			},
		);
		return { ok: true, ms: Math.round(performance.now() - started) };
	} catch (e) {
		if (e?.name === "AbortError") throw e;
		return { ok: false, error: e.message };
	}
}

/**
 * Which of the server tools' endpoints does this server actually publish? Reads its OpenAPI document.
 * Resolves a map { toolId: boolean }, or null when the spec isn't available (then nothing is claimed).
 */
export async function checkEndpoints(base, { signal, timeoutMs = 8000, apiKey } = {}) {
	try {
		const spec = await call(
			base + SPEC_PATH,
			{ method: "GET", headers: headersFor(apiKey) },
			{
				signal,
				timeoutMs,
				read: async (res) => {
					if (!res.ok) throw httpError(res);
					return res.json();
				},
			},
		);
		const paths = spec?.paths;
		if (!paths || typeof paths !== "object") return null;
		return Object.fromEntries(Object.entries(OPERATIONS).map(([id, op]) => [id, op.path in paths]));
	} catch (e) {
		if (e?.name === "AbortError") throw e;
		return null;
	}
}

const MAGIC = { pdf: [0x25, 0x50, 0x44, 0x46], zip: [0x50, 0x4b, 0x03, 0x04] };
async function looksLike(blob, kind) {
	const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
	return MAGIC[kind].every((b, i) => head[i] === b);
}

/** Uploads `file` to the server for conversion and returns the result as a Blob. */
export async function convertOnServer(base, toolId, file, { apiKey, signal, timeoutMs = 120000 } = {}) {
	const op = OPERATIONS[toolId];
	if (!op) throw new ServerError("not-found", "Unknown server operation.");
	const form = new FormData();
	form.append("fileInput", file, file.name);
	for (const [k, v] of Object.entries(op.fields ?? {})) form.append(k, v);
	return call(
		base + op.path,
		{ method: "POST", body: form, headers: headersFor(apiKey) },
		{
			signal,
			timeoutMs,
			read: async (res) => {
				if (!res.ok) throw httpError(res);
				const blob = await res.blob();
				if (blob.size === 0 || !(await looksLike(blob, op.out.magic))) {
					throw new ServerError("bad-output", "The server answered, but not with a valid converted file.");
				}
				return new Blob([blob], { type: op.out.type });
			},
		},
	);
}
