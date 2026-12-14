import { useCallback, useMemo, useState } from "react";
import { FlipHorizontal2, FlipVertical2, ImageDown, Maximize2, Repeat, RotateCcw, RotateCw } from "lucide-react";
import { ColorField, Segmented, SelectField, SliderField, TextField, Toggle } from "../../components/common/Field";
import { Button } from "../../components/common/Button";
import { BatchImageTool } from "./BatchImageTool";
import {
	FORMATS,
	IMAGE_EXT,
	decodeImage,
	encodeImage,
	encodeQuantizedPng,
	inputFormat,
	keepFormat,
	outputFileName,
	releaseCanvas,
	renderImage,
	resolveFormat,
	targetSize,
} from "./engine";

/* ───────────── shared controls ───────────── */

const FORMAT_OPTIONS = [
	{ value: "same", label: "Same as original" },
	{ value: "jpeg", label: "JPG" },
	{ value: "png", label: "PNG" },
	{ value: "webp", label: "WebP" },
	{ value: "bmp", label: "BMP" },
];

/** Format, quality and background controls used by most image tools. */
export function OutputControls({
	value,
	onChange,
	allowSame = true,
	formats = ["jpeg", "png", "webp", "bmp"],
	showFormat = true,
	sampleName,
}) {
	const set = (patch) => onChange({ ...value, ...patch });
	const fmt = value.format === "same" ? (sampleName ? keepFormat(sampleName) : null) : value.format;
	// With "same" and a mixed batch, quality applies only to the JPG/WebP files.
	const lossy = fmt ? FORMATS[fmt].lossy : true;
	const opaque = fmt ? !FORMATS[fmt].alpha : false;
	return (
		<>
			{showFormat && (
				<SelectField
					label="Output format"
					value={value.format}
					onChange={(e) => set({ format: e.target.value })}
					options={FORMAT_OPTIONS.filter((o) => (o.value === "same" ? allowSame : formats.includes(o.value)))}
					data-testid="format"
				/>
			)}
			{lossy && (
				<SliderField
					label={fmt ? "Quality" : "Quality (JPG & WebP files)"}
					value={value.quality}
					onChange={(quality) => set({ quality })}
					min={10}
					max={100}
					format={(v) => `${v}%`}
				/>
			)}
			{opaque && (
				<ColorField
					label="Fill transparent areas with"
					value={value.background}
					onChange={(background) => set({ background })}
				/>
			)}
		</>
	);
}

const DEFAULT_OUTPUT = { format: "same", quality: 90, background: "#ffffff" };

async function withBitmap(file, fn) {
	const bmp = await decodeImage(file);
	try {
		return await fn(bmp);
	} finally {
		bmp.close();
	}
}

async function encodeOut(canvas, out, name) {
	const format = resolveFormat(out.format, name);
	try {
		return {
			format,
			blob: await encodeImage(canvas, format, { quality: out.quality / 100, background: out.background }),
		};
	} finally {
		releaseCanvas(canvas);
	}
}

/* ───────────── Image Compressor ───────────── */

