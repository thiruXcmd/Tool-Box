import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMediaZoom } from "../../hooks/useFileZoom";
import {
	ArrowUpRight,
	Check,
	Circle,
	ClipboardCopy,
	Crop,
	Download,
	Grid2x2,
	Hash,
	Highlighter,
	Minus,
	MousePointer2,
	PenLine,
	Redo2,
	RotateCcw,
	Square,
	Trash2,
	Type,
	Undo2,
	X,
} from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { Button } from "../../components/common/Button";
import { Card } from "../../components/common/Misc";
import { Segmented } from "../../components/common/Field";
import { useToast } from "../../components/common/Toaster";
import { acceptsName, useWorkspace, useWorkspaceDirty } from "../../hooks/useWorkspace";
import { downloadBlob } from "../../utils/download";
import { cn, uid } from "../../utils/cn";
import { stripExtension } from "../../utils/format";
import { IMAGE_EXT, createCanvas, context2d, decodeImage, encodeImage, releaseCanvas } from "./engine";

const TOOLS = [
	{ id: "select", label: "Select & move", key: "v", icon: MousePointer2 },
	{ id: "rect", label: "Rectangle", key: "r", icon: Square },
	{ id: "ellipse", label: "Ellipse", key: "o", icon: Circle },
	{ id: "arrow", label: "Arrow", key: "a", icon: ArrowUpRight },
	{ id: "line", label: "Line", key: "l", icon: Minus },
	{ id: "pen", label: "Pen", key: "p", icon: PenLine },
	{ id: "highlight", label: "Highlight", key: "h", icon: Highlighter },
	{ id: "text", label: "Text", key: "t", icon: Type },
	{ id: "step", label: "Numbered step", key: "n", icon: Hash },
	{ id: "blur", label: "Blur / pixelate", key: "b", icon: Grid2x2 },
	{ id: "crop", label: "Crop", key: "c", icon: Crop },
];
const COLOURS = ["#ef4444", "#f97316", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#0b0b18", "#ffffff"];
const BOX_TOOLS = new Set(["rect", "ellipse", "highlight", "blur", "crop"]);

/* ───────────── geometry & rendering (pure-ish) ───────────── */

const norm = (s) => ({ x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) });

export function bounds(s, ctx) {
	if (s.type === "arrow" || s.type === "line")
		return { x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), w: Math.abs(s.x2 - s.x1), h: Math.abs(s.y2 - s.y1) };
	if (s.type === "pen") {
		const xs = s.points.map((p) => p[0]),
			ys = s.points.map((p) => p[1]);
		return {
			x: Math.min(...xs),
			y: Math.min(...ys),
			w: Math.max(...xs) - Math.min(...xs),
			h: Math.max(...ys) - Math.min(...ys),
		};
	}
	if (s.type === "step") return { x: s.x - s.r, y: s.y - s.r, w: s.r * 2, h: s.r * 2 };
	if (s.type === "text") {
		const lines = s.text.split("\n");
		let w = s.size * 0.6 * Math.max(...lines.map((l) => l.length));
		if (ctx) {
			ctx.font = `600 ${s.size}px system-ui, sans-serif`;
			w = Math.max(...lines.map((l) => ctx.measureText(l).width));
		}
		return { x: s.x, y: s.y, w: w + s.size * 0.5, h: lines.length * s.size * 1.25 + s.size * 0.25 };
	}
	return norm(s);
}

export function moveShape(s, dx, dy) {
	if (s.type === "arrow" || s.type === "line")
		return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy };
	if (s.type === "pen") return { ...s, points: s.points.map(([x, y]) => [x + dx, y + dy]) };
	return { ...s, x: s.x + dx, y: s.y + dy };
}

function drawArrow(ctx, s) {
	const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
	const head = Math.max(10, s.width * 4);
	const bx = s.x2 - Math.cos(ang) * head * 0.8,
		by = s.y2 - Math.sin(ang) * head * 0.8;
	ctx.beginPath();
	ctx.moveTo(s.x1, s.y1);
	ctx.lineTo(bx, by);
	ctx.stroke();
	ctx.beginPath();
	ctx.moveTo(s.x2, s.y2);
	ctx.lineTo(s.x2 - head * Math.cos(ang - 0.45), s.y2 - head * Math.sin(ang - 0.45));
	ctx.lineTo(s.x2 - head * Math.cos(ang + 0.45), s.y2 - head * Math.sin(ang + 0.45));
	ctx.closePath();
	ctx.fill();
}

