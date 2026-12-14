import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { usePdfDocument } from "../../hooks/usePdfDocument";
import { runPdfJob } from "../../services/pdf-engine/client";
import { PdfThumbnail } from "./PdfThumbnail";
/** Renders page 1 of the given PDF bytes. */
export function PdfPagePreview({ bytes, width = 320, busy }) {
	const { doc } = usePdfDocument(bytes);
	return (
		<div className="relative inline-block">
			{doc ? (
				<PdfThumbnail key={doc.fingerprints?.[0] ?? String(bytes?.length)} doc={doc} pageNumber={1} width={width} />
			) : (
				<div
					className="animate-pulse rounded bg-surface-3"
					style={{
						width,
						height: width * 1.3,
					}}
				/>
			)}
			{busy && (
				<div className="absolute top-2 right-2 rounded-full bg-surface/90 p-1.5 shadow">
					<Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
				</div>
			)}
		</div>
	);
}
/**
 * Live, genuine preview: extracts page `pageIndex` once, then re-runs the real
 * operation on that single page (debounced) whenever options change.
 */
export function useLivePreview(source, build, deps, pageIndex = 0) {
	const [onePage, setOnePage] = useState(null);
	const [preview, setPreview] = useState(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);
	const buildRef = useRef(build);
	buildRef.current = build;
	useEffect(() => {
		setOnePage(null);
		setPreview(null);
		if (!source) return;
		const ac = new AbortController();
		runPdfJob("splitPdf", [source, [[pageIndex]]], { signal: ac.signal })
			.then(([p]) => setOnePage(p))
			.catch(() => {});
		return () => ac.abort();
	}, [source, pageIndex]);
	useEffect(() => {
		if (!onePage || !buildRef.current) return;
		const ac = new AbortController();
		setBusy(true);
		const t = setTimeout(() => {
			buildRef
				.current(onePage, ac.signal)
				.then((out) => {
					if (ac.signal.aborted) return;
					setPreview(out);
					setError(null);
				})
				.catch((e) => {
					if (!ac.signal.aborted && e.name !== "AbortError") setError(e.message);
				})
				.finally(() => !ac.signal.aborted && setBusy(false));
		}, 350);
		return () => {
			clearTimeout(t);
			ac.abort();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [onePage, ...deps]);
	return {
		preview: preview ?? onePage,
		busy,
		error,
	};
}
