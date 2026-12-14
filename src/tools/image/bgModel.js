/**
 * Main-thread side of the background remover: owns one model worker, loads
 * the model on request, and turns an image into a model-resolution mask.
 * Masks are cached per image so changing settings never re-runs the model.
 */
import { MODEL, normaliseMask, toTensor } from "./matte";
import { createCanvas, context2d, drawScaled, releaseCanvas } from "./engine";

const BASE = import.meta.env.BASE_URL;
export const MODEL_URL = new URL(`${BASE}${MODEL.file}`, location.origin).href;
const CACHE = "bg-models-v1";

let worker = null;
let ready = null;
let seq = 0;
const pending = new Map();
let onProgress = null;

function getWorker() {
	if (worker) return worker;
	worker = new Worker(new URL("./bgremove.worker.js", import.meta.url), { type: "module" });
	worker.onmessage = ({ data: m }) => {
		if (m.type === "progress") onProgress?.(m.loaded, m.total);
		else if (m.type === "result" || (m.type === "error" && m.id != null)) {
			const p = pending.get(m.id);
			pending.delete(m.id);
			if (!p) return;
			if (m.type === "result") p.resolve(new Float32Array(m.data));
			else p.reject(new Error(m.message));
		}
	};
	worker.onerror = (e) => {
		const err = new Error(e.message || "The background remover crashed. The image may be too large for this device.");
		pending.forEach((p) => p.reject(err));
		pending.clear();
		worker?.terminate();
		worker = null;
		ready = null;
	};
	return worker;
}

/** True when the model is already in this browser's cache (no download needed). */
export async function isModelCached() {
	try {
		if (typeof caches === "undefined") return false;
		const hit = await (await caches.open(CACHE)).match(MODEL_URL);
		return !!hit && Number(hit.headers.get("content-length") || MODEL.bytes) === MODEL.bytes;
	} catch {
		return false;
	}
}

/** Remove the cached model (frees ~44 MB). */
export async function clearModelCache() {
	worker?.terminate();
	worker = null;
	ready = null;
	if (typeof caches !== "undefined") await caches.delete(CACHE);
}

/** Download (first time) and start the model. `progress(loaded, total)` reports the download. */
export function loadModel(progress) {
	onProgress = progress;
	if (ready) return ready;
	const w = getWorker();
	ready = new Promise((resolve, reject) => {
		const listen = ({ data: m }) => {
			if (m.type === "ready") {
				w.removeEventListener("message", listen);
				resolve();
			} else if (m.type === "error" && m.id == null) {
				w.removeEventListener("message", listen);
				ready = null;
				reject(new Error(m.message));
			}
		};
		w.addEventListener("message", listen);
		w.postMessage({ type: "load", url: MODEL_URL, bytes: MODEL.bytes });
	});
	return ready;
}

function infer(tensor) {
	const w = getWorker();
	const id = ++seq;
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve, reject });
		w.postMessage({ type: "infer", id, data: tensor.buffer, size: MODEL.size }, [tensor.buffer]);
	});
}

// Inference runs one image at a time; keyed promises let preview and export share a result.
const masks = new Map();
let queue = Promise.resolve();

/** Model-resolution (MODEL.size²) mask for an image, computed once per key. */
export function maskFor(key, bitmap) {
	if (masks.has(key)) return masks.get(key);
	const job = queue.then(async () => {
		await loadModel(onProgress);
		const s = MODEL.size;
		const c = createCanvas(s, s);
		const ctx = context2d(c);
		drawScaled(ctx, bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, s, s);
		const rgba = ctx.getImageData(0, 0, s, s).data;
		releaseCanvas(c);
		return normaliseMask(await infer(toTensor(rgba, s)));
	});
	queue = job.catch(() => {});
	masks.set(key, job);
	job.catch(() => masks.delete(key));
	return job;
}

export function forgetMask(key) {
	masks.delete(key);
}