/** Blur or pixelate a region using only the original image (never the annotations). */
function drawObscured(ctx, base, s) {
	const r = norm(s);
	if (r.w < 2 || r.h < 2) return;
	const block = Math.max(6, Math.round(Math.min(r.w, r.h) / 12), s.strength);
	const tw = Math.max(1, Math.round(r.w / block)),
		th = Math.max(1, Math.round(r.h / block));
	const tmp = createCanvas(tw, th);
	const t = context2d(tmp);
	t.imageSmoothingEnabled = true;
	t.drawImage(base, r.x, r.y, r.w, r.h, 0, 0, tw, th);
	ctx.save();
	ctx.imageSmoothingEnabled = s.mode === "blur";
	ctx.imageSmoothingQuality = "high";
	ctx.drawImage(tmp, 0, 0, tw, th, r.x, r.y, r.w, r.h);
	ctx.restore();
	releaseCanvas(tmp);
}

export function drawShape(ctx, base, s) {
	ctx.save();
	ctx.strokeStyle = s.colour;
	ctx.fillStyle = s.colour;
	ctx.lineWidth = s.width;
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	switch (s.type) {
		case "rect": {
			const r = norm(s);
			if (s.fill) ctx.fillRect(r.x, r.y, r.w, r.h);
			else ctx.strokeRect(r.x, r.y, r.w, r.h);
			break;
		}
		case "ellipse": {
			const r = norm(s);
			ctx.beginPath();
			ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
			if (s.fill) ctx.fill();
			else ctx.stroke();
			break;
		}
		case "highlight": {
			const r = norm(s);
			ctx.globalAlpha = 0.38;
			ctx.globalCompositeOperation = "multiply";
			ctx.fillRect(r.x, r.y, r.w, r.h);
			break;
		}
		case "line":
			ctx.beginPath();
			ctx.moveTo(s.x1, s.y1);
			ctx.lineTo(s.x2, s.y2);
			ctx.stroke();
			break;
		case "arrow":
			drawArrow(ctx, s);
			break;
		case "pen":
			ctx.beginPath();
			s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
			ctx.stroke();
			break;
		case "blur":
			drawObscured(ctx, base, s);
			break;
		case "step": {
			ctx.beginPath();
			ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
			ctx.fill();
			ctx.lineWidth = Math.max(1.5, s.r * 0.12);
			ctx.strokeStyle = "#ffffff";
			ctx.stroke();
			ctx.fillStyle = s.colour === "#ffffff" || s.colour === "#facc15" ? "#0b0b18" : "#ffffff";
			ctx.font = `700 ${s.r * 1.15}px system-ui, sans-serif`;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillText(String(s.n), s.x, s.y + s.r * 0.05);
			break;
		}
		case "text": {
			const b = bounds(s, ctx);
			if (s.bg) {
				ctx.fillStyle =
					s.colour === "#ffffff" || s.colour === "#facc15" ? "rgba(11,11,24,0.85)" : "rgba(255,255,255,0.9)";
				ctx.beginPath();
				ctx.roundRect(b.x - s.size * 0.25, b.y, b.w + s.size * 0.25, b.h, s.size * 0.25);
				ctx.fill();
				ctx.fillStyle = s.colour;
			}
			ctx.font = `600 ${s.size}px system-ui, sans-serif`;
			ctx.textBaseline = "top";
			s.text.split("\n").forEach((line, i) => ctx.fillText(line, s.x, s.y + s.size * 0.2 + i * s.size * 1.25));
			break;
		}
	}
	ctx.restore();
}