export function ImageCompressor() {
	const [s, setS] = useState({
		format: "same",
		quality: 75,
		background: "#ffffff",
		png: "palette",
		colours: 256,
		dither: true,
		maxSide: 0,
	});
	const settings = useMemo(() => s, [s]);
	const process = useCallback(
		async (item, st, { signal }) =>
			withBitmap(item.file, async (bmp) => {
				const size =
					st.maxSide > 0
						? targetSize(bmp.width, bmp.height, { mode: "fit", width: st.maxSide, height: st.maxSide, noUpscale: true })
						: { width: bmp.width, height: bmp.height };
				const resized = size.width !== bmp.width || size.height !== bmp.height;
				const canvas = renderImage(bmp, { size });
				const format = resolveFormat(st.format, item.file.name);
				let blob;
				try {
					if (format === "png" && st.png === "palette")
						blob = await encodeQuantizedPng(canvas, { colours: st.colours, dither: st.dither, signal });
					else blob = await encodeImage(canvas, format, { quality: st.quality / 100, background: st.background });
				} finally {
					releaseCanvas(canvas);
				}
				const name = outputFileName(item.file.name, "compressed", format);
				// Never hand back a bigger file than the user gave us for the same format.
				if (!resized && format === inputFormat(item.file.name) && blob.size >= item.file.size)
					return { blob: item.file, name, note: "already well compressed, original kept" };
				return { blob, name };
			}),
		[],
	);
	const fmt = s.format === "same" ? null : s.format;
	return (
		<BatchImageTool
			settings={settings}
			process={process}
			showSize
			runLabel="Compress"
			runIcon={<ImageDown className="h-4 w-4" />}
			resultTitle="Images compressed"
			dropTitle="Drop images to compress"
			footer="JPG and WebP use the quality slider. PNGs are reduced to a smart colour palette, the same technique as TinyPNG. Camera metadata is removed and photos stay upright."
			panel={
				<>
					<SelectField
						label="Output format"
						value={s.format}
						onChange={(e) => setS({ ...s, format: e.target.value })}
						options={FORMAT_OPTIONS.filter((o) => o.value !== "bmp")}
					/>
					{fmt !== "png" && (
						<SliderField
							label={fmt ? "Quality" : "Quality (JPG & WebP)"}
							value={s.quality}
							onChange={(quality) => setS({ ...s, quality })}
							min={10}
							max={100}
							format={(v) => `${v}%`}
						/>
					)}
					{(fmt === "png" || !fmt) && (
						<>
							<Segmented
								label={fmt ? "PNG compression" : "PNG compression (PNG files)"}
								value={s.png}
								onChange={(png) => setS({ ...s, png })}
								options={[
									{ value: "palette", label: "Smart palette" },
									{ value: "lossless", label: "Lossless" },
								]}
							/>
							{s.png === "palette" && (
								<>
									<SliderField
										label="Colours"
										value={s.colours}
										onChange={(colours) => setS({ ...s, colours })}
										min={8}
										max={256}
										step={8}
									/>
									<Toggle
										label="Dithering"
										description="Smooths gradients. Turn off for flat graphics."
										checked={s.dither}
										onChange={(dither) => setS({ ...s, dither })}
									/>
								</>
							)}
						</>
					)}
					<SelectField
						label="Maximum size"
						value={String(s.maxSide)}
						onChange={(e) => setS({ ...s, maxSide: Number(e.target.value) })}
						options={[
							{ value: "0", label: "Keep original dimensions" },
							{ value: "3840", label: "3840 px (4K)" },
							{ value: "2560", label: "2560 px" },
							{ value: "1920", label: "1920 px (Full HD)" },
							{ value: "1280", label: "1280 px" },
							{ value: "800", label: "800 px" },
						]}
					/>
				</>
			}
		/>
	);
}

/* ───────────── Image Resizer ───────────── */

export function ImageResizer() {
	const [s, setS] = useState({
		mode: "percent",
		percent: 50,
		width: 1280,
		height: 720,
		noUpscale: true,
		...DEFAULT_OUTPUT,
	});
	const settings = useMemo(() => s, [s]);
	const process = useCallback(
		async (item, st) =>
			withBitmap(item.file, async (bmp) => {
				const size = targetSize(bmp.width, bmp.height, st);
				const canvas = renderImage(bmp, { size });
				const { format, blob } = await encodeOut(canvas, st, item.file.name);
				return {
					blob,
					name: outputFileName(item.file.name, `${size.width}x${size.height}`, format),
					note: `${bmp.width}×${bmp.height} → ${size.width}×${size.height}`,
				};
			}),
		[],
	);
	const num = (v) => Math.max(0, Math.min(16384, Number(v) || 0));
	return (
		<BatchImageTool
			settings={settings}
			process={process}
			showSize
			runLabel="Resize"
			runIcon={<Maximize2 className="h-4 w-4" />}
			resultTitle="Images resized"
			dropTitle="Drop images to resize"
			panel={
				<>
					<SelectField
						label="Resize by"
						value={s.mode}
						onChange={(e) => setS({ ...s, mode: e.target.value })}
						options={[
							{ value: "percent", label: "Percentage" },
							{ value: "width", label: "Width (keep aspect ratio)" },
							{ value: "height", label: "Height (keep aspect ratio)" },
							{ value: "fit", label: "Fit inside a box" },
							{ value: "exact", label: "Exact size (may stretch)" },
						]}
						data-testid="resize-mode"
					/>
					{s.mode === "percent" && (
						<>
							<SliderField
								label="Scale"
								value={s.percent}
								onChange={(percent) => setS({ ...s, percent })}
								min={1}
								max={400}
								format={(v) => `${v}%`}
							/>
							<div className="flex gap-1.5">
								{[25, 50, 75, 150, 200].map((p) => (
									<Button
										key={p}
										size="sm"
										variant={s.percent === p ? "primary" : "outline"}
										onClick={() => setS({ ...s, percent: p })}
									>
										{p}%
									</Button>
								))}
							</div>
						</>
					)}
					{s.mode !== "percent" && (
						<div className="grid grid-cols-2 gap-3">
							{s.mode !== "height" && (
								<TextField
									label="Width (px)"
									type="number"
									min={1}
									value={s.width || ""}
									onChange={(e) => setS({ ...s, width: num(e.target.value) })}
									data-testid="width"
								/>
							)}
							{s.mode !== "width" && (
								<TextField
									label="Height (px)"
									type="number"
									min={1}
									value={s.height || ""}
									onChange={(e) => setS({ ...s, height: num(e.target.value) })}
									data-testid="height"
								/>
							)}
						</div>
					)}
					{s.mode !== "percent" && (
						<SelectField
							label="Common sizes"
							value=""
							onChange={(e) => {
								const [width, height] = e.target.value.split("x").map(Number);
								if (width)
									setS({ ...s, width, height, mode: s.mode === "width" || s.mode === "height" ? "fit" : s.mode });
							}}
							options={[
								{ value: "", label: "Choose a preset…" },
								{ value: "1920x1080", label: "1920 × 1080 (Full HD)" },
								{ value: "1280x720", label: "1280 × 720 (HD)" },
								{ value: "1080x1080", label: "1080 × 1080 (Instagram square)" },
								{ value: "1080x1350", label: "1080 × 1350 (Instagram portrait)" },
								{ value: "1200x630", label: "1200 × 630 (Link preview)" },
								{ value: "1500x500", label: "1500 × 500 (X header)" },
								{ value: "800x600", label: "800 × 600" },
								{ value: "512x512", label: "512 × 512 (Icon)" },
							]}
						/>
					)}
					<Toggle
						label="Don’t enlarge small images"
						checked={s.noUpscale}
						onChange={(noUpscale) => setS({ ...s, noUpscale })}
					/>
					<OutputControls value={s} onChange={setS} />
				</>
			}
		/>
	);
}

