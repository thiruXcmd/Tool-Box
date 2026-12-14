export class WorkerJobError extends Error {
	code;
	constructor(message, code) {
		super(message);
		this.name = "WorkerJobError";
		this.code = code;
	}
}
/**
 * Run one PDF operation in a dedicated worker.
 * A fresh worker per job keeps memory isolated, and cancelling simply terminates it.
 */
export function runPdfJob(op, args, opts = {}) {
	return new Promise((resolve, reject) => {
		if (opts.signal?.aborted) {
			reject(new DOMException("Cancelled", "AbortError"));
			return;
		}
		const worker = new Worker(new URL("../../workers/pdf.worker.js", import.meta.url), { type: "module" });
		const finish = () => {
			worker.terminate();
			opts.signal?.removeEventListener("abort", onAbort);
		};
		const onAbort = () => {
			finish();
			reject(new DOMException("Cancelled", "AbortError"));
		};
		opts.signal?.addEventListener("abort", onAbort);
		worker.onmessage = (event) => {
			const msg = event.data;
			if (msg.type === "progress") opts.onProgress?.(msg.fraction, msg.label);
			else if (msg.type === "result") {
				finish();
				resolve(msg.value);
			} else {
				finish();
				reject(new WorkerJobError(msg.message, msg.code));
			}
		};
		worker.onerror = (event) => {
			finish();
			reject(new WorkerJobError(event.message || "The PDF worker crashed. The file may be too large for this device."));
		};
		worker.postMessage({
			op,
			args,
		});
	});
}
