import { useEffect, useMemo, useRef, useState } from "react";
import { useMediaZoom } from "../../hooks/useFileZoom";
import { Crop, RotateCcw } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Card, Panel } from "../../components/common/Misc";
import { TextField } from "../../components/common/Field";
import { useJob } from "../../hooks/useJob";
import { cn } from "../../utils/cn";
import { OutputControls } from "./BatchTools";
import {
	IMAGE_EXT,
	centredAspectRect,
	clampRect,
	decodeImage,
	encodeImage,
	outputFileName,
	releaseCanvas,
	renderImage,
	resolveFormat,
} from "./engine";

const ASPECTS = [
	{ id: "free", label: "Free", value: null },
	{ id: "original", label: "Original", value: "original" },
	{ id: "1:1", label: "1:1", value: 1 },
	{ id: "4:3", label: "4:3", value: 4 / 3 },
	{ id: "3:2", label: "3:2", value: 3 / 2 },
	{ id: "16:9", label: "16:9", value: 16 / 9 },
	{ id: "4:5", label: "4:5", value: 4 / 5 },
	{ id: "9:16", label: "9:16", value: 9 / 16 },
	{ id: "3:4", label: "3:4", value: 3 / 4 },
];
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/**
 * Apply a drag to a crop rect. `mode` is "move" or a handle name. When an
 * aspect ratio is locked, the height follows the width (or vice versa for
 * the n/s handles).
 */
export function dragRect(start, mode, dx, dy, W, H, aspect) {
	if (mode === "move") {
		return {
			...start,
			x: Math.max(0, Math.min(W - start.width, start.x + dx)),
			y: Math.max(0, Math.min(H - start.height, start.y + dy)),
		};
	}
	let { x, y, width: w, height: h } = start;
	const right = x + w,
		bottom = y + h;
	if (mode.includes("w")) {
		x = Math.max(0, Math.min(right - 1, x + dx));
		w = right - x;
	}
	if (mode.includes("e")) w = Math.max(1, Math.min(W - x, w + dx));
	if (mode.includes("n")) {
		y = Math.max(0, Math.min(bottom - 1, y + dy));
		h = bottom - y;
	}
	if (mode.includes("s")) h = Math.max(1, Math.min(H - y, h + dy));
	if (aspect) {
		if (mode === "n" || mode === "s") w = h * aspect;
		else h = w / aspect;
		// Keep inside the image: shrink both sides together if needed.
		const maxW = mode.includes("w") ? right : W - x;
		const maxH = mode.includes("n") ? bottom : H - y;
		const k = Math.min(1, maxW / w, maxH / h);
		w *= k;
		h *= k;
		if (mode.includes("w")) x = right - w;
		if (mode.includes("n")) y = bottom - h;
		if (mode === "n" || mode === "s") x = Math.max(0, Math.min(W - w, start.x + (start.width - w) / 2));
		if (mode === "e" || mode === "w") y = Math.max(0, Math.min(H - h, start.y + (start.height - h) / 2));
	}
	return { x, y, width: w, height: h };
}

