/// <reference lib="webworker" />
/**
 * Runs pdf-lib operations off the main thread so large files never freeze the UI.
 * The worker has no network code: it receives bytes, returns bytes.
 */
import { operations, PdfEngineError } from "../services/pdf-engine/operations";
function collectTransfers(value, out = new Set()) {
	if (value instanceof Uint8Array) out.add(value.buffer);
	else if (Array.isArray(value)) value.forEach((v) => collectTransfers(v, out));
	else if (value && typeof value === "object") Object.values(value).forEach((v) => collectTransfers(v, out));
	return [...out];
}
self.onmessage = async (event) => {
	const { op, args } = event.data;
	const fn = operations[op];
	if (!fn) {
		self.postMessage({
			type: "error",
			message: `Unknown operation: ${op}`,
		});
		return;
	}
	const ctx = {
		progress: (fraction, label) =>
			self.postMessage({
				type: "progress",
				fraction,
				label,
			}),
	};
	try {
		const value = await fn(...args, ctx);
		self.postMessage(
			{
				type: "result",
				value,
			},
			collectTransfers(value),
		);
	} catch (e) {
		const err = e;
		const message =
			e instanceof PdfEngineError
				? err.message
				: /out of memory|allocation failed|invalid array length/i.test(err?.message ?? "")
					? "Your browser ran out of memory processing this file. Try a smaller file or close other tabs."
					: `Processing failed: ${err?.message ?? "unknown error"}`;
		self.postMessage({
			type: "error",
			message,
			code: e?.code,
		});
	}
};
