import { useCallback, useEffect, useMemo, useState } from "react";
import { CloudDownload, Eraser, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { ColorField, Segmented, SliderField, Toggle } from "../../components/common/Field";
import { Button } from "../../components/common/Button";
import { Card } from "../../components/common/Misc";
import { ErrorMessage } from "../../components/file-processing/Status";
import { formatBytes } from "../../utils/format";
import { cn } from "../../utils/cn";
import { BatchImageTool } from "./BatchImageTool";
import { BrushEditor } from "./BrushEditor";
import {
	context2d,
	createCanvas,
	decodeImage,
	encodeImage,
	outputFileName,
	releaseCanvas,
	renderImage,
	throwIfAborted,
} from "./engine";
import {
	MODEL,
	applyAlpha,
	gradientLine,
	hexToRgba,
	paintStrokes,
	refineMask,
	resizeMask,
	subjectBounds,
} from "./matte";
import { clearModelCache, isModelCached, loadModel, maskFor } from "./bgModel";

/** Longest side of the live preview; the export always uses the full image. */
const PREVIEW_MAX = 1200;
/** Edge, brush and shadow sizes are in pixels of a 1000 px image, so preview and export match. */
const REF = 1000;

const GRADIENTS = [
	["#a1c4fd", "#c2e9fb"],
	["#fbc2eb", "#a6c1ee"],
	["#f6d365", "#fda085"],
	["#84fab0", "#8fd3f4"],
	["#e0e0e0", "#ffffff"],
	["#232526", "#414345"],
];

const DEFAULTS = {
	output: "cutout",
	background: "transparent",
	colour: "#ffffff",
	gradA: GRADIENTS[0][0],
	gradB: GRADIENTS[0][1],
	gradAngle: 135,
	shadow: false,
	shadowColour: "#000000",
	shadowOpacity: 35,
	shadowBlur: 18,
	shadowDistance: 10,
	shadowAngle: 160,
	format: "png",
	quality: 92,
	shift: 0,
	smooth: 0,
	feather: 0,
	crop: false,
	padding: 4,
};

/** Put the cut-out on its background (colour or gradient) with an optional drop shadow. */
function compose(cut, st, k) {
	const hasBg = st.background === "colour" || st.background === "gradient";
	if (!hasBg && !st.shadow) return cut;
	const { width: w, height: h } = cut;
	const out = createCanvas(w, h);
	const ctx = context2d(out);
	if (st.background === "colour") {
		ctx.fillStyle = st.colour;
		ctx.fillRect(0, 0, w, h);
	} else if (st.background === "gradient") {
		const g = gradientLine(w, h, st.gradAngle);
		const grad = ctx.createLinearGradient(g.x0, g.y0, g.x1, g.y1);
		grad.addColorStop(0, st.gradA);
		grad.addColorStop(1, st.gradB);
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, w, h);
	}
	if (st.shadow) {
		const a = (st.shadowAngle * Math.PI) / 180;
		ctx.save();
		ctx.shadowColor = hexToRgba(st.shadowColour, st.shadowOpacity / 100);
		ctx.shadowBlur = st.shadowBlur * k;
		ctx.shadowOffsetX = Math.sin(a) * st.shadowDistance * k;
		ctx.shadowOffsetY = -Math.cos(a) * st.shadowDistance * k;
		ctx.drawImage(cut, 0, 0);
		ctx.restore();
	} else ctx.drawImage(cut, 0, 0);
	return out;
}

