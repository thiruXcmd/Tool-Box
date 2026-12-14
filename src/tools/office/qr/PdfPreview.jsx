import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { usePdfDocument } from "../../../hooks/usePdfDocument";
import { PdfThumbnail } from "../../../components/pdf/PdfThumbnail";
import { Button } from "../../../components/common/Button";
/** Renders generated PDF bytes (real pdf.js render) with a pager for multi-page exports. */
export function PdfPreview({ bytes, busy, error, width: maxWidth = 380 }) {
	const box = useRef(null);
	const [avail, setAvail] = useState(maxWidth + 24);
	useEffect(() => {
		const el = box.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const ro = new ResizeObserver(() => setAvail(el.clientWidth));
		ro.observe(el);
		setAvail(el.clientWidth);
		return () => ro.disconnect();
	}, []);
	const width = Math.max(160, Math.min(maxWidth, Math.floor(avail - 24)));
	const { doc } = usePdfDocument(bytes);
	const [page, setPage] = useState(1);
	const pages = doc?.numPages ?? 1;
	const current = Math.min(page, pages);
	return (
		<div ref={box} className="flex min-w-0 flex-col items-center gap-3" data-testid="pdf-preview">
			<div className="relative rounded-xl bg-canvas p-3">
				{doc ? (
					<PdfThumbnail doc={doc} pageNumber={current} width={width} className="rounded shadow-card" />
				) : (
					<div
						className="animate-pulse rounded bg-surface-3"
						style={{
							width,
							height: width * 1.41,
						}}
					/>
				)}
				{busy && (
					<div className="absolute top-5 right-5 rounded-full bg-surface/90 p-1.5 shadow">
						<Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
					</div>
				)}
			</div>
			{error && <p className="text-xs text-danger">{error}</p>}
			{pages > 1 && (
				<div className="flex items-center gap-2 text-[13px] text-muted">
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Previous page"
						disabled={current <= 1}
						onClick={() => setPage(current - 1)}
					>
						<ChevronLeft className="h-4 w-4" />
					</Button>
					<span className="tabular-nums">
						Page {current} of {pages}
					</span>
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Next page"
						disabled={current >= pages}
						onClick={() => setPage(current + 1)}
					>
						<ChevronRight className="h-4 w-4" />
					</Button>
				</div>
			)}
		</div>
	);
}
