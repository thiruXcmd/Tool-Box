/**
 * The editor's PDF engine: PDFium compiled to WebAssembly (via EmbedPDF),
 * running in a Web Worker on this device.
 *
 * The wasm is served from our own origin (public/pdfium) and font fallback is
 * switched off, so the engine never makes a request to another site.
 */
import { useEffect, useState } from "react";
const WASM_URL = `${import.meta.env.BASE_URL}pdfium/pdfium.wasm`;
export function usePdfiumEngine() {
	const [engine, setEngine] = useState(null);
	const [error, setError] = useState(null);
	useEffect(() => {
		let cancelled = false;
		let created = null;
		(async () => {
			try {
				const { createPdfiumEngine } = await import("@embedpdf/engines/pdfium-worker-engine");
				if (cancelled) return;
				// fontFallback: null — never fetch fonts from a CDN.
				// The engine's worker runs from a blob: URL, so the wasm path must be absolute.
				created = createPdfiumEngine(new URL(WASM_URL, window.location.href).href, { fontFallback: null });
				setEngine(created);
			} catch (e) {
				if (!cancelled) setError(e);
			}
		})();
		return () => {
			cancelled = true;
			try {
				created?.closeAllDocuments?.().wait(
					() => created?.destroy?.(),
					() => created?.destroy?.(),
				);
			} catch {
				created?.destroy?.();
			}
		};
	}, []);
	return {
		engine,
		error,
	};
}