/* ───────────── Converters ───────────── */

const CONVERTER_PRESETS = {
	"image-converter": { extensions: IMAGE_EXT, target: "png", choose: true },
	"jpg-to-png": { extensions: ["jpg", "jpeg"], target: "png", choose: false },
	"png-to-jpg": { extensions: ["png"], target: "jpeg", choose: false },
	"webp-converter": { extensions: IMAGE_EXT, target: "auto", choose: true },
};

export function ImageConverter({ tool }) {
	const preset = CONVERTER_PRESETS[tool?.id] ?? CONVERTER_PRESETS["image-converter"];
	const [s, setS] = useState({ ...DEFAULT_OUTPUT, format: preset.target });
	const settings = useMemo(() => s, [s]);
	const process = useCallback(
		async (item, st) =>
			withBitmap(item.file, async (bmp) => {
				// WebP converter: WebP files become PNG, everything else becomes WebP.
				const format = st.format === "auto" ? (inputFormat(item.file.name) === "webp" ? "png" : "webp") : st.format;
				const canvas = renderImage(bmp);
				const { blob } = await encodeOut(canvas, { ...st, format }, item.file.name);
				return { blob, name: outputFileName(item.file.name, "", format) };
			}),
		[],
	);
	const target = s.format === "auto" ? null : s.format;
	const options =
		preset.target === "auto"
			? [
					{ value: "auto", label: "Auto: to WebP, or WebP to PNG" },
					{ value: "webp", label: "WebP" },
					{ value: "png", label: "PNG" },
					{ value: "jpeg", label: "JPG" },
				]
			: FORMAT_OPTIONS.filter((o) => o.value !== "same");
	return (
		<BatchImageTool
			settings={settings}
			process={process}
			showSize
			extensions={preset.extensions}
			runLabel={`Convert${target ? ` to ${FORMATS[target].label}` : ""}`}
			runIcon={<Repeat className="h-4 w-4" />}
			resultTitle="Images converted"
			dropTitle={`Drop ${preset.extensions.length < 3 ? preset.extensions[0].toUpperCase() : "image"} files to convert`}
			footer="GIF files use their first frame. Transparent areas are filled with your chosen colour when the format has no transparency."
			panel={
				<>
					{preset.choose ? (
						<SelectField
							label="Convert to"
							value={s.format}
							onChange={(e) => setS({ ...s, format: e.target.value })}
							options={options}
							data-testid="format"
						/>
					) : (
						<p className="text-sm text-ink">
							Output: <span className="font-semibold">{FORMATS[preset.target].label}</span>
						</p>
					)}
					<OutputControls
						value={s.format === "auto" ? { ...s, format: "webp" } : s}
						onChange={(v) => setS({ ...v, format: s.format })}
						showFormat={false}
					/>
				</>
			}
		/>
	);
}

