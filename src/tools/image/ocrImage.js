import { context2d, createCanvas, decodeImage, drawScaled, releaseCanvas, renderImage } from "./engine";
import { layoutText } from "./ocrLayout";

const BASE = import.meta.env.BASE_URL;

/** Longest side the image is read at: enough for small print, bounded for memory. */
const MAX_SIDE = 4200;
/** Small images (screenshots, crops) are enlarged so letters are big enough to read reliably. */
const TARGET_SIDE = 2000;
const MAX_UPSCALE = 3;

export function readScale(width, height) {
	const side = Math.max(width, height);
	return Math.min(MAX_SIDE / side, Math.max(1, Math.min(MAX_UPSCALE, TARGET_SIDE / side)));
}

/**
 * Clean the canvas up for reading in a worker (the page stays responsive).
 * Resolves with what was done; the canvas then holds the cleaned grey image.
 */
function startEnhance(canvas, scale) {
	const { width, height } = canvas;
	const ctx = context2d(canvas);
	const pixels = ctx.getImageData(0, 0, width, height);
	const worker = new Worker(new URL("./enhance.worker.js", import.meta.url), { type: "module" });
	let settle = null;
	const promise = new Promise((resolve, reject) => {
		settle = { resolve, reject };
		worker.onmessage = (e) => {
			worker.terminate();
			if (!e.data.ok) return reject(new Error(e.data.message));
			ctx.putImageData(new ImageData(new Uint8ClampedArray(e.data.data), width, height), 0, 0);
			resolve(e.data.info);
		};
		worker.onerror = (e) => {
			worker.terminate();
			reject(new Error(e.message || "The image worker crashed. The image may be too large for this device."));
		};
	});
	// The pixels move to the worker (no copy) and come back cleaned.
	worker.postMessage({ data: pixels.data.buffer, width, height, scale }, [pixels.data.buffer]);
	return {
		promise,
		stop: () => {
			worker.terminate();
			settle.reject(new DOMException("Cancelled", "AbortError"));
		},
	};
}

/**
 * A text reader that can read many images in a row. The recogniser is loaded on the first
 * read and kept for the next ones (loading it is the slow part); `close()` frees it.
 * Cancelling a read stops the recogniser; the next read starts a fresh one.
 */
export function createOcrReader() {
	let worker = null;
	let loading = null;
	// Progress of the read in flight: the recogniser's logger reports through it.
	let report = null;
	const load = () => {
		loading ??= (async () => {
			const { createWorker, OEM, PSM } = await import("tesseract.js");
			const w = await createWorker("eng", OEM.LSTM_ONLY, {
				workerPath: `${BASE}ocr/worker.min.js`,
				corePath: `${BASE}ocr/core`,
				langPath: `${BASE}ocr/lang`,
				workerBlobURL: false,
				gzip: true,
				logger: (m) => {
					if (m.status === "recognizing text") report?.(0.2 + m.progress * 0.75, "Reading text");
					else if (/load|initializ/i.test(m.status)) report?.(0.05 + m.progress * 0.15, "Loading text recognition");
				},
			});
			await w.setParameters({
				tessedit_pageseg_mode: PSM.AUTO,
				preserve_interword_spaces: "1",
			});
			worker = w;
			return w;
		})();
		// A failed load is not kept: the next read tries again.
		loading.catch(() => {
			loading = null;
		});
		return loading;
	};
	const kill = () => {
		const w = worker;
		const l = loading;
		worker = null;
		loading = null;
		if (w) void w.terminate().catch(() => undefined);
		else l?.then((x) => x.terminate()).catch(() => undefined);
	};

	/**
	 * Recognise the text in an image file, keeping its layout.
	 * `enhance` (default on) cleans the photo up first: lighting, contrast, softness and tilt.
	 * Returns `{ text, confidence, words, width, height, enhanced }`; `confidence` is 0–100.
	 */
	async function read(file, opts = {}) {
		const { signal, onProgress, enhance = true } = opts;
		const aborted = () => {
			if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
		};
		aborted();
		report = onProgress;
		onProgress?.(0.02, "Opening image");
		const bitmap = await decodeImage(file);
		const { width, height } = bitmap;
		const scale = readScale(width, height);
		let canvas = createCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
		try {
			const ctx = context2d(canvas);
			// Transparent areas become white, so dark text on a transparent PNG stays readable.
			ctx.fillStyle = "#ffffff";
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			drawScaled(ctx, bitmap, 0, 0, width, height, 0, 0, canvas.width, canvas.height);
		} finally {
			bitmap.close();
		}
		// The clean-up runs while the recogniser loads, so it adds little to the total time.
		const cleanup = enhance ? startEnhance(canvas, scale) : null;
		cleanup?.promise.catch(() => undefined);
		const stop = () => {
			cleanup?.stop();
			kill();
		};
		signal?.addEventListener("abort", stop);
		try {
			aborted();
			onProgress?.(0.05, worker ? "Cleaning up image" : "Loading text recognition");
			const w = await load();
			aborted();
			let enhanced = null;
			if (cleanup) {
				onProgress?.(0.2, "Cleaning up image");
				enhanced = await cleanup.promise;
				aborted();
				if (enhanced.skew) {
					// Straighten tilted text: rotate back, filling the revealed corners with white.
					const straight = renderImage(canvas, { rotate: -enhanced.skew, background: "#ffffff" });
					releaseCanvas(canvas);
					canvas = straight;
				}
			}
			const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
			aborted();
			onProgress?.(0.97, "Laying out text");
			const lines = [];
			for (const block of data.blocks ?? [])
				for (const para of block.paragraphs ?? [])
					for (const line of para.lines ?? [])
						lines.push({
							words: (line.words ?? []).map((wd) => ({
								text: wd.text,
								confidence: wd.confidence,
								x0: wd.bbox.x0,
								y0: wd.bbox.y0,
								x1: wd.bbox.x1,
								y1: wd.bbox.y1,
							})),
						});
			const words = lines.flatMap((l) => l.words).filter((wd) => wd.text?.trim());
			const confidence = words.length ? words.reduce((t, wd) => t + wd.confidence, 0) / words.length : 0;
			return { text: layoutText(lines), confidence, words: words.length, width, height, enhanced };
		} finally {
			signal?.removeEventListener("abort", stop);
			if (report === onProgress) report = null;
			cleanup?.stop();
			releaseCanvas(canvas);
		}
	}
	return { read, close: kill };
}

/** Read one image with a recogniser of its own, freed afterwards. */
export async function recognizeImage(file, opts = {}) {
	const reader = createOcrReader();
	try {
		return await reader.read(file, opts);
	} finally {
		reader.close();
	}
}
