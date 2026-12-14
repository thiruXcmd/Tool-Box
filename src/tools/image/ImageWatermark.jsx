import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Droplet, ImagePlus, X } from "lucide-react";
import { ColorField, Segmented, SliderField, TextField, Toggle } from "../../components/common/Field";
import { Button } from "../../components/common/Button";
import { cn } from "../../utils/cn";
import { BatchImageTool } from "./BatchImageTool";
import { OutputControls } from "./BatchTools";
import {
	context2d,
	decodeImage,
	encodeImage,
	outputFileName,
	releaseCanvas,
	renderImage,
	resolveFormat,
} from "./engine";

const POSITIONS = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"];

/** Draw a text or logo watermark onto a canvas, sized relative to the image. */
export function drawWatermark(canvas, s, logo) {
	if (s.kind === "logo" && !logo) return;
	const ctx = context2d(canvas);
	const W = canvas.width,
		H = canvas.height;
	const margin = Math.round((Math.min(W, H) * s.margin) / 100);
	let mw, mh, paint;
	if (s.kind === "logo" && logo) {
		mw = Math.max(1, (W * s.size) / 100);
		mh = (mw * logo.height) / logo.width;
		paint = () => ctx.drawImage(logo, -mw / 2, -mh / 2, mw, mh);
	} else {
		const text = s.text.trim() || " ";
		const px = Math.max(6, ((W * s.size) / 100 / Math.max(4, text.length)) * 1.8);
		ctx.font = `${s.bold ? "700" : "400"} ${px}px ${s.font}`;
		mw = ctx.measureText(text).width;
		mh = px * 1.2;
		paint = () => {
			ctx.font = `${s.bold ? "700" : "400"} ${px}px ${s.font}`;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			if (s.shadow) {
				ctx.shadowColor = "rgba(0,0,0,0.45)";
				ctx.shadowBlur = px * 0.12;
				ctx.shadowOffsetY = px * 0.04;
			}
			ctx.fillStyle = s.colour;
			ctx.fillText(text, 0, 0);
		};
	}
	const rad = (s.rotation * Math.PI) / 180;
	// Size of the rotated mark, used to keep it inside the margins.
	const bw = Math.abs(mw * Math.cos(rad)) + Math.abs(mh * Math.sin(rad));
	const bh = Math.abs(mw * Math.sin(rad)) + Math.abs(mh * Math.cos(rad));
	ctx.save();
	ctx.globalAlpha = s.opacity / 100;
	const stamp = (cx, cy) => {
		ctx.save();
		ctx.translate(cx, cy);
		ctx.rotate(rad);
		paint();
		ctx.restore();
	};
	if (s.position === "tile") {
		const gx = bw * (1 + s.gap / 100),
			gy = bh * (1 + s.gap / 100) + mh;
		let row = 0;
		for (let y = -gy / 2; y < H + gy; y += gy, row++) {
			for (let x = (row % 2 ? gx / 2 : 0) - gx / 2; x < W + gx; x += gx) stamp(x, y);
		}
	} else {
		const [v, h] = s.position;
		const cx = h === "l" ? margin + bw / 2 : h === "r" ? W - margin - bw / 2 : W / 2;
		const cy = v === "t" ? margin + bh / 2 : v === "b" ? H - margin - bh / 2 : H / 2;
		stamp(cx, cy);
	}
	ctx.restore();
}

function useLogo() {
	const [logo, setLogo] = useState(null);
	useEffect(
		() => () => {
			logo?.bitmap.close();
			if (logo) URL.revokeObjectURL(logo.url);
		},
		[logo],
	);
	const load = async (file) => {
		const bitmap = await decodeImage(file);
		setLogo({ bitmap, name: file.name, url: URL.createObjectURL(file) });
	};
	return { logo, load, clear: () => setLogo(null) };
}