/* ───────────── Rotate & flip ───────────── */

export function ImageRotateFlip({ tool }) {
	const flipOnly = tool?.id === "image-flipper";
	const [s, setS] = useState({
		turn: flipOnly ? 0 : 90,
		fine: 0,
		flipH: flipOnly,
		flipV: false,
		fill: "transparent",
		...DEFAULT_OUTPUT,
		quality: 92,
	});
	const settings = useMemo(() => s, [s]);
	const process = useCallback(
		async (item, st) =>
			withBitmap(item.file, async (bmp) => {
				const angle = (st.turn + st.fine) % 360;
				const free = angle % 90 !== 0;
				const format = resolveFormat(st.format, item.file.name);
				const background = free && st.fill !== "transparent" ? st.fill : undefined;
				const canvas = renderImage(bmp, { rotate: angle, flipH: st.flipH, flipV: st.flipV, background });
				const { blob } = await encodeOut(
					canvas,
					{ ...st, background: st.fill === "transparent" ? st.background : st.fill },
					item.file.name,
				);
				const suffix = [angle ? `rotated${Math.round(angle)}` : "", st.flipH || st.flipV ? "flipped" : ""]
					.filter(Boolean)
					.join("-");
				return { blob, name: outputFileName(item.file.name, suffix, format) };
			}),
		[],
	);
	const free = (s.turn + s.fine) % 90 !== 0;
	return (
		<BatchImageTool
			settings={settings}
			process={process}
			runLabel={flipOnly ? "Flip" : "Rotate"}
			runIcon={flipOnly ? <FlipHorizontal2 className="h-4 w-4" /> : <RotateCw className="h-4 w-4" />}
			resultTitle={flipOnly ? "Images flipped" : "Images rotated"}
			dropTitle={`Drop images to ${flipOnly ? "flip" : "rotate"}`}
			footer="Photos are turned upright from their camera orientation first, so the result matches what you see."
			panel={
				<>
					{!flipOnly && (
						<>
							<div>
								<p className="mb-1.5 text-[13px] font-medium text-ink">Rotate</p>
								<div className="flex gap-2">
									<Button
										size="sm"
										variant="outline"
										icon={<RotateCcw className="h-4 w-4" />}
										onClick={() => setS({ ...s, turn: (s.turn + 270) % 360 })}
										data-testid="rotate-left"
									>
										Left
									</Button>
									<Button
										size="sm"
										variant="outline"
										icon={<RotateCw className="h-4 w-4" />}
										onClick={() => setS({ ...s, turn: (s.turn + 90) % 360 })}
										data-testid="rotate-right"
									>
										Right
									</Button>
									<span className="ml-auto self-center font-mono text-sm text-ink tabular-nums">
										{(s.turn + s.fine + 360) % 360}°
									</span>
								</div>
							</div>
							<SliderField
								label="Straighten"
								value={s.fine}
								onChange={(fine) => setS({ ...s, fine })}
								min={-45}
								max={45}
								format={(v) => `${v > 0 ? "+" : ""}${v}°`}
							/>
							{free && (
								<Segmented
									label="Corners"
									value={s.fill === "transparent" ? "transparent" : "colour"}
									onChange={(v) => setS({ ...s, fill: v === "transparent" ? "transparent" : "#ffffff" })}
									options={[
										{ value: "transparent", label: "Transparent" },
										{ value: "colour", label: "Colour" },
									]}
								/>
							)}
							{free && s.fill !== "transparent" && (
								<ColorField label="Corner colour" value={s.fill} onChange={(fill) => setS({ ...s, fill })} />
							)}
						</>
					)}
					<div>
						<p className="mb-1.5 text-[13px] font-medium text-ink">Flip</p>
						<div className="flex gap-2">
							<Button
								size="sm"
								variant={s.flipH ? "primary" : "outline"}
								icon={<FlipHorizontal2 className="h-4 w-4" />}
								onClick={() => setS({ ...s, flipH: !s.flipH })}
								aria-pressed={s.flipH}
								data-testid="flip-h"
							>
								Horizontal
							</Button>
							<Button
								size="sm"
								variant={s.flipV ? "primary" : "outline"}
								icon={<FlipVertical2 className="h-4 w-4" />}
								onClick={() => setS({ ...s, flipV: !s.flipV })}
								aria-pressed={s.flipV}
								data-testid="flip-v"
							>
								Vertical
							</Button>
						</div>
					</div>
					<OutputControls value={s} onChange={setS} />
				</>
			}
		/>
	);
}