async function removeBackground(item, st, { signal, preview }) {
	const bmp = await decodeImage(item.file);
	const canvases = [];
	try {
		const small = await maskFor(item.id, bmp);
		throwIfAborted(signal);
		const scale = preview ? Math.min(1, PREVIEW_MAX / Math.max(bmp.width, bmp.height)) : 1;
		const w = Math.max(1, Math.round(bmp.width * scale)),
			h = Math.max(1, Math.round(bmp.height * scale));
		const canvas = renderImage(bmp, { size: { width: w, height: h } });
		canvases.push(canvas);
		const ctx = context2d(canvas);
		const img = ctx.getImageData(0, 0, w, h);
		const k = Math.max(w, h) / REF;
		const refined = refineMask(resizeMask(small, MODEL.size, MODEL.size, w, h), w, h, {
			shift: st.shift * k,
			smooth: st.smooth * k,
			feather: st.feather * k,
		});
		const mask = paintStrokes(refined, w, h, st.edits?.[item.id]);
		throwIfAborted(signal);
		const asMask = st.output === "mask";
		if (asMask) {
			const d = img.data;
			for (let i = 0; i < mask.length; i++) {
				d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = mask[i];
				d[i * 4 + 3] = 255;
			}
		} else applyAlpha(img.data, mask);
		ctx.putImageData(img, 0, 0);
		let out = canvas;
		if (st.crop && !asMask) {
			const b = subjectBounds(mask, w, h, { padding: Math.round((st.padding / 100) * Math.max(w, h)) });
			if (b) {
				// Leave room for the shadow, even past the original edges.
				const e = st.shadow ? Math.ceil((st.shadowDistance + st.shadowBlur) * k) : 0;
				out = createCanvas(b.width + 2 * e, b.height + 2 * e);
				context2d(out).drawImage(canvas, b.x, b.y, b.width, b.height, e, e, b.width, b.height);
				canvases.push(out);
			}
		}
		if (!asMask) {
			const composed = compose(out, st, k);
			if (composed !== out) canvases.push((out = composed));
		}
		const format = asMask ? "png" : st.format;
		const blob = await encodeImage(out, format, { quality: st.quality / 100, background: st.colour });
		return { blob, name: outputFileName(item.file.name, asMask ? "mask" : "no-bg", format) };
	} finally {
		bmp.close();
		canvases.forEach(releaseCanvas);
	}
}

/** Explains the one-time model download and starts the model. */
function ModelGate({ onReady }) {
	const [status, setStatus] = useState("checking");
	const [progress, setProgress] = useState({ loaded: 0, total: MODEL.bytes });
	const [error, setError] = useState(null);
	const start = useCallback(() => {
		setStatus("loading");
		setError(null);
		loadModel((loaded, total) => setProgress({ loaded, total: total || MODEL.bytes })).then(onReady, (e) => {
			setError(e.message);
			setStatus("idle");
		});
	}, [onReady]);
	useEffect(() => {
		let live = true;
		isModelCached().then((cached) => {
			if (!live) return;
			if (cached) start();
			else setStatus("idle");
		});
		return () => {
			live = false;
		};
	}, [start]);
	const pct = Math.round((progress.loaded / Math.max(progress.total, 1)) * 100);
	const downloading = status === "loading" && progress.loaded > 0 && progress.loaded < progress.total;
	return (
		<Card className="mx-auto max-w-xl p-6 text-center">
			<div data-testid="bg-model-gate">
				<div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
					{status === "idle" ? <CloudDownload className="h-6 w-6" /> : <Loader2 className="h-6 w-6 animate-spin" />}
				</div>
				{status === "idle" && (
					<>
						<h2 className="text-lg font-semibold text-ink">Download the AI model once</h2>
						<p className="mt-2 text-sm text-muted">
							Background removal runs on your device using a {formatBytes(MODEL.bytes)} model. It downloads once, is
							kept in this browser, and then works offline. Your images are never uploaded.
						</p>
						<Button
							variant="primary"
							size="lg"
							className="mt-5"
							icon={<CloudDownload className="h-4 w-4" />}
							onClick={start}
							data-testid="bg-download"
						>
							Download model ({formatBytes(MODEL.bytes)})
						</Button>
						{error && (
							<div className="mt-4 text-left">
								<ErrorMessage title="The model could not be loaded" message={error} />
							</div>
						)}
					</>
				)}
				{status === "checking" && <p className="text-sm text-muted">Checking for the AI model…</p>}
				{status === "loading" && (
					<>
						<h2 className="text-lg font-semibold text-ink">
							{downloading ? "Downloading the AI model" : "Starting the AI model"}
						</h2>
						{downloading ? (
							<>
								<div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-3">
									<div
										className="h-full rounded-full bg-accent transition-[width]"
										style={{ width: `${Math.max(3, pct)}%` }}
									/>
								</div>
								<p className="mt-2 font-mono text-xs text-muted tabular-nums">
									{formatBytes(progress.loaded)} / {formatBytes(progress.total)} · {pct}%
								</p>
							</>
						) : (
							<p className="mt-2 text-sm text-muted">This takes a moment the first time.</p>
						)}
					</>
				)}
				<p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted">
					<ShieldCheck className="h-3.5 w-3.5" /> Silueta model (Apache-2.0), served from this site.
				</p>
			</div>
		</Card>
	);
}