/** Render the document into a canvas the size of the crop. */
export function renderDoc(canvas, base, shapes, crop, overlay) {
	canvas.width = crop.w;
	canvas.height = crop.h;
	const ctx = context2d(canvas);
	ctx.clearRect(0, 0, crop.w, crop.h);
	ctx.translate(-crop.x, -crop.y);
	ctx.drawImage(base, 0, 0);
	for (const s of shapes) drawShape(ctx, base, s);
	overlay?.(ctx);
	ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function hitTest(shapes, p, ctx, pad) {
	for (let i = shapes.length - 1; i >= 0; i--) {
		const b = bounds(shapes[i], ctx);
		if (p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad) return shapes[i];
	}
	return null;
}

/* ───────────── component ───────────── */

function useHistory(initial) {
	const [state, setState] = useState({ past: [], present: initial, future: [] });
	const commit = useCallback(
		(next) =>
			setState((h) => ({
				past: [...h.past, h.present].slice(-100),
				present: typeof next === "function" ? next(h.present) : next,
				future: [],
			})),
		[],
	);
	const replace = useCallback(
		(next) => setState((h) => ({ ...h, present: typeof next === "function" ? next(h.present) : next })),
		[],
	);
	const undo = useCallback(
		() =>
			setState((h) =>
				h.past.length
					? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
					: h,
			),
		[],
	);
	const redo = useCallback(
		() =>
			setState((h) =>
				h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h,
			),
		[],
	);
	const reset = useCallback((v) => setState({ past: [], present: v, future: [] }), []);
	return {
		doc: state.present,
		commit,
		replace,
		undo,
		redo,
		reset,
		canUndo: state.past.length > 0,
		canRedo: state.future.length > 0,
	};
}

/* ───────────── free colour picker (saturation/value box + hue bar + hex) ───────────── */
function hexToHsv(hex) {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex);
	const n = m ? parseInt(m[1], 16) : 0;
	const r = ((n >> 16) & 255) / 255,
		g = ((n >> 8) & 255) / 255,
		b = (n & 255) / 255;
	const max = Math.max(r, g, b),
		d = max - Math.min(r, g, b);
	let h = 0;
	if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return { h: h * 60, s: max ? d / max : 0, v: max };
}
function hsvToHex({ h, s, v }) {
	const f = (n) => {
		const k = (n + h / 60) % 6;
		return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
	};
	return (
		"#" +
		[f(5), f(3), f(1)]
			.map((x) =>
				Math.round(x * 255)
					.toString(16)
					.padStart(2, "0"),
			)
			.join("")
	);
}

