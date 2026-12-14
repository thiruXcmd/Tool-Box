/**
 * Runs the background-removal model off the main thread.
 * Messages in:  { type: "load", url, bytes } | { type: "infer", id, data, size }
 * Messages out: { type: "progress", loaded, total } | { type: "ready" }
 *               | { type: "result", id, data } | { type: "error", id?, message }
 */
import * as ort from "onnxruntime-web/wasm";

const CACHE = "bg-models-v1";
let session = null;
let inputName = "";

// One thread: multi-threading needs cross-origin isolation headers we can't rely on.
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

/** Model bytes from the browser cache, or downloaded once (with progress) and cached. */
async function modelBytes(url, expected) {
	const cache = typeof caches !== "undefined" ? await caches.open(CACHE) : null;
	const hit = cache && (await cache.match(url));
	if (hit) {
		const buf = await hit.arrayBuffer();
		if (!expected || buf.byteLength === expected) return buf;
		await cache.delete(url);
	}
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Could not download the model (${res.status}).`);
	const total = Number(res.headers.get("content-length")) || expected || 0;
	const reader = res.body.getReader();
	const chunks = [];
	let loaded = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		loaded += value.length;
		self.postMessage({ type: "progress", loaded, total });
	}
	if (expected && loaded !== expected) throw new Error("The model download was incomplete. Please try again.");
	const buf = new Uint8Array(loaded);
	let at = 0;
	for (const c of chunks) {
		buf.set(c, at);
		at += c.length;
	}
	try {
		await cache?.put(url, new Response(buf, { headers: { "content-type": "application/octet-stream" } }));
	} catch {
		// Storage full or blocked: the model still works this session.
	}
	return buf.buffer;
}

self.onmessage = async ({ data: msg }) => {
	try {
		if (msg.type === "load") {
			if (!session) {
				const bytes = await modelBytes(msg.url, msg.bytes);
				session = await ort.InferenceSession.create(new Uint8Array(bytes), {
					executionProviders: ["wasm"],
					graphOptimizationLevel: "all",
				});
				inputName = session.inputNames[0];
			}
			self.postMessage({ type: "ready" });
		} else if (msg.type === "infer") {
			const input = new ort.Tensor("float32", new Float32Array(msg.data), [1, 3, msg.size, msg.size]);
			const out = await session.run({ [inputName]: input });
			const pred = out[session.outputNames[0]].data;
			const copy = new Float32Array(pred.length);
			copy.set(pred);
			self.postMessage({ type: "result", id: msg.id, data: copy.buffer }, [copy.buffer]);
		}
	} catch (e) {
		self.postMessage({ type: "error", id: msg.id, message: e?.message || String(e) });
	}
};
