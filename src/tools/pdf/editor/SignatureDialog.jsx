import { useEffect, useRef, useState } from "react";
import { Eraser, PenLine, Type, Upload } from "lucide-react";
import { Modal } from "../../../components/common/Modal";
import { Button } from "../../../components/common/Button";
import { Checkbox, Segmented } from "../../../components/common/Field";
import { canvasToBlob, loadImageBitmap, trimCanvas } from "../../../utils/image";
import { cn } from "../../../utils/cn";
const INKS = ["#111827", "#1d4ed8", "#0f766e"];
// Handwriting-style fonts commonly installed on Windows, macOS and Linux; no web fonts are fetched.
const SCRIPT_FONTS = [
	{
		label: "Script",
		css: '"Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive',
	},
	{
		label: "Brush",
		css: '"Brush Script MT", "Segoe Script", cursive',
	},
	{
		label: "Hand",
		css: '"Lucida Handwriting", "Segoe Print", "Bradley Hand", cursive',
	},
	{
		label: "Ink Free",
		css: '"Ink Free", "Segoe Print", "Comic Sans MS", cursive',
	},
];
async function canvasToPng(canvas) {
	const trimmed = trimCanvas(canvas, 6);
	if (trimmed === canvas) {
		// trimCanvas returns the source unchanged when it is fully transparent.
		const ctx = canvas.getContext("2d");
		const empty =
			!ctx || !ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 8);
		if (empty) return null;
	}
	const blob = await canvasToBlob(trimmed, "image/png");
	return {
		bytes: new Uint8Array(await blob.arrayBuffer()),
		width: trimmed.width,
		height: trimmed.height,
	};
}
function DrawPad({ color, onChange }) {
	const ref = useRef(null);
	const drawing = useRef(false);
	const last = useRef(null);
	const [hasInk, setHasInk] = useState(false);
	useEffect(() => {
		const c = ref.current;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		c.width = c.clientWidth * dpr * 1.5;
		c.height = c.clientHeight * dpr * 1.5;
	}, []);
	const pos = (e) => {
		const c = ref.current;
		const r = c.getBoundingClientRect();
		return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height];
	};
	const clear = () => {
		const c = ref.current;
		c.getContext("2d").clearRect(0, 0, c.width, c.height);
		setHasInk(false);
		onChange(false, c);
	};
	return (
		<div>
			<div className="relative overflow-hidden rounded-xl border border-line bg-white">
				<canvas
					ref={ref}
					className="block h-48 w-full touch-none cursor-crosshair"
					onPointerDown={(e) => {
						e.currentTarget.setPointerCapture(e.pointerId);
						drawing.current = true;
						last.current = pos(e);
					}}
					onPointerMove={(e) => {
						if (!drawing.current || !last.current) return;
						const c = ref.current;
						const ctx = c.getContext("2d");
						const p = pos(e);
						const pressure = e.pressure > 0 && e.pointerType === "pen" ? e.pressure : 0.5;
						ctx.strokeStyle = color;
						ctx.lineCap = "round";
						ctx.lineJoin = "round";
						ctx.lineWidth = (c.width / 600) * (2 + pressure * 3);
						ctx.beginPath();
						ctx.moveTo(...last.current);
						ctx.lineTo(...p);
						ctx.stroke();
						last.current = p;
						if (!hasInk) setHasInk(true);
						onChange(true, c);
					}}
					onPointerUp={() => {
						drawing.current = false;
						last.current = null;
					}}
					aria-label="Signature drawing area"
					data-testid="signature-pad"
				/>
				<div className="pointer-events-none absolute inset-x-8 bottom-10 border-b border-dashed border-slate-300" />
				{!hasInk && (
					<p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
						Sign here with your mouse, finger or stylus
					</p>
				)}
			</div>
			<div className="mt-2 flex justify-end">
				<Button size="sm" variant="ghost" icon={<Eraser className="h-3.5 w-3.5" />} onClick={clear} disabled={!hasInk}>
					Clear
				</Button>
			</div>
		</div>
	);
}
export function SignatureDialog({ open, onClose, onDone }) {
	const [tab, setTab] = useState("draw");
	const [color, setColor] = useState(INKS[0]);
	const [name, setName] = useState("");
	const [font, setFont] = useState(SCRIPT_FONTS[0].css);
	const [upload, setUpload] = useState(null);
	const [removeBg, setRemoveBg] = useState(true);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);
	const drawCanvas = useRef(null);
	const [drawn, setDrawn] = useState(false);
	useEffect(() => {
		if (open) {
			setError(null);
			setDrawn(false);
		}
	}, [open]);
	const create = async () => {
		setBusy(true);
		setError(null);
		try {
			let result = null;
			if (tab === "draw" && drawCanvas.current) {
				result = await canvasToPng(drawCanvas.current);
			} else if (tab === "type") {
				const c = document.createElement("canvas");
				c.width = 1400;
				c.height = 360;
				const ctx = c.getContext("2d");
				ctx.fillStyle = color;
				ctx.textBaseline = "middle";
				let size = 180;
				ctx.font = `${size}px ${font}`;
				while (ctx.measureText(name).width > c.width - 80 && size > 40) {
					size -= 8;
					ctx.font = `${size}px ${font}`;
				}
				ctx.fillText(name, 40, c.height / 2);
				result = await canvasToPng(c);
			} else if (tab === "upload" && upload) {
				const bmp = await loadImageBitmap(upload);
				const scale = Math.min(1, 1600 / bmp.width);
				const c = document.createElement("canvas");
				c.width = Math.round(bmp.width * scale);
				c.height = Math.round(bmp.height * scale);
				const ctx = c.getContext("2d");
				ctx.drawImage(bmp, 0, 0, c.width, c.height);
				bmp.close();
				if (removeBg) {
					// Make near-white pixels transparent so the paper background disappears.
					const img = ctx.getImageData(0, 0, c.width, c.height);
					const d = img.data;
					for (let i = 0; i < d.length; i += 4) {
						const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
						if (lum > 225) d[i + 3] = 0;
						else if (lum > 180) d[i + 3] = Math.round(d[i + 3] * ((225 - lum) / 45));
					}
					ctx.putImageData(img, 0, 0);
				}
				result = await canvasToPng(c);
			}
			if (!result) {
				setError(
					tab === "draw"
						? "Draw your signature first."
						: tab === "type"
							? "Type your name first."
							: "Choose an image first.",
				);
				return;
			}
			onDone(result);
			onClose();
		} catch (e) {
			setError(e.message);
		} finally {
			setBusy(false);
		}
	};
	const ready = tab === "draw" ? drawn : tab === "type" ? !!name.trim() : !!upload;
	return (
		<Modal
			open={open}
			onClose={onClose}
			title="Create your signature"
			description="Your signature is used only in this session and is never stored or uploaded."
			className="max-w-2xl"
			footer={
				<>
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button variant="primary" onClick={create} loading={busy} disabled={!ready} data-testid="signature-done">
						Use signature
					</Button>
				</>
			}
		>
			<Segmented
				value={tab}
				onChange={setTab}
				options={[
					{
						value: "draw",
						label: (
							<>
								<PenLine className="h-4 w-4" /> Draw
							</>
						),
					},
					{
						value: "type",
						label: (
							<>
								<Type className="h-4 w-4" /> Type
							</>
						),
					},
					{
						value: "upload",
						label: (
							<>
								<Upload className="h-4 w-4" /> Upload
							</>
						),
					},
				]}
			/>
			<div className="mt-4">
				{tab !== "upload" && (
					<div className="mb-3 flex items-center gap-2">
						<span className="text-[13px] text-muted">Ink</span>
						{INKS.map((c) => (
							<button
								key={c}
								onClick={() => setColor(c)}
								className={cn(
									"h-6 w-6 rounded-full ring-offset-2 ring-offset-surface transition",
									color === c && "ring-2 ring-accent",
								)}
								style={{ background: c }}
								aria-label={`Ink ${c}`}
							/>
						))}
					</div>
				)}
				{tab === "draw" && (
					<DrawPad
						color={color}
						onChange={(has, c) => {
							drawCanvas.current = c;
							setDrawn(has);
						}}
					/>
				)}
				{tab === "type" && (
					<div className="space-y-3">
						<input
							className="field-input"
							placeholder="Type your full name"
							value={name}
							onChange={(e) => setName(e.target.value)}
							maxLength={60}
							autoFocus
						/>
						<div className="grid grid-cols-2 gap-2">
							{SCRIPT_FONTS.map((f) => (
								<button
									key={f.label}
									onClick={() => setFont(f.css)}
									className={cn(
										"h-20 overflow-hidden rounded-xl border bg-white px-3 text-left text-3xl transition",
										font === f.css ? "border-accent ring-2 ring-accent/20" : "border-line hover:border-line-strong",
									)}
									style={{
										fontFamily: f.css,
										color,
									}}
								>
									{name || "Your name"}
								</button>
							))}
						</div>
					</div>
				)}
				{tab === "upload" && (
					<div className="space-y-3">
						<label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong bg-surface-2/40 px-4 py-8 text-center transition hover:border-accent/50">
							<Upload className="h-5 w-5 text-muted" />
							<span className="text-sm text-ink">
								{upload ? upload.name : "Choose a photo or scan of your signature"}
							</span>
							<span className="text-xs text-muted">PNG or JPG. Sign on white paper for best results.</span>
							<input
								type="file"
								accept="image/png,image/jpeg,image/webp"
								className="sr-only"
								onChange={(e) => setUpload(e.target.files?.[0] ?? null)}
							/>
						</label>
						<Checkbox checked={removeBg} onChange={setRemoveBg} label="Remove white background" />
					</div>
				)}
				{error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
			</div>
		</Modal>
	);
}