export default function ImageWatermark() {
	const [s, setS] = useState({
		kind: "text",
		text: "© Your Name",
		font: "system-ui, sans-serif",
		bold: true,
		colour: "#ffffff",
		shadow: true,
		size: 30,
		opacity: 60,
		rotation: 0,
		position: "br",
		margin: 4,
		gap: 80,
		format: "same",
		quality: 90,
		background: "#ffffff",
	});
	const { logo, load, clear } = useLogo();
	const logoInput = useRef(null);
	const settings = useMemo(() => ({ ...s, logo: logo?.bitmap ?? null }), [s, logo]);
	const process = useCallback(async (item, st) => {
		const bmp = await decodeImage(item.file);
		try {
			const canvas = renderImage(bmp);
			drawWatermark(canvas, st, st.logo);
			const format = resolveFormat(st.format, item.file.name);
			try {
				const blob = await encodeImage(canvas, format, { quality: st.quality / 100, background: st.background });
				return { blob, name: outputFileName(item.file.name, "watermarked", format) };
			} finally {
				releaseCanvas(canvas);
			}
		} finally {
			bmp.close();
		}
	}, []);
	const needLogo = s.kind === "logo" && !logo;
	return (
		<BatchImageTool
			settings={settings}
			process={process}
			runLabel="Add watermark"
			runDisabled={needLogo}
			runIcon={<Droplet className="h-4 w-4" />}
			resultTitle="Watermark added"
			dropTitle="Drop images to watermark"
			footer={
				needLogo
					? "Choose a logo image to continue."
					: "The watermark scales with each image, so a batch of mixed sizes looks consistent."
			}
			panel={
				<>
					<Segmented
						label="Watermark"
						value={s.kind}
						onChange={(kind) => setS({ ...s, kind })}
						options={[
							{ value: "text", label: "Text" },
							{ value: "logo", label: "Logo" },
						]}
					/>
					{s.kind === "text" ? (
						<>
							<TextField
								label="Text"
								value={s.text}
								onChange={(e) => setS({ ...s, text: e.target.value })}
								maxLength={120}
								data-testid="watermark-text"
							/>
							<ColorField label="Colour" value={s.colour} onChange={(colour) => setS({ ...s, colour })} />
							<Segmented
								label="Font"
								size="sm"
								value={s.font}
								onChange={(font) => setS({ ...s, font })}
								options={[
									{ value: "system-ui, sans-serif", label: "Sans" },
									{ value: "Georgia, serif", label: "Serif" },
									{ value: "ui-monospace, monospace", label: "Mono" },
								]}
							/>
							<div className="flex gap-6">
								<Toggle label="Bold" checked={s.bold} onChange={(bold) => setS({ ...s, bold })} />
								<Toggle label="Shadow" checked={s.shadow} onChange={(shadow) => setS({ ...s, shadow })} />
							</div>
						</>
					) : (
						<div>
							{logo ? (
								<div className="flex items-center gap-3 rounded-xl border border-line p-2">
									<img src={logo.url} alt="" className="checkerboard h-10 w-10 rounded object-contain" />
									<span className="min-w-0 flex-1 truncate text-[13px] text-ink">{logo.name}</span>
									<Button size="icon-sm" variant="ghost" onClick={clear} aria-label="Remove logo">
										<X className="h-4 w-4" />
									</Button>
								</div>
							) : (
								<Button
									variant="outline"
									icon={<ImagePlus className="h-4 w-4" />}
									onClick={() => logoInput.current?.click()}
									className="w-full"
								>
									Choose logo (PNG with transparency works best)
								</Button>
							)}
							<input
								ref={logoInput}
								type="file"
								accept=".png,.jpg,.jpeg,.webp,.svg,.gif"
								className="sr-only"
								data-testid="logo-input"
								onChange={(e) => {
									const f = e.target.files?.[0];
									if (f) void load(f).catch(() => {});
									e.target.value = "";
								}}
							/>
						</div>
					)}
					<div>
						<p className="mb-1.5 text-[13px] font-medium text-ink">Position</p>
						<div className="flex items-start gap-3">
							<div className="grid w-24 grid-cols-3 gap-1" role="radiogroup" aria-label="Position">
								{POSITIONS.map((p) => (
									<button
										key={p}
										type="button"
										role="radio"
										aria-checked={s.position === p}
										aria-label={p}
										onClick={() => setS({ ...s, position: p })}
										className={cn(
											"h-7 rounded-md border transition",
											s.position === p ? "border-accent bg-accent" : "border-line bg-surface-2 hover:border-accent/50",
										)}
									/>
								))}
							</div>
							<Button
								size="sm"
								variant={s.position === "tile" ? "primary" : "outline"}
								onClick={() => setS({ ...s, position: "tile" })}
								aria-pressed={s.position === "tile"}
							>
								Tile across image
							</Button>
						</div>
					</div>
					<SliderField
						label="Size"
						value={s.size}
						onChange={(size) => setS({ ...s, size })}
						min={3}
						max={100}
						format={(v) => `${v}% of width`}
					/>
					<SliderField
						label="Opacity"
						value={s.opacity}
						onChange={(opacity) => setS({ ...s, opacity })}
						min={5}
						max={100}
						format={(v) => `${v}%`}
					/>
					<SliderField
						label="Rotation"
						value={s.rotation}
						onChange={(rotation) => setS({ ...s, rotation })}
						min={-90}
						max={90}
						format={(v) => `${v}°`}
					/>
					{s.position === "tile" ? (
						<SliderField
							label="Spacing"
							value={s.gap}
							onChange={(gap) => setS({ ...s, gap })}
							min={10}
							max={300}
							format={(v) => `${v}%`}
						/>
					) : (
						<SliderField
							label="Margin"
							value={s.margin}
							onChange={(margin) => setS({ ...s, margin })}
							min={0}
							max={20}
							format={(v) => `${v}%`}
						/>
					)}
					<OutputControls value={s} onChange={setS} />
				</>
			}
		/>
	);
}