export default function BackgroundRemover() {
	const [ready, setReady] = useState(false);
	const [s, setS] = useState(DEFAULTS);
	// Hand edits per image id: lists of brush strokes, re-applied at export.
	const [edits, setEdits] = useState({});
	const set = (patch) => setS((prev) => ({ ...prev, ...patch }));
	const settings = useMemo(() => ({ ...s, edits }), [s, edits]);
	const onReady = useCallback(() => setReady(true), []);
	const edge = useMemo(
		() => ({ shift: s.shift, smooth: s.smooth, feather: s.feather }),
		[s.shift, s.smooth, s.feather],
	);
	// What the editor shows behind the cut-out, matching the export.
	const look = useMemo(() => {
		if (s.output === "mask") return null;
		const backdrop =
			s.background === "colour" || (s.background === "transparent" && s.format === "jpeg")
				? s.colour
				: s.background === "gradient"
					? `linear-gradient(${s.gradAngle}deg, ${s.gradA}, ${s.gradB})`
					: null;
		const shadow = s.shadow
			? {
					colour: s.shadowColour,
					opacity: s.shadowOpacity,
					blur: s.shadowBlur,
					distance: s.shadowDistance,
					angle: s.shadowAngle,
				}
			: null;
		return { backdrop, shadow };
	}, [
		s.output,
		s.background,
		s.format,
		s.colour,
		s.gradAngle,
		s.gradA,
		s.gradB,
		s.shadow,
		s.shadowColour,
		s.shadowOpacity,
		s.shadowBlur,
		s.shadowDistance,
		s.shadowAngle,
	]);
	const editor = useCallback(
		(item, close) => (
			<BrushEditor
				key={item.id}
				item={item}
				edge={edge}
				refRes={REF}
				look={look}
				strokes={edits[item.id] ?? []}
				onChange={(list) => setEdits((e) => ({ ...e, [item.id]: list }))}
				onClose={close}
			/>
		),
		[edge, edits, look],
	);
	if (!ready) return <ModelGate onReady={onReady} />;
	const asMask = s.output === "mask";
	const needsColour = !asMask && (s.background === "colour" || (s.background === "transparent" && s.format === "jpeg"));
	return (
		<BatchImageTool
			settings={settings}
			process={removeBackground}
			editor={editor}
			editLabel="Refine by hand"
			runLabel="Remove background"
			runIcon={<Eraser className="h-4 w-4" />}
			resultTitle="Backgrounds removed"
			dropTitle="Drop images to remove the background"
			footer={
				<>
					<p>
						The first preview of each image takes a few seconds while the model runs. Changing settings afterwards is
						instant. Use “Refine by hand” on the preview to fix spots the model missed.
					</p>
					<button
						type="button"
						className="mt-2 inline-flex items-center gap-1 text-muted underline-offset-2 hover:text-ink hover:underline"
						onClick={() => clearModelCache().then(() => setReady(false))}
					>
						<Trash2 className="h-3 w-3" /> Delete the downloaded model
					</button>
				</>
			}
			panel={
				<>
					<Segmented
						label="Output"
						value={s.output}
						onChange={(output) => set({ output })}
						options={[
							{ value: "cutout", label: "Cut-out" },
							{ value: "mask", label: "Mask only" },
						]}
					/>
					{!asMask && (
						<>
							<Segmented
								label="Background"
								value={s.background}
								onChange={(background) => set({ background })}
								options={[
									{ value: "transparent", label: "None" },
									{ value: "colour", label: "Colour" },
									{ value: "gradient", label: "Gradient" },
								]}
							/>
							{needsColour && (
								<ColorField
									label={s.background === "colour" ? "Background colour" : "Fill colour (JPG has no transparency)"}
									value={s.colour}
									onChange={(colour) => set({ colour })}
								/>
							)}
							{s.background === "gradient" && (
								<>
									<div className="flex flex-wrap gap-2" role="group" aria-label="Gradient presets">
										{GRADIENTS.map(([a, b]) => (
											<button
												key={a + b}
												type="button"
												title={`${a} → ${b}`}
												aria-label={`Gradient ${a} to ${b}`}
												onClick={() => set({ gradA: a, gradB: b })}
												className={cn(
													"h-8 w-8 rounded-lg border border-line shadow-soft",
													s.gradA === a && s.gradB === b && "ring-2 ring-accent ring-offset-1",
												)}
												style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}
											/>
										))}
									</div>
									<div className="grid grid-cols-2 gap-3">
										<ColorField label="From" value={s.gradA} onChange={(gradA) => set({ gradA })} />
										<ColorField label="To" value={s.gradB} onChange={(gradB) => set({ gradB })} />
									</div>
									<SliderField
										label="Angle"
										value={s.gradAngle}
										onChange={(gradAngle) => set({ gradAngle })}
										min={0}
										max={360}
										step={5}
										format={(v) => `${v}°`}
									/>
								</>
							)}
							<Toggle
								checked={s.shadow}
								onChange={(shadow) => set({ shadow })}
								label="Drop shadow"
								description="A soft shadow behind the subject."
							/>
							{s.shadow && (
								<>
									<ColorField
										label="Shadow colour"
										value={s.shadowColour}
										onChange={(shadowColour) => set({ shadowColour })}
									/>
									<SliderField
										label="Opacity"
										value={s.shadowOpacity}
										onChange={(shadowOpacity) => set({ shadowOpacity })}
										min={5}
										max={100}
										format={(v) => `${v}%`}
									/>
									<SliderField
										label="Blur"
										value={s.shadowBlur}
										onChange={(shadowBlur) => set({ shadowBlur })}
										min={0}
										max={60}
									/>
									<SliderField
										label="Distance"
										value={s.shadowDistance}
										onChange={(shadowDistance) => set({ shadowDistance })}
										min={0}
										max={60}
									/>
									<SliderField
										label="Direction"
										value={s.shadowAngle}
										onChange={(shadowAngle) => set({ shadowAngle })}
										min={0}
										max={360}
										step={5}
										format={(v) => `${v}°`}
									/>
								</>
							)}
							<Segmented
								label="Format"
								value={s.format}
								onChange={(format) => set({ format })}
								options={[
									{ value: "png", label: "PNG" },
									{ value: "webp", label: "WebP" },
									{ value: "jpeg", label: "JPG" },
								]}
							/>
							{s.format !== "png" && (
								<SliderField
									label="Quality"
									value={s.quality}
									onChange={(quality) => set({ quality })}
									min={10}
									max={100}
									format={(v) => `${v}%`}
								/>
							)}
						</>
					)}
					<SliderField
						label="Edge shift"
						value={s.shift}
						onChange={(shift) => set({ shift })}
						min={-10}
						max={10}
						format={(v) => (v === 0 ? "0" : v > 0 ? `grow ${v}` : `shrink ${-v}`)}
					/>
					<SliderField label="Smooth edge" value={s.smooth} onChange={(smooth) => set({ smooth })} min={0} max={10} />
					<SliderField label="Feather" value={s.feather} onChange={(feather) => set({ feather })} min={0} max={20} />
					{!asMask && (
						<>
							<Toggle
								checked={s.crop}
								onChange={(crop) => set({ crop })}
								label="Crop to subject"
								description="Trim the empty space around the cut-out."
							/>
							{s.crop && (
								<SliderField
									label="Padding"
									value={s.padding}
									onChange={(padding) => set({ padding })}
									min={0}
									max={20}
									format={(v) => `${v}%`}
								/>
							)}
						</>
					)}
				</>
			}
		/>
	);
}
