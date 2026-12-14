import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../../utils/cn";
/**
 * Lazily renders one page as a thumbnail when it scrolls into view.
 * `rotation` is an extra visual rotation (organizer previews), applied via CSS.
 */
export function PdfThumbnail({ doc, pageNumber, width = 140, rotation = 0, className }) {
	const holder = useRef(null);
	const canvasRef = useRef(null);
	const [visible, setVisible] = useState(false);
	const [ratio, setRatio] = useState(1.414);
	const [rendered, setRendered] = useState(false);
	useEffect(() => {
		const el = holder.current;
		if (!el) return;
		const io = new IntersectionObserver(([entry]) => entry.isIntersecting && setVisible(true), { rootMargin: "300px" });
		io.observe(el);
		return () => io.disconnect();
	}, []);
	useEffect(() => {
		if (!visible) return;
		let cancelled = false;
		let task = null;
		(async () => {
			try {
				const page = await doc.getPage(pageNumber);
				if (cancelled) return;
				const base = page.getViewport({ scale: 1 });
				setRatio(base.height / base.width);
				const dpr = Math.min(window.devicePixelRatio || 1, 2);
				const viewport = page.getViewport({ scale: (width * dpr) / base.width });
				const canvas = canvasRef.current;
				if (!canvas) return;
				canvas.width = Math.floor(viewport.width);
				canvas.height = Math.floor(viewport.height);
				const t = page.render({
					canvas,
					viewport,
					background: "#ffffff",
				});
				task = t;
				await t.promise;
				if (!cancelled) setRendered(true);
			} catch {}
		})();
		return () => {
			cancelled = true;
			task?.cancel();
		};
	}, [visible, doc, pageNumber, width]);
	const quarter = ((rotation % 360) + 360) % 360;
	const sideways = quarter === 90 || quarter === 270;
	// Box keeps the rotated aspect so the grid stays tidy.
	const boxH = sideways ? width / ratio : width * ratio;
	const scale = sideways ? Math.min(width / (width * ratio), boxH / width) : 1;
	return (
		<div
			ref={holder}
			className={cn("relative flex items-center justify-center", className)}
			style={{
				width,
				height: boxH,
			}}
		>
			<canvas
				ref={canvasRef}
				className="rounded-[3px] bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_2px_6px_rgb(0_0_0/0.08)] transition-transform duration-300"
				style={{
					width,
					height: width * ratio,
					transform: `rotate(${quarter}deg) scale(${scale})`,
				}}
			/>
			{!rendered && (
				<div className="absolute inset-0 flex items-center justify-center">
					<Loader2 className="h-4 w-4 animate-spin text-subtle" />
				</div>
			)}
		</div>
	);
}