export default function ImageCropper() {
	const [file, setFile] = useState(null);
	const [img, setImg] = useState(null);
	const [rect, setRect] = useState(null);
	const [aspectId, setAspectId] = useState("free");
	const [out, setOut] = useState({ format: "same", quality: 92, background: "#ffffff" });
	const stage = useRef(null);
	const drag = useRef(null);
	// Ctrl+wheel / Ctrl+= − 0 over the image zoom it; elsewhere the browser zooms the page.
	const scrollRef = useRef(null);
	const imgRef = useRef(null);
	const view = useMediaZoom(scrollRef, imgRef, { enabled: !!img, key: img });
	const job = useJob();
	useEffect(() => {
		if (!file) return;
		let alive = true;
		const url = URL.createObjectURL(file);
		decodeImage(file).then(
			(bmp) => {
				if (!alive) return bmp.close();
				setImg({ bmp, url, width: bmp.width, height: bmp.height });
				setRect({ x: 0, y: 0, width: bmp.width, height: bmp.height });
			},
			() => setImg({ error: "This image could not be opened." }),
		);
		return () => {
			alive = false;
			URL.revokeObjectURL(url);
		};
	}, [file]);
	useEffect(() => () => img?.bmp?.close(), [img]);
	const aspect = useMemo(() => {
		const a = ASPECTS.find((x) => x.id === aspectId)?.value;
		return a === "original" ? (img ? img.width / img.height : null) : a;
	}, [aspectId, img]);
	const chooseAspect = (id) => {
		setAspectId(id);
		const a = ASPECTS.find((x) => x.id === id)?.value;
		if (!img) return;
		const ratio = a === "original" ? img.width / img.height : a;
		setRect(
			ratio ? centredAspectRect(img.width, img.height, ratio) : { x: 0, y: 0, width: img.width, height: img.height },
		);
	};
	const toImage = (e) => {
		const box = stage.current.getBoundingClientRect();
		return {
			x: ((e.clientX - box.left) * img.width) / box.width,
			y: ((e.clientY - box.top) * img.height) / box.height,
		};
	};
	const onPointerDown = (e, mode) => {
		e.preventDefault();
		e.stopPropagation();
		e.currentTarget.setPointerCapture(e.pointerId);
		drag.current = { mode, start: rect, origin: toImage(e) };
	};
	const onPointerMove = (e) => {
		if (!drag.current) return;
		const p = toImage(e);
		const { mode, start, origin } = drag.current;
		if (mode === "new") {
			const x = Math.max(0, Math.min(origin.x, p.x)),
				y = Math.max(0, Math.min(origin.y, p.y));
			let w = Math.min(img.width, Math.max(origin.x, p.x)) - x,
				h = Math.min(img.height, Math.max(origin.y, p.y)) - y;
			if (aspect) h = w / aspect;
			if (w > 2 && h > 2) setRect(clampRect({ x, y, width: w, height: h }, img.width, img.height));
			return;
		}
		setRect(dragRect(start, mode, p.x - origin.x, p.y - origin.y, img.width, img.height, aspect));
	};
	const onPointerUp = () => {
		if (drag.current) setRect((r) => clampRect(r, img.width, img.height));
		drag.current = null;
	};
	const onKey = (e) => {
		const step = e.shiftKey ? 10 : 1;
		const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
		if (!d) return;
		e.preventDefault();
		setRect((r) => dragRect(r, "move", d[0], d[1], img.width, img.height, null));
	};
	const setField = (k, v) => {
		const n = Math.round(Number(v) || 0);
		let next = { ...rect, [k]: n };
		if (aspect && k === "width") next.height = n / aspect;
		if (aspect && k === "height") next.width = n * aspect;
		setRect(clampRect(next, img.width, img.height));
	};
	const crop = () =>
		job.run(async () => {
			const r = clampRect(rect, img.width, img.height);
			const canvas = renderImage(img.bmp, { crop: r });
			const format = resolveFormat(out.format, file.name);
			try {
				const blob = await encodeImage(canvas, format, { quality: out.quality / 100, background: out.background });
				return { blob, name: outputFileName(file.name, `cropped-${r.width}x${r.height}`, format) };
			} finally {
				releaseCanvas(canvas);
			}
		});
	const reset = () => {
		job.reset();
		setFile(null);
		setImg(null);
		setRect(null);
	};
	if (!file)
		return <FileDropzone extensions={IMAGE_EXT} onFiles={(f) => setFile(f[0])} title="Drop an image to crop" />;
	if (img?.error)
		return (
			<ErrorMessage
				message={img.error}
				action={
					<Button size="sm" onClick={reset}>
						Choose another image
					</Button>
				}
			/>
		);
	if (!img || !rect) return <div className="h-64 animate-pulse rounded-2xl bg-surface-2" />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title="Image cropped"
				preview="image"
				outputs={[job.result]}
				description={`${file.name} · ${img.width} × ${img.height} → ${Math.round(rect.width)} × ${Math.round(rect.height)}`}
				onReset={reset}
				resetLabel="Crop another image"
			>
				<Button size="sm" variant="ghost" onClick={job.reset}>
					Adjust crop
				</Button>
			</ResultPanel>
		);
	const pct = (v, total) => `${(v / total) * 100}%`;
	const r = rect;
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_320px]">
			<Card className="checkerboard overflow-hidden">
				<div ref={scrollRef} className="flex max-h-[80vh] overflow-auto p-4 sm:p-6">
					<div
						ref={stage}
						className="relative m-auto inline-block touch-none select-none"
						onPointerDown={(e) => onPointerDown(e, "new")}
						onPointerMove={onPointerMove}
						onPointerUp={onPointerUp}
						data-testid="crop-stage"
					>
						<img
							ref={imgRef}
							src={img.url}
							alt=""
							draggable={false}
							className="block max-h-[68vh] max-w-full"
							style={view.style}
						/>
						{/* Dim outside the crop with four panels so the crop area shows true colours. */}
						<div className="pointer-events-none absolute inset-0">
							<div className="absolute inset-x-0 top-0 bg-slate-950/55" style={{ height: pct(r.y, img.height) }} />
							<div
								className="absolute inset-x-0 bottom-0 bg-slate-950/55"
								style={{ height: pct(img.height - r.y - r.height, img.height) }}
							/>
							<div
								className="absolute left-0 bg-slate-950/55"
								style={{ top: pct(r.y, img.height), height: pct(r.height, img.height), width: pct(r.x, img.width) }}
							/>
							<div
								className="absolute right-0 bg-slate-950/55"
								style={{
									top: pct(r.y, img.height),
									height: pct(r.height, img.height),
									width: pct(img.width - r.x - r.width, img.width),
								}}
							/>
						</div>
						<div
							role="slider"
							tabIndex={0}
							aria-label="Crop area. Use arrow keys to move."
							aria-valuetext={`${Math.round(r.width)} by ${Math.round(r.height)} at ${Math.round(r.x)}, ${Math.round(r.y)}`}
							onKeyDown={onKey}
							onPointerDown={(e) => onPointerDown(e, "move")}
							className="absolute cursor-move outline-none ring-white focus-visible:ring-2"
							style={{
								left: pct(r.x, img.width),
								top: pct(r.y, img.height),
								width: pct(r.width, img.width),
								height: pct(r.height, img.height),
								boxShadow: "0 0 0 1px rgba(255,255,255,0.9)",
							}}
							data-testid="crop-box"
						>
							{/* Rule-of-thirds guides */}
							<div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
								{Array.from({ length: 9 }, (_, i) => (
									<div key={i} className="border border-white/25" />
								))}
							</div>
							{HANDLES.map((h) => (
								<span
									key={h}
									onPointerDown={(e) => onPointerDown(e, h)}
									className={cn(
										"absolute h-3.5 w-3.5 rounded-sm border border-slate-900/40 bg-white shadow",
										h.includes("n") ? "-top-[7px]" : h.includes("s") ? "-bottom-[7px]" : "top-1/2 -mt-[7px]",
										h.includes("w") ? "-left-[7px]" : h.includes("e") ? "-right-[7px]" : "left-1/2 -ml-[7px]",
									)}
									style={{ cursor: `${h}-resize` }}
									data-testid={`handle-${h}`}
								/>
							))}
						</div>
					</div>
				</div>
			</Card>
			<div className="space-y-4">
				<Panel title="Crop">
					<div className="space-y-4">
						<div>
							<p className="mb-1.5 text-[13px] font-medium text-ink">Aspect ratio</p>
							<div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Aspect ratio">
								{ASPECTS.map((a) => (
									<button
										key={a.id}
										type="button"
										role="radio"
										aria-checked={aspectId === a.id}
										onClick={() => chooseAspect(a.id)}
										className={cn(
											"h-8 rounded-full border px-3 text-xs font-medium transition",
											aspectId === a.id
												? "border-transparent bg-pill text-pill-ink"
												: "border-line text-muted hover:text-ink",
										)}
									>
										{a.label}
									</button>
								))}
							</div>
						</div>
						<div className="grid grid-cols-2 gap-3">
							<TextField
								label="Width"
								type="number"
								min={1}
								value={Math.round(r.width)}
								onChange={(e) => setField("width", e.target.value)}
								data-testid="crop-width"
							/>
							<TextField
								label="Height"
								type="number"
								min={1}
								value={Math.round(r.height)}
								onChange={(e) => setField("height", e.target.value)}
								data-testid="crop-height"
							/>
							<TextField
								label="X"
								type="number"
								min={0}
								value={Math.round(r.x)}
								onChange={(e) => setField("x", e.target.value)}
							/>
							<TextField
								label="Y"
								type="number"
								min={0}
								value={Math.round(r.y)}
								onChange={(e) => setField("y", e.target.value)}
							/>
						</div>
						<p className="text-xs text-muted">
							Original {img.width} × {img.height}. Drag on the image to draw a new crop; arrow keys nudge it (Shift for
							10 px).
						</p>
						<OutputControls value={out} onChange={setOut} sampleName={file.name} />
					</div>
					<div className="mt-5 flex flex-col gap-2">
						<Button
							variant="primary"
							size="lg"
							icon={<Crop className="h-4 w-4" />}
							onClick={crop}
							disabled={job.running}
							data-testid="run"
						>
							Crop image
						</Button>
						<Button
							size="sm"
							variant="ghost"
							icon={<RotateCcw className="h-4 w-4" />}
							onClick={() => chooseAspect(aspectId)}
						>
							Reset crop
						</Button>
					</div>
				</Panel>
				{job.status === "running" && <ProcessingProgress progress={job.progress} label="Cropping…" />}
				{job.status === "error" && <ErrorMessage message={job.error} />}
			</div>
		</div>
	);
}