function ColourPicker({ value, onChange }) {
	const [open, setOpen] = useState(false);
	const [hsv, setHsv] = useState(() => hexToHsv(value));
	const [hex, setHex] = useState(value);
	const box = useRef(null);
	const bar = useRef(null);
	const root = useRef(null);
	useEffect(() => {
		if (!open) return;
		const close = (e) => {
			if (!root.current?.contains(e.target)) setOpen(false);
		};
		document.addEventListener("pointerdown", close);
		return () => document.removeEventListener("pointerdown", close);
	}, [open]);
	// Follow outside changes (e.g. a swatch click), keeping the hue for greys.
	useEffect(() => {
		setHsv((h) => {
			if (hsvToHex(h) === value.toLowerCase()) return h;
			const n = hexToHsv(value);
			return n.s === 0 || n.v === 0 ? { ...n, h: h.h } : n;
		});
		setHex(value);
	}, [value]);
	const apply = (next) => {
		setHsv(next);
		const h = hsvToHex(next);
		setHex(h);
		onChange(h);
	};
	const drag = (ref, fn) => (e) => {
		const el = ref.current;
		el.setPointerCapture(e.pointerId);
		const move = (ev) => {
			const r = el.getBoundingClientRect();
			fn(
				Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
				Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
			);
		};
		move(e);
		el.onpointermove = move;
		el.onpointerup = () => {
			el.onpointermove = null;
			el.onpointerup = null;
		};
	};
	return (
		<span ref={root} className="relative">
			<button
				type="button"
				onClick={() => setOpen(!open)}
				aria-label="Custom colour"
				aria-expanded={open}
				title="Pick any colour"
				className="block h-6 w-6 rounded-full border border-line-strong"
				style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
				data-testid="colour-wheel"
			/>
			{open && (
				<div className="absolute left-0 top-9 z-30 w-56 space-y-3 rounded-xl border border-line bg-surface p-3 shadow-xl">
					<div
						ref={box}
						onPointerDown={drag(box, (x, y) => apply({ ...hsv, s: x, v: 1 - y }))}
						className="relative h-36 w-full cursor-crosshair touch-none rounded-lg"
						style={{
							background: `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,transparent),hsl(${hsv.h} 100% 50%)`,
						}}
					>
						<span
							className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/40"
							style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }}
						/>
					</div>
					<div
						ref={bar}
						onPointerDown={drag(bar, (x) => apply({ ...hsv, h: x * 359.99 }))}
						className="relative h-3 w-full cursor-pointer touch-none rounded-full"
						style={{ background: "linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" }}
					>
						<span
							className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/40"
							style={{ left: `${(hsv.h / 359.99) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }}
						/>
					</div>
					<div className="flex items-center gap-2">
						<span
							className="h-7 w-7 shrink-0 rounded-md border border-line-strong"
							style={{ background: hsvToHex(hsv) }}
						/>
						<input
							value={hex}
							onChange={(e) => {
								setHex(e.target.value);
								if (/^#[0-9a-f]{6}$/i.test(e.target.value)) apply(hexToHsv(e.target.value));
							}}
							spellCheck={false}
							aria-label="Hex colour"
							className="h-7 w-full rounded-md border border-line bg-surface px-2 font-mono text-xs uppercase"
						/>
					</div>
				</div>
			)}
		</span>
	);
}

export default function ScreenshotEditor() {
	const toast = useToast();
	const [source, setSource] = useState(null); // { bitmap, name }
	const [tool, setTool] = useState("arrow");
	const [colour, setColour] = useState(COLOURS[0]);
	const [weight, setWeight] = useState(4); // 1–24 slider
	const [fill, setFill] = useState(false);
	const [blurMode, setBlurMode] = useState("pixelate");
	const [selected, setSelected] = useState(null);
	const [draft, setDraft] = useState(null);
	const [editing, setEditing] = useState(null); // { id, x, y, text, size, colour, isNew }
	const [pendingCrop, setPendingCrop] = useState(null);
	const [format, setFormat] = useState("png");
	const { doc, commit, replace, undo, redo, reset, canUndo, canRedo } = useHistory({ shapes: [], crop: null });
	const canvasRef = useRef(null);
	const drag = useRef(null);
	const base = source?.bitmap;
	const crop = useMemo(
		() => doc.crop ?? (base ? { x: 0, y: 0, w: base.width, h: base.height } : null),
		[doc.crop, base],
	);
	// Ctrl+wheel / Ctrl+= − 0 over the screenshot zoom it; elsewhere the browser zooms the page.
	const stageRef = useRef(null);
	const view = useMediaZoom(stageRef, canvasRef, {
		enabled: !!base,
		key: base && crop ? `${crop.w}x${crop.h}` : base,
	});
	// The text being edited, read by finishText so a blur after Enter can't commit twice.
	const editRef = useRef(null);
	editRef.current = editing;
	const unit = base ? Math.max(1, Math.round(Math.min(base.width, base.height) / 400)) : 1;
	const strokeW = unit * weight;

	const open = useCallback(
		async (file) => {
			try {
				const bitmap = await decodeImage(file);
				setSource((old) => {
					old?.bitmap.close();
					return { bitmap, name: file.name || "screenshot.png" };
				});
				reset({ shapes: [], crop: null });
				setSelected(null);
				setPendingCrop(null);
			} catch (e) {
				toast.error("Could not open image", e.message);
			}
		},
		[reset, toast],
	);
	useEffect(() => () => source?.bitmap.close(), [source]);

	// Paste a screenshot straight from the clipboard.
	useEffect(() => {
		const onPaste = (e) => {
			if (editing) return;
			const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
			const f = item?.getAsFile();
			if (f) {
				e.preventDefault();
				void open(new File([f], "pasted-screenshot.png", { type: f.type }));
			}
		};
		window.addEventListener("paste", onPaste);
		return () => window.removeEventListener("paste", onPaste);
	}, [open, editing]);

	// Draw.
	useEffect(() => {
		const c = canvasRef.current;
		if (!c || !base || !crop) return;
		const shapes = draft ? [...doc.shapes.filter((s) => s.id !== draft.id), draft] : doc.shapes;
		renderDoc(
			c,
			base,
			shapes.filter((s) => s.id !== editing?.id),
			crop,
			(ctx) => {
				const sel = selected && shapes.find((s) => s.id === selected);
				if (sel) {
					const b = bounds(sel, ctx);
					ctx.save();
					ctx.setLineDash([6 * unit, 4 * unit]);
					ctx.lineWidth = Math.max(1, unit * 1.5);
					ctx.strokeStyle = "#2563eb";
					ctx.strokeRect(b.x - 4 * unit, b.y - 4 * unit, b.w + 8 * unit, b.h + 8 * unit);
					ctx.restore();
				}
				if (pendingCrop || draft?.type === "crop") {
					const r = norm(draft?.type === "crop" ? draft : pendingCrop);
					ctx.save();
					ctx.fillStyle = "rgba(2,6,23,0.55)";
					ctx.beginPath();
					ctx.rect(crop.x, crop.y, crop.w, crop.h);
					ctx.rect(r.x, r.y, r.w, r.h);
					ctx.fill("evenodd");
					ctx.setLineDash([8 * unit, 6 * unit]);
					ctx.lineWidth = unit * 2;
					ctx.strokeStyle = "#ffffff";
					ctx.strokeRect(r.x, r.y, r.w, r.h);
					ctx.restore();
				}
			},
		);
	}, [base, crop, doc.shapes, draft, selected, pendingCrop, editing, unit]);

	const toImage = (e) => {
		const c = canvasRef.current,
			box = c.getBoundingClientRect();
		return {
			x: crop.x + ((e.clientX - box.left) / box.width) * c.width,
			y: crop.y + ((e.clientY - box.top) / box.height) * c.height,
		};
	};
	const nextStep = () => doc.shapes.filter((s) => s.type === "step").reduce((m, s) => Math.max(m, s.n), 0) + 1;

	const startText = (p, existing) => {
		if (existing) setEditing({ ...existing, isNew: false });
		else
			setEditing({
				id: uid("t"),
				type: "text",
				x: p.x,
				y: p.y,
				text: "",
				size: unit * (10 + weight * 3),
				colour,
				bg: fill,
				isNew: true,
			});
	};
	const finishText = () => {
		const current = editRef.current;
		if (!current) return;
		editRef.current = null;
		const { isNew, ...shape } = current;
		setEditing(null);
		if (!shape.text.trim()) {
			if (!isNew) commit((d) => ({ ...d, shapes: d.shapes.filter((s) => s.id !== shape.id) }));
			return;
		}
		commit((d) => ({
			...d,
			shapes: isNew ? [...d.shapes, shape] : d.shapes.map((s) => (s.id === shape.id ? shape : s)),
		}));
		setSelected(shape.id);
	};

	const onPointerDown = (e) => {
		if (!base || e.button !== 0) return;
		if (editing) return; // the text box's blur finishes the edit
		const p = toImage(e);
		const ctx = canvasRef.current.getContext("2d");
		e.currentTarget.setPointerCapture(e.pointerId);
		if (tool === "select") {
			const hit = hitTest(doc.shapes, p, ctx, 6 * unit);
			setSelected(hit?.id ?? null);
			if (hit) drag.current = { kind: "move", start: p, shape: hit, moved: false };
			return;
		}
		if (tool === "text") {
			const hit = hitTest(
				doc.shapes.filter((s) => s.type === "text"),
				p,
				ctx,
				2 * unit,
			);
			return startText(p, hit);
		}
		if (tool === "step") {
			const shape = { id: uid("s"), type: "step", x: p.x, y: p.y, r: unit * (6 + weight * 2.5), n: nextStep(), colour };
			commit((d) => ({ ...d, shapes: [...d.shapes, shape] }));
			return;
		}
		const id = uid("s");
		let shape;
		if (BOX_TOOLS.has(tool))
			shape = {
				id,
				type: tool,
				x: p.x,
				y: p.y,
				w: 0,
				h: 0,
				colour,
				width: strokeW,
				fill,
				mode: blurMode,
				strength: unit * 4,
			};
		else if (tool === "pen") shape = { id, type: "pen", points: [[p.x, p.y]], colour, width: strokeW };
		else shape = { id, type: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, colour, width: strokeW };
		if (tool === "crop") setPendingCrop(null);
		drag.current = { kind: "draw" };
		setDraft(shape);
	};
	const onPointerMove = (e) => {
		if (!drag.current) return;
		const p = toImage(e);
		if (drag.current.kind === "move") {
			const { start, shape } = drag.current;
			drag.current.moved = true;
			replace((d) => ({
				...d,
				shapes: d.shapes.map((s) => (s.id === shape.id ? moveShape(shape, p.x - start.x, p.y - start.y) : s)),
			}));
			return;
		}
		setDraft((s) => {
			if (!s) return s;
			if (BOX_TOOLS.has(s.type)) {
				// Shift keeps boxes square.
				let w = p.x - s.x,
					h = p.y - s.y;
				if (e.shiftKey) {
					const m = Math.max(Math.abs(w), Math.abs(h));
					w = Math.sign(w || 1) * m;
					h = Math.sign(h || 1) * m;
				}
				if (s.type === "crop") {
					w = Math.max(crop.x, Math.min(crop.x + crop.w, s.x + w)) - s.x;
					h = Math.max(crop.y, Math.min(crop.y + crop.h, s.y + h)) - s.y;
				}
				return { ...s, w, h };
			}
			if (s.type === "pen") return { ...s, points: [...s.points, [p.x, p.y]] };
			return { ...s, x2: p.x, y2: p.y };
		});
	};
	const onPointerUp = () => {
		const d = drag.current;
		drag.current = null;
		if (!d) return;
		if (d.kind === "move") {
			if (d.moved) {
				// Record the move as one history step: restore the start, then commit the end.
				const end = doc.shapes;
				replace((x) => ({ ...x, shapes: x.shapes.map((s) => (s.id === d.shape.id ? d.shape : s)) }));
				commit((x) => ({ ...x, shapes: end }));
			}
			return;
		}
		const s = draft;
		setDraft(null);
		if (!s) return;
		const b = bounds(s);
		const tiny = s.type === "pen" ? s.points.length < 2 : Math.max(b.w, b.h) < 3 * unit;
		if (tiny) return;
		if (s.type === "crop") return setPendingCrop(norm(s));
		commit((x) => ({ ...x, shapes: [...x.shapes, s] }));
	};

	const deleteSelected = useCallback(() => {
		if (!selected) return;
		commit((d) => ({ ...d, shapes: d.shapes.filter((s) => s.id !== selected) }));
		setSelected(null);
	}, [selected, commit]);
	const applyCrop = () => {
		if (!pendingCrop) return;
		const r = {
			x: Math.round(pendingCrop.x),
			y: Math.round(pendingCrop.y),
			w: Math.max(1, Math.round(pendingCrop.w)),
			h: Math.max(1, Math.round(pendingCrop.h)),
		};
		commit((d) => ({ ...d, crop: r }));
		setPendingCrop(null);
		setTool("select");
	};
	// Restyle the selected shape when colour changes.
	const pickColour = (c) => {
		setColour(c);
		if (selected)
			commit((d) => ({
				...d,
				shapes: d.shapes.map((s) => (s.id === selected && s.type !== "blur" ? { ...s, colour: c } : s)),
			}));
	};

	// Keyboard shortcuts.
	useEffect(() => {
		const onKey = (e) => {
			if (!base || editing || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
			const mod = e.ctrlKey || e.metaKey;
			if (mod && e.key.toLowerCase() === "z") {
				e.preventDefault();
				return e.shiftKey ? redo() : undo();
			}
			if (mod && e.key.toLowerCase() === "y") {
				e.preventDefault();
				return redo();
			}
			if ((e.key === "Delete" || e.key === "Backspace") && selected) {
				e.preventDefault();
				return deleteSelected();
			}
			if (e.key === "Enter" && pendingCrop) return applyCrop();
			if (e.key === "Escape") {
				setSelected(null);
				setPendingCrop(null);
				return;
			}
			if (mod || e.altKey) return;
			const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
			if (t) setTool(t.id);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	const exportBlob = async (fmt) => {
		const c = createCanvas(1, 1);
		renderDoc(c, base, doc.shapes, crop);
		try {
			return await encodeImage(c, fmt, { quality: 0.92 });
		} finally {
			releaseCanvas(c);
		}
	};
	const save = async () => {
		try {
			const blob = await exportBlob(format);
			downloadBlob(blob, `${stripExtension(source.name)}-edited.${format === "jpeg" ? "jpg" : format}`);
		} catch (e) {
			toast.error("Could not save", e.message);
		}
	};
	const copy = async () => {
		try {
			const blob = await exportBlob("png");
			await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
			toast.success("Copied to clipboard", "Paste it into a chat, email or document.");
		} catch {
			toast.error("Could not copy", "Your browser blocked clipboard access. Use Download instead.");
		}
	};

	const ws = useWorkspace();
	useWorkspaceDirty(canUndo);
	const outName = () => `${stripExtension(source.name)}-edited.${format === "jpeg" ? "jpg" : format}`;
	const keepWorking = async () => {
		try {
			const blob = await exportBlob(format);
			ws.continueWith(new File([blob], outName(), { type: blob.type }));
		} catch (e) {
			toast.error("Could not apply edits", e.message);
		}
	};

	if (!source)
		return (
			<div className="space-y-3">
				<FileDropzone
					extensions={IMAGE_EXT}
					onFiles={(f) => open(f[0])}
					title="Drop a screenshot, or paste one with Ctrl+V"
				/>
			</div>
		);

	// Text editor overlay position (CSS pixels).
	let overlay = null;
	if (editing && canvasRef.current) {
		const c = canvasRef.current,
			box = c.getBoundingClientRect(),
			k = box.width / c.width;
		overlay = { left: (editing.x - crop.x) * k, top: (editing.y - crop.y) * k, font: editing.size * k };
	}
	const selectedShape = doc.shapes.find((s) => s.id === selected);
	return (
		<div className="min-w-0 space-y-3">
			<Card className="flex flex-wrap items-center gap-1.5 p-2" role="toolbar" aria-label="Annotation tools">
				{TOOLS.map((t) => (
					<button
						key={t.id}
						type="button"
						onClick={() => {
							setTool(t.id);
							if (t.id !== "crop") setPendingCrop(null);
						}}
						aria-pressed={tool === t.id}
						title={`${t.label} (${t.key.toUpperCase()})`}
						aria-label={t.label}
						className={cn(
							"flex h-9 w-9 items-center justify-center rounded-lg transition",
							tool === t.id ? "bg-pill text-pill-ink" : "text-muted hover:bg-surface-2 hover:text-ink",
						)}
						data-testid={`tool-${t.id}`}
					>
						<t.icon className="h-4 w-4" />
					</button>
				))}
				<span className="mx-1 h-6 w-px bg-line" />
				<ColourPicker value={colour} onChange={pickColour} />
				{COLOURS.map((c) => (
					<button
						key={c}
						type="button"
						onClick={() => pickColour(c)}
						aria-label={`Colour ${c}`}
						aria-pressed={colour === c}
						className={cn(
							"h-6 w-6 rounded-full border border-line-strong transition",
							colour === c && "ring-2 ring-accent ring-offset-2 ring-offset-surface",
						)}
						style={{ background: c }}
					/>
				))}
				<span className="mx-1 h-6 w-px bg-line" />
				<label className="flex items-center gap-2 text-xs text-muted" title="Brush / line size">
					<span
						className="rounded-full border-2 border-current"
						style={{ width: 4 + weight * 0.6, height: 4 + weight * 0.6 }}
					/>
					<input
						type="range"
						min={1}
						max={24}
						step={1}
						value={weight}
						onChange={(e) => setWeight(+e.target.value)}
						aria-label="Brush size"
						className="w-28 accent-[var(--color-accent,#6366f1)]"
						data-testid="brush-size"
					/>
					<span className="w-6 tabular-nums">{weight}</span>
				</label>
				{(tool === "rect" || tool === "ellipse" || tool === "text") && (
					<button
						type="button"
						onClick={() => setFill(!fill)}
						aria-pressed={fill}
						className={cn(
							"h-8 rounded-full border px-3 text-xs font-medium",
							fill ? "border-transparent bg-pill text-pill-ink" : "border-line text-muted",
						)}
						title={tool === "text" ? "Text background" : "Solid fill (use black to redact)"}
					>
						{tool === "text" ? "Background" : "Filled"}
					</button>
				)}
				{tool === "blur" && (
					<Segmented
						size="sm"
						value={blurMode}
						onChange={setBlurMode}
						options={[
							{ value: "pixelate", label: "Pixelate" },
							{ value: "blur", label: "Blur" },
						]}
					/>
				)}
				<span className="ml-auto flex items-center gap-1">
					<Button
						size="icon"
						variant="ghost"
						onClick={undo}
						disabled={!canUndo}
						aria-label="Undo"
						title="Undo (Ctrl+Z)"
					>
						<Undo2 className="h-4 w-4" />
					</Button>
					<Button
						size="icon"
						variant="ghost"
						onClick={redo}
						disabled={!canRedo}
						aria-label="Redo"
						title="Redo (Ctrl+Y)"
					>
						<Redo2 className="h-4 w-4" />
					</Button>
					<Button
						size="icon"
						variant="ghost"
						onClick={deleteSelected}
						disabled={!selectedShape}
						aria-label="Delete selected"
						title="Delete (Del)"
					>
						<Trash2 className="h-4 w-4" />
					</Button>
				</span>
			</Card>

			{pendingCrop && (
				<div className="flex items-center justify-center gap-2">
					<Button
						size="sm"
						variant="primary"
						icon={<Check className="h-4 w-4" />}
						onClick={applyCrop}
						data-testid="apply-crop"
					>
						Apply crop ({Math.round(pendingCrop.w)} × {Math.round(pendingCrop.h)})
					</Button>
					<Button size="sm" variant="ghost" icon={<X className="h-4 w-4" />} onClick={() => setPendingCrop(null)}>
						Cancel
					</Button>
				</div>
			)}

			<Card className="checkerboard overflow-hidden">
				<div ref={stageRef} className="flex max-h-[80vh] overflow-auto p-4" data-testid="editor-stage">
					<div className="relative m-auto">
						<canvas
							ref={canvasRef}
							onPointerDown={onPointerDown}
							onPointerMove={onPointerMove}
							onPointerUp={onPointerUp}
							onDoubleClick={(e) => {
								const hit = hitTest(
									doc.shapes.filter((s) => s.type === "text"),
									toImage(e),
									canvasRef.current.getContext("2d"),
									2 * unit,
								);
								if (hit) startText(null, hit);
							}}
							className={cn(
								"block max-h-[72vh] max-w-full touch-none shadow-lift",
								tool === "select" ? "cursor-default" : tool === "text" ? "cursor-text" : "cursor-crosshair",
							)}
							style={view.style}
							data-testid="editor-canvas"
							aria-label="Screenshot canvas"
						/>
						{editing && overlay && (
							<textarea
								autoFocus
								value={editing.text}
								onChange={(e) => setEditing({ ...editing, text: e.target.value })}
								onBlur={finishText}
								onKeyDown={(e) => {
									if (e.key === "Escape") {
										e.preventDefault();
										setEditing(null);
									} else if (e.key === "Enter" && !e.shiftKey) {
										e.preventDefault();
										finishText();
									}
								}}
								rows={Math.max(1, editing.text.split("\n").length)}
								placeholder="Type, Enter to finish"
								className="absolute min-w-40 resize-none border border-dashed border-accent bg-transparent p-0 leading-[1.25] font-semibold outline-none"
								style={{
									left: overlay.left,
									top: overlay.top,
									fontSize: overlay.font,
									color: editing.colour,
									paddingTop: overlay.font * 0.2,
								}}
								data-testid="text-input"
							/>
						)}
					</div>
				</div>
			</Card>

			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-xs text-muted">
					{base.width} × {base.height}
					{doc.crop && ` → cropped to ${crop.w} × ${crop.h}`} · Paste (Ctrl+V) to open another screenshot. Pixelation
					hides text from casual viewing; use a black filled box for passwords and IDs.
				</p>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						size="sm"
						variant="ghost"
						icon={<RotateCcw className="h-4 w-4" />}
						onClick={() => {
							setSource(null);
							reset({ shapes: [], crop: null });
						}}
					>
						New
					</Button>
					<Segmented
						size="sm"
						value={format}
						onChange={setFormat}
						options={[
							{ value: "png", label: "PNG" },
							{ value: "jpeg", label: "JPG" },
						]}
					/>
					<Button size="sm" variant="outline" icon={<ClipboardCopy className="h-4 w-4" />} onClick={copy}>
						Copy
					</Button>
					{ws && acceptsName(ws, outName()) && (
						<Button
							size="sm"
							variant="secondary"
							icon={<Check className="h-4 w-4" />}
							onClick={keepWorking}
							data-testid="continue-editing"
							title="Apply these edits to the working file"
						>
							Apply to working file
						</Button>
					)}
					<Button
						size="sm"
						variant="primary"
						icon={<Download className="h-4 w-4" />}
						onClick={save}
						data-testid="download"
					>
						Download
					</Button>
				</div>
			</div>
		</div>
	);
}
