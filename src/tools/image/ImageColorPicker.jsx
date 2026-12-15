import { useEffect, useRef, useState } from "react";
import { useMediaZoom } from "../../hooks/useFileZoom";
import { Check, Copy, Pipette, RotateCcw, Trash2 } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { Button } from "../../components/common/Button";
import { Card, Panel } from "../../components/common/Misc";
import { Segmented } from "../../components/common/Field";
import { useToast } from "../../components/common/Toaster";
import { cn } from "../../utils/cn";
import { IMAGE_EXT, context2d, createCanvas, decodeImage, drawScaled, releaseCanvas } from "./engine";
import { buildPalette } from "./quantize";

/* ───────────── colour maths (pure) ───────────── */

export const toHex = ([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();

export function toHsl([r, g, b]) {
	r /= 255;
	g /= 255;
	b /= 255;
	const max = Math.max(r, g, b),
		min = Math.min(r, g, b),
		l = (max + min) / 2;
	let h = 0,
		s = 0;
	if (max !== min) {
		const d = max - min;
		s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
		h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
		h *= 60;
	}
	return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export function toCmyk([r, g, b]) {
	const k = 1 - Math.max(r, g, b) / 255;
	if (k >= 1) return [0, 0, 0, 100];
	return [r, g, b].map((v) => Math.round(((1 - v / 255 - k) / (1 - k)) * 100)).concat(Math.round(k * 100));
}

/** Pick black or white text for legibility on a colour (WCAG relative luminance). */
export function readableInk([r, g, b]) {
	const lin = (v) => {
		v /= 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
	return L > 0.179 ? "#0b0b18" : "#ffffff";
}

export const formatColour = (rgb, fmt) => {
	if (fmt === "hex") return toHex(rgb);
	if (fmt === "rgb") return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
	if (fmt === "hsl") {
		const [h, s, l] = toHsl(rgb);
		return `hsl(${h}, ${s}%, ${l}%)`;
	}
	const [c, m, y, k] = toCmyk(rgb);
	return `cmyk(${c}%, ${m}%, ${y}%, ${k}%)`;
};

/* ───────────── component ───────────── */

function CopyChip({ text }) {
	const [done, setDone] = useState(false);
	return (
		<button
			type="button"
			onClick={async () => {
				try {
					await navigator.clipboard.writeText(text);
					setDone(true);
					setTimeout(() => setDone(false), 1200);
				} catch {
					/* clipboard blocked: the value is still selectable */
				}
			}}
			className="flex w-full items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-left font-mono text-[12px] text-ink hover:bg-surface-2"
			aria-label={`Copy ${text}`}
		>
			<span className="truncate select-all">{text}</span>
			{done ? (
				<Check className="h-3.5 w-3.5 shrink-0 text-success" />
			) : (
				<Copy className="h-3.5 w-3.5 shrink-0 text-muted" />
			)}
		</button>
	);
}

const LOUPE = 11; // pixels across the magnifier

export default function ImageColorPicker() {
	const toast = useToast();
	const [file, setFile] = useState(null);
	const [img, setImg] = useState(null);
	const [hover, setHover] = useState(null);
	const [current, setCurrent] = useState(null);
	const [picked, setPicked] = useState([]);
	const [palette, setPalette] = useState([]);
	const [fmt, setFmt] = useState("hex");
	const canvasRef = useRef(null);
	const loupeRef = useRef(null);
	// Ctrl+wheel / Ctrl+= − 0 over the image zoom it; elsewhere the browser zooms the page.
	const stageRef = useRef(null);
	const view = useMediaZoom(stageRef, canvasRef, { enabled: !!file, key: img });
	const pixels = useRef(null);
	useEffect(() => {
		if (!file) return;
		let alive = true;
		decodeImage(file).then(
			(bmp) => {
				if (!alive) return bmp.close();
				// Work on a copy capped at 4096 px: plenty for picking, cheap on memory.
				const s = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
				const w = Math.max(1, Math.round(bmp.width * s)),
					h = Math.max(1, Math.round(bmp.height * s));
				const c = canvasRef.current;
				c.width = w;
				c.height = h;
				const ctx = c.getContext("2d", { willReadFrequently: true });
				ctx.drawImage(bmp, 0, 0, w, h);
				pixels.current = ctx.getImageData(0, 0, w, h);
				// Dominant colours from a small copy.
				const ps = Math.min(1, 160 / Math.max(w, h));
				const small = createCanvas(Math.max(1, Math.round(w * ps)), Math.max(1, Math.round(h * ps)));
				const sctx = context2d(small);
				drawScaled(sctx, c, 0, 0, w, h, 0, 0, small.width, small.height);
				const data = sctx.getImageData(0, 0, small.width, small.height).data;
				releaseCanvas(small);
				setPalette(
					buildPalette(data, 8)
						.filter((p) => p[3] > 128)
						.map((p) => p.slice(0, 3)),
				);
				setImg({ width: bmp.width, height: bmp.height, w, h });
				bmp.close();
			},
			() => {
				toast.error("Could not open image", "It may be damaged or in an unsupported format.");
				setFile(null);
			},
		);
		return () => {
			alive = false;
		};
	}, [file, toast]);
	const sample = (e) => {
		const c = canvasRef.current,
			data = pixels.current;
		if (!c || !data) return null;
		const box = c.getBoundingClientRect();
		const x = Math.floor(((e.clientX - box.left) / box.width) * data.width),
			y = Math.floor(((e.clientY - box.top) / box.height) * data.height);
		if (x < 0 || y < 0 || x >= data.width || y >= data.height) return null;
		const i = (y * data.width + x) * 4;
		return {
			x,
			y,
			rgb: [data.data[i], data.data[i + 1], data.data[i + 2]],
			cx: e.clientX - box.left,
			cy: e.clientY - box.top,
		};
	};
	// Draw the magnifier around the hovered pixel.
	useEffect(() => {
		const l = loupeRef.current,
			data = pixels.current;
		if (!l || !hover || !data) return;
		const ctx = l.getContext("2d");
		const cell = l.width / LOUPE,
			half = LOUPE >> 1;
		ctx.clearRect(0, 0, l.width, l.height);
		for (let dy = -half; dy <= half; dy++)
			for (let dx = -half; dx <= half; dx++) {
				const x = hover.x + dx,
					y = hover.y + dy;
				if (x < 0 || y < 0 || x >= data.width || y >= data.height) continue;
				const i = (y * data.width + x) * 4;
				ctx.fillStyle = `rgb(${data.data[i]},${data.data[i + 1]},${data.data[i + 2]})`;
				ctx.fillRect((dx + half) * cell, (dy + half) * cell, cell, cell);
			}
		ctx.strokeStyle = readableInk(hover.rgb);
		ctx.lineWidth = 2;
		ctx.strokeRect(half * cell, half * cell, cell, cell);
	}, [hover]);
	const pick = (rgb) => {
		setCurrent(rgb);
		setPicked((p) => [rgb, ...p.filter((q) => toHex(q) !== toHex(rgb))].slice(0, 24));
	};
	const screenPick = async () => {
		try {
			const { sRGBHex } = await new window.EyeDropper().open();
			const n = parseInt(sRGBHex.slice(1), 16);
			pick([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
		} catch {
			/* user pressed Esc */
		}
	};
	if (!file)
		return (
			<FileDropzone extensions={IMAGE_EXT} onFiles={(f) => setFile(f[0])} title="Drop an image to pick colours from" />
		);
	const shown = hover?.rgb ?? current;
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_320px]">
			<Card className="checkerboard relative overflow-hidden">
				<div ref={stageRef} className="flex max-h-[80vh] overflow-auto p-4">
					<div className="relative m-auto">
						<canvas
							ref={canvasRef}
							className="block max-h-[70vh] max-w-full cursor-crosshair"
							style={{ imageRendering: view.zoom >= 3 ? "pixelated" : "auto", ...view.style }}
							onPointerMove={(e) => setHover(sample(e))}
							onPointerLeave={() => setHover(null)}
							onClick={(e) => {
								const s = sample(e);
								if (s) pick(s.rgb);
							}}
							data-testid="picker-canvas"
							aria-label="Image. Click to pick a colour."
						/>
						{hover && (
							<div
								className="pointer-events-none absolute z-10 overflow-hidden rounded-full border-2 border-white shadow-lift"
								style={{ left: hover.cx + 18, top: hover.cy + 18, width: 110, height: 110 }}
							>
								<canvas ref={loupeRef} width={110} height={110} style={{ imageRendering: "pixelated" }} />
							</div>
						)}
					</div>
				</div>
				{!img && <div className="absolute inset-0 animate-pulse bg-surface-2" />}
			</Card>
			<div className="space-y-4">
				<Panel title="Colour">
					<div
						className="flex h-20 items-end rounded-xl border border-line p-2.5 text-xs font-semibold"
						style={{ background: shown ? toHex(shown) : "transparent", color: shown ? readableInk(shown) : undefined }}
						data-testid="colour-swatch"
					>
						{shown ? toHex(shown) : <span className="font-normal text-muted">Hover over the image, click to pick</span>}
					</div>
					{shown && (
						<div className="mt-3 space-y-1.5" data-testid="colour-values">
							{["hex", "rgb", "hsl", "cmyk"].map((f) => (
								<CopyChip key={f} text={formatColour(shown, f)} />
							))}
						</div>
					)}
					{"EyeDropper" in window && (
						<Button
							size="sm"
							variant="outline"
							className="mt-3 w-full"
							icon={<Pipette className="h-4 w-4" />}
							onClick={screenPick}
						>
							Pick from anywhere on screen
						</Button>
					)}
				</Panel>
				{picked.length > 0 && (
					<Panel title={`Picked (${picked.length})`}>
						<Segmented
							size="sm"
							value={fmt}
							onChange={setFmt}
							options={[
								{ value: "hex", label: "HEX" },
								{ value: "rgb", label: "RGB" },
								{ value: "hsl", label: "HSL" },
							]}
						/>
						<div className="mt-3 grid grid-cols-6 gap-1.5" data-testid="picked">
							{picked.map((c) => (
								<button
									key={toHex(c)}
									type="button"
									onClick={() => setCurrent(c)}
									className={cn(
										"aspect-square rounded-lg border border-line",
										current && toHex(current) === toHex(c) && "ring-2 ring-accent ring-offset-1 ring-offset-surface",
									)}
									style={{ background: toHex(c) }}
									title={toHex(c)}
									aria-label={`Select ${toHex(c)}`}
								/>
							))}
						</div>
						<div className="mt-3 flex gap-2">
							<Button
								size="sm"
								variant="outline"
								className="flex-1"
								icon={<Copy className="h-3.5 w-3.5" />}
								onClick={() =>
									navigator.clipboard.writeText(picked.map((c) => formatColour(c, fmt)).join("\n")).then(
										() => toast.success("Copied", `${picked.length} colours`),
										() => {},
									)
								}
							>
								Copy all
							</Button>
							<Button size="icon" variant="ghost" onClick={() => setPicked([])} aria-label="Clear picked colours">
								<Trash2 className="h-4 w-4" />
							</Button>
						</div>
					</Panel>
				)}
				{palette.length > 0 && (
					<Panel title="Dominant colours">
						<div className="flex h-12 overflow-hidden rounded-xl border border-line" data-testid="palette">
							{palette.map((c) => (
								<button
									key={toHex(c)}
									type="button"
									onClick={() => pick(c)}
									className="flex-1 transition hover:flex-[1.6]"
									style={{ background: toHex(c) }}
									title={toHex(c)}
									aria-label={`Pick ${toHex(c)}`}
								/>
							))}
						</div>
					</Panel>
				)}
				<Button
					variant="ghost"
					size="sm"
					icon={<RotateCcw className="h-4 w-4" />}
					onClick={() => {
						setFile(null);
						setImg(null);
						setHover(null);
						setPalette([]);
						pixels.current = null;
					}}
				>
					Choose another image
				</Button>
			</div>
		</div>
	);
}
